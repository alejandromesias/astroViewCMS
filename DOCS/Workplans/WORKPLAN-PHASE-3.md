# Workplan, phase 3: the editor, as an MVP

Written 2026-12-05 by the architect, after `phase-2-closed` (`684f65b`, record `4fc86a5`). It turns [PHASE-3-DESIGN.md](../Designs/PHASE-3-DESIGN.md) into tasks and waves.

**Status: approved by the user, 2026-12-05,** with the decisions of section 3. Wave 15 is closed; wave 16 is next. **Review amendments (2026-12-05):** a review before wave 15 fixed gaps in the tasks below; each fixed place is marked *(review amendment)*. Task 3.8c is new (the license fields, D34).

## 1. Goal and done-when

Phase 3 builds the first editor a person can use and a tester can run, and ships it twice: an **alpha** tester preview (end of wave 17) and the **MVP** (end of wave 19). The done-when list is PHASE-3-DESIGN section 1; the close checklist (section 8 here) checks it.

Read before a task: PHASE-3-DESIGN (the section the task names), `DOCS/Guidelines/IMPLEMENTATION-RECOMMENDATIONS.md` before code, `DOCS/Guidelines/TESTING-RECOMMENDATIONS.md` before tests, and `DOCS/CMS-SERVER.md` for anything that touches `cms-server`.

## 2. Working rules (carried from phase 2)

- One worktree and branch per task, cut from the latest `main`: `npm run worktree -- new <id> <slug>`. Ids fit `^\d+\.\d+[a-z]$` (for example `3.4b`). Follow-ups get new ids, never suffixes.
- *(Review amendment.)* Builders commit freely on their task branches. A PR is reviewed by the reviewer thread (Reviewer-11.18), and the user approves before the merge. Merge when `fast`, `e2e` and `mutation-diff` are green, the reviewer approved and the user agreed.
- `[build]` tasks run an Astro build, the e2e suite or the browser suite: **one at a time**, because the machine has little memory. Other tasks run in parallel freely. `[user]` needs the user; `[ci]` is verified by a push.
- Push rarely: 2 or 3 pushes per PR.
- Targeted Vitest only, never the full suite. Stryker only through `scripts/stryker-run.mjs`, on a clean tree. Mutation exclusions need the user's approval.
- Gates (U4): logic modules under the mutation gate (per-file 80 on changed files; pooled `break` 75, never changed); views get type checks, lint, coverage and browser tests.
- A wave closes on a green `mutation-full`, started by hand on `main` after its last merge, then the tag `wave-<n>-closed`. Phase 3 waves are numbered 15 to 19.
- *(Spike rules, 2026-12-06, user and Architect, lessons from 3.0a, which flagged the crash but measured a simpler setup than the one planned to ship.)* **Measure what ships:** a spike's headline numbers come from the configuration we intend to ship (for 3.0a, two warm spares), not from a simpler variant; variants are side experiments. **Stability is an outcome:** when the design adds concurrency or native code, the outcome list includes "stable under load": N repeated cycles of the shipping configuration with zero crashes, and N is set in the brief. **An unexplained native crash means the approach is unsound:** a segfault or native crash whose cause is not found counts as a failed outcome, not a bug to work around; the spike reports it as such, and the fallback is isolation (for example a separate process), not sequencing.
- Docs-only changes go straight to `main`, no PR. LF only. No `any` outside tests.
- Each task ends with a **Result** in this file: PR, merge SHA, checks, mutation scores of changed files, anything left open.

## 3. Decisions (PHASE-3-DESIGN section 12)

