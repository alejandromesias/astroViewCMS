// The child handle with a fake child process: every message, error and exit the real thing can produce, one at a time.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeChild } from '../../test/support/fake-child.ts';
import { createRenderPool, type RenderJob } from './pool.ts';
import {
  childEnvironment,
  createChildHandle,
  killChildren,
  resetReaperForTests,
  type SpawnChild,
} from './worker-host.ts';

const OUT = '/builds/site';
const job: RenderJob = {
  page: '/p',
  url: '/__preview/render?path=%2Fp',
  headers: { host: 'preview.test' },
  body: '{"documents":{}}',
};

let child: FakeChild;
let spawned: Array<{ file: URL; args: string[]; options: unknown }>;
const spawn: SpawnChild = (file, args, options) => {
  spawned.push({ file, args, options });
  return child.asChild();
};

beforeEach(() => {
  child = new FakeChild();
  spawned = [];
  resetReaperForTests();
});
afterEach(() => {
  vi.useRealTimers();
});

/** A handle whose child has said it is ready. */
async function loaded() {
  const handle = createChildHandle(OUT, spawn);
  const load = handle.load();
  child.emit('message', { type: 'ready' });
  await load;
  return handle;
}

const settled = (promise: Promise<unknown>) => {
  const state = { done: false };
  promise.then(
    () => {
      state.done = true;
    },
    () => {
      state.done = true;
    },
  );
  return state;
};

