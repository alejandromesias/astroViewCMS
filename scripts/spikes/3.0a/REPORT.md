# Spike 3.0a: render isolation by worker threads

Throwaway harness and measurements, not production code, nothing merged. Branch `spike/3.0a-render-isolation`.
Raw numbers: `results/*.json` (one file per measurement, with the environment); the HTML pairs of item 4 are not
committed (`results/html/` is ignored; `compare-html.mjs` regenerates the comparison from a run).

## Result

**Outcome 2, "Correct, slow".** A fresh worker gives every render fresh module state on both sites (AstroWind lists 7, 7, 7
where a shared node lists 7, 0, 0) and everything runs in a worker (container, sharp, overlay, content shim, islands).
The worker's _module load_ is cheap (0.1 to 0.3 s), but the _first render_ in a fresh worker is not: 1.6 to 2.2 s on
sample-site and 2.5 to 4.9 s on AstroWind, so one render under `fresh` takes 2 to 5 s. Memory is under 300 MB (150 and
217 MB), so it is not outcome 3.

**Recommendation: `auto` as the default mode (D26).** `auto` correctly flags AstroWind and does not flag sample-site, so
stateless sites keep the 20 ms renders of `shared` and only stateful sites pay for `fresh`. `fresh` costs a keystroke-to-preview of about
3 s median / 4.5 s p95 on sample-site's `landing/long` and about 4.6 to 6.5 s median / 6 to 8 s p95 on AstroWind (one render per 2 to 4 s, 60+ of the 67 edits superseded),
so its budget is "seconds, not milliseconds": set it at **5 s median and 8 s p95 for the editor to accept as a `fresh` result on a site like
AstroWind**, and show a "rendering..." state. The measured spare worker (module only) does **not** hide the cost, because the cost is the first
render, not the load (item 6). A spare that also calls `POST /__preview/warm` (the markdown renderer warm-up, which carries no site state) cuts the
first render of a fresh worker from 1.6 to 4.9 s down to 0.1 to 0.4 s, and is the thing to build into the pool: the typing trace then needs about
0.3 s per render but the warm spare takes 1 to 3 s to become ready, so the pool should keep two spares and warm them one at a time (see "Surprising", the crash).

## Environment

Node v26.12.1, Windows 11 Home 10.0.26200, x64, Intel i7-1355U (12 logical CPUs), 16,108 MB RAM, 2.8 to 3.2 GB free at the
start of the runs (run to run variation of up to 2x in the timings below: the machine was under memory pressure and other work). Astro 7.4.x,
`@astrojs/node` middleware mode, as the preview node builds it. sharp 0.35.6. AstroWind is `atrowindCMSTest` at `3b8f2ff` (a copy, untouched original),
built with the workspace's Astro plus `--no-save` installs (list under "Commands").

## What the harness does

`render-core.mjs` loads `<build>/server/entry.mjs` exactly as `start.ts` does (`ASTRO_NODE_AUTOSTART=disabled`, middleware mode), puts the same
`serveStatic` in front of the adapter's `handler` on a loopback port, and renders through `POST /__preview/render?path=...` (the real route:
overlay, content shim, container). The main thread and the worker (`worker.mjs`) use that same module, so "shared node" and "worker" run the same code path. A worker either
gets a job in `workerData` (use-once: load, render, exit: `fresh`), or posts `ready` and answers `render` messages (a spare, or a shared worker).
The worker inherits the process `cwd` (AstroWind reads `src/config.yaml` from `process.cwd()`).

## Measurements

Each timing is three runs, mean (min to max), in ms. "docs" is the `documents` list of the render response.

