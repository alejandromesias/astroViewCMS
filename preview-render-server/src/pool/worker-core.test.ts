import fs from 'node:fs';
import { request } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FromWorker, ToWorker } from './protocol.ts';
import { WORKER_KEY_HEADER } from './protocol.ts';
import {
  type IpcProcess,
  replyHeaders,
  runWorker,
  serveForked,
  serveOverIpc,
  startServer,
  type WorkerPort,
} from './worker-core.ts';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avc-worker-core-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

/** Writes a build whose entry has the given source for `handler` and the given `options`. */
function writeBuild(
  handlerSource: string,
  options = "{ mode: 'middleware' }",
): string {
  fs.mkdirSync(path.join(dir, 'server'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'server/entry.mjs'),
    `export const options = ${options};\nexport const handler = ${handlerSource};\n`,
  );
  return dir;
}

/** A handler that echoes the request to /__preview/render, answers 204 to /__preview/warm and passes the rest on. */
const ECHO = `async (req, res, next) => {
  if (req.url?.startsWith('/__preview/warm')) { res.writeHead(204); res.end(); return; }
  if (req.url?.startsWith('/__preview/render')) {
    let body = '';
    for await (const chunk of req) body += chunk;
    res.writeHead(201, { 'content-type': 'application/json', 'set-cookie': ['a=1', 'b=2'], 'x-one': 'v' });
    res.end(JSON.stringify({ url: req.url, body, host: req.headers.host, type: req.headers['content-type'], autostart: process.env.ASTRO_NODE_AUTOSTART }));
    return;
  }
  next();
}`;

function call(
  port: number,
  headers: Record<string, string>,
  pathName = '/__preview/render',
): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: '127.0.0.1', port, method: 'POST', path: pathName, headers },
      (res) => {
        let text = '';
        res.on('data', (chunk: Buffer) => (text += chunk));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text }));
      },
    );
    req.on('error', reject);
    req.end('{}');
  });
}

class FakePort implements WorkerPort {
  readonly sent: FromWorker[] = [];
  private listener: ((message: ToWorker) => void) | undefined;

  postMessage(message: FromWorker): void {
    this.sent.push(message);
  }

  on(_event: 'message', listener: (message: ToWorker) => void): void {
    this.listener = listener;
  }

  /** Delivers a message to the worker. */
  deliver(message: ToWorker): void {
    this.listener?.(message);
  }

