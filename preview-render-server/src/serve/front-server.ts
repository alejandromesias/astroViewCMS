import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { handlePoolRoute } from '../pool/front.ts';
import type { RenderPool } from '../pool/pool.ts';
import type { Gate } from './gate.ts';
import { serveStatic } from './static.ts';

// The adapter's handler in middleware mode (`handler` from the built entry).
// It calls `next` when no route matches.
export type AdapterHandler = (
  req: IncomingMessage,
  res: ServerResponse,
  next: () => void,
) => Promise<void> | void;

interface FrontServerOptions {
  readonly clientDir: string;
  readonly handler: AdapterHandler;
  readonly csp: string;
  readonly gate: Gate;
  /** The render pool: when set, `/__preview/render` and `/__preview/warm` go to it, not to the handler. */
  readonly pool?: RenderPool;
}

// Order per PHASE-2-DESIGN 5.7: the CSP header on every response, the gate, static
// files, the render pool's routes, then the adapter's routes.
export function createFrontServer(options: FrontServerOptions): Server {
  return createServer((req, res) => {
    void respond(options, req, res);
  });
}

async function respond(
  options: FrontServerOptions,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  res.setHeader('Content-Security-Policy', options.csp);
  try {
    const decision = options.gate.check(req);
    if (decision.action === 'deny') {
      res.writeHead(401, {
        'content-type': 'text/plain; charset=utf-8',
        'cache-control': 'no-store',
      });
      res.end('Unauthorized');
      return;
    }
    if (decision.action === 'redirect') {
      // The token exchange: the cookie is set here and the token leaves the URL.
      res.writeHead(303, {
        location: decision.location,
        'set-cookie': decision.setCookie,
        'cache-control': 'no-store',
      });
      res.end();
      return;
    }
    if (serveStatic(options.clientDir, req, res)) return;
    if (options.pool && (await handlePoolRoute(options.pool, req, res))) return;
    await options.handler(req, res, () => notFound(res));
  } catch (error) {
    console.error(error);
    // A response the handler already started is ended as it is: a second status line would throw.
    if (res.headersSent) {
      res.end();
      return;
    }
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Internal Server Error');
  }
}

function notFound(res: ServerResponse): void {
  if (!res.headersSent) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
  }
  res.end('Not Found');
}
