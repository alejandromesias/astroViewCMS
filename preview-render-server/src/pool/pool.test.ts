import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deferred,
  Harness,
  jobFor,
  replyWith,
  settle,
} from '../../test/support/fake-pool-workers.ts';
import { PoolError } from './errors.ts';
import {
  CHECK_JOB,
  createRenderPool,
  documentCount,
  type PoolOptions,
  type RenderPool,
  type WorkerReply,
} from './pool.ts';

const text = (value: unknown, status = 200): WorkerReply => ({
  status,
  headers: {},
  body: new TextEncoder().encode(
    typeof value === 'string' ? value : JSON.stringify(value),
  ),
});

function poolOf(
  harness: Harness,
  mode: PoolOptions['mode'],
  extra: Partial<PoolOptions> = {},
): RenderPool {
  return createRenderPool({
    mode,
    createWorker: harness.createWorker,
    log: () => undefined,
    ...extra,
  });
}

/** What the promise ended with, once it has: the value, or the PoolError's code. */
async function outcome(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return 'ok';
  } catch (error) {
    return error instanceof PoolError ? error.code : String(error);
  }
}

describe('documentCount', () => {
  it('counts the documents of a 200 answer', () => {
    expect(documentCount(replyWith(0))).toBe(0);
    expect(documentCount(replyWith(7))).toBe(7);
  });

  it.each([
    ['a 404', replyWith(3, 404)],
    ['a 422', replyWith(3, 422)],
    ['text that is not JSON', text('<html>')],
    ['JSON null', text('null')],
    ['a JSON array', text('[1,2]')],
    ['a body without documents', text({ html: 'x' })],
    ['documents that is not a list', text({ documents: 'abc' })],
    ['documents as an object', text({ documents: { length: 3 } })],
  ])('is undefined for %s', (_name, reply) => {
    expect(documentCount(reply)).toBeUndefined();
  });
});

describe('createRenderPool: modes', () => {
  it.each([
    ['fresh', 'fresh'],
    ['shared', 'shared'],
    ['auto', null],
  ] as const)(
    'configured %s starts as effective %s',
    (configured, effective) => {
      const pool = poolOf(new Harness(), configured);
      expect(pool.mode()).toEqual({ configured, effective, spares: 2 });
    },
  );
});

describe('createRenderPool: fresh', () => {
  it('renders each page in a worker of its own and ends it', async () => {
    const harness = new Harness();
    const pool = poolOf(harness, 'fresh');
    await pool.warm();
    await settle();
    const answers = [];
    for (const page of ['/a', '/b', '/c']) {
      answers.push(await pool.render(jobFor(page)));
      await settle();
    }
    expect(answers.map((a) => a.mode)).toEqual(['fresh', 'fresh', 'fresh']);
    const rendering = harness.workers.filter((w) => w.rendered.length > 0);
    expect(rendering.map((w) => w.rendered.map((j) => j.page))).toEqual([
      ['/a'],
      ['/b'],
      ['/c'],
    ]);
    // Each worker that rendered was ended: gracefully, as it answered.
    for (const worker of rendering)
      expect(worker.terminations).toEqual([false]);
  });

  it('answers with the reply of the worker', async () => {
    const harness = new Harness({
      render: () => Promise.resolve(text({ documents: [] }, 201)),
    });
    const pool = poolOf(harness, 'fresh');
    const answer = await pool.render(jobFor('/'));
    expect(answer.status).toBe(201);
    expect(new TextDecoder().decode(answer.body)).toBe('{"documents":[]}');
    expect(answer.mode).toBe('fresh');
  });

  it('keeps two spares: loaded and warmed one at a time', async () => {
    const harness = new Harness();
    const pool = poolOf(harness, 'fresh');
    await pool.warm();
    await settle();
    expect(harness.workers).toHaveLength(2);
    expect(harness.maxConcurrentSteps).toBe(1);
    expect(harness.events).toEqual([
      'w1 load start',
      'w1 load end',
      'w2 load start',
      'w2 load end',
      'w1 warm start',
      'w1 warm end',
      'w2 warm start',
      'w2 warm end',
    ]);
  });

  it('starts the spare of a render that finds none, and replaces the spare it takes', async () => {
    const harness = new Harness();
    const pool = poolOf(harness, 'fresh');
    await pool.render(jobFor('/'));
    await settle();
    // One cold worker for the render, then two spares.
    expect(harness.workers.map((w) => w.rendered.length)).toEqual([1, 0, 0]);
    expect(harness.workers[0]?.terminations).toEqual([false]);
  });

  it('never waits for a warm-up: it takes a loaded worker and skips its warm-up', async () => {
    const warmGate = deferred<void>();
    const harness = new Harness({ warm: () => warmGate.promise });
    const pool = poolOf(harness, 'fresh');
    await pool.warm();
    await settle();
    // w1 is warming (held), w2 is loaded and waits for its turn.
    const answer = await pool.render(jobFor('/p'));
    expect(answer.status).toBe(200);
    // The worker taken is the one that was warming, not the loaded one.
    expect(harness.workers[0]?.rendered).toHaveLength(1);
    expect(harness.workers[1]?.rendered).toHaveLength(0);
    warmGate.resolve();
    await settle();
    // w2's warm-up never ran: it was only loaded when w1 held the lifecycle, and a worker taken is not warmed.
    expect(harness.maxConcurrentSteps).toBe(1);
  });

  it('prefers a ready spare to a warming one, and a warming one to a loaded one', async () => {
    const gates = [deferred<void>(), deferred<void>()];
    const harness = new Harness({
      warm: (w) => gates[w.id - 1]?.promise,
    });
    const pool = poolOf(harness, 'fresh', { spares: 3 });
    await pool.warm();
    await settle();
    gates[0]?.resolve(); // w1 is ready; w2 is warming; w3 is loaded
    await settle();
    await pool.render(jobFor('/one'));
    expect(harness.workers[0]?.rendered).toHaveLength(1);
    await pool.render(jobFor('/two'));
    expect(harness.workers[1]?.rendered).toHaveLength(1);
    expect(harness.workers[2]?.rendered).toHaveLength(0);
  });

  it('serializes every load, warm-up and exit through a burst of renders', async () => {
    const harness = new Harness();
    const pool = poolOf(harness, 'fresh');
    await pool.warm();
    const done = [];
    for (let i = 0; i < 6; i++) {
      done.push(pool.render(jobFor(`/page-${i}`)));
      await settle(2);
    }
    await Promise.all(done.map(outcome));
    await settle();
    expect(harness.maxConcurrentSteps).toBe(1);
  });

  it('puts the exit of a used worker before the warm-up of a spare that waits', async () => {
    const loadGate = deferred<void>();
    const harness = new Harness({
      load: (w) => (w.id === 3 ? loadGate.promise : undefined),
    });
    const pool = poolOf(harness, 'fresh');
    await pool.warm();
    await settle();
    // The render takes w1; w3 starts loading (held) to replace it.
    await pool.render(jobFor('/x'));
    await settle();
    harness.events.length = 0;
    loadGate.resolve();
    await settle();
    expect(harness.events).toEqual([
      'w3 load end',
      'w1 exit start',
      'w1 exit end',
      'w3 warm start',
      'w3 warm end',
    ]);
  });

  it('stops a worker that the render left in doubt, by force', async () => {
    const harness = new Harness({
      render: () =>
        Promise.reject(new Error('The render worker exited with code 3')),
    });
    const pool = poolOf(harness, 'fresh');
    await expect(pool.render(jobFor('/'))).rejects.toMatchObject({
      code: 'render-worker-failed',
      message: 'The render worker exited with code 3',
    });
    await settle();
    expect(harness.workers[0]?.terminations).toEqual([true]);
  });

  it('removes a spare that ends on its own, and starts a new one at the next render', async () => {
    const harness = new Harness();
    const pool = poolOf(harness, 'fresh');
    await pool.warm();
    await settle();
    harness.workers[0]?.crash();
    harness.workers[1]?.crash();
    await settle();
    await pool.render(jobFor('/'));
    await settle();
    const rendering = harness.workers.filter((w) => w.rendered.length > 0);
    expect(rendering).toHaveLength(1);
    expect(rendering[0]?.id).toBe(3);
  });
});