| #   | What                                                                                         | sample-site (`/`)                                  | AstroWind (`/`)                                                 |
| --- | -------------------------------------------------------------------------------------------- | -------------------------------------------------- | --------------------------------------------------------------- |
| 1   | Render in a use-once worker, returns HTML and docs, exits                                    | works, 5 docs                                      | works, 7 docs                                                   |
| 2a  | **Cold**: `new Worker` to first answer                                                       | **2,199** (1,915 to 2,534)                         | **4,060** (2,657 to 5,171)                                      |
| 2a  | of which module load (import + server up)                                                    | 211 (119 to 287)                                   | 196 (148 to 245)                                                |
| 2a  | of which the first render                                                                    | 1,934 (1,639 to 2,167)                             | 3,796 (2,467 to 4,900)                                          |
| 2b  | **Spare** that already loaded the module: request to answer                                  | **1,611** (1,185 to 1,907)                         | **4,180** (2,408 to 5,208)                                      |
| 2b  | spare's `ready` time                                                                         | 198 (140 to 257)                                   | 259 (162 to 357)                                                |
| 2b  | the spare's _second_ render                                                                  | 19 (14 to 23)                                      | 30 (16 to 41)                                                   |
| 2b' | Spare that also ran `POST /__preview/warm` (not asked, see below): request to answer         | 151 (96 to 187)                                    | 310 (204 to 373)                                                |
| 2b' | the warm-up itself, in the spare                                                             | 828, 831, 1,640                                    | 2,033, 2,696, 2,794                                             |
| 2c  | Commit charge, baseline of the harness node                                                  | 26.9 MB                                            | 26.7 MB                                                         |
| 2c  | + one worker, module loaded                                                                  | **+47** (46.7, 46.8, 47.3)                         | **+42** (42.3, 42.5, 42.9)                                      |
| 2c  | + one worker, after its first render                                                         | **+150** (149.8, 147.6, 151.0)                     | **+217** (217.3, 217.4, 217.5)                                  |
| 2c  | + a second worker (loaded, the spare) on top                                                 | +40 (38.9 to 39.8)                                 | +33 (32.1 to 34.6)                                              |
| 2c  | after both workers exit, commit above baseline                                               | +126 (back 23 MB of 150)                           | +180 (back 36 MB of 217)                                        |
| 2c  | churn: ten use-once workers in a row, commit after each exit                                 | 137 to 142 MB, flat                                | 193 to 204 MB, flat                                             |
| 2c+ | **`fresh`** node commit: no worker / at rest (one spare loaded) / after 50 renders of `/`    | 27 / 74 / **185 MB** (+112 over rest)              | 27 / 69 / **258 MB** (+188 over rest)                           |
| 2c+ | **`shared`** (one long-lived worker): no worker / at rest (loaded) / after 50 renders of `/` | 27 / 73 / **217 MB** (+143 over rest)              | 27 / 69 / **295 MB** (+226 over rest)                           |
| 2d  | **Shared main-thread node**: import                                                          | 132                                                | 147                                                             |
| 2d  | first render / later renders                                                                 | 980 / 6 to 16                                      | 3,155 / 17 to 55 (earlier run: 1,680)                           |
| 2d  | commit: baseline, after import, after 5 renders                                              | 27, 53, 159 MB                                     | 27, 52, 230 MB                                                  |
| 3   | Documents listed by three renders of `/` in three fresh workers                              | **5, 5, 5** (same lists)                           | **7, 7, 7** (same lists)                                        |
| 3   | Same, `/build-websites-with-ai` (AstroWind) / `/blog/blog-1` (sample)                        | 11, 11, 11                                         | **7, 7, 7**                                                     |
| 3   | The same renders in ONE shared worker                                                        | 5, 5, 5 and 11, 11, 11                             | **7, 0, 0** and **0, 0, 0**                                     |
| 3   | Overlay changing a post title: in the HTML from a fresh worker                               | yes (`blog/blog-1`)                                | yes (`post/build-websites-with-ai`), absent without the overlay |
| 5   | `auto` check, home twice in one shared worker                                                | 5, 5: **not flagged**                              | 7, 0: **flagged**                                               |
| 5   | A blog route twice in one worker (alone)                                                     | `/blog/blog-1` 11, 11; `/blog` 14, 14: not flagged | `/build-websites-with-ai` 7, 0 and `/blog` 7, 0: flagged        |
| 5   | Home twice, then the blog route twice in the same worker                                     | 11, 11: not flagged                                | **0, 0: not flagged**                                           |

Item 3 evidence that the staleness is the module state: a shared main-thread node also gives **7, 0, 0** on AstroWind (and 0 for the blog routes rendered after
it), and the shared-mode typing trace never shows the last title (`lastRenderHasFinalTitle: false`), while every fresh-worker trace does.

