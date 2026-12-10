# Phase 3 design: the editor, as an MVP

Written 2026-12-05 by the architect, from [PHASE-3-DESIGN-PROPOSAL.md](PHASE-3-DESIGN-PROPOSAL.md) (2026-11-15) and the findings of the phase 2 close ([WORKPLAN-PHASE-2-CLOSE.md](../Workplans/WORKPLAN-PHASE-2-CLOSE.md), tag `phase-2-closed`). [SYSTEM-DESIGN.md](SYSTEM-DESIGN.md) stays the authority; this document says what phase 3 builds and why. The tasks are in [WORKPLAN-PHASE-3.md](../Workplans/WORKPLAN-PHASE-3.md).

**Status: approved by the user, 2026-12-05.** Every decision of section 12 is decided and logged in SYSTEM-DESIGN section 11 (D25 to D34). D26's default mode follows the 3.0a spike, recorded in 6.3.

What changed from the proposal, in short:

1. **Two releases, not one.** An **alpha** goes to testers as soon as the editor covers every sample field and saves and publishes (section 7). The **MVP** release closes the phase. The proposal's "first usable cut" becomes the alpha, with a tag, release notes and a feedback channel.
2. **Render isolation is designed in** (section 6), because of phase 2 finding 8: a site that keeps content in module state cannot be edited today. A spike decides the mechanism first.
3. **The tester's first run is grounded in what failed in phase 2:** missing site packages (findings 1 and 6), Safari not showing the preview (the WebKit smoke), the 401 on the first load (2.15d), the build error only in a log file (2.15c, now fixed). Each has an answer in section 9.
4. **The existing logic moves; the views are rewritten.** `cms-server/editor/` already holds tested logic modules (`api.ts`, `messages.ts`, `status.ts`, `media.ts`). They move into the new package. The 39.6 KB `editor.ts` view is retired at the alpha.
5. **Measurements follow phase 2's lesson:** memory is commit charge, not rss (R8, 2026-11-25), and the preview node is measured too, because render isolation adds to it.

**Review amendments (2026-12-05).** A review of this document and the workplan found gaps before wave 15 started. They are fixed in place and marked *(review amendment)*. None is a new decision; the ones that refine D26 and D33 are noted in SYSTEM-DESIGN section 11 under those decisions. The license (Apache 2.0, user, 2026-12-05) is logged there as D34.

## 1. Intent

Phases 1 and 2 built a preview that renders drafts and a server that saves and publishes them. Today the only way to use them is a page of JSON text areas.

Phase 3 builds **the first version a person can use and a tester can run**: an editor with real forms, on the sample site and on the tester's own Astro site, started with one command on the tester's own machine.

It is an MVP on purpose. The aim is the smallest editor that covers every field of the sample without JSON, so the product can be shown, tried and criticized. Where a complete answer is expensive, the MVP takes a simple one with a documented limit, and says so in the editor.

### Done when

1. **Editing without JSON.** On the sample site, a person who is not a developer changes a text, an image, a list of blocks (add, remove, reorder), a reference and a Markdown post body, then saves and publishes, using forms only. A browser test covers the mechanics. One session with a real non-developer covers the rest `[user]`.
2. **Nothing is uneditable and nothing is silently changed.** A test walks every field of every editable sample document: each gets a typed widget or the JSON fallback (5.3). Opening a document and saving it without an edit sends nothing. Keys the schema does not know survive a save.
3. **Drafts survive a reload.** Close the tab mid-edit and reopen it: the drafts are back, and a draft whose document changed underneath is flagged.
4. **The preview is correct on pages with script widgets.** After an edit on `landing/home-v2`, the three carousels work.
5. **A site that keeps content in module state can be edited** (AstroWind: its documents are listed on every render, and an edit reaches the page), or, if the spike of 6.2 ends in outcome 4 or 5, the limit is stated in the editor and the quick start with its reason.
6. **A fresh machine reaches a working editor from the quick start,** on Windows and on macOS or Linux, with the time measured `[user]`.
7. **The alpha was released and its feedback triaged:** every report is a task, a later-phase entry, or closed with a reason.
8. **Ready for phase 4:** the checklist of section 10 holds.

## 2. Goals, non-goals, anti-goals

**Goals**

- An editor SPA on the CMS origin that replaces the test editor.
- Forms generated from `schema.json` v2 (2.14c), with a fallback for anything the generator does not know.
- Drafts in `localStorage`, live preview, save and publish, with every API answer shown in plain words.
- Render isolation, so a site's module state cannot freeze the preview.
- Click a text in the preview, land on its field.
- The preview fixes a first-time user would hit (audit finding A4).
- One-command local start, a `doctor`, a quick start, and a way to report a problem.

**Non-goals (later, with where they go)**

| Item | Goes to | Note |
|---|---|---|
| Restricted MDX renderer (D11) | phase 3 backlog, after the MVP | **(changes a decision)**: D11 planned it for phase 3. The `mdx-body` limit stays: "body preview after save". The sample has one MDX file |
| Markdown plugins without the whole config (D2) | phase 5 preparation | **(changes a decision)**: a memory lever for many tenants; it changes nothing for one local user |
| Rich-text (WYSIWYG) Markdown | later | The MVP edits Markdown as text with the live preview beside it, which is the product's point |
| Uploads into `public/` string fields, with a picker | later, if testers ask | D22 stands: text fields |
| A delete dialog that rewrites references | later | The MVP shows the referrers and explains; the API already supports the rest |
| Hover outlines, region affordances | later | Regions are frozen (D24) |
| Island reset by a block inserted before it; the 60 px scroll shift (D6) | later | Pinned limits |
| Sites that bring their own packages (D23 option B) | phase 4 | The MVP keeps option A, with a helper (9.2) |
| Safari and Firefox as supported browsers | phase 4, with the cookie fallback and the same-site spike | The MVP states Chromium-based browsers (9.4) |
| Auth, container, webhooks | phase 4 | |
| Server drafts, several editors, locks | phase 5 | |
| Writing to a renamed document's new path (audit A18) | later | The 2.10j warning stays |

**Anti-goals**

- A field the editor cannot show blocks the document, or is dropped on save.
- The editor needs a change in the site's own repo to work. Hints are optional and live in the site config.
- An editor dependency reaches the preview node or the site build.
- A tester needs to understand git, the bundle or the overlay to try it.
- The editor keeps a second source of truth for anything the server already knows (the changeset, revisions, the build state).

## 3. Constraints

Unchanged from SYSTEM-DESIGN and the README: TypeScript with no build step on the server, one test file per source file, LF only, Zod at the boundaries, hostile keys, the import rules of decision 4.

