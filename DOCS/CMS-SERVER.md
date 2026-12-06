# How cms-server works (system view)

Covers `cms-server/` and `cms-contract/` as of the end of phase 2 (2026-12-04). It is the companion of [PREVIEW-RENDER-SERVER.md](PREVIEW-RENDER-SERVER.md): that file explains the renderer, this one explains the process that owns the git repo, the saves, the publish and the preview node's life. The decisions behind it are in [SYSTEM-DESIGN.md](Designs/SYSTEM-DESIGN.md) (D17 to D22) and [PHASE-2-DESIGN.md](Designs/PHASE-2-DESIGN.md); the tasks that built it are in [WORKPLAN-PHASE-2.md](Workplans/WORKPLAN-PHASE-2.md) and [WORKPLAN-PHASE-2-CLOSE.md](Workplans/WORKPLAN-PHASE-2-CLOSE.md). To start it on a site, read [RUN-CMS-SERVER.md](Guidelines/RUN-CMS-SERVER.md).

Each statement here was checked against the code on 2026-12-04. Where this file and the code disagree, the code is right: fix this file.

## In one sentence

One Node process, single tenant, serves the editor page and a JSON API on the CMS origin, keeps a git clone of the site's remote, saves each change as a local commit, publishes the saved changes as one commit on the remote, and runs the preview node (the renderer) as a child process that it builds, swaps and supervises.

## The processes

```text
  BROWSER                                CMS HOST (one machine)
  ─────────────────────                  ────────────────────────────────────────────────────────────
                                          cms-server  (Node, Hono)            127.0.0.1:<origins.cms port>
  editor tab ──── origins.cms ──────────▶  /                 the editor page, its CSS and script
   (served by cms-server)                  /api/*            schema, documents, changes, media,
        │                                                    overlay, preview-url, status, publish
        │                                  /media/staging/*  uploaded images, until a save moves them
        │                                       │
        │                                       │ git (CLI, no shell)          ┌───────────────────┐
        │                                       ├──────────────────────────────▶│ the site's remote │
        │                                       │ fetch, push (never forced)    │ (GitHub, a bare   │
        │                                       │                              │  repo in tests)   │
        │                                       │                              └───────────────────┘
        │                                       │ spawn, restart, swap
        │                                       ▼
        │                                  preview node  (child process)       127.0.0.1:<origins.preview port>
        └─ iframe ─ origins.preview ─────▶  front server: token → cookie, CSP, gate
              (the bridge talks to the        then the Astro Node adapter: pages, /_astro, /__preview/*
               editor with postMessage)       cms-server calls /__preview/validate and /warm with a bearer secret

  .cms/<site>/  (next to cms.config.ts, gitignored)
  ├─ repo/            the clone. Local branch `cms/work` holds the saves
  ├─ worktrees/       one git worktree per build; builds never run on `repo/`
  ├─ bundles/<id>/    one built preview site per build (+ `<id>-regions/`, generated wrappers)
  ├─ logs/<id>.log    the full log of each build
  ├─ staging/         uploaded images, until a save moves them into the site
  ├─ media.json       image metadata cache
  ├─ state.json       which bundle serves (`current`) and the last good one (`lastGood`)
  ├─ secrets.json     the preview secrets, when they are not in the environment
  └─ no-hooks/        an empty hooks folder: git runs none of the repo's hooks
```

Two origins, on purpose. Cookies ignore the port, so `origins.cms` and `origins.preview` should be two host names (`cms.localhost` and `preview.localhost`); start-up logs a warning when they share a host. The preview frames only `origins.cms` (its `frame-ancestors`), and `cms-server` accepts only a `Host` of its own (below).

## The code

