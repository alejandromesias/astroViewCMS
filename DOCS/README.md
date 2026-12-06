# astroViewCMS docs

Start here. This page maps the documents, says which one is the authority,
and holds the working rules and commands that apply to every phase.

## 1. Document map

```text
 Designs/SYSTEM-DESIGN.md ────── the authority: what we build and why, all phases,
   │                              decision log (D1 to D16), roadmap (section 9),
   │                              later-phase backlog (section 12)
   │
   ├─ Designs/PHASE-2-DESIGN.md   phase design (only where a phase needs one):
   │                              cms-server, single tenant: decisions, contracts, step 2.0
   ├─ Designs/PHASE-3-DESIGN.md            the real editor, as an MVP (approved 2026-12-05)
   ├─ Designs/PHASE-3-DESIGN-PROPOSAL.md   its proposal, superseded
   │
   └─ Workplans/ (steps and tasks, one per phase)
        WORKPLAN-PHASE-0-1.md     phases 0 and 1: closed 2026-10-31, kept as the record
        WORKPLAN-PHASE-3.md       phase 3: the live plan, waves 15 to 19 (approved 2026-12-05)
        WORKPLAN-PHASE-2-CLOSE.md phase 2: the plan for waves 11 to 14, closed
        WORKPLAN-PHASE-2.md       phase 2: the log of waves 1 to 10 (task bodies, Results; frozen)
        Proposals/                the audit's proposals, folded into the close plan

 How the code works today        PREVIEW-RENDER-SERVER.md (the renderer, the bridge, the front server, the bundle)
                                 CMS-SERVER.md (the processes, saves, git model, publish, build check, API)
 Start cms-server                Guidelines/RUN-CMS-SERVER.md (the quick start: config, git access, what a site must satisfy)
 Rules for code and tests        Guidelines/IMPLEMENTATION-RECOMMENDATIONS.md, Guidelines/TESTING-RECOMMENDATIONS.md
 Quality gates                   Guidelines/QUALITY-TOOLING.md (manual); Historic/QUALITY-TOOLING-PLAN.md (log)
 CI pipeline                     Guidelines/CI-PIPELINE.md (jobs, merge rules, mutation gate)
 Working notes and analysis      MODULE-GRAPH.md; Historic/MUTATION-WEAK-SPOTS.md; Guidelines/VISUAL-CHECKS-ON-SAMPLE-SITE.md
 Session handoffs                Handoffs/ (history; never edited afterwards)
```

**Which one wins.** SYSTEM-DESIGN.md over a phase design, a phase design over
its work plan. A disagreement is fixed in the lower document, or, if the
higher one is wrong, by a new decision in SYSTEM-DESIGN's log (ask the user
first).

**What goes where.**

| Kind of content | Document |
|---|---|
| A decision that holds across phases | SYSTEM-DESIGN.md section 11 (decision log) |
| The design of one phase: contracts, flows, its own decisions | `PHASE-<n>-DESIGN.md` |
| Steps, tasks, status, measurements of one phase | `WORKPLAN-PHASE-<n>.md` |
| Work decided for a later phase, and known issues to carry | SYSTEM-DESIGN.md section 12, until that phase gets its plan |
| Rules, environment notes, gotchas, commands for every phase | this file |

When a phase starts, its items move out of SYSTEM-DESIGN section 12 into its
design or plan, and section 12 keeps a one-line pointer.

**Current phase: 3, the editor as an MVP** (opened 2026-12-05: PHASE-3-DESIGN.md, WORKPLAN-PHASE-3.md). Phase 2 closed on 2026-12-05 (tag `phase-2-closed` on `684f65b`; WORKPLAN-PHASE-2-CLOSE.md section 7 is the record). Read SYSTEM-DESIGN.md (sections 1 to 6, 9, 11),
then PHASE-2-DESIGN.md, then WORKPLAN-PHASE-2-CLOSE.md (WORKPLAN-PHASE-2.md is the log). To see how the code works today, read
PREVIEW-RENDER-SERVER.md and CMS-SERVER.md. Phase 3 work starts from PHASE-3-DESIGN.md and WORKPLAN-PHASE-3.md. Older code comments say
"WORKPLAN task 1.x": those tasks are in WORKPLAN-PHASE-0-1.md.

The research that led here (Tina, AstroAdmin, Sveltia, Sitepins) is in the
parent folder: `../../HANDOFF.md`, `../../*-SYSTEM-OVERVIEW.md`, and the
`tinacms/`, `astroadmin/` and `sveltia-cms/` checkouts, which are reference
only.

## 2. Working rules

- **Thread roles (2026-12-05).** A thread whose name contains Lead, Architect or
  Reviewer follows its role file in [Roles/](Roles/): `Lead.md`, `Architect.md`,
  `Reviewer.md`. They say what each role does and how the three hand work to each other.
