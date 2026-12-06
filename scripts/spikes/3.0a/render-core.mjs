// Shared by the main thread and the worker: loads the site's built server entry the way
// preview-render-server/src/start.ts does, serves it behind serveStatic + the adapter's
// middleware handler on a loopback port, and renders through POST /__preview/render.
import { createServer } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export async function startRenderer({ out, root }) {
  const t0 = performance.now();
  process.env.ASTRO_NODE_AUTOSTART = 'disabled';
  const entry = await import(
    pathToFileURL(path.join(out, 'server/entry.mjs')).href
  );
  if (
    typeof entry.handler !== 'function' ||
    entry.options?.mode !== 'middleware'
  )
    throw new Error('not a middleware-mode build');
  const { serveStatic } = await import(
    pathToFileURL(path.join(root, 'preview-render-server/src/serve/static.ts'))
      .href
  );
  const clientDir = path.join(out, 'client');
  const server = createServer((req, res) => {
    void (async () => {
      try {
        if (serveStatic(clientDir, req, res)) return;
        await entry.handler(req, res, () => {
          res.statusCode = 404;
          res.end('Not Found');
        });
      } catch (error) {
        res.statusCode = 500;
        res.end(String(error?.stack ?? error));
      }
    })();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const loadMs = performance.now() - t0;
  return {
    loadMs,
    async render(pagePath, envelope = { documents: {}, media: {} }) {
      const started = performance.now();
      const res = await fetch(
        `${base}/__preview/render?path=${encodeURIComponent(pagePath)}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(envelope),
        },
      );
      const text = await res.text();
      const ms = performance.now() - started;
      let body;
      try {
        body = JSON.parse(text);
      } catch {
        body = undefined;
      }
      return {
        status: res.status,
        ms,
        html: body?.html,
        documents: body?.documents,
        limits: body?.limits,
        serverRenderMs: body?.renderMs,
        error: body ? undefined : text.slice(0, 400),
      };
    },
    async warm() {
      const started = performance.now();
      const res = await fetch(`${base}/__preview/warm`, { method: 'POST' });
      return { status: res.status, ms: performance.now() - started };
    },
    async fetchBytes(urlPath) {
      const res = await fetch(`${base}${urlPath}`);
      const buf = Buffer.from(await res.arrayBuffer());
      return {
        status: res.status,
        type: res.headers.get('content-type'),
        bytes: buf,
      };
    },
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