```text
cms-server/src/
├─ main.ts, run.ts       start-up: config, clone, builds, the node, the poll loop, the server (run.ts wires every dependency once)
├─ server.ts             the HTTP listener on 127.0.0.1; answers 500 `internal_error` for what no route caught
├─ config/               cms.config.ts schema (Zod, strict) and loader
├─ http/                 the only place that imports Hono: one file per route group, plus guards and the editor page routes
├─ editor/               the test editor: page, CSS and script served at `/`
├─ diagnostics/          GET /api/diagnostics: the report, its redaction (by value, paths relative to the site) and the remote's URL
├─ site/                 the versions GET /api/site and the diagnostics report: the CMS, the protocol, the site's Astro, Node
├─ bundle/               reads a bundle's manifests (`documents.json`, `schema.json`, `bundle.json`); the bundle store
├─ documents/            reading documents, revisions, the changeset, the overlay, write plans, re-apply
├─ codecs/               JSON, YAML, Markdown and MDX codecs; `file()` entries
├─ references/           the reference index behind the delete guard
├─ save/                 the save pipeline (stages), validation, images, warnings, the write
├─ media/                upload measuring (sharp), staging, the metadata cache
├─ git/                  the git CLI wrapper, the repo lock, the repo operations, sync, push
├─ sync/                 publish, the publish gate, the build check, the poll loop
├─ preview/              supervisor (the node), bundle lifecycle (builds, swap), status, preview URLs, child environment
└─ schema/, fs/          schema helpers and atomic file writes
cms-contract/src/        the wire shapes: request and answer schemas and the error table (leaf package, Zod only)
```

Rules the dependency checker enforces: only `http/` imports `hono`; only `git/` and `preview/` import `child_process`; the editor imports only `cms-contract` and `preview-protocol`; `cms-server` and the renderer meet only through `preview-contract` and `preview-protocol`.

## Start-up and the preview node

1. Read and validate `cms.config.ts`. An unknown key is an error.
2. Clone the remote into `.cms/<site>/repo/` (or reuse it), check out `cms/work`, and check that `astro` resolves from the clone (`dependencies-missing` otherwise: the config must be inside the workspace, U3 option A below).
3. Read `state.json`. If it names a bundle, check that its files are valid; a missing or invalid bundle logs a warning and asks for a build with the reason `invalid-bundle`. With no bundle at all the reason is `first-start`.
4. Start the preview node on the served bundle and wait until `GET /__preview/config` answers. `--bundle <folder>` serves a built folder instead and turns the builder off.
5. Listen. The log line `cms started` carries both ports.

The node is a child process (`start.ts --out <bundle>`) with a scrubbed environment: `PATH`, the temp folders, on Windows `SystemRoot` and `windir`, `HOST=127.0.0.1`, `PORT`, `PREVIEW_EDITOR_ORIGINS` (the CMS origin; the bridge reads it from `GET /__preview/config`), `PREVIEW_TOKEN_SECRET`, `PREVIEW_INTERNAL_SECRET` and `PREVIEW_SITE`. No SSH agent, no `GIT_*`, no other secret of `cms-server`.

- **Crashes:** the supervisor restarts the node after 1 s, 2 s, 4 s, 8 s, 16 s, then 30 s at most; after 5 failures in a row `GET /api/status` shows the node as `failed` with the error. A failure counter resets once a node has stayed up.
- **Output:** each stderr line of the node reaches the CMS log at `warn` level, cut at 1000 characters, with both preview secrets replaced by `***`.
- **Swap:** the preview origin never changes. A build writes to a new folder while the old node serves. When it passes, the old node stops and the new one starts on the same port (a cold start of about a quarter of a second, plus about a second for the first render). If the swap fails, the failed bundle stays out of `state.json`, the supervisor returns to the bundle it served before when it can, and `status.errors.swap` carries the error.
- **Protocol check:** after each build and at start, `bundle.json`'s `protocolVersion` is compared with the server's. A mismatch asks for one build per bundle id, reason `protocol-mismatch`; if the new bundle still mismatches, `status.errors.protocolMismatch` shows it.
- **Old bundles:** each build collects the folders it no longer needs. It keeps the two newest complete bundles, the served one and `lastGood`, and removes older ones, builds that did not finish, and their `-regions` folders. The start-up sweep removes what a crash leaves: build worktrees (`worktrees/build-<id>`), bundle folders with no `bundle.json`, and temporary index files.

### The bundle

What a preview build leaves in `.cms/<site>/bundles/<id>/` (the renderer writes it, `cms-server` reads it):