describe('createRenderPool: one render per page, the newest waits', () => {
  it('replaces a waiting render with a newer one and answers the old one superseded', async () => {
    const gate = deferred<WorkerReply>();
    const harness = new Harness({
      render: (_w, _job, nth) => (nth === 1 ? gate.promise : undefined),
    });
    const pool = poolOf(harness, 'shared');
    const first = pool.render(jobFor('/p', '"first"'));
    await settle();
    const second = pool.render(jobFor('/p', '"second"'));
    const third = pool.render(jobFor('/p', '"third"'));
    await expect(second).rejects.toMatchObject({
      code: 'superseded',
      message: 'A newer render of /p replaced this one',
    });
    gate.resolve(replyWith(1));
    await first;
    await third;
    expect(harness.workers[0]?.rendered.map((j) => j.body)).toEqual([
      '"first"',
      '"third"',
    ]);
  });

  it('runs at most two renders for a burst of ten requests for one page', async () => {
    const gate = deferred<WorkerReply>();
    const harness = new Harness({
      render: (_w, _job, nth) => (nth === 1 ? gate.promise : undefined),
    });
    const pool = poolOf(harness, 'shared');
    const requests = Array.from({ length: 10 }, (_, i) =>
      outcome(pool.render(jobFor('/burst', `"${i}"`))),
    );
    await settle();
    gate.resolve(replyWith(1));
    const results = await Promise.all(requests);
    expect(results.filter((r) => r === 'ok')).toHaveLength(2);
    expect(results.filter((r) => r === 'superseded')).toHaveLength(8);
    expect(harness.workers[0]?.rendered.map((j) => j.body)).toEqual([
      '"0"',
      '"9"',
    ]);
  });

  it('keeps one waiting render per page, and runs the waiting ones in the order they came', async () => {
    const gate = deferred<WorkerReply>();
    const harness = new Harness({
      render: (_w, _job, nth) => (nth === 1 ? gate.promise : undefined),
    });
    const pool = poolOf(harness, 'shared');
    const running = pool.render(jobFor('/a'));
    await settle();
    const b = pool.render(jobFor('/b'));
    const c = pool.render(jobFor('/c'));
    const a2 = pool.render(jobFor('/a'));
    gate.resolve(replyWith(1));
    await Promise.all([running, b, c, a2]);
    expect(harness.workers[0]?.rendered.map((j) => j.page)).toEqual([
      '/a',
      '/b',
      '/c',
      '/a',
    ]);
  });

  it('runs a waiting render when the running one fails', async () => {
    const harness = new Harness({
      render: (w, _job, nth) =>
        w.id === 1 && nth === 1
          ? Promise.reject(new Error('worker died'))
          : undefined,
    });
    const pool = poolOf(harness, 'shared');
    const first = outcome(pool.render(jobFor('/p')));
    const second = outcome(pool.render(jobFor('/p')));
    expect(await first).toBe('render-worker-failed');
    expect(await second).toBe('ok');
  });
});

