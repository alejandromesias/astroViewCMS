import { Hono } from 'hono';
import type { EditorDist } from '../editor/dist.ts';
import type { EditorPage } from '../editor/page.ts';

export interface EditorRouteDeps {
  readonly page: EditorPage;
  /** The built editor served at /editor/ (3.0b). */
  readonly dist: EditorDist;
  /** The site's name (config.site), shown by the editor. */
  readonly siteName: string;
  /** The only origin the editor may frame (the preview site). */
  readonly previewOrigin: string;
}

// The test editor at `/`, its stylesheet and its script (PHASE-2-DESIGN 5.8), and the built editor under `/editor/`.
// The page may frame the preview origin and nothing else, and nothing may frame it.
export function editorRoutes(deps: EditorRouteDeps): Hono {
  const routes = new Hono();
  const headers = securityHeaders(deps.previewOrigin);
  for (const path of ['/', '/editor.css', '/editor.js', '/editor', '/editor/*'])
    routes.use(path, async (c, next) => {
      await next();
      for (const [name, value] of Object.entries(headers)) {
        c.res.headers.set(name, value);
      }
    });
  routes.get('/', (c) =>
    c.body(deps.page.html, 200, { 'Content-Type': 'text/html; charset=utf-8' }),
  );
  routes.get('/editor.css', (c) =>
    c.body(deps.page.css, 200, { 'Content-Type': 'text/css; charset=utf-8' }),
  );
  routes.get('/editor.js', (c) =>
    c.body(deps.page.script, 200, {
      'Content-Type': 'text/javascript; charset=utf-8',
    }),
  );
  // The built editor (3.0b): the HTML is never cached, the hashed files for a year. The manifest is not served.
  routes.get('/editor', (c) => c.redirect('/editor/'));
  routes.get('/editor/', async (c) =>
    c.body(await deps.dist.html(deps.siteName), 200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
    }),
  );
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
      "img-src 'self'",
      `frame-src ${previewOrigin}`,
      "frame-ancestors 'none'",
    ].join('; '),
  };
}
