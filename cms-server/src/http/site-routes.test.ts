import { siteAnswerSchema } from 'cms-contract';
import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { registerSiteRoutes } from './site-routes.ts';

const VERSIONS = {
  avc: '0.1.0-alpha.0',
  protocol: 2,
  astro: '5.7.1',
  node: '26.0.0',
};

/** An app with GET /api/site over the given deps. */
function appWith(deps: Parameters<typeof registerSiteRoutes>[1]): Hono {
  const app = new Hono();
  registerSiteRoutes(app, deps);
  return app;
}

describe('GET /api/site', () => {
  it('answers the site name, the preview origin and the versions, and nothing else', async () => {
    const response = await appWith({
      site: 'demo',
      previewOrigin: 'http://preview.localhost:4401',
      renderIsolation: { mode: 'auto', spares: 2, idleMinutes: 15 },
      versions: VERSIONS,
    }).request('/api/site');
    expect(response.status).toBe(200);
    expect(await response.json()).toStrictEqual({
      site: 'demo',
      previewOrigin: 'http://preview.localhost:4401',
      renderIsolation: { mode: 'auto', spares: 2, idleMinutes: 15 },
      versions: VERSIONS,
    });
  });

  it('answers a body that its cms-contract schema parses, with no key the schema lacks', async () => {
    const body: unknown = await (
      await appWith({
        site: 'demo',
        previewOrigin: 'http://preview.localhost:4401',
        renderIsolation: { mode: 'auto', spares: 2, idleMinutes: 15 },
        versions: { ...VERSIONS, astro: null },
      }).request('/api/site')
    ).json();
    expect(siteAnswerSchema.parse(body)).toStrictEqual(body);
  });

  it('answers the Astro version as null when the site has none', async () => {
    const response = await appWith({
      site: 'demo',
      previewOrigin: 'http://preview.localhost:4401',
      renderIsolation: { mode: 'auto', spares: 2, idleMinutes: 15 },
      versions: { ...VERSIONS, astro: null },
    }).request('/api/site');
    expect(await response.json()).toStrictEqual({
      site: 'demo',
      previewOrigin: 'http://preview.localhost:4401',
      renderIsolation: { mode: 'auto', spares: 2, idleMinutes: 15 },
      versions: { ...VERSIONS, astro: null },
    });
  });

  it('answers the same body on every call, and needs no bundle', async () => {
    const app = appWith({
      site: 'demo',
      previewOrigin: 'http://preview.localhost:4401',
      renderIsolation: { mode: 'auto', spares: 2, idleMinutes: 15 },
      versions: VERSIONS,
    });
    const first = await (await app.request('/api/site')).json();
    const second = await (await app.request('/api/site')).json();
    expect(second).toStrictEqual(first);
  });
});
