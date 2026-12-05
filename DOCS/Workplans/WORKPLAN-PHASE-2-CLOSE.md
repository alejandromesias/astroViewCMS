# Work plan for closing phase 2

Written 2026-11-16, with waves 1 to 10 closed and `main` at `7dd6bff`. Wave 11 closed (2026-11-18): 2.14m, 2.14d, 2.10k, 2.11c, 2.13d and 2.12a are merged, and `main` is at `18e1831`. Wave 12 closed (2026-11-20). Wave 13 closed (2026-11-24): tag `wave-13-closed` on `28f61b9`. Wave 14 closed (2026-12-05): tag `wave-14-closed` on `7a2e607`, from the `mutation-full` run `47525276266` (started by hand on `main`, 94.59% overall, all 136 listed files at or above 80). Phase 2 closed (2026-12-05, approved by the user): tag `phase-2-closed` on `684f65b`, the commit the architect reviewed. Only docs changed after `7a2e607`. 2.14c is merged (PR #86, `6e959b0`). Status: **approved by the user, 2026-11-16 (U0), with U1 answered yes (slim 2.10f).** It was the live plan for the rest of phase 2, which is now closed. Three documents are folded into it:

- the open tasks of [WORKPLAN-PHASE-2.md](WORKPLAN-PHASE-2.md) (2.10e onwards);
- [WAVES-11-14-REWRITE.md](Proposals/WAVES-11-14-REWRITE.md);
- [WORKPLAN-PRE-PHASE-3.md](Proposals/WORKPLAN-PRE-PHASE-3.md).

WORKPLAN-PHASE-2.md then becomes the log. Its finished task bodies, Results and review notes stay where they are, so code comments that cite "WORKPLAN 2.5c" still resolve. Nothing new is written there.

Background: [SYSTEM-DESIGN-AUDIT.md](../Designs/SYSTEM-DESIGN-AUDIT.md) (findings A1 to A19). Authority: [SYSTEM-DESIGN.md](../Designs/SYSTEM-DESIGN.md), then [PHASE-2-DESIGN.md](../Designs/PHASE-2-DESIGN.md). If this plan and the design disagree, fix this plan.

Rule for this file: a task entry holds its goal, its inputs and its "done when". When a task closes, its Result line gives the PR, the merge commit, the score and a short summary: what was built, the decisions taken and by whom, the findings that changed the design, what is still open, and the implications for later tasks. Keep each item to a line or two. The full review rounds, commit-level detail and test notes stay in the PR, and the Result names it so it can be found.

## 1. Where phase 2 stands

### 1.1 Goal and done-when

Phase 2 builds `cms-server` for one site: read, save, preview from the saved state, sync, publish. It is done when every row of PHASE-2-DESIGN section 1 passes:

| Row | Proven by | State |
|---|---|---|
| R1. Edit two documents, save, reload: the preview shows them with no rebuild | 2.9e (HTTP); 2.12b (browser) | done: 2.12b, PR #79 (`19b07bd`), `test/browser/editor-preview.browser.test.ts` |
| R2. A stale `baseRevision` answers 409 | 2.5c | done |
| R3. Publish creates one commit | 2.10d | done |
| R4. A developer's push to a saved document, then publish: the CMS wins and the message names it | 2.10b, 2.10d | done |
| R5. Deleting a referenced document is refused unless the same save fixes it | 2.6b | done |
| R6. With the build check on, a changeset that breaks the build is not pushed | 2.10e (2.10m, PR #61) | done |
| R7. The test editor on the CMS origin drives the preview on its own origin | 2.8e; 2.12b | done: 2.12b, PR #79, the same browser test (iframe fetch with the cookie, top-level `401`, a draft changes the preview) |
| R8. `cms-server` memory measured | 2.13e, 2.13a, 2.13a-1 | done: 2.13e (PR #57), 2.13a (PR #87, `a02426a`), 2.13a-1 (PR #90, `f6cc20d`). Section 8 has the values; the R8 budget is in `measure:cms-memory` |

### 1.2 What is built (waves 1 to 10)

| Area | Tasks | What exists |
|---|---|---|
| Renderer side | 2.0, 2.8 | The `preview-contract` package (Zod, separate from `preview-protocol`). Bundle identity, revisions and the image list. Manifests inside `outDir`. A front server with token and CHIPS cookie, refusing to start without secrets unless `PREVIEW_INSECURE=1`. The config route and bridge. Validate tells real errors from refinements that threw |
| `cms-server` foundations | 2.1a to 2.1e, 2.2, 2.3, 2.4 | The package, config and dependency rules. Codecs for JSON, YAML, Markdown and MDX frontmatter, and `file()` entries. A git exec wrapper isolated by `GIT_DIR` and `GIT_WORK_TREE` (2.1j). Repo lifecycle, mutex, commits, worktrees. Bundle reader, list and read routes, the schema walker |
| Saving | 2.5, 2.6, 2.7 | Write planner. Changeset state derived from git, with base revisions and overwrite trailers and no side file. `PUT /api/changes` as a pipeline of stages. Delete guard with a reference index. Media upload, images at save time, warnings for missing `public/` images |
| Node and builds | 2.9 | Build runner, node supervisor, state, triggers and status. Preview client, overlay, preview URL, warm-up. Host allowlist on every CMS route |
| Git flow | 2.10a to 2.10d, 2.10g to 2.10j | Sync, per-document re-apply, guard recheck after sync, rename warnings. Publish (squash, push, retry). Poll loop |
| Editor | 2.11a, 2.11b, 2.11e | The test editor served on the CMS origin, its data sources, and its mutation scope (`editor.ts` 97.21%) |
| CI and process | 2.1k to 2.1t | Fast gates, e2e, `mutation-diff`, sharded `mutation-full`, nightly, weekly Windows, security scans, ruleset, worktree tooling, docs straight to `main` |
| Wave 11 (so far) | 2.14m, 2.14d, 2.10k, 2.11c, 2.12a, 2.13d | osv audit off docs-only pushes. `cms-contract` wire schemas and error codes. The pure `auto` build-check function. Save, conflicts, the changes list and the editor's API client. The test editor's stopgap routes removed (2.12a). The three files under 80 (2.13d) |
| Wave 12 (closed) | 2.14e, 2.11d, 2.10l, 2.10m | The `Origin` guard on write routes and the start-up origin warning (2.14e). The editor's Publish button, status polling and the run guide (2.11d). The publish gate and the design 3 refusals, `PublishAnswer` in `cms-contract` (2.10l). The candidate build, `adopt` and `discard`, `decideBuild` wired in (2.10m) |

### 1.3 Decisions to carry

These are the rules builders keep needing. Each is in the log under the task named.

- **The CMS change wins** per document; the commit message names what it overwrote (D18, 2.10b).
- **Changeset state lives in git** (2.5b). Revisions of `file()` entries hash the raw entry without its id (2.0c).
- **Publish (2.10d).**
  - The squash parent is the merge base of `cms/work` and `origin/<branch>`. The push is never forced. The author is `git.author`.
  - A push race retries at most 3 times, then answers `502`. A retry does not revalidate. A retry whose sync brought code stops with `503 upstream-changed` (with `--bundle`) or `503 build-in-progress`.
  - `status.publish = { state, error }`.
- **Locking.** Save and publish share one mutex, and a lock timeout answers `503 busy`. No lock is held during a build (2.10d, 2.10e).
- **Builds.** Every trigger builds `cms/work` HEAD (2.9c-B). A failed first build is never rebuilt automatically; a restart is the manual retry (2.9c-B, decided 2026-11-09).
- **Poll (2.10g).** It runs only while an `/api` call came in the last 5 minutes, with the interval capped at 299 s. Back-off goes up to 10 minutes. While no node serves, a content-only change asks for a `sync-code` build.
- **Build check (2.10e, decided 2026-11-13).**
  - The `auto` triggers are recomputed at publish time and nothing is stored. Anything the check cannot tell counts as "build".
  - The candidate is built on a snapshot; saves are refused until the publish ends (design 3, decided 2026-11-18). Saves that continue during the build (design 1) are deferred to phase 4 or 5 (see 2.10e below).
- **Quality gates.**
  - Coverage floors are 80 lines, 90 functions, 80 branches and 80 statements per package (2026-11-02).
  - The Stryker thresholds are `high` 90, `low` 80, `break` 75 (2026-11-03). Never change `break`.
  - `mutation-diff` gates each changed file at 80.
  - A wave closes on a green `mutation-full` and a tag.

### 1.4 Quality state

- Wave 10 `mutation-full` (run `43491378803`, `da5388b`): **94.15%** overall.
- Were under 80 since wave 6: `preview-contract/src/schema.ts` 57.14, `preview-render-server/src/bundle.ts` 45.00, `preview-render-server/src/overlay/errors.ts` 57.14. 2.13d (#54) cleared them: local Stryker on `bundle.ts` now kills 40 of 40 (its two survivors are killed by a pinned git call, not waived). `schema.ts` and `errors.ts` measured 100 locally before the fix. Wave 11 `mutation-full` (run `44241325913`, on `5a75e14`): overall 94.15% (floor 75); `schema.ts` 100 (14 of 14), `bundle.ts` 100 (40 of 40), `errors.ts` 100 (7 of 7). No file is under 80.
- Wave 13 `mutation-full` (run `45333348683`, on `28f61b9`, 2026-11-24): **94.43%** overall, no file under 80. It also covers wave 12 (never tagged). PRs #82 to #85 (2.13f to 2.13i, mutation survivors, test only) merged at 05:25 UTC, before the run.
- CI and security are green on `7dd6bff`. Nightly runs are green on ten scheduled runs in a row (2026-11-09 to 2026-11-18); see H1.

### 1.5 Accepted limits (carried, not tasks)

- **Rename duplicate:** a document renamed upstream and edited in the CMS is recreated at its old path. It is warned by 2.10j; the real fix changes document identity (audit A18, phase 3 backlog).
- **Formats with no codec:** a referrer in a format with no codec, such as TOML, is invisible to the delete guard. Read-only referrers answer `needsDeveloper`.
- **Windows tree kill:** pinned by a unit test only. The POSIX group kill is proven on Linux CI.
- **`--bundle`:** turns off the builder, the triggers, the start-up sweep and the astro check. It is meant for development and e2e.
- **Preview fidelity (D6):** the first render after load morphs script-initialized widgets back to server markup. The Swiper carousels on `landing/home-v2` break until a reload. This is phase 3 step 3.2, not a phase 2 task.
- **No regions on the sample:** `sample-site.config.ts` declares `regions: {}`. See decision U6.

### 1.6 Housekeeping (docs or checks only, no task branch)

| # | Item | When |
|---|---|---|
| H1 | **2.1p verification:** done 2026-11-18. Ten green scheduled nightly runs (2026-11-09 to 2026-11-18); each has a live `nightly-measurements` artifact. 2.1p is marked verified. The T3 reminder can go after 2026-12-01 | done |
| H2 | **2.1t Result:** done 2026-11-18. Run `43491378803`: `cms-git-ops` 7 min 18 s, `cms-git` 20 min 10 s. 2.1t is DONE (merged as `20dc360`) | done |
| H3 | **osv-scanner ignores** `GHSA-g3hv-75wg-m249` and `GHSA-c859-jr93-m5j4` (both minimatch 10.2.6 via Stryker 10.1.1, which pins `~10.2.4`; the fixes are major), now to 2027-03-01 (extended 2026-12-04, with a lockfile bump of `cross-spawn` to 7.1.2 for two new advisories). An expired entry fails `npm run audit` | carried to phase 3. Revisit by 2027-02-15, or when Stryker accepts minimatch 11 |
| H3b | **osv-scanner ignore** `GHSA-fc5q-39xc-vjpf` (picomatch): done 2026-11-25. GitHub withdrew the advisory, so osv-scanner reported the waiver as unused, and it is removed from `osv-scanner.toml` (the waiver was merged in #56, `fca9160`) | done |
| H5 | **`run.test.ts` first-start flake:** one unexplained failure, then green after an explicit 5 s timeout. If it fails again, it becomes a task | carried to phase 3 |
| H6 | **Second rebuild under `auto`** (2.13a run 5, round 2): a second `A build was asked for` was logged 1.6 s after the publish's own build finished. Not reproduced in run 6 (3 rounds, auto alone). The reason is logged with each ask. Hypothesis, not checked: the publish moves the remote, and the next poll starts a rebuild the CMS does not recognise as its own. If it appears again, it becomes a bug task | carried to phase 3 |
| H7 | **PR #63, dependency group bump:** done 2026-11-21, merge `6431732`. Dependabot's minor and patch group (15 updates, including Biome 2.6.8, vitest 5.1.1 and playwright 1.65.1). No code change | done |
| H8 | **Untraced failure, watch:** `syncNow on a real clone (a)` times out at 30 s on this machine, and on main too. Not traced. If it fails in CI or repeats, it becomes a task | carried to phase 3 |
| H9 | **Untraced failure, watch:** `preview-server.e2e.test.ts` "renders /elements as the prerendered page does" failed once and passed on the rerun (PR #75). Not traced. If it repeats, it becomes a task | carried to phase 3 |
| H10 | **knip on this machine, watch:** knip crashes locally with an oxc-parser allocation failure (low memory; CI passes it). Confirm in CI, or on a machine with more memory | carried to phase 3 |
| H11 | **PR #62, `.vitest/` ignored:** done 2026-11-21, merge `3c3d00e`. Adds `.vitest/` to `.gitignore`; the JSON report folder blocked clean commits | done |

## 2. Working rules (short form)

The full rules are in [README.md](../README.md) section 2 and [CI-PIPELINE.md](../Guidelines/CI-PIPELINE.md). The ones that shape this plan:

- One worktree and branch per task, cut from the latest `main`. Merge when `fast`, `e2e` and `mutation-diff` are green. Commits wait for the user's go-ahead.
- `[build]` tasks run an Astro build or the e2e or browser suite. Run **one at a time**, because the machine has little memory. Unit-only tasks run in parallel freely.
- `[user]` needs the user. `[ci]` is verified by a push.
- Push rarely: 2 or 3 pushes per PR, with all known fixes in one push.
- Targeted Vitest only, never the full suite. Stryker runs only through `scripts/stryker-run.mjs`, on a clean tree. Mutation exclusions need the user's approval.
- A wave closes on a green `mutation-full`, started by hand on `main` when its last PR merges, and then the tag `wave-<n>-closed`.
- Docs-only changes go straight to `main`. LF only. No `any` outside tests.
- Every task id fits `npm run worktree -- new <id> <slug>`. Suffixed ids such as `2.10e-A` are not used; new tasks get free ids instead.

## 3. What was taken from the proposals

I agree with the audit's verdict and with the content of both proposals. The architecture needs no change. What remains is to finish 2.10e, prove the product with a person and a second site, and stop paying gate costs on code phase 3 discards. The table records what this plan does with each proposal and where it departs from it.

| Proposal | Here | Note |
|---|---|---|
| Split 2.10e (rewrite change 1) | **Taken, renamed.** The trigger function is the new **2.10k**. **2.10e** keeps its id, its entry and row R6 | Suffixed ids break `npm run worktree` |
| State table and event-order test (change 2) | **Taken**, with two additions. The table is reviewed by the user **before** the code is written. The test uses a seeded in-repo generator with no new dependency (`fast-check` is not in the repo) | The table is the cheapest place to catch a race |
| Logic in framework-free modules, 2.11c and 2.11d (change 3) | **Taken** | It turns two throwaway tasks into phase 3's first code |
| Early manual run (change 4) | **Taken** as the new **2.12d**, with one addition: 2.11d writes a short run guide | There is no documented way to start `cms-server` against a GitHub repo today (A17), and the first run needs one |
| Slim 2.10f (change 5) | **Taken**, if the user agrees (U1) | Comparing build errors as text is fragile |
| Split 2.13a, add 2.13d (change 6) | **Taken.** The early memory part is the new **2.13e** | |
| 2.14d with 2.11c | **Changed.** 2.14d is its own task, **first** in wave 11, and 2.11c follows it in the same wave | 2.10e adds two `409` codes and 2.10k changes the validate answer. Each should land in the contract once, not be retrofitted. 2.14d also edits every route in `http/`, so nothing else should be in that folder at the same time |
| 2.14a, 2.14b | **Taken** (wave 13; decision U3 in wave 14) | The quick start's compatibility list (2.13b) needs 2.14a's table |
| 2.14c (`schema.json` v2) | **Taken, last** (first in wave 14) | No phase 2 row depends on it. Running it last lets the final acceptance and the measurements use the final bundle shape. If wave 14 runs long, it moves to the start of phase 3 with no loss |
| 2.14e (origins, `Origin` check, same-site spike) | **Taken**: code in wave 12, after 2.14d; the spike moved to phase 4 on 2026-12-05 (section 9) | |
| 2.14f (Astro canary), 2.14g (macOS job) | **Taken** (wave 13, `[ci]`) | The repo is public, so macOS runner minutes cost nothing |
| 2.14h (split the work plan) | **Replaced by this file.** No split: WORKPLAN-PHASE-2.md is frozen as the log, under its current name | The split's goal (a small live plan) is met without moving 390 KB or breaking anchors |
| 2.14i (gate profile for UI code) | **Decision U4**, before phase 3 | |
| 2.14j (site context and actor seam) | **Taken** (wave 13, a check first) | |
| 2.14k (reserve `base` in the envelope) | **Moved to phase 3**, with the protocol bump of step 3.7 | There is no protocol bump in phase 2 |
| 2.14l (backup ref for saves) | **Decision U5**; the build is phase 4 | |
| 2.14m (osv-scanner off docs-only pushes) | **Taken, first** in wave 11 | It caused the red docs commit on 2026-11-13 |
| Audit "not proposed" list | **Agreed** | |

The proposals miss five things, and this plan adds them:

1. The housekeeping in 1.6: 2.1p is verifiable now, and 2.1t's Result is empty.
2. The run guide that 2.12d needs.
3. A list of files shared between this plan's tasks (section 5.2).
4. An explicit phase-close checklist (section 7).
5. PHASE-2-DESIGN 5.9's `POST /api/publish` row does not list `409 publish-in-progress` or `409 remote-moved`. 2.14d generates that table, and 2.13b reconciles the design document.

## 4. Decisions for the user

| # | Decision | Needed by | Recommendation |
|---|---|---|---|
| U0 | Approve this plan | **approved 2026-11-16** | — |
| U1 | **Slim 2.10f:** while `upstreamBuildFailed` is set, skip the build check and say so (`buildCheckSkipped: 'upstream-broken'`), instead of comparing error text | before 2.14d is written (it adds the field) | **Yes, decided 2026-11-16** |
| U2 | **2.10e state table:** review it before 2.10e's code starts. Drafted 2026-11-18 ([Proposals/2.10e-STATE-TABLE.md](Proposals/2.10e-STATE-TABLE.md)); design 3 decided (saves refused during a publish; design 1 deferred to phase 4 or 5). Approved 2026-11-18, D-a to D-f as recommended | wave 12 | — |
| U3 | **How a site gets its dependencies** (2.14b): A, workspace only; B, the integration is a package installed into the site; C, hybrid | after 2.14a, wave 14 | **Decided 2026-11-23 (user):** A for the MVP (the workspace provides the site's packages); B, the integration installed into the site, is the target, built in phase 4. The quick start (2.13b) states both |
| U4 | **Gates for UI code** (2.14i): logic modules under the mutation gate; views get type check, lint, coverage and browser tests | before phase 3 | **Yes, decided 2026-11-23 (user)** |
| U5 | **Backup ref for saves** (`refs/cms/work`, pushed after a save and restored at start-up) | before phase 3; built in phase 4 | **Yes, decided 2026-11-23 (user).** Recorded in SYSTEM-DESIGN section 12 (2.13b); built in phase 4 |
| U6 | **Regions** (A13): freeze them (keep the code, add nothing to the sample) or mark two or three regions on the sample | at 2.13b | **Freeze, decided 2026-11-23 (user):** keep the code, add nothing to the sample |
| U7 | **Per-package mutation floors** (2.13c): keep one pooled threshold plus the per-file 80 on changed files, or add per-package gates | wave 14 | **Keep pooled, decided 2026-11-23 (user):** one pooled threshold plus the per-file 80 on changed files |
| U8 | **Key format of the UI hints** in the site config (2.14c item 4) | before 2.14c | **Decided 2026-11-23 (user):** `'<collection>.<path>': { label?, widget?, hidden? }`, with the path rules in 2.14c item 4 |
| R8 | **Memory proof for row R8** (section 1.1): (A) the manual script; (B) a budget in the script, run weekly; (C) an e2e test on every check; (D) assert that growth levels off | before the phase close | **B, decided 2026-11-23 (user):** `measure:cms-memory` fails above 200 MB rss after 50 saves (157 MB on 2026-11-17) and runs in the weekly Windows or canary job. 2.13a carries it. **Metric changed 2026-11-25 (user approved, per the architect):** the budget is the commit charge of the cms-server process, not rss. Rss is the working set, which Windows trims under load: run 5 read 133 to 146 MB and run 6 read 30 to 52 MB with the same code, while commit stayed at 320 to 350 MB. The budget fails when commit charge grows more than 30 MB from save 10 to save 50, or exceeds 450 MB at save 50. The 2026-11-17 rss value above stays as the record |

The phase 3 design questions (MVP scope, Preact, page-first navigation, click-to-focus, reload mode, editor language) are in [PHASE-3-DESIGN-PROPOSAL.md](../Designs/PHASE-3-DESIGN-PROPOSAL.md) section 10. They are asked when phase 3 starts, not here.

## 5. The waves

### 5.1 Table

| Wave | Tasks, in start order | `[build]` order |
|---|---|---|
| 11 | 2.14m `[ci]`, then 2.14d, then 2.11c (after 2.14d). Beside them: 2.10k, 2.13d, 2.12a `[build]`, then 2.13e `[build]` | 2.12a, 2.13e |
| 12 | 2.14e (code) first, then 2.11d. 2.10e is split into 2.10l `[build]` and then 2.10m `[build]` (2.10e stays as their umbrella; the table was approved, U2). 2.12d `[user]` as soon as 2.11d merges | 2.10l, 2.10m |
| 13 | 2.10f `[build]`, then 2.12d-1 `[build]` (its first step can start beside 2.10f; it merges after), then 2.10m-1 `[build]`, then 2.12b `[build]`, 2.14a `[build]` (closed), then 2.14a-1, 2.14a-2 `[build]` and 2.14a-3 `[build]` (from 2.14a). Beside them: 2.12d-2 `[build]`, 2.12d-3 `[build]` (after 2.12d-1), 2.14e spike `[user]`, 2.14f `[ci]`, 2.14g `[ci]`, 2.14n `[ci]`, 2.14j | 2.10f, 2.12d-1, 2.10m-1, 2.12b, 2.14a, 2.14a-1, 2.14a-2, 2.14a-3, 2.12d-2, 2.12d-3 |
| 14 (close) | 2.14c `[build]` first, then 2.12c `[user]`, 2.13a `[build]`, then 2.13a-1 `[build]` (the re-apply measurement, split out of 2.13a on 2026-11-24), 2.14a-4 `[user]` (after 2.14a-1 to 2.14a-3 merge, before 2.13b), 2.13b, decisions U3 to U7, then the phase close (section 7) | 2.14c, 2.13a, 2.13a-1 |

```text
 wave 11  2.14m   2.14d ──▶ 2.11c ─────────┐     2.10k ─────┐    2.13d    2.12a ─▶ 2.13e
 wave 12          2.14e (code)       2.11d ◀┘──▶ 2.12d [user]   2.10l ─▶ 2.10m [build] ◀┘ (umbrella: 2.10e)
 wave 13  2.10f ──▶ 2.12b      2.14a ─▶ (U3)     2.14e spike   2.14f  2.14g  2.14j  2.14n
          2.10f ──▶ 2.12d-1 ──▶ 2.10m-1   2.12d-2
                    2.12d-1 ──▶ 2.12d-3
 wave 14  2.14c ──▶ 2.12c [user]   2.13a ─▶ 2.13a-1   2.13b   U3..U7   ──▶ phase close
```

**Critical path:** 2.10k → 2.10l → 2.10m → 2.10f → 2.12b → 2.12c → phase close. A second chain, 2.14d → 2.11c → 2.11d → 2.12d, gets the product in front of the user by the end of wave 12.

### 5.2 Shared files (serialize these)

| Files | Tasks, in order |
|---|---|
| `cms-server/src/http/*` | 2.14d, then 2.14e (the `Origin` check, small), then 2.10l and 2.10m (they rebase on 2.14e) |
| `cms-server/src/sync/publish.ts`, `preview/bundle-lifecycle.ts` | 2.10l, then 2.10m, then 2.10f |
| `preview/status.ts` | 2.10l, then 2.10m, then 2.10f (the `upstreamBuildFailed` type change, which also edits `cms-contract/src/answers.ts` and `cms-server/editor/status.ts`, `messages.ts`), then 2.12d-1 (`cms-server/editor/status.ts`), then 2.12d-3 |
| `preview-contract/src/` | 2.10k (the validate answer), 2.13d (`schema.ts`), 2.14c. A task that changes `schema.ts` before 2.13d merges must bring it to 80 |
| `cms-server/editor/` | 2.11c, then 2.11d |
| `preview-render-server/src/` | 2.12a and 2.13d (`bundle.ts`): 2.13d waits for 2.12a's merge if 2.12a touches `bundle.ts`. 2.14a-1 and 2.14a-2 (`integration.ts`, `bundle.json`) must both merge before 2.14c. 2.14c is last (`integration.ts`, the schema pass) |
| Tool configs (`biome.json`, `knip.json`, `stryker*.json`, depcruise, `scripts/check.ts`) | 2.14d if it adds a package, and 2.12a. Whichever starts second rebases |

## 6. Tasks

### Wave 11

**Status (2026-11-17):** 2.14m, 2.14d, 2.10k and 2.11c are merged (#50 to #53). 2.12a is merged (#55, `cd008ee`) and 2.13d is merged (#54, `18e1831`). 2.13e is merged (#57, `5a75e14`). It was the last wave 11 task. **Closed (2026-11-18).** The `mutation-full` run on `main` (run `44241325913`, on `5a75e14`) is green, and the tag `wave-11-closed` is set on `5a75e14`. It settles the 2.13d figure (section 2.13d). The H4 thread on PR #47 (Codex, 2.10g) is resolved; its fix is `f3b70a3`.

**Start order and decisions (2026-11-16, for Lead-11.16's questions).**
- The close plan is authoritative; the 2026-11-13 handoff's wave 11 (with 2.10e) is stale.
- Start together (unit-only, no shared files): 2.14m, 2.13d, 2.10k, 2.14d. 2.10k works in `sync/` and touches `preview-contract/src` only if the validate answer crosses the node boundary. 2.13d lands first on `schema.ts`; later `preview-contract` edits rebase on it.
- 2.14d holds the `[build]` slot while it runs e2e. 2.12a (`[build]`) starts after that; if both edit the tool configs, the one that starts second rebases. 2.13e runs last. 2.11c starts when 2.14d merges.
- 2.14d: new leaf package `cms-contract`. It holds wire shapes only: request and answer bodies and the error-code union with its HTTP status. A type that crosses the wire (for example `PublishAnswer`) is defined in the contract, and `sync/` and `save/` import it; types that never cross it stay put. Routes build errors through one typed helper that accepts only codes in the union, which replaces the string literals; that is the type-level check. One runtime test checks that each code's status matches the status map.
- 2.12a: fix all 9 `organizeImports` failures (`biome check --write`, no behaviour change), including the six in `scripts/`. Remove only what belongs to the test editor. If the `editorOrigins` field in `preview-config.ts` is still how the bridge learns the parent origin, keep it and say so in the PR; removing it is a contract change and needs the user. `cms-server/editor/editor.test.ts` stays in scope only where it names a removed route.
- 2.13e: a new script `measure:cms-memory` next to `measure:memory`. It uses `sample-site`, a prebuilt bundle and `--bundle` (no builder), a local bare repo. It records the rss of the `cms-server` process alone: at rest after 60 s, then after 50 single-document saves with a `GET /api/changes` and a `GET /api/status` after each.
- 2.13d: killing survivors with tests is the default. Any accept-as-equivalent or `.mutation-waivers.json` entry needs the user's approval, as in 2.11e.
- 2.11c: wire shapes come from the 2.14d schemas, not from the log. It is a client task and edits no server route; if it needs a server change, stop and ask.

#### 2.14m osv-scanner off docs-only pushes — `[ci]` · first

- The job that failed on `5079b9c` is `fast gates` in `ci.yml` (it installs osv-scanner and runs `npm run audit`), not `security.yml`. Add `paths-ignore: ['DOCS/**']` to the `push: main` trigger of `ci.yml`, and the same to the `push` trigger of `security.yml`. Leave `pull_request` untouched, so required checks still run on docs PRs. Check that a scheduled run (nightly or `security.yml`) still runs `npm run audit`, so a new advisory shows there; add it if not.
- **Done when:** a docs-only push to `main` starts no `fast gates` run and no osv step, and the schedule and PR triggers still run the audit.
- **Result:** PR #50, merge `35f5e13`. Closed. No mutation score (workflow-only).
  - **Built:** the `DOCS/**` filter on the `push` trigger of `ci.yml` and `security.yml`, so a docs-only push runs no osv step. The audit failure on PR #50 was accepted at the time; H3 tracks the ignore.
  - **Implication:** keep the filter off `pull_request`, or docs PRs stop being audited. Full detail in PR #50.

#### 2.14d `cms-contract`: API schemas and error codes — first code task (A6)

- A Zod schema and an inferred type for each route's request and answer. One union of error codes, each with the HTTP status it maps to.
- Include the codes that 2.10e will answer (`409 publish-in-progress`, `409 remote-moved`) and, if U1 is yes, `buildCheckSkipped`. Later tasks then emit codes that already exist.
- Recommended placement: a new leaf package `cms-contract`. The editor imports only it and `preview-protocol`, which a dependency-cruiser rule enforces. The builder may use an entry point of `preview-contract` instead if the new-package checklist costs too much; say which in the PR.
- `cms-server`'s routes parse requests and build answers with these schemas, and the local response types go. The route and error tables of `CMS-SERVER.md` (2.13b) are generated from the package.
- **Done when:** no route in `cms-server/src/http/` defines a response type of its own; a test fails if a route answers a code that is not in the union; changed files meet the mutation floor.
- **Result:** PR #51, merge `79a0429`. Closed. Mutation-diff 88.46 (changed files).
  - **Built:** the `cms-contract` leaf package (request and answer schemas, one error-code union with HTTP statuses), chosen over an entry point of `preview-contract`.
  - **Open:** `PublishAnswer` is still defined in `cms-server/src/sync/publish.ts`, so the move the plan describes is not done.
  - **Implication:** a route answers only codes in this union, so a new code is added here first. 2.13b will generate the route tables from it. Full detail in PR #51.

#### 2.10k The `auto` triggers — after 2.10d (was 2.10e-A)

- A pure function. Inputs: the changeset, the validate answer, and what sync reported. Output: build or not, with a reason (`mdx-body`, `build-time-field`, `refinement-threw`, `upstream-code`, `unknown`). `unknown` builds.
- "Build-time field" and "MDX body" reuse the logic of `save/rebuild.ts`, run over the changeset.
- The validate answer exposes the keys that hit `refinement-threw`, which is a `preview-contract` change.
- `publish.buildCheck` is read here. `always` and `never` skip the function.
- No lock, no worktree and no git.
- **Done when:** a unit test for each reason and for each combination that must not build; this function is the only place that decides.
- **Result:** PR #52, merge `41fb26f`. Closed. Mutation-diff 87.22. Reviewed by Reviewer-11.6.
  - **Built:** `decideBuild` in `sync/build-check.ts`, the only decider. Reasons: `mdx-body`, `build-time-field`, `refinement-threw`, `upstream-code`, and `unknown` (which builds). Option (i), chosen by you: the renderer writes `build-time.json`, and a created document with no record there builds as `unknown`.
  - **Finding:** a static schema in `preview-contract` made Stryker mutate nothing, so the schema now lives in `cms-server`.
  - **Open:** the optional test for an invalid `build-time.json` in `read.test.ts`.
  - **Implication:** `build-time.json` describes the last build, not the working copy. Keep mutation-scored schemas inside the package under test. Full detail in PR #52.

#### 2.11c Save and the changeset list — after 2.14d, 2.11b, 2.5c

- **Behaviour:**
  - A Save button sends `PUT /api/changes` with `{ changes: [{ document, baseRevision, data?, deleted? }] }`.
  - The answers to handle:
    - `409 conflict`, with "reload" and "keep mine";
    - `exists` and `file-missing`;
    - `422` next to the field, including `media-collision` and `staged-image-missing`;
    - warnings;
    - `referenced-by`;
    - `500 save-failed`;
    - `503 preview-unavailable` and `503 busy` as "try again".
  - After a save, the revisions update and the list refreshes.
  - `rebuild: true` shows "applies after rebuild", polls `GET /api/status` and then reloads the iframe.
  - After a save, re-read the saved documents and replace staging URLs with the saved paths.
  - The detail of each answer is in the log, 2.11c.
- **Structure:** `cms-server/editor/` gets four files:
  - `api.ts`: one function per route, parsing with the 2.14d schemas, with `fetch` passed in;
  - `messages.ts`: maps each answer and code to `{ level, text, field? }`;
  - `media.ts`: the staging URL swap;
  - `editor.ts`: the DOM glue only.
  The first three import no DOM type.
- **Done when:** the per-answer tests are on `messages.ts` and `api.ts`; `editor.ts` gets one wiring test per new button; drafts hide and restore as before.
- **Result:** PR #53, merge `001301d`. Closed. Mutation-diff 92.91. Reviewed by Reviewer-11.16 over five rounds and re-checks, and by Codex.
  - **Built:** `cms-server/editor/` with `api.ts`, `messages.ts`, `media.ts` and `editor.ts` (DOM only). Decisions: a saved delete locks the form and Restore creates the document with no revision (yours); `shapes.ts` is outside the mutation scope (option a, yours).
  - **Rules in `editor.ts`:** states are `saved | edited | deleted | gone`, and `removed` means the server lacks the document. `lockedByDelete` separates a Delete lock from a Reset lock. `applySaved` runs its steps in a fixed order (locks, sent-text baseline, unlock, then the draft). Changing that order needs the state tests in `editor.test.ts`.
  - **Confirmed behaviour (yours):** Reset during a save cancels a Delete made before it, and typing in a live form marked for deletion turns it into an edit. Tests cover both; do not report them as bugs.
  - **Open:** after a failed re-read, staged image URLs can stay in the form and the overlay until the next save (low; a known gap, not fixed).
  - **Implication:** 2.11d builds on this file and must keep the `saved` baseline and the `removed` semantics. Full detail in PR #53, including the review rounds and Codex comments.

#### 2.12a Remove the stopgaps — after 2.11b · `[build]`

- Remove from the preview build:
  - `GET /__dev/documents`;
  - `/__editor` and `test-editor/`;
  - `media-route.ts` and `/__preview-media/*`;
  - the media folder setting;
  - what is left of `editorOrigins`.
- Keep `/__dev/memory`.
- Rewrite or delete the e2e tests that used them. Update Knip, Stryker and depcruise. Add the end date to D12 and D13.
- Clear the six Biome `organizeImports` failures if they still exist; check before starting.
- **Done when:** `npm run check -- --e2e` passes with none of those routes in the preview build, and Biome reports nothing.
- **Result:** PR #55, merge `cd008ee`. Closed. Removed: `/__dev/documents`, `/__editor` and `test-editor/`, `media-route.ts` and `/__preview-media/*`, the media folder setting, and `siteRoot`; `clearBundle` now takes only `outDir`. Kept by decision: `/__dev/memory` and `editorOrigins` (the bridge still reads it; removing it is a contract change). Biome `organizeImports`: 9 failures on main when measured on 2026-11-17, not the six this spec named. Codex: no major issues on `42ac7f3`. CI green on `42ac7f3`. `npm run check -- --e2e` was not run locally (knip crashes here); CI `e2e and browser` is the check. Left by decision: five `/__preview-media/` unit-test fixtures and the `/__editor` fixture (test strings, not routes).
- **Not run locally:** `npm run check -- --e2e` was not run on this machine. The CI job `e2e and browser` was the check.

#### 2.13d The three files under 80 (A16)

- `preview-contract/src/schema.ts`, `preview-render-server/src/bundle.ts` and `preview-render-server/src/overlay/errors.ts`: kill or classify their survivors.
- **Done when:** the wave 11 `mutation-full` lists no file under 80.
- **Result:** PR #54, merge `18e1831`. Closed. Survivors killed by tests, none accepted: the git call's stdio is pinned in `bundle.test.ts`, and an `afterEach` restores the leaked spy in `schema.test.ts`. No `.mutation-waivers.json` entry and no accept-as-equivalent, so no approval was needed. Local Stryker on `bundle.ts`: 40 of 40 killed. Review on `c4c6e6c`: no blocking findings. CI green on `c4c6e6c`, including `mutation on changed files`. Wave 11 `mutation-full` (run `44241325913`, on `5a75e14`) lists no file under 80 for these three files: 100 each (14 of 14, 40 of 40, 7 of 7).

#### 2.13e `cms-server` memory, early — after 2.12a · `[build]` (was 2.13a-1)

- `cms-server` rss at rest and after a session of saves, measured by a script next to `measure:memory`. Record it in section 8 with the date and the method.
- **Done when:** the row has a value. Its publish part comes in 2.13a.
- **Result:** `scripts/measure-cms-memory.mjs`, run as `npm run measure:cms-memory`, merged as #57 (`5a75e14`) on 2026-11-18. Three runs on 2026-11-17, mean and range: rss 128.0 MB (127.4 to 128.8) at rest and 157.1 MB (156.5 to 157.9) after 50 saves; private 73.7 MB (73.2 to 74.4) and 102.4 MB (101.8 to 103.1). Each run adds 28.6 to 29.6 MB of rss over its 50 saves, so the rise is consistent across runs. Only 50 saves were run, so it is not known whether the rise levels off or keeps growing. Section 8 has the row.

### Wave 12

**Closed (2026-11-20).** 2.14e (PR #58), 2.11d (PR #59), 2.10l (PR #60) and 2.10m (PR #61, merge `bef52af`) are merged. 2.10e is closed. 2.12d was run and confirmed by the user, and its notes are sorted into wave 13 as 2.12d-1 and 2.12d-2.

#### 2.10e Build check and snapshot publish — after 2.10k, 2.14d, 2.9a · umbrella of 2.10l and 2.10m

**Closed (2026-11-19).** 2.10l (PR #60) and 2.10m (PR #61) have both merged, which is its done-when.

**Split (2026-11-18, architect, for the wave 12 prep).** 2.10e keeps its id, its row R6, its done-when and the link to the state table, and gets no code of its own. It is done when 2.10l and 2.10m have both merged. 2.10l merges before 2.10m starts. Both start after 2.14e merges, because 2.14e edits every write route in `http/` (section 5.2).

- **2.10l: the gate and the refusals** `[build]`.
  - `sync/publish-gate.ts`: the only place that decides whether a save or a poll tick may run, and the only place that handles saves made since `S` (`afterPush`).
  - The publish click closes the gate synchronously, before it waits for the repo lock. A save or a poll tick checks the gate **after** it gets the lock and before it writes or syncs. A save that waited on the lock while the click arrived therefore sees a closed gate and cannot move `cms/work` off `S`.
  - `pushing` asserts `cms/work === S` before the push, and `afterPush` asserts it again.
  - **The snapshot is per attempt.** A retry with no build syncs, reads `S` again and squashes a new `C`, so the assertion always compares against the current attempt's `S`. That move is legitimate: the gate is closed, so only the publish moves `cms/work`.
  - Design 3 refusals on the 2.10d flow, with no candidate build: a save answers `409 publish-in-progress` and writes nothing, a poll tick is skipped, a second publish answers `409 publish-in-progress`. A sticky `failed` status clears on the next save or publish, and a save is allowed while it is `failed` (the gate is open).
  - Move `PublishAnswer` into `cms-contract` (left open by 2.14d). Add `409 publish-in-progress` to the generated per-route table of `PUT /api/changes` and to PHASE-2-DESIGN 5.9 (done in that file, 2026-11-18).
  - The event-order harness: injected git, build and clock, the curated scenarios of the state table that need no candidate build, and the seeded random runs.
  - **Done when:** the refusals above hold on the 2.10d flow, the gate reopens after every answer, the harness is green, and `PublishAnswer` lives in `cms-contract`.
  - Follow-up (not in 2.10l; now **2.14n**, wave 13): preview-contract has 5 files with module-level zod schemas. Stryker's `ignoreStatic: true` marks their static mutants `Ignored`, so the gate never judges them. Fix: set `ignoreStatic: false` for the preview-contract triage, as done for cms-contract in 2.10l, then kill the survivors. Left out of 2.10l so the change does not start judging static mutants in a second CI group in the same PR.
  - **Result:** PR #60, merge `3810f0b` (head `de5ceb8`). Closed; 2.10m is still open. On `fdea523`, mutation-diff passed (overall 94.75, floor 75) and `cms-contract/src/answers.ts` was 51 of 51 killed. Fast gates and e2e passed. Reviewed by Reviewer-11.18 over four rounds, and by Codex (no findings on `fdea523`).
    - **Built:** `sync/publish-gate.ts` (`begin`, `end`, `saveStop`, `clearFailed`, `pollMayRun`, `beforePush` and `afterPush`); saves and poll ticks check the gate before and under the repo lock; the publish flow in `sync/publish.ts`; `PublishAnswer` moved to `cms-contract`; the event-order harness in `sync/publish-events.test.ts` (curated scenarios, seeded runs, a restart event).
    - **Decisions:** a save during a publish answers `409 publish-in-progress` and writes nothing; a poll tick is skipped; a second publish answers `409 publish-in-progress`. A failed reset after an accepted push is logged and the answer stays `200`. A `cms/work` move before the push answers `500 publish-failed` and pushes nothing; a move during the push answers `500`, with the commit on the remote and the save left on `cms/work`. The 2.10d publish test changed from `503` to `409 publish-in-progress` for a save during a publish.
    - **Open:** the server does not yet emit `409 remote-moved`, `424 build-failed` or `buildCheckSkipped` (2.10f). `preview-contract` has the `ignoreStatic` blind spot (2.14n). Harness gaps: lock timeouts are not in the seeds, and a restart during a publish is not covered (both 2.10m-1).
    - **Implication:** 2.10m rebases on this, and `publish.ts` and `status.ts` change there.
- **2.10m: the candidate build** `[build]`.
  - The snapshot `{ C, S }` and the candidate build in a worktree under `.cms/<site>/` with a name pattern the start-up sweep can match.
  - `preview/bundle-lifecycle.ts` owns the candidate, and publish never calls the build-runner directly. It gains `buildCandidate(commit)` (takes the one build slot, waits for a running build; the builder's triggers merge into one rebuild after release, skipped if `adopt` already covers that commit), `adopt(candidate)` (runs in `finishing` under the lock, through the normal swap path) and `discard(candidate)` (removes the candidate's bundle folder; the build has already removed its worktree).
  - **`S` stays fixed once a build has run.** A push race after a build answers `409 remote-moved` and never retries.
  - `decideBuild` is wired in (`always`, `never`, `auto` recomputed at publish time). Publish's `validate()` returns the keys that hit `refinement-threw` to `decideBuild`. This is internal to `cms-server`: no `cms-contract` change (decided 2026-11-18). Showing the editor why a publish builds would be a later feature with its own contract field.
  - Under `auto`, `upstream-code` builds the candidate even if the sync's rebuild just passed on the same tree. The extra build is accepted in phase 2; "skip it when the trees are equal" is a later optimisation.
  - Tests that this task owns: a restart after the push and before `finishing` leaves a changeset with nothing in it (invariant 5); a lock timeout at the push after a build answers `503 busy` and discards the candidate (scenario 8); the start-up sweep removes a stale candidate worktree.
  - **Done when:** the R6 items below hold, and the full event-order test is green.
  - **Result:** PR #61, merge `bef52af` (head `d2eccaf`). Closed. Mutation-diff on the changed files, head `d2eccaf`, all at or above 80: `publish.ts` 97.20, `build-runner.ts` 96.97, `sweep.ts` 91.07, `changeset.ts` 90.91, `bundle-lifecycle.ts` 90.27 (306 of 339), `run.ts` 89.19. Reviewed by Reviewer-11.18 over four rounds (approved at `b80659f` and `d2eccaf`), and by Codex (one finding, on the keep set after a failed adopt write, fixed in `d2eccaf`). All required CI checks pass.
    - **Built:** `buildCandidate`, `adopt` (in `finishing`, under the lock, through the swap path) and `discard` in `preview/bundle-lifecycle.ts`; the candidate builds in a worktree named `build-<bundleId>`, which the start-up sweep removes when stale; `sync/publish.ts` builds with no lock held, pushes under the lock, adopts, and runs the protocol check after the release; `decideBuild` is wired in (`always`, `never`, `auto`).
    - **Decisions:** a push race after a build answers `409 remote-moved` and is not retried; a lock timeout at the push after a build answers `503 busy` and discards the candidate; an origin read that fails before the swap refuses the candidate; an adopt that throws after the swap keeps its bundle, which the collection keeps until the state write names it.
    - **Implication:** the server now emits `409 publish-in-progress` (2.10l), `409 remote-moved` and `424 build-failed` (2.10m). `buildCheckSkipped` is still not emitted (2.10f).
    - **Open:** `buildCheckSkipped` (2.10f). The test gaps below are 2.10m-1. Two clearing checks of the new keep logic survive mutation (`bundle-lifecycle.ts` lines 386 and 583); the interleaving they guard is not tested. The keep window of `serveBundle` has no test of its own. The state table is confirmed by the user (2026-11-19); the curated scenarios of the table run in the harness. Lock timeouts are scripted in three curated scenarios; the seeded runs were not re-checked. `run.ts` 300 to 306 (`--bundle` stubs) is NoCoverage, out of scope.
- **Smoke for 2.12c:** a save during a publish and a failed build, with `buildCheck: always`. 2.12d runs as planned, with `buildCheck: never`, which does not exercise the candidate build.

The scope below is the whole of 2.10e, to be split between the two tasks as above.

- **Carried in:** move `PublishAnswer` into `cms-contract` (left open by 2.14d). Goes to 2.10l.
- **Optional test for an invalid `build-time.json` in `read.test.ts`** (open from 2.10k): owned by 2.10f (see its brief).

1. **The state table, before any code (U2).**
   - The states: `idle`, `syncing`, `validating`, `squashing`, `building`, `pushing`, `reconciling`, `failed`.
   - The events: save, poll tick, publish click, build passed, build failed, push accepted, push rejected, remote moved with content, remote moved with code.
   - For each pair: what happens and which answer goes out.
   - The invariants:
     1. A save that answered `200` is in `cms/work` or in a pushed commit, never in neither.
     2. The commit pushed is the commit that was built.
     3. The bundle that serves is never ahead of what was pushed.
     4. At most one publish runs.
     5. No document is published twice as a change.
     6. Per attempt: from the squash to the push, `cms/work` HEAD is `S` (phase 2 only; design 1 drops it).
   - **The architect drafted the table (2026-11-18): [Proposals/2.10e-STATE-TABLE.md](Proposals/2.10e-STATE-TABLE.md).** The user approved it with D-a to D-f as recommended (U2, 2026-11-18), and confirmed it (2026-11-19, with the 2.10m merge). The builder checks it against the code and flags any cell that does not hold. It moves into `CMS-SERVER.md` in 2.13b.
2. **The flow (design 3, decided 2026-11-18; the full table is in [Proposals/2.10e-STATE-TABLE.md](Proposals/2.10e-STATE-TABLE.md)):**
   1. The publish click closes the **publish gate**: from now until the answer, a save answers `409 publish-in-progress` and a poll tick is skipped. `cms/work` cannot move.
   2. Publish syncs, waits for a running rebuild, validates and decides whether to build (`always`, `never`, or `decideBuild` for `auto`, recomputed now). Under the lock it squashes the candidate `C` and notes `cms/work` HEAD as `S`, then releases the lock.
   3. `C` builds in a worktree with no lock held, in the preview builder's one build slot (D-f). `status.publish.state` is `publishing`, and a second publish answers `409 publish-in-progress`.
   4. On a pass, publish takes the lock, checks that `cms/work` is still at `S`, and pushes `C`, never forced. Then `cms/work` resets to `C`, the candidate bundle becomes current, and the gate opens.
   - **(a)** A push race after a build answers `409 remote-moved` and pushes nothing. A race with no build keeps the 2.10d retry (D-c).
   - **(b)** The candidate's bundle becomes current only after a successful push, and the 2.10d post-push rebuild is skipped for it.
   - **(c)** A failed build answers `424 build-failed` with `firstError`. Nothing is pushed, `cms/work` is untouched, the log goes to `.cms/<site>/logs/`, and the status is `failed` (D-e).
   - **Extension seam (for design 1, phase 4 or 5):** `sync/publish-gate.ts` is the only place that decides whether a save or a tick may run, and the only place that handles saves made since `S` (`afterPush`: phase 2 asserts `cms/work` is at `S`; design 1 re-applies them onto `C`). Routes and the poll loop call the gate and never read the publish state for this. The snapshot `{ C, S }` is a value passed between the steps. See SYSTEM-DESIGN.md section 4, "Publish and saves".
   - **Also in this task:** move `PublishAnswer` into `cms-contract` (left open by 2.14d); a test that a restart after the push and before `finishing` leaves a changeset with nothing in it; the start-up sweep removes a stale candidate worktree.
3. **The event-order test.**
   - Git, the build and the clock are injected.
   - Run the curated scenarios of the state table (section 5: the common and the critical ones), then a few hundred seeded random orders of 8 to 12 events, against the real functions, and check the invariants after each step.
   - The generator lives in the repo and adds no dependency.
   - CI uses fixed seeds and prints the seed on a failure. The test stays under about 10 s.
- **Done when (R6):**
  - Build check:
    - a broken MDX body is not pushed under `always` or `auto`, and is pushed under `never`;
    - a content-only change under `auto` skips the build.
  - During a publish:
    - a save answers `409 publish-in-progress` and writes nothing;
    - a poll tick is skipped;
    - a second publish answers `409 publish-in-progress`;
    - a push race after a build answers `409 remote-moved` and pushes nothing;
    - a failed push or build leaves the bundle and `cms/work` unchanged;
    - the gate opens again after every answer.
  - The table is reviewed and the event-order test is green. `[build]`

#### 2.11d Publish — after 2.11c, 2.10d

- **Carried in:** decide whether to fix or accept again: staged image URLs staying in the form and overlay after a failed re-read (open from 2.11c).
- **Behaviour:** a Publish button and a message for each answer of `POST /api/publish`:
  - `200 { commit, overwritten, renamed }`: `commit: null` shows "nothing to publish", and a non-empty `renamed` is a warning;
  - `409 referenced-by`, `422`, `424` and `502`;
  - `503 busy` and `503 build-in-progress` as "try again";
  - `503 upstream-changed`;
  - `409 publish-in-progress`: the button is disabled while `status.publish.state` is `publishing`, and the Save button is disabled with it (drafts are kept), both enabled again on `idle`. The same `409 publish-in-progress` is also the answer to a save made during a publish (2.10e design 3), so `messages.ts` maps it for `PUT /api/changes` too ("A publish is running. Save again when it ends");
  - `409 remote-moved`;
  - `upstreamBuildFailed`, and `buildCheckSkipped` if U1 is yes.
  - The status `publish { state, error }` keeps showing `failed` after a reload. The answer codes come from 2.14d, so this task does not wait for 2.10e.
- **Structure:** as in 2.11c. The publish call goes in `api.ts` and its messages in `messages.ts`. Status polling goes in a DOM-free `status.ts` (start, stop, on change).
- **Gaps found while writing the guide:** record them, and fix them as wave 13 tasks, unless a fix is one line (2026-11-18).
- **Run guide (for 2.12d):** a short `DOCS/Guidelines/RUN-CMS-SERVER.md`. It says how to point `cms-server` at a GitHub repo (`cms.config.ts`, the site config, credentials), the start command, `buildCheck`, and where logs and `.cms/<site>/` live. 2.13b grows it into the quick start.
- **Done when:** per-answer tests on `messages.ts`, `api.ts` and `status.ts`, including `commit: null`, a non-empty `renamed` and each `503` and `409`; the run guide exists.
- **Result:** PR #59, merge `d4d9d46`. Closed. Mutation-diff 92.67 on the changed files (lowest `editor.ts` 89.99; all at or above 80), on head `be783b8`. Reviewed by Reviewer-11.18 over several rounds, and by Codex.
  - **Built:** a Publish button with a message for each answer; `status.ts` (DOM-free) polls `GET /api/status` while a publish runs, and starts a poll when a publish is reported running; a page's own failed publish hides its error from the status line (the answer shows it), until a later publish is seen; a gate refusal (`409 publish-in-progress`, `503 busy`) does not hide a real status error; `DOCS/Guidelines/RUN-CMS-SERVER.md`.
  - **Decisions:** status is polled only while a publish runs, not continuously (the page does not see another tab's publish until it reads status again); staged image URLs after a failed re-read are accepted, not fixed (the carried-in item, decided by you).
  - **Open:** the server does not yet emit `409 publish-in-progress`, `409 remote-moved`, `424 build-failed` or `buildCheckSkipped`. The client handles them, so 2.10l, 2.10m and 2.10f make them real. The run guide is untested until 2.12d.
  - **Implication:** `status.ts` has an `onRead` hook (every answered read) besides `onChange`; the editor's publish-state logic depends on it. `dev-remote.ts` no longer prints a start command the server refuses (a gap found by the guide).

#### 2.14e Local origins and the `Origin` check — after 2.14d (A7)

1. `cms.config.example.ts` uses `http://cms.localhost:4400` and `http://preview.localhost:4401` (PHASE-2-DESIGN 5.7).
2. Start-up logs a warning when `origins.cms` and `origins.preview` share a host.
3. Write routes also refuse a request whose `Origin` header is present and is not `origins.cms`.
- **Carried in:** confirm whether the bridge still needs `editorOrigins` (kept by 2.12a). **Answered (2026-11-18): yes, keep it.** `preview-render-server/src/client/bridge.ts:160-165` reads it from `/__preview/config` to build the allowed parent origins, and `preview-config.ts` still serves it. Say so in the PR.
- **Order:** 2.14e goes first in wave 12 (small, unit-only). 2.10l and 2.10m rebase on it, because it edits every write route in `http/`.
- **Done when:** items 1 to 3 are merged with tests. The spike (item 4) moved to phase 4 on 2026-12-05 (section 9).
- **Result:** PR #58, merge `7f07298`. Items 1 to 3 closed; item 4 (the spike) moved to phase 4 on 2026-12-05 (section 9), not run. Mutation-diff on the changed files, head `69e7fee`: `cms-server` 93.32 overall (`schema.ts` 100, `guard.ts` 95.45, `run.ts` 91.55, `app.ts` 85.48); `cms-contract` `errors.ts` 100. Every file at or above 80.
  - **Built:** the example origins on `cms.localhost:4400` and `preview.localhost:4401`; a start-up warning when the two origins share a host (`originsShareHost`; a log, not an error); one `Origin` middleware after the Host check, refusing any write whose `Origin` is present and not `origins.cms` with `403 cross-origin` (a new code).
  - **Decisions:** a new code, not `misdirected` (421, the Host check); an exact match on `origins.cms`, so a page on `127.0.0.1` cannot write when `origins.cms` names another host; `editorOrigins` stays. PHASE-2-DESIGN 5.9 describes the refusal.
  - **Implication:** 2.10l and 2.10m rebase on this, and the start condition of the 2.10e umbrella holds. The generated route table (2.13b) must list `cross-origin`.

#### 2.12d First manual run — after 2.11d · `[user]` (was 2.12c-1)

**Status (2026-11-20):** run by the user against `throwAwayRepoGH` (private, no deploy), `buildCheck: never`. Steps 1 to 5 went as expected: start, editor, one save, one publish, and the remote-moved conflict. Two notes, both now wave 13 tasks: 2.12d-1 (save refused right after a publish) and 2.12d-2 (the editor on `127.0.0.1`). Step 6 cannot be run as written, because Save is disabled during a publish; 2.12c covers `409 publish-in-progress` with `buildCheck: always`. The notes file is outside the repo (`C:\Users\aleja\DesignWork\2.12d-run\notes.md`). Notes sorted and the run confirmed by the user (2026-11-20): done.

- Against a throwaway GitHub repo with no deploy attached, following the run guide, with `buildCheck: never`.
- One save, one publish, and one conflict made on purpose: push a change to a saved document from another clone, then publish. If 2.10l has merged, also save during a publish. It runs as soon as 2.11d merges and does not wait for 2.10l or 2.10m; the candidate build and the failed-build case are covered in 2.12c.
- Known limits, not to log again: script widgets after the first render (D6), and JSON text areas instead of forms.
- Each note becomes a fix task in wave 13 or an entry in the phase 3 proposal.
- **Done when:** the user confirms the run and the notes are sorted.

### Wave 13

#### 2.10f Upstream that doesn't build — after 2.10e · `[build]`

- **Carried in:** the optional test for an invalid `build-time.json` in `read.test.ts` (open from 2.10k). Do it here, since this task touches `sync/build-check.ts`.
- Sync builds `cms/work` HEAD after the re-apply. On a failure it builds the `origin/<branch>` tip once, to tell whose failure it is:
  - if the tip fails too, record `upstreamBuildFailed { sha, firstError }`;
  - if the tip passes, the changeset is at fault, and that is reported instead.
- **The origin-tip build (architect, 2026-11-20).** It reuses `buildCandidate` and always `discard`s the result, even when it passes: it takes the one build slot, runs with no lock held, and the start-up sweep already covers its worktree. The tip without the changeset is never served. The commit is the `origin/<branch>` sha fetched in this sync, and it is the `sha` recorded; do not fetch again.
- **The wire shape changes here.** `upstreamBuildFailed` becomes `{ sha, firstError } | null` in `cms-contract` `statusAnswer`, in `preview/status.ts` (and its setter), and in the editor (`editor/status.ts`, `messages.ts`). Keep a contract test for each. `sha` lets the message name the developer's commit; the shape matches `firstError` in `PublishFailure`.
- **Clearing rule.** The flag clears on the next passing build of a commit that contains the current origin tip, in the same setter that records it. The sync's build of `cms/work` after the re-apply counts, and so does a passing publish candidate. The origin moving does not clear the flag by itself: the move triggers a sync build, and that build decides.
- The last good bundle stays current. Publish validates against it and pushes. **Only `GET /api/status` reports `upstreamBuildFailed`; the publish answer gets no new field and carries only `buildCheckSkipped`.** The editor already reads status after a publish.
- **U1 is yes:** while `upstreamBuildFailed` is set, the build check is skipped under `auto` and `always` (`never` has nothing to skip), and the publish answer says `buildCheckSkipped: 'upstream-broken'` (the status carries `upstreamBuildFailed`). Under `auto` the skip covers every reason, including `upstream-code`. Validation (the schemas) still runs. The error-text comparison is dropped. Cost, accepted by U1 and to be said in the PR: a broken MDX body in the changeset can be pushed while upstream is broken.
- The optional origin-tip build at start-up moves to phase 4.
- **Done when:** a developer pushes a broken component, and the CMS user still publishes a content edit and is told that the check was skipped and why. `[build]` Proven by both: a harness scenario in `publish-events.test.ts` (invariants and the `buildCheckSkipped` answer), and one `cms-server` e2e that pushes a real broken component to the bare remote, publishes a content edit and gets `200` with `buildCheckSkipped: 'upstream-broken'` plus the status flag. The e2e belongs to 2.10f, not 2.12b.
- **Result:** PR #76, head `5871be1`, merged (merge `58149c0`). All required checks pass (the first head, `865f011`, failed knip on an exported but unused type `UpstreamBuildFailure`; fixed by un-exporting it). Stryker on changed files (CI): overall 92.79, every file above 80: `answers.ts` 100.00, `editor.ts` 89.10, `messages.ts` 98.80, `editor/status.ts` 96.25, `read.ts` 92.41, `ops.ts` 93.81, `bundle-lifecycle.ts` 90.29, `preview/status.ts` 97.44, `run.ts` 88.79, `build-check.ts` 97.14, `poll.ts` 90.32, `publish.ts` 96.97, `sync.ts` 95.89. One commit on main `3da1abe`; the earlier uncommitted work in worktree `t3-e44ce1e8` was rebuilt and merged onto main, then checked against this text. Wire shape `upstreamBuildFailed { sha, firstError } | null` in `cms-contract` `statusAnswer`, `preview/status.ts` (setter and getter), `editor/status.ts`; `messages.ts` names the commit. A failed sync-code build builds the origin tip once through `buildCandidate` and always discards it; a failing tip records the flag, a passing tip means the changeset is at fault. The flag clears on any passing build whose head holds the current origin tip (new `RepoTx.isAncestor`, read under the lock) and on an adopted candidate. U1: while it is set, `decideBuild` skips under `auto` and `always`, and the answer carries `buildCheckSkipped: 'upstream-broken'`. The carried-in `read.test.ts` test, a harness scenario in `publish-events.test.ts` and the e2e `test/e2e/upstream-broken.e2e.test.ts` (real builder, bare remote) are in. U1 cost is in the PR body. Local: 882 of 883 targeted tests; the one failure, `syncNow on a real clone (a)`, times out on main here too. Not verified: the full suite and `npm run check -- --e2e`; the editor UI in a browser; e2e flakiness on Windows. Review follow-up (low finding: `adopt()` cleared the flag before the origin read and swap): PR #80, merged as `dcc90e6` (head `d9c2033`), which clears it after a successful swap. Two tests: an origin-read failure and a swap failure both leave the flag set. Done.

#### 2.10m-1 Publish hardening tests — after 2.10f and 2.12d-1 · `[build]`

Order in the `[build]` slot: 2.10f, then 2.12d-1, then 2.10m-1 (architect, 2026-11-20): 2.12d-1 may move the keep and swap window that the surviving mutants guard. Tests only, no new behaviour. The Open items of 2.10l and 2.10m:

- Kill or justify the two surviving mutants at `bundle-lifecycle.ts` lines 386 and 583, with a test of the interleaving they guard.
- A test of its own for the keep window of `serveBundle`.
- Lock timeouts in the seeded runs of the event-order harness (today only three curated scenarios script them).
- A restart during a publish.
- **Done when:** each item has a test, `bundle-lifecycle.ts` and the harness stay at or above the floor, and no source file changed except to make a test possible (named in the PR).
- **Result:** PR #78, merged as `bae5b37` (head `7d27a5c`, which also moves one comment back above its describe after review). All required checks pass. Stryker on changed files (CI): `bundle-lifecycle.ts` 91.08, overall 91.08 (floor 75, per-file 80; it was 90.29). Only `sync/publish-events.test.ts` and `preview/bundle-lifecycle.test.ts` changed; no source file. (1) The two survivors are the clearing checks `if (unrecorded === bundleId)` in `serveBundle` and `if (unrecorded === candidate.bundleId)` in `adopt` (now lines 442 and 657; the 386 and 583 were PR 61 numbers). Two tests cover a state write that settles after a later swap, which must keep that swap bundle; each hand-applied mutant fails exactly one test. (2) A describe for the `serveBundle` keep window: kept during the swap and the pending state write, not after the write settles, and kept when the write fails. (3) A lock-timeout event in the seeded runs queues a save, poll or click behind a held lock, and a publish paused at `wait` or `building` times out in its push; weights rebalanced; 200 seeds pass. (4) The seeded runs restart while a publish is paused, and a curated test restarts at each of seven points and checks the next publish. Local: both files pass, 149 tests. Not verified: knip crashes locally (oxc-parser allocation failure; CI passes it); the harness file has no Stryker score of its own. Done.

#### 2.12b Done-when tests — after 2.10f, 2.11d · `[build]`

- Each row of section 1.1 has a test that runs in `npm run check -- --e2e`; write the missing ones.
- The browser test for R7: Chromium on `cms.localhost` drives an iframe on `preview.localhost` through the token and cookie:
  - the iframe's `fetch` succeeds, and the same preview opened top-level answers `401`;
  - a draft changes the preview;
  - Save, then reload, and the overlay shows the saved content.
- **Where it lives (architect, 2026-11-20):** a new `cms-server` browser project, for example `cms-server/test/browser/`, run by `npm run check -- --e2e`. Reuse the Playwright already in the workspace; add no dependency.
- A variant of the whole save and publish path with `siteDir` set (monorepo). Build the fixture in the test: copy `sample-site` into a subfolder of a temporary repo, reusing `cms-server/test/fixtures` and the helpers if they fit. Do not commit a second copy of the site.
- **Done when:** the table is complete and green.
- **Result:** PR #79, merged as `19b07bd` (head `b79f4f6`). All required checks pass (the first head failed knip: `playwright` was imported by `cms-server` but not listed; fixed by listing `playwright` `^1.65.1` in `cms-server` devDependencies, same version as `preview-render-server`, one lockfile line). Stryker: no valid mutant (tests only). New: the `cms-server` browser project `test/browser/editor-preview.browser.test.ts` (run by `npm run check -- --e2e`, Chromium through the workspace Playwright): R1 in the browser (two documents, save, reload) and R7 (the iframe fetches with the cookie, top-level answers 401, a draft changes the preview); `test/e2e/site-dir.e2e.test.ts`, the save and publish path with `siteDir` set, built from a copy of `sample-site` in a temporary repo. Rows of section 1.1: R1 `start.e2e.test.ts` and the browser test; R2 `changes-routes.test.ts` (409 on a stale `baseRevision`); R3 `publish.git.test.ts` and the siteDir e2e; R4 `publish.git.test.ts`; R5 `delete-guard.test.ts` and `changes-routes.test.ts`; R6 `publish.git.test.ts` (a failed build answers 424, pushes nothing; the build is injected, so it proves the gate, not a real broken build); R7 the browser test; **R8 has no test**: memory is proven by the manual `measure:cms-memory` script (about 2.5 min) with no budget to assert, so the table is not complete until the user sets a budget (or accepts the script). The browser suite failed once in three local runs on a race in the test helper; fixed, then 2/2. One row added to `DOCS/Guidelines/QUALITY-TOOLING.md`. Not verified: the full `npm run check -- --e2e`; browser flakiness on Windows beyond these runs. Not done: R8 (memory) still has no test. The user must set a memory budget or accept the manual `measure:cms-memory` script as the proof; the table is not complete until then.

#### 2.14a Second-site spike — `[build]` (A2)

- Run the whole path on the official Astro blog template, and on a site of the user's own on Astro 7 if one exists. The path: first build, editor, edit, save, publish.
- Do not fix what breaks. Record each failure and its cause:
  - (a) a dependency the workspace lacks;
  - (b) the Astro version;
  - (c) an assumption taken from bigspring;
  - (d) a real bug.
- **Where (architect, 2026-11-20):** the scaffolding stays outside the repo, in `C:\Users\aleja\DesignWork\2.14a-spike\`, as for the 2.12d run. The failure table is a new doc, `DOCS/Workplans/Proposals/2.14a-SECOND-SITE.md`, linked from this task's Result. Ask the user once for the path to their own site; if there is none, skip that part and say so in the Result. **Pending (2026-11-20): the user will provide the path to a site of their own on Astro 7 (expected 2026-11-21).** It does not block the start of wave 13: 2.14a is late in the `[build]` order, and the own-site part is optional.
- **Done when:** this plan links a table of failures by cause, each with the smallest fix, and the list of what a site must satisfy today. The scaffolding is thrown away.
- **Result:** the table is `DOCS/Workplans/Proposals/2.14a-SECOND-SITE.md` (pushed `6b7e772`). Closed; nothing fixed. Template installed Astro 7.4.13; the build ran on the workspace copy, 7.4.12. Scaffold, CMS start, save and publish passed through the HTTP API; the first build failed (F1) and needed two temporary patches (not committed). The editor did not get past the document list, because `/` returns 500 (F6). Nine failures: (a) 2, (b) 0, (c) 2 blocking and 1 warning, (d) 4. Blocking for a site: F3 (a bundle with no `documents.json` is reported `ok`), F6 (`Astro.site` is not passed to the render container), F9 (a restart serves the invalid bundle). Not run: the user's own Astro 7 site (path not given), editor edit, save and publish through the UI, pages other than `/`. The scaffolding is deleted.
- **Verdict (architect, 2026-11-21):** closed as it stands; the own-site part was optional and would only hit F6 again. F6 is 2.14a-1; F3 and F9 are 2.14a-2; F7 is 2.14a-3; F1 is an input to U3 (if U3 picks A, the workspace carries the official blog template's packages, and `@astrojs/rss` is added then); F5 is housekeeping (`npx playwright install chromium`, to be stated in 2.12b's run instructions); F2 and F4 are documented site requirements (F2 fails loudly once F3 is fixed); F8 is an accepted limit under U3 option A and goes away with option B (phase 4). The "what a site must satisfy today" list stays in the proposal, a dated record left unchanged, until 2.13b rewrites it in the quick start after the fixes: items 3, 5 and 10 drop out with F3 and F6, items 8 and 9 (API shapes) move to `CMS-SERVER.md`'s routes table. SYSTEM-DESIGN gets only the principle, with the U3 decision: the site's packages and its config live inside the workspace.

#### 2.14a-1 `site` reaches the render container — from 2.14a (F6) · `[build]`, last in the `[build]` slot

- At build time the integration records the Astro config's `site` in `bundle.json` as an optional field. `runtime.ts` passes it to `AstroContainer.create` through `astroConfig`. When `site` is unset, behaviour stays as it is today.
- Do not add `base`; that stays with 2.14k in phase 3.
- Shared files: `integration.ts` and `bundle.json`; must merge before 2.14c.
- **Done when:** a test fixture page that reads `Astro.site` renders, and a bundle without `site` still renders.
- **Result:** PR #75, head `3473572`, merged (merge `a1016e8`). All required checks pass. `integration.ts` records the config's `site` in `bundle.json` when it is set; `preview-contract` `bundleJsonSchema` accepts `site` as an optional string (without it the CMS refuses the bundle); the new `render/site.ts` (`containerSiteOptions`) gives `runtime.ts` the `astroConfig` for `AstroContainer.create`, and a `site` that is not a string counts as absent. A test renders a page that reads `Astro.site` through a real Astro container, and a bundle without `site` still renders. Stryker on changed files (CI): `site.ts` 100.00, `bundle.ts` 100.00, `integration.ts` 86.72, overall 88.15. Not verified: a real built node serving a layout that reads `Astro.site` (the sample site does not read it; the real F6 check is 2.14a-4); no `protocolVersion` bump (an older CMS refuses a bundle with `site`; both ship from this repo); docs are left to 2.13b. One run of `preview-server.e2e.test.ts` failed once on "renders /elements as the prerendered page does", then passed alone and on a second full run; the first failure was not traced. Done.

#### 2.14a-2 A build without its manifest fails; a restart rebuilds an invalid bundle — from 2.14a (F3, F9) · `[build]`, beside 2.14a-1

- The build fails when `documents.json` is not written. The error names the cause, for example the missing `buildTimeFields` file.
- At start, if the bundle named in the state is invalid, the CMS asks for a build.
- Shared files: `integration.ts`; must merge before 2.14c.
- **Done when:** there is a test for each of the two behaviours.
- **Result:** PR #72, merge `a11ebc3` (head `24d7908`). All required checks pass. `integration.ts` throws `documents.json not written: <cause>` when the manifest cannot be written. At start, `bundle-lifecycle.ts` checks the state's bundle through a new `readFiles` option; a missing or invalid file logs a warning and builds with the new reason `invalid-bundle`. A `bundle.json` that cannot be read stays on the protocol check. Stryker on changed files (CI): `bundle-lifecycle.ts` 91.09, `integration.ts` 86.90, both above the floor of 80. Not verified: a real Astro build with a missing `buildTimeFields` file, and a real preview node started on an invalid bundle. Done.

#### 2.14a-3 Render errors reach the CMS log — from 2.14a (F7) · `[build]`, parallel (cms-server only)

- The supervisor forwards the preview node's stderr lines to the CMS log as they arrive, at warn level, keeping the existing tail buffer.
- Cap the length of each line so a looping error cannot flood the log.
- **Done when:** a test shows a stderr line reaches the log at warn level, and an over-long line is cut.
- **Result:** PR #73, merge `ebc1fc4` (head `2a86db2`). All required checks pass. Review fixes in `5488940` and `2a86db2`: both preview secrets are replaced by `***` on every path to the log, through one redactor shared by the stderr forwarder and the exit message (the last stderr line of an exit, and a tail cut inside a secret). A line is held longer than the cap by the longest secret less one character and cut after the replacement; when the held text was full, its last that-many characters are dropped before the cut. An empty line is not logged. `supervisor.ts` logs each preview-node stderr line at warn level as it arrives (a partial line waits for its newline; an open line is logged at exit), keeps the first 1000 characters of a line, and leaves the 4000-byte tail as it was. stderr is decoded as UTF-8 with `setEncoding`. Stryker on changed files (CI): `supervisor.ts` 92.90 on `2a86db2` (93.11 on `5488940`, 95.10 on `49029d3`). The real-node test ran locally on Windows and in CI only. Done.

#### 2.14e item 4 Same-site cookie spike — moved to phase 4 (2026-12-05), not run

- Moved to section 9 of this file (phase 4). It only matters for the same-site setup, which is not part of the MVP.

#### 2.14f Astro canary and the internals list — `[ci]` (A11)

- A weekly, non-blocking workflow runs both e2e suites (the set `npm run check -- --e2e` runs) on `astro@latest` and on the newest pre-release. The job runs `npm install astro@<ver> --no-save` in every workspace that declares `astro`, with a matrix of the two versions picked from `npm view astro dist-tags --json`.
- A failure comments on the one open issue labelled `astro-canary`, or opens it if none is open. It never opens one issue per run (architect, 2026-11-20).
- A section in PREVIEW-RENDER-SERVER.md lists every Astro internal the renderer touches, with the file that touches it.
- **Done when:** the workflow has run once, and the list matches a grep of the imports.
- **Result:** PR #71, merge `1b89909` (head `7d8040e`). `.github/workflows/astro-canary.yml` runs on a schedule (Thursdays 04:53 UTC) and on `workflow_dispatch`, with the three e2e steps from `scripts/check.ts`, on `latest` and on `7.4.4-beta.0`. The matrix is static. The `beta` tag is the only pre-release tag, and it is older than latest (7.4.13), so the canary does not test a newer line yet. The `report` job, which alone holds `issues: write`, comments on the one open `astro-canary` issue or opens it. The list is in `PREVIEW-RENDER-SERVER.md` ("Astro internals the renderer touches"): 15 internals, checked against 36 files that import `astro`. Not verified: the workflow has not run (it must be on main first); neither astro version has run the e2e suites; `actionlint` is not on this machine, so CI's fast job lints it. Done when the workflow has run once after the PR is merged. `CI-PIPELINE.md` does not list `astro-canary.yml` or `macos.yml` yet. **Run `44985681424` (dispatch on main after the merge, 2026-11-22): `latest` passed; `7.4.4-beta.0` failed** in the cms-server e2e global setup: the sample-site build threw `ERR_MODULE_NOT_FOUND: Cannot find package 'astro' imported from node_modules/@astrojs/node/dist/index.js`. This looks like the install step, not an Astro regression: `npm install astro@<ver> --no-save --workspace=...` left the root `node_modules` without a copy that `@astrojs/node` (hoisted at the root) can reach. The `report` job worked and opened issue #74. The workflow has run, so the "done when" is met; the beta leg stays red until the install step is fixed (follow-up, not yet a task).

#### 2.14f-2 Canary beta-leg install — `[ci]` (follow-up of 2.14f, issue #74)

- The beta leg of `astro-canary.yml` failed with `ERR_MODULE_NOT_FOUND` for `astro` from `@astrojs/node`: `npm install astro@<ver> --no-save --workspace=...` left no `astro` in the root `node_modules`, where `@astrojs/node` is hoisted.
- **Done when:** both legs of the canary are green on a run.
- **Result:** PR #77, merged as `79612fc` (head `8aede80`). All required checks pass. The canary is scheduled (Thursdays), so the fix was first verified by the branch run. **Run `45190743042` (dispatch on main, head `5b002de`, 2026-11-23): `latest` and `7.4.4-beta.0` both passed, `report` skipped.** Issue #74 closed (2026-11-23) with a comment pointing at #77 and this run. The single `npm install` gets `--include-workspace-root`, so the root holds the same astro version and the workspaces dedupe to it; no dependency, lockfile or matrix change. Cause reproduced locally (root `astro` absent after the beta install, build fails with the same error; present after the fix, build exits 0). Run `45076056466` on the branch: `latest` and `7.4.4-beta.0` both green, `report` skipped. The `beta` tag (7.4.4-beta.0) is still older than latest (7.4.13), so the canary does not test a newer line. Done.

#### 2.14g macOS smoke job — `[ci]` (A12)

- A weekly job on `macos-latest`, mirroring `windows.yml` exactly: `npm ci`, then `npm run coverage`, plus `cms-server/test/e2e/start.e2e.test.ts` under its e2e config. The full unit run costs nothing on a public repo and avoids picking files by guesswork (architect, 2026-11-20).
- **Done when:** the job is green once, or its failures are tasks.
- **Result:** PR #69, merge `2fbe012`. Run `44947329709` (manual dispatch on main, 2026-11-21): `unit tests and start e2e on macOS` passed. Green once, so no failure tasks. The job runs weekly on Wednesdays (`41 6 * * 3`).

#### 2.14j Site context and actor seam — check first (A10)

- Check that every route gets the site's state through one object, and that one middleware sets an `actor` (today a constant with `git.author`) that saves and publishes take the author from.
- Change the code only if either is missing. As found on 2026-11-20 there is no `actor`: the author is only `git.author`, set at clone level (`git/repo.ts`). The seam (architect, 2026-11-20): one middleware sets the actor as a constant from `git.author`, and save and publish read it from there, with no behaviour change. If the seam needs more than about 50 lines, write the finding in the PR and make it a phase 3 item instead.
- **Done when:** the check is written in the PR. If code changed, no behaviour changed and the existing tests pass untouched.
- **Result:** PR #67, merge `6fd72c3` (head `4118e8d` after review fixes). Closed; no code changed. (a) holds in substance: every dependency is built once in `run.ts` and passed by reference. Two notes: the parsed bundle is cached in four stores, and `media/metadata.ts:42` holds a module-level `queues` Map (keyed by file path, no collision today). (b) is missing: there is no `actor`, and the author comes only from the clone's git config. The seam is deferred to phase 3 (estimated 60 to 80 lines with tests, about 48 of them production). The check is `DOCS/Workplans/Proposals/2.14j-SITE-CONTEXT-CHECK.md`.

#### 2.14n `preview-contract` static mutants — `[ci]`, tests only, parallel with the rest (from 2.10l)

- `preview-contract` has 5 files with module-level zod schemas. Stryker's `ignoreStatic: true` marks their static mutants `Ignored`, so the gate never judges them.
- Set `ignoreStatic: false` for the `preview-contract` triage, as done for `cms-contract` in 2.10l, then kill the survivors.
- **Done when:** the `preview-contract` mutation group judges static mutants, and its survivors are killed or justified, at or above the floor.
- **Result:** PR #66, merge `d2b61ad` (head `93ff453`). Closed (2026-11-21). `ignoreStatic: false` in `stryker.contract.config.mjs`, with tests in `envelope.test.ts`, `manifest.test.ts` and `bundle.test.ts`, and a one-character url test. Stryker, preview-contract (9 files): overall 91.49 -> 97.52; every file above 80. Survivors and the no-coverage mutant are judged, not killed: `envelope.ts:55`, `:51` (the `{}` error option, equivalent under Zod 4), `:78` (unreachable through the public API), `revision.ts:59`, `token.ts:59` (unreachable) and `token.ts:93` (equivalent). The reasons are in the PR body. The renderer's copy of the messages is not checked against this one; the note is in the `envelope.test.ts` header. The score is from the run at `e254473`; it was not rerun at `93ff453`.

#### 2.12d-1 Save right after a publish is refused — from 2.12d · `[build]`

- **Seen:** twice in the run (cms.log 03:33:45Z and 03:35:30Z), a save 0.6 to 1.8 s after `Build finished` answered "The preview node did not answer, so nothing was saved. Try again once it is ready." The log has the warn `the preview node did not check the save`. Nothing was lost, and a retry worked.
- **Likely cause (not confirmed):** Save is enabled again when the publish ends, while the preview node is still swapping onto the new bundle.
- **First step:** find the window in `bundle-lifecycle.ts` and the editor's status handling, and reproduce it in a test. This step can start alongside 2.10f; the task merges after 2.10f, and 2.10m-1 follows it (architect, 2026-11-20).
- **Done when:** a save after a publish either succeeds, or Save stays off until the preview node is ready.
- **Result:** PR #64, merge `67ef16b`. Closed (2026-11-21). Save is off while `GET /api/status` reports a node state other than `ready`, and the reason shows in the publish status line. The status poll reads every 1 s while a publish, a build or a node change runs, and every 5 s otherwise. All CI checks passed on the PR. Not run: Stryker and e2e were left to CI; 2.12d step 6 has not been rerun against the throwaway repo. A crash restart can leave Save on for up to 5 s, and the server refusal is the backstop.

#### 2.12d-2 Editor on a non-CMS origin shows nothing — from 2.12d · `[build]`

- **Seen:** on `http://127.0.0.1:4400/` the editor stays on "Waiting for the page...", the document list never loads, the preview pane shows a broken-page icon, and no log line explains it. The run guide says the editor reads but cannot save there.
- **Likely cause (not confirmed):** the preview trusts only `origins.cms` as the parent origin (`editorOrigins`, kept in 2.12a).
- **First step:** decide the intent: a visible message that names `origins.cms`, or reads that work with saves refused. Then fix the code or the run guide.
- **Done when:** opening the editor on the wrong origin says what to open instead, and a test covers it.
- **Result:** PR #65, merge `3300565` (commit `2cc8c2e`). Closed (2026-11-21). `GET /api/preview-url` answers `403 cross-origin` unless the request's `Host` is the host of `origins.cms`; the message names `origins.cms` and the address to open instead, and the editor shows it in the status line. Saves stay refused by the Origin check (2.14e). The cause was `frame-ancestors`, which allows only `origins.cms`. `RUN-CMS-SERVER.md` corrected. Tests: the editor refusal table and the route tests, 265 pass in four targeted files. Not run locally: an Astro build and e2e; all CI checks passed on the PR.

#### 2.12d-3 Cache the changeset size in the status — after 2.12d-1 · `[build]`, small

- **Why:** 2.12d-1 keeps every visible editor tab reading `GET /api/status` every 5 s while idle (1 s while a publish, build or node change runs). Each read runs `changedPaths()`, a `git diff --name-status` process, only to count `changesetSize`. That costs about 20 to 50 ms per read on Windows, mostly process start. It is cheap, but it is churn for a number that rarely changes.
- **Not the fix:** a longer idle interval. The 5 s idle poll catches a sync-code build only because the build runs about 8 s before the swap; a small site builds faster (architect, 2026-11-21). Stopping idle reads after a quiet period is also out: the idle page is the case the poll is for.
- **Fix:** `preview/status.ts` keeps the last `changesetSize` and recomputes it only after an event that can change it: a save, a publish (pushed or reset), or a sync that fetched new commits. Idle reads then serve it from memory, with no git process.
- **Done when:** a test shows repeated status reads with no event in between run `changedPaths()` once, and that each of the three events makes the next read recompute it.
- **Result:** PR #70, merged as `46c0c3a` (head `b13505f`, 2026-11-21). Checks passed on that head: fast gates, e2e and browser, CodeQL, osv-scanner, and mutation on changed files (overall 94.33, floor 75; every file at or above the per-file floor of 80: `status.ts` 97.37, `publish.ts` 97.20, `sync.ts` 95.89, `changes-routes.ts` 96.00, `run.ts` 88.79). Review fixes in `b13505f`: the `onCommit` expectation in `run.test.ts`, and the changeset invalidation moved to a `finally` in `sync.ts`, so a re-apply that throws after moving `cms/work` still invalidates. `guard.invalidate()` had the same placement: fixed in PR #81 (merge `154cebf`, head `b3e82d6`; mutation `sync.ts` 95.95), moved into the same `finally`, with a test that a re-apply that throws after moving `cms/work` still invalidates the guard. Done.

### Wave 14 (close)

**Order (architect, user-approved 2026-11-23).** (1) The docs update with the answers below goes to `main`. (2) The wave 13 close comes first: the user starts `mutation-full` on `main` at `154cebf`; when it is green, tag `wave-13-closed` and note here that the run also covers wave 12, which was never tagged. Wave 14 code starts only after that. (3) 2.14c, then 2.13a. 2.12c and 2.14a-4 are user tasks and wait for 2.14c.

**Wave 13 closed (2026-11-24).** Steps (1) and (2) are done: the docs went to `main`, and the `mutation-full` run on `28f61b9` is green (see section 1.4). 2.14c is merged (PR #86). 2.13c is done. Next: 2.13a.

#### 2.14c `schema.json` v2 for forms — first in the wave · `[build]` (A3)

Detail added 2026-11-23 (architect, approved by the user).

1. **Dates** export `{ "type": "string", "cms": "date" }`, with no `format` (a date or date-time input is phase 3's call). Dates are not stubbed, so the export uses the `override` hook of `z.toJSONSchema` on `def.type === 'date'`, which covers `z.date()` and `z.coerce.date()`. One test for each of the two forms.
2. **Discriminated unions:** only a `z.discriminatedUnion` node carries `cmsDiscriminator: '<key>'`; a plain `z.union` does not. A separate key keeps `cms` a string everywhere. Each branch already carries its constant value (`const`), which Zod emits and `walk.ts` reads.
3. **Optional, nullable and default** survive in nested fields and array items, with a test per case.
4. **UI hints** come from the site config (U8) and are optional:
   - The config key is `'<collection>.<path>': { label?, widget?, hidden? }`. At build time each hint is copied as `ui` onto the field node it targets; `collectionSchemaJson` does not change.
   - Paths are dot paths, and `[]` marks array items: `landing.blocks[].title`. A path through a union applies to every branch that has that field. Targeting a single branch is left to phase 3.
   - `widget` is a closed enum: `text | textarea | markdown | public-image`.
   - A hint whose path matches no field fails the build.
   - `sample-site.config.ts` gets two or three hints, so the fixture and the e2e tests cover them.
5. **Versioning:** `SCHEMA_VERSION = 2` lives in `preview-contract`, and `bundleJsonSchema` gets an optional `schemaVersion`, which the build writes. `cms-server` treats a bundle whose value is missing or different through the protocol-mismatch path (one rebuild, then an error), with its own status message. `PROTOCOL_VERSION` is not bumped (it also versions the postMessage protocol). An older CMS refusing such a bundle is fine; both ship from this repo. Update the `bundle.json` objects in the tests (for example `cms-server/test/helpers/save-context.ts`).
6. **Fixture:** regenerate only `schema.json` and `bundle.json` of `cms-server/test/fixtures/bundle/` from a fresh sample-site build; add no script. First check that `bundle.json` holds no hashes or ids tied to the old `documents.json` or `routes.json`; if it does, keep those values.
- **Node kinds** for the done-when test: `string, number, boolean, enum, date, image, reference, object, array, union, unknown`. A `z.record` or anything else the sample does not use classifies as `unknown`; no kind is added for it. The classifier is a test helper only; phase 3 owns the form model.
- **Done when:** `schema.json` and `bundle.json` of the fixture bundle are regenerated; a test walks every field of every editable sample document and finds a known node kind or an explicit `unknown`; `blog.date` exports the marker; changed files meet the floor.
- If the wave runs long, this task moves to the start of phase 3. No phase 2 row depends on it.
- **Result:** PR #86, merge `6e959b0` (head `7eecb49`). Closed (2026-11-24). `SCHEMA_VERSION = 2` in `preview-contract`; a bundle with no or another `schemaVersion` takes the protocol-mismatch path (one rebuild, then an error). Dates and nullable dates carry `cms: 'date'`; a `z.discriminatedUnion` carries `cmsDiscriminator`, a plain `z.union` does not. Sample hints: `blog.description` textarea, `blog.image` public-image, `landing.blocks[].title` label. The node-kind test (helper `schema-kinds.ts`) finds a known kind for every editable sample field; the four `data:` documents are the explicit `unknown`. Mutation on `3885fe3`, before the review fixes (not rerun): `json-schema.ts` 90.32, `integration.ts` 93.02; the `json-schema.ts` survivors are equivalent. CI on `7eecb49`: all 7 checks passed. Reviewer-11.18 approved at `ad1e050`; `7eecb49` only removes an export (knip). `ui-hints.ts` was 87.61 in CI, below 90. Raised after the merge by a follow-up PR (`task/2.14c-ui-hints-score`: the guards restructured and the tests added): 98.20 locally on `e1e16e9` (109 of 111 killed; the two survivors are equivalent).

#### 2.12c Final acceptance — after 2.12b, 2.14c · `[user]`

- Against a throwaway GitHub repo with no deploy attached, with `buildCheck: auto`: one save and one publish, plus a publish that triggers a build.
- Also, from the 2.10e split (2026-11-18): with `buildCheck: always`, a save during a publish (`409 publish-in-progress`) and a build that fails (`424`, nothing pushed).
- Also rerun 2.12d step 6 (a save right after a publish, fixed by 2.12d-1) in this run, not as a separate run.
- **Done when:** the user confirms it, and anything surprising is a task or a phase 3 entry.
- **Run guide:** `DOCS/Workplans/Proposals/2.12c-ACCEPTANCE-RUN.md` (setup, the two passes, the records).
- **Result:** run by the user on 2026-12-04 against `throwAwayRepoGH2b` (private, no deploy), on `main` at `4fe5b31`. Confirmed by the user the same day. Pass A (`auto`): the documents load; a non-body save built nothing; a publish; an MDX body change built a candidate first (`ok: true`, about 10 s) and was then published; a save about 3.7 s after a publish was accepted. Pass B (`always`): a publish with a build; a save during a publish answered `409 publish-in-progress` and wrote nothing; a broken MDX body answered `424 build-failed` with the MDX parse error as `firstError`, and `main` stayed unchanged; a publish after the failure succeeded; a save about 1.5 s after a publish was accepted (2.12d step 6); on `127.0.0.1` the editor says to open `origins.cms` and the server answers `403 cross-origin` to a save. Nothing blocks and nothing is wrong. One rough note: on `127.0.0.1`, a click on Save replaces that message with "Nothing to save". Notes: `C:\Users\aleja\DesignWork\2.12c-run\notes.md` (outside the repo). **Carried to phase 3 (2026-12-05):** the "Nothing to save" note on `127.0.0.1`, PHASE-3-DESIGN-PROPOSAL.md, section 12.

#### 2.13a Measurements — after 2.12b · `[build]`

- Measure publish latency under `never`, `auto` without a trigger, and `always`.
- Measure the swap time from a finished build to the new node serving. The re-apply time on the 200-post sample is 2.13a-1 (split out on 2026-11-24, architect: its harness is a task of its own).
- Measure the rss after a publish, to complete 2.13e.
- **Method (architect, approved by the user 2026-11-23):** a new script `scripts/measure-cms-publish.mjs`, merged through a PR. Sample-site, the real builder (not `--bundle`), a local bare remote, three runs each, mean and range. It measures publish latency under `never`, `auto` with no trigger, and `always`; the swap time from `Build finished` to the node reporting `ready`; and the rss after a publish. The 200-post re-apply uses the generator of `measure-listing-routes.mjs --posts=200`. Section 8 records that a local remote leaves out network time.
- **R8 budget (decision R8, option B; metric changed 2026-11-25 to commit charge):** `measure:cms-memory` fails when commit charge grows more than 30 MB from save 10 to save 50, or is over 450 MB at save 50. Rss is printed for information only. The weekly Windows job runs it.
- **Done when:** section 8 has values, each with its date and method; the R8 budget is in `measure:cms-memory` and runs in a weekly job.
- **Result (2026-11-25):** done. PR #87 merged (`a02426a`, head `456d1c6`). Section 8 has the publish latency, rebuild and swap times for `never`, `auto` and `always` (runs 5 and 6 of `measure:cms-publish`), the commit charge of the publish runs, and the R8 memory runs (three runs of `measure:cms-memory`). Rss is for information only. The re-apply time moved to 2.13a-1 (PR #90, see below). The publish and memory scripts run by hand; the weekly memory job runs in CI. Open: H6, the second rebuild under `auto`, not reproduced in run 6.

#### 2.13a-1 Re-apply time on the 200-post sample — after 2.13a · `[build]`

- Split out of 2.13a on 2026-11-24 (architect): the harness builds a real bundle from a 200-post copy, seeds a remote, and times the re-apply step, which takes more than the hour the architect allowed for 2.13a.
- Method: a direct harness, not the poll loop. Generate 200 posts with the generator of `measure-listing-routes.mjs --posts=200`, make a few saves on `cms/work`, move `origin/main` forward with a developer push, then time `tx.reapply` under `locked('reapply')` (as `ops.test.ts` does). Three runs, mean and range.
- **Done when:** section 8 has the re-apply row with its date, method, runs and range.
- **Result (2026-11-25):** done. Section 8 has the re-apply row: mean 2.27 s over three runs of three rounds (rounds 2.12 to 2.60 s, n 9) on Windows, from `npm run measure:reapply` (`scripts/measure-cms-reapply.mjs`, by hand, not in CI). The branch `task/2.13a-1-reapply` is based on `task/2.13a-measure-publish` for the shared helpers (PR #87, not merged yet); its PR targets `main` once #87 is in.

#### 2.14a-4 Re-run the second site — after 2.14a-1 to 2.14a-3 · `[user]`

- Re-run the blog template through the editor UI: edit, save, publish, and at least one page other than `/`.
- Run the user's own Astro 7 site, `C:UsersalejaDesignWorkCMSProjectatrowindCMSTest` (path given 2026-11-21). Read-only look by the architect: the AstroWind template (`@arthelokyo/astrowind` 1.0.0-beta.66), Astro ^7.3.1, Tailwind v4 through `@tailwindcss/vite`, `output: 'static'`. `site` is set by its own integration (`vendor/integration`) from `src/config.yaml`, so it exercises 2.14a-1.
  - Expect many F1-class failures: the workspace very likely lacks tailwindcss, `@tailwindcss/vite`, `@tailwindcss/typography`, `astro-icon` with `@iconify-json/*`, `@astrojs/partytown`, `astro-compress`, `astro-seo`, the `astro-embed` packages, `unpic`, `limax`, `lodash.merge`, `reading-time`, `js-yaml` and `@astrojs/rss`. It is the real test for U3 option A. Record each missing package as a finding; do not add it.
  - It has custom remark and rehype plugins (`src/utils/frontmatter`), and its content collections use glob loaders with deep optional metadata schemas: a check for 2.14c.
  - **It is a test repo, made for this run** (user, 2026-11-21): run it as a normal working repo. Point the CMS at its GitHub remote (`git@github.com:alejandromesias/atrowindCMSTest.git`, branch `main`); saves and publishes go to it like a real site. Auth is the machine's SSH key (run guide, section 3). The CMS works in its own clone under `.cms/`, not in `C:UsersalejaDesignWorkCMSProjectatrowindCMSTest`, so after a publish the user's folder is behind origin: say so in the Result; the user pulls when they want.
- Its new findings update the table in `DOCS/Workplans/Proposals/2.14a-SECOND-SITE.md`.
- **Run guide:** `DOCS/Workplans/Proposals/2.14a-4-SECOND-SITE-RUN.md` (setup, the two parts, the `documents.json` failure check, the records).
- **Done when:** the user confirms the run and the table is updated, and the run has checked, on a real built site, a layout that reads `Astro.site` (2.14a-1) and a build that fails without `documents.json` (2.14a-2). Neither was verified on a real site. Also: AstroWind's `schema.json` classifies with no unexpected `unknown` (the 2.14c node kinds); anything it finds becomes a follow-up task (architect, 2026-11-23).
- **Result (2026-12-04 and 2026-12-05, `main` at `3dcd5af`, Node 26.12.1; notes in the run folder `C:\Users\aleja\DesignWork\2.14a-4-run\notes.md`, 9 findings):**
  - **Blog template (Part 1): passed.** The first build failed on `@astrojs/rss` (class (a), expected); after `npm install --no-save @astrojs/rss` every step passed: pages other than `/` list their documents, `Astro.site` renders (2.14a-1 verified on a real site), a title edit saves and shows in the preview, a `.md` publish pushes one commit with no candidate build under `auto`, an `.mdx` publish builds a candidate first and then pushes. A build that cannot write `documents.json` fails (2.14a-2 verified on a real site). The reason is only in the build log (finding 2).
  - **AstroWind (Part 2): builds, cannot be edited.** 2.1 to 2.5 and 2.9 ran; 2.6 to 2.8 (edit, MDX plugins, publish) could not, because the editor lists no document on any page (finding 8). 16 packages were missing (list in the notes and in `RUN-CMS-SERVER.md` section 7); each was installed with `--no-save` and all together, because every `npm install --no-save` prunes the earlier ones (finding 6). `schema.json` has one collection (`post`), no `unknown` kinds and no error: the 2.14c check passes. The user's folder is behind origin only if a publish happened; none did on AstroWind.
  - **Fixed during the run:** finding 5, the build child ran in the renderer's folder, so a site that reads `src/config.yaml` by a relative path failed (PR #98, merged); finding 7, the editor threw on a looping CSS animation (PR #99, merged; needed a rebuild to show, because the bridge is bundled into the site's build).
  - **Open, each is a task or a phase 3 entry:**
    - **Finding 8, blocks.** A site that caches content in module state (AstroWind's `src/utils/blog.ts`, `let _posts`) is read once; later renders read nothing, so the editor lists no document and an edit would not reach the page. Confirmed with three direct renders: render 1 lists 7 posts, renders 2 and 3 list none. Needs a decision (fresh module state per render, or reload the node on a save); phase 3 design, tracked as **2.15a**.
    - **Finding 3, wrong.** The Restore, Reload and Keep mine rows always show, because `.actions { display: flex }` (`editor.css:107`) beats the `hidden` attribute. Fix: `[hidden] { display: none !important; }` and a test; task **2.15b** `[build]`.
    - **Finding 2, rough.** The server log and `/api/status` carry no reason for a failed build; only `.cms/<site>/logs/<bundle>.log` does. Task **2.15c** `[build]`: put the first error line of the build log in both.
    - **Finding 9, rough.** The first editor load after a start can show a 401 from the gate and "Waiting for the page...". Not proven to be a start-up race; task **2.15d** `[build]` to reproduce it and make the editor wait for the node.
    - **Finding 4, rough.** `content-import-rewrite` warns on `collect.js` in every build. It names an Astro-internal file; to check whether it matters. Phase 3 watch item.
    - **Finding 1, expected** (class (a)) and **finding 6** (npm behavior): documented in the quick start. Option B (U3) is what removes them.
    - **Run guide:** done 2026-12-05 (docs only, see 2.15): the repo setup comes first, and the `--no-save` installs must repeat the full list.

#### 2.15 Follow-ups from 2.14a-4 — before the phase 2 close · `[build]`

From the findings of the second-site run (`Proposals/2.14a-SECOND-SITE.md`, "Re-run, 2026-12-04").

- **2.15a, finding 8 (module state in site code), `[user]` decision:** not built in phase 2. It is the first decision of the phase 3 design (`Designs/PHASE-3-DESIGN-PROPOSAL.md`, section 10). Evidence: three direct renders listed 7, 0 and 0 documents.
- **2.15b, finding 3 (hidden rows), `[build]`:** done. PR #100, merged as `afa4f14`; review fixes in `e9c7fea`.
- **2.15c, finding 2 (build reason), `[build]`:** done. PR #101, merged as `ef488de`; review fixes in `7e04f86`. A failed build's reason is in `/api/status` and in the `Build finished` log line.
- **2.15d, finding 9 (401 on the first load), `[build]`:** not reproduced. Carried into phase 3 as a housekeeping item (checklist item 5); its first step is the reproduction. The quick start says to reload.
- **Docs, done 2026-12-05:** the run guide's repo setup comes first, and its `--no-save` note says to repeat the full list. Finding 4 (the `content-import-rewrite` warning on `collect.js`) is a phase 3 watch item, carried in PHASE-3-DESIGN-PROPOSAL.md, section 12.

Done when: 2.15b and 2.15c are merged, and 2.15a and 2.15d are carried by name into the phase 3 design.

#### 2.13b Documents — after 2.12b

- **`CMS-SERVER.md`:** diagrams, the routes and error tables generated from 2.14d, the git model, the build triggers, the 2.10e state table, and the YAML codec's known limit.
- **A quick start** grown from the run guide. It includes the compatibility list from 2.14a, the browser and OS line from 2.14e and 2.14g, and the decision of U3.
- **Other updates:**
  - PREVIEW-RENDER-SERVER.md: front server, bundle layout including `bundle.json` and `images.json`, removed routes, `editorOrigins` gone;
  - both READMEs;
  - SYSTEM-DESIGN: phase table, section 7, the decisions of U3 to U6;
  - PHASE-2-DESIGN 5.9;
  - the README map, which names this file as the live plan and WORKPLAN-PHASE-2.md as the log.
- **Done when:** a reader can go from `DOCS/README.md` to every phase 2 document, and no document contradicts the code.
- **Result (2026-12-04, docs on `main`: `8b9811f`, `5b0594d`):** the docs part is done; the renderer README is a pull request (it is outside `DOCS/`), and the quick start's compatibility list waits for 2.14a-4.
  - **`DOCS/CMS-SERVER.md` (new):** the processes, the code layout, start-up and the preview node, the bundle files, saves and codecs (with the YAML limit), media, the git model, the publish phases, the state table and the invariants of 2.10e (checked against `sync/publish.ts`), the build triggers and the build check, the routes, and the error table. The error table's codes, statuses and fields come from `errorTable` in `cms-contract` through a one-line `node -e` snippet printed in the document; the "when" column is written by hand. No test keeps the table in step with the package, so a new code must be added to the document by hand.
  - **Quick start:** `Guidelines/RUN-CMS-SERVER.md` (title and intro, the config-inside-the-workspace rule, the `state.json` entry, section 7 "What a site must satisfy today" with U3, section 8 "Browsers and systems"). Items 3, 5 and 10 of the 2.14a list drop out as the verdict said; items 8 and 9 moved to `CMS-SERVER.md`. The 2.14a record stays unchanged.
  - **Updated:** `PREVIEW-RENDER-SERVER.md` (front server and gate, the bundle files with `site`, `GET /__preview/config`, editor origins as runtime config, the file tree, the limits that are gone); `SYSTEM-DESIGN.md` (phase documents table, section 7, the memory note, D23 for U3, D24 for U6, U4 and U5 in section 12); `PHASE-2-DESIGN.md` 5.9 (`409 publish-in-progress`, `409 remote-moved`, a pointer to the generated tables); `DOCS/README.md` (the map, the current phase, how to run `cms-server`); `QUALITY-TOOLING.md` (the browser harness and `PREVIEW_EDITOR_ORIGINS`).
  - **Not done here:** `preview-render-server/README.md` (outside `DOCS/`, so a pull request: the manifests, the front server, `GET /__preview/config`); I read "both READMEs" as that file and `DOCS/README.md`, and left `sample-site/README.md` (the template's own) alone. 2.14h (split the phase 2 plan) is not part of this task. The quick start's list of missing packages is refreshed after 2.14a-4.
  - **Checked:** `editorOrigins` (gone from the site config, kept as `PREVIEW_EDITOR_ORIGINS` and `GET /__preview/config`), the "bundle runs `node entry.mjs`" claim (none left), the publish row of 5.9, and every command and file named in the new text. Not a line-by-line audit of every document: the "no document contradicts the code" half of the done-when holds for what was read.

#### 2.13c Quality floors — decision U7

- The coverage floors and the Stryker thresholds are decided. Only the per-package question is left.
- **Done when:** U7 is answered, and CI-PIPELINE.md and QUALITY-TOOLING.md say what was decided.
- **Result:** done 2026-11-24, docs only, straight to `main` (no PR). U7 answered: one pooled threshold (`break` 75 on the Stryker run, per-file 80 on the changed files), no per-package gate. QUALITY-TOOLING.md (Stryker floor) and CI-PIPELINE.md (judgement) say so.

## 7. Phase close checklist

Phase 2 is closed when all of these hold:

1. Every row of section 1.1 is green in `npm run check -- --e2e` (2.12b).
2. The user has confirmed 2.12d and 2.12c.
3. Section 8 has every value.
4. Decisions U1 to U8 are answered and logged in SYSTEM-DESIGN section 11 or 12, or in this file.
5. The housekeeping items are closed or carried by name into the phase 3 plan. H1, H2, H3b, H7 and H11 are done. H3 (the minimatch waiver, revisit by 2027-02-15) and H5, H6, H8, H9 and H10 are carried to phase 3, with the 2.12c note, 2.15d and finding 4 (PHASE-3-DESIGN-PROPOSAL.md, section 12).
6. `mutation-full` is green on the closing commit with no file under 80, and the commit is tagged `wave-14-closed` and `phase-2-closed`.
7. The phase 3 design is opened from PHASE-3-DESIGN-PROPOSAL.md, with the phase 3 decisions asked.
   *Moved 2026-12-05 (user): the phase 3 design is opened at the start of phase 3, not as part of the phase 2 close. Not done.*

**Close claim (the user accepted it on 2026-12-05, on the Architect's advice):** the MVP editor works on real sites that do not cache content in module state. It does not work yet on sites that do (AstroWind, finding 8, 2.15a); the quick start says so, and phase 3 decides it first.

**Status (2026-12-05):** item 6 is done. `wave-14-closed` is on `7a2e607`, the commit that run `47525276266` covered, and `phase-2-closed` is on `684f65b`. Item 7 is moved to the start of phase 3 (see the note under item 7). Phase 2 is closed.

## 8. Measurements

| | Value | Date, method |
|---|---|---|
| `cms-server` rss at rest, and after a session of saves (2.13e) | rss 128.0 MB at rest (127.4 to 128.8), 157.1 MB after 50 saves (156.5 to 157.9); private 73.7 MB and 102.4 MB | 2026-11-17, `npm run measure:cms-memory`: sample-site bundle with `--bundle`, a local bare repo, three runs, mean and range. Rss is the working set, private is the OS private working set. The R8 budget moved to commit charge on 2026-11-25; these rss values are the 2026-11-17 record |
| `cms-server` commit charge under the R8 budget (2.13e, 2026-11-25) | commit charge 320.7 MB after 10 saves (311.2 to 333.1), 340.3 MB after 50 saves (331.5 to 352.7). Growth from save 10 to save 50: 19.6 MB (18.7 to 20.4) against the 30 MB limit; the 450 MB ceiling at save 50 is passed (352.7 MB highest). rss for information: 157.5 MB after 50 saves (156.7 to 158.6) | 2026-11-25, `npm run measure:cms-memory`, three runs, mean and range. Commit charge is `PrivateMemorySize64` of the cms-server process (Windows), read from outside it |
| `cms-server` commit charge after publishes (2.13a) | highest commit charge per mode: never 351.1 MB, auto 331.5 MB (run 6; run 5 gave 328.0 MB), always 351.2 MB. Commit charge is the value, as the R8 metric (changed 2026-11-25). The R8 budget is set for the 50-save scenario, not for publishes, so this row is not compared with it. Rss is a note only: run 5 read 133 to 146 MB and run 6 read 30 to 52 MB with the same code, so rss is not stable on Windows. The 55 to 60 MB readings of runs 3 and 4 are not recorded as values | 2026-11-24 and 2026-11-25: runs 5 and 6 of `scripts/measure-cms-publish.mjs`, one cms-server per mode, commit charge and rss read once after each publish settled, three publishes per mode. At the start, run 5 had 12 CPUs, 32% busy and 5.1 GB free; run 6 (auto alone) 7% busy and 2.4 GB free |
| Publish latency (the POST `/api/publish` response): `buildCheck` `never`, `auto`, `always` | never 1.92 s (1.59 to 2.45), auto 1.93 s (1.92 to 1.94) in run 5 and 1.83 s (1.70 to 2.00) in run 6, always 19.7 s (17.6 to 22.4). Under `always` the response waits for the candidate build (mean 15.7 s, 14.0 to 18.4 s), then 2.4 to 2.6 s from `Build finished` to the response. Under `never` and `auto` the response does not wait for the rebuild that follows it. All nine publishes settled, and no ask was left without a finished build | 2026-11-24, run 5 of `scripts/measure-cms-publish.mjs`: real builder, sample-site, a local bare remote, three rounds per mode, each after the previous publish settled. Mean and range. A local remote leaves out network time. Runs 3 and 4 are not recorded (run 3 came from an intermediate working copy; run 4 overlapped a memory run) |
| Rebuild after a publish (`never`, `auto`): build time | never 18.3 s (16.9 to 19.3), auto 16.3 s (16.1 to 16.6) in run 5, and 13.6 s (12.7 to 14.6) in run 6 (auto alone; at its start 7% busy and 2.4 GB free, against 32% busy and 5.1 GB free in run 5). Under `always` no rebuild follows an adopted candidate; a rebuild follows only a candidate that is not adopted. Under `auto`, round 2 of run 5 logged a second rebuild, asked 1.6 s after the publish's own build finished; the figures are the own build, and the second one is counted as a later rebuild. Run 6 (3 rounds) had no later rebuild, so the cause is still not known. Earlier runs gave 11.1 s (run 3) and 23.3 s (run 4) for `never`, so the spread across runs is wider than the gap between modes: not comparable across runs until a quiet run | 2026-11-24, runs 5 and 6: from the publish's own `A build was asked for` to its `Build finished` |
| Swap, `Build finished` to the node serving the new bundle: rebuild after a publish, and candidate adopted under `always` | rebuild: never 4.1 s (2.2 to 5.8), auto 2.5 s (2.1 to 3.0) in run 5 and 2.8 s (1.8 to 4.6) in run 6. candidate (`always`): 2.6 s (2.5 to 2.7). Under `always` the node starts on the candidate about 0.5 s after `Build finished` and is ready on it about 2.5 to 2.7 s after, so the response comes at about the same moment | 2026-11-24, run 5: the first `/api/status` sample with the node `ready` on that bundle, polled every 25 ms |
| Re-apply time, 200-post sample (2.13a-1) | mean 2.27 s over three runs (run means 2.26, 2.41 and 2.15 s; rounds 2.12 to 2.60 s, n 9): `tx.reapply` on a site of 200 generated posts, after three saves and one developer commit before each round. Each round checks that the fetch reports a re-apply | 2026-11-25, `npm run measure:reapply`, three separate runs of three rounds each: the real builder on a copy of sample-site with 200 posts, a local bare remote, `ensureRepo`, `locked('reapply')` timed as `ops.test.ts` does. Windows. A local remote leaves out network time |

## 9. Moved out of phase 2

| Item | To |
|---|---|
| Reserve `base` in the render envelope (2.14k, A8) | Phase 3, with the protocol bump of step 3.7 |
| Building option B of U3 (the integration installed into the site) | Phase 4 |
| The backup ref for saves (U5, A9) | Phase 4, if U5 is yes |
| Origin-tip build at the first start-up (2.10f optional, from 2.9c-B) | Phase 4 list, SYSTEM-DESIGN section 12 |
| Preview fidelity: priming and script widgets (A4, D6) | Phase 3 step 3.2 |
| Document identity across upstream renames (A18) | Phase 3 backlog |
| Saves accepted during a publish build, re-applied onto the candidate after the push (2.10e design 1) | Phase 4 or 5, with several editors or server drafts. The seam is `sync/publish-gate.ts`; SYSTEM-DESIGN section 4, "Publish and saves" |
| D2's plugin setting, and the restricted MDX renderer | Phase 3 proposal, decision 1 |
| The actor seam (2.14j check, part b): one middleware sets `actor` as a constant from `git.author`, and save and publish take the author from it, with no behaviour change. Estimate 60 to 80 lines with tests (about 48 production). The check is `DOCS/Workplans/Proposals/2.14j-SITE-CONTEXT-CHECK.md` | Phase 3 |
| Backlog from 2.14j: the parsed bundle is cached in four stores, with no single owner | Phase 3 backlog |
| Backlog from 2.14j: the module-level `queues` Map in `media/metadata.ts:42`, keyed by file path (no collision today) | Phase 3 backlog |
| 2.14e item 4, the same-site cookie spike (`[user]`, never run): check whether `cms.avc.localhost` and `preview.avc.localhost` carry a `SameSite=Lax` preview cookie, in Firefox on Windows and in Safari on a real Mac if one is available | Phase 4, next to the cookie item in SYSTEM-DESIGN section 12 ("Verify the preview gate cookie in Safari and Firefox"). Only the same-site setup needs it, which is not part of the MVP |
