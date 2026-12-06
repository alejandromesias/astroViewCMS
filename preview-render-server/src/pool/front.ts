// The front server's part of the render pool (WORKPLAN 3.0d): POST /__preview/render goes to the pool instead of the main
// thread's adapter, and POST /__preview/warm is answered here (under `fresh` without warming the node's own renderer).
// Every `/__preview/` answer carries `x-avc-render-mode` once the mode is known, so cms-server can show it.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { MAX_BODY_BYTES } from '../render/handlers.ts';
import { rejectCrossSite, rejectUnlessContentType } from '../request-guard.ts';
import { errorResponse, PoolError } from './errors.ts';
import type { RenderPool } from './pool.ts';

export const MODE_HEADER = 'x-avc-render-mode';
/** The warm spares the pool keeps, after the memory cap: it goes with the mode, once the mode is known. */
export const SPARES_HEADER = 'x-avc-render-spares';

/** The request headers the site's render route reads: all a worker is given of the request. */
const FORWARDED = ['host', 'content-type', 'sec-fetch-site'] as const;

function forwardedHeaders(req: IncomingMessage): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const name of FORWARDED) {
    const value = req.headers[name];
    if (typeof value === 'string') headers[name] = value;
  }
  return headers;
}

/** The request as a `Request` with the forwarded headers, for the guards of request-guard.ts. */
function guardRequest(req: IncomingMessage): Request {
  return new Request('http://localhost/', {
    method: 'POST',
    headers: forwardedHeaders(req),
  });
}

async function writeResponse(
  res: ServerResponse,
  response: Response,
): Promise<void> {
  const body = Buffer.from(await response.arrayBuffer());
  res.writeHead(response.status, {
    ...Object.fromEntries(response.headers),
    'content-length': body.length,
  });
  res.end(body);
}

/** The body as text, or null when it is larger than MAX_BODY_BYTES: the declared length first, then the bytes as they arrive. */
async function readCapped(req: IncomingMessage): Promise<string | null> {
  const declared = req.headers['content-length'];
  if (declared !== undefined && Number(declared) > MAX_BODY_BYTES) return null;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** Sets the mode header (the mode that rendered the answer, or the pool's own when none is given) and the spares header, when the
 *  mode is known. */
function advertise(
  pool: RenderPool,
  res: ServerResponse,
  rendered?: string,
): void {
  const mode = rendered ?? pool.mode().effective ?? undefined;
  if (mode === undefined) return;
  res.setHeader(MODE_HEADER, mode);
  res.setHeader(SPARES_HEADER, String(pool.mode().spares));
}

/** Answers a pool error as JSON, with the mode header when the mode is known. */
async function writeError(
  pool: RenderPool,
  res: ServerResponse,
  error: unknown,
): Promise<void> {
  if (!(error instanceof PoolError)) {
    console.error(error);
    await writeResponse(
      res,
      new Response('Internal Server Error', { status: 500 }),
    );
    return;
  }
  advertise(pool, res);
  await writeResponse(res, errorResponse(error));
}

async function serveRender(
  pool: RenderPool,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const rejection = rejectUnlessContentType(
    guardRequest(req),
    /application\/json/,
  );
  if (rejection) return writeResponse(res, rejection);
  const body = await readCapped(req).catch(() => undefined);
  if (body === undefined) {
    return writeResponse(
      res,
      new Response('Body must be JSON', { status: 400 }),
    );
  }
  if (body === null) {
    return writeResponse(
      res,
      new Response(`Body must be at most ${MAX_BODY_BYTES} bytes`, {
        status: 413,
      }),
    );
  }
  const url = req.url ?? '';
  const page = new URLSearchParams(url.split('?')[1] ?? '').get('path') ?? '';
  try {
    const answer = await pool.render({
      page,
      url,
      headers: forwardedHeaders(req),
      body,
    });
    advertise(pool, res, answer.mode);
    res.writeHead(answer.status, {
      ...answer.headers,
      'content-length': answer.body.length,
    });
    res.end(answer.body);
  } catch (error) {
    await writeError(pool, res, error);
  }
}

async function serveWarm(
  pool: RenderPool,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const rejection = rejectCrossSite(guardRequest(req));
  if (rejection) return writeResponse(res, rejection);
  try {
    await pool.warm();
  } catch (error) {
    return writeError(pool, res, error);
  }
  advertise(pool, res);
  res.writeHead(204).end();
}

/**
 * Handles the requests the pool owns. Returns false for any other request, which goes on to the adapter (a GET of the render
 * route, for one, gets its 405 there). A `/__preview/` request that goes on carries the mode header when the mode is known.
 */
export async function handlePoolRoute(
  pool: RenderPool,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<boolean> {
  const pathname = (req.url ?? '').split('?')[0];
  if (!pathname?.startsWith('/__preview/')) return false;
  if (req.method === 'POST' && pathname === '/__preview/render') {
    await serveRender(pool, req, res);
    return true;
  }
  if (req.method === 'POST' && pathname === '/__preview/warm') {
    await serveWarm(pool, req, res);
    return true;
  }
  advertise(pool, res);
  return false;
}