| # | Decision | State | Gates |
|---|---|---|---|
| D25 | Preact with signals, in a new `cms-editor` package | **Decided 2026-12-05 (user)** | 3.0b and everything in `cms-editor` |
| D26 | Render isolation by worker threads, modes `fresh`, `shared`, `auto` | **Decided 2026-12-05 (user)**; 3.0a sets the default mode | 3.0d |
| D27 | Two releases: alpha, then the MVP; the alpha is a checkpoint with the user | **Decided 2026-12-05 (user)** | 3.8b, 3.9a |
| D28 | The restricted MDX renderer and D2's plugin setting leave phase 3 | **Decided 2026-12-05 (user)** | none (scope) |
| D29 | Page-first navigation with a Content view | **Decided 2026-12-05 (user)** | 3.3a, 3.6a |
| D30 | Click-to-focus by text matching | **Decided 2026-12-05 (user)** | 3.7a |
| D31 | Reload mode with manual marking, after the 3.2a spike | **Decided 2026-12-05 (user)** | 3.2c |
| D32 | Strings as a typed dictionary from the first commit; English only in the alpha; Spanish with a switcher in the MVP | **Decided 2026-12-05 (user)** | 3.3a, 3.6b |
| D33 | Chromium-based browsers only, with the in-editor check | **Decided 2026-12-05 (user)** | 3.3a, 3.8b |
| D34 | The project is licensed under Apache 2.0 (`LICENSE`, PR #106); `sample-site` keeps its MIT license | **Decided 2026-12-05 (user)** | 3.8b, 3.8c, 3.9a |

All are logged in SYSTEM-DESIGN section 11 (D25 to D34).

## 4. The waves

### 4.1 Table

| Wave | Tasks, in start order | `[build]` order | Ends with |
|---|---|---|---|
| 15 Foundations | **3.0a** spike (free, first), 3.0b package, then 3.0c move, 3.1a field tree, 3.1b draft store; beside them 3.8a `doctor` (free) and 3.8c license fields (free) | 3.0a, 3.0b, 3.0c | the spike's result in PHASE-3-DESIGN 6.3 |
| 16 Shell and isolation | 3.3b server additions, 3.3a shell, 3.0d render isolation, 3.4a scalar widgets and fallback, 3.2a reload spike | 3.0d, 3.3a, 3.4a, 3.2a | every sample document opens with scalars and the fallback |
| 17 Alpha | 3.4b list and group, 3.4c union, 3.4d image and reference, 3.2b bridge fixes, 3.5a save and publish, 3.5b retire the test editor, 3.8b `demo`, `site:deps`, quick start, then 3.9a the alpha checkpoint | 3.4b, 3.4c, 3.4d, 3.2b, 3.5a, 3.5b, 3.8b | tag `v0.1.0-alpha.1` |
| 18 MVP | 3.6a Content view, 3.6b Spanish and the switcher, 3.2c reload mode, 3.7a click-to-focus, alpha feedback tasks (3.10a onward) | 3.6a, 3.6b, 3.2c, 3.7a | every blocking feedback item fixed |
| 19 Close | 3.9c done-when tests, 3.9d measurements, 3.9e non-developer session, 3.9f fresh machines, 3.9g documents | 3.9c, 3.9d | tag `v0.1.0`, `phase-3-closed` |

```text
 wave 15  3.0a spike ─────────────────────┐            3.8a doctor
          3.0b package ─▶ 3.0c move        │
                     ├─▶ 3.1a field tree   │
                     └─▶ 3.1b draft store  │
 wave 16  3.3b server ─▶ 3.3a shell ◀─ 3.0c│
          3.0d isolation ◀─────────────────┘   3.4a scalars ◀─ 3.1a, 3.3a     3.2a reload spike
 wave 17  3.4b list/group  3.4c union  3.4d image/ref   3.5a save/publish ─▶ 3.5b retire   3.8b demo
          ──────────────────────────────▶ 3.9a ALPHA [user]  (tag v0.1.0-alpha.1)
 wave 18  3.6a content   3.6b español   3.2c reload ─▶ 3.7a click   3.10a.. feedback
 wave 19  3.9c tests  3.9d measure  3.9e session [user]  3.9f machines [user]  3.9g docs ─▶ v0.1.0
```

**Critical path:** 3.0b → 3.1a → 3.3b → 3.3a → 3.4a → 3.4c → 3.5a → 3.9a (alpha) → 3.7a → 3.9c → close, with 3.0c (after 3.0b) also gating 3.3a *(review amendment: 3.3b and 3.0c were missing)*. The spike (3.0a) runs beside it and must report before 3.3a merges, because the shell shows the isolation mode.

*(Review amendment.)* Ids: 3.9b is not used, on purpose (it was the alpha's feedback slot, which became 3.10a onward). No task is missing.

### 4.2 Shared files (serialize these)

| Files | Tasks, in order |
|---|---|
| `cms-server/src/editor/dist.ts` (serving the editor) | 3.0b, then 3.5b |
| `cms-server/editor/` (the test editor) | 3.0c (re-points its imports), then 3.5b (deletes it) |
| `preview-render-server/src/render/` and the preview node entry | 3.0d, then 3.7a |
| `preview-render-server/src/client/` (the bridge) | 3.2b, then 3.2c, then 3.7a |
| The site config schema (`preview-render-server`'s site config, `sample-site.config.ts`) | 3.0d (`renderIsolation`), then 3.2c (`reload`) |
| `cms-contract/src/` | 3.1a (the display-name rule), then 3.3b, then any later route change |
| `preview-protocol` | 3.7a only (the phase's one protocol bump) |
| `cms-editor/src/ui/fields/` registry file | 3.4a, then 3.4b, 3.4c, 3.4d one at a time on the registry; their widget files are separate |
| Tool configs (`biome.json`, `knip.json`, `stryker*.json`, depcruise, `vitest.projects.ts`, `scripts/check.ts`) | 3.0b, then 3.5b |

## 5. Tasks

### Wave 15: foundations

#### 3.0a Render isolation spike (2.15a) — first · `[build]` · free

- **Why:** phase 2 finding 8. A site that keeps content in module state (AstroWind's `src/utils/blog.ts`, `let _posts`) is read once: renders 2 and 3 list no documents and drafts never reach the page. PHASE-3-DESIGN section 6.
- **Do:** a throwaway harness outside the product code (a branch, not merged, or a script under `scripts/spikes/` if the user wants it kept). In the preview node of sample-site and of AstroWind (the user's test repo `atrowindCMSTest`, set up as in the 2.14a-4 run guide):
  1. Run a render inside a `worker_threads` worker that imports the site's built render module, renders `/` (and `/build-websites-with-ai` on AstroWind), returns the HTML and the documents read, and exits.
  2. Measure, three runs each, mean and range: the time from `new Worker` to the first render's answer (cold); the time with a spare worker that already loaded the module; the commit charge of one worker (`PrivateMemorySize64` of the node before and after, Windows); the same render in the shared node for comparison.
  3. Correctness: three renders in a row each in a fresh worker list the same documents (AstroWind: 7, 7, 7; today 7, 0, 0). Drafts: an overlay with a changed post title reaches the HTML.
  4. Feasibility: the Astro container, `sharp` (an image page), the overlay and the content shim, and an island page of sample-site (`landing/home-v2`) render in a worker exactly as in the node (compare the HTML).
  5. The `auto` check: render the home page twice in one shared worker and compare the documents read; it must flag AstroWind and not flag sample-site. On AstroWind also render a blog route twice, to see whether the home-page check alone would miss it.
  6. *(Review amendment.)* A typing trace under `fresh`: an edit every 150 ms for 10 s on one page, with newest-wins and one spare worker. Record how many renders found no ready worker, and the keystroke-to-preview time (median, p95). This sets the `fresh` budget of PHASE-3-DESIGN section 8.
- **Done when:** PHASE-3-DESIGN 6.3 has the measurement table and the outcome (1 to 6) with a one-paragraph recommendation for D26's default mode. No production code merged.
- **Time box:** one day. Stop at outcome 4 or 5 and report.
- *(Readiness answers, 2026-12-05.)* The harness lives on an unmerged branch, pushed so the report can link its commits. Record the Node version. The modes do not exist yet, so items 1 to 6 above are the measurement list; the harness stands in for `fresh` (a worker per render), `shared` (one worker reused) and the `auto` check (item 5). AstroWind is the real clone at `../atrowindCMSTest`, with the same edit sequence in every run. End with the outcome number (1 to 6) and the recommended default mode.
- **Result (2026-12-05):** outcome 2, recommended default `auto`; recorded in PHASE-3-DESIGN 6.3. Spike branch `spike/3.0a-render-isolation` at `b855a25`, not merged. Open for the Architect: the warm-up route `POST /__preview/warm`, the two-warm-spare crash (4 of 6 repeats), and the `fresh` budget (5 s median, 8 s p95).

#### 3.0b `cms-editor` package — after D25 · `[build]`

- New workspace package `cms-editor/` with `preact` and `@preact/signals` (exact versions at least two weeks old), a `src/ui/app.tsx` that renders "Editor" and the site name, and its test setup under happy-dom.
- *(Review amendment.)* `npm run build -w cms-editor` bundles it with rolldown into `cms-editor/dist/` (gitignored): content-hashed file names and a `manifest.json` naming the entry files. `cms-server` serves those files at a new path (`/editor/`) from `src/editor/dist.ts`, runs no bundler for them, and refuses to start with a message naming the build command if `dist/` is missing. `npm start` runs the build first; `--watch` is the development loop. The test editor keeps its start-up bundle at `/` until 3.5b. Measure `cms-server` commit charge at rest before and after.
- The QUALITY-TOOLING checklist for a new package: vitest project, coverage floors, Stryker config (a new group for the new package; the existing `cms-editor` group is re-pointed by 3.0c, see below), knip, Biome, dependency-cruiser rule (`cms-editor` imports only `cms-contract`, `preview-protocol`, `preact`, `@preact/signals`; `cms-server` source never imports `cms-editor`), the `check` script, the CI path filters.
- *(Readiness answers, 2026-12-05.)* `cms-editor/scripts/build.ts` calls the rolldown API and writes `manifest.json` from the output chunks (also in watch mode). `dist.ts` renders the `/editor/` HTML from the manifest and re-reads it when its mtime changes. Headers: the HTML `no-cache`; hashed files `public, max-age=31536000, immutable`; the manifest is not served; the same `securityHeaders` and auth as `/`. A root `start` script builds `cms-editor` and then starts `cms-server`. The dist directory is a `RunDeps` injection (`openEditorDist`), not a config or CLI option, so in-process tests pass a small fake dist. CI, nightly and the OS workflows build `cms-editor` before the e2e and browser jobs. The schema.json types come from `preview-contract` as type-only imports, and the depcruise rule allows only `type-only` there. The new vitest project gets a new name; 3.0c re-points the existing `cms-editor` Stryker group.
- **Done when:** `npm run check -- --e2e` is green with the new package, `/editor/` serves the built files with long-lived cache headers on the hashed names, a start without `dist/` fails with the message, and the rest figure is recorded.
- **Result (2026-12-06):** PR #109, merged as `6806728` (head `23554b9`, three pushes). Package `cms-editor` (preact 11.2.0, @preact/signals 2.11.4), rolldown build with manifest, `/editor/` served from `dist.ts`, root `start`, CI build steps, vitest project and Stryker group `cms-editor-app`, three depcruise rules. `npm run check -- --e2e` green on the builder's full run; CI green on the final head. `cms-server` commit charge at rest: about 115.1 MB before, 115.7 MB after (3 runs, noise). First push failed `fast gates` and `mutation on changed files` on one test that read the real `dist/`; fixed by stubbing `openEditorDist`. Reviewed by Reviewer-12.05 (one Required, fixed); Codex review (Reviewer's call) found nothing major. Open, for 3.0c: `app.tsx` and `main.tsx` are not in the Stryker mutate list, and `cms-contract` and `preview-contract` are not yet deps of `cms-editor`.

#### 3.0c Move the editor logic into `cms-editor` — after 3.0b · `[build]`

- Move `api.ts`, `messages.ts`, `media.ts`, `status.ts` and their tests from `cms-server/editor/` to `cms-editor/src/api/`. No behaviour change. The test editor imports them from the new place until 3.5b deletes it.
- *(Readiness answers, 2026-12-05.)* The test editor imports the moved files by relative path, with a depcruise exception from `^cms-server/editor/` to `^cms-editor/src/api/` that 3.5b removes. Re-point the `cms-editor` Stryker group, its vitest mutation config and the `stryker.config.json` mutate globs; add `cms-editor/src` to the `depcruise` script.
- *(Carried from 3.0b, 2026-12-06.)* `cms-server/src/editor/dist.ts` merged at 80.00 in `mutation on changed files`, exactly on the per-file floor, with no margin. 3.0c raises it with tests for the manifest validation (null, number, string, array, bad entry, non-list or non-string `css` and `files`, missing fields), two stylesheet links in order, and a file named only by its extension. A follow-up PR for this was dropped (user, 2026-12-06). 3.0c also adds `cms-contract` and `preview-contract` as deps of `cms-editor`, and decides whether `.tsx` files join the Stryker mutate list.
- **Done when:** the moved files keep their mutation scores (record before and after), and the test editor and its browser test still pass.
- **Result (2026-12-06):** PR #110, merged as `100d5d5` (head `896570c`, two pushes). The four API files and their tests moved by `git mv` to `cms-editor/src/api/`; depcruise exception for the test editor (3.5b removes it); `cms-contract` and `preview-contract` are deps of `cms-editor`; Stryker group `cms-editor` re-pointed; `.tsx` joins the mutate list (`main.tsx` and `*.test.tsx` excluded, `app.tsx` unproven until a `.tsx` change runs in CI). CI mutation, per file: api.ts 97.62, media.ts 97.44, messages.ts 98.80, status.ts 96.25, editor.ts 89.10, `dist.ts` 95.00 (80.00 at the 3.0b merge). Main's per-file baseline for the moved files was not measured; all are far above the floor. Reviewed by Reviewer-12.05 (two rounds, no Required; Codex not requested).

#### 3.1a Field tree — after 3.0b

- `cms-editor/src/model/field-tree.ts`: a pure function from a collection's `schema.json` v2 entry (with `ui` hints) to field nodes, as PHASE-3-DESIGN 5.2: kinds, labels, `hidden`, order, the body node, build-time notes, read-only, and `json` for anything else. `display-name.ts` for 5.2's naming rule (also used server-side by 3.3b: put the rule where both can import it, in `cms-contract`).
- Reuse the cases of 2.14c's `schema-kinds.ts` test helper; the helper then imports the production function or is deleted.
- *(Readiness answers, 2026-12-05.)* `display-name.ts` lives in `cms-contract` only; the editor imports it. The schema.json types come from `preview-contract` as type-only imports (see 3.0b); `/api/schema` answers the schema as `unknown`, so a missing or odd shape gives the `json` kind. The walk test reads `cms-server/test/fixtures/bundle/*.json` by a relative path through `fs` (no import; a comment names the source). `schema-kinds.ts` is deleted and its cases move into the field-tree test; any assertion in `schema-kinds.test.ts` that is about the server stays there without the helper. A `cms-server` test never imports `cms-editor`.
- **Done when:** a test walks every field of every editable sample document and gets a node for each (the four `data:` documents give `json`); per-file mutation 80 or more.
- **Result (2026-12-06):** PR #112 (head `24997a4`), landed on main with #113 (`92fda51`). `field-tree.ts` and `cms-contract/src/display-name.ts` with tests; `schema-kinds.ts` deleted, its cases moved. CI mutation: field-tree.ts 95.36, display-name.ts 93.55. One Required in review: the union discriminator is a hidden field of its branch (a change of type is not offered, 3.4c). A `oneOf` without `cmsDiscriminator` is now `json` (2.14c treated every `oneOf` as a union). `display-name` is not exported from the `cms-contract` index until 3.3b imports it. The 5.3 value-mismatch fallback and `required` are 3.4a's.

#### 3.1b Draft store and persistence — after 3.0b

- `draft-store.ts` (signals; `{ baseRevision, value, dirty }` per document; dirty only when the value differs from the base, so opening and saving without an edit sends nothing), `paths.ts` (get and set by field path, hostile keys refused), `persist.ts` (`localStorage` key `avc:v1:<site>:<document key>`, debounced, quota failure goes on in memory and reports it), and the overlay merge (`GET /api/overlay` plus dirty drafts, drafts winning; media likewise).
- *(Review amendment.)* The pending write is flushed at once on `pagehide` and on `visibilitychange` to `hidden`. A stored draft whose document no longer exists is kept apart as a draft for a missing document ("copy as JSON", "discard"), not restored. A `storage` event for a document this tab holds as dirty marks it "edited in another tab" (PHASE-3-DESIGN 5.4).
- Keys absent from the schema survive a set on another path.
- *(Readiness answers, 2026-12-05.)* The rules are pure functions, so 3.1b does not wait for 3.0c: the overlay merge takes the overlay and the drafts and returns the envelope; the missing-document check takes the document list; the other-tab rule takes the `storage` event. Fetching comes later, in the preview controller.
- **Done when:** unit tests cover each rule of PHASE-3-DESIGN 5.4; per-file mutation 80 or more.
- **Result (2026-12-06):** PR #111 (head `eba32a5`), landed on main with #113 (`92fda51`). Six modules and tests under `cms-editor/src/model/`. CI mutation: draft-store 92.22, missing-documents 100.00, other-tab 85.71, overlay 100.00, paths 97.62, persist 88.60. Debounce `DRAFT_WRITE_PAUSE_MS` = 500 ms (the design is silent). `storage.clear()` (key null) is ignored on purpose; any other `storage` event for a dirty document's key, including a removal, marks it edited in another tab. `setPath` replaces a scalar on the way down, so callers pass only field-tree paths. Not wired to any UI: the preview controller connects it. First push failed knip on three unused exported types. Reviewed by Reviewer-12.05. #111 and #112 were stacked on #110 and merged after it, so they reached main only through #113.

#### 3.8a `npm run doctor` — free

- A root script (`scripts/doctor.ts`) with one function per check, each returning ok or a fix text: Node major 26, git present, the hosts of the two origins (`cms.localhost` and `preview.localhost` by default) resolve to loopback (a name that does not resolve only warns, since browsers map `*.localhost` themselves; only a non-loopback answer fails), the two ports free, the config inside the workspace (2.14a F8), the remote reachable (`git ls-remote`), and with a site config, every package the site's `package.json` names resolves (9.2).
- *(Readiness answers, 2026-12-05.)* The ports come from the loaded config when there is one, else the defaults (the config is what `start` uses). The Node version comes from a new `"engines": { "node": ">=26" }` in the root `package.json`, which doctor reads (one source). It touches the root `package.json`, so it starts after 3.8c merges.
- **Done when:** each check has a unit test for its pass and its failure; the run guide names the command.
- **Result (2026-12-06):** PR #108, merged as `b355e49`. Seven checks, the two `*.localhost` resolve checks as a warning (only a non-loopback answer fails), the site packages resolved from the clone, and skip lines for the checks that need a config or a clone. Tests: 25 targeted, all passing. Reviewed by Reviewer-12.05 (cleared, no required findings); all six CI checks passed. Open: on this machine `npm run doctor` warns for both `*.localhost` names, as designed.

#### 3.8c License fields (D34) — free, small

- *(Review amendment, new task.)* After PR #106 (the `LICENSE` file) merges: `"license": "Apache-2.0"` in the root `package.json` and in each workspace package's `package.json`, except `sample-site`, which keeps `"MIT"` and its own license file. The lockfile updates its package entries.
- *(Readiness answers, 2026-12-05.)* PR #106 is merged (`46bdb86`). 3.8c goes before 3.0b and 3.8a, which also edit `package.json` files and the lockfile. 3.0b adds `"license": "Apache-2.0"` to the new `cms-editor/package.json` itself.
- **Done when:** every `package.json` has the right `license` field, and `npm ci` and the fast checks pass.
- **Result (2026-12-06):** PR #107, merged as `df675f1` (branch commit `c5670f3`). Root and the five workspaces set to `Apache-2.0`; `sample-site` stays `MIT`; lockfile 8 lines, no dependency changes. Reviewed by Reviewer-11.18 (approved, no findings); all seven checks passed (fast gates, e2e and browser, mutation on changed files, CodeQL, osv-scanner and its SARIF). Open: none. Worktree `avc-wt/3.8c` still present.

**Wave 15 closed (2026-12-06).** All seven tasks merged (3.0a spike, 3.8c, 3.8a, 3.0b, 3.0c, 3.1a, 3.1b). `mutation-full` run 47614450731 on `3fd046b` (all code of the wave; later commits are docs) is green: overall 94.53 (floor 75), every listed file at or above 80. New files: cms-editor/src/api/* 96.25 to 98.80, cms-editor/src/model/* 85.71 to 100, `field-tree.ts` 95.36, `display-name.ts` 93.55, `dist.ts` 95.00, and `app.tsx` 100.00 (1 of 1 mutants): `.tsx` files are scored in CI, so the open point from 3.0b and 3.0c is closed. Architect review of the wave: no blocker; the fixes it found are in 3.4a (nullable fields) and PHASE-3-DESIGN 5.2, 5.4 and 6.2. The tag `wave-15-closed` is pushed on the user's go.

### Wave 16: shell and isolation


#### 3.3b Server additions — after 3.1a (for the display name)

- In `cms-contract` first, then `cms-server`: `GET /api/site`, `GET /api/diagnostics`, display names in `GET /api/documents?collection=` (PHASE-3-DESIGN 5.8). Diagnostics carries no content and no secrets: a test asserts the absence of the token, the secret and a document's text. *(Review amendment.)* Every path in it is relative to the site, and the remote URL has its credentials and query string removed: a test with a remote `https://user:token@host/repo.git?x=1` and a site under a home folder checks both. `GET /api/site` carries no `ui` hints (they are in `schema.json`).
- The actor seam (2.14j part b, moved to phase 3): one middleware sets `actor` from `git.author`; save and publish take the author from it; no behaviour change. About 60 to 80 lines with tests (`DOCS/Workplans/Proposals/2.14j-SITE-CONTEXT-CHECK.md`).
- Update the route and error tables in `DOCS/CMS-SERVER.md` by hand.
- *(Readiness answers, 2026-12-06.)* `/api/site` leaves out the isolation mode: 3.0d adds `renderIsolation` to the config and to `/api/site`. The versions: the avc root version (the root `package.json` has no `version` yet; add `"version": "0.1.0-alpha.0"` there, root only; workspace packages keep 0.0.1), `PROTOCOL_VERSION`, the site's Astro version (read from the site's installed `astro/package.json`), Node; diagnostics adds the OS. Diagnostics' last errors are the status fields only (build error and first line, sync, publish, swap, protocol mismatch, upstream build failed), no ring buffer. Display names reuse `title` in the list items, always set from the 5.2 rule: no shape change.
- **Done when:** the routes answer their `cms-contract` schemas, the seam has its test, changed files 80 or more.
- **Result (2026-12-06):** PR #114, merged as `4d21383` (head `5f41c30`, three pushes). `GET /api/site`, `GET /api/diagnostics`, display names through the existing `title` (now required in the contract), the actor seam (author through `GIT_AUTHOR_*` for `commit` and `commit-tree`), root version `0.1.0-alpha.0`, `CMS-SERVER.md` tables. CI mutation, changed files all pass: diagnostics `remote.ts` 92.42, `report.ts` 97.56, `scrub.ts` 96.67; `actor.ts`, `site-routes.ts`, `diagnostics-routes.ts` 100; `site/versions.ts` 92.31; `run.ts` 88.94; `app.ts` 91.55; `answers.ts` 95.00; `git/ops.ts` 93.49. Review: Reviewer-12.05 (two rounds, no Required; optional fixes taken: whole-name folder match, first line for every error, `title` required) and Codex at the Reviewer's request (two P2s fixed: query values and local remote paths in a report). Accepted limits: a four-character query value masks ordinary text; an absolute path outside the site and home can still show inside an error text.

#### 3.3a The shell — after 3.0c, 3.3b, 3.0d, D29, D33 · `[build]`

- `app.tsx`, the side panel (documents of this page, from the render's read log), the frame, the status bar (saved changes, build state with the first error line, sync, isolation mode, messages), the preview controller (protocol, 120 ms debounce, newest wins), and `strings/`: the `Strings` type and `en.ts` (PHASE-3-DESIGN 5.1, D32). No view holds literal text; texts with numbers or names are functions; dates and numbers go through `Intl`. Every later task adds its texts as keys.
- The frame loads only when `GET /api/status` reports the node `ready`. **First reproduce 2.15d** (the 401 on the first load after a start) on today's test editor and record how; then confirm the new shell does not show it. **2.15d record (2026-12-06, builder, reviewed):** not reproduced. Method: six probes of the frame's first load on the test editor; all went `303` then `200`, no `401`. The only path to a `401` found is a browser that drops the preview cookie, which is the 9.4 case (the message and Reload preview), not the 2.15d race.
- The browser check (PHASE-3-DESIGN 9.4, *review amendment*): the frame's `load` event fired, the node is `ready`, and no `preview:ready` came within 5 s → the "The preview did not answer; this browser probably blocks the preview cookie" message with Reload preview. The editor cannot read the frame's `401` across origins, so the check does not try.
- The origin message in one place: on a non-CMS origin the shell shows "open `origins.cms`" and nothing else, and no button replaces it (the 2.12c "Nothing to save" note).
- The "Reload preview" button.
- *(Readiness answers, 2026-12-06.)* 3.3a waits for 3.0d (the status bar shows the isolation mode). Browser tests: the existing Playwright project, a new spec file, the CI `cms-editor` build step from 3.0b. When wiring `preview:error`, a `409` with `code: superseded` is silent, not an error state.
- **Done when:** a browser test opens `/editor/`, waits for ready, navigates two pages of the sample in the frame and sees each page's documents listed; a browser test with the preview cookie blocked (the context drops it, so the gate answers `401` and no `preview:ready` comes) shows the message after 5 s; the CI `mutation on changed files` run lists a `.tsx` file (`app.tsx`) with a score; if it does not, fix the Stryker config here (`.tsx` joined the mutate list in 3.0c and is unproven); logic modules 80 or more.
- **Result (2026-12-06):** PR #119, merged as `a282ac6` (head `89716f9`, after review rounds on `11ca856` and `7684eae`: the overlay on each `ready`, reload of the page the frame is on, the mismatch-before-load and stop tests, the e2e port fix, the keyed listener fake). `mutation-branch` on `89716f9`: overall 96.93, every changed file at or above 80, `app.tsx` listed; `shell.ts` 272:33 killed; the 14 remaining survivors are classified in the PR body as equivalent or unobservable. Builder's readiness: the browser tests (`shell.browser.test.ts`, `editor-preview.browser.test.ts`) and the 2.15d reproduction (not reproduced, six probes `303` then `200`). Open for later: the side panel lists document keys, display names come with 3.4a; graceful session ends can queue behind a running render (3.0d, not blocking).

#### 3.0d Render isolation — after 3.0a, D26 · `[build]`

- As the spike decided. Expected (outcome 1 to 3): in the preview node, a render pool that runs each render in a worker; modes `fresh`, `shared`, `auto` from the site config's `renderIsolation` (default from the spike); a spare worker for `fresh`; a render timeout (10 s to start with) that terminates the worker and answers an error the editor shows; the configured mode in `GET /api/site` and the effective mode in `/api/status`.
- *(Review amendment, PHASE-3-DESIGN 6.2.)* `shared` runs in one long-lived worker, replaced if terminated. Newest render wins per page: one running and one waiting, a newer request replaces the waiting one, which answers `superseded`. `auto` checks at warm-up (the home page twice) and at run time (a path whose later render reads fewer documents than its first switches the site to `fresh`, re-renders that request, and the status bar says so); each new bundle starts in `shared` and checks again. A worker that fails on import backs off (1, 2, 4 s, up to 30 s) and reports `render-worker-failed` with the first error line; no respawn loop.
- AstroWind's `blog.ts` is not changed.
- *(Spike decisions, 2026-12-05, PHASE-3-DESIGN 6.2 and 6.3; in this order.)*
  1. **Memory budget first.** Measure the warm spare's commit charge, then set the `fresh` budget: base, plus the plateau, plus one live worker, plus one warm spare, with a 20% margin.
  2. **Pool.** Serialize every worker lifecycle step (load, warm, exit): at most one at a time. Add `POST /__preview/warm`: a spare is ready only when loaded and warm; two spares, warmed one at a time; a render with no ready spare takes a loaded-only worker or a cold one, and never waits for a warm one.
  3. **Crash cause, up to half a day.** Look at sharp/libvips, a WASM highlighter in the markdown renderer, and workers exiting during a native call. Write down what is found, even if "not found". If serialization does not reach zero crashes, stop and report to the Architect; the fallback is a child process.
  4. **Crash gate, on Windows:** the `WARM=1 SPARES=2` trace loop, and a churn loop of at least 200 worker cycles on both sites, with zero crashes. A native crash shows `render-worker-failed` or the restart state and loses no drafts.
  5. **Budget gate:** keystroke to preview on AstroWind, warm serialized pool: median at most 5 s, p95 at most 8 s; a 3 s median is recorded as the drift target. If the pool misses 5 s, report that and do not relax the number. UX: the last good preview stays visible; "rendering..." after 300 ms pending.
- *(Readiness answers, 2026-12-06.)* 3.0d adds `renderIsolation` to the site config and the configured mode to `/api/site`. The effective mode is not a protocol change and needs no new route: every render answer of the node carries `x-avc-render-mode: fresh|shared`; cms-server keeps the last value seen, and `/api/status` shows the configured mode until the first render (`auto (checking)` under `auto` until the warm-up check decides). Error answers use the existing JSON error shape with a `code`: `409 superseded` (the editor ignores it), `504 render-timeout`, `503 render-worker-failed` with the first error line and `Retry-After` for the backoff. `POST /__preview/warm` is the existing `warmup-route.ts`: the pool warms a spare by calling it on the worker's own in-process handler (as the spike did); under `fresh` the front server answers the editor's warm call `204` without warming its own renderer (a test). The memory steps extend `scripts/measure-memory.mjs` with a warm-spare step; numbers in section 6 and the Result. Fixtures under `preview-render-server/test/fixtures/`: (A) caches a collection on the home page; (B) caches only on a non-home route and has one page whose import throws; sample-site is the stateless control. Each is built once per CI job; if the two take more than about 60 s, cache the builds with `actions/cache` keyed on a hash of the fixture sources. The `cms-contract` part rebases on 3.3b after it merges. Tell the Lead when the memory measurements and the crash gate are done (3.2a waits for that).
- *(Amendment 2026-12-06, Architect and user, after the crash finding: child processes; PHASE-3-DESIGN 6.2, 6.3, 8, 10, D26.)* Worker threads segfaulted the node (6 of 6 churn runs on sample-site, 3 of 3 on AstroWind) with load, warm and exit serialized; serializing renders as well stopped it but misses the 5 s and 8 s gate and keeps up to +408 MB after exit. **Rework on top of local commit `2b425d7`:** (1) the pool forks a render entry (`child_process.fork`, IPC for jobs and answers); keep the lifecycle, per-page newest-wins, the 10 s timeout, the backoff and the `superseded`, `render-timeout`, `render-worker-failed` answers; drop strict serialization (warming and rendering may overlap); keep "never waits for a spare" and two warm spares warmed one at a time; a child warms by calling its own `POST /__preview/warm` in-process. (2) `renderIsolation.spares: 0 | 1 | 2` (default 2). (3) Memory cap: at start read the cgroup limit when there is one, else total RAM; if it cannot fit the base, one live worker and the configured spares (from the measured per-child figures), lower the spare count and log why; the sizing is a pure function with a unit test; the cgroup read may be a stub on Windows. (4) Children die with the node: the parent kills them on exit and on signals, each child exits when its IPC channel disconnects; test on Windows that no orphan survives `taskkill /F` on the parent. (5) Gates unchanged: crash (the `WARM=1 SPARES=2` trace loop and 200 or more churn cycles on both sites, zero node crashes; a child crash is counted, reported and recovered by the pool), budget (5 s median, 8 s p95 on AstroWind, failure line, do not relax), memory budget as the sum over all processes with the 20% margin, and the retained memory after the children exit recorded. (6) Docs by the Lead: done (6.2, 6.3, 8, 10, D26).
- *(Crash investigation, builder, 2026-12-06; keep in the Result.)* Trigger: two worker threads running the site's heavy code at once, then exiting (warm beside warm, cold render beside warm, cold beside cold: 3 of 3 each; one thread alone, idle spares, a hot loop beside a cycling worker, two concurrent loads: 0). Ruled out: forced or delayed exits, waiting for the warm-up, one spare, five V8 wasm and GC flags; `sharp` is not loaded in a preview render; pairs of satteri, rolldown, lightningcss, tailwind oxide, and shiki or oniguruma wasm alone did not crash. Untested: the Astro compiler binding and `AstroContainer`. Cause not found. Memory with threads (commit charge over a 27 MB base): worker loaded +46 MB (sample-site) and +42 MB (AstroWind); warm spare in total +168 and +224; a live worker on top +103 and +171; a second warm spare +123 and +173; retained after all exit +250 and +408. The builder's scratch harnesses are in `.cms/` (gitignored): `hunt.mjs`, `pair.mjs`, `repro.mjs`, `exp.sh`.
- *(Session rule, 2026-12-06, Architect and user; PHASE-3-DESIGN 6.2.)* Spares run only while an editing session is active. No session: zero children. `POST /__preview/warm` starts the session and the spares (one at a time); the session ends after `renderIsolation.idleMinutes` (default 15) with no render or warm call, and the spares exit. The first render after idle may use a cold worker. Tests: the idle timeout, and "warm restarts spares". The memory gate records the dormant figure (node plus zero children) beside the active one.
- **Result (2026-12-06):** PR #115, merged as `6f9b665` (head `decbf1f` after Codex rounds on `1781cd2` and `decbf1f`: the backoff applies only to a new child, a shared warm-up keeps the session, the cgroup is read along the process's own path). `mutation-branch` on `decbf1f`: 91.98 % overall, per-file floor met. The pool forks child processes (`preview-render-server/src/pool/`). Crash gate: 20 `trace` runs (10 per site) and 4 churn runs of 220 cycles (3 sample-site, 1 AstroWind), 0 node crashes, 0 failed renders; one child ended on its own in one sample-site churn (about 1 in 660 children), the pool counted it and recovered; two reruns did not repeat it (the log now names the exit code or signal). Budget gate, AstroWind keystroke to preview, 5 undisturbed runs: median 2.2 s, p95 3.5 s (gate 5 s and 8 s met; the 3 s drift target met); sample-site 1.3 to 2.1 s median. Memory: see section 6. The orphan test (`src/pool/orphans.test.ts`) kills the node with `taskkill /F` and finds no child alive. Header contract: render, warm and validate answers carry `x-avc-render-mode` once the mode is known (warm waits for the `auto` check); cms-server records the last value from its warm and validate calls. Config: `renderIsolation` is `'fresh' | 'shared' | 'auto'` or `{ mode, spares, idleMinutes }`, resolved by `resolveRenderIsolation` in `preview-contract` (one function for the node and cms-server); `GET /api/site` carries `renderIsolation`, `GET /api/status` carries `renderMode` (`fresh`, `shared`, `auto (checking)`). Session: the workers run only while an editing session is active (a warm or render call starts it, `idleMinutes` with no call ends it and every worker exits); a dormant node has zero children. Review round 1 (2026-12-06): a spawn that fails (ENOENT, EAGAIN) emits `error` and `close`, never `exit`; the handle now ends on either, so the lifecycle does not wait for ever (tests: a fake child, and a pool that fails the render and renders after the wait). A render queued at close answers `render-worker-failed` ("shutting down") and starts nothing; a forced end (timeout, doubt) kills at once, outside the lifecycle queue. The status and `GET /api/diagnostics` show the spare count the node keeps (`renderSpares`, from the `x-avc-render-spares` header; `/api/site` carries the configured one). Fixture builds, once per CI job: isolation-a 7 s, isolation-b 8 s, sample-site 11 s (about 26 s together), under the 60 s line, so no `actions/cache` is needed. The entry of the child is `worker-core.ts` (started only when it is the forked file), so the mutation run has no separate 0 % entry file. Surprises: the run-time check of `auto` takes a draft that hides a document (a lower count on the same path) for module state and switches the bundle to `fresh` (harmless but slow); the e2e tests of one shared server therefore run their files one at a time, since newest-render-wins answers 409 to files that render the same page at once; the error answers use `{ error, code, message }`; a failing worker import is simulated in the e2e test with a build whose entry throws only in the worker, since `start.ts` imports the entry itself.
- **Done when:** an e2e test with a fixture site that caches a collection in module state lists the same documents on three renders under `fresh` and under `auto`; a second fixture that caches only on a non-home route is switched to `fresh` at run time under `auto`; sample-site stays on `shared` under `auto`; ten requests for one page in a burst produce at most two renders; a hanging render is stopped by the timeout; a site whose module throws on import reports `render-worker-failed` without a respawn loop; the preview node's commit charge under each mode, at rest and after 50 saves, is recorded in section 6 *(readiness answers, 2026-12-05: moved here from the spike)*.

#### 3.4a Scalar widgets and the JSON fallback — after 3.1a, 3.1b, 3.3a · `[build]`

- Widgets for `string`, `text`, `markdown`, `enum`, `number`, `boolean`, `date` (written back in the file's own form), `public-image` strings (text field with a thumbnail), the document body; the `json` fallback per field (PHASE-3-DESIGN 5.3), including "Other fields"; the field registry.
- *(Wave 15 review, Architect, 2026-12-06.)* **Nullable fields.** 3.1a sends every `oneOf`/`anyOf` without `cmsDiscriminator` to `json`, but Zod 4 emits `.nullable()` as `anyOf: [X, {type: "null"}]`, so a nullable string, date or image would fall back to the JSON editor. Rule (PHASE-3-DESIGN 5.2): an `anyOf`/`oneOf` of exactly one schema plus `{type:"null"}` is that schema's kind with `nullable: true`, and clearing the field writes `null`; any other union without the discriminator stays `json`. Change `field-tree.ts` with a test, and check AstroWind's schema for other union shapes.
- `required` marking; `422` paths mapped to fields and the "showing the last valid version" state (5.5).
- *(Readiness answers, 2026-12-06.)* The registry is `cms-editor/src/ui/fields/registry.ts`. A date keeps the existing value's form: date-only or date-time, `Z` stays `Z`, an offset stays an offset, milliseconds kept or omitted as before. A new or empty value: `format: date-time` gives an ISO string with `Z`, else date-only. A `409 superseded` from the render is silent.
- **Done when:** every sample document opens (blocks and other structures in the fallback for now), a scalar edit reaches the preview, and a browser test covers a text edit and a fallback edit.
- **Result (2026-12-06):** PR #120, merged as `f4c219f` (head `1db3e2e`, after review rounds on `bed6b97`, `e547af9`, `5e49403`, `1718347`). Field tree with the nullable rule (5.2), the registry, the `json` fallback with "Other fields", the document form under the preview, 422 marking and the last valid version (5.5). Reserved keys (`__proto__`, `constructor`, `toString`) are read-only with a note. `document-session.test.ts`, `document-form.test.tsx`, `field-tree-shapes.test.ts` and `date-value.test.ts` cover the rules; `document-form.browser.test.ts` covers a title edit and a json edit reaching the preview. `mutation on changed files` on `1db3e2e` (run `47710095716`): overall 96.34, every file at or above 80 (lowest `app.tsx` 80.00); 55 survivors, all classed equivalent in the PR body. The sample check (33 of 33 collection documents open) was done through the CMS API and is not committed. Open for later: nullable clear on non-nullable number and date writes null (422 then marks it); date-time values use the editor's local zone; the public-image thumbnail may be blocked by the preview cookie (no browser test).

#### 3.2a Reload spike — after 3.0d merges (one `[build]` at a time) · `[build]`

- Try both mechanisms of PHASE-3-DESIGN 5.6 item 2 (write the rendered document into the frame; navigate the frame with a form post to a render route) on `landing/home-v2` and on a page with a view transition.
- *(Review amendment.)* Also check that the chosen mechanism works with the `reload` patterns read from `GET /__preview/config` (PHASE-3-DESIGN 5.6), or say why not.
- *(Readiness answers, 2026-12-06.)* Runs beside 3.3a and 3.4a on its own branch, after 3.0d merges, but never while 3.0d's memory measurements or crash gate run (memory pressure spoils the timings).
- **Done when:** a short record in PHASE-3-DESIGN 5.6 says which mechanism keeps the carousels working after an edit, and why. No production code merged.
- **Result history.** The "not met, open" result below is superseded by "Result, closed" at the end of this entry. **Result (2026-12-06): not met, open.** Round 1 (GPT-6.1 Terra, medium): `e977093`, `scripts/reload-spike.mjs`. Round 2 (GPT-6.1 Terra, xhigh): `4475cdc` on `task/3.2a-reload-spike`, one file added, `scripts/reload-spike-browser.mjs`. Neither mechanism keeps the carousels working with the rendered document as it stands. A (write the rendered document into the frame): the existing `astro-swiper` definition ran before the parser added the slides, so the three carousels on `/landing/home-v2` had no bullets or initialization (three missing-wrapper warnings). B (form post to a render route): all three initialized, but each had one bullet for three slides; the rendered document omitted the two external stylesheets of the built page, so each carousel measured 0 px wide with a snap grid of `[0]`. A diagnostic run that added those stylesheets and called Swiper's update reached 538 px and three bullets, and bullet 2 moved the active slide; that is not a pass for the unmodified render. Both pages had zero Astro islands. On `/`, a Contact click after B fired `astro:before-swap`; after A the link navigated, but a view transition was not proven. B's frame URL stays at the form route. The round 2 check of the `reload` patterns found none: `GET /__preview/config` answers only `{ editorOrigins, bundleId, protocolVersion }` today (PREVIEW-RENDER-SERVER.md). PHASE-3-DESIGN 5.6 has `cms-server` pass the patterns to the preview node at start (`/api/site` is only the editor's copy), so the route answers them once 3.2c builds that part. *(Corrected 2026-12-07 on the Architect's review: an earlier version of this line named `/api/site` as the endpoint to check.)* No server change, no screenshot, no mutation run (none expected for a spike). No mechanism is proven, so PHASE-3-DESIGN 5.6 has no record. - **Architect answer (2026-12-06, thread `7092852f`):** A is rejected. `document.open` keeps the page context, so `astro-swiper` upgrades before its children are parsed, and the cached module does not run again. B is rejected as built: the container output has no build assets (`preview-render-server/src/render/head.ts:44-55` strips the dev script tags and writes no stylesheet links), and its URL is the form route. Round 3 tries one new mechanism, (a): the bridge renders as today; on a page marked `reload` (or whose render differs from the baseline) it saves `scrollY` and reloads the frame's real URL; the preview server serves the built page's head with the stored render's body for that session and path (`Cache-Control: no-store`, behind the preview cookie); a 600 ms pause; the baseline rule stops a reload loop. Rejected: (b) postMessage with a site hook (needs site code, unreliable for custom elements); (c) srcdoc (site scripts on the CMS origin, or an opaque origin without cookies); (d) the component tree in the parent (Astro renders on the server). Round 3 done-when: all three carousels show three bullets and bullet 2 moves the slide after an edit, with the unmodified render; the frame URL is the page URL; on `/`, a Contact click after a reload fires `astro:before-swap`; 20 edit-and-reload cycles with no growth in console errors or listeners and no crash; a marked page reloads and an unmarked page patches; record median and p95 reload time and whether scroll is restored. If round 3 fails, PHASE-3-DESIGN 5.6 records the reload button as the MVP floor and drops the reload mode until a mechanism exists (user decision). - **Round 3 (2026-12-06, user approved high effort): incomplete, nothing pushed.** The builder (GPT-6.1 Terra, high) did not implement mechanism (a) in the harness, so no check ran: carousels with three bullets, frame URL, `astro:before-swap` after reload, 20 cycles, marker reload versus patch, reload timings. It built the sample site and ran Chrome; the first build failed on the sandbox's block of Astro's user config and passed with permission. `origin/task/3.2a-reload-spike` stays at `4475cdc`. Mechanism (a) is unknown, not failed. Three rounds are used up (Lead role step 4). - **Result, closed (2026-12-06, user chose option B, Architect ran step 1):** mechanism (a) is proven statically. The built `<head>` plus the rendered `<body>` initializes all three carousels on `landing/home-v2` after an edit, with no console errors; the unmodified render gives three bullets, width 538 px, and bullet 2 moves the slide. A (`document.open`) and B as built are rejected (reasons in PHASE-3-DESIGN 5.6). Not tested, deferred to a later reload-mode task: the reload at the real URL, the baseline across it, the marked-page check, view transitions on `/`, 20 cycles, timings. The probe is `scripts/spikes/3.2a/step1-static-proof.mjs` on `spike/3.2a-step1` (`ed6bc78`), not on main; the Lead re-ran it on that branch (`node scripts/spikes/3.2a/step1-static-proof.mjs`) and got the same numbers. Wave 16 closes on the fallback: PHASE-3-DESIGN 5.6 ships the "Reload preview" button and item 1, and the reload mode waits.

- **Wave 16 close (2026-12-07):** `mutation-full` run `47727953853` on `main` at `8279b84`: green. Group scores (all files): preview 94.11, cms-editor-app 95.51, serve 94.37, contract 97.81, renderer 92.39. Tagged `wave-16-closed` on `8279b84` (2026-12-07, user go-ahead).

### Wave 17: alpha

#### 3.4b List and group widgets — after 3.4a · `[build]`

- `list` (add, remove, move up, move down) and `group` (collapsible).
- Measure typing lag on `landing/long` (44 blocks): a keystroke to the patched preview, median and p95 in the browser. The budget is p95 at most 250 ms (decided 2026-12-07, user: it includes the editor's 120 ms render pause) and applies to `shared` mode only (PHASE-3-DESIGN 6.2 and 8); the browser test asserts it; record the mode in the measurement (`auto` keeps sample-site on `shared`).
- *(From 3.4a.)* Clearing a nullable value on a non-nullable number or date field: fix here.
- **Order:** first of the three widget tasks. 3.4b, 3.4c and 3.4d all edit `cms-editor/src/ui/fields/registry.ts` and the document form: 3.4c and 3.4d run after 3.4b merges, one after the other (or in parallel only if each adds its registry entry in a separate block, the later one rebasing).
- **Done when:** a browser test adds, moves and removes an item; the lag is recorded and within 250 ms p95 (measured by the Lead on 2026-12-07: median 205 to 245 ms, p95 231 to 293 ms; the 293 was a noisy run), or a task is opened.

- **Result (2026-12-07): done.** PR #124, merged (`770097c`, branch head `056e11a`). `list` (add, remove, move up, move down) and collapsible `group` widgets, texts from `strings`, item buttons labelled with the item number; clearing a non-nullable number or date field fixed; a list write made while an earlier one is still unrendered no longer overwrites it (every write reads the stored value; the builder found it while chasing a flaky browser test, whose own cause was a click before the button was in view). Typing lag on `landing/long`, `shared`, 20 samples a run, asserted by a browser test at p95 at most 250 ms (budget changed from 100 ms on 2026-12-07, user: it includes the editor's 120 ms render pause, PHASE-3-DESIGN 8): three runs on `fc95536`, median 166.40 / 166.95 / 165.10 ms, p95 182.20 / 174.10 / 180.60 ms. Builders: GPT-6.1 Terra (medium) for the first widgets, then Claude Haiku 5.5 (xhigh) after Codex hit its usage limit. Review: Reviewer plus a read-only complementary review; Codex skipped (user: usage limit). `mutation-diff` on `056e11a`: green, overall 96.38, `document-form.tsx` 94.97 (first run failed at 72.15). Open: 3.4e (nested server errors and three hardening findings), 3.5c (old-line survivors).

#### 3.4c Union widget (blocks) — after 3.4b · `[build]`

- `union` with `cmsDiscriminator`: "add block" by type, each item shows its type's fields, a change of type is not offered in the MVP (remove and add instead).
- **Done when:** a browser test adds a block of each sample type to a landing page, edits a field in it, and the preview shows it.

#### 3.4f A new block with an empty image does not break the preview — after 3.4c, 3.4d · `[build]`

- *(From the PR #125 review, 2026-12-07.)* Adding a `workflow` or `cta` block gives it an empty required image path, and an empty path crashes Astro's `Image` in the render: the whole preview shows a render error until the image is set. 3.4c ships with this limit (release notes). Fix in the preview node: when an image path in the overlay is empty or unresolved, `resolveImage` (`content-api.ts`) answers a placeholder `ImageMetadata` (a known small image of the bundle) so the render succeeds, and the render's `limits` say that a placeholder was used; the form keeps showing "required" on the empty field. The Architect confirms the placeholder approach before the build (an alternative: a valid default image path chosen by the widget from the bundle's images).
- **Done when:** a browser test adds a `cta` block and a `workflow` block and the preview renders without error before any image is set.
- *(Architect, 2026-12-07.)* Scope additions: (1) the render's `limits` say that a placeholder was used, and the editor's status bar says "image missing, placeholder shown"; the form keeps the field's "required" mark. (2) The placeholder exists only in the render, never in the saved content. The Save rule is task 3.5d (below), not this task: 3.5d refuses a document whose render used a placeholder or failed, and this task does not change Save. (3) After "add block", focus the new block's first empty required field. (4) Test on sample-site. *(Architect, 2026-12-07: the AstroWind check moved to 3.9a's checklist, a user step before the release.)*
- *(Architect, 2026-12-07, on the PR #127 review, ruling on the Reviewer's (B) and (C).)* (5) The render's `placeholders` carry `{src}` per empty or unresolved image value, deduplicated, `""` included; the `image-placeholder` limit stays bare. The render attributes nothing to a document or field: the guess named the wrong document when two documents had empty fields (the Reviewer's cross-document finding on `79810b9`), so the guessing proxy is removed. Tested by an exact response payload with two empty images in two documents plus one unresolved path. (6) The field mark and the page-level notice are not in this task: they move to 3.5d, with the Save rule. Before 3.9a. The placeholder stays in `resolveImage` (`content-api.ts`), not a widget default.
- **Result (2026-12-08): done.** PR #127, merged as `aabd540` (branch head `87b52ea`). The preview renders a placeholder for an empty or unresolved image: the status bar says "image missing, placeholder shown", and the render's `placeholders` is `[{src}]`, deduplicated, with no document or field. After "add block", focus moves to the first empty required field. Reviewer cleared with no Required findings; mutation-diff 95.92%; Codex review with zero findings. Follow-up PR #128, merged as `eddd0fe`: the smallest-area fixture now separates area from width (the smallest-width and smallest-area images differ, and the smallest sorts last). Builder: Claude Haiku 5.5 (xhigh). 3.4d is unblocked; 3.5d is next.

- **Result (2026-12-07): done.** PR #125, merged (`b641ca5`, branch head `e7b065a`). The `union` widget: one "Add <type> block" button per branch, each block shows its branch's fields, the discriminator is hidden and cannot change; a new block starts with each required field at its kind's initial value (recursive for required groups), so the render route does not answer 422; `initialValue` moved to `fields/initial-value.ts`. Known limits, accepted by the user for the alpha (Architect's recommendation, option (a)): adding a `workflow` or `cta` block breaks the whole preview until its image is set (an empty image path crashes Astro's `Image`); the fix is 3.4f, before 3.9a. A required json field in a new block still starts at `null` (3.4e, item 4). Builders: GPT-6.1 Terra was not used; Claude Haiku 5.5 (xhigh). Review: Reviewer, no Codex (user decision). `mutation-diff` on `e7b065a`: green, overall 96.84, `document-form.tsx` 95.54.

#### 3.5d Save refuses a document whose render failed or used a placeholder — after 3.4f, before 3.9a · `[build]`

- *(Architect, 2026-12-07, on the 3.4f review; the Save rule is not "empty required", because Zod's `z.string()` accepts `""` and a subtitle may be legitimately empty.)* While the page's latest render has any placeholder, Save refuses the dirty documents that render read (the render's documents list says which), and a render error (not a 422) refuses the same way. This is coarse but safe: nothing that would fail the publish build is saved, and fixing the image clears the refusal on the next render. Dirty documents on other pages are not blocked. The message says "an image is missing on this page". This holds for every site.
- *(Architect, ruling on the 3.4f (B) and the cross-document finding.)* The field marks move here from 3.4f. A non-empty `src` is a concrete path: mark the image fields (`image` or the `public-image` string kind from 3.4a) in the page's documents whose value equals it, "image missing, placeholder shown". These matches are exact. An empty `src` cannot be tied to a field: show a page-level notice ("image missing, placeholder shown") and mark empty image-kind fields only where the kind is known. Never guess for a plain string. Detection: `public-image` comes from a `uiHints` `widget` entry (the sample has one, for `blog.image` only). The `cta` and `workflow` image fields need their own hint in `uiHints` (2.14c). That is one source, not a new mechanism.
- Files: `cms-editor/src/model/save-workflow.ts` and the render-result plumbing in the editor (the `limits` of the last render per document, from 3.4f). No server change.
- **Backstop:** a publish build that still fails shows its first error line in the status bar (2.15c).
- **Done when:** a browser test adds a cta block with no image and Save refuses it with the field named; a test that a document with a valid image saves; a test that a required subtitle left empty still saves; a browser test that the empty cta image gets the field mark, and that a placeholder with no matching field marks the document only.
- **If 3.5d slips,** the alpha notes say: "an empty image path saves and then fails the publish build" (the case today, not new with 3.4c).
- **Result (2026-12-09): done.** PR #129, merged by the user as `6d80253` (branch head `f5681bb`). Scope as ruled by the Architect: Save validation on the server (empty `image()` and `public-image` refused with a 422 at the field path); render-error refusal kept as UI state; no per-draft wait. Reviewer cleared `f5681bb`; exact-head CI green (mutation 94.74%, all 22 scored files at or above 80%). Codex: the nullable-widget P2 is fixed; the same-page rapid-Save P2 is recorded as an alpha limitation (Optional under the narrowed scope). Builder: Claude Haiku 5.5 (xhigh). Alpha limitations are in the PR body: Save before the render result (navigation and same-page rapid Save), and the click path (3.5e).
- **Open (2026-12-10):** the file-existence hint, task 3.5i (small, before 3.9a if it fits). 3.4e is done (PR #135). `rebuild.ts:50` dotted-path split: a known issue for the alpha, not required before 3.9a (Architect). Nullable label/hidden precedence in `cms-contract/src/field-tree.ts` (non-blocking). The biome `organizeImports` error in `image-service.ts` predates 3.5d and is not changed here.

#### 3.5e Render-error click path: Save unreachable after a render error — follow-up to 3.5d (PR 129), blocker for 3.9a · `[build]`

- *(Architect, on PR 129.)* In the browser, after a render error, the Save click never reaches the button, and no mouse events reach the page. Likely an element covers the editor: an error overlay, a frozen-preview layer, a backdrop, or the frame resized over the shell. If it covers the whole editor, every render error blocks editing until reload, and that may predate 3.5d.
- **Steps:** (1) In the render-error browser test, record `document.elementFromPoint` at the Save button centre, and the computed `pointer-events` and `z-index` of that element and its ancestors; do the same at a form field and at the side panel. (2) Fix the covering element (most likely `pointer-events: none` on the overlay, or a size or position fix). Check whether `main` before 3.5d shows the same after a render error, and record "pre-existing" or "new".
- **Done when:** a browser test clicks Save after a render error and sees the refusal message; a second browser test clicks a form field after a render error and types.
- **If it cannot be fixed before 3.9a,** the alpha notes give the scope found in step (1).
- Starts after 3.5d merges.
- **Result (2026-12-10): done, no source change.** PR 137, merged as `a91c64c` (head `04de3bf`). The blocking did not reproduce: after a render error nothing covers Save, a form field or the side panel, before or after 3.5d (`6d80253^`), so the answer is neither "pre-existing" nor "new". Two browser tests guard the path (`cms-server/test/browser/render-error-click.browser.test.ts`); a temporary full-viewport overlay makes both fail. The Reviewer cleared it with no required findings. Builder: Claude Haiku 5.5 (xhigh).
- **Closed (Architect, 2026-12-10):** not reproduced on `6d80253^` or later; the PR 129 failure was most likely the test's own click path at `be71d08`. Does not block 3.9a.
- **Found, not fixed:** if a page's first render fails, the page is missing from the side panel, so its form cannot be opened. Known issue for the alpha (user, option 2). Architect caveat (2026-12-10): a restored draft that breaks the render also hides its page, and no control in the UI discards it: the changeset panel offers discard only for a 409 conflict, and the missing-documents discard covers only drafts with no document. Task 3.5h fixes that. Not part of 3.5e.
- **CI on the runner (2026-12-10):** `ubuntu-latest` moved to 26.04, and Playwright's dependency install failed on it. The e2e job is pinned to `ubuntu-24.04` (PR 138, `d90e913`), and the canary job too (PR 139, `5cfc064`). `nightly.yml` has no Playwright install step. The canary is not a PR check.
- **New CI coverage:** the cms-server browser suite was never in CI, so the save-refusal, render-error and nested-error tests ran only on developer machines. PR 140 adds it to the e2e job, with `CHROME_PATH` pointed at Playwright's Chromium (the tests otherwise fall back to a Windows Chrome path). Merged as `8506461`. On the Linux runner it passed 21 tests across 12 files.

#### 3.5f Typing latency: keystroke to patched preview at p95 250 ms or less — before 3.9a · `[build]`

- *(Architect ruling, on the typing-lag test.)* The budget stays at 250 ms p95 (PHASE-3-DESIGN 8). The browser suite records the lag and gates only the mode. `npm run measure:typing` runs five undisturbed runs on `landing/long`.
- Profile the work beyond the 120 ms editor pause (about 95 to 180 ms on 44 blocks). Check first: a full-body morph instead of a region morph; the form re-rendering every field on each keystroke; the overlay serialized whole on each edit.
- **Done when:** `npm run measure:typing` shows p95 at most 250 ms over five runs. Then the 250 ms assertion returns to the measurement script, not the full suite.
- If it cannot reach 250 ms, the option of budgeting only the work (excluding the pause) goes to the user first.
- **Groundwork done (2026-12-09):** PR #132, merged as `f1670f0`: the browser test records the lag and gates only the mode and the 20 samples; `npm run measure:typing` (needs `npm run build -w cms-editor` first) runs five sequential runs and reports median and p95, report-only. First numbers on this machine, `shared`: median 241 to 306 ms, p95 301 to 563 ms; every run above 250 ms. `QUALITY-TOOLING.md` does not list `measure:typing` yet.
- **Architect ruling (2026-12-10):** a known limit in the alpha notes, with these numbers (p95 301 to 563 ms, dev machine). Fix before the MVP (PHASE-3-DESIGN 8). Budgeting only the work (excluding the pause) is the user's option. Does not block 3.9a.

#### 3.5g css-what override: try css-what 8 and drop the waivers — before 3.9a · `[build]`

- *(Architect ruling, 2026-12-10.)* The three css-what 7.0.0 advisories are waived in `osv-scanner.toml` (PR 134). Try the fix: add `overrides: { "css-what": "^8.1.0" }`.
- Run the sample-site build, plus a page that uses an SVG component (add a tiny one to the sample if it has none), and the e2e suite.
- **Done when:** if green, the three waivers are removed in the same PR and `npm run audit` passes; if svgo breaks, the waivers stay and the PR records why.
- Also: the one open Dependabot alert on `main` is the minimatch one (GHSA-c859-jr93-m5j4), already waived (H3); dismiss it with that reason.
- **Result (2026-12-10): done.** PR 141, merged as `0f8a6b4` (head `fe5a5f2`). The `css-what` override (`^8.1.0`) is in; the three waivers are removed and `npm run audit` passes. svgo only runs when `experimental.svgOptimizer` is set, which no config here sets, so a plain build does not exercise it. It was checked once with a temporary `svgoOptimizer()` on the sample site (green, class rule inlined, so the css-what path ran); that setting is not in the repo. The Reviewer also tested css-select ESM/CJS and svgo `inlineStyles` on 8.1.0. Dependabot alert #3 (minimatch) is dismissed, and no alert is open. Builder: DeepSeek V4.1 Flash 1017 (low), a trial: it did not test svgo itself, and its sample SVG showed on the home page; both were corrected by the Lead before review.

#### 3.5h Restored draft that breaks the render: a discard path — before 3.9a · `[build]`

- *(Architect, 2026-12-10, on the side-panel known issue.)* A restored draft that breaks the render hides the page that holds it. Nothing in the UI can discard it, so the user cannot open it or drop it. The fix is small: list dirty and restored documents in the side panel even when the render fails.
- **Done when:** a browser test restores a draft that breaks the render, shows it in the side panel, and discarding it there clears it; after a reload no draft is left.
- Files: `cms-editor/src/ui/side-panel.tsx`, `cms-editor/src/ui/app.tsx`. Not part of 3.5e or 3.4e.
- Needs the user's go-ahead before the build starts.
- **Result (2026-12-11): done.** PR #143 merged as `583c205` (reviewed head `7c60978`). The side panel lists dirty drafts the render did not read, each with a discard button. A side-panel discard clears the draft, its Save marks, and the open document's pending writes at the commit point; a conflicted discard does the same only when the save workflow commits it. Keep Mine and a failed conflicted discard leave the marks and writes alone. Builders: DeepSeek V4.1 Flash 1017 (high, via OpenCode). Reviewer fixes over several rounds: Save marks, deferred upload writes (Codex P2), and a locator fix in the save-publish browser test. Mutation 91.56%, all scored files above 80%.

#### 3.5i File-existence hint on image fields — before 3.9a if it fits · `[build]`

- *(Architect, 2026-12-10.)* Editor-only: when the thumbnail of a `public-image` or `image` field fails to load (3.4d), show "file not found" under the field. No server work, and the hint does not block Save. The blocking server check stays after the alpha, with publish as the backstop.
- **Done when:** a browser test with a missing image path shows the hint under its field; a valid path shows no hint; Save is not blocked by the hint.
- Not part of 3.4e (done).
- **Result (2026-12-11): done.** PR #144 merged as `dc1d0b6` (reviewed head `62ec631`). `image` and `public-image` fields show "file not found" under the field when the thumbnail fails to load. The hint is editor-only and never blocks Save. Builder: DeepSeek V4.1 Flash 1017 (high, via OpenCode). Reviewer approved with no findings; mutation survivors triaged. Coverage note: the browser test aborts the staged-image request for the image widget; the `public-image` case uses a real missing path.

#### 3.4d Image and reference widgets — after 3.4a · `[build]`

- `image` (thumbnail, upload through `media.ts`, clear) and `reference` (select from `GET /api/documents?collection=` with display names).
- *(From 3.4a.)* The thumbnail must load in the editor. *(Corrected in 3.4d: the cause was the editor's CSP, `img-src 'self'`, not the preview cookie. Fixed by adding the preview origin to `img-src`, Architect ruling; see PHASE-3-DESIGN 9.4.)*
- **Follow-ups from 3.4d (PR 133), not in it:** an `image` value that is a relative path (`../../assets/...`) gets no thumbnail; a reference stored as `{ id }` shows blank in the select; `stagingPaths` and `replaceStagingUrls` in `cms-editor/src/api/media.ts` have no caller in the editor (remove or wire).
- **Result (2026-12-10): done.** PR #133, merged as `8ad5ced` (branch head `b8ea089`, `main` merged in after #134 so the css-what waiver applies). Reviewer cleared the code findings on `3935b24`. Per-open generation counter for upload writes; the stale-upload regression fails on the old head. The editor CSP `img-src` is `'self'` plus the exact preview origin. Builder: Claude Haiku 5.5 (xhigh). 3.4d is done; 3.4e is next.
- **Done when:** unit tests for the logic, a browser test for an upload and a reference change.

#### 3.4e Server errors on list items and group children — after 3.4b · `[build]`

- *(From the Lead's review of 3.4b, 2026-12-07.)* The render route answers `422` with field paths; 3.4b shows them on top-level fields only (list items and group children get no server error). Map the path of an error to its nested field (`blocks.2.title`, `seo.description`) and show it there, and on the list or group when the path is the item itself.
- *(Hardening from the PR #124 review, 2026-12-07, optional findings of the Reviewer's complementary read.)* (1) `rowKeys` is set once, on first render: a restore or a server revision that replaces a list without changing `open.key` leaves new rows with undefined keys and stale keys on survivors (identity and focus only). Re-derive the keys when the list's length or source changes. (2) The row handlers capture `index` at render and read the stored array: two writes before a re-render act on the wrong row, and the item write drops silently when `index` is past the stored length. Resolve the row by key, not by index. (3) Only the scalar branch turns `onChange` into a no-op for a refused key: a refused group or list would call `setPath`, which throws. Add the same guard to the containers.
- *(From the PR #125 review, 2026-12-07.)* (4) A required json field in a new union block starts at `null`; a non-nullable object shape rejects it, so the block would 422. The form has no shape for json nodes: give `field-tree.ts` the JSON type of a json node (about ten call sites), then derive the initial value. No sample type has such a field.
- **Done when:** a unit test maps an error path to a list item and a group child; a browser test shows an invalid value in a list item with its message; a test for each hardening item.
- **Result (2026-12-10): done.** PR #135, merged as `b6990a5` (branch head `3e0da39`). Nested 422s show on their field (list items, group children, a list when the path ends in an index); row keys re-derive; row handlers resolve by key; refused containers write nothing; a new union block starts a json field from its type. Behaviour change: a 422 message shows on an empty required field instead of "This field is required" (PHASE-3-DESIGN 5.5). A collapsed group reopens when its 422 result changes. Reviewer cleared on `3e0da39`. Builder: Claude Haiku 5.5 (xhigh). Limit left open: a json field whose object schema has required properties still starts at `{}` and can 422 (3.4g, item 4 is type-derived, not value-synthesized).

#### 3.4g Group reopening signature encoding — after 3.4e · `[build]`

- *(From the Reviewer's low-severity note on PR 135, 2026-12-10.)* `signatureOf` in `cms-editor/src/model/field-errors.ts` joins one `path=message` line per error. A multiline message with a line shaped like a path entry can produce the same signature as two separate errors, so a new 422 may not reopen a collapsed group. Encode the signature as JSON of the `[path, message]` pairs so the boundaries survive.
- **Done when:** a form test with a message containing a newline and a path-shaped line shows that a second, different 422 reopens a collapsed group; the test fails on the 3.4e head (`3e0da39`); `signatureOf` has a unit test for the two-error case.
- **Result (2026-12-10): done.** PR #136, merged as `e4615c3` (branch head `95d1d88`). `signatureOf` is JSON of the `[path, message]` pairs and is `''` when there is no message, so the non-empty guard holds. The form test fails before the change (`expected false to be true`) and passes after it. Reviewer cleared on `95d1d88`. Builder: Claude Haiku 5.5 (xhigh).

#### 3.5a Save, publish, changeset, conflicts, restored drafts — after 3.4a · `[build]`

- Wire 3.1b and the moved API modules: Save (dirty documents only), Publish, the changeset panel, the `409` choice (keep mine, discard mine), restored drafts flagged when the revision changed, every answer of the API in plain words from `messages.ts`, Save disabled while the node is not `ready` (2.12d-1's rule, kept).
- *(2026-12-07, Architect.)* 3.5a and the widget tasks both touch `app.tsx` and the shell. 3.4b merges first, then 3.5a; the later one rebases.
- **Done when:** a browser test saves two documents, reloads, sees no drafts left, publishes, and sees the commit on the bare remote; a test restores a draft over a changed revision and shows the flag.

- **Result (2026-12-07): done.** PR #123, merged (`4ea3baa`, branch head `ab42730`). Save (dirty documents only), Publish, the changeset panel, the `409` choice (keep mine, discard mine), every stored draft restored on load with revision checks before Save and Publish, drafts of missing documents with recovery actions, the persistence warning, messages with their document key, all texts from `strings`. Builders: GPT-6.1 Terra (medium) then Claude Haiku 5.5 (xhigh) after Codex hit its usage limit. Review: Reviewer, three Codex threads (all fixed and resolved), one required kill (`app.tsx` 80:24, the clipboard guard). `mutation-diff` on `ab42730`: green, overall 96.16, `cms-editor-app` group 95.48; survivors on added lines killed or classified equivalent (`save-workflow.ts` 60, 111, 140, 144; `document-session.ts` 115; `app.tsx` 53, 115); survivors on old lines go to 3.5c.

#### 3.5c Kill the old survivors of the editor model and form — before 3.5b · `[build]`

- *(From the PR #123 review, 2026-12-07.)* Survivors on lines 3.5a did not change, in files it touched, that no test kills yet: `messages.ts` 22, 107, 236; `document-session.ts` 68, 91, 118, 120 (no coverage); `draft-store.ts` 169, 171, 173; `persist.ts` 92, 117, 173, 174, 194, 198, 211; `shell.ts` 142, 221, 222, 259; `app.tsx` 176, 179; `document-form.tsx` 60, 129, 186, 187, 207, 219, 220. Kill them with tests, or classify a true equivalent mutant with a reason.
- **Done when:** `mutation-diff` on this task's PR lists none of those lines as surviving, except classified equivalents.
- **Result (2026-12-08): done.** PR #126, merged as `b920e9d` (branch head `a740408`). Test-only: four test files, +78 lines. The mutant table in the PR body: 40 rows, 14 killed, 26 classified equivalent with reasons. Reviewer cleared; Codex skipped by user decision. Builder: Claude Haiku 5.5 (xhigh). Open: none. 3.5b is unblocked.

#### 3.5b Retire the test editor — after 3.5a, 3.5c · `[build]`

- Delete `cms-server/editor/` (`editor.ts`, `index.html`, `editor.css`, their tests); serve `cms-editor` at `/`; port `test/browser/editor-preview.browser.test.ts` (R1 and R7) to the new editor so the phase 2 rows stay proven.
- **Done when:** `npm run check -- --e2e` is green, the R1 and R7 browser tests pass on the new editor, and no file of the test editor remains.
- **Result (2026-12-09): done.** PR #130, merged as `3e56eef` (branch head `f3850df`). Builder: Claude Haiku 5.5 (xhigh). Reviewer cleared after one fix round (R1 proof, tsconfig); Codex on `f3850df`: zero findings. Verification: the targeted set (fast gates, 158 Vitest, start e2e 3/3, R1 and R7 2/2) and the full CMS browser suite at 13/15. The two failures also fail on `main`: the shell locator (fixed in PR #131) and the typing-lag p95 (moved out of the gate, see 3.5f). Open: the `cms-server/editor/` references in these DOCS files, to refresh in a later docs pass.

#### 3.8b `demo`, `site:deps`, the quick start, Report a problem — after 3.8a, 3.5b, D27, D33 · `[build]`

- *(2026-12-07, Architect.)* After 3.5b, not only 3.5a: 3.5b moves the editor to `/`, so `demo` and `QUICKSTART.md` print and describe the final URL once.

- `npm run demo` (doctor, the bare remote from `sample-site`, build, start, print the URL; a second run reuses what exists).
- `npm run site:deps -- <site folder>` (PHASE-3-DESIGN 9.2).
- "Report a problem" downloads `GET /api/diagnostics`; `.github/ISSUE_TEMPLATE/problem.yml` asks for that file, the OS and the browser. *(Review amendment.)* Before the upload field it says that issues in this repo are public and asks the tester to read the file first.
- `QUICKSTART.md` at the repo root: prerequisites, Chromium-based browsers, the one command, a five-minute tour, your own site (experimental: `site:deps`, the compatibility list, render isolation), known issues, how to report, and the license (Apache 2.0; `sample-site` is MIT, D34). `RUN-CMS-SERVER.md` links to it.
- **Done when:** on a clean clone in a new folder, `npm ci && npm run demo` reaches the editor, and a run of `site:deps` on the user's AstroWind repo installs the missing packages in one command.
- **Result (2026-12-11): PR #142 merged as `c857fcf` (branch head `a1a1fb1`).** Reviewer approved on `a1a1fb1`. Exact-head CI passed: fast gates, e2e and browser, mutation on changed files, security. Mutation: 94.10% overall (floor 75), every changed file above its 80 floor; `redact-text.ts` 91.27%, `remote.ts` 93.41%. Open, optional: regression cases for `redact-text.ts` (userinfo index, `?` inside a fragment, merged span markers) and the malformed-authority case `ssh://alice:pw/part@host`. The clean-clone check ran on 2026-12-11 (next bullet). The user's AstroWind `site:deps` check is still open.
- **Clean-clone check (2026-12-11):** in a fresh clone of `main` at `5587208`, in a scratch folder (no repo change; Node 26.12.1, npm 11.20.0): `npm ci` exit 0; `npm run demo` listened on 4400 (editor) and 4401 (preview). `cms.localhost:4400` returned 200 with the title "Editor", so the editor is reached. The preview on 4401 returned 401 without the preview cookie, as designed; not checked further. Not checked in a browser; the demo's log stayed empty, so the printed URL was not captured. The demo was stopped and both ports closed afterwards.

#### 3.2b Bridge fixes — after 3.2a (moved to wave 17 on 2026-12-07, user: the alpha must not show broken carousels on the first load after a publish) · `[build]`

- No patch when the envelope is empty (PHASE-3-DESIGN 5.6 item 1); JSON-LD and `define:vars` scripts replaced, not appended (item 3); the bridge's debug log behind a flag.
- **Done when:** a browser test loads `landing/home-v2` after a publish with no drafts and the carousels work; a long session leaves one JSON-LD script.
- **Result (2026-12-07): done.** PR #122, merged (`b88784e`, branch head `39a8bb9`). An empty envelope is rendered but not patched while the page is at its built baseline; after a patch it patches back to the saved render (PHASE-3-DESIGN 5.6 item 1 amended, `bf94c59`); JSON-LD and `define:vars` scripts are replaced in place and removed when the new render drops them; the bridge's patch log is behind `window.__PREVIEW_BRIDGE_DEBUG__`; a config answer that is not 200 keeps the bridge off even with a valid body (test added after the Reviewer found the survivor not equivalent). Builder: GPT-6.1 Terra (medium). Review: Reviewer, one Codex finding (the same as the Reviewer's first). `mutation-diff` on `39a8bb9`: green, overall 94.79; old-line survivors go to 3.2d. Re-verified on `main` at `8fbd331` (2026-12-11): the three code locations and both browser tests are present; no code change needed.

#### 3.9a Alpha checkpoint and release — after wave 17's other tasks · `[user]`

- *(Architect, 2026-12-07.)* The user adds an image block on AstroWind with no image: the preview renders with a placeholder, and Save refuses it (3.4f, 3.5d).
- The user follows the quick start on a clean clone, edits and publishes on the sample, and tries their own site (AstroWind).
- Write the release notes (`DOCS/Releases/v0.1.0-alpha.1.md`): what works, what is cut and why, browsers and systems, known issues, how to report, and the license (Apache 2.0, D34).
- The release notes list as known issues: the reload mode deferred, with the widget caveat of PHASE-3-DESIGN 5.6; `fresh` mode's budget in seconds; date-times shown in the local zone (3.4a); the Report-a-problem privacy note; the typing latency p95 (3.5f: 301 to 563 ms on the dev machine against 250 ms); a json field whose object schema has required properties starts at `{}` and can 422 (3.4g); `rebuild.ts:50` dotted-path split (a build-time field may be written as a segment array too, post-alpha, with a test for a key containing `.`); a page whose first render fails is missing from the side panel (3.5h, if it is not fixed before the release).
- Before the release: Dependabot alert #3 (minimatch) is ignored (2026-12-07, user); re-check the alert list.
- **Scope decided 2026-12-10 (user), option 2, known-limits alpha.** Required before the alpha: 3.8b (the checkpoint is the quick start), and the file-existence check if it is small (its scope is still to be confirmed with the user). Shipped as listed known issues, each with a task from 3.10a if reported: 3.5f typing latency (p95 301 to 563 ms measured on the dev machine against the 250 ms budget; the user may still choose to budget only the work), the first-render failure that hides a page from the side panel, and the `rebuild.ts:50` dotted-path split. The AstroWind check stays in the gate.
- After the user's go-ahead: close wave 17 (`mutation-full`, tag `wave-17-closed`), tag `v0.1.0-alpha.1` on the same commit and make the GitHub release.
- **Done when:** the user confirms, the release exists, and each problem the user saw is a task (3.10a onward) or a later entry.

### Wave 18: MVP

#### 3.6a Content view — after 3.4d, D29 · `[build]`

- Collections and their entries (display names), open any entry in the form, create a document (id from a slug of the title, the collection's file format), delete with the referrers listed (the delete guard's answer) and no rewrite.
- *(Review amendment, PHASE-3-DESIGN 4 step 6.)* An id that already exists is refused in the form; if the server still answers that the document exists, the same message shows (record the server's answer for a create over an existing path in the Result). Create and delete are offered only in collections where each entry is its own file; a `file()` collection's entries are edited but not created or deleted, and the view says so.
- **Done when:** a browser test creates and deletes a document; a create with an existing id is refused; a `file()` collection shows no create; a delete of a referenced document shows its referrers.

#### 3.6b Spanish and the language switcher — after 3.6a (the last new texts of the MVP) · `[build]`

- `strings/es.ts` of type `Strings`: drafted, then reviewed by the user `[user]` for wording.
- A language select in the status bar; the choice in `localStorage`; the browser language (`navigator.language`) as the default; `Intl` formats follow the choice.
- A test that `en` and `es` have the same keys (TypeScript already refuses a missing one; the test is the backstop) and that switching changes a visible text without a reload.
- About 1 to 2 days; most of it is the translation.
- **Done when:** the user has reviewed the Spanish texts, and a browser test switches to Spanish and back.


#### 3.2d Kill the old survivors of the bridge and the patcher — wave 18, before 3.2c · `[build]`

- *(From the PR #122 review, 2026-12-07.)* Survivors that sit on lines 3.2b did not change, in the files it touched, and that no test kills yet: `patch.ts` 57, 58 (island guard of `beforeNodeMorphed`), 127 (`live.has(name)`), 214 (`region.innerHTML = ''`), 248 (`importNode(meta, true)`); `bridge.ts` 198, 223 to 228, 242, 243, 263, 271, 274 (`pathWithoutPreviewToken`, `fetchEditorOrigins`, `isConfig`, `isExactOrigin`, `queryName`). The Result of 3.2b classifies the equivalent ones (below); this task kills the rest with tests and classifies any other true equivalent mutant, with a reason.
- **Done when:** `mutation-diff` on the PR of this task lists none of the lines above as surviving, except classified equivalents.

#### 3.2c Reload mode — after 3.2b, D31 · `[build]`

- The mechanism 3.2a chose (PHASE-3-DESIGN 5.6, "Spike result"; step 2 of the spike, moved here): the frame reloads at the page's real URL; the preview node keeps the render per (preview session, path), newest wins, short time-to-live; its GET serves the built head plus the kept body, plus the built page's own body scripts (for example `page.*.js`), with `Cache-Control: no-store`, behind the preview cookie; a new entry with no built page uses a built sibling of the same route; `scrollY` is saved and restored. This is server work in the preview node, not only the bridge.
- `reload` pages in the site config (mark `landing/home-v2` in `sample-site.config.ts`), passed by `cms-server` to the preview node at start and answered by `GET /__preview/config` (*review amendment*, PHASE-3-DESIGN 5.6); the baseline comparison; the longer pause.
- Setup: the Lead builds the site and checks Chrome once before the builder starts. The probe `scripts/spikes/3.2a/step1-static-proof.mjs` on `spike/3.2a-step1` is the starting point.
- **Done when:** after an edit on `landing/home-v2` the three carousels work (done-when item 4), under a browser test; the frame URL is the page URL; `astro:before-swap` fires on `/` after a reload; 20 edit-and-reload cycles show no growth in console errors and no crash; a marked page reloads and an unmarked page patches; reload time recorded (median and p95), and whether scroll is restored.

#### 3.7a Click-to-focus and the protocol bump — after 3.2c, D30 · `[build]`

- The bridge's "edit clicks" mode, switched by the new editor-to-page message `preview:edit-clicks { on: boolean }` (off on each page load; the editor sends the state after each `preview:ready`), and `preview:click { text, tag }` (*review amendment*: both messages in this one bump); the editor's text matching (one match focuses, several list, none says so); `PROTOCOL_VERSION` up, with 2.14k's reserved `base` field in the envelope; old bundles rebuild once (D14).
- **Done when:** a browser test clicks a heading and lands on its field; an old bundle triggers one rebuild.

#### 3.10a onward: alpha feedback

- Each blocking report of the alpha gets a task id from 3.10a, with its own entry here. Non-blocking reports go to a "Later" list in section 7, or are closed with a reason.

### Wave 19: close

#### 3.9c Done-when tests — after wave 18 · `[build]`

- One test per done-when item of PHASE-3-DESIGN section 1 that a machine can check: forms only (1, mechanics), every field typed or fallback and the no-op save (2), drafts after a reload (3), carousels (4), module-state fixture (5).
- **Done when:** the table of rows and tests is in this file and all are green in `npm run check -- --e2e`.

#### 3.9d Measurements — after 3.9c · `[build]`

- Section 6 of this file, by the methods of PHASE-3-DESIGN section 8; three runs, mean and range, commit charge.

#### 3.9e Non-developer session — `[user]`

- A person who is not a developer does done-when item 1 on the sample, unaided, with the user watching. Notes: what they could not do, where they hesitated. Each problem is a task or a later entry.

#### 3.9f Fresh machines — `[user]`

- The quick start on Windows and on macOS or Linux, from a clean clone; time to the first edit recorded.

#### 3.9g Documents — after 3.9c

- `DOCS/CMS-EDITOR.md` (new, as-built: package, model, preview controller, widgets, drafts, strings and how to add a language); PREVIEW-RENDER-SERVER.md (render isolation, bridge changes, protocol bump); SYSTEM-DESIGN (D25 onward, phase table); PHASE-3-DESIGN as-built notes; the quick start; the README map; the release notes of `v0.1.0`.
- **Done when:** a reader can go from `DOCS/README.md` to every phase 3 document, and no document contradicts the code.

## 6. Measurements (filled at the close)

| What | Value | Date, method |
|---|---|---|
| Render isolation spike: worker load cold, with spare; worker commit charge; the typing trace under `fresh` (renders with no ready worker, keystroke to preview) (3.0a) | | |
| `cms-server` commit charge at rest with the editor served (3.0b) | | |
| Preview node commit charge, `shared` and `fresh` (3.0d) | Commit charge per process, MB (node + children), sample-site / AstroWind. Node: 61 / 58 (growth after 50 renders: -7). `fresh`, two warm spares: 176 + 176 = 413 total / 227 + 234 = 519 total at rest; 406 / 500 after 50 renders. `shared`: one child, 174 / 232 after warm-up, 215 / 288 after 50 renders (total 270 / 341). Live child about 215 / 288. Peak `fresh` (node + live + 2 spares): about 628 / 806, with the 20% margin 754 / 967. After a child exits the OS takes all of it back; the node keeps nothing (growth -7 MB). Dormant node (no editing session, zero children): see the Result. The figures behind `FOOTPRINT` in `pool/sizing.ts` (70 + 346 + 2 x 280 MB, AstroWind with the margin). Worker threads, for comparison: +408 MB retained after exit | 2026-12-06, Windows 11, Node 26.12.1, 16 GB (about 3 GB free); `node scripts/measure-memory.mjs --site sample` or `--site astrowind`, `--mode fresh,shared` |
| Typing lag on `landing/long`, median and p95, `shared` and `fresh` (3.4b, then 3.9d) | | |
| Editor bundle size, raw and compressed | | |
| R8 budget with the editor served (`measure:cms-memory`) | | |
| `measure:listing` (D7 review) | | |
| Clone to first edit, two systems `[user]` (3.9f) | | |

## 7. Carried from phase 2

| Item | What | Where in phase 3 |
|---|---|---|
| H3 | osv-scanner waivers, to 2027-03-01: minimatch (Stryker) and, from 2026-12-10, three css-what 7.0.0 advisories (astro -> svgo; PR 134) | **Revisit by 2027-02-15**, or when Stryker accepts minimatch 11, or svgo/astro accept css-what 8 (task 3.5g tries the override); an expired entry fails `npm run audit`. *(Policy, Architect 2026-12-10.)* An advisory waiver states the exposure path, why it is not reachable, and the condition that re-opens it. |
| H5 | `run.test.ts` first-start flake | watch; a task if it repeats |
| H6 | second rebuild under `auto` after a publish | watch; a task if it repeats |
| H8 | `syncNow on a real clone (a)` times out locally | watch |
| H9 | `preview-server.e2e` "/elements" failed once | watch |
| H10 | knip crashes on the low-memory machine | watch; confirm in CI |
| 2.15a | module state in site code | 3.0a, 3.0d |
| 2.15d | 401 on the first editor load | 3.3a (reproduce, then the ready-gated frame) |
| 2.12c note | "Nothing to save" replaces the origin message | 3.3a |
| Finding 4 | `content-import-rewrite` warning on `collect.js` | watch; check when 3.0d touches the render module |
| 2.14j part b | the actor seam | 3.3b |
| 2.14k | reserve `base` in the envelope | 3.7a |
| 2.14j backlog | the parsed bundle cached in four stores; the `queues` Map in `media/metadata.ts` | when a task touches them |
| 3.0c | depcruise exception `cms-server/editor/` to `cms-editor/src/api/` | removed by 3.5b |
| A18 | document identity across upstream renames | later; the 2.10j warning stays |

**Later (non-blocking alpha feedback):** empty until the alpha.

**Test site, catalog (user, 2026-12-05):** after the MVP, test the CMS on a store front-end, a fork of [njbSaab/astro-njx-store](https://github.com/njbSaab/astro-njx-store) (MIT). The fork has to move the products from `src/data/mock-catalog.json` (read through `src/lib/commerce/`, which has a mock and a Shopify adapter) into a `products` content collection, one document per product, read by `products/[handle].astro` and `collections/[handle].astro`. The cart, favorites and account stay client-side and are not content. What it tests: a large collection on listing pages, nested fields such as variants (the JSON fallback), product images through media, and whether `auto` flags the site.

## 8. Close checklist

Phase 3 is closed when all of these hold:

1. The decisions D25 onward are confirmed and logged in SYSTEM-DESIGN section 11.
2. Every done-when item of PHASE-3-DESIGN section 1 is proven: by its test in 3.9c, or by the user (items 1, 6 and 7).
3. The alpha was released and every report triaged (3.9a, 3.10a onward).
4. Section 6 has every value.
5. The carried items of section 7 are closed or carried by name into the phase 4 plan.
6. `mutation-full` is green on the closing commit with no file under 80; the commit is tagged `wave-19-closed`, `v0.1.0` and `phase-3-closed`, and the GitHub release exists.
7. The phase 4 design is opened from SYSTEM-DESIGN section 12 and PHASE-3-DESIGN section 10, with its decisions asked.