  async waitFor<T extends FromWorker['type']>(
    type: T,
    count = 1,
  ): Promise<Extract<FromWorker, { type: T }>> {
    for (let i = 0; i < 400; i++) {
      const found = this.sent.filter((m) => m.type === type);
      if (found.length >= count) {
        return found[count - 1] as Extract<FromWorker, { type: T }>;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error(`no ${type} message: ${JSON.stringify(this.sent)}`);
  }
}

describe('startServer', () => {
  it('serves the entry handler on a loopback port, for requests that carry the key', async () => {
    const port = await startServer(writeBuild(ECHO), 'secret-key');
    expect(port).toBeGreaterThan(0);
    const answer = await call(port, {
      [WORKER_KEY_HEADER]: 'secret-key',
      'content-type': 'application/json',
    });
    expect(answer.status).toBe(201);
    expect(JSON.parse(answer.text)).toMatchObject({
      url: '/__preview/render',
      body: '{}',
      type: 'application/json',
      autostart: 'disabled',
    });
  });

  it.each([
    ['no key', {}],
    ['a wrong key', { [WORKER_KEY_HEADER]: 'other' }],
    ['an empty key', { [WORKER_KEY_HEADER]: '' }],
  ])('answers 403 to a request with %s', async (_name, headers) => {
    const port = await startServer(writeBuild(ECHO), 'secret-key');
    const answer = await call(port, headers);
    expect(answer.status).toBe(403);
    expect(answer.text).toBe('');
  });

  it('answers 404 when the handler passes the request on', async () => {
    const port = await startServer(writeBuild(ECHO), 'k');
    const answer = await call(port, { [WORKER_KEY_HEADER]: 'k' }, '/elsewhere');
    expect(answer).toEqual({ status: 404, text: 'Not Found' });
  });

  it('answers 500 with the first error line when the handler throws', async () => {
    const port = await startServer(
      writeBuild(
        "async () => { throw new Error('handler broke\\nsecond line'); }",
      ),
      'k',
    );
    const answer = await call(port, { [WORKER_KEY_HEADER]: 'k' });
    expect(answer).toEqual({
      status: 500,
      text: 'Worker request failed: handler broke',
    });
  });

  it('keeps the status of a response the handler already started when it then throws', async () => {
    const port = await startServer(
      writeBuild(
        "async (req, res) => { res.writeHead(202); res.write('part'); throw new Error('late'); }",
      ),
      'k',
    );
    const answer = await call(port, { [WORKER_KEY_HEADER]: 'k' });
    expect(answer.status).toBe(202);
    expect(answer.text).toBe('partWorker request failed: late');
  });

  it.each([
    ['a handler that is not a function', "'text'", "{ mode: 'middleware' }"],
    [
      'a build in standalone mode',
      'async () => undefined',
      "{ mode: 'standalone' }",
    ],
    ['a build without options', 'async () => undefined', 'undefined'],
  ])('refuses %s', async (_name, handler, options) => {
    await expect(
      startServer(writeBuild(handler, options), 'k'),
    ).rejects.toThrow(
      'The build is not in middleware mode: rebuild the preview, since the render worker needs the adapter in mode middleware',
    );
  });

  it("throws the site's own error when its code fails on import", async () => {
    fs.mkdirSync(path.join(dir, 'server'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'server/entry.mjs'),
      "throw new Error('site module blew up');\n",
    );
    await expect(startServer(dir, 'k')).rejects.toThrow('site module blew up');
  });

  it('throws when the build is missing', async () => {
    await expect(startServer(path.join(dir, 'nothing'), 'k')).rejects.toThrow();
  });
});

describe('replyHeaders', () => {
  it('keeps the headers, one value as a string and several as a list', () => {
    expect(
      replyHeaders({
        'content-type': ['application/json'],
        'set-cookie': ['a=1', 'b=2'],
      }),
    ).toEqual({
      'content-type': 'application/json',
      'set-cookie': ['a=1', 'b=2'],
    });
  });

  it.each(['connection', 'keep-alive', 'transfer-encoding', 'content-length'])(
    'drops %s, which belongs to the loopback hop',
    (name) => {
      expect(replyHeaders({ [name]: ['x'], kept: ['y'] })).toEqual({
        kept: 'y',
      });
    },
  );

  it('skips a header without values and keeps an empty value', () => {
    expect(replyHeaders({ gone: undefined, empty: [''] })).toEqual({
      empty: '',
    });
  });

  it('is empty for no headers', () => {
    expect(replyHeaders({})).toEqual({});
  });
});

describe('runWorker', () => {
  it('tells the pool it is ready once the site is loaded, then answers a render with the site route’s reply', async () => {
    const port = new FakePort();
    const exits: number[] = [];
    await runWorker(port, { outDir: writeBuild(ECHO) }, (code) =>
      exits.push(code),
    );
    expect(port.sent).toEqual([{ type: 'ready' }]);
    port.deliver({
      type: 'render',
      id: 7,
      url: '/__preview/render?path=%2Fabout',
      headers: {
        'content-type': 'application/json',
        host: 'preview.test:4401',
      },
      body: '{"documents":{}}',
    });
    const reply = await port.waitFor('reply');
    expect(reply.id).toBe(7);
    expect(reply.status).toBe(201);
    expect(reply.headers).toEqual({
      'content-type': 'application/json',
      'set-cookie': ['a=1', 'b=2'],
      'x-one': 'v',
      date: expect.any(String),
    });
    expect(JSON.parse(new TextDecoder().decode(reply.body))).toMatchObject({
      url: '/__preview/render?path=%2Fabout',
      body: '{"documents":{}}',
      // The request's own host is passed on, so the site sees the preview origin.
      host: 'preview.test:4401',
      type: 'application/json',
    });
    expect(exits).toEqual([]);
  });

  it('sets its own host when the request has none', async () => {
    const port = new FakePort();
    await runWorker(port, { outDir: writeBuild(ECHO) }, () => undefined);
    port.deliver({
      type: 'render',
      id: 1,
      url: '/__preview/render?path=%2F',
      headers: {},
      body: '',
    });
    const reply = await port.waitFor('reply');
    expect(
      (JSON.parse(new TextDecoder().decode(reply.body)) as { host: string })
        .host,
    ).toMatch(/^127\.0\.0\.1:\d+$/);
  });

  it('answers a warm message with the status of the warm route', async () => {
    const port = new FakePort();
    await runWorker(port, { outDir: writeBuild(ECHO) }, () => undefined);
    port.deliver({ type: 'warm', id: 3 });
    expect(await port.waitFor('warmed')).toEqual({
      type: 'warmed',
      id: 3,
      status: 204,
    });
  });

  it('answers a warm message with status 500 when the call cannot be made', async () => {
    const port = new FakePort();
    await runWorker(
      port,
      {
        outDir: writeBuild('async (req, res) => { res.destroy(); }'),
      },
      () => undefined,
    );
    port.deliver({ type: 'warm', id: 4 });
    expect(await port.waitFor('warmed')).toEqual({
      type: 'warmed',
      id: 4,
      status: 500,
    });
  });

  it('answers a render it cannot make with a 500 text reply naming the first line of the error', async () => {
    const port = new FakePort();
    await runWorker(port, { outDir: writeBuild(ECHO) }, () => undefined);
    port.deliver({
      type: 'render',
      id: 9,
      url: '/__preview/render?path=%2F',
      headers: { 'x-bad': 'a\nb' },
      body: '',
    });
    const reply = await port.waitFor('reply');
    expect(reply.id).toBe(9);
    expect(reply.status).toBe(500);
    expect(reply.headers).toEqual({
      'content-type': 'text/plain; charset=utf-8',
    });
    expect(new TextDecoder().decode(reply.body)).toMatch(
      /^Page render failed: Invalid character in header content/,
    );
  });

  it('answers renders in the order of their ids, each with its own', async () => {
    const port = new FakePort();
    await runWorker(port, { outDir: writeBuild(ECHO) }, () => undefined);
    for (const id of [1, 2, 3]) {
      port.deliver({
        type: 'render',
        id,
        url: `/__preview/render?path=%2F${id}`,
        headers: {},
        body: String(id),
      });
    }
    await port.waitFor('reply', 3);
    const replies = port.sent.filter((m) => m.type === 'reply');
    expect(
      replies
        .map((r) => [
          r.id,
          (JSON.parse(new TextDecoder().decode(r.body)) as { body: string })
            .body,
        ])
        .sort(),
    ).toEqual([
      [1, '1'],
      [2, '2'],
      [3, '3'],
    ]);
  });

  it('reports a site that fails on import with the first line of its error and ends the thread', async () => {
    fs.mkdirSync(path.join(dir, 'server'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'server/entry.mjs'),
      "throw new Error('cannot read config\\nat file.js');\n",
    );
    const port = new FakePort();
    const exits: number[] = [];
    await runWorker(port, { outDir: dir }, (code) => exits.push(code));
    expect(port.sent).toEqual([
      { type: 'failed', message: 'cannot read config' },
    ]);
    expect(exits).toEqual([1]);
    // It listens to nobody: a message sent now gets no answer.
    port.deliver({ type: 'warm', id: 1 });
    expect(port.sent).toHaveLength(1);
  });

  it('ends the thread on a close message', async () => {
    const port = new FakePort();
    const exits: number[] = [];
    await runWorker(port, { outDir: writeBuild(ECHO) }, (code) =>
      exits.push(code),
    );
    port.deliver({ type: 'close' });
    expect(exits).toEqual([0]);
  });
});

describe('serveForked', () => {
  function forked(argv: readonly string[], withChannel = true) {
    const sent: unknown[] = [];
    const proc: IpcProcess = {
      argv,
      send: withChannel
        ? (message, _handle, _options, callback) => {
            sent.push(message);
            callback(null);
            return true;
          }
        : undefined,
      on: (() => undefined) as IpcProcess['on'],
      exit: () => undefined,
    };
    return { proc, sent };
  }

  it('serves the build folder of its argument', async () => {
    const { proc, sent } = forked(['node', 'worker.ts', writeBuild(ECHO)]);
    await serveForked(proc);
    expect(sent).toEqual([{ type: 'ready' }]);
  });

  it.each([
    ['no argument', ['node', 'worker.ts'], true],
    ['no channel', ['node', 'worker.ts', '/build'], false],
  ])('refuses to run with %s', (_name, argv, withChannel) => {
    expect(() => serveForked(forked(argv, withChannel).proc)).toThrow(
      'worker.ts runs only as a forked child, with the build folder as its argument',
    );
  });
});

describe('serveOverIpc', () => {
  /** A process with an IPC channel the test can drive. */
  function fakeProcess() {
    const sent: unknown[] = [];
    const listeners: Record<string, (...args: never[]) => void> = {};
    const exits: number[] = [];
    const proc: IpcProcess = {
      argv: ['node', 'worker.ts', dir],
      send: (message, _handle, _options, callback) => {
        sent.push(message);
        callback(null);
        return true;
      },
      on: ((event: string, listener: (...args: never[]) => void) => {
        listeners[event] = listener;
      }) as IpcProcess['on'],
      exit: (code) => {
        exits.push(code);
      },
    };
    return { proc, sent, listeners, exits };
  }

  it('answers over the channel: ready, then the reply to a render', async () => {
    const { proc, sent, listeners } = fakeProcess();
    await serveOverIpc(proc, writeBuild(ECHO));
    expect(sent).toEqual([{ type: 'ready' }]);
    (listeners.message as (m: ToWorker) => void)({
      type: 'render',
      id: 5,
      url: '/__preview/render?path=%2F',
      headers: {},
      body: 'b',
    });
    for (let i = 0; i < 400 && sent.length < 2; i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(sent[1]).toMatchObject({ type: 'reply', id: 5, status: 201 });
  });

  it('ends when the channel closes, even before the site has loaded', async () => {
    const { proc, listeners, exits } = fakeProcess();
    const served = serveOverIpc(proc, writeBuild(ECHO));
    (listeners.disconnect as () => void)();
    expect(exits).toEqual([0]);
    await served;
  });

  it('ends the process with the code of a failed load, after telling the pool', async () => {
    const { proc, sent, exits } = fakeProcess();
    await serveOverIpc(proc, path.join(dir, 'missing'));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ type: 'failed' });
    expect(exits).toEqual([1]);
  });

  it('ends on a close message', async () => {
    const { proc, listeners, exits } = fakeProcess();
    await serveOverIpc(proc, writeBuild(ECHO));
    (listeners.message as (m: ToWorker) => void)({ type: 'close' });
    expect(exits).toEqual([0]);
  });

  it('does not fail when the process has no channel to send on', async () => {
    const { proc } = fakeProcess();
    await expect(
      serveOverIpc({ ...proc, send: undefined }, writeBuild(ECHO)),
    ).resolves.toBeUndefined();
  });
});
