import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_BODY_BYTES } from '../render/handlers.ts';
import { PoolError } from './errors.ts';
import { handlePoolRoute, MODE_HEADER, SPARES_HEADER } from './front.ts';
import type { PoolMode, RenderAnswer, RenderJob, RenderPool } from './pool.ts';

let server: Server | undefined;
afterEach(async () => {
  const closing = server;
  server = undefined;
  if (closing)
    await new Promise<void>((resolve) => closing.close(() => resolve()));
});

interface FakePool extends RenderPool {
  readonly jobs: RenderJob[];
  readonly warms: number[];
}

function fakePool(
  behavior: {
    render?: (job: RenderJob) => Promise<RenderAnswer>;
    warm?: () => Promise<void>;
    mode?: PoolMode;
  } = {},
): FakePool {
  const jobs: RenderJob[] = [];
  const warms: number[] = [];
  return {
    jobs,
    warms,
    render: (job) => {
      jobs.push(job);
      return (
        behavior.render?.(job) ??
        Promise.resolve({
          status: 200,
          headers: { 'content-type': 'application/json' },
          body: new TextEncoder().encode('{"ok":true}'),
          mode: 'fresh',
        })
      );
    },
    warm: () => {
      warms.push(warms.length);
      return behavior.warm?.() ?? Promise.resolve();
    },
    mode: () =>
      behavior.mode ?? { configured: 'fresh', effective: 'fresh', spares: 2 },
    stats: () => ({ crashes: 0 }),
    close: () => Promise.resolve(),
  };
}