New for this phase:

- **The editor is browser code and needs a bundler.** *(Review amendment.)* The editor is bundled **once, before start, not at start-up**: `npm run build -w cms-editor` runs rolldown (the bundler the workspace already has) and writes `cms-editor/dist/` (gitignored) with content-hashed file names and a `manifest.json` naming the entry files. `cms-server` serves those static files and never runs a bundler for the new editor; if `dist/` is missing it refuses to start with a message that names the build command. `npm start` and `npm run demo` run the build first. rolldown is a dev dependency of `cms-editor`, so a phase 4 image ships `dist/` and not the bundler or the editor source. No dev server and no second toolchain; `npm run build -w cms-editor -- --watch` is the development loop. The test editor keeps its start-up bundle until 3.5b deletes it.
- **Memory is commit charge.** The R8 budget (growth of 30 MB or less from save 10 to save 50; 450 MB or less at save 50) still holds with the editor served. The preview node gets its own figure, because render isolation (section 6) adds to it.
- **The preview renders only valid drafts.** A draft that fails the schema answers `422`, so while a required field is empty the preview keeps the last good render. The editor must make that state obvious (5.5).
- **Gates (U4, decided 2026-11-23):** logic modules under the mutation gate (per-file 80 on changed files, the pooled `break` 75); views get type checks, lint, coverage and browser tests.
- **Machine:** `[build]` tasks run one at a time, as in phase 2.

## 4. The shape

```text
 CMS origin (cms.localhost)                         preview origin (preview.localhost)
 ┌───────────────────────────────────────────┐      ┌──────────────────────────────┐
 │ editor SPA (cms-editor)                   │      │ site page + bridge           │
 │ ┌───────────┐ ┌────────────────────────┐  │      │                              │
 │ │ side panel│ │ preview frame          │◀─┼──────┼─ ready / rendered / click    │
 │ │ documents │ │ <iframe>               │──┼──────┼▶ draft { documents, media }  │
 │ │ of this   │ └────────────────────────┘  │      └──────────────┬───────────────┘
 │ │ page;     │  status bar: saved changes, │                     │ POST /__preview/render
 │ │ forms     │  build state, messages      │                     ▼
 │ └───────────┘                             │      preview node: front server
 │   model: field tree, draft store          │        └─ render pool (section 6):
 │   api: cms-contract client                │           a fresh child process per render,
 └──────────────┬────────────────────────────┘           or one shared, per site
                │ /api/*  (small additions, 5.8)
                ▼
            cms-server
```

The server side barely moves. Phase 3 is an editor, render isolation in the preview node, three changes in the bridge, and packaging.

### How a session goes

1. The editor loads, asks `GET /api/site` and `GET /api/status`, and **waits until the node is `ready`** before it loads the frame (this is the answer to 2.15d's 401 on the first load). Then it asks `GET /api/preview-url?path=/` and shows the site in the frame.
2. **The preview is the navigator.** The user browses the site inside the frame; links work. On each page the bridge announces `ready { path }`, the editor answers with the overlay, and the render answers with the documents that page read.
3. The side panel lists those documents. The user opens one and gets its form.
4. Each change updates the draft store, which sends the overlay to the bridge after 120 ms. The preview patches.
5. Save sends the dirty documents. Publish sends the saved changeset. The status bar shows what the server says, including a failed build's first error line (2.15c).
6. A second view, **Content**, lists collections and their entries, for documents no page links to, and for creating and deleting. *(Review amendment.)* Create asks for a title and proposes an id (a slug of it); an id that already exists in the collection is refused in the form before anything is sent, and if the server still answers that the document exists, the same message shows. Create and delete are offered only in collections where each entry is its own file (glob loaders). In a collection whose entries share one file (a `file()` loader) the MVP edits entries but does not create or delete them, and says so in the view.

Page-first navigation needs no list of routes and no mapping from documents to pages: the render's read log already says which documents a page uses. That read log is exactly what module state breaks, which is why section 6 comes before the forms.

## 5. The parts

### 5.1 Framework and package (decided 2026-12-05, D25)

| Option | Trade-off | Verdict |
|---|---|---|
| **A. Preact with signals, bundled by rolldown** | About 5 KB with signals. The bundler already in the server compiles JSX. Signals fit a draft store that many fields read. Tests run under happy-dom, as today | **Recommended** |
| B. Stay with plain DOM code | Nothing new, but nested forms (arrays of unions of objects) by hand is where bugs breed; `editor.ts` is already 39.6 KB for text areas | Rejected |
| C. React | Familiar, about ten times the size, and the workspace's React belongs to the sample site; the editor must not share a version with a tenant's site | Fallback if A disappoints |
| D. Svelte 5 | Small output; needs its compiler in the bundle step and in the test run | Rejected |
| E. Astro or SvelteKit in server mode | A second build and server; D17 already declined it | Rejected |
| A form library (RJSF and similar) | Fast start; poor fit for block lists and discriminated unions | Rejected: write the field renderer |

A new workspace package, **`cms-editor/`**, holds the SPA. `cms-server` serves its built files (section 3) and never imports its code. A dependency-cruiser rule: `cms-editor` imports only `cms-contract` and `preview-protocol`, plus `preact` and `@preact/signals`.

```text
cms-editor/
├─ src/
│  ├─ api/        api.ts, messages.ts, media.ts, status.ts   (moved from cms-server/editor/)
│  ├─ model/      field-tree.ts, draft-store.ts, paths.ts, persist.ts (the display-name rule lives in cms-contract)
│  ├─ preview/    controller.ts (protocol, debounce, newest wins), focus.ts
│  ├─ ui/         fields/*, panels/*, app.tsx
│  └─ strings/    en.ts (the alpha), es.ts (the MVP), the `Strings` type
└─ test/          browser journeys
```

**Strings are a typed dictionary from the first commit (D32).** `Strings` is a type with one key per text; a text with a number or a name is a function (`savedCount: (n: number) => string`), and dates and numbers go through `Intl`, plurals through `Intl.PluralRules`. No view holds literal text. A second language is then one more object of that type, and TypeScript refuses a missing key. What stays in English: technical text from below the editor (build errors, git messages) and the site's content. The API's error codes map to dictionary keys in `messages.ts`, so every user-facing answer is translated.

The moved modules keep their tests and their mutation scores; the move is a task of its own, with no behaviour change, so the scores carry over unchanged.

### 5.2 From `schema.json` to a field tree

A pure function turns a collection's schema (with 2.14c's markers and `ui` hints) into a tree of field nodes. The view renders nodes and never reads JSON Schema. 2.14c already classifies every sample field into the node kinds below (`schema-kinds.ts`, a test helper); the field tree is the production version of that classifier and reuses its test cases.