describe('createRenderPool: timeout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('stops a render that runs too long and answers render-timeout', async () => {
    const harness = new Harness({
      render: () => new Promise<never>(() => undefined),
    });
    const pool = poolOf(harness, 'fresh', { renderTimeoutMs: 10_000 });
    const answer = pool.render(jobFor('/slow'));
    const result = expect(answer).rejects.toMatchObject({
      code: 'render-timeout',
      message: 'The render of /slow took more than 10 s and was stopped',
    });
    await vi.advanceTimersByTimeAsync(9_999);
    expect(harness.workers[0]?.terminations).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await result;
    await vi.advanceTimersByTimeAsync(0);
    expect(harness.workers[0]?.terminations).toEqual([true]);
  });

  it('does not time out a render that answers in time', async () => {
    const harness = new Harness({
      render: async () => {
        await new Promise((resolve) => setTimeout(resolve, 9_000));
        return replyWith(1);
      },
    });
    const pool = poolOf(harness, 'shared', { renderTimeoutMs: 10_000 });
    const answer = pool.render(jobFor('/slow'));
    await vi.advanceTimersByTimeAsync(9_000);
    expect((await answer).status).toBe(200);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(harness.workers[0]?.terminations).toEqual([]);
  });

  it('replaces a shared worker that timed out, at the next render', async () => {
    const harness: Harness = new Harness({
      render: (_w, _job, nth) =>
        nth === 1 && harness.workers.length === 1
          ? new Promise<never>(() => undefined)
          : undefined,
    });
    const pool = poolOf(harness, 'shared', { renderTimeoutMs: 1_000 });
    const slow = expect(pool.render(jobFor('/p'))).rejects.toMatchObject({
      code: 'render-timeout',
    });
    await vi.advanceTimersByTimeAsync(1_000);
    await slow;
    const next = pool.render(jobFor('/p'));
    await vi.advanceTimersByTimeAsync(0);
    expect((await next).status).toBe(200);
    expect(harness.workers).toHaveLength(2);
    expect(harness.workers[0]?.terminations).toEqual([true]);
  });

  it('stops a worker whose load takes longer than the step limit', async () => {
    const harness = new Harness({
      load: () => new Promise<never>(() => undefined),
    });
    const pool = poolOf(harness, 'shared', { stepTimeoutMs: 5_000 });
    const answer = expect(pool.render(jobFor('/'))).rejects.toMatchObject({
      code: 'render-worker-failed',
      message: 'The worker did not load in time',
    });
    await vi.advanceTimersByTimeAsync(5_000);
    await answer;
    expect(harness.workers[0]?.terminations).toEqual([true]);
  });
});

describe('createRenderPool: a worker that fails to load', () => {
  let now = 0;
  beforeEach(() => {
    now = 1_000_000;
  });

  function failingPool(mode: PoolOptions['mode'], failures: number) {
    const harness = new Harness({
      load: (w) =>
        w.id <= failures
          ? Promise.reject(new Error("Cannot find module 'left-pad'\n    at x"))
          : undefined,
    });
    const logged: string[] = [];
    const pool = poolOf(harness, mode, {
      now: () => now,
      log: (m) => logged.push(m),
    });
    return { harness, pool, logged };
  }

  it('answers render-worker-failed with the first error line and a Retry-After of 1 s', async () => {
    const { pool, logged } = failingPool('shared', 99);
    const error = await pool.render(jobFor('/')).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PoolError);
    expect(error).toMatchObject({
      code: 'render-worker-failed',
      message: "Cannot find module 'left-pad'",
      retryAfterSeconds: 1,
    });
    expect(logged).toEqual([
      "[preview] a render worker failed to load: Cannot find module 'left-pad'",
    ]);
  });

  it('answers at once while it backs off, without starting a worker', async () => {
    const { harness, pool } = failingPool('shared', 99);
    await outcome(pool.render(jobFor('/')));
    expect(harness.workers).toHaveLength(1);
    now += 400;
    const error = await pool.render(jobFor('/')).catch((e: unknown) => e);
    expect(error).toMatchObject({
      code: 'render-worker-failed',
      message: "Cannot find module 'left-pad'",
      retryAfterSeconds: 1,
    });
    now += 599;
    await outcome(pool.render(jobFor('/')));
    expect(harness.workers).toHaveLength(1);
  });

  it('renders on a healthy spare while another spare backs off', async () => {
    const harness = new Harness({
      load: (w) =>
        w.id === 2
          ? Promise.reject(new Error("Cannot find module 'left-pad'\n    at x"))
          : undefined,
    });
    const pool = poolOf(harness, 'fresh', { now: () => now });
    await pool.warm();
    await settle();
    // The backoff holds no render back while a usable spare exists.
    expect(await outcome(pool.render(jobFor('/')))).toBe('ok');
    expect(harness.workers[0]?.rendered).toHaveLength(1);
  });

  it('tries again after 1, 2, 4 s, up to 30 s, and does not try by itself', async () => {
    const { harness, pool } = failingPool('shared', 99);
    const waits: number[] = [];
    for (let attempt = 1; attempt <= 8; attempt++) {
      const error = (await pool
        .render(jobFor('/'))
        .catch((e: unknown) => e)) as PoolError;
      waits.push(error.retryAfterSeconds ?? -1);
      expect(harness.workers).toHaveLength(attempt);
      now += (error.retryAfterSeconds ?? 0) * 1000;
    }
    expect(waits).toEqual([1, 2, 4, 8, 16, 30, 30, 30]);
    await settle();
    expect(harness.workers).toHaveLength(8); // nothing started on its own
  });

  it('forgets the failures once a worker loads', async () => {
    const { harness, pool } = failingPool('shared', 2);
    await outcome(pool.render(jobFor('/')));
    now += 1000;
    await outcome(pool.render(jobFor('/')));
    now += 2000;
    expect((await pool.render(jobFor('/'))).status).toBe(200);
    expect(harness.workers).toHaveLength(3);
    // The shared worker ends; the failure of the next load starts again at 1 s.
    harness.workers[2]?.crash();
    await settle();
    harness.script.load = () => Promise.reject(new Error('again'));
    const error = await pool.render(jobFor('/')).catch((e: unknown) => e);
    expect(error).toMatchObject({ message: 'again', retryAfterSeconds: 1 });
  });

  it('starts no spare while it backs off, under fresh', async () => {
    const { harness, pool } = failingPool('fresh', 99);
    // The first render starts the two spares and a worker of its own: three loads fail in a row (a 4 s wait).
    await outcome(pool.render(jobFor('/')));
    await settle();
    expect(harness.workers).toHaveLength(3);
    now += 3999;
    expect(await outcome(pool.render(jobFor('/')))).toBe(
      'render-worker-failed',
    );
    await settle();
    expect(harness.workers).toHaveLength(3);
    now += 1;
    await outcome(pool.render(jobFor('/')));
    await settle();
    expect(harness.workers.length).toBeGreaterThan(3);
  });

  it('answers a warm call with the failure under shared', async () => {
    const { pool } = failingPool('shared', 99);
    await expect(pool.warm()).rejects.toMatchObject({
      code: 'render-worker-failed',
    });
  });
});