### Item 4: feasibility (`results/*.feas.json`, `compare-html.txt`)

All six renders per site return 200 in main, in a shared worker and in a fresh worker. The container, `astro:assets`, the overlay (a title change), the content shim
(`getCollection` through the overlay, 5 to 18 docs per page), React/MDX islands (`landing/home-v2`, 18 docs) and a 44-block page (`landing/long`) all render in a worker.
`sharp`: the `/_image` URL found in each home page (`...noor-haddad...png?w=24&f=webp` on sample-site, `hero-image...w=1024&f=webp&fit=cover` on AstroWind) answered `200 image/webp`
with **byte-identical** output in the node and in a worker (190 B and 69,450 B).

HTML comparison, node against worker, same sequence of renders: **identical** on 8 of 12 pages, and on the other 4 only the sites' own random ids differ:
`astro-swiper-<random>` and `data-uniqueclass` (sample-site `/`, `landing/home-v2`, `landing/long`), `faq-<random>` (AstroWind `/homes/mobile-app`). The same differences
appear between two renders in the **same** node (baseline, `*.baseline.json`: 3, 3, 15 and 5 differing chunks), and after masking those ids the difference is 0 on every page.
The one real difference, AstroWind `/build-websites-with-ai` with the overlay, is the bug itself: the shared node renders the cached old title (0 docs), the fresh worker renders the draft (7 docs).

### Item 6: the typing trace (`results/*.trace.*.json`)

An edit every 150 ms for 10 s: 67 edits (t = 0 to 9,900 ms), the same title sequence `Spike edit <n>` in every run, one page (sample-site `/landing/long`,
the page of PHASE-3-DESIGN section 8; AstroWind `/build-websites-with-ai`). Newest wins per page (one render running, one waiting; 55 to 63 edits superseded),
one spare loaded before the trace starts and replaced as soon as it is taken. Keystroke-to-preview of edit _i_ = time of the first completed render with edit index >= _i_, minus the edit's time.
"No ready worker" = a render that started while the spare was still loading.

| Run                                                            | Renders run | Found no ready worker | Keystroke to preview median / p95 (ms)                | Render mean (ms)                           |
| -------------------------------------------------------------- | ----------- | --------------------- | ----------------------------------------------------- | ------------------------------------------ |
| sample-site `fresh`, one spare (3 runs: median 2,567 to 3,324) | 6 to 8      | **0** of 6 to 8       | **3,273 / 4,451** (runs: 2.6 to 3.3 s / 3.6 to 4.8 s) | 1,610 to 2,080                             |
| sample-site `fresh`, three spares                              | 7           | 0                     | 2,975 / 4,128                                         | 1,818                                      |
| sample-site `fresh`, one **warm** spare                        | 8           | 7 of 8                | 2,960 / 3,988                                         | 238                                        |
| sample-site `fresh`, two **warm** spares                       | 12          | 5 of 12               | **1,518 / 2,267**                                     | 299 (crashed in 4 of 6 repeats, see below) |
| sample-site `shared` worker (one, long-lived)                  | 62          | n/a                   | **24 / 582**                                          | 38                                         |
| AstroWind `fresh`, one spare (3 runs: median 4.5 to 6.5 s)     | 4 to 5      | **0** of 4 to 5       | **6,451 / 8,256** (runs: 4.5 to 6.5 s / 6.0 to 8.3 s) | 2,830 to 3,970                             |
| AstroWind `fresh`, one **warm** spare                          | 5           | 4 of 5                | 5,005 / 6,949                                         | 395                                        |
| AstroWind `shared` worker                                      | 46          | n/a                   | 12 / 2,924 (and **the last title never appears**)     | 83                                         |

Reading: plain `fresh` is limited by the render time of a fresh worker (1.6 to 4 s under load), not by the spare: the spare (0.2 s load) is always ready, so the number of
"no ready worker" renders is 0 and the keystroke-to-preview is about one render time plus up to one more (a waiting edit has to wait for the running render). A warm spare makes the render
fast (0.2 to 0.6 s) but takes 1 to 3 s to get ready, so then most renders find no ready worker; two warm spares halve the keystroke time on sample-site.
The phase 1 budgets (60 / 100 ms) hold only for `shared`: median 24 ms on sample-site, but p95 0.6 s (AstroWind 2.9 s) because the first render after a worker starts costs 1 to 3 s.

