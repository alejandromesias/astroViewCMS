import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RenderJob, WorkerHandle } from './pool.ts';
import {
  childEnvironment,
  childFactory,
  createChildHandle,
  installReaper,
  killChildren,
  type ReaperProcess,
  resetReaperForTests,
} from './worker-host.ts';

let dir: string;
const started: WorkerHandle[] = [];
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avc-worker-host-'));
});
afterEach(async () => {
  for (const handle of started.splice(0)) await handle.terminate(true);
  fs.rmSync(dir, { recursive: true, force: true });
});

function handleFor(handlerSource: string): WorkerHandle {
  fs.mkdirSync(path.join(dir, 'server'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'server/entry.mjs'),
    `export const options = { mode: 'middleware' };\nexport const handler = ${handlerSource};\n`,
  );
  const handle = createChildHandle(dir);
  started.push(handle);
  return handle;
}

const OK = `async (req, res, next) => {
  if (req.url?.startsWith('/__preview/warm')) { res.writeHead(204); res.end(); return; }
  let body = '';
  for await (const chunk of req) body += chunk;
  res.writeHead(200, { 'content-type': 'text/plain' });
  res.end('rendered:' + body + ':' + process.pid);
}`;

const job = (body = 'b'): RenderJob => ({
  page: '/p',
  url: '/__preview/render?path=%2Fp',
  headers: { 'content-type': 'application/json' },
  body,
});

const decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

describe('createChildHandle', () => {
  it('loads the build in a process, renders and warms, and ends the process when asked', async () => {
    const handle = handleFor(OK);
    await handle.load();
    const reply = await handle.render(job('hello'));
    expect(reply.status).toBe(200);
    expect(reply.headers['content-type']).toBe('text/plain');
    expect(decode(reply.body)).toBe(`rendered:hello:${handle.pid}`);
    await expect(handle.warm()).resolves.toBeUndefined();
    await handle.terminate();
    await expect(handle.exited).resolves.toBeUndefined();
  });

  it('starts the process only when load is called', async () => {
    const handle = handleFor(OK);
    await expect(handle.render(job())).rejects.toThrow(
      'The render worker is not running',
    );
    await expect(handle.warm()).rejects.toThrow(
      'The render worker is not running',
    );
  });

  it('answers several renders with their own replies', async () => {
    const handle = handleFor(OK);
    await handle.load();
    const replies = await Promise.all(
      ['a', 'b', 'c'].map((body) => handle.render(job(body))),
    );
    expect(replies.map((r) => decode(r.body).split(':')[1])).toEqual([
      'a',
      'b',
      'c',
    ]);
  });

  it('rejects load with the first line of the error of a site that fails on import', async () => {
    fs.mkdirSync(path.join(dir, 'server'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'server/entry.mjs'),
      "throw new Error('no such export\\nat x');\n",
    );
    const handle = createChildHandle(dir);
    started.push(handle);
    await expect(handle.load()).rejects.toThrow(/^no such export$/);
    await expect(handle.exited).resolves.toBeUndefined();
  });

  it('rejects a render that the process cannot answer because it ended', async () => {
    const handle = handleFor('async () => { process.exit(3); }');
    await handle.load();
    await expect(handle.render(job())).rejects.toThrow(
      'The render worker exited with code 3',
    );
    await expect(handle.exited).resolves.toBeUndefined();
    await expect(handle.render(job())).rejects.toThrow(
      'The render worker is not running',
    );
  });

  it('rejects a pending render when an error the process throws ends it', async () => {
    const handle = handleFor(
      "async () => { setTimeout(() => { throw new Error('async boom\\nmore'); }, 5); await new Promise(() => {}); }",
    );
    await handle.load();
    await expect(handle.render(job())).rejects.toThrow(
      'The render worker exited with code 1',
    );
  });

  it('stops a process that does not answer when it is ended by force', async () => {
    const handle = handleFor('() => new Promise(() => {})');
    await handle.load();
    const pending = handle.render(job()).catch((error: Error) => error.message);
    await handle.terminate(true);
    await expect(handle.exited).resolves.toBeUndefined();
    expect(await pending).toBe('The render worker exited with code SIGKILL');
  });

  it('rejects a warm-up that the site answers with an error', async () => {
    const handle = handleFor(
      'async (req, res) => { res.writeHead(500); res.end(); }',
    );
    await handle.load();
    await expect(handle.warm()).rejects.toThrow('The warm-up answered 500');
  });

  it('settles `exited` when it is ended before it started', async () => {
    const handle = handleFor(OK);
    await handle.terminate();
    await expect(handle.exited).resolves.toBeUndefined();
  });

  it('can be ended twice', async () => {
    const handle = handleFor(OK);
    await handle.load();
    await handle.terminate();
    await expect(handle.terminate()).resolves.toBeUndefined();
    await expect(handle.terminate(true)).resolves.toBeUndefined();
  });

  it('ends a process gracefully with a close message, not by force', async () => {
    const handle = handleFor(OK);
    await handle.load();
    const before = performance.now();
    await handle.terminate(false);
    // A close message ends the process at once; the grace period (2 s) was not needed.
    expect(performance.now() - before).toBeLessThan(1500);
  });
});

