// Fake render workers for the pool's unit tests: each step is a promise the test can hold, resolve or fail, and every
// lifecycle step is logged, so a test can check the order and that no two run at once.
import type {
  RenderJob,
  WorkerHandle,
  WorkerReply,
} from '../../src/pool/pool.ts';

export interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(error: Error): void;
}

export function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** A render reply whose body lists `documents` document records. */
export function replyWith(documents: number, status = 200): WorkerReply {
  const body = JSON.stringify({
    html: '<p>x</p>',
    documents: Array.from({ length: documents }, (_, i) => ({ key: `d${i}` })),
  });
  return {
    status,
    headers: { 'content-type': 'application/json' },
    body: new TextEncoder().encode(body),
  };
}

export function jobFor(page: string, body = '{}'): RenderJob {
  return {
    page,
    url: `/__preview/render?path=${encodeURIComponent(page)}`,
    headers: { 'content-type': 'application/json' },
    body,
  };
}

/** What a step does. Returning undefined completes it at once. */
export interface Script {
  load?(worker: FakeWorker): Promise<void> | undefined;
  warm?(worker: FakeWorker): Promise<void> | undefined;
  render?(
    worker: FakeWorker,
    job: RenderJob,
    nth: number,
  ): Promise<WorkerReply> | undefined;
}

export class FakeWorker implements WorkerHandle {
  readonly id: number;
  readonly exited: Promise<void>;
  /** The jobs this worker rendered, in order. */
  readonly rendered: RenderJob[] = [];
  /** `terminate` calls, with their `force` flag. */
  readonly terminations: boolean[] = [];
  private readonly exit: () => void;
  private readonly harness: Harness;

  constructor(harness: Harness, id: number) {
    this.harness = harness;
    this.id = id;
    const exit = deferred<void>();
    this.exited = exit.promise;
    this.exit = () => exit.resolve();
  }

  load(): Promise<void> {
    return this.harness.step(this, 'load', () =>
      this.harness.script.load?.(this),
    );
  }

  warm(): Promise<void> {
    return this.harness.step(this, 'warm', () =>
      this.harness.script.warm?.(this),
    );
  }

  async render(job: RenderJob): Promise<WorkerReply> {
    this.rendered.push(job);
    this.harness.events.push(`w${this.id} render ${job.page}`);
    this.harness.enter();
    try {
      const scripted = this.harness.script.render?.(
        this,
        job,
        this.rendered.length,
      );
      return (await scripted) ?? replyWith(1);
    } finally {
      this.harness.leave();
    }
  }

  terminate(force = false): Promise<void> {
    this.terminations.push(force);
    return this.harness.step(this, 'exit', () => {
      this.exit();
      return undefined;
    });
  }

  /** How the worker ended, once it has. */
  exitReason: string | undefined;

  /** The worker ends on its own, as a crash does. */
  crash(reason?: string): void {
    this.exitReason = reason;
    this.exit();
  }
}

/** The factory the pool is given, and the log of everything the workers did. */
export class Harness {
  readonly workers: FakeWorker[] = [];
  /** `w1 load start`, `w1 load end`, `w2 render /`, ... in the order they happened. */
  readonly events: string[] = [];
  /** The most lifecycle steps (load, warm, exit) that ran at once. */
  maxConcurrentSteps = 0;
  /** The most steps of any kind, renders too, that ran at once. */
  maxConcurrentAll = 0;
  script: Script;
  private running = 0;
  private runningAll = 0;

  constructor(script: Script = {}) {
    this.script = script;
  }

  readonly createWorker = (): WorkerHandle => {
    const worker = new FakeWorker(this, this.workers.length + 1);
    this.workers.push(worker);
    return worker;
  };

  async step(
    worker: FakeWorker,
    name: string,
    action: () => Promise<void> | undefined,
  ): Promise<void> {
    this.running += 1;
    this.maxConcurrentSteps = Math.max(this.maxConcurrentSteps, this.running);
    this.enter();
    this.events.push(`w${worker.id} ${name} start`);
    try {
      await action();
    } finally {
      this.running -= 1;
      this.leave();
      this.events.push(`w${worker.id} ${name} end`);
    }
  }

  enter(): void {
    this.runningAll += 1;
    this.maxConcurrentAll = Math.max(this.maxConcurrentAll, this.runningAll);
  }

  leave(): void {
    this.runningAll -= 1;
  }
}

/** Lets the promise chains of the pool run. */
export async function settle(times = 8): Promise<void> {
  for (let i = 0; i < times; i++) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}
