// GET /api/site (3.3b, PHASE-3-DESIGN 5.8): the site's name, the preview origin and the versions, in one call when the editor
// starts. It needs no bundle. The render isolation settings are the site config's (3.0d); the `ui` hints stay in GET /api/schema.
import type { RenderIsolationBody, SiteBody, VersionsBody } from 'cms-contract';
import type { Hono } from 'hono';

/** What GET /api/site answers: the site's name, the preview origin, the render isolation settings and the versions read at start (site/versions.ts). */
export interface SiteRouteDeps {
  readonly site: string;
  readonly previewOrigin: string;
  readonly renderIsolation: RenderIsolationBody;
  readonly versions: VersionsBody;
}

/** Registers GET /api/site on `app`. */
export function registerSiteRoutes(app: Hono, deps: SiteRouteDeps): void {
  app.get('/api/site', (c) =>
    c.json({
      site: deps.site,
      previewOrigin: deps.previewOrigin,
      renderIsolation: deps.renderIsolation,
      versions: deps.versions,
    } satisfies SiteBody),
  );
}