| Schema (2.14c) | Node | Widget |
|---|---|---|
| `string` | `string` | one-line input |
| `string` with `ui.widget: 'textarea'`, or a value with a line break | `text` | multi-line |
| `string` with `ui.widget: 'markdown'` | `markdown` | monospace text area |
| `string` with `ui.widget: 'public-image'` | `string` | one-line input with a thumbnail of the `public/` file (D22: still a text field) |
| `string` with `enum` | `enum` | select |
| `cms: 'date'` | `date` | date input, written back in the file's own form (a date or a date-time) |
| `cms: 'image'` | `image` | thumbnail, upload, clear |
| `cms: 'reference'` | `reference` | select filled from `GET /api/documents?collection=` |
| `number`, `integer` | `number` | number input |
| `boolean` | `boolean` | checkbox |
| `array` | `list` | items with add, remove, move up, move down |
| `object` | `group` | collapsible section |
| `oneOf` with `cmsDiscriminator` | `union` | "add block" menu by type; each item shows its type's fields. The discriminator is a hidden field of its branch: changing a block's type is not offered (remove and add instead) |
| `anyOf`/`oneOf` of one schema plus `{type: "null"}` | that schema's kind, `nullable: true` | the widget of that kind; clearing writes `null` (built in 3.4a) |
| anything else (including a `oneOf`/`anyOf` without `cmsDiscriminator` and not a nullable), `unknown`, or a collection whose schema failed to export | `json` | the fallback of 5.3 |

- **Labels:** `ui.label`, else the key made readable (`meta_title` becomes "Meta title").
- **Hidden:** `ui.hidden` hides the field; its value is kept and saved unchanged.
- **Order:** the schema's property order.
- **A document's name in lists:** `title`, else `name`, else the first string field, else the id. Computed server-side (5.8).
- **The body** of a Markdown or MDX document is one more `markdown` node, outside `data`. For MDX the form says "body preview after save".
- **Build-time fields** (D1) carry an "applies after rebuild" note, from `buildTimeFields`.
- **Read-only documents** (`editable: false`) open with every widget disabled and the reason shown.
- **Data documents** (the four `data:` documents of the sample classify as `unknown` today) open in the JSON fallback, whole.

### 5.3 The JSON fallback

The rule that makes an MVP safe: **any node the generator does not understand becomes a small JSON editor for that field alone.** The rest of the document keeps its typed widgets.

- The fallback parses on each change; invalid JSON keeps the last valid value in the draft and shows the error under the field.
- A value that does not match its node (a string where the schema says object) also falls back, for that field, with a note.
- Keys present in the file but absent from the schema are kept and shown under "Other fields" as JSON. The codecs already preserve them; the editor must not drop them when it rebuilds the value.

This is what lets done-when item 2 be a test and not a hope.

### 5.4 Drafts

- **Store:** one entry per document key: `{ baseRevision, value, dirty }`. Signals, so a field re-renders only when its own path changes.
- **Persistence:** `localStorage`, key `avc:v1:<site>:<document key>` *(review amendment: the `v1` segment lets a later format change migrate or drop old drafts; phase 4 adds the user, section 10)*, written after a pause in typing. *(Review amendment.)* The pending write is also flushed at once on `pagehide` and on `visibilitychange` to `hidden`, so closing the tab does not lose the last keystrokes. If the quota is hit, the store goes on in memory and the status bar says drafts are not being kept.
- **On load:** each stored draft is checked against the server's revision. Same revision: restored. Different: restored and flagged "changed since you started", with "keep mine" and "discard mine". This is the same choice a `409` offers at save, shown earlier.
- *(Review amendment.)* **A stored draft whose document no longer exists** (deleted upstream, or renamed: identity is the path, A18) is not restored into a form. It is listed under "Drafts for missing documents" with "copy as JSON" and "discard", so the text is not lost and nothing is saved to a path that no longer exists.
- *(Review amendment.)* **Two tabs on the same document** is a stated MVP limit: the last tab to write wins in `localStorage`. A tab that receives a `storage` event for a document it holds as dirty shows "this document is being edited in another tab" on that form. No locking.
- *(Built in 3.1b.)* The persist debounce is `DRAFT_WRITE_PAUSE_MS` = 500 ms, apart from the 120 ms render debounce. The other-tab rule fires on any `storage` event for a dirty document's key, a removal (a save or discard in the other tab) included; `storage.clear()` (key null) is ignored, since the editor never calls it.
- **The overlay sent to the bridge** is `GET /api/overlay` merged with the dirty drafts, drafts winning; the media map likewise. This is the test editor's rule, kept.
- **Undo:** the browser's own, per field, and "discard changes" per document. Nothing more in the MVP.

### 5.5 Validation and the frozen preview

- The render route already validates every draft and answers `422` with field paths. With a 120 ms debounce that is live validation, so the MVP adds **no client-side schema validator**. The editor checks only `required`, so an empty required field is marked before the round trip.
- A `422` maps each path to its field (`messages.ts`), opens the group that holds it, and puts the preview in a visible "showing the last valid version" state until a render succeeds.
- A save's `422` uses the same mapping, so an error looks the same wherever it comes from.
- **Field paths are segment arrays end to end** (3.5d, Architect ruling). The walker and the form read and route by each field's raw key. A display string such as `site.base_url` or `tags[]` is for display only and is never parsed back. A `422` carries its path as a segment array. Any new path (3.4e included) follows the same rule.

### 5.6 Preview fidelity (changes in the bridge)

Three changes, in `preview-render-server/src/client/`. They touch phase 1 code.