Lead's add-on (commit charge, `rss50`, one run each): `shared` ends higher than `fresh` (217 vs 185 MB, 295 vs 258 MB) because one worker keeps what 50 renders allocate, while
`fresh` returns most of each worker's memory; neither grows without bound (`fresh` plateaus, see the churn row). On AstroWind `shared` listed 7 documents on the first render and 0 on the last, `fresh` 7 on both.
Reproduce: `node scripts/spikes/3.0a/harness.mjs rss50 <site> <fresh|shared>`.

## Outcome (PHASE-3-DESIGN 6.3)

| Outcome                                                     | Evidence                                                                                                                                    | Holds?  |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| 1 Clean (load under about 1.5 s, worker under about 150 MB) | worker first-render path 2.2 s / 4.1 s cold; AstroWind worker +217 MB                                                                       | no      |
| **2 Correct, slow (3 to 10 s)**                             | correct on both sites; cold 2.2 s (sample) and 4.1 s (AstroWind), 2.4 to 5.2 s range; first render is the cost, not the module load (0.2 s) | **yes** |
| 3 Correct, heavy (300 MB or more)                           | +150 and +217 MB per loaded and rendered worker, +42 to +47 MB loaded only                                                                  | no      |
| 4 Does not run in a worker                                  | container, sharp, overlay, shim, islands, `/_image` all run; HTML identical up to the sites' random ids                                     | no      |
| 5 Still stale                                               | fresh workers list 7, 7, 7                                                                                                                  | no      |
| 6 Breaks something else                                     | sample-site overlay and island pages render identically in a worker; AstroWind passes                                                       | no      |

## Surprising / to know before building 3.0d

1. **The cost is the first render, not the module load.** Importing the built entry takes 0.1 to 0.3 s. The first render in that worker then takes 1.6 to 4.9 s (page chunks, the Astro container,
   the markdown renderer on first use). A "spare worker loading the module" therefore does not remove the wait (spare answer 1.6 s / 4.2 s against cold 2.2 s / 4.1 s). Calling the existing
   `POST /__preview/warm` in the spare (it builds the markdown renderer and carries no site state: the AstroWind render after it still lists 7 documents, and a second render in the same warmed worker still shows the stale 0) brings the answer to 0.1 to 0.4 s.
   The warm-up takes 0.8 to 2.8 s itself, so the pool's spare should include it, and the pool design must count "ready" as loaded **and** warm.
2. **Native crash with concurrent warming workers.** `WARM=1 SPARES=2 node harness.mjs trace sample-site fresh` died with a segmentation fault (exit 139, the whole process) in 4 of 6 runs.
   One warm spare: 0 of 12; two or three spares without the warm-up: 0 of 2; three workers loading/warming/rendering at once with no worker exiting: 0 of 40 (`stress-one`). So the trigger is worker exit
   or load while another worker is warming (a native addon or WASM in the markdown renderer, not isolated per thread). A worker crash that is native takes the front server down with it,
   which the "an error in site code kills one worker, not the node" bonus of 6.2 does not cover. 3.0d must start with one warming worker at a time (or run the pool in a child process, where a crash is survivable) and the cause needs its own check.
3. **Commit charge does not come back.** After the workers exit, the process keeps +110 MB (sample-site) and +170 MB (AstroWind) of commit above its baseline, but it does not grow over ten use-once workers (plateau 137 to 142 and 193 to 204 MB), so it is a high-water mark, not a leak.
   A budget for the preview node under `fresh` is: base 27 MB + the plateau 110 to 175 MB + one live worker (150 to 220 MB) + the spare (40 MB loaded, more when warm: not measured).
4. **The shared node itself holds 132 and 203 MB after five renders** (first render +105 MB / +179 MB), so a use-once worker costs about the same commit as the shared node does, but only while it lives.
5. **`auto` works on both sites, and on AstroWind the home check alone is enough**, because the cache (`_posts`) is shared by all routes. Do not rely on the per-path run-time check for the _first_ render of a path
   after the cache is filled: it reads 0 documents (home, home, blog gives 7, 0, 0, 0) so there is no larger number to compare against, but by then the home check has already switched the site to `fresh`. A page that reads
   no collections at all (AstroWind `/about`, `/homes/mobile-app`: 0 and 0) can never flag a site.
