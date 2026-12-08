// Module-graph rules. DOCS/Historic/QUALITY-TOOLING-PLAN.md step 9 has the reasoning;
// DOCS/MODULE-GRAPH.md lists the hand checks these rules replaced.
const SRC = '^preview-render-server/src/';
const TESTS = '(\\.test\\.tsx?$|/test/)';
// Files that serve preview requests. build-time code (manifest, schema, build.ts,
// integration.ts) and dev/** (PREVIEW_DEV only) write files and are out of scope.
const REQUEST_PATH = `${SRC}(render/|overlay/|client/|serve/|[^/]+-route\\.ts$|request-guard\\.ts$)`;

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'client-stays-browser-safe',
      comment:
        'client/** ships to the browser: no node builtins, no server modules outside client/, ' +
        'and not preview-contract (its index pulls in node:crypto and Zod). ' +
        'The bridge size budget depends on this.',
      severity: 'error',
      from: { path: `${SRC}client/`, pathNot: TESTS },
      to: {
        path: [`^preview-contract/`, `^node:`, `^(assert|buffer|child_process|crypto|fs|http|https|net|os|path|stream|url|util|zlib)$`, `${SRC}(?!client/)`],
      },
    },
    {
      name: 'protocol-is-a-leaf',
      comment: 'preview-protocol is the shared contract; the CMS app imports it too.',
      severity: 'error',
      from: { path: '^preview-protocol/src/' },
      to: { path: ['preview-render-server', '^cms-server/', '^cms-editor/'] },
    },
    {
      name: 'contract-is-a-leaf',
      comment:
        'preview-contract (manifests, schema.json, render request) imports no other workspace package but preview-protocol. Zod is the only external dependency.',
      severity: 'error',
      from: { path: '^preview-contract/src/', pathNot: TESTS },
      to: { path: ['^preview-render-server/', '^sample-site/', '^cms-server/', '^cms-editor/'] },
    },
    {
      name: 'cms-contract-is-a-leaf',
      comment:
        'cms-contract (the API shapes) imports no workspace package. The editor imports it in the browser, and preview-contract pulls in node:crypto.',
      severity: 'error',
      from: { path: '^cms-contract/src/', pathNot: TESTS },
      to: {
        path: [
          '^preview-render-server/',
          '^preview-contract/',
          '^preview-protocol/',
          '^sample-site/',
          '^cms-server/',
          '^cms-editor/',
        ],
      },
    },
    {
      name: 'editor-imports-only-the-contract',
      comment:
        'The test editor imports cms-contract (the API shapes) and preview-protocol (the postMessage protocol), and no other CMS or preview module.',
      severity: 'error',
      from: {
        path: '^cms-server/editor/',
        pathNot: TESTS,
      },
      to: {
        path: [
          '^preview-render-server/',
          '^preview-contract/',
          '^cms-server/src/',
          '^cms-editor/',
          '^sample-site/',
        ],
        // 3.0c: the test editor imports the moved logic by relative path. 3.5b deletes the editor and this exception.
        pathNot: '^cms-editor/src/api/',
      },
    },
    {
      name: 'cms-editor-imports-only-the-allowed',
      comment:
        'The editor SPA (PHASE-3-DESIGN 5.1) imports its own files, cms-contract, preview-protocol, preact and @preact/signals, ' +
        'and preview-contract for types only (the next rule). No node builtin, no cms-server or renderer module. ' +
        'Tests are exempt: they import vitest and happy-dom.',
      severity: 'error',
      from: { path: '^cms-editor/src/', pathNot: TESTS },
      to: {
        pathNot: [
          '^cms-editor/src/',
          '^cms-contract/',
          '^preview-protocol/',
          '^preview-contract/',
          'node_modules/preact/',
          'node_modules/@preact/signals(-core)?/',
        ],
      },
    },
    {
      name: 'cms-editor-preview-contract-is-type-only',
      comment:
        "preview-contract's index pulls in node:crypto and Zod, so the browser bundle may use it as `import type` only (the schema.json types).",
      severity: 'error',
      from: { path: '^cms-editor/src/', pathNot: TESTS },
      to: { path: '^preview-contract/', dependencyTypesNot: ['type-only'] },
    },
    {
      name: 'cms-server-never-imports-cms-editor',
      comment:
        'cms-server serves the editor from its built files (cms-editor/dist/, read by src/editor/dist.ts) and never imports its code.',
      severity: 'error',
      from: { path: '^cms-server/src/' },
      to: { path: '^cms-editor/' },
    },
    {
      name: 'request-path-no-process-or-git',
      comment: 'The preview node is read-only (decision 4): no child processes, no git, no store/write modules.',
      severity: 'error',
      from: { path: REQUEST_PATH, pathNot: TESTS },
      to: {
        path: ['^node:child_process$', '^child_process$', '^(simple-git|isomorphic-git|nodegit)$', 'node_modules/(simple-git|isomorphic-git|nodegit)/', `${SRC}(store|write)[^/]*(/|\\.ts$)`],
      },
    },
    {
      name: 'request-path-fs-allowlist',
      comment:
        'depcruise sees imports, not calls, so fs is allowlisted by file. These read only. ' +
        'A new fs import in the request path needs review: add it here with a reason.',
      severity: 'error',
      from: {
        path: REQUEST_PATH,
        pathNot: [
          TESTS,
          // reads runtime files and the Astro project to render pages
          `${SRC}render/runtime\\.ts$`,
          // reads plugin config files
          `${SRC}overlay/plugins\\.ts$`,
          // reads the client/ folder to serve static files (createReadStream, statSync); traversal-guarded
          `${SRC}serve/static\\.ts$`,
          // reads the bundle's manifest/schema.json and checks for files under client/ at a save's validate (3.5d); read only,
          // and the path is contained in client/ before any statSync
          `${SRC}overlay/public-files\\.ts$`,
        ],
      },
      to: { path: ['^node:fs(/promises)?$', '^fs(/promises)?$'] },
    },
    {
      name: 'renderer-never-imports-cms-server',
      comment: 'The preview node and the CMS server are separate apps. They share only preview-contract and preview-protocol.',
      severity: 'error',
      from: { path: SRC },
      to: { path: '^cms-server/' },
    },
    {
      name: 'cms-server-never-imports-renderer',
      comment: 'cms-server uses preview-protocol and preview-contract only, never a renderer module (design 5.11).',
      severity: 'error',
      from: { path: '^cms-server/src/' },
      to: { path: '^preview-render-server/' },
    },
    {
      name: 'child-process-only-in-git-and-preview',
      comment:
        'Only the git layer and the preview-node client start processes. Tests are exempt: test/helpers runs git to build remotes and clones.',
      severity: 'error',
      from: { path: '^cms-server/src/', pathNot: [TESTS, '^cms-server/src/(git|preview)/'] },
      to: { path: ['^node:child_process$', '^child_process$'] },
    },
    {
      name: 'hono-only-in-http',
      comment: 'Only src/http/ knows the HTTP framework, so the other modules stay HTTP-free (design 5.11). Tests are exempt.',
      severity: 'error',
      from: { path: '^cms-server/src/', pathNot: [TESTS, '^cms-server/src/http/'] },
      to: { path: 'node_modules/hono/' },
    },
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Import cycles, type-only imports included (tsPreCompilationDeps), as Skott reported them.',
      from: {},
      to: { circular: true },
    },
    {
      name: 'no-test-in-production',
      comment: 'Production code must not import tests, helpers or fixtures.',
      severity: 'error',
      from: { path: '^(preview-render-server|preview-protocol|preview-contract|cms-contract|cms-server|cms-editor)/', pathNot: [TESTS, '^preview-render-server/test/'] },
      to: { path: TESTS },
    },
    {
      name: 'no-orphans',
      comment: 'Reports only; Knip gates dead code. Entries loaded by URL or injectRoute look orphaned.',
      severity: 'warn',
      from: {
        orphan: true,
        pathNot: [
          '(^|/)\\.[^/]+\\.(c|m)?js$',
          '\\.d\\.ts$',
          '(^|/)tsconfig\\.json$',
          `${SRC}(render|validate|media|warmup)-route\\.ts$`,
          `${SRC}dev/(documents|memory)-route\\.ts$`,
          `${SRC}client/bridge\\.ts$`,
          `${SRC}overlay/(content-shim|image-service|data-proxy)\\.ts$`,
          `${SRC}start\\.ts$`,
          // the browser entry: scripts/build.ts bundles it by path
          '^cms-editor/src/main\\.tsx$',
          '^preview-render-server/sites/[^/]+\\.config\\.ts$',
          'vitest[^/]*\\.config\\.ts$',
        ],
      },
      to: {},
    },
    {
      name: 'not-to-unresolvable',
      comment: 'virtual: and astro: specifiers are not packages.',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true, pathNot: ['^virtual:', '^astro:'] },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    // node_modules is not excluded here: an excluded package drops its edges, so
    // `node_modules/...` matchers never fire. doNotFollow above already stops the walk there.
    exclude: {
      path: ['^sample-site/', '^reports/', 'test/fixtures'],
    },
    parser: 'swc',
    // Count `import type` as an edge, so a cycle made of types alone is reported.
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
    },
    moduleSystems: ['es6', 'cjs'],
  },
};