describe('load', () => {
  it('forks the worker file with the build folder, over an IPC channel, with the node’s environment less the gate secrets', async () => {
    const handle = createChildHandle(OUT, spawn);
    expect(spawned).toEqual([]);
    const load = handle.load();
    child.emit('message', { type: 'ready' });
    await load;
    expect(spawned).toHaveLength(1);
    expect(spawned[0]?.file.pathname.endsWith('/pool/worker-core.ts')).toBe(
      true,
    );
    expect(spawned[0]?.args).toEqual([OUT]);
    expect(spawned[0]?.options).toEqual({
      serialization: 'advanced',
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      env: childEnvironment(process.env),
      windowsHide: true,
    });
  });

  it('has a process id once it started', async () => {
    const handle = createChildHandle(OUT, spawn);
    expect(handle.pid).toBeUndefined();
    const load = handle.load();
    expect(handle.pid).toBe(4242);
    child.emit('message', { type: 'ready' });
    await load;
  });

  it('rejects with the first error line of a worker that reports failed', async () => {
    const handle = createChildHandle(OUT, spawn);
    const load = handle.load();
    child.emit('message', { type: 'failed', message: 'import failed' });
    await expect(load).rejects.toThrow('import failed');
  });

  it('ignores a message that is not the worker’s protocol, and waits for the real one', async () => {
    const handle = createChildHandle(OUT, spawn);
    const load = handle.load();
    const state = settled(load);
    child.emit('message', { type: 'nonsense' });
    child.emit('message', 'ready');
    child.emit('message', null);
    await Promise.resolve();
    expect(state.done).toBe(false);
    child.emit('message', { type: 'ready' });
    await load;
    expect(state.done).toBe(true);
  });

  it('survives a ready or failed message that nobody waits for', async () => {
    const handle = await loaded();
    expect(() => {
      child.emit('message', { type: 'ready' });
      child.emit('message', { type: 'failed', message: 'late' });
    }).not.toThrow();
    expect(handle.pid).toBe(4242);
  });

  it('rejects with the first line of an error event of the child', async () => {
    const handle = createChildHandle(OUT, spawn);
    const load = handle.load();
    child.emit('error', new Error('spawn failed\nmore'));
    await expect(load).rejects.toThrow(/^spawn failed$/);
  });

  it('puts the child among those the node kills when it ends, and takes it out when it exits', async () => {
    await loaded();
    killChildren();
    expect(child.kills).toEqual(['SIGKILL']);

    const other = new FakeChild();
    child = other;
    const handle = await loaded();
    other.emit('exit', 0, null);
    await handle.exited;
    killChildren();
    expect(other.kills).toEqual([]);
  });

  it('registers the node’s exit and signal handlers once, when the first child starts', async () => {
    const events = ['exit', 'SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const;
    const before = events.map((e) => process.listeners(e));
    try {
      await loaded();
      const counts = events.map(
        (e, i) => process.listeners(e).length - (before[i]?.length ?? 0),
      );
      expect(counts).toEqual([1, 1, 1, 1, 1]);
      child = new FakeChild();
      await loaded();
      const again = events.map(
        (e, i) => process.listeners(e).length - (before[i]?.length ?? 0),
      );
      expect(again).toEqual([1, 1, 1, 1, 1]);
    } finally {
      events.forEach((event, i) => {
        for (const listener of process.listeners(event)) {
          if (!before[i]?.includes(listener))
            process.removeListener(event, listener);
        }
      });
    }
  });
});

describe('render and warm', () => {
  it('sends a render with its own id, and answers it with the reply of that id', async () => {
    const handle = await loaded();
    const first = handle.render(job);
    const second = handle.render({ ...job, body: 'two' });
    expect(child.sent).toEqual([
      {
        type: 'render',
        id: 1,
        url: job.url,
        headers: job.headers,
        body: job.body,
      },
      {
        type: 'render',
        id: 2,
        url: job.url,
        headers: job.headers,
        body: 'two',
      },
    ]);
    const body = new Uint8Array([7]);
    child.emit('message', {
      type: 'reply',
      id: 2,
      status: 201,
      headers: { a: 'b' },
      body,
    });
    await expect(second).resolves.toEqual({
      status: 201,
      headers: { a: 'b' },
      body,
    });
    const state = settled(first);
    await Promise.resolve();
    expect(state.done).toBe(false);
    child.emit('message', {
      type: 'reply',
      id: 1,
      status: 200,
      headers: {},
      body,
    });
    await expect(first).resolves.toMatchObject({ status: 200 });
  });

  it('ignores a reply for an id nobody waits for, and a second reply for an answered one', async () => {
    const handle = await loaded();
    const render = handle.render(job);
    const reply = {
      type: 'reply',
      status: 200,
      headers: {},
      body: new Uint8Array(),
    };
    expect(() => child.emit('message', { ...reply, id: 99 })).not.toThrow();
    child.emit('message', { ...reply, id: 1 });
    await render;
    expect(() => child.emit('message', { ...reply, id: 1 })).not.toThrow();
  });

  it('rejects a render whose message could not be sent', async () => {
    const handle = await loaded();
    child.sendError = new Error('channel closed\nat x');
    await expect(handle.render(job)).rejects.toThrow(/^channel closed$/);
  });

  it('rejects a render when the answer is not a reply', async () => {
    const handle = await loaded();
    const render = handle.render(job);
    child.emit('message', { type: 'warmed', id: 1, status: 204 });
    await expect(render).rejects.toThrow('Unexpected render answer');
  });

  it('rejects a render and a warm-up that find no running child', async () => {
    const handle = createChildHandle(OUT, spawn);
    await expect(handle.render(job)).rejects.toThrow(
      'The render worker is not running',
    );
    await expect(handle.warm()).rejects.toThrow(
      'The render worker is not running',
    );
  });

  it('warms with a warm message and resolves on 204', async () => {
    const handle = await loaded();
    const warm = handle.warm();
    expect(child.sent).toEqual([{ type: 'warm', id: 1 }]);
    child.emit('message', { type: 'warmed', id: 1, status: 204 });
    await expect(warm).resolves.toBeUndefined();
  });

  it('rejects a warm-up the site answers with another status, naming it', async () => {
    const handle = await loaded();
    const warm = handle.warm();
    child.emit('message', { type: 'warmed', id: 1, status: 500 });
    await expect(warm).rejects.toThrow('The warm-up answered 500');
  });

  it('rejects a warm-up that is answered with a reply, naming the type', async () => {
    const handle = await loaded();
    const warm = handle.warm();
    child.emit('message', {
      type: 'reply',
      id: 1,
      status: 204,
      headers: {},
      body: new Uint8Array(),
    });
    await expect(warm).rejects.toThrow('The warm-up answered reply');
  });
});

describe('the child ends', () => {
  it.each([
    [7, null, '7'],
    [0, null, '0'],
    [null, 'SIGSEGV', 'SIGSEGV'],
    [null, null, 'unknown'],
  ])('with code %j and signal %j it says %s', async (code, signal, reason) => {
    const handle = await loaded();
    const render = handle.render(job);
    child.emit('exit', code, signal);
    await expect(render).rejects.toThrow(
      `The render worker exited with code ${reason}`,
    );
    await expect(handle.exited).resolves.toBeUndefined();
    expect(handle.exitReason).toBe(reason);
    await expect(handle.render(job)).rejects.toThrow(
      'The render worker is not running',
    );
  });

  it('fails a load that is still waiting', async () => {
    const handle = createChildHandle(OUT, spawn);
    const load = handle.load();
    child.emit('exit', 1, null);
    await expect(load).rejects.toThrow('The render worker exited with code 1');
  });

  it('fails every call that waits, and answers none of them later', async () => {
    const handle = await loaded();
    const calls = [handle.render(job), handle.warm()];
    child.emit('error', new Error('boom'));
    for (const call of calls) await expect(call).rejects.toThrow('boom');
    expect(() =>
      child.emit('message', { type: 'warmed', id: 2, status: 204 }),
    ).not.toThrow();
  });

  it('has no exit reason before it ended', async () => {
    const handle = await loaded();
    expect(handle.exitReason).toBeUndefined();
  });
});

describe('a child that could not start', () => {
  it('ends the handle on error and close, which is all Node emits for a failed spawn: the load rejects, and a forced end does not hang', async () => {
    child.exitsOnKill = false;
    const handle = createChildHandle(OUT, spawn);
    const load = handle.load();
    child.emit('error', new Error('spawn node ENOENT'));
    child.emit('close', -2, null);
    await expect(load).rejects.toThrow('spawn node ENOENT');
    await expect(handle.exited).resolves.toBeUndefined();
    expect(handle.exitReason).toBe('-2');
    // What the pool does next must finish at once.
    await handle.terminate(true);
    await expect(handle.render(job)).rejects.toThrow(
      'The render worker is not running',
    );
  });

  it('counts the close of a child that already exited as nothing new', async () => {
    const handle = await loaded();
    child.emit('exit', 3, null);
    child.emit('close', 3, null);
    expect(handle.exitReason).toBe('3');
    child.emit('close', 9, 'SIGKILL');
    expect(handle.exitReason).toBe('3');
  });

  it('ends on a close that comes with no exit before it', async () => {
    const handle = await loaded();
    const render = handle.render(job);
    child.emit('close', null, 'SIGTERM');
    await expect(render).rejects.toThrow(
      'The render worker exited with code SIGTERM',
    );
    await expect(handle.exited).resolves.toBeUndefined();
  });
});

describe('terminate', () => {
  it('settles `exited` and sends nothing for a child that never started', async () => {
    const handle = createChildHandle(OUT, spawn);
    await handle.terminate();
    await expect(handle.exited).resolves.toBeUndefined();
    expect(child.sent).toEqual([]);
    expect(child.kills).toEqual([]);
  });

  it('asks a child to close, and does not kill one that exits at once', async () => {
    vi.useFakeTimers();
    const handle = await loaded();
    const ending = handle.terminate();
    expect(child.sent).toEqual([{ type: 'close' }]);
    child.emit('exit', 0, null);
    await ending;
    expect(child.kills).toEqual([]);
    // The grace timer is cleared.
    expect(vi.getTimerCount()).toBe(0);
  });

  it('kills a child that has not exited after the grace period of 2 s', async () => {
    vi.useFakeTimers();
    const handle = await loaded();
    const ending = handle.terminate();
    await vi.advanceTimersByTimeAsync(1999);
    expect(child.kills).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await ending;
    expect(child.kills).toEqual(['SIGKILL']);
    expect(handle.exitReason).toBe('SIGKILL');
  });

  it('kills at once, with no close message, when asked to force', async () => {
    const handle = await loaded();
    await handle.terminate(true);
    expect(child.sent).toEqual([]);
    expect(child.kills).toEqual(['SIGKILL']);
  });

  it('does nothing for a child that already ended', async () => {
    const handle = await loaded();
    child.emit('exit', 0, null);
    await handle.terminate();
    await handle.terminate(true);
    expect(child.sent).toEqual([]);
    expect(child.kills).toEqual([]);
  });
});

describe('the pool with a child that cannot start', () => {
  /** A child that answers every message of the protocol the way the real worker does. */
  class WorkingChild extends FakeChild {
    constructor() {
      super();
      this.on('sent', (message: Record<string, unknown>) => {
        const id = message.id as number;
        if (message.type === 'render') {
          this.emit('message', {
            type: 'reply',
            id,
            status: 200,
            headers: {},
            body: new TextEncoder().encode('{"documents":[]}'),
          });
        } else if (message.type === 'warm') {
          this.emit('message', { type: 'warmed', id, status: 204 });
        }
      });
    }

    override send(
      message: Record<string, unknown>,
      callback?: (e: Error | null) => void,
    ) {
      const result = super.send(message, callback);
      queueMicrotask(() => this.emit('sent', message));
      return result;
    }
  }

  it('fails the render that found it, does not hang the queue, and renders on a new child after the wait', async () => {
    let attempts = 0;
    let now = 1_000_000;
    const failing = new FakeChild();
    failing.exitsOnKill = false;
    const pool = createRenderPool({
      mode: 'shared',
      now: () => now,
      log: () => undefined,
      createWorker: () => {
        attempts += 1;
        const first = attempts === 1;
        return createChildHandle(OUT, () => {
          const next = first ? failing : new WorkingChild();
          queueMicrotask(() => {
            if (first) {
              next.emit('error', new Error('spawn node ENOENT'));
              next.emit('close', -2, null);
            } else {
              next.emit('message', { type: 'ready' });
            }
          });
          return next.asChild();
        });
      },
    });
    const render = { ...job, headers: {} };
    await expect(pool.render(render)).rejects.toMatchObject({
      code: 'render-worker-failed',
      message: 'spawn node ENOENT',
      retryAfterSeconds: 1,
    });
    now += 1000;
    const answer = await pool.render(render);
    expect(answer.status).toBe(200);
    expect(attempts).toBe(2);
    await pool.close();
  });
});
