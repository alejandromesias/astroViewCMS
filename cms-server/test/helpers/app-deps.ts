import type { Hono } from 'hono';
import type { EditorDist } from '../../src/editor/dist.ts';
import { type AppDeps, createApp } from '../../src/http/app.ts';

/** A small fake dist: an entry script and a stylesheet, as the built editor would name them. */
export const FAKE_DIST_FILES: Readonly<Record<string, string>> = {
  'main-abc123.js': 'export {};',
  'main-abc123.css': 'body {}',
};

/** The /editor/ page and files of a fake build (the real reader is src/editor/dist.ts). */
function fakeEditorDist(): EditorDist {
  return {
    html: (siteName) =>
      Promise.resolve(
        `<!doctype html><title>Editor</title><div id="app" data-site="${siteName}"></div>`,
      ),
    file: (name) => {
      const text = FAKE_DIST_FILES[name];
      if (text === undefined) return Promise.resolve(undefined);
      return Promise.resolve({
        body: new TextEncoder().encode(text),
        contentType: name.endsWith('.css')
          ? 'text/css; charset=utf-8'
          : 'text/javascript; charset=utf-8',
      });
    },
  };
}

export const PREVIEW_ORIGIN = 'http://preview.localhost:4401';

/** App deps with a stand-in editor page. The real page is bundled at start (src/editor/page.ts). */
export function fakeAppDeps(): AppDeps {
  return {
    editor: {
      page: {
        html: '<!doctype html><title>Test editor</title>',
        css: 'body {}',
        script: 'export {};',
      },
      dist: fakeEditorDist(),
      siteName: 'Test site',
      previewOrigin: PREVIEW_ORIGIN,
    },
    // Placeholder folders: no test in the app-level suite uploads through this.
    media: {
      stagingDir: 'unused-staging',
      mediaFile: 'unused-media.json',
      cmsOrigin: 'http://cms.localhost:4400',
    },
    cmsOrigin: 'http://cms.localhost:4400',
    actor: { name: 'astroViewCMS', email: 'cms@localhost' },
  };
}

/** The app of createApp, where a request with no Host header gets `Host: localhost`. Hono's `app.request` sends none,
 *  and the guard refuses one without (http/guard.ts); a browser or curl always sends one. A test that sets its own
 *  `host` header keeps it. Takes a path or URL string, not a Request, and wraps `app.request` only: `app.fetch` gets
 *  no default Host, so a test that calls it must set one. */
export function createTestApp(deps: AppDeps): Hono {
  const app = createApp(deps);
  const request = app.request;
  app.request = (input, requestInit, env, executionCtx) => {
    const headers = new Headers(requestInit?.headers);
    if (!headers.has('host')) headers.set('host', 'localhost');
    return request(input, { ...requestInit, headers }, env, executionCtx);
  };
  return app;
}
