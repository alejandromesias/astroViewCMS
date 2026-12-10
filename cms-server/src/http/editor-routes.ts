import { type Context, Hono } from 'hono';
import { isPlainOrigin } from '../config/schema.ts';
import type { EditorDist } from '../editor/dist.ts';

export interface EditorRouteDeps {
  /** The built editor, served at / (3.5b) and at /editor/ (3.0b). */
  readonly dist: EditorDist;
  /** The site's name (config.site), shown by the editor. */
  readonly siteName: string;
  /** The only origin the editor may frame (the preview site). */
  readonly previewOrigin: string;
}

// The built editor at `/` (3.5b) and under `/editor/` (3.0b). The page may frame the preview origin and nothing else, and
// nothing may frame it.
export function editorRoutes(deps: EditorRouteDeps): Hono {
  // The origin is written into the CSP, so a value that is not a plain origin (a wildcard host) is refused before it is.
  if (!isPlainOrigin(deps.previewOrigin))
    throw new Error(
      `the preview origin must be a plain origin (scheme, host and port): ${deps.previewOrigin}`,
    );
  const routes = new Hono();
  const headers = securityHeaders(deps.previewOrigin);
  for (const path of ['/', '/editor', '/editor/*'])
    routes.use(path, async (c, next) => {
      await next();
      for (const [name, value] of Object.entries(headers)) {
        c.res.headers.set(name, value);
      }
    });
  // The built editor (3.0b): the HTML is never cached, the hashed files for a year. The manifest is not served.
  const serveEditor = async (c: Context) =>
    c.body(await deps.dist.html(deps.siteName), 200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
    });
  routes.get('/', serveEditor);
  routes.get('/editor', (c) => c.redirect('/editor/'));
  routes.get('/editor/', serveEditor);
  routes.get('/editor/:file', async (c) => {
    const file = await deps.dist.file(c.req.param('file'));
    if (file === undefined) return c.notFound();
    return c.body(file.body as Uint8Array<ArrayBuffer>, 200, {
      'Content-Type': file.contentType,
      'Cache-Control': 'public, max-age=31536000, immutable',
    });
  });
  return routes;
}

function securityHeaders(previewOrigin: string): Record<string, string> {
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': [
      "default-src 'none'",
      "script-src 'self'",
      "style-src 'self'",
      "connect-src 'self'",
      `img-src 'self' ${previewOrigin}`,
      `frame-src ${previewOrigin}`,
      "frame-ancestors 'none'",
    ].join('; '),
  };
}
