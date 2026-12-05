# Preview render server

Builds an Astro site once, then re-renders a whole page in memory with draft
documents laid over the saved content: no Vite, no compiler, no `astro dev`. A
bridge script in the previewed page sends the drafts and patches the new HTML
in as the editor types. The pattern is Tina's route and bridge, without Tina.
Full write-up, with diagrams and measurements:
[DOCS/PREVIEW-RENDER-SERVER.md](../DOCS/PREVIEW-RENDER-SERVER.md). The process that
builds it, runs it as a child and saves and publishes the content is
[DOCS/CMS-SERVER.md](../DOCS/CMS-SERVER.md).

```text
editor ──postMessage draft──▶ bridge (in the iframe) ──POST /__preview/render?path=──▶ node process
       ◀──── rendered ───────  patches regions, head,  ◀──── { html, head, documents } ──  page render
                               body (morph)                                               with the overlay
```

## How it works

- `sites/<site>.config.ts`: where the site lives, its regions (component),
  and `buildTimeFields` (fields that build code reads).
- `src/build.ts`: runs Astro's `build()` on the site, adding the Node adapter
  and `src/integration.ts`. Output goes to `.build/<site>/`, so the site's
  files and its normal static build are untouched.
- `src/integration.ts`, which adds:
  - the routes;
  - the `<div data-preview-region>` wrappers, by redirecting imports (no site
    change);
  - the bridge script;
  - a virtual module with the region components, every image under `src/`,
    the manifest folder and the site's CMS schemas;
  - the build manifests in `.build/<site>/manifest/` (inside the bundle):
    `bundle.json` (the bundle id, `siteCommit` (null outside a git checkout),
    the protocol and schema versions, the Astro version, the build time, and the
    Astro config's `site` when it is set), `documents.json`, `schema.json`,
    `routes.json`, `images.json`, `build-time.json` and `code-languages.json`.
- `src/manifest/`: the pure parts of the manifests: the static import scan
  (which JSON files build code reads), `documents.json` and `routes.json`
  shaping.
- `src/schema/`: the CMS schema pass. The site's `content.config.ts` is
  compiled with stubs for `astro:content`, `astro/loaders`, `image()` and
  `reference()`: flavor 1 makes `schema.json`, flavor 2 goes into the bundle.
- `src/render-route.ts` and `src/validate-route.ts`: `POST /__preview/render?path=`
  renders a page with a content overlay, `POST /__preview/validate` checks the
  overlay against the schemas. The logic is in `src/render/` (route matching,
  getStaticPaths and `paginate`, document discovery, handlers).
- `src/warmup-route.ts`: `POST /__preview/warm` loads the Markdown renderer and
  the code languages ahead of the first draft render.
- `src/preview-config-route.ts`: `GET /__preview/config` answers the editor
  origins (from `PREVIEW_EDITOR_ORIGINS`), the bundle id and the protocol version.
- `src/serve/`: the front server that `start.ts` puts around the built
  `entry.mjs`: the CSP `frame-ancestors` on every response, the gate (a preview
  token exchanged for the `__Host-preview` cookie, or the internal bearer
  secret), static files, then the adapter's routes. The gate is on when
  `PREVIEW_TOKEN_SECRET`, `PREVIEW_INTERNAL_SECRET` and `PREVIEW_SITE` are set;
  each secret is at least 32 characters and the two must differ, and setting
  only one of them is an error. With no secret the node refuses to start unless
  `PREVIEW_INSECURE=1`.
- `src/client/bridge.ts`: `startBridge()`, which runs in the previewed page
  and speaks `postMessage` with any editor. `patch.ts` applies a render to the live page
  (idiomorph). The integration adds the bridge to every page with an inline
  script; the bridge reads the editor origins from `GET /__preview/config`.
- `../preview-protocol/`: the `postMessage` message types, runtime checks and
  protocol version, shared by the bridge and the editor (a workspace package
  of its own, D14).
- `src/types.ts` and `src/virtual.d.ts`: site config types and the generated
  virtual module's types.
- `src/start.ts`: runs `.build/<site>/server/entry.mjs` behind the front server.
- `src/cli-options.ts`: the flags of `build.ts` and `start.ts`. `--root <dir>`
  replaces the site config's `root` (resolved against the current folder),
  `--out <dir>` replaces the output folder, `--port <n>` (start only) replaces
  the port ahead of `PORT`. Two builds with different `--out` folders never share
  a wrapper folder, and two nodes need different ports.
- `src/bundle-folder.ts`: finds the manifest folder from the
  server's own location, so a bundle copied elsewhere in the workspace still
  works.
- `test/`: test fixtures and helpers for the unit tests, and the end-to-end
  suite (`test/e2e/`). Unit tests sit next to each source file.

The full annotated tree is in
[the docs](../DOCS/PREVIEW-RENDER-SERVER.md#the-pieces), and the module graph
(`npm run graph` at the repo root) is summarized in
[MODULE-GRAPH.md](../DOCS/MODULE-GRAPH.md).

Rebuild when code changes (markup, CSS, schemas, new components) or when build
code reads a changed data file (`buildTimeFields`). Other content changes never
need a rebuild. Drafts live only in the editor tab; the node never writes to
the site.

## Run

`astroViewCMS/` is an npm workspace: the site and this server share one copy
of `astro`. Run `npm install` there first.

```sh
npm run build:sample   # preview build of sample-site (--dev: adds /__dev/memory)
npm run start:sample   # http://localhost:4401
npm run typecheck      # tsc, no emit
npm test               # unit tests (Vitest); npm run test:watch while developing
npm run coverage       # unit tests + coverage report in coverage/
npm run test:e2e       # builds into .build/e2e-*, starts the server on a free port, checks it over HTTP
npm run test:browser   # Chromium browser tests: the iframe, the bridge, hydration
```

`npm run build` and `npm start` build and serve `sample-site` (since task 1.10
of the work plan). `npm run check` at the repo root runs every quality gate.

Each source file has a `*.test.ts` next to it. The tests render real `.astro`
fixtures (`test/fixtures/`) through Astro's own Vite config. Browser code
(bridge, editor) runs in happy-dom.

TypeScript runs without a build step: Node 26 runs the `.ts` scripts directly
(type stripping, so no `enum`s or `namespace`s), and Vite compiles the files
that end up in the build.

From an AI agent, run the build with the Astro agent-detection variables
unset (see the environment notes in ../DOCS/README.md).

## Known limits

- Drafts aren't saved or persisted.
- Component `<script>`s aren't re-sent with fragments. The page ran them once
  on load, so they don't run on swapped-in HTML.
- `experimental_AstroContainer` can change in any Astro release.