1. **No patch when nothing differs.** If the envelope the editor sends is empty (no documents, no media), the bridge still renders, to learn the page's documents, but does not patch **while the live page is still at its built baseline**. The built page already is the saved content. *(Review, 2026-12-07.)* After an earlier patch, an empty envelope (the last draft or media item was discarded) must patch back to the saved render, otherwise the discarded value stays on screen. After a publish and its rebuild this is the usual first load, and it is the load that breaks script widgets today.
2. **A reload mode for script-dependent pages.** `patch.ts` morphs, and a morph cannot bring a script-initialized widget back. For pages marked `reload` in the site config, the frame reloads at the page's real URL and the preview node serves the built page's `<head>` with the rendered `<body>`, so every script runs as on a normal load.
   - *(Review amendment.)* **How the bridge learns the `reload` pages:** at run time, from `GET /__preview/config`, the route that already gives the bridge the editor origins. `cms-server` passes the site config's `reload` patterns to the preview node at start (an environment variable beside `PREVIEW_EDITOR_ORIGINS`), and the route answers them. No protocol change and no rebuild: a change of marking takes effect at the next start of `cms-server`. The editor reads the same patterns from `GET /api/site` for its longer pause. Rejected: integration options (a rebuild per marking change) and an editor message (a second protocol change before 3.7a). The reload-mode task confirms it works with the `reload` patterns (3.2a could not: the route returns none yet).
   - **Spike result (3.2a, 2026-12-06).** Rejected: writing the rendered HTML into the frame's document (`document.open` keeps the page context, so a custom element upgrades before its children are parsed); a form post to a render route as built (the render has no build assets, and the frame URL is the form route). Chosen, proven statically: the built page's `<head>` plus the rendered `<body>` initializes all three carousels on `landing/home-v2` after an edit, with no console errors. Deferred to a later reload-mode task: the reload at the real URL, the baseline across the reload, the marked-page check, view transitions on `/`, 20 cycles, and timings. The built page's own body scripts (for example `page.*.js`) must be kept, not only the scripts in the render. The chosen mechanism, for step 2: the render is kept per (preview session, path), newest wins, with a short time-to-live. The bridge saves `scrollY` and reloads. The GET for that path serves the built head plus the kept body, `no-store`, behind the preview cookie. After the reload the next render equals the baseline, so nothing patches and there is no loop.
   - **A baseline, not the live DOM.** After a reload the bridge keeps the HTML it loaded and compares the next render with that, not with a DOM that scripts have changed. Equal means do nothing.
   - **A longer pause** before a reload render (about 600 ms), so typing does not flicker.
   - **A "Reload preview" button** in the editor, always there, for pages nobody marked. It ships in the alpha, before the reload mode. After a reload the preview shows the saved page with the draft patched in; script widgets may not reflect the draft until it is saved.
   - Marking is manual in the MVP. Detecting it is a later refinement.