```text
bundles/<id>/
├─ client/                  static files: prerendered pages, /_astro assets
├─ server/entry.mjs         the Astro Node adapter in middleware mode (the front server calls it)
└─ manifest/
   ├─ bundle.json           { bundleId, siteCommit, protocolVersion, schemaVersion, astroVersion, builtAt, site? }
   ├─ documents.json        every document: key, file, format, editable, buildTime, and its revision at build time
   ├─ schema.json           the collections with their JSON Schema, loader and read-only flag
   ├─ routes.json           the site's routes, for the render route
   ├─ images.json           every image under src/: its path and a hash of its bytes (D12)
   ├─ build-time.json       the fields that build code reads, per file (read by the `auto` build check)
   └─ code-languages.json   the code languages Shiki loads
```

`site` in `bundle.json` is the `site` of the Astro config, recorded when it is set (2.14a-1) so that layouts that read `Astro.site` render. A `cms-server` older than that field refuses a bundle that has it: both ship from this repo, so there is no protocol bump.

A bundle is not self-running: it starts through `start.ts --out <bundle>`.

## Documents, revisions and saves

- **A document** is one content entry or data file, named by a key (`pages/home`, `blog/blog-1`, `data:src/config/theme.json`). `documents.json` lists them; their values are read from the working copy through the codecs, never from the bundle.
- **A revision** is a short SHA-256 of the document's canonical text: the file's bytes for a document that has a file to itself, or the raw entry (not the schema's parse, and without its `id`) in canonical JSON for a `file()` entry. Two different entries of one `file()` file do not conflict. `revisionOfEntry` in `preview-contract` runs in the build and in the server.
- **A save** is `PUT /api/changes` with `{ changes: [{ document, baseRevision, data | deleted }] }`. It runs under the repo lock, in this order, and the first stage that stops it answers:

```text
 parse the body        400 invalid-body, 413 body-too-large
 gate closed?          409 publish-in-progress, nothing written (before the lock, and again under it)
 checkRevisions        409 conflict { documents: [{ key, revision, value }] }
 checkDeleteGuard      409 referenced-by { document, referrers, needsDeveloper? }
 rewriteStagedImages   draft image URLs become paths relative to the file (D5); files copied to media.folder
 planChanges           400 duplicate-key | outside-site | pattern-mismatch, 409 exists | file-missing,
                       422 read-only | unwritable | unreadable
 validateChanges       the node's /__preview/validate; 422 invalid { errors }, 503 preview-unavailable
 collectWarnings       warnings, never blocking (for example a /public image that does not exist)
 writeChanges          atomic file writes with the codecs, then one commit on cms/work
                       200 { revisions, warnings, rebuild }, 500 save-failed | save-committed
```

  `rebuild` is `true` when a build-time field changed or a document that has build-time fields was deleted; the save then asks for a build (reason `save-rebuild`). A create never sets it. A validation error of kind `refinement-threw` does not block the save.
- **The commit** has the subject `CMS save: N document(s)` and a line per document. Its author is the request's actor, which is `git.author` in phase 3 (the actor seam, 3.3b).
- **Deleting a referenced document** is blocked unless the same save changes or deletes every referrer. The reference index is built by walking each document along the `reference` markers of `schema.json`, with no site code; it is rebuilt at start and after a sync, and updated on each save. A read-only referrer says `needsDeveloper`. Publish checks again after its sync.
- **New documents** use the collection's `newEntryFormat`, else the first extension of the loader's pattern; the path comes from the loader's `base` and the id.

### Codecs (D13)

One per format. A codec parses text into a value and writes a value back into the original text, keeping what it can.

| Format | What a save keeps |
| --- | --- |
| JSON | key order, the file's indentation (2 spaces for a new file), the final newline |
| YAML | comments, key order and quoting, through the `yaml` Document API; dates stay as written unless the value changed. Parsed as Astro parses it (`schema: 'core'`, the timestamp tag, `merge: true`) |
| Markdown, MDX | frontmatter through the YAML codec; the body exactly as given, byte for byte when only the frontmatter changed. A file gets frontmatter only if the data is not empty |
| `file()` entries | only the entry found by `entryKey` is rewritten; the rest of the file stays |

A save never converts a format. Read-only formats (`toml`, `other`) answer `422 read-only`.

**Known limit of the YAML codec.** The guarantee is "only the edited lines differ", not byte for byte; an unchanged value returns the original text. The codec cannot write a 4-space indent with unindented sequences: it writes the sequences indented. The sample site has no such file. Editing through a YAML alias is a `CodecError`, and so is removing a merged key.

### Media (D5, D12)

`POST /api/media` takes a raw image body (`image/png`, `jpeg`, `webp`, `avif` or `gif`), at most 10 MB, measures it once with `sharp` (SVG, TIFF and decompression bombs are refused with 415), stores it as `.cms/<site>/staging/<sha256>.<ext>` and answers `201 { id, url, width, height, format }`. The `url` is on the CMS origin, `/media/staging/<name>`; the name is a hash that cannot be guessed, and the file is served without a cookie so that the preview iframe can load it. A save moves the image into `media.folder` (default `src/assets/uploads`) as `<id16>.<format>`, where `id16` is the `images.json` hash. `media.json` caches the metadata, keyed by the full id. Uploads go only into `image()` fields; plain-string image fields (paths into `public/`) are text fields, and a save only warns when such a path has no file.

## The git model

Remote is the truth; on a conflict in the same document, the CMS change wins and the developer fixes it (D18).

```text
 origin/main ──●────●────────●  (developer pushes)
                \             \
 cms/work        ○ save ○ save  ○' re-applied saves      ○ = local commit, never pushed
                                 \
 publish                          ◆ one commit on top of origin/main, pushed
```

- **Working copy:** `.cms/<site>/repo/`, a clone of `remote`; the local branch is `cms/work`. Git runs as the CLI through `execFile` with fixed arguments and no shell, with prompts off, credentials from the machine (SSH agent or credential helper), and no hooks.
- **Save:** one local commit on `cms/work`. Atomic, survives a crash, never pushed by itself.
- **The changeset** is the set of documents that differ between the merge base and `cms/work`: each with its saved value (or deleted) and the base revision it was saved over. `GET /api/changes` answers it.
- **Sync** is a `git fetch` (no repo lock held; one fetch at a time) every `syncIntervalSeconds` (60 by default, at most 299) while an editor session is open, and always at the start of a publish. A session is five minutes long and every `/api` call extends it. If `origin/<branch>` moved, the server takes the lock and rebuilds `cms/work` as upstream plus the saved changeset **re-applied per document**, not with `git rebase`: each saved value is written into the upstream version of its file with its codec (for a `file()` entry only that entry changes), a deleted document is removed, and where upstream changed a document since its base revision the CMS value still wins and the document is recorded as **overwritten**. The result is one commit, `cms: saved changes (re-applied on <sha>)`. Code that changed upstream asks for a build (reason `sync-code`).
- **Publish** squashes `cms/work` into one commit on top of the commit it sits on and pushes it without force. The message is `cms: publish N documents`, with the overwritten documents and the commit each replaced. Its author is the request's actor. Afterwards `cms/work` is reset to the pushed commit and the overlay drops back to empty.
- **A schema change by the developer** that the saved content no longer fits stops the publish at validation, with ordinary field errors to fix.

## Publish

`POST /api/publish` takes no body (a JSON content type is still required) and answers `200 { commit, overwritten, renamed, buildCheckSkipped? }`, where `commit` is `null` when nothing differs from upstream, or an error of the table below.

### The decision behind it

While a publish runs, saves are refused and the poll is skipped, so `cms/work` stays where it was (design 3, decided 2026-11-18). The editor writes again when the publish ends. Accepting saves during the build and re-applying them after the push (design 1) is deferred to phase 4 or 5, when several editors or server drafts make a frozen editor a real cost. One **publish gate** (`sync/publish-gate.ts`) is the only place that answers "may a save or a poll tick run now?" and, later, the only place that would decide what happens to saves made meanwhile.

### The phases of a publish

`status.publish.state` is `idle | publishing | failed`. The phases below are internal. "Locked" means the repo lock is held.

| Phase | Locked | What happens |
| --- | --- | --- |
| `idle` | no | Gate open. `status.publish` is `idle`, or `failed` with the last error until someone acts. |
| `syncing` | yes | Gate closes. Sync with the remote. A changeset with nothing in it ends here with `200 { commit: null }`. |
| `waiting` | no | Waits (up to 120 s) for a running rebuild: the node must match the new code before it checks the values. |
| `validating` | yes | Delete-guard recheck, validation with the node, and the build decision (`always`, `never`, or `decideBuild` for `auto`, decided now). |
| `squashing` | yes | Builds the squash commit `C` with plumbing and notes `cms/work` HEAD as `S`. Releases the lock. |
| `building` | no | `C` builds in a worktree. Skipped when the decision is "no build". |
| `pushing` | yes | Takes the lock. Checks that `cms/work` is still at `S`. Pushes `C`, never forced. |
| `finishing` | yes | `cms/work` resets to `C`. The candidate bundle becomes current. The guard is invalidated. The rename list is cleared. Gate opens. |

`failed` is not a phase: it is `idle` plus a sticky error in the status, until the next publish or save.

### The state table

Columns: **idle**; **A** = `syncing`, `validating`, `squashing` (locked, before the build); **W** = `waiting`; **B** = `building`; **P** = `pushing`, `finishing` (locked, after the build).

| Event | idle | A | W | B | P |
| --- | --- | --- | --- | --- | --- |
| **Save** (`PUT /api/changes`) | Normal save. | `409 publish-in-progress`. Nothing written. | same | same | same |
| **Poll tick** | Sync. | Skipped. | Skipped | Skipped | Skipped |
| **Publish click** | Start: `status.publish` = `publishing`, phase `syncing`. | `409 publish-in-progress` | same | same | same |
| **Media upload** | Accepted (staging is outside `cms/work`). | Accepted | Accepted | Accepted | Accepted |
| **Reads** (GETs, status, overlay) | Answered | Answered | Answered | Answered | Answered |
| **Nothing to publish** (after sync) | n/a | `200 { commit: null }`. `cms/work` moves to the base. Phase `idle`. | n/a | n/a | n/a |
| **A running build outlasts the wait** | n/a | n/a | `503 build-in-progress`. Phase `idle`. Nothing changed. | n/a | n/a |
| **Node unreachable** (validate) | n/a | `503 preview-unavailable`. Phase `idle`. | n/a | n/a | n/a |
| **Validation fails** (`422`, `409 referenced-by`) | n/a | The answer goes out. Phase `idle`. | n/a | n/a | n/a |
| **Build passed** | n/a | n/a | n/a | Phase `pushing`: take the lock, check `S`. The bundle does not change yet. | n/a |
| **Build failed or timed out** | n/a | n/a | n/a | `424 build-failed` with `firstError`. Nothing pushed. `cms/work` untouched. Candidate dropped. Log in `.cms/<site>/logs/`. Status `failed`. | n/a |
| **Push accepted** | n/a | n/a | n/a | n/a | Phase `finishing`, then `200 { commit, overwritten, renamed }`. Gate opens. With no build, the rebuild of the published commit is asked for here (reason `publish`). A reset that fails after the accepted push is logged and the answer stays `200`. If `cms/work` moved during the push, `500 publish-failed`: the commit is on the remote, the reset is not done, and the save stays on `cms/work`. |
| **Push rejected: remote moved** | n/a | n/a | n/a | n/a | **A build ran for `C`:** `409 remote-moved`. Nothing pushed, `cms/work` untouched, candidate dropped, phase `idle`; the user publishes again. **No build ran:** sync and push again, up to 3 retries. |
| **Remote moved with content** (seen by a retry's sync, no build ran) | n/a | n/a | n/a | n/a | The retry continues. The changeset is read again and `auto` is decided again. |
| **Remote moved with code** (seen by a retry's sync) | n/a | n/a | n/a | n/a | Nothing pushed. `503 build-in-progress` (builder on) or `503 upstream-changed` (`--bundle`). |
| **Retries run out** | n/a | n/a | n/a | n/a | `502 push-rejected`. Status `failed`. |
| **Push refused for another reason** (auth, hook) | n/a | n/a | n/a | n/a | `502 push-failed`. Status `failed`. |
| **Lock timeout** (30 s) | n/a | `503 busy`. Phase `idle`. | n/a | at the next lock: `503 busy`, candidate dropped, phase `idle` | `503 busy`. Phase `idle`. Nothing pushed. |
| **Server stops or crashes** | Nothing to lose. | Nothing remote. `C` is unreferenced and the next `git gc` takes it. | same | The candidate worktree stays on disk; the start-up sweep removes it. `cms/work` is at `S`, so no save is lost. | **After the push, before `finishing`:** the remote has `C`, `cms/work` is at `S`. The first sync after the restart finds the same content on both and a changeset with nothing in it. |

The status shows `failed` (with the message) after `424`, `502` and `500`, and `idle` after every other answer. The editor disables Save while `status.publish.state` is `publishing` and keeps the drafts, so a user rarely sees the `409`; it exists for a second tab and for the race.

### Invariants

The event-order test (curated scenarios plus seeded random runs, with git, the build and the clock injected) checks these after every step:

1. A save that answered `200` is in `cms/work` or in a pushed commit, never in neither.
2. When a build ran, the commit pushed is the commit that was built.
3. The bundle that serves is never ahead of what was pushed. It may be behind: a save is served by the overlay until the rebuild.
4. At most one publish runs.
5. No document is published twice as a change.
6. (Phase 2 only) From the squash until the push, `cms/work` HEAD is `S`: nothing moves it. A save or a poll tick checks the gate after it gets the repo lock, so one that waited for the lock cannot slip in after the squash. Design 1 would remove exactly this assertion.

## Builds and the build check

The preview build is a full `astro build` plus the renderer's extras, run on a git worktree of one commit, never on the working copy that saves keep writing. One build runs at a time; a trigger that arrives during a build queues one more, and further triggers merge into it. The log of each build is `.cms/<site>/logs/<bundleId>.log`.

| Reason | When |
| --- | --- |
| `first-start` | The site has no bundle yet |
| `invalid-bundle` | The bundle named in `state.json` is missing or invalid |
| `protocol-mismatch` | The bundle's protocol version differs from the server's (once per bundle id) |
| `sync-code` | A sync saw `origin` move outside content paths (code: markup, CSS, schemas, a new or renamed file, an image, the lockfile). Content-only means every changed path is a modification of the file of a current, non-build-time document |
| `save-rebuild` | A save changed a build-time field, or deleted a document that has one |
| `publish` | After a publish that did not build a candidate (it keeps the overlay small) |

**`publish.buildCheck`** decides whether a publish builds the candidate commit before it pushes:

- `always`: builds every time; pushes only if the build passes.
- `never`: pushes at once; the rebuild follows.
- `auto` (default): builds when the preview cannot vouch for the changeset. `decideBuild` (`sync/build-check.ts`) is the only place that decides, with the reasons `mdx-body` (the preview never compiles an MDX body, D11), `build-time-field`, `refinement-threw` (validation hit a schema refinement that threw), `upstream-code` (code changed upstream since the current bundle) and `unknown`, which builds (a failed sync, a broken file, a document that cannot be read, a created document with no record in `build-time.json`).

When a candidate passes, its bundle becomes the preview bundle, so a checked publish costs one build, not two. When it fails, nothing is pushed, the saves stay, and the answer is `424 build-failed` with the first error. When the upstream code itself does not build (`status.errors.upstreamBuildFailed`), the check is skipped under `auto` and `always`, the publish validates against the last good bundle, and the answer says `buildCheckSkipped: 'upstream-broken'`: the breakage is the developer's, and the host keeps the last good deploy.

**Builds run site code.** The build's child process gets the same scrubbed environment as the node: no SSH agent, no `GIT_*`, no tokens, no `cms-server` secrets. Sandboxed build workers are phase 5.

## The API

Every request must carry a `Host` that names this CMS (`localhost`, `127.0.0.1`, `[::1]`, or the host of `origins.cms`, with the CMS port); anything else answers `421 misdirected`. A page that a DNS-rebinding attack serves under its own name is same-origin in the browser's eyes, so this check covers the read routes too. A write (any method but GET and HEAD) whose `Origin` header is present and is not exactly `origins.cms` answers `403 cross-origin`; a request with no `Origin` (curl) passes. `PUT /api/changes` and `POST /api/publish` need `Content-Type: application/json`, `POST /api/media` needs `image/*`; another type answers a plain `404`, and a request the browser marks `Sec-Fetch-Site: cross-site` a plain `403`. There is no login until phase 4: the `127.0.0.1` bind and these checks are the only protection.

### Routes

| Route | Does | Answers |
| --- | --- | --- |
| `GET /`, `/editor.css`, `/editor.js` | The test editor, with a CSP that frames only `origins.preview` and lets nothing frame it | 200 |
| `GET /api/schema` | The collections of the bundle, each with its loader, JSON Schema, `error` and `readOnly` | 200, 503 `no-bundle`, 500 `bundle-invalid` |
| `GET /api/documents?collection=` | The list: key, file, revision, format, `editable`, `buildTime` and `title`, the display name (the `title`, else the `name`, else the first string field, else the id; always set, PHASE-3-DESIGN 5.2) | 200, 400 `missing-query`, 404 `unknown-collection`, plus the bundle errors |
| `GET /api/documents?key=` | One document with its value (`{ data, body }` for Markdown and MDX) | 200 (a file that does not parse carries `error` and no value), 404 `unknown-document` or `document-missing`, 500 `changes-unavailable` |
| `GET /api/changes` | The saved changeset: the documents that differ, the documents `cms/work` created, and the broken shared files | 200, 500 `changes-unavailable`, plus the bundle errors |
| `PUT /api/changes` | A save (see the pipeline above) | 200, 400, 409, 413, 422, 500, 503 |
| `GET /api/overlay` | The working copy against the bundle in the render request's shape (`{ documents, media }`) | 200, 500 `changes-unavailable`, plus the bundle errors |
| `POST /api/media` | An upload to staging | 201, plain-text 413 (over 10 MB or empty) and 415 (type, or not a readable image) |
| `GET /media/staging/<file>` | A staged image, immutable and cacheable, readable cross-origin | 200, plain-text 404 |
| `GET /api/preview-url?path=` | `{ url, origin }`: the iframe URL with a fresh token (60 s). The first call of a session warms the node. Only for a page served on the host of `origins.cms` | 200, 400 `invalid-path`, 403 `cross-origin` |
| `GET /api/status` | `{ bundle, builder, build, node, lastSync, syncError, renamed, changesetSize, publish, renderMode, errors }`. `renderMode` is `fresh`, `shared` or `auto (checking)`: the mode the preview node last answered in (the `x-avc-render-mode` header of its warm and validate answers), or the configured one until it has answered (`auto (checking)` under `auto`). Read every 5 s while idle and every second while a publish, build or node change runs | 200 |
| `GET /api/site` | The site's name, the preview origin, `renderIsolation` (`{ mode, spares, idleMinutes }`, as the site config sets it, default `auto`, 2 spares, 15 idle minutes) and the versions (`avc`, `protocol`, `astro`, `node`), read once at start. Needs no bundle; no `ui` hints | 200 |
| `GET /api/diagnostics` | The problem report: the site, the versions, the OS, the remote without its user, password or query, the bundle's identity, the builder, build, sync and publish state, the render isolation (`renderIsolation`, the configured one, and `renderMode` and `renderSpares`, as the preview last answered), and the status errors (the build's error as its first line). No content, no secrets; every path is relative to the site (3.3b) | 200 |
| `POST /api/publish` | A publish (see above); its squash commit's author is the request's actor | 200, 409, 422, 424, 500, 502, 503 |

Any route can also answer `421`, `403 cross-origin` (writes), `404 not_found`, `503 busy` (the repo lock stayed busy for 30 s) and `500 internal_error`. Keys travel as query parameters (D10), and every key-indexed table uses `Map` or `Object.hasOwn` (D15).

### Error codes

An error answer is `{ error: '<code>', ...fields }`. The table is generated from `errorTable` in `cms-contract/src/errors.ts` (2026-12-04): the code, the status and the fields come from the package, and the last column is written by hand. A route builds every error answer with `apiError`, which takes only a code of the table, so a code outside it does not compile.

```sh
node -e "import('./cms-contract/src/errors.ts').then(m => { for (const [code, e] of Object.entries(m.errorTable)) console.log(code, e.status, Object.keys(e.fields.shape)) })"
```

| Code | Status | Fields beside `error` | When |
| --- | --- | --- | --- |
| `misdirected` | 421 | `message` | The `Host` is not an address of this CMS |
| `cross-origin` | 403 | `message` | A write whose `Origin` is not `origins.cms`; `GET /api/preview-url` from another host |
| `not_found` | 404 | | No such route |
| `missing-query` | 400 | `message` | `GET /api/documents` with neither `collection` nor `key` |
| `unknown-collection` | 404 | `message` | The bundle has no such collection |
| `unknown-document` | 404 | `message` | The bundle (and the created records) have no such key |
| `document-missing` | 404 | `message` | The document is in the bundle but its file or entry is gone from the working copy |
| `invalid-path` | 400 | `message` | `GET /api/preview-url` with a path that is not a single-slash site path |
| `body-too-large` | 413 | `message` | A save body over 4 MiB |
| `invalid-body` | 400 | `message` | A save body that fails the request schema (the message names the field) |
| `no-bundle` | 503 | | The site has no bundle yet |
| `bundle-invalid` | 500 | `message` | A bundle file does not parse (the message names the file and field) |
| `changes-unavailable` | 500 | `message` | Git failed while the changes were read |
| `busy` | 503 | `message` | The repo lock stayed busy for 30 s; nothing started |
| `preview-unavailable` | 503 | `message` | The preview node did not answer a validate; nothing was written |
| `reference-index-failed` | 500 | `message` | The delete guard could not build its index |
| `save-failed` | 500 | `message` | The write or the commit of a save failed; the working copy is restored, and the message says if that failed too |
| `save-committed` | 500 | `message` | A save committed, but its revisions could not be read back |
| `conflict` | 409 | `documents` | A base revision no longer matches; each document comes with its current revision and value |
| `referenced-by` | 409 | `document`, `referrers`, `needsDeveloper?` | A delete that leaves referrers |
| `invalid` | 422 | `errors` | The node's validation failed (field paths) |
| `duplicate-key`, `outside-site`, `pattern-mismatch` | 400 | `message`, `key`, `file`, `line`, `column` | A write plan the request made wrong |
| `exists`, `file-missing` | 409 | same | The state of the tree does not fit the plan |
| `read-only`, `unwritable`, `unreadable` | 422 | same | The document cannot be written |
| `build-in-progress` | 503 | `message` | A publish waited 120 s for a rebuild; or a retry's sync found new code with a builder running |
| `upstream-changed` | 503 | `message` | A retry's sync found new code and no builder runs (`--bundle`) |
| `sync-failed` | 502 | `message` | The fetch failed |
| `push-failed` | 502 | `message` | The push was refused (auth, hook) |
| `push-rejected` | 502 | `message` | The push was rejected after 3 retries |
| `publish-failed` | 500 | `message` | An unexpected error inside a publish, or `cms/work` moved during the push (the commit is then on the remote and the save stays on `cms/work`) |
| `publish-in-progress` | 409 | `message` | A publish is running: a save or a second publish is refused, nothing written |
| `remote-moved` | 409 | `message` | The remote moved while a candidate built; publish again |
| `build-failed` | 424 | `message`, `firstError` | The candidate did not build; nothing was pushed |
| `internal_error` | 500 | | An error no route caught (`server.ts`) |

## Configuration and secrets

The fields of `cms.config.ts` (`site`, `remote`, `branch`, `siteDir`, `previewSiteConfig`, `origins`, `publish.buildCheck`, `media.folder`, `syncIntervalSeconds`, `collections`, `git.author`) are in [RUN-CMS-SERVER.md](Guidelines/RUN-CMS-SERVER.md), checked against `config/schema.ts`. The preview token secret and the internal secret come from the environment (64 hex digits each) or are created once in `.cms/<site>/secrets.json`. Git credentials stay with the machine; the server stores none.

## What is not here

- **No login, one site per process.** Phase 4 adds auth and hosting; phase 5 the multi-tenant shape. Every request has an `actor` (the seam of 2.14j, built in 3.3b): one middleware sets it from `git.author`, and save and publish commit with its author. Phase 4 sets it from the session.
- **Saves during a publish** (design 1), **a backup ref for saves** (`refs/cms/work`, decided U5, built in phase 4) and **sites that carry their own packages** (U3 option B) are later work; see SYSTEM-DESIGN section 12.
- **Windows is the platform it was built and run on** (Node 26). CI runs the main jobs on Linux, a weekly Windows job, and a weekly macOS smoke job.
