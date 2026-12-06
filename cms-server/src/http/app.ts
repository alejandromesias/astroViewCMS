import { apiError } from 'cms-contract';
import { Hono } from 'hono';
import type { BundleSource } from '../bundle/source.ts';
import type { DiagnosticsInput } from '../diagnostics/report.ts';
import type { Repo } from '../git/ops.ts';
import type { StatusSource } from '../preview/status.ts';
import type { PollLoop } from '../sync/poll.ts';
import { type Actor, actorMiddleware } from './actor.ts';
import { registerBundleRoutes } from './bundle-routes.ts';
import { registerChangeRoutes, type SaveRouteDeps } from './changes-routes.ts';
import { registerDiagnosticsRoutes } from './diagnostics-routes.ts';
import { type EditorRouteDeps, editorRoutes } from './editor-routes.ts';
import { errorJson } from './errors.ts';
import { rejectForeignOrigin, rejectUnlessHostAllowed } from './guard.ts';
import { type MediaRouteDeps, mediaRoutes } from './media.ts';
import {
  type OverlayRouteDeps,
  registerOverlayRoutes,
} from './overlay-routes.ts';
import {
  type PreviewUrlRouteDeps,
  registerPreviewUrlRoutes,
} from './preview-url-routes.ts';
import {
  type PublishRouteDeps,
  registerPublishRoutes,
} from './publish-routes.ts';
import { registerSiteRoutes, type SiteRouteDeps } from './site-routes.ts';

// What the routes need from the outside. Each route group adds its own field.
export interface AppDeps {
  readonly editor: EditorRouteDeps;
  readonly media: MediaRouteDeps;
  // The CMS's own origin (origins.cms). The Host check (2.9f) allows its host; run.ts sets it.
  readonly cmsOrigin: string;
  // The actor of every request (3.3b, the actor seam): save and publish take the commit author from it. run.ts sets it from git.author.
  readonly actor: Actor;
  // GET /api/site (3.3b). Registered whenever it is given.
  readonly site?: SiteRouteDeps | undefined;
  // GET /api/diagnostics (3.3b). Registered whenever it is given.
  readonly diagnostics?: DiagnosticsInput | undefined;
  // Optional until 2.9c: the bundle routes are registered only when this and `workingCopy` are given.
  readonly bundle?: BundleSource;
  // The site folder of the working copy: the files of the bundle's documents are read from it (WORKPLAN 2.4b).
  readonly workingCopy?: string;
  // The repo's operations: GET /api/changes reads the changes from it (WORKPLAN 2.5b). Registered with `bundle` and `workingCopy`.
  readonly repo?: Repo;
  // PUT /api/changes (WORKPLAN 2.5c). Registered with `bundle`, `workingCopy` and `repo`.
  readonly save?: SaveRouteDeps | undefined;
  // The preview status that GET /api/status adds beside the bundle (2.9c). Registered with `bundle` and `workingCopy`.
  readonly status?: StatusSource | undefined;
  // GET /api/overlay (2.9e). Registered with `bundle`, `workingCopy` and `repo`. `mediaFolder` is config.media.folder.
  readonly overlay?: Pick<OverlayRouteDeps, 'mediaFolder' | 'log'> | undefined;
  // GET /api/preview-url (2.9e). Registered whenever it is given: the URL needs no bundle.
  readonly previewUrl?: PreviewUrlRouteDeps | undefined;
  // POST /api/publish (2.10d). Registered whenever it is given.
  readonly publish?: PublishRouteDeps | undefined;
  // Each /api call is recorded here, so the poll loop syncs while a session is open (2.10g). Without it the loop never starts.
  readonly activity?: Pick<PollLoop, 'touch'> | undefined;
}

// Hono only routes (PHASE-2-DESIGN 4.1): the modules behind the routes don't import Hono.
export function createApp(deps: AppDeps): Hono {
  const app = new Hono();
  // Before any route, so every route refuses a Host that is not this CMS's (2.9f).
  app.use('*', async (c, next) => {
    const refused = rejectUnlessHostAllowed(c.req.raw, deps.cmsOrigin);
    if (refused !== null) return refused;
    await next();
  });
  // After the Host check, before any route: a write from another origin is refused on every route (2.14e).
  app.use('*', async (c, next) => {
    const refused = rejectForeignOrigin(c.req.raw, deps.cmsOrigin);
    if (refused !== null) return refused;
    await next();
  });
  // After the two guards, so a refused request gets no actor. Save and publish read it (3.3b).
  app.use('*', actorMiddleware(deps.actor));
  // After the Host check, so a refused request is not activity. Every /api call counts (2.10g item 2).
  app.use('/api/*', async (_c, next) => {
    deps.activity?.touch();
    await next();
  });
  app.route('/', editorRoutes(deps.editor));
  app.route('/', mediaRoutes(deps.media));
  if (deps.bundle !== undefined && deps.workingCopy !== undefined)
    registerBundleRoutes(
      app,
      deps.bundle,
      deps.workingCopy,
      deps.repo,
      deps.status,
    );
  if (
    deps.bundle !== undefined &&
    deps.workingCopy !== undefined &&
    deps.repo !== undefined
  )
    registerChangeRoutes(app, {
      source: deps.bundle,
      repo: deps.repo,
      siteFolder: deps.workingCopy,
      media: deps.media,
      save: deps.save,
    });
  if (
    deps.bundle !== undefined &&
    deps.workingCopy !== undefined &&
    deps.repo !== undefined &&
    deps.overlay !== undefined
  )
    registerOverlayRoutes(app, {
      source: deps.bundle,
      repo: deps.repo,
      siteFolder: deps.workingCopy,
      media: deps.media,
      mediaFolder: deps.overlay.mediaFolder,
      log: deps.overlay.log,
    });
  if (deps.previewUrl !== undefined)
    registerPreviewUrlRoutes(app, deps.previewUrl);
  if (deps.publish !== undefined) registerPublishRoutes(app, deps.publish);
  if (deps.site !== undefined) registerSiteRoutes(app, deps.site);
  if (deps.diagnostics !== undefined)
    registerDiagnosticsRoutes(app, deps.diagnostics);
  app.notFound((c) => errorJson(c, apiError('not_found', {})));
  return app;
}
