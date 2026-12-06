// The render pool of the preview node (WORKPLAN 3.0d, PHASE-3-DESIGN 6.2): every render runs in a worker, a child process
// (amended 2026-12-06: worker threads crashed the node; a child process takes only itself down).
//   fresh   a use-once worker per render, taken from two spares that are loaded and warmed one at a time
//   shared  one long-lived worker, replaced when it ends
//   auto    shared, until a check finds that the site keeps state between renders, then fresh
// Per page one render runs or waits at a time, and a newer request replaces the waiting one. Every worker lifecycle step
// (load, warm, exit) goes through one lifecycle queue, so at most one runs at a time; renders may overlap with them. The workers are behind
// `WorkerHandle`, so the tests run the pool with fakes (worker-host.ts holds the real ones).
import type { RenderIsolation } from '../types.ts';
import { backoffMs } from './backoff.ts';
import { firstLine, PoolError } from './errors.ts';
import { createLifecycle, type Priority } from './lifecycle.ts';

/** One render request as the worker gets it: the request's URL (path and query), the few headers the route reads, and the JSON text. */
export interface RenderJob {
  /** The page being rendered (the request's `path` query): the key of newest-wins. */
  readonly page: string;
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

/** The answer of the site's own route, as a worker gives it back. */
export interface WorkerReply {
  readonly status: number;
  readonly headers: Readonly<Record<string, string | string[]>>;
  readonly body: Uint8Array;
}

/** A reply and the mode that rendered it (the answer's `x-avc-render-mode`). */
export interface RenderAnswer extends WorkerReply {
  readonly mode: 'fresh' | 'shared';
}

/** One worker, a child process. `load` starts it and resolves when the site's module is loaded and its server is up; it rejects with
 *  the error of the site's code. `render` rejects when the process ends before it answers. `exited` settles when the process ends,
 *  for any reason. `terminate(true)` kills it at once, for a worker that does not answer. */
export interface WorkerHandle {
  load(): Promise<void>;
  warm(): Promise<void>;
  render(job: RenderJob): Promise<WorkerReply>;
  terminate(force?: boolean): Promise<void>;
  readonly exited: Promise<void>;
  /** The process id, once it started. */
  readonly pid?: number | undefined;
  /** How it ended (the exit code or the signal), once it has. */
  readonly exitReason?: string | undefined;
}

export interface PoolOptions {
  readonly mode: RenderIsolation;
  readonly createWorker: () => WorkerHandle;
  /** The longest a render may run before its worker is stopped. Default 10 s. */
  readonly renderTimeoutMs?: number;
  /** The longest a worker may take to load or to warm. Default 30 s. */
  readonly stepTimeoutMs?: number;
  /** Warm spares kept under `fresh`. Default 2. */
  readonly spares?: number;
  /** How long the editing session lasts with no render or warm call; then every worker exits. Default 15 minutes. */
  readonly idleMs?: number;
  readonly now?: () => number;
  readonly log?: (message: string) => void;
}

export interface PoolMode {
  readonly configured: RenderIsolation;
  /** The mode renders run in; null under `auto` until the warm-up check has decided. */
  readonly effective: 'fresh' | 'shared' | null;
  /** The warm spares the pool keeps: the configured count after the memory cap cut it. */
  readonly spares: number;
}

export interface RenderPool {
  /** Renders in a worker. Rejects with a PoolError when it is superseded, times out, or the worker fails. */
  render(job: RenderJob): Promise<RenderAnswer>;
  /** The editor's warm call: shared warms the one worker, auto also waits for the check to decide, fresh starts the spares and answers at once. */
  warm(): Promise<void>;
  mode(): PoolMode;
  /** How many workers ended on their own (a crash), since the pool started. */
  stats(): { readonly crashes: number };
  /** Ends every worker. */
  close(): Promise<void>;
}

/** The warm-up check of `auto` renders this page twice (PHASE-3-DESIGN 6.2). */
export const CHECK_JOB: RenderJob = {
  page: '/',
  url: '/__preview/render?path=%2F',
  headers: { 'content-type': 'application/json' },
  body: '{"documents":{},"media":{}}',
};

const DEFAULT_RENDER_TIMEOUT_MS = 10_000;
const DEFAULT_STEP_TIMEOUT_MS = 30_000;
const DEFAULT_SPARES = 2;
const CLOSED_MESSAGE = 'The preview node is shutting down';
const DEFAULT_IDLE_MS = 15 * 60_000;

type SpareState = 'loading' | 'loaded' | 'warming' | 'ready';

interface Spare {
  readonly handle: WorkerHandle;
  state: SpareState;
  taken: boolean;
  /** Settles when the worker is loaded; rejects when its load failed. */
  loaded: Promise<void>;
}

/** Which spare a render takes first: a ready one, then one that is warming (its warm-up is under way), then a loaded one, then one
 *  still loading. */
const RANK: Record<SpareState, number> = {
  ready: 0,
  warming: 1,
  loaded: 2,
  loading: 3,
};

interface SharedWorker {
  readonly handle: WorkerHandle;
  /** Settles when the worker is loaded and warm; rejects when its load failed. */
  ready: Promise<SharedWorker>;
}

interface Waiting {
  readonly job: RenderJob;
  resolve(answer: RenderAnswer): void;
  reject(error: unknown): void;
}

/** How many documents a render answer lists, or undefined when it is not a 200 answer with a document list. */
export function documentCount(reply: WorkerReply): number | undefined {
  if (reply.status !== 200) return undefined;
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(reply.body));
  } catch {
    return undefined;
  }
  if (typeof body !== 'object' || body === null) return undefined;
  const documents: unknown = (body as { documents?: unknown }).documents;
  return Array.isArray(documents) ? documents.length : undefined;
}