- **Ask before committing to `main`.** Finish, summarize, ask. The user reviews
  changes before they land in `main`'s history. The exception is a commit the user
  names in the same message. On a task branch an agent commits and pushes on its
  own (2026-11-07), so the pull request is where the user reviews.
  **Docs policy (2026-11-09):** a change that touches only files under `DOCS/` is
  committed and pushed straight to `main`, with no pull request and no ask per
  commit, when it records work or decisions the user asked for. (Until 2026-11-09
  the user had to name each such commit.) A change with any file outside `DOCS/`
  goes through a pull request. The admin bypass of the ruleset makes the push land;
  GitHub prints "Bypassed rule violations", which is expected. The
  `.githooks/pre-push` hook refuses a push to `main` that changes anything outside
  `DOCS/`. It works only with `core.hooksPath` set to `.githooks`, and `--no-verify`
  is not allowed. Changes to the exception itself (this rule, the hook) go through
  a pull request.
- **One branch per task, one worktree per branch.** A task lives on
  `task/<id>-<slug>`, cut from `main`, in its own worktree (section 6). Push the
  branch and open a pull request: CI runs `fast`, `e2e` and `mutation-diff`
  (see [CI-PIPELINE.md](Guidelines/CI-PIPELINE.md)); `fast` and `e2e` block the merge, `mutation-diff`
  must be finished and read before hand-over (CI-PIPELINE.md section 2, "Mutation check rules"). To check a pushed branch that
  has no pull request yet, run the `mutation-branch` workflow by hand (CI-PIPELINE.md,
  section 1). Merge into `main` with a
  merge commit once `fast` and `e2e` are green and `mutation-diff` was read. For now the user merges the pull
  request; agents report when it is green and leave it open. (Revisit this rule
  to let agents merge.) A wave is a milestone, not a branch: it
  is closed when `mutation-full` is green, and tagged `wave-<n>-closed`. Start that
  run by hand when the last pull request of the wave is merged
  (`gh workflow run mutation-full.yml`); do not wait for the nightly, which skips a
  night when nothing outside `DOCS/` changed.
- **Push rarely (since 2026-11-11).** Each push to a pull request branch runs all
  three checks again (4 to 9 minutes). Run the targeted tests locally first; push
  when the task is reviewable, then only to fix a red check or answer a review
  comment, with every known fix in one push. Aim for 2 or 3 pushes per pull
  request. Do not poll a run in progress; read the result once it is due, and wait
  for it only after the last push. Details: CI-PIPELINE.md, "How often to push".
- **Watch the pipeline.** After a push, read `fast`, `e2e` and `mutation-diff`
  with `gh pr checks` or `gh run list`, and fix failures on the branch. Kill or
  classify Stryker survivors. A task is not handed over while a check is red or
  pending, `mutation-diff` included. An agent commits to its task branch, pushes it and opens the pull
  request on its own; it never pushes code to `main` directly (docs-only changes follow
  the docs policy above).
- **Stryker runs in CI.** A task does not wait on a local Stryker run. A local
  run is the exception (CI-PIPELINE.md section 4) and goes through
  `scripts/stryker-run.mjs`, never `npx stryker run`.
- **Follow the design's units.** If a function outside rendering or DOM
  swapping is keyed by a region (or "island"), it's in the wrong place. See
  "When to think in regions, and when not" in SYSTEM-DESIGN.md.
- **The preview node never writes to the site** and holds no credentials.
- **TypeScript, no build step:** Node runs `.ts` by stripping types
  (`erasableSyntaxOnly`: no `enum`, no `namespace`; imports use `.ts`).
  Vite compiles what goes into the build. `tsc` only type-checks.
- **One test file per source file** (`*.test.ts` next to it), Vitest. Glue
  with top-level side effects (`build.ts`, `start.ts`) is
  covered end-to-end and left out of the coverage floors.
- **Real Astro in tests:** render real `.astro` fixtures through the Container
  API (`getViteConfig`), no mocked renderer. Pass dependencies in (`win`,
  `fetch`) instead of module mocking.
- **Comments:** brief but thorough, on every function and route.
- **Docs:** plain-text diagrams, concise system-level explanations. The user
  prefers step-by-step "how it works" overviews.
- **Keep the sample site free of CMS config.** Everything CMS-specific lives
  in `preview-render-server/sites/<site>.config.ts`.
- **The sample site is a realistic stand-in, not the spec** (reworded
  2026-10-31). The floor: for every pattern in the sample, the CMS never
  breaks or silently corrupts the site. Each part previews and saves
  correctly, or is read-only or simplified, with a documented limit. Full
  support goes to patterns common across Astro sites, not to what one
  template happens to do. Grow the sample with common patterns it lacks,
  rather than shaping the CMS around its quirks. Prefer adding complexity
  to the sample over simplifying it.

## 3. Environment notes (Windows 11, Node 26, 16 GB RAM)

- **Astro 7 detects AI agents** and backgrounds `astro` commands. From an
  agent, unset the markers:

  ```sh
  env -u AI_AGENT -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u CLAUDE_CODE_CHILD_SESSION -u CLAUDE_AGENT_SDK_VERSION <cmd>
  ```

  The end-to-end setup already does this for its child processes. A person
  in a terminal doesn't need it.
- **Memory is tight,** often under 1 GB free. Measure **private memory**,
  not working set, because Windows trims the latter. Avoid parallel installs
  and builds.