describe('createRenderPool: shared', () => {
  it('renders every request in one worker, loaded and warm before the first render', async () => {
    const harness = new Harness();
    const pool = poolOf(harness, 'shared');
    const answers = [];
    for (const page of ['/a', '/b', '/a']) {
      answers.push(await pool.render(jobFor(page)));
    }
    expect(answers.map((a) => a.mode)).toEqual(['shared', 'shared', 'shared']);
    expect(harness.workers).toHaveLength(1);
    expect(harness.workers[0]?.rendered.map((j) => j.page)).toEqual([
      '/a',
      '/b',
      '/a',
    ]);
    expect(harness.events.slice(0, 5)).toEqual([
      'w1 load start',
      'w1 load end',
      'w1 warm start',
      'w1 warm end',
      'w1 render /a',
    ]);
  });

  it('replaces the worker when it ends', async () => {
    const harness = new Harness();
    const pool = poolOf(harness, 'shared');
    await pool.render(jobFor('/'));
    harness.workers[0]?.crash();
    await settle();
    await pool.render(jobFor('/'));
    expect(harness.workers).toHaveLength(2);
    expect(harness.workers[1]?.rendered).toHaveLength(1);
  });

  it('retires the worker when a render fails, and reports the failure', async () => {
    const harness: Harness = new Harness({
      render: (_w, _job, nth) =>
        harness.workers.length === 1 && nth === 1
          ? Promise.reject(new Error('The render worker exited with code 1'))
          : undefined,
    });
    const pool = poolOf(harness, 'shared');
    await expect(pool.render(jobFor('/'))).rejects.toMatchObject({
      code: 'render-worker-failed',
      message: 'The render worker exited with code 1',
    });
    await settle();
    expect(harness.workers[0]?.terminations).toEqual([true]);
    await pool.render(jobFor('/'));
    expect(harness.workers).toHaveLength(2);
  });

  it('warms the shared worker on a warm call and answers when it is warm', async () => {
    const warmGate = deferred<void>();
    const harness = new Harness({ warm: () => warmGate.promise });
    const pool = poolOf(harness, 'shared');
    let warmed = false;
    const call = pool.warm().then(() => {
      warmed = true;
    });
    await settle();
    expect(warmed).toBe(false);
    warmGate.resolve();
    await call;
    expect(warmed).toBe(true);
    expect(harness.workers).toHaveLength(1);
  });

  it('still renders when the warm-up fails', async () => {
    const harness = new Harness({
      warm: () => Promise.reject(new Error('highlighter missing')),
    });
    const logged: string[] = [];
    const pool = poolOf(harness, 'shared', { log: (m) => logged.push(m) });
    expect((await pool.render(jobFor('/'))).status).toBe(200);
    expect(logged).toEqual([
      '[preview] a render worker did not warm up: highlighter missing',
    ]);
  });

  it('never compares documents under shared', async () => {
    const counts = [7, 0, 0];
    const harness = new Harness({
      render: (_w, _job, nth) =>
        Promise.resolve(replyWith(counts[nth - 1] ?? 0)),
    });
    const pool = poolOf(harness, 'shared');
    for (let i = 0; i < 3; i++) {
      expect((await pool.render(jobFor('/'))).mode).toBe('shared');
    }
    expect(harness.workers).toHaveLength(1);
    expect(pool.mode().effective).toBe('shared');
  });
});

describe('createRenderPool: renders beside the lifecycle', () => {
  it('lets a render run while a spare warms, and a warm-up in progress does not hold it', async () => {
    const warmGate = deferred<void>();
    const harness = new Harness({ warm: () => warmGate.promise });
    const pool = poolOf(harness, 'fresh');
    await pool.warm();
    await settle();
    const answer = await pool.render(jobFor('/p'));
    expect(answer.status).toBe(200);
    expect(harness.maxConcurrentAll).toBeGreaterThan(1);
    warmGate.resolve();
  });
});