describe('a worker is a child process', () => {
  it('has its own process id, once it started', async () => {
    const handle = handleFor(OK);
    expect(handle.pid).toBeUndefined();
    await handle.load();
    expect(handle.pid).toBeGreaterThan(0);
    expect(handle.pid).not.toBe(process.pid);
    const reply = await handle.render(job('x'));
    expect(decode(reply.body)).toBe(`rendered:x:${handle.pid}`);
  });

  it('says how it ended: the exit code of a process that exits, the signal of one that is killed', async () => {
    const exiting = handleFor('async () => { process.exit(7); }');
    await exiting.load();
    expect(exiting.exitReason).toBeUndefined();
    await exiting.render(job()).catch(() => undefined);
    await exiting.exited;
    expect(exiting.exitReason).toBe('7');
    const killed = handleFor(OK);
    await killed.load();
    await killed.terminate(true);
    expect(killed.exitReason).toBe('SIGKILL');
  });

  it('is gone after it ends: its process id is no longer alive', async () => {
    const handle = handleFor(OK);
    await handle.load();
    const pid = handle.pid ?? 0;
    await handle.terminate();
    expect(() => process.kill(pid, 0)).toThrow();
  });

  it('is killed at once by a forced end, with the render it was busy with failing', async () => {
    const handle = handleFor('() => new Promise(() => {})');
    await handle.load();
    const pid = handle.pid ?? 0;
    const pending = handle.render(job()).catch((error: Error) => error.message);
    await handle.terminate(true);
    expect(() => process.kill(pid, 0)).toThrow();
    expect(await pending).toMatch(/^The render worker exited with code /);
  });
});

describe('childEnvironment', () => {
  it('keeps the node’s environment and withholds the secrets of its gate, whatever the case of the name', () => {
    expect(
      childEnvironment({
        PATH: '/bin',
        PREVIEW_SITE: 'site',
        PREVIEW_TOKEN_SECRET: 's1',
        PREVIEW_INTERNAL_SECRET: 's2',
        preview_token_secret: 's3',
        PREVIEW_TOKEN_SECRET_2: 'kept: a different name',
      }),
    ).toEqual({
      PATH: '/bin',
      PREVIEW_SITE: 'site',
      PREVIEW_TOKEN_SECRET_2: 'kept: a different name',
    });
  });

  it('does not reach the child: a handler that prints its environment sees no gate secret', async () => {
    const before = {
      a: process.env.PREVIEW_TOKEN_SECRET,
      b: process.env.PREVIEW_INTERNAL_SECRET,
    };
    process.env.PREVIEW_TOKEN_SECRET = 'token-secret-for-this-test';
    process.env.PREVIEW_INTERNAL_SECRET = 'internal-secret-for-this-test';
    try {
      const handle = handleFor(
        'async (req, res) => { res.writeHead(200); res.end(JSON.stringify([process.env.PREVIEW_TOKEN_SECRET, process.env.PREVIEW_INTERNAL_SECRET, typeof process.env.PATH])); }',
      );
      await handle.load();
      const reply = await handle.render(job());
      // JSON shows a missing variable as null.
      expect(JSON.parse(decode(reply.body))).toEqual([null, null, 'string']);
    } finally {
      for (const [key, value] of [
        ['PREVIEW_TOKEN_SECRET', before.a],
        ['PREVIEW_INTERNAL_SECRET', before.b],
      ] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});

describe('the reaper: children die with the node', () => {
  beforeEach(() => {
    resetReaperForTests();
  });
  afterEach(() => {
    resetReaperForTests();
  });

  function fakeProcess() {
    const listeners = new Map<string, () => void>();
    const exits: Array<number | undefined> = [];
    const proc: ReaperProcess = {
      once: (event: string, listener: () => void) => {
        listeners.set(event, listener);
      },
      exit: (code) => {
        exits.push(code);
      },
    };
    return { proc, listeners, exits };
  }

  it('kills every live child when the node ends', async () => {
    const { proc, listeners } = fakeProcess();
    installReaper(proc);
    const handle = handleFor(OK);
    await handle.load();
    const pid = handle.pid ?? 0;
    listeners.get('exit')?.();
    await handle.exited;
    expect(() => process.kill(pid, 0)).toThrow();
  });

  it.each(['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'])(
    'kills the children and ends the node on %s',
    async (signal) => {
      const { proc, listeners, exits } = fakeProcess();
      installReaper(proc);
      const handle = handleFor(OK);
      await handle.load();
      listeners.get(signal)?.();
      await handle.exited;
      expect(exits).toEqual([0]);
    },
  );

  it('registers once, however often it is installed', () => {
    const first = fakeProcess();
    const second = fakeProcess();
    installReaper(first.proc);
    installReaper(second.proc);
    expect([...first.listeners.keys()].sort()).toEqual([
      'SIGBREAK',
      'SIGHUP',
      'SIGINT',
      'SIGTERM',
      'exit',
    ]);
    expect(second.listeners.size).toBe(0);
  });

  it('forgets a child that ended on its own', async () => {
    const handle = handleFor(OK);
    await handle.load();
    await handle.terminate();
    // Nothing to kill, and no error.
    expect(() => killChildren()).not.toThrow();
  });
});

describe('childFactory', () => {
  it('makes a new handle for each call', () => {
    const make = childFactory(dir);
    expect(make()).not.toBe(make());
  });
});