- **npm installs are slow here:** bigspring took 8.5 minutes and 564 MB of
  `node_modules` standalone.
- **npm 11 blocks install scripts** unless approved
  (`npm install-scripts approve <pkg>`). No Corepack; for pnpm use
  `npx --yes pnpm@<version>`.
- **`localhost` resolves to IPv6** for servers started without
  `HOST=127.0.0.1`. Use matching hosts when polling.
- **Python 3.12 is installed** as `py` and `python` (`C:\Python312`).
  `python3` is the Microsoft Store placeholder and fails, so don't use it.
  Prefer Node for project scripts, since the project is Node-only.
- **Heredocs in the agent's Bash tool can lose backslashes.** Write files
  that contain them with the file-writing tool.
- **Chrome DevTools automation has hung before.** Ask the user to check UIs
  in their own browser.

## 4. Gotchas already hit

- **The build folder must be inside the workspace.** Prerendering and the
  built server resolve packages from `node_modules`. A build in the OS temp
  folder fails.
- **A relative `outDir` resolves against the site root,** not the render
  server. `site-config.ts` makes every path absolute.
- **The virtual module exists only during a build.** Unit tests alias it to a
  fillable double (`test/fixtures/virtual-preview-islands.ts`).
- **Swapped-in HTML doesn't re-run component `<script>`s,** and the container
  writes dev-only script references that the route strips.
- **Under happy-dom, `URL` is the DOM's,** which `node:fs` rejects. Use paths.
- **`experimental_AstroContainer` can change in any Astro release.** Tina has
  the same exposure.
- **`resolveId` never sees `astro:content`** (Astro resolves it first). The
  overlay works with a `transform` hook, `enforce: 'post'`, that rewrites the
  import in modules under the site's `src/`.
- **Bigspring's `astro-auto-import@0.5.1`** declares peers only up to Astro 6.
  pnpm ignores that; npm needs `--legacy-peer-deps`. It works with Astro 7 in
  practice (the template builds).

## 5. Running things

```sh
cd astroViewCMS && npm install      # once: workspace install
cd preview-render-server
npm run build:sample   # preview build of sample-site (--dev adds /__dev/memory; ~10 s warm)
npm run start:sample   # http://localhost:4401, no gate (PREVIEW_INSECURE=1): local only
npm run typecheck
npm test               # unit tests
npm run coverage       # unit tests + coverage report, with floors
npm run test:e2e       # builds into .build/e2e-*, real server, HTTP checks and budgets
npm run test:browser   # Chromium browser tests (the iframe, the bridge, hydration)
```

To run the CMS itself (the editor, saves, publish, the preview node as a child
process), start `cms-server` from the repo root with `npm start -w cms-server`,
after writing `cms.config.ts` (copy `cms.config.example.ts`; the config and
git access are in [RUN-CMS-SERVER.md](Guidelines/RUN-CMS-SERVER.md)). The editor
opens at the `origins.cms` of that config, for example `http://cms.localhost:4400/`.
`npm run dev:remote -w cms-server` makes a local bare remote for a first try.

From the repo root, `npm run check` runs every quality gate (`-- --e2e` adds
the end-to-end and browser suites, `-- --all` adds Stryker; timings in
[QUALITY-TOOLING.md](Guidelines/QUALITY-TOOLING.md)). `npm run graph` draws the module
graph, `npm run measure:memory` and `npm run measure:listing -- --posts=N`
repeat the measurements of WORKPLAN-PHASE-0-1.md section 10. `npm run build`
and `npm start` in `preview-render-server` build and serve `sample-site`.

From an agent, prefix build and test commands with the `env -u …` line from
section 3.

## 6. Worktrees

One task, one branch `task/<id>-<slug>`, one worktree (WORKPLAN-PHASE-2 section
2). The main checkout stays on `main`. Worktrees live in `..\avc-wt\<id>`,
next to the repo, and share the packages of the main `node_modules` through
junctions (WORKPLAN 2.1n).

```sh
npm run worktree -- new 2.6b delete-guard          # branch from main, worktree, shared node_modules
npm run worktree -- new 2.6b delete-guard --own-install   # for a task that changes package.json or the lockfile
npm run worktree -- link [<dir>] [--replace]        # refresh the links; --replace rebuilds the folder's own node_modules
npm run worktree -- remove <dir> [--force]          # unlink, then git worktree remove; keeps the branch
```

- **Do not install inside a shared worktree.** `npm install` stops at the
  guard. `npm ci` is not stopped, and neither npm command touches main's
  packages (they prune the worktree's links only). After an install, run
  `link --replace` to share packages again.
- **A dependency change gets `--own-install`.** `link` refuses when a worktree's
  dependencies differ from main's. Merge main into the branch first, if main
  changed them after the branch was cut.
- **Remove a worktree with `remove`,** not with `git worktree remove` by hand:
  `remove` unlinks the packages first.
- **CI.** What runs on GitHub, what blocks a merge and how to read it:
  [CI-PIPELINE.md](Guidelines/CI-PIPELINE.md).
