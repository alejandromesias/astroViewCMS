// GET /api/site (3.3b, PHASE-3-DESIGN 5.8): the site's name, the preview origin and the versions, in one call when the editor
// starts. It needs no bundle. The render isolation mode comes with 3.0d; the `ui` hints stay in GET /api/schema.
import type { SiteBody, VersionsBody } from 'cms-contract';
import type { Hono } from 'hono';

/** What GET /api/site answers: the site's name, the preview origin, and the versions read at start (site/versions.ts). */
export interface SiteRouteDeps {
  readonly site: string;
  readonly previewOrigin: string;
  readonly versions: VersionsBody;
}

/** Registers GET /api/site on `app`. */
export function registerSiteRoutes(app: Hono, deps: SiteRouteDeps): void {
  app.get('/api/site', (c) =>
    c.json({
      site: deps.site,
      previewOrigin: deps.previewOrigin,
      versions: deps.versions,
    } satisfies SiteBody),
  );
}