/** A server in front of the pool routes; what they do not own goes to `rest`, which answers 'rest'. */
async function start(
  pool: RenderPool,
  rest: (req: IncomingMessage, res: ServerResponse) => void = (_req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain' }).end('rest');
  },
): Promise<string> {
  const started = createServer((req, res) => {
    void handlePoolRoute(pool, req, res).then((handled) => {
      if (!handled) rest(req, res);
    });
  });
  server = started;
  await new Promise<void>((resolve) => started.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(started.address() as AddressInfo).port}`;
}

const JSON_HEADERS = { 'content-type': 'application/json' };

describe('POST /__preview/render', () => {
  it('gives the pool the page, the url, the body and only the headers the route reads', async () => {
    const pool = fakePool();
    const base = await start(pool);
    const response = await fetch(`${base}/__preview/render?path=%2Fblog%2Fa`, {
      method: 'POST',
      headers: {
        ...JSON_HEADERS,
        'sec-fetch-site': 'same-origin',
        cookie: 'avc-preview=secret-cookie',
        authorization: 'Bearer secret-token',
        'x-other': 'no',
      },
      body: '{"documents":{}}',
    });
    expect(response.status).toBe(200);
    expect(pool.jobs).toHaveLength(1);
    const job = pool.jobs[0];
    expect(job?.page).toBe('/blog/a');
    expect(job?.url).toBe('/__preview/render?path=%2Fblog%2Fa');
    expect(job?.body).toBe('{"documents":{}}');
    expect(job?.headers).toEqual({
      host: new URL(base).host,
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
    });
  });

  it('writes the reply of the worker: status, headers, body, and the mode that rendered it', async () => {
    const pool = fakePool({
      render: () =>
        Promise.resolve({
          status: 422,
          headers: { 'content-type': 'application/json', 'x-site': 'one' },
          body: new TextEncoder().encode('{"errors":[]}'),
          mode: 'shared',
        }),
    });
    const base = await start(pool);
    const response = await fetch(`${base}/__preview/render?path=%2F`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: '{}',
    });
    expect(response.status).toBe(422);
    expect(response.headers.get('x-site')).toBe('one');
    expect(response.headers.get('content-length')).toBe('13');
    expect(response.headers.get(MODE_HEADER)).toBe('shared');
    expect(await response.text()).toBe('{"errors":[]}');
  });

  it('counts the length of the body in bytes, not characters', async () => {
    const pool = fakePool({
      render: () =>
        Promise.resolve({
          status: 200,
          headers: {},
          body: new TextEncoder().encode('é€'),
          mode: 'fresh',
        }),
    });
    const base = await start(pool);
    const response = await fetch(`${base}/__preview/render?path=%2F`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: '{}',
    });
    expect(response.headers.get('content-length')).toBe('5');
    expect(await response.text()).toBe('é€');
  });

  it.each([['text/plain'], [''], ['application/x-www-form-urlencoded']])(
    'answers 404 to the content type "%s" without asking the pool',
    async (type) => {
      const pool = fakePool();
      const base = await start(pool);
      const response = await fetch(`${base}/__preview/render?path=%2F`, {
        method: 'POST',
        headers: type === '' ? {} : { 'content-type': type },
        body: '{}',
      });
      expect(response.status).toBe(404);
      expect(await response.text()).toBe('Not Found');
      expect(pool.jobs).toEqual([]);
    },
  );

  it('answers 403 to a cross-site request without asking the pool', async () => {
    const pool = fakePool();
    const base = await start(pool);
    const response = await fetch(`${base}/__preview/render?path=%2F`, {
      method: 'POST',
      headers: { ...JSON_HEADERS, 'sec-fetch-site': 'cross-site' },
      body: '{}',
    });
    expect(response.status).toBe(403);
    expect(await response.text()).toBe('Forbidden');
    expect(pool.jobs).toEqual([]);
  });

  it('takes a body of exactly the limit and refuses one byte more with 413', async () => {
    const pool = fakePool();
    const base = await start(pool);
    const send = (size: number) =>
      fetch(`${base}/__preview/render?path=%2F`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: 'x'.repeat(size),
      });
    expect((await send(MAX_BODY_BYTES)).status).toBe(200);
    const refused = await send(MAX_BODY_BYTES + 1);
    expect(refused.status).toBe(413);
    expect(await refused.text()).toBe(
      `Body must be at most ${MAX_BODY_BYTES} bytes`,
    );
    expect(pool.jobs).toHaveLength(1);
  });

  it('refuses a body that grows past the limit when it declares no length', async () => {
    const pool = fakePool();
    const base = await start(pool);
    const chunk = 'x'.repeat(1024 * 1024);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < 5; i++)
          controller.enqueue(new TextEncoder().encode(chunk));
        controller.close();
      },
    });
    const response = await fetch(`${base}/__preview/render?path=%2F`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body,
      duplex: 'half',
    } as RequestInit);
    expect(response.status).toBe(413);
    expect(pool.jobs).toEqual([]);
  });

  it('gives an empty page when the query has no path, and lets the worker answer 400', async () => {
    const pool = fakePool();
    const base = await start(pool);
    await fetch(`${base}/__preview/render`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: '{}',
    });
    expect(pool.jobs[0]?.page).toBe('');
    expect(pool.jobs[0]?.url).toBe('/__preview/render');
  });

  it.each([
    ['superseded', 409, undefined],
    ['render-timeout', 504, undefined],
    ['render-worker-failed', 503, '4'],
  ] as const)(
    'answers a pool error %s as JSON with status %i',
    async (code, status, retry) => {
      const pool = fakePool({
        render: () =>
          Promise.reject(
            new PoolError(
              code,
              `text of ${code}`,
              retry === undefined ? undefined : 4,
            ),
          ),
        mode: { configured: 'auto', effective: 'shared', spares: 2 },
      });
      const base = await start(pool);
      const response = await fetch(`${base}/__preview/render?path=%2F`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: '{}',
      });
      expect(response.status).toBe(status);
      expect(response.headers.get('content-type')).toBe('application/json');
      expect(response.headers.get('retry-after')).toBe(retry ?? null);
      expect(response.headers.get(MODE_HEADER)).toBe('shared');
      expect(await response.json()).toEqual({
        error: code,
        code,
        message: `text of ${code}`,
      });
    },
  );

  it('leaves out the mode header of an error while the mode is not decided', async () => {
    const pool = fakePool({
      render: () => Promise.reject(new PoolError('superseded', 'x')),
      mode: { configured: 'auto', effective: null, spares: 2 },
    });
    const base = await start(pool);
    const response = await fetch(`${base}/__preview/render?path=%2F`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: '{}',
    });
    expect(response.status).toBe(409);
    expect(response.headers.has(MODE_HEADER)).toBe(false);
  });

  it('answers 500 to an error that is not the pool’s, and logs it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const pool = fakePool({
      render: () => Promise.reject(new Error('bug in the pool')),
    });
    const base = await start(pool);
    const response = await fetch(`${base}/__preview/render?path=%2F`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: '{}',
    });
    expect(response.status).toBe(500);
    expect(await response.text()).toBe('Internal Server Error');
    expect(log).toHaveBeenCalledWith(new Error('bug in the pool'));
  });
});

describe('the spares header', () => {
  it.each([
    ['a render', 'render'],
    ['a warm call', 'warm'],
    ['a route the adapter answers', 'config'],
  ])(
    'goes with the mode on the answer to %s, with the count the pool keeps',
    async (_name, route) => {
      const pool = fakePool({
        mode: { configured: 'fresh', effective: 'fresh', spares: 1 },
      });
      const base = await start(pool);
      const response =
        route === 'render'
          ? await fetch(`${base}/__preview/render?path=%2F`, {
              method: 'POST',
              headers: JSON_HEADERS,
              body: '{}',
            })
          : route === 'warm'
            ? await fetch(`${base}/__preview/warm`, { method: 'POST' })
            : await fetch(`${base}/__preview/config`);
      expect(response.headers.get(MODE_HEADER)).toBe('fresh');
      expect(response.headers.get(SPARES_HEADER)).toBe('1');
    },
  );

  it('is not sent while the mode is not known, or with a pool error that has no mode', async () => {
    const pool = fakePool({
      render: () => Promise.reject(new PoolError('superseded', 'x')),
      mode: { configured: 'auto', effective: null, spares: 2 },
    });
    const base = await start(pool);
    const response = await fetch(`${base}/__preview/render?path=%2F`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: '{}',
    });
    expect(response.headers.has(SPARES_HEADER)).toBe(false);
  });

  it('shows 0 when the pool keeps no spare', async () => {
    const pool = fakePool({
      mode: { configured: 'fresh', effective: 'fresh', spares: 0 },
    });
    const base = await start(pool);
    const response = await fetch(`${base}/__preview/warm`, { method: 'POST' });
    expect(response.headers.get(SPARES_HEADER)).toBe('0');
  });
});

describe('POST /__preview/warm', () => {
  it('asks the pool to warm and answers 204 with the mode', async () => {
    const pool = fakePool();
    const base = await start(pool);
    const response = await fetch(`${base}/__preview/warm`, { method: 'POST' });
    expect(response.status).toBe(204);
    expect(response.headers.get(MODE_HEADER)).toBe('fresh');
    expect(pool.warms).toHaveLength(1);
  });

  it('answers 204 without the mode header while the mode is not decided', async () => {
    const pool = fakePool({
      mode: { configured: 'auto', effective: null, spares: 2 },
    });
    const base = await start(pool);
    const response = await fetch(`${base}/__preview/warm`, { method: 'POST' });
    expect(response.status).toBe(204);
    expect(response.headers.has(MODE_HEADER)).toBe(false);
  });

  it('answers 403 to a cross-site request and does not warm', async () => {
    const pool = fakePool();
    const base = await start(pool);
    const response = await fetch(`${base}/__preview/warm`, {
      method: 'POST',
      headers: { 'sec-fetch-site': 'cross-site' },
    });
    expect(response.status).toBe(403);
    expect(pool.warms).toEqual([]);
  });

  it('answers the failure of a worker that cannot load as JSON', async () => {
    const pool = fakePool({
      warm: () =>
        Promise.reject(
          new PoolError('render-worker-failed', 'import failed', 2),
        ),
    });
    const base = await start(pool);
    const response = await fetch(`${base}/__preview/warm`, { method: 'POST' });
    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBe('2');
    expect(await response.json()).toEqual({
      error: 'render-worker-failed',
      code: 'render-worker-failed',
      message: 'import failed',
    });
  });
});

describe('handlePoolRoute: what it leaves to the adapter', () => {
  it.each([
    ['GET', '/__preview/render'],
    ['GET', '/__preview/warm'],
    ['PUT', '/__preview/render?path=%2F'],
    ['POST', '/__preview/validate'],
    ['POST', '/__preview/config'],
    ['POST', '/__preview/render/extra'],
    ['POST', '/__preview/warmer'],
  ])('passes %s %s on, with the mode header', async (method, target) => {
    const pool = fakePool();
    const base = await start(pool);
    const response = await fetch(base + target, {
      method,
      ...(method === 'GET' ? {} : { headers: JSON_HEADERS, body: '{}' }),
    });
    expect(await response.text()).toBe('rest');
    expect(response.headers.get(MODE_HEADER)).toBe('fresh');
    expect(pool.jobs).toEqual([]);
    expect(pool.warms).toEqual([]);
  });

  it('passes a /__preview/ request on without the mode header until the mode is decided', async () => {
    const pool = fakePool({
      mode: { configured: 'auto', effective: null, spares: 2 },
    });
    const base = await start(pool);
    const response = await fetch(`${base}/__preview/config`);
    expect(await response.text()).toBe('rest');
    expect(response.headers.has(MODE_HEADER)).toBe(false);
  });

  it.each([
    '/',
    '/blog/a',
    '/_image?href=x',
    '/preview/render',
    '/__previews/render',
  ])('passes %s on without the mode header', async (target) => {
    const pool = fakePool();
    const base = await start(pool);
    const response = await fetch(base + target, { method: 'POST', body: '{}' });
    expect(await response.text()).toBe('rest');
    expect(response.headers.has(MODE_HEADER)).toBe(false);
    expect(pool.jobs).toEqual([]);
  });
});