describe('createRenderPool: stats', () => {
  it('counts a worker that ends on its own, and not one the pool stopped', async () => {
    const logged: string[] = [];
    const harness = new Harness();
    const pool = poolOf(harness, 'fresh', { log: (m) => logged.push(m) });
    await pool.warm();
    await settle();
    expect(pool.stats()).toEqual({ crashes: 0 });
    await pool.render(jobFor('/x'));
    await settle();
    expect(pool.stats()).toEqual({ crashes: 0 });
    harness.workers.find((w) => w.rendered.length === 0)?.crash();
    await settle();
    expect(pool.stats()).toEqual({ crashes: 1 });
    expect(logged).toEqual([
      '[preview] a render worker ended on its own (reason unknown)',
    ]);
  });

  it('counts a shared worker that crashes, recovers with a new one, and does not count the end of the pool', async () => {
    const harness = new Harness();
    const pool = poolOf(harness, 'shared');
    await pool.render(jobFor('/'));
    harness.workers[0]?.crash();
    await settle();
    expect(pool.stats()).toEqual({ crashes: 1 });
    expect((await pool.render(jobFor('/'))).status).toBe(200);
    await pool.close();
    await settle();
    expect(pool.stats()).toEqual({ crashes: 1 });
  });

  it('logs how the worker ended', async () => {
    const logged: string[] = [];
    const harness = new Harness();
    const pool = poolOf(harness, 'shared', { log: (m) => logged.push(m) });
    await pool.render(jobFor('/'));
    harness.workers[0]?.crash('3221225477');
    await settle();
    expect(logged).toEqual([
      '[preview] a render worker ended on its own (3221225477)',
    ]);
  });

  it('counts a cold worker that crashes', async () => {
    const harness = new Harness();
    const pool = poolOf(harness, 'fresh', { spares: 0 });
    await pool.render(jobFor('/'));
    await settle();
    expect(harness.workers).toHaveLength(1);
    expect(pool.stats()).toEqual({ crashes: 0 });
  });
});

describe('createRenderPool: no spares', () => {
  it('starts a worker for each render and keeps none waiting', async () => {
    const harness = new Harness();
    const pool = poolOf(harness, 'fresh', { spares: 0 });
    await pool.warm();
    await pool.render(jobFor('/a'));
    await pool.render(jobFor('/b'));
    await settle();
    expect(harness.workers.map((w) => w.rendered.length)).toEqual([1, 1]);
  });

  it('keeps one spare when asked for one', async () => {
    const harness = new Harness();
    const pool = poolOf(harness, 'fresh', { spares: 1 });
    await pool.warm();
    await settle();
    expect(harness.workers).toHaveLength(1);
  });
});