3. **JSON-LD and `define:vars` scripts are replaced, not appended** (D6's planned fix).

The bridge's debug log goes behind a flag (carried from task 1.6a). The bridge is bundled into the site's build, so a bridge change needs a rebuild to show (seen in PR #99): the protocol bump of 5.7 forces that rebuild once.

### 5.7 Click-to-focus

- **In the bridge:** an "edit clicks" mode, switched by the editor. While it is on, a click does not navigate; the bridge sends `preview:click { text, tag }` with the clicked element's own text. *(Review amendment.)* The switch is a new editor-to-page message, `preview:edit-clicks { on: boolean }`; the bridge starts with the mode off on every page load, and the editor sends the current state after each `preview:ready`. Both messages are in the one protocol bump below.
- **In the editor:** find the string fields of the page's documents whose value equals the text, or contains it. One match: open that document, scroll to the field, focus it. Several: list them. None: say so.
- No change to the site and no marker in the HTML. It covers text, which is most of what people click. Images and structure are not covered in the MVP.
- This adds a message, so `PROTOCOL_VERSION` goes up and old bundles rebuild once (D14). It is the phase's one protocol change, and the moment to add 2.14k's reserved `base` field.
- **Later, if text matching proves weak:** carry field paths in the render itself (invisible markers, the "stega" technique). More exact, and it can break string comparisons in site code, so not for the MVP.

### 5.8 Server additions

Small, and all in `cms-contract` first:

- `GET /api/documents?collection=` answers a display name per entry (5.2's rule, computed server-side so lists do not load every document).
- `GET /api/site`: the site's name, the preview origin, the editor's settings from the site config (the `reload` patterns, the configured render isolation mode), and the versions. One call at start instead of four. *(Review amendment.)* It does **not** carry the `ui` hints: 2.14c writes them into `schema.json` at build time, and the editor reads them from `GET /api/schema`. One source, as the anti-goals require. The effective isolation mode (after `auto`) is in `GET /api/status`.
- `GET /api/diagnostics`: what a problem report needs and nothing else: versions, OS and Node, the bundle's identity, the build and sync state, the render isolation mode, the last errors with the first build error line. No content, no secrets. *(Review amendment.)* Every path in it is relative to the site (absolute paths carry the OS user name), and the remote URL has its credentials removed (the user and password part of `https://token@host/...`, and any query string). A test checks both.

No existing route changes shape. The error table in `CMS-SERVER.md` is updated by hand for any new code (no test keeps it in step, 2.13b).

## 6. Render isolation (2.15a)

### 6.1 The problem

The preview node imports the site's built server code once and renders every request in that one process. A module-level variable in site code lives as long as the process. AstroWind's `src/utils/blog.ts` loads the posts into `let _posts` on the first call and returns that copy after. The CMS learns a page's documents, and injects drafts and saved content, through the collection reads of each render. A cached copy skips the reads, so:

- the editor lists no documents after the first render (evidence 2026-12-04: three renders listed 7, 0 and 0);
- drafts and saves never reach the page.

This is common in templates, not an AstroWind oddity. Tina avoids it by never re-rendering on the server while editing: the site must route its content through Tina's client-side data hook, so the cost falls on the site author. Our design re-renders the site's own server code, so any Astro site works unchanged, and so we must give every render fresh module state.

### 6.2 The options and the choice (decided 2026-12-05, D26; the spike sets the default mode)

| | Option | Fixes it | Cost |
|---|---|---|---|
| a | Re-import the bundle per render, with a version on every module path | Yes | Node never unloads a module: memory grows by a copy of the site per render, which needs a restart scheme; which modules to version is easy to get wrong |
| **b** | **A fresh worker thread per render.** The front server stays on the main thread; each render runs in a worker that imports the site's render module, renders once and exits. One spare worker is always loading, so a render does not wait for a load | **Yes, for any site** | One spare worker in memory (two with warm-up, below); a render may wait behind the running render of its page; the render call crosses a thread boundary |
| c | Restart the node on each save | No: drafts and the read log are still stale between saves | A few seconds per save |
| d | Document it as a limit | No | Such sites cannot be edited |

**Recommended: (b), with three modes per site,** set in the site config as `renderIsolation`:

- `fresh`: a use-once worker per render (the default if the spike shows outcome 1).
- `shared`: one module graph for all renders. Fastest, for sites known to be stateless. *(Review amendment.)* It runs in **one long-lived worker**, not on the main thread, so the render timeout can stop it and an error in site code cannot take the front server down. A terminated shared worker is replaced by a new one.
- `auto`: at warm-up the node renders the home page twice in one shared worker and compares the documents read. Fewer documents on the second render means module state: the site switches to `fresh` and the editor says so in the status bar. Otherwise it stays `shared`. This is the default if the spike shows outcome 2 or 3. *(Review amendment.)* The home page alone misses a site that caches only on some routes, so `auto` also checks at run time: the pool keeps, per path, the number of documents its first render read; a later render of the same path that reads fewer switches the site to `fresh` at once, renders that request again in a fresh worker, and the status bar says so. The mode belongs to the bundle: each new bundle (a rebuild) starts in `shared` and runs the warm-up check again.

*(Review amendment.)* **The pool, precisely:**

- **Newest render wins, per page.** For each page at most one render runs and one waits. A new request for the same page replaces the waiting one, which answers `superseded` (the bridge already ignores a render that is not the newest). Typing therefore costs one render per worker load, not one per keystroke.
- **Typing under `fresh` has its own budget.** A fresh worker's first render takes 1.6 to 4.9 s (3.0a), so the `shared` budget of section 8 (p95 at most 250 ms, keystroke to patched preview) applies to `shared` only. The `fresh` budget is in section 6.3 and section 8.
- **A worker that fails while loading** (the site's code throws on import) is not respawned in a loop: the pool backs off (1, 2, 4 s, up to 30 s), the status reports `render-worker-failed` with the first error line, and a render asked meanwhile answers that error instead of waiting.

Bonuses of workers: a render that hangs can be stopped (`worker.terminate()` after a timeout, 10 s to start with) instead of blocking the node, and an unhandled error in site code kills one worker, not the node.

*(Spike decisions, 2026-12-05, Architect; the spike is `spike/3.0a-render-isolation` at `b855a25`.)*

- **Warm-up.** `POST /__preview/warm` is part of the pool, not a new surface: it carries no site state. A spare is *ready* only when it is loaded and has run the warm-up. The pool keeps two spares, warmed one at a time. A render that finds no ready spare takes a loaded-only worker, or a cold one if none is loaded. It does not wait for a warm one.
- **Waiting, per mode.** Under `fresh`, a render never waits for a spare: with no ready spare it takes a loaded-only worker, or a cold one. It may wait behind the running render of the same page. Per page, one render runs and one waits, and a newer edit replaces the waiting one, which answers `superseded`. Under `shared`, renders queue in the one worker.
- **Crash safety.** Every worker lifecycle step (load, warm, exit) is serialized: at most one worker is loading, warming or exiting at a time. The spike saw two warm spares crash in 4 of 6 repeats on sample-site; the cause is not known yet. A native crash in a worker must show as `render-worker-failed` or the restart state, and lose no drafts (drafts live in the browser). The cms-server supervisor restarts the preview node with backoff as the safety net. If serialized workers still crash, the pool moves to a child process (more memory, survives a crash). That is a return to the Architect, not a silent change.
- **Budgets.** Section 6.3 and section 8.

*(Amended 2026-12-06, user, after the 3.0d crash finding: child processes, not worker threads.)* The worker threads of this section are replaced by **child processes**; every rule above (modes, newest render wins per page, the 10 s timeout, the backoff, `superseded`, `render-timeout`, `render-worker-failed`, the two warm spares warmed one at a time, a render never waits for a spare) stays. What changes:

- **The pool forks.** `child_process.fork` of a render entry, with IPC for jobs and answers. A child warms by calling its own `POST /__preview/warm` in-process. The strict serialization of the spike decisions is dropped: warming and rendering may overlap, since the crash needed two threads in one process.
- **Why.** In the 3.0d build, two worker threads running the site's heavy code at once, then exiting, segfaulted the node (exit 139): 6 of 6 churn runs on sample-site and 3 of 3 on AstroWind, with load, warm and exit serialized. Serializing the renders too stopped it, but it breaks the "never waits for a warm one" rule, it misses the 5 s and 8 s gate (AstroWind median 5.3 to 6.0 s, p95 8.7 to 9.9 s), and threads kept up to +408 MB of commit charge after they exited. A child process fixes all three: a crash kills one child, not the node; the OS takes back all of a child's memory at exit; spares can warm while a render runs.
- **Spares in config:** `renderIsolation.spares: 0 | 1 | 2` (default 2), so a small machine runs lean.
- **Spares only while editing** *(2026-12-06, Architect and user)*. With no editing session the pool keeps zero children, so a dormant instance stays near its idle figure (about 150 MB). A session starts with the editor's existing `POST /__preview/warm` call, which now also starts the spares, one at a time as before. It ends after N minutes with no render or warm call (`renderIsolation.idleMinutes`, default 15); the pool then lets its spares exit. The first render after an idle period may take a cold worker, which is accepted. The memory gate records the dormant figure (node plus zero children) next to the active one.
- **Memory cap.** At start the pool reads the cgroup memory limit when there is one (Linux, containers), else total RAM. If the cap cannot hold the base, one live worker and the configured spares (from the measured per-child figures), the pool lowers the spare count and logs why. The sizing is a pure function with a unit test; the cgroup read may be a stub on Windows.
- **Children die with the node.** The parent kills its children on exit and on signals, and each child exits when its IPC channel disconnects (this covers a parent that dies hard). A test on Windows checks that no orphan survives `taskkill /F` on the parent.
- **Decisions on the first review of 3.0d (2026-12-06, Reviewer and Architect; recorded as known limits and intent).**
  1. *Validate runs on the node's main thread, as in phase 2.* A schema in site code that hangs blocks the node while it runs; the supervisor restarts the node. Accepted for the MVP. Only renders run in a child, so a hanging validate is a known limit, not a render timeout.
  2. *One render at a time per site under `fresh`.* The sizing (`FOOTPRINT` in `pool/sizing.ts`, the memory cap) assumes one live child. Newest-wins stays per page for the waiting render: one render of a page runs and one waits, and a newer request replaces the waiting one; a render of another page queues behind the running one. A waiting render is never started while a live child runs.
  3. *Children inherit the node's environment except the two gate secrets* (`PREVIEW_TOKEN_SECRET`, `PREVIEW_INTERNAL_SECRET`, any letter case). Intended: a site's code may read its own configuration variables; the gate secrets are the only ones the node keeps from it.
- **Gates unchanged:** the crash gate (the `WARM=1 SPARES=2` trace loop and at least 200 churn cycles on both sites: zero node crashes; a child crash, if one happens, is counted, reported and recovered by the pool); the budget gate (5 s median, 8 s p95 on AstroWind); the memory budget is the **sum over all processes** (node plus children, commit charge per process, summed), with the 20% margin, and the memory retained after the children exit is recorded (expected near zero). If processes still miss 5 s and 8 s, the 3.0d report says so with the numbers and nothing is relaxed.

### 6.3 The spike (3.0a), first task of the phase

Measure on sample-site and on AstroWind (the user's test repo): the time for a fresh worker to load the bundle and render its first page; the commit charge of one worker; whether three renders in a row list the same documents (7, 7, 7); whether the Astro container, `sharp`, the overlay and the content shim run inside a worker. *(Review amendment.)* Also replay a typing trace (an edit every 150 ms for 10 s) under `fresh` with newest-wins and one spare, and record how many renders found no ready worker and the keystroke-to-preview time, to set the `fresh` budget.

| Outcome | What we see | Then |
|---|---|---|
| 1. Clean | Load under about 1.5 s, a worker under about 150 MB, correct on both sites | `fresh` is the default; build (b) |
| 2. Correct, slow | Load 3 to 10 s | `auto` is the default; the spare worker hides most of it; `fresh` only where needed |
| 3. Correct, heavy | A worker 300 MB or more | `auto` is the default; no spare worker for `fresh` sites (each render waits for its worker) |
| 4. Does not run in a worker | `sharp`, `import.meta` or Vite-only code fails in a worker thread | Retry with a child process; if that fails too, the design comes back to the user with (a) and (d) |
| 5. Still stale | Fresh workers still list 7, 0, 0 | Misdiagnosed: the state lives elsewhere (disk, a cache folder, native code). Stop and report |
| 6. Breaks something else | AstroWind passes, but sample-site's overlay or islands break across the boundary | Fix the boundary before building |

The spike is one task of a day or less. It ships a measurement table and a recommendation, not production code. Its result is recorded in this section and confirms or changes D26.

**Result (2026-12-05, branch `spike/3.0a-render-isolation` at `b855a25`, `scripts/spikes/3.0a/REPORT.md`):** outcome **2, "Correct, slow"**. Recommended default **`auto`**, as this section already gives for outcome 2. Machine: Node 26.12.1, Windows 11, 16 GB RAM with 2.8 to 3.2 GB free during the runs, so timings vary up to 2x run to run.

| Measure (mean of 3, ms) | sample-site | AstroWind |
|---|---|---|
| Cold worker, to first answer | 2,199 (module load 211, first render 1,934) | 4,060 (load 196, first render 3,796) |
| Spare, request to answer | 1,611 | 4,180 |
| Worker commit charge, module loaded / after first render | +47 / +150 MB | +42 / +217 MB |
| Node commit after 50 renders, `fresh` / `shared` (one run) | 185 / 217 MB | 258 / 295 MB |
| Documents listed, renders in a row | — | `fresh` 7, 7, 7; shared node 7, 0, 0 |
| Typing trace (67 edits, 150 ms), keystroke to preview, median / p95 | `fresh` 3,273 / 4,451; `shared` 24 / 582 | `fresh` 6,451 / 8,256; `shared` 12 / 2,924 |
| Feasibility (item 4) | container, `sharp`, overlay, content shim and islands all run in a worker; HTML identical after masking random ids; `sharp` output byte-identical | — |

Reading: the module load is cheap; the first render in a fresh worker is not. `fresh` is about one render time behind every keystroke (2 to 5 s per render), so its budget is in seconds. `auto` keeps sample-site on `shared` (24 ms median), which is the default the design wants for stateless sites. The spare worker alone does not hide the render cost.

Open from the spike, for the Architect: (a) a warm-up route, `POST /__preview/warm`, cut a fresh worker's first render to 0.1 to 0.4 s, but it is not in this design; (b) two warm spares crashed in 4 of 6 repeats on sample-site, unexplained; (c) the proposed `fresh` acceptance budget of 5 s median and 8 s p95 on AstroWind is the spike's suggestion, not yet decided. The commit-charge rows are one run each.

**Decisions from the spike (2026-12-05, Architect).** (a) the warm-up route joins the pool (6.2). (b) the crash is serialized first, then investigated for up to half a day; a pool that can segfault does not ship, and the crash gate is in 3.0d. (c) the `fresh` budget is set as in section 8: median at most 5 s and p95 at most 8 s, keystroke to preview on AstroWind, measured with the real pool (warm spares, serialized); a 3 s median is recorded as a drift target that does not fail the gate. If the warm pool does not reach 5 s, the 3.0d report says so; the number is not relaxed. The `shared` budgets stay as they are. UX: the last good preview stays visible, and "rendering..." shows when a render has been pending for more than 300 ms. Memory: the `fresh` budget is base, plus the plateau, plus one live worker, plus one warm spare, each measured (the warm spare first) and set with a 20% margin.

**Crash finding from 3.0d (2026-12-06, builder's investigation; Architect and user decided child processes, 6.2).** The pool as specified (worker threads, load, warm and exit serialized, two spares) died with a segfault in 6 of 6 churn runs on sample-site (10 to 30 cycles) and 3 of 3 on AstroWind. Minimal trigger: two worker threads running the site's heavy code at once, then exiting; the crash comes soon after the exits, often at the next worker load. Warm-up beside warm-up, a cold render beside a warm-up, and a cold render beside a cold render crashed 3 of 3 each; one thread alone, idle spares, a hot render loop beside a cycling worker, and two concurrent loads crashed 0. Ruled out: forced or delayed exits, waiting for the warm-up, one spare instead of two, and five V8 flags (`--liftoff-only`, `--no-wasm-tier-up`, `--wasm-lazy-compilation`, `--no-wasm-async-compilation`, `--single-threaded-gc`). `sharp` is not loaded in a preview render on either site; five native addons are (satteri, rolldown, lightningcss, tailwind oxide, the Astro compiler binding), and pairs of the first four, and the shiki and oniguruma wasm alone, did not crash. **Untested: the Astro compiler binding and `AstroContainer`.** The cause is not found.

## 7. Releases

The product needs feedback early, so phase 3 ships twice.

### 7.1 Alpha (`v0.1.0-alpha.1`), the tester preview

The first moment the product can be judged. It contains:

- the `cms-editor` shell, the field tree, the draft store with persistence;
- every widget of 5.2 and the JSON fallback, so every sample field is editable;
- save, publish, the changeset panel, conflicts and restored drafts;
- render isolation as the spike decided;
- the "Reload preview" button (not yet the reload mode);
- `npm run demo`, `npm run doctor`, the quick start, the browser check (9.4), "Report a problem", and the GitHub issue template;
- the test editor removed.

The alpha is a checkpoint with the user before it is tagged: the user runs the quick start on a clean clone and edits the sample and their own site. What is learned reorders the MVP wave.

### 7.2 MVP (`v0.1.0`), the phase close

The alpha plus: the Content view (create, delete with referrers), Spanish with a language switcher (D32), the three bridge changes of 5.6, click-to-focus with the protocol bump, the fixes from alpha feedback, the done-when tests, the measurements, the non-developer session and the fresh-machine runs.

### 7.3 What a release is

A git tag and a GitHub release with notes: what works, what is cut and why (the non-goals of section 2), the supported browsers and systems, the known issues, how to report a problem, and the license. No npm package and no container: that is phase 4.

**License** (user, 2026-12-05, D34): the project is licensed under **Apache 2.0** (the `LICENSE` file, PR #106). `sample-site` keeps its own MIT license. The release notes and the quick start say so; the `license` field of each package's `package.json` is a task (3.8c).

## 8. Measured at the end of the phase

| What | Against |
|---|---|
| Editor bundle size, raw and compressed | A budget set from the first build, then gated like the render budgets |
| Keystroke to patched preview, in the browser, on `landing/long`: median and p95 | `shared`: p95 at most 250 ms; the median is recorded, not gated *(decided 2026-12-07, user, after 3.4b: the editor's own render pause, `DRAFT_PAUSE_MS` = 120 ms, is inside the keystroke-to-preview time; 3.4b measured median 205 to 245 ms and p95 231 to 293 ms; the 60 and 100 ms of phase 1 stay as the server-side render budgets of the e2e test, they do not include the editor)*. `fresh`: median at most 5 s and p95 at most 8 s, with the warm serialized pool; a 3 s median is a drift target, not a gate (6.3) *(review amendment: a fresh render waits for a worker load, so it cannot meet the phase 1 budget)* |
| Render time with a fresh worker, cold and with the spare ready | The spike's numbers |
| `cms-server` commit charge with the editor served (`measure:cms-memory`) | R8: growth 30 MB or less, 450 MB or less at save 50 |
| Preview node commit charge, `shared` and `fresh` | `fresh`: base, plus the plateau, plus one live worker, plus one warm spare, each measured (warm spare first in 3.0d), with a 20% margin (6.3). *(Amended 2026-12-06: the sum over the node and its child processes, commit charge per process; the memory retained after the children exit is recorded.)* |
| Clone to first edit, on two operating systems `[user]` | Recorded; no budget |
| `npm run measure:listing` | D7's review, as decided |

Memory is commit charge (`PrivateMemorySize64` on Windows); rss is printed for information only.

Typing lag is measured by `measure:typing` over five undisturbed runs. The browser suite records it and gates only the mode; the p95 gate returns with the performance task (WORKPLAN 3.5f).

## 9. The tester's first run

Grounded in what failed in the phase 2 runs.

### 9.1 One command

- **`npm run demo`** at the repo root: checks the prerequisites (it runs `doctor`), makes a local bare remote from `sample-site` (today's `dev:remote`), builds, starts and prints the URL. A second run reuses what exists.
- **`npm run doctor`:** Node version (26), git version, the two host names resolving, the ports free, the remote reachable (SSH key or credential helper), the config inside the workspace (2.14a F8). Each failed check prints the fix.

### 9.2 The tester's own site

Experimental in the MVP, and said so. Phase 2 showed the main obstacle: the workspace must hold every package the site imports (D23 option A), and `npm install --no-save` prunes the previous ones (findings 1 and 6; AstroWind needed 16 packages).

- **`npm run site:deps -- <site folder>`** reads the site's `package.json`, lists the packages the workspace lacks, and installs all of them in one `npm install --no-save` command. It prints the list it installed and says that `npm ci` removes them.
- **`doctor` with a site config** checks that every package the site's `package.json` names resolves from the site's clone, before the first build fails on it.
- The quick start keeps the compatibility list (RUN-CMS-SERVER.md section 7), including render isolation.

### 9.3 Seeing what went wrong

- The status bar shows a failed build's first error line (2.15c).
- The node's stderr is already in the CMS log (2.14a-3).
- "Report a problem" downloads `GET /api/diagnostics` as a file. A GitHub issue template asks for it. Nothing leaves the machine by itself. *(Review amendment.)* The template says, before the upload field, that issues in this repo are public, and asks the tester to read the file first.

### 9.4 Browsers

- Supported: Chromium-based browsers (Chrome, Edge, Brave). The preview cookie is a partitioned `SameSite=None` cookie, checked in Chromium.
- Safari: the WebKit smoke dropped the cookie in every variant, so the preview does not show. Firefox is untested.
- **The editor checks it.** *(Review amendment: the first version read the frame's `401`, which a cross-origin frame cannot show the editor; the gate answers a plain-text `401` from `front-server.ts`.)* The check: the frame's `load` event has fired, `GET /api/status` reports the node `ready`, and no `preview:ready` has arrived within 5 s. Then the editor replaces the empty frame with "The preview did not answer. This browser probably blocks the preview cookie: use a Chromium-based browser (Chrome, Edge, Brave). If you already do, press Reload preview." The same symptom can have another cause (a broken bridge), so the text says "probably" and offers the reload. No protocol change, no change to the gate. Rejected: a 401 page with a script that posts a message to the editor (a script and a CSP change in the gate). The quick start says the browser rule up front.
- **Thumbnails.** *(3.4d, Architect ruling.)* `img-src` is `'self'` plus the preview origin, for thumbnails of site images; the preview cookie still gates them. Deployment requirement: the thumbnail, like the frame, needs the preview cookie sent cross-origin, which works because the two origins are same-site (`*.localhost`, or subdomains of one domain). A deployment that puts them on different sites breaks both. The quick start (3.8b) and the phase 4 profile state "same site".

### 9.5 The first load

The editor loads the frame only when `GET /api/status` reports the node `ready` (4, step 1). The status poll of 2.12d-1 already exists. This is expected to remove 2.15d's 401; the task that builds the shell reproduces 2.15d first and confirms.

## 10. Ready for phase 4

Phase 4 is the container, auth and webhooks. The MVP should leave it nothing to undo.

| Phase 4 needs | Phase 3 leaves |
|---|---|
| Serving the editor from one image | Static, content-hashed files in `cms-editor/dist/`, built before start (section 3); `cms-server` serves them and runs no bundler, so the image needs neither rolldown nor the editor source |
| Drafts that belong to a user | *(Review amendment.)* Draft keys carry a version, `avc:v1:<site>:<key>`. Phase 4 adds the user: `avc:v2:<site>:<actor>:<key>`, with a one-time move of `v1` drafts to the first user who logs in, and a user's drafts cleared on logout or on a change of user (after a warning if any is dirty) |
| Sessions and one admin account | One middleware sets the `actor` (the 2.14j seam, built in 3.3b); the editor's `api.ts` handles a `401` in one place |
| A session cookie safe from site code | The origins rule and the `Origin` check of 2.14e; the same-site cookie spike (2.14e item 4) runs in phase 4 before this row is built |
| A site with its own dependencies | D23; `site:deps` is a helper, and no new phase 3 code assumes the workspace's packages beyond D23 option A |
| Untrusted uploaders or site authors | SVG uploads stay refused while the css-what advisories are waived (WORKPLAN H3): `svgo` runs only on SVG files the site author ships, at build time. Accepting SVG uploads, or letting untrusted users add site source, re-opens the waiver |
| Surviving a container restart | All state under `.cms/<site>/` and the browser; the backup ref (U5) is built in phase 4 |
| Configuration from the environment | `GET /api/site` is the editor's only source of settings |
| Bundles that move between machines | Phase 3 adds only the bridge changes and the protocol bump |
| Running the preview node in a container | *(Amended 2026-12-06.)* The render pool forks child processes (6.2). The Docker image runs with `--init` (or tini) so children are reaped, and on Debian-slim, not Alpine (glibc native binaries) |
| Sizing a small server | *(Amended 2026-12-06.)* `renderIsolation.spares` and the cgroup-aware cap (6.2). Re-measure the `fresh` budget (5 s median, 8 s p95) on a 2-vCPU Linux VPS, about 2 GB RAM recommended for an AstroWind-size site |
| Deployment profile | *(Added 2026-12-06, Architect and user.)* **No database:** git is the source of truth and drafts live in the browser; the server's state is files (the clone, build output, media metadata), so it needs a persistent disk or volume. **Memory by state, AstroWind size:** dormant about 150 to 250 MB; editing a `shared`-mode site about 300 to 450 MB; editing a `fresh`-mode site about 0.7 to 1 GB; peak, a code rebuild while editing, about 1.5 to 2 GB (an estimate to measure in phase 4). Builds run only when the site's code changes upstream, never for content edits. **Targets:** MVP is an always-on VPS with 2 GB and 2 vCPU; a later option is a scale-to-zero container (Fly machines, Cloud Run) with a persistent volume and at most one instance (one writer to the clone), with a cold start of about 5 to 15 s; serverless functions do not fit (long-lived processes, files on disk, multi-minute builds). **Docker:** Debian-slim with `--init`; the clone, the site's `node_modules` and the build cache on a volume; the pool sizes itself from the container's memory limit; the container overhead on Linux is negligible; Docker Desktop is not the local path, `npm start` is. Phase 4 measures the build peak and re-measures the `fresh` budget on that VPS |
| Isolation between tenants' code | Render workers (section 6) are the seam: a tenant's render already runs in its own child process |

## 11. Risks

| Risk | Likelihood | Cost | Answer |
|---|---|---|---|
| Render workers are slow or heavy | Medium | Editing feels sluggish, or memory breaks the machine | The spike first; `auto` mode keeps stateless sites on `shared`; the spare worker |
| Site code fails inside a worker | Low to medium | Isolation cannot ship | Spike outcome 4: a child process, else the user decides |
| `schema.json` cannot express a pattern a site uses | Medium | Fields fall back to JSON | The fallback keeps it working; each fallback on the sample is a listed gap |
| The reload mode fights hydration or view transitions | Medium | Script pages stay broken after edits | The 3.2a spike; the "Reload preview" button is the floor and ships in the alpha |
| Text matching for click-to-focus is often ambiguous | Medium | The feature feels unreliable | List the matches instead of guessing; markers are the stated next step |
| Forms for deep block lists are slow | Low | Typing lags on `landing/long` | Signals keep updates local; measured in the list and union widget tasks on the 44-block page |
| Testers cannot run it | High without section 9 | No feedback at all | `demo`, `doctor`, `site:deps`, the browser check, the issue template |
| Testers use Safari | High on macOS | "It shows nothing" | The editor says so (9.4); the quick start says so first |
| The MVP's cuts are mistaken for the product's limits | Medium | Wrong feedback | The release notes and the editor say what is cut and why |
| Alpha feedback swamps the MVP wave | Medium | The phase never closes | Feedback is triaged into a task, a later phase, or closed; only blocking items enter the MVP wave |

## 12. Decisions (decided 2026-12-05)

| # | Decision | State |
|---|---|---|
| D25 | Preact with signals, in a new `cms-editor` package (5.1) | **Decided 2026-12-05 (user)** |
| D26 | Render isolation by child processes (amended 2026-12-06, user, after the 3.0d crash finding; first decided as worker threads), with `fresh`, `shared` and `auto` modes per site (section 6); the default follows the spike | **Decided 2026-12-05 (user); amended 2026-12-06 (user): child processes**; the 3.0a spike sets the default mode; the pool refined by review amendments (6.2) |
| D27 | Two releases: an alpha tester preview, then the MVP (section 7); the alpha is a checkpoint with the user | **Decided 2026-12-05 (user)** |
| D28 | MVP scope: the restricted MDX renderer (D11) and D2's plugin setting leave phase 3 | **Decided 2026-12-05 (user)** (changes D11 and D2) |
| D29 | Page-first navigation, with a Content view beside it (section 4) | **Decided 2026-12-05 (user)** |
| D30 | Click-to-focus by text matching for the MVP (5.7) | **Decided 2026-12-05 (user)** |
| D31 | The reload mode with manual marking, after the 3.2a spike (5.6) | **Decided 2026-12-05 (user)** |
| D32 | Strings as a typed dictionary from the first commit; English only in the alpha; English and Spanish with a switcher in the MVP (5.1) | **Decided 2026-12-05 (user)** |
| D33 | Supported browsers for the MVP: Chromium-based only, with the in-editor check (9.4) | **Decided 2026-12-05 (user)**; the check redefined by a review amendment (9.4) |
| D34 | The project is licensed under Apache 2.0; `sample-site` keeps its MIT license (7.3) | **Decided 2026-12-05 (user)** |

## 13. Left to the builder

- File names inside `cms-editor/`. *(Review amendment: where the bundle is made is no longer the builder's choice; section 3 fixes it.)*
- The look: one stylesheet, no component library, system fonts. Plain and legible, not designed.
- The debounce values, within "typing does not flicker".
- The status bar's wording, as long as every text is a key of the `Strings` dictionary.
- The order of the widgets after the scalars and the fallback.

## 14. Carried from phase 2

The watch items and notes carried by name at the phase 2 close (WORKPLAN-PHASE-2-CLOSE, section 1.6 and section 2.15) are tracked in [WORKPLAN-PHASE-3.md](../Workplans/WORKPLAN-PHASE-3.md) section 7. Two are answered by this design: 2.15d by 9.5, and the 2.12c "Nothing to save" note by the new shell, which shows the origin message in one place.
