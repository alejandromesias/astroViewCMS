// The real workers of the pool: one child process per handle (WORKPLAN 3.0d, PHASE-3-DESIGN 6.2 as amended on 2026-12-06).
// The process starts in `load`, not when the handle is made, so the pool's lifecycle queue decides when one starts. Messages
// are described in protocol.ts. The children die with the node: the node kills them when it ends or gets a signal, and each
// child ends when its IPC channel closes (a node that is killed hard runs no handler).
import { type ChildProcess, type ForkOptions, fork } from 'node:child_process';
import { firstLine } from './errors.ts';
import type { RenderJob, WorkerHandle, WorkerReply } from './pool.ts';
import { type FromWorker, isFromWorker, type ToWorker } from './protocol.ts';

/** How long a child gets to end after a `close` message before it is killed. */
const CLOSE_GRACE_MS = 2000;

const WORKER_FILE = new URL('./worker-core.ts', import.meta.url);

/** The secrets of the node's own gate. The site's code in a child has no use for them. */
const WITHHELD = new Set(['PREVIEW_TOKEN_SECRET', 'PREVIEW_INTERNAL_SECRET']);

/** The environment of a child: the node's, without the gate's secrets (compared without case, as Windows names are). */
export function childEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(([name]) => !WITHHELD.has(name.toUpperCase())),
  );
}

interface Waiter<T> {
  resolve(value: T): void;
  reject(error: Error): void;
}

// ---- children die with the node ---------------------------------------------------------------------------------

const live = new Set<Pick<ChildProcess, 'kill'>>();
let reaperInstalled = false;

/** What the reaper uses of `process`. */
export interface ReaperProcess {
  once(event: 'exit', listener: () => void): unknown;
  once(
    event: 'SIGINT' | 'SIGTERM' | 'SIGHUP' | 'SIGBREAK',
    listener: () => void,
  ): unknown;
  exit(code?: number): void;
}

/** Kills every child that is still alive. */
export function killChildren(): void {
  for (const child of live) child.kill('SIGKILL');
  live.clear();
}

/** The node kills its children when it ends, and when it gets a signal (then it ends too, as the default would). Once only. */
export function installReaper(proc: ReaperProcess = process): void {
  if (reaperInstalled) return;
  reaperInstalled = true;
  proc.once('exit', killChildren);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const) {
    proc.once(signal, () => {
      killChildren();
      proc.exit(0);
    });
  }
}

/** For the tests: forgets the reaper, so the next install registers again. */
export function resetReaperForTests(): void {
  reaperInstalled = false;
  live.clear();
}

// ---- one child ---------------------------------------------------------------------------------------------------

/** The part of a child process the handle uses. */
export type ChildLike = Pick<ChildProcess, 'pid' | 'send' | 'kill' | 'on'>;

/** Starts the child process. The default is `child_process.fork`; tests give a fake. */
export type SpawnChild = (
  file: URL,
  args: string[],
  options: ForkOptions,
) => ChildLike;

const forkChild: SpawnChild = (file, args, options) =>
  fork(file, args, options);

/** A handle on a child process that will run the site build in `outDir`. */
export function createChildHandle(
  outDir: string,
  spawnChild: SpawnChild = forkChild,
): WorkerHandle {
  let child: ChildLike | undefined;
  let ended = false;
  let exitReason: string | undefined;
  let nextId = 1;
  let loadWaiter: Waiter<void> | undefined;
  const calls = new Map<number, Waiter<FromWorker>>();
  let settleExited: () => void = () => undefined;
  const exited = new Promise<void>((resolve) => {
    settleExited = resolve;
  });

  /** Fails everything that waits for the child: it is gone, or it broke. */
  function failAll(error: Error): void {
    loadWaiter?.reject(error);
    loadWaiter = undefined;
    for (const waiter of calls.values()) waiter.reject(error);
    calls.clear();
  }

  function onMessage(message: unknown): void {
    if (!isFromWorker(message)) return;
    if (message.type === 'ready') {
      loadWaiter?.resolve();
      loadWaiter = undefined;
    } else if (message.type === 'failed') {
      loadWaiter?.reject(new Error(message.message));
      loadWaiter = undefined;
    } else {
      calls.get(message.id)?.resolve(message);
      calls.delete(message.id);
    }
  }

  function call(build: (id: number) => ToWorker): Promise<FromWorker> {
    return new Promise((resolve, reject) => {
      if (child === undefined || ended) {
        reject(new Error('The render worker is not running'));
        return;
      }
      const id = nextId++;
      calls.set(id, { resolve, reject });
      child.send(build(id), (error) => {
        if (error) {
          calls.delete(id);
          reject(new Error(firstLine(error)));
        }
      });
    });
  }

  return {
    exited,
    get pid() {
      return child?.pid;
    },
    get exitReason() {
      return exitReason;
    },
    load() {
      return new Promise<void>((resolve, reject) => {
        loadWaiter = { resolve, reject };
        installReaper();
        const started = spawnChild(WORKER_FILE, [outDir], {
          serialization: 'advanced',
          stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
          env: childEnvironment(process.env),
          windowsHide: true,
        });
        child = started;
        live.add(started);
        started.on('message', onMessage);
        started.on('error', (error) => failAll(new Error(firstLine(error))));
        // A child that ends normally emits `exit` and then `close`. One that could not start (ENOENT, EAGAIN) emits `error` and
        // `close` and never `exit`, so either of the two ends the handle, once: a pool that waits for `exited` must not wait for ever.
        const onEnd = (code: number | null, signal: string | null): void => {
          if (ended) return;
          ended = true;
          exitReason = String(code ?? signal ?? 'unknown');
          live.delete(started);
          failAll(
            new Error(`The render worker exited with code ${exitReason}`),
          );
          settleExited();
        };
        started.on('exit', onEnd);
        started.on('close', onEnd);
      });
    },
    async warm() {
      const reply = await call((id) => ({ type: 'warm', id }));
      if (reply.type !== 'warmed' || reply.status !== 204) {
        throw new Error(
          `The warm-up answered ${reply.type === 'warmed' ? reply.status : reply.type}`,
        );
      }
    },
    async render(job: RenderJob): Promise<WorkerReply> {
      const reply = await call((id) => ({
        type: 'render',
        id,
        url: job.url,
        headers: job.headers,
        body: job.body,
      }));
      if (reply.type !== 'reply') throw new Error('Unexpected render answer');
      return {
        status: reply.status,
        headers: reply.headers,
        body: reply.body,
      };
    },
    async terminate(force = false) {
      if (child === undefined) {
        settleExited();
        return;
      }
      if (ended) return;
      if (!force) {
        child.send({ type: 'close' } satisfies ToWorker, () => undefined);
        let timer: ReturnType<typeof setTimeout> | undefined;
        const grace = new Promise<void>((resolve) => {
          timer = setTimeout(resolve, CLOSE_GRACE_MS);
        });
        await Promise.race([exited, grace]);
        clearTimeout(timer);
        if (ended) return;
      }
      child.kill('SIGKILL');
      await exited;
    },
  };
}

/** The pool's `createWorker` for a build: a new child handle each call. */
export function childFactory(outDir: string): () => WorkerHandle {
  return () => createChildHandle(outDir);
}