export function createRenderPool(options: PoolOptions): RenderPool {
  const configured = options.mode;
  const renderTimeoutMs = options.renderTimeoutMs ?? DEFAULT_RENDER_TIMEOUT_MS;
  const stepTimeoutMs = options.stepTimeoutMs ?? DEFAULT_STEP_TIMEOUT_MS;
  const spareTarget = options.spares ?? DEFAULT_SPARES;
  const idleMs = options.idleMs ?? DEFAULT_IDLE_MS;
  const now = options.now ?? Date.now;
  const log = options.log ?? ((message) => console.error(message));
  const lifecycle = createLifecycle();

  let effective: 'fresh' | 'shared' | null =
    configured === 'auto' ? null : configured;
  let started = false;
  let closed = false;
  /** Under `auto`: settles when the warm-up check has decided. */
  let decided: Promise<void> = Promise.resolve();
  /** `auto`: the documents the first render of each path read. */
  const firstDocuments = new Map<string, number>();
  let shared: SharedWorker | null = null;
  const spares: Spare[] = [];
  /** The last worker that failed to load, and how many loads failed in a row. */
  let failure: { message: string; retryAt: number } | null = null;
  let failures = 0;
  let running = false;
  /** Warm calls in flight: a session with a warm-up in flight does not end. */
  let warming = 0;
  const waiting = new Map<string, Waiting>();

  // ---- failures ----------------------------------------------------------------------------

  function backedOff(): boolean {
    return failure !== null && now() < failure.retryAt;
  }

  /** Throws the failure of the last load while the pool backs off, so a render is answered, not queued. */
  function assertNotBackedOff(): void {
    if (failure !== null && now() < failure.retryAt) {
      throw new PoolError(
        'render-worker-failed',
        failure.message,
        Math.ceil((failure.retryAt - now()) / 1000),
      );
    }
  }

  function recordLoadFailure(error: unknown): PoolError {
    failures += 1;
    const delay = backoffMs(failures);
    const message = firstLine(error);
    failure = { message, retryAt: now() + delay };
    log(`[preview] a render worker failed to load: ${message}`);
    return new PoolError(
      'render-worker-failed',
      message,
      Math.ceil(delay / 1000),
    );
  }

  function toPoolError(error: unknown): PoolError {
    return error instanceof PoolError
      ? error
      : new PoolError('render-worker-failed', firstLine(error));
  }

  // ---- lifecycle steps ---------------------------------------------------------------------

  /** `work` against a limit. A worker that passes it is stopped inside the step, which already holds the lifecycle. */
  async function limited(
    handle: WorkerHandle,
    work: Promise<void>,
    what: string,
  ): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () => reject(new Error(`The worker did not ${what} in time`)),
        stepTimeoutMs,
      );
    });
    try {
      await Promise.race([work, limit]);
    } catch (error) {
      stopping.add(handle);
      await handle.terminate(true);
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Loads a worker as one lifecycle step. A failed load starts the backoff. */
  async function loadWorker(
    handle: WorkerHandle,
    priority: Priority,
  ): Promise<void> {
    try {
      await lifecycle.run(
        () => limited(handle, handle.load(), 'load'),
        priority,
      );
    } catch (error) {
      throw recordLoadFailure(error);
    }
    failure = null;
    failures = 0;
  }

  /** The warm call, inside a step that already holds the lifecycle. A failing warm-up is logged: the worker still renders. */
  async function warmStep(handle: WorkerHandle): Promise<boolean> {
    try {
      await limited(handle, handle.warm(), 'warm up');
      return true;
    } catch (error) {
      if (!closed) {
        log(`[preview] a render worker did not warm up: ${firstLine(error)}`);
      }
      return false;
    }
  }

  /** Workers the pool asked to stop: one that ends without being asked has crashed. */
  const stopping = new WeakSet<WorkerHandle>();
  let crashes = 0;

  /** Counts a worker that ends on its own, and logs it. */
  function watchExit(handle: WorkerHandle): void {
    void handle.exited.then(() => {
      if (stopping.has(handle) || closed) return;
      crashes += 1;
      log(
        `[preview] a render worker ended on its own (${handle.exitReason ?? 'reason unknown'})`,
      );
    });
  }

  /** Ends a worker. A forced end (a render that timed out, a worker in doubt) kills the process at once, outside the lifecycle
   *  queue: it must not wait behind a spare that takes 30 s to load. A graceful end is a lifecycle step. */
  function exit(handle: WorkerHandle, force = false): Promise<void> {
    stopping.add(handle);
    const ending = force
      ? handle.terminate(true)
      : lifecycle.run(() => handle.terminate(false), 'urgent');
    return ending.catch((error: unknown) => {
      log(`[preview] a render worker did not stop: ${firstLine(error)}`);
    });
  }

  // ---- timeout around one render -----------------------------------------------------------

  /** The reply of a render, or a PoolError when it times out or the worker ends. A worker that did neither is left alone. */
  async function renderIn(
    handle: WorkerHandle,
    job: RenderJob,
  ): Promise<WorkerReply> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () =>
          reject(
            new PoolError(
              'render-timeout',
              `The render of ${job.page} took more than ${renderTimeoutMs / 1000} s and was stopped`,
            ),
          ),
        renderTimeoutMs,
      );
    });
    try {
      return await Promise.race([handle.render(job), limit]);
    } catch (error) {
      throw toPoolError(error);
    } finally {
      clearTimeout(timer);
    }
  }

  // ---- shared worker -----------------------------------------------------------------------

  /** The shared worker, loaded and warm. A new one is started when there is none. */
  function ensureShared(): Promise<SharedWorker> {
    if (closed)
      return Promise.reject(
        new PoolError('render-worker-failed', CLOSED_MESSAGE),
      );
    if (shared !== null) return shared.ready;
    assertNotBackedOff();
    const handle = options.createWorker();
    const entry: SharedWorker = {
      handle,
      ready: loadWorker(handle, 'normal')
        .then(() => lifecycle.run(() => warmStep(handle)))
        .then(() => entry),
    };
    shared = entry;
    entry.ready.catch(() => dropShared(entry));
    watchExit(handle);
    void handle.exited.then(() => dropShared(entry));
    return entry.ready;
  }

  function dropShared(entry: SharedWorker): void {
    if (shared === entry) shared = null;
  }

  function retireShared(entry: SharedWorker): void {
    dropShared(entry);
    void exit(entry.handle, true);
  }

  /** One render in the shared worker. Under `auto` it also compares the documents read with the path's first render:
   *  fewer means the site keeps state, so the pool switches to `fresh` and `switched` is true. */
  async function renderShared(
    job: RenderJob,
  ): Promise<{ reply: WorkerReply; switched: boolean }> {
    const entry = await ensureShared();
    let reply: WorkerReply;
    try {
      reply = await renderIn(entry.handle, job);
    } catch (error) {
      retireShared(entry);
      throw error;
    }
    if (configured !== 'auto' || effective === 'fresh') {
      return { reply, switched: false };
    }
    const count = documentCount(reply);
    if (count === undefined) return { reply, switched: false };
    const first = firstDocuments.get(job.page);
    if (first === undefined) {
      firstDocuments.set(job.page, count);
      return { reply, switched: false };
    }
    if (count >= first) return { reply, switched: false };
    log(
      `[preview] ${job.page} read ${count} documents after ${first}: the site keeps state between renders, so renders run in fresh workers`,
    );
    effective = 'fresh';
    retireShared(entry);
    topUp();
    return { reply, switched: true };
  }

  // ---- fresh workers -----------------------------------------------------------------------

  function remove(spare: Spare): void {
    const at = spares.indexOf(spare);
    if (at >= 0) spares.splice(at, 1);
  }

  function startSpare(): void {
    const handle = options.createWorker();
    const spare: Spare = {
      handle,
      state: 'loading',
      taken: false,
      loaded: Promise.resolve(),
    };
    spare.loaded = loadWorker(handle, 'normal').then(() => {
      spare.state = 'loaded';
    });
    spares.push(spare);
    watchExit(handle);
    void handle.exited.then(() => remove(spare));
    spare.loaded.then(
      () => warmSpare(spare),
      () => remove(spare),
    );
  }

  /** The warm step of a spare: skipped when a render took the spare before its turn. */
  async function warmSpare(spare: Spare): Promise<void> {
    const warmed = await lifecycle.run(async () => {
      if (spare.taken || closed) return undefined;
      spare.state = 'warming';
      return warmStep(spare.handle);
    });
    if (warmed !== undefined && !spare.taken) spare.state = 'ready';
  }

  /** Starts spares until the target, unless the pool is closed, not fresh, or backing off a failed load. */
  function topUp(): void {
    if (closed || !started || effective !== 'fresh') return;
    while (spares.length < spareTarget && !backedOff()) startSpare();
  }

  /** A worker for one render: a ready spare, else a loaded one (it may be warming), else one still loading, else a cold one.
   *  It never waits for a warm-up. */
  async function takeWorker(): Promise<WorkerHandle> {
    // A render that was queued when the pool closed must not start a child.
    if (closed) throw new PoolError('render-worker-failed', CLOSED_MESSAGE);
    const spare = [...spares].sort((a, b) => RANK[a.state] - RANK[b.state])[0];
    if (spare === undefined) {
      // Backoff applies only when a new child is needed: a usable spare serves the render.
      assertNotBackedOff();
      const handle = options.createWorker();
      watchExit(handle);
      await loadWorker(handle, 'urgent');
      topUp();
      return handle;
    }
    spare.taken = true;
    remove(spare);
    topUp();
    await spare.loaded;
    return spare.handle;
  }

  async function renderFresh(job: RenderJob): Promise<WorkerReply> {
    const handle = await takeWorker();
    let answered = false;
    try {
      const reply = await renderIn(handle, job);
      answered = true;
      return reply;
    } finally {
      void exit(handle, !answered);
    }
  }

  // ---- the one-at-a-time scheduler ---------------------------------------------------------

  async function execute(job: RenderJob): Promise<RenderAnswer> {
    await decided;
    if (effective !== 'fresh') {
      const { reply, switched } = await renderShared(job);
      if (!switched) return { ...reply, mode: 'shared' };
    }
    return { ...(await renderFresh(job)), mode: 'fresh' };
  }

  async function run(entry: Waiting): Promise<void> {
    running = true;
    try {
      entry.resolve(await execute(entry.job));
    } catch (error) {
      entry.reject(toPoolError(error));
    } finally {
      running = false;
      const next = waiting.entries().next();
      if (next.done !== true) {
        waiting.delete(next.value[0]);
        void run(next.value[1]);
      }
    }
  }

  // ---- start and the auto check ------------------------------------------------------------

  /** The warm-up check of `auto`: the home page twice in the shared worker. A verdict of `fresh` is set by renderShared. */
  async function check(): Promise<void> {
    try {
      await renderShared(CHECK_JOB);
      if (effective === null) await renderShared(CHECK_JOB);
    } catch (error) {
      log(
        `[preview] the render isolation check did not finish: ${firstLine(error)}`,
      );
    }
    effective ??= 'shared';
  }

  // ---- the editing session ----------------------------------------------------------------

  let idleTimer: ReturnType<typeof setTimeout> | undefined;

  /** A render or warm call: the session is active, and its idle time starts again. */
  function touch(): void {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(endSession, idleMs);
    // A pending timer must not keep the node alive.
    idleTimer.unref?.();
  }

  /** No call for `idleMs`: the session ends and every worker exits, so a dormant node keeps no child. A render that still runs
   *  keeps the session. The next call starts it again. */
  function endSession(): void {
    if (closed) return;
    // A render that runs or waits, or the check of `auto` that has not decided, keeps the session.
    if (
      running ||
      warming > 0 ||
      waiting.size > 0 ||
      (configured === 'auto' && effective === null)
    ) {
      touch();
      return;
    }
    started = false;
    log('[preview] the editing session ended: the render workers exit');
    const handles = [
      ...spares.splice(0).map((spare) => {
        spare.taken = true;
        return spare.handle;
      }),
      ...(shared ? [shared.handle] : []),
    ];
    shared = null;
    for (const handle of handles) void exit(handle);
  }

  /** Starts, or continues, the session. A new session starts the workers: the spares under `fresh`, the shared worker (and the
   *  check of `auto` while it has not decided) otherwise. */
  function start(): void {
    if (closed) return;
    touch();
    if (started) return;
    started = true;
    if (effective === 'fresh') {
      topUp();
      return;
    }
    ensureShared().catch(() => undefined);
    if (configured === 'auto' && effective === null) decided = check();
  }

  return {
    render(job) {
      start();
      return new Promise<RenderAnswer>((resolve, reject) => {
        const entry: Waiting = { job, resolve, reject };
        if (!running) {
          void run(entry);
          return;
        }
        const replaced = waiting.get(job.page);
        waiting.set(job.page, entry);
        replaced?.reject(
          new PoolError(
            'superseded',
            `A newer render of ${job.page} replaced this one`,
          ),
        );
      });
    },
    async warm() {
      start();
      if (effective === 'fresh' || configured === 'fresh') return;
      warming += 1;
      try {
        await ensureShared();
        // Under auto the answer waits for the check, so the node's answer to the warm call already carries the mode.
        await decided;
      } finally {
        warming -= 1;
        // The idle time counts from the end of the warm-up, not from its start.
        if (!closed) touch();
      }
    },
    mode() {
      return { configured, effective, spares: spareTarget };
    },
    stats() {
      return { crashes };
    },
    async close() {
      closed = true;
      clearTimeout(idleTimer);
      const handles = [
        ...spares.map((spare) => spare.handle),
        ...(shared ? [shared.handle] : []),
      ];
      spares.length = 0;
      shared = null;
      for (const handle of handles) await exit(handle, true);
    },
  };
}