6. **Shared mode never shows a draft on AstroWind**, even in a worker: the final title is absent from the last render in the trace (`lastRenderHasFinalTitle: false`).
7. **Setup facts** (the 2.14a-4 guide's findings, still true): AstroWind's own config reads `src/config.yaml` from `process.cwd()`, so both the build and the preview node (and thus the worker) must run with the site root as cwd; the out folder of a build must be
   inside the repo tree or its externals (`clsx`, ...) do not resolve; the workspace lacks 20 packages that need `npm install --no-save`, and `js-yaml` must be 4.x (5.x has no default export and breaks `astro.config`).
8. Timings vary up to 2x between runs on this machine (3 GB free of 16 GB). The medians above are the stable part; the three-run ranges are the honest spread.
9. The HTML is identical only up to ids the sites generate with `Math.random`. A test that compares preview HTML across renders must mask them (the harness regex is in `compare-html.mjs`).

## Reproduce

All commands from the repo root, in Git Bash, one process at a time. Prerequisites:

```
npm ci
# AstroWind: a copy of the user's repo, built with the workspace's Astro (list from the 2.14a-4 guide)
mkdir -p .cms/astrowind/repo && tar -C C:/Users/aleja/DesignWork/CMSProject/atrowindCMSTest --exclude=.git --exclude=node_modules --exclude=dist -cf - . | tar -C .cms/astrowind/repo -xf -
npm install --no-save @astro-community/astro-embed-twitter@0.5.11 @astro-community/astro-embed-vimeo@0.3.12 @astro-community/astro-embed-youtube@0.5.10 @astrojs/rss@4 @astrojs/partytown@2.1.7 astro-icon@1.1.5 astro-seo@1.2.0 limax@4.2.3 lodash.merge@4.6.2 unpic@4.2.2 @iconify-json/flat-color-icons @iconify-json/tabler @tailwindcss/typography @tailwindcss/vite tailwindcss astro-compress js-yaml@4 reading-time mdast-util-to-string@4 tailwind-merge
# build both sites into preview-render-server/.build/ (the out folder must be inside the repo)
(cd preview-render-server && node src/build.ts sites/sample-site.config.ts)
W=$(pwd -W)   # AstroWind must build with the site root as cwd
(cd .cms/astrowind/repo && node $W/preview-render-server/src/build.ts $W/scripts/spikes/3.0a/sites/astrowind.config.ts --out $W/preview-render-server/.build/astrowind)
```

Then everything (about 25 minutes), or one command at a time (`node scripts/spikes/3.0a/harness.mjs <command> <site> [arg]`, site = `sample-site` or `astrowind`):

```
bash scripts/spikes/3.0a/run-all.sh
```

| Item                              | Command                                                                                                                           |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 2d shared main-thread node, 7 0 0 | `node scripts/spikes/3.0a/harness.mjs main astrowind`                                                                             |
| 2a cold                           | `... cold <site>`                                                                                                                 |
| 2b spare                          | `... spare <site>` (and `... spare <site> warm`)                                                                                  |
| 2c commit charge                  | `... mem <site> 1`, `2`, `3` (a fresh node process each) and `... churn <site>`                                                   |
| 3 correctness, overlay            | `... correct <site>`                                                                                                              |
| 4 feasibility                     | `... feas <site>`, `... baseline <site>`, then `node scripts/spikes/3.0a/compare-html.mjs`                                        |
| 5 `auto` check                    | `... auto <site>`                                                                                                                 |
| 6 typing trace                    | `... trace <site> fresh`, `... trace <site> shared`, `WARM=1 ... trace <site> fresh`, `WARM=1 SPARES=2 ... trace <site> fresh`    |
| crash hunt                        | `WORKERS=3 ... stress-one sample-site <load\|warm\|render\|warm,render>`; `WARM=1 SPARES=2 ... trace sample-site fresh` in a loop |

The harness restores nothing in the workspace: run `npm ci` afterwards to drop the `--no-save` packages. `.cms/` and `preview-render-server/.build/` are gitignored.