describe('createRenderPool: the editing session', () => {
  const IDLE = 1000;

  beforeEach(() => {
    // Only the timers: settle() waits on setImmediate.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  const idlePool = (
    harness: Harness,
    mode: PoolOptions['mode'],
    extra: Partial<PoolOptions> = {},
  ) => poolOf(harness, mode, { idleMs: IDLE, ...extra });

  it.each(['fresh', 'shared', 'auto'] as const)(
    'keeps no worker before the first call, under %s',
    async (mode) => {
      const harness = new Harness();
      idlePool(harness, mode);
      await advance(5 * IDLE);
      await settle();
      expect(harness.workers).toEqual([]);
    },
  );

  it('ends the session after the idle time with no call, and the spares exit', async () => {
    const logged: string[] = [];
    const harness = new Harness();
    const pool = idlePool(harness, 'fresh', { log: (m) => logged.push(m) });
    await pool.warm();
    await settle();
    expect(harness.workers).toHaveLength(2);
    await advance(IDLE - 1);
    await settle();
    expect(harness.workers.map((w) => w.terminations)).toEqual([[], []]);
    await advance(1);
    await settle();
    // Gracefully, as a worker the pool asked to stop: not a crash.
    expect(harness.workers.map((w) => w.terminations)).toEqual([
      [false],
      [false],
    ]);
    expect(pool.stats()).toEqual({ crashes: 0 });
    expect(logged).toEqual([
      '[preview] the editing session ended: the render workers exit',
    ]);
  });

  it('starts the spares again when the editor warms after the session ended', async () => {
    const harness = new Harness();
    const pool = idlePool(harness, 'fresh');
    await pool.warm();
    await settle();
    await advance(IDLE);
    await settle();
    expect(harness.workers).toHaveLength(2);
    await pool.warm();
    await settle();
    expect(harness.workers).toHaveLength(4);
    // The new spares are loaded and warmed one at a time, and the old ones are gone.
    expect(harness.maxConcurrentSteps).toBe(1);
    expect(harness.workers.slice(2).map((w) => w.terminations)).toEqual([
      [],
      [],
    ]);
    expect(harness.events.filter((e) => e.endsWith('warm end')).length).toBe(4);
  });

  it('keeps the session while a shared warm-up runs past the idle time', async () => {
    const gate = deferred<void>();
    const harness = new Harness({ load: () => gate.promise });
    const pool = idlePool(harness, 'shared');
    const warming = pool.warm();
    await advance(3 * IDLE);
    await settle();
    expect(harness.workers[0]?.terminations).toEqual([]);
    gate.resolve();
    await warming;
    await settle();
    expect(harness.workers[0]?.terminations).toEqual([]);
    // The idle time counts from the end of the warm-up.
    await advance(IDLE - 1);
    await settle();
    expect(harness.workers[0]?.terminations).toEqual([]);
    await advance(1);
    await settle();
    expect(harness.workers[0]?.terminations).toEqual([false]);
  });

  it('restarts the idle time at every render and every warm call', async () => {
    const harness = new Harness();
    const pool = idlePool(harness, 'fresh');
    await pool.warm();
    await settle();
    await advance(IDLE - 100);
    await pool.render(jobFor('/a'));
    await settle();
    await advance(IDLE - 100);
    await pool.warm();
    await advance(IDLE - 100);
    await settle();
    // Nearly three idle times since the first call, and the session lives: no spare was ended by the timer.
    const spareTerminations = harness.workers
      .filter((w) => w.rendered.length === 0)
      .map((w) => w.terminations);
    expect(spareTerminations.every((t) => t.length === 0)).toBe(true);
    await advance(100);
    await settle();
    expect(
      harness.workers
        .filter((w) => w.rendered.length === 0)
        .every((w) => w.terminations.length === 1),
    ).toBe(true);
  });

  it('keeps the session while a render still runs, and ends it one idle time after', async () => {
    const gate = deferred<WorkerReply>();
    const harness = new Harness({
      render: (_w, _job, nth) => (nth === 1 ? gate.promise : undefined),
    });
    const pool = idlePool(harness, 'shared', { renderTimeoutMs: 10 * IDLE });
    const request = pool.render(jobFor('/slow'));
    await advance(3 * IDLE);
    await settle();
    expect(harness.workers[0]?.terminations).toEqual([]);
    gate.resolve(replyWith(1));
    await request;
    await advance(IDLE - 1);
    await settle();
    expect(harness.workers[0]?.terminations).toEqual([]);
    await advance(1);
    await settle();
    expect(harness.workers[0]?.terminations).toEqual([false]);
  });

  it('ends the shared worker too, and the next render starts a new one', async () => {
    const harness = new Harness();
    const pool = idlePool(harness, 'shared');
    await pool.render(jobFor('/'));
    await advance(IDLE);
    await settle();
    expect(harness.workers[0]?.terminations).toEqual([false]);
    expect((await pool.render(jobFor('/'))).mode).toBe('shared');
    expect(harness.workers).toHaveLength(2);
    expect(harness.workers[1]?.rendered).toHaveLength(1);
    expect(pool.stats()).toEqual({ crashes: 0 });
  });

  it('renders on a worker after the idle time, and restarts the spares behind it', async () => {
    const harness = new Harness();
    const pool = idlePool(harness, 'fresh');
    await pool.warm();
    await settle();
    await advance(IDLE);
    await settle();
    expect((await pool.render(jobFor('/after-idle'))).status).toBe(200);
    await settle();
    // One worker rendered; the session began again, so two spares were started behind it.
    expect(harness.workers.filter((w) => w.rendered.length > 0)).toHaveLength(
      1,
    );
    expect(harness.workers.length).toBeGreaterThanOrEqual(4);
  });

  it('keeps what auto decided: no new check after the session, and a fresh site gets its spares back', async () => {
    const harness = new Harness({
      render: (_w, job, nth) =>
        job.page === '/'
          ? Promise.resolve(replyWith(nth === 1 ? 7 : 0))
          : undefined,
    });
    const pool = idlePool(harness, 'auto');
    await pool.warm();
    await settle();
    expect(pool.mode().effective).toBe('fresh');
    await advance(IDLE);
    await settle();
    const before = harness.workers.length;
    await pool.warm();
    await settle();
    expect(pool.mode().effective).toBe('fresh');
    expect(harness.workers.slice(before)).toHaveLength(2);
    expect(
      harness.workers.slice(before).every((w) => w.rendered.length === 0),
    ).toBe(true);
  });

  it('keeps a shared site in shared after the session, and does not check again', async () => {
    const harness = new Harness({
      render: () => Promise.resolve(replyWith(3)),
    });
    const pool = idlePool(harness, 'auto');
    await pool.warm();
    await settle();
    expect(pool.mode().effective).toBe('shared');
    await advance(IDLE);
    await settle();
    await pool.warm();
    await settle();
    const homeRenders = harness.workers
      .flatMap((w) => w.rendered)
      .filter((j) => j.page === '/');
    expect(homeRenders).toHaveLength(2);
    expect(pool.mode().effective).toBe('shared');
  });

  it('does not end the session while auto has not decided', async () => {
    const gate = deferred<WorkerReply>();
    const harness = new Harness({
      render: (_w, _job, nth) => (nth === 1 ? gate.promise : undefined),
    });
    const pool = idlePool(harness, 'auto', { renderTimeoutMs: 100 * IDLE });
    void pool.warm();
    await advance(3 * IDLE);
    await settle();
    expect(harness.workers[0]?.terminations).toEqual([]);
    gate.resolve(replyWith(1));
    await settle();
    expect(pool.mode().effective).toBe('shared');
  });

  it('close stops the timer: nothing is logged or ended by it afterwards', async () => {
    const logged: string[] = [];
    const harness = new Harness();
    const pool = idlePool(harness, 'fresh', { log: (m) => logged.push(m) });
    await pool.warm();
    await settle();
    await pool.close();
    const terminations = harness.workers.map((w) => w.terminations.length);
    await advance(5 * IDLE);
    await settle();
    expect(logged).toEqual([]);
    expect(harness.workers.map((w) => w.terminations.length)).toEqual(
      terminations,
    );
  });

  it('lasts 15 minutes by default', async () => {
    const harness = new Harness();
    const pool = poolOf(harness, 'shared');
    await pool.render(jobFor('/'));
    await advance(15 * 60_000 - 1);
    await settle();
    expect(harness.workers[0]?.terminations).toEqual([]);
    await advance(1);
    await settle();
    expect(harness.workers[0]?.terminations).toEqual([false]);
  });
});

describe('createRenderPool: close, forced exits and the spare count', () => {
  it('does not start a child for a render that was queued when the pool closed', async () => {
    const gate = deferred<WorkerReply>();
    const harness = new Harness({
      render: (_w, _job, nth) => (nth === 1 ? gate.promise : undefined),
    });
    const pool = poolOf(harness, 'fresh', { spares: 0 });
    const running = outcome(pool.render(jobFor('/a')));
    await settle();
    const queued = pool.render(jobFor('/b')).catch((e: unknown) => e);
    const closing = pool.close();
    gate.resolve(replyWith(1));
    await running;
    await closing;
    expect(await queued).toMatchObject({
      code: 'render-worker-failed',
      message: 'The preview node is shutting down',
    });
    expect(harness.workers).toHaveLength(1);
  });

  it('does not start the shared worker for a render that was queued when the pool closed', async () => {
    const gate = deferred<WorkerReply>();
    const harness = new Harness({
      render: (_w, _job, nth) => (nth === 1 ? gate.promise : undefined),
    });
    const pool = poolOf(harness, 'shared');
    const running = outcome(pool.render(jobFor('/a')));
    await settle();
    const queued = pool.render(jobFor('/b')).catch((e: unknown) => e);
    await pool.close();
    gate.resolve(replyWith(1));
    await running;
    expect(await queued).toMatchObject({
      message: 'The preview node is shutting down',
    });
    expect(harness.workers).toHaveLength(1);
  });

  it('kills a worker that timed out at once, without waiting behind a spare that is still loading', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const loadGate = deferred<void>();
      const harness = new Harness({
        load: (w) => (w.id === 2 ? loadGate.promise : undefined),
        render: () => new Promise<never>(() => undefined),
      });
      const pool = poolOf(harness, 'fresh', {
        spares: 1,
        renderTimeoutMs: 1000,
      });
      await pool.warm();
      await settle();
      const answer = expect(pool.render(jobFor('/slow'))).rejects.toMatchObject(
        {
          code: 'render-timeout',
        },
      );
      await settle();
      // w1 took the render and w2 is loading (held): the lifecycle is busy.
      await vi.advanceTimersByTimeAsync(1000);
      await answer;
      await settle();
      expect(harness.workers[0]?.terminations).toEqual([true]);
      loadGate.resolve();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([0, 1, 2])('reports the spare count it was given: %i', (spares) => {
    const pool = poolOf(new Harness(), 'fresh', { spares });
    expect(pool.mode().spares).toBe(spares);
  });

  it('keeps two spares by default', () => {
    expect(poolOf(new Harness(), 'auto').mode().spares).toBe(2);
  });
});

describe('createRenderPool: fresh warm call', () => {
  it('answers at once and starts the spares', async () => {
    const warmGate = deferred<void>();
    const harness = new Harness({ warm: () => warmGate.promise });
    const pool = poolOf(harness, 'fresh');
    await pool.warm();
    await settle();
    expect(harness.workers).toHaveLength(2);
    warmGate.resolve();
  });
});

describe('createRenderPool: auto', () => {
  /** A script that lists `counts[n]` documents for the n-th render of each page (counted per page, across workers). */
  function perPage(counts: Record<string, number[]>) {
    const seen = new Map<string, number>();
    return (_w: unknown, job: { page: string }) => {
      const n = seen.get(job.page) ?? 0;
      seen.set(job.page, n + 1);
      const list = counts[job.page] ?? [1];
      return Promise.resolve(
        replyWith(list[Math.min(n, list.length - 1)] ?? 0),
      );
    };
  }

  it('checks the home page twice in the shared worker, and stays shared when the documents stay', async () => {
    const harness = new Harness({ render: perPage({ '/': [5, 5] }) });
    const pool = poolOf(harness, 'auto');
    expect(pool.mode()).toEqual({
      configured: 'auto',
      effective: null,
      spares: 2,
    });
    const answer = await pool.render(jobFor('/blog'));
    expect(answer.mode).toBe('shared');
    expect(pool.mode()).toEqual({
      configured: 'auto',
      effective: 'shared',
      spares: 2,
    });
    expect(harness.workers).toHaveLength(1);
    expect(harness.workers[0]?.rendered.map((j) => j.page)).toEqual([
      '/',
      '/',
      '/blog',
    ]);
    expect(harness.workers[0]?.rendered[0]).toEqual(CHECK_JOB);
  });

  it('switches to fresh when the second render of the home page reads fewer documents', async () => {
    const harness = new Harness({ render: perPage({ '/': [7, 0] }) });
    const logged: string[] = [];
    const pool = poolOf(harness, 'auto', { log: (m) => logged.push(m) });
    const answer = await pool.render(jobFor('/blog'));
    expect(answer.mode).toBe('fresh');
    expect(pool.mode()).toEqual({
      configured: 'auto',
      effective: 'fresh',
      spares: 2,
    });
    // The shared worker rendered the check, ended, and the request ran in another worker.
    expect(harness.workers[0]?.rendered.map((j) => j.page)).toEqual(['/', '/']);
    expect(harness.workers[0]?.terminations).toEqual([true]);
    const other = harness.workers.find((w) =>
      w.rendered.some((j) => j.page === '/blog'),
    );
    expect(other?.id).not.toBe(1);
    expect(logged).toEqual([
      '[preview] / read 0 documents after 7: the site keeps state between renders, so renders run in fresh workers',
    ]);
  });

  it('holds a render until the warm-up check has decided', async () => {
    const gate = deferred<WorkerReply>();
    const harness = new Harness({
      render: (_w, _job, nth) =>
        nth === 1 ? gate.promise : Promise.resolve(replyWith(3)),
    });
    const pool = poolOf(harness, 'auto');
    const request = pool.render(jobFor('/blog'));
    await settle();
    expect(pool.mode().effective).toBeNull();
    expect(harness.workers[0]?.rendered.map((j) => j.page)).toEqual(['/']);
    gate.resolve(replyWith(3));
    await request;
    expect(pool.mode().effective).toBe('shared');
  });

  it('decides shared when the home page cannot be rendered', async () => {
    const harness = new Harness({
      render: (_w, job) =>
        Promise.resolve(job.page === '/' ? replyWith(0, 404) : replyWith(2)),
    });
    const pool = poolOf(harness, 'auto');
    expect((await pool.render(jobFor('/about'))).mode).toBe('shared');
    expect(pool.mode().effective).toBe('shared');
  });

  it('decides shared when the check itself fails', async () => {
    const harness = new Harness({
      render: (_w, job, nth) =>
        job.page === '/' && nth === 1
          ? Promise.reject(new Error('died in the check'))
          : undefined,
    });
    const logged: string[] = [];
    const pool = poolOf(harness, 'auto', { log: (m) => logged.push(m) });
    const answer = await pool.render(jobFor('/about'));
    expect(answer.mode).toBe('shared');
    expect(logged).toContain(
      '[preview] the render isolation check did not finish: died in the check',
    );
  });

  it('switches at run time when a later render of a path reads fewer documents, and renders that request again in a fresh worker', async () => {
    const harness = new Harness({
      render: perPage({ '/': [5, 5], '/blog/a': [4, 4, 0] }),
    });
    const pool = poolOf(harness, 'auto');
    expect((await pool.render(jobFor('/blog/a'))).mode).toBe('shared');
    expect((await pool.render(jobFor('/blog/a'))).mode).toBe('shared');
    expect(pool.mode().effective).toBe('shared');
    const third = await pool.render(jobFor('/blog/a'));
    expect(third.mode).toBe('fresh');
    expect(pool.mode().effective).toBe('fresh');
    expect(documentCount(third)).toBe(0);
    const shared = harness.workers[0];
    expect(shared?.rendered.filter((j) => j.page === '/blog/a')).toHaveLength(
      3,
    );
    expect(shared?.terminations).toEqual([true]);
    const fresh = harness.workers.filter((w) =>
      w.rendered.some((j) => j.page === '/blog/a' && w.id !== 1),
    );
    expect(fresh).toHaveLength(1);
    // Later renders go to fresh workers at once.
    expect((await pool.render(jobFor('/blog/b'))).mode).toBe('fresh');
    expect(shared?.rendered).toHaveLength(5);
  });

  it('does not switch when a later render reads the same number or more', async () => {
    const harness = new Harness({
      render: perPage({ '/': [3, 3], '/x': [2, 2, 5, 5] }),
    });
    const pool = poolOf(harness, 'auto');
    for (let i = 0; i < 4; i++) {
      expect((await pool.render(jobFor('/x'))).mode).toBe('shared');
    }
    expect(pool.mode().effective).toBe('shared');
  });

  it('does not compare a path that was not read as a 200 answer with documents', async () => {
    const harness = new Harness({
      render: perPage({ '/': [3, 3] }),
    });
    harness.script.render = (w, job, nth) => {
      if (job.page === '/err')
        return Promise.resolve(
          nth % 2 ? replyWith(9) : text('Page render failed', 500),
        );
      return perPage({ '/': [3, 3] })(w, job);
    };
    const pool = poolOf(harness, 'auto');
    await pool.render(jobFor('/err'));
    const second = await pool.render(jobFor('/err'));
    expect(second.status).toBe(500);
    expect(pool.mode().effective).toBe('shared');
  });

  it('a warm call starts the check and answers when the shared worker is warm', async () => {
    const harness = new Harness({ render: perPage({ '/': [1, 1] }) });
    const pool = poolOf(harness, 'auto');
    await pool.warm();
    await settle();
    expect(harness.workers).toHaveLength(1);
    expect(harness.workers[0]?.rendered.map((j) => j.page)).toEqual(['/', '/']);
    expect(pool.mode().effective).toBe('shared');
  });

  it('a warm call after the switch starts the spares and answers at once', async () => {
    const harness = new Harness({ render: perPage({ '/': [7, 0] }) });
    const pool = poolOf(harness, 'auto');
    await pool.warm();
    await settle(20);
    expect(pool.mode().effective).toBe('fresh');
    await pool.warm();
    await settle();
    const spares = harness.workers.filter((w) => w.rendered.length === 0);
    expect(spares.length).toBeGreaterThanOrEqual(2);
  });
});

describe('createRenderPool: close', () => {
  it('ends the shared worker and the spares, and starts nothing after', async () => {
    const harness = new Harness();
    const pool = poolOf(harness, 'fresh');
    await pool.warm();
    await settle();
    await pool.close();
    await settle();
    expect(harness.workers).toHaveLength(2);
    for (const worker of harness.workers) {
      expect(worker.terminations).toEqual([true]);
    }
    await outcome(pool.render(jobFor('/')));
    await settle();
    expect(harness.workers.length).toBeLessThanOrEqual(3);
  });

  it('ends the shared worker', async () => {
    const harness = new Harness();
    const pool = poolOf(harness, 'shared');
    await pool.render(jobFor('/'));
    await pool.close();
    expect(harness.workers[0]?.terminations).toEqual([true]);
  });
});
