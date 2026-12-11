# Quick start: run cms-server against a GitHub repo

First time on this repo? Start with the [QUICKSTART.md](../../QUICKSTART.md) (`npm run demo`, one command). This guide is the reference behind it.

How to start `cms-server` on a site repo, from the config to the first save and publish, and what a site must satisfy to work. Written with WORKPLAN 2.11d and grown into the quick start in 2.13b. Each statement is checked against `cms-server/src/config/schema.ts`, `run.ts`, `log.ts`, `git/exec.ts` and `sync/build-check.ts`. How the server works inside is in [CMS-SERVER.md](../CMS-SERVER.md).

## 1. Prepare

- Node 26 (`.node-version`), then `npm ci` at the repo root.
- Create `cms.config.ts` at the repo root (gitignored). Start from `cms.config.example.ts`.
- The config file must sit inside the workspace (the repo root does). The clone of the site is made under the config's folder, and `astro` must resolve from there: a config outside the workspace stops the start with `dependencies-missing`.
- Build the editor first: `npm run build -w cms-editor`, or start with the root `npm start`, which builds it. `npm start -w cms-server` and `dev:remote` do not, and refuse to start without `cms-editor/dist/`.
- Run `npm run doctor` to check the machine before the first start: Node version, git, the two `*.localhost` names, the two ports, the config's place, the remote, and the site's packages. Each failed check prints its fix.

## 2. The config (`cms.config.ts`)

The file's default export is the config. Unknown keys are an error, so a typo fails at start.

| Field | Required | Default | Meaning |
| --- | --- | --- | --- |
| `site` | yes | | Lower-case letters, digits and hyphens. It names the folder `.cms/<site>/`. |
| `remote` | yes | | The repo URL, for example `https://github.com/OWNER/REPO.git` or `git@github.com:OWNER/REPO.git`. |
| `branch` | no | `main` | The branch the CMS reads from and publishes to (`origin/<branch>`). |
| `siteDir` | no | `.` | The site's folder inside the repo. A relative path. |
| `previewSiteConfig` | yes | | The preview's site config, relative to the config file's folder (for example `preview-render-server/sites/sample-site.config.ts`). |
| `origins.cms`, `origins.preview` | yes | | Each an `http` or `https` origin with an explicit port (for example `http://cms.localhost:4400` and `http://preview.localhost:4401`). They must differ, and should use two host names: cookies ignore the port, so one host shares them (start-up warns). |
| `publish.buildCheck` | no | `auto` | `always`, `auto` or `never`. See section 5. |
| `media.folder` | no | `src/assets/uploads` | Where uploaded images go, inside the site. |
| `syncIntervalSeconds` | no | `60` | Seconds between syncs with the remote, while an editor session is open (a session lasts five minutes). At most 299. |
| `collections` | no | `{}` | Per collection: `{ newEntryFormat?: "json" \| "md" \| "mdx" \| "yaml" }`. |
| `git.author` | no | `astroViewCMS <cms@localhost>` | The commit identity, in the form `Name <email>`. |

## 3. Git access

The server runs git without prompts (`GIT_TERMINAL_PROMPT=0`, `GCM_INTERACTIVE=never`, an empty `GIT_ASKPASS`). Sign-in must already work on the machine:

- **HTTPS:** the credential helper (for example Git Credential Manager) must already hold a token for the remote. Check first with `git ls-remote <remote>`. If it asks for a password, fix the helper before you start.
- **SSH:** the key must be loaded in the SSH agent with no passphrase prompt. The server uses `ssh -o BatchMode=yes`, unless `GIT_SSH_COMMAND` is set in the environment. Check with `ssh -T git@github.com` (or your host).

The account must be able to push to the branch. For a GitHub remote, a failed sign-in is reported as: `Git could not sign in to <remote>. Check the machine's git credential helper or SSH key.`

## 4. Start

- From the repo root: `npm start -w cms-server`. The start script runs `node src/main.ts ../cms.config.ts` in `cms-server`.
- Or from `cms-server`: `npm start`.
- Another config file: `node src/main.ts <path-to-config>` in `cms-server`. Do not add `-- ../cms.config.ts` to `npm start`: the config would be given twice, and the start refuses the second argument.
- `--bundle <folder>` serves a bundle that is already built. The builder is then off, and no build follows a save or publish.

Open the editor at exactly `origins.cms` (for example `http://cms.localhost:4400/`). The preview frames only `origins.cms`, so the editor opened on `127.0.0.1` or `localhost` shows a message that names `origins.cms` and does not open the preview; the document list stays empty there. Saves are refused too: writes carry the page's `Origin`, and the server refuses one that is not `origins.cms` (2.14e). Add `?page=/some/path` to choose the page the preview shows.

Secrets: `PREVIEW_TOKEN_SECRET` and `PREVIEW_INTERNAL_SECRET` (64 hex digits each) come from the environment when set. Otherwise they are created once in `.cms/<site>/secrets.json`, so a restart keeps the sessions.

No GitHub account yet? `npm run dev:remote -w cms-server` makes a local bare remote and writes `cms.config.ts` for it. Then start as above.

## 5. `publish.buildCheck`

Before a publish pushes, it may build the candidate commit.

- `always`: builds every time.
- `never`: never builds before the push.
- `auto` (default): builds when the changeset needs it: an MDX body changed, a build-time field changed, a schema refinement threw, or code changed upstream. A changeset the check cannot judge (a failed sync, a broken file, a document that cannot be read) also builds. Otherwise nothing is built.

## 6. Logs and state

- **Log:** one JSON line per event. `info` goes to stdout, `warn` and `error` to stderr. There is no log file: redirect the output if you want one (for example `npm start > cms.log 2>&1`).
- **Build logs:** `.cms/<site>/logs/<bundleId>.log`, one per build.
- **Why a build failed:** `/api/status` (`build.error`) and the `Build finished` line of the log name the first error. The full output is in the build log above.
- **`.cms/<site>/`:** in the folder of `cms.config.ts` (the repo root), gitignored.
  - `repo/`: the clone. Saves are commits on the `cms/work` branch here, not yet published.
  - `worktrees/`: the build worktrees.
  - `bundles/<bundleId>/`: the built sites (and `<bundleId>-regions/`, generated wrappers).
  - `state.json`: which bundle is served (`current`) and the last good one (`lastGood`).
  - `staging/`: uploaded images, until a save moves them into the site.
  - `media.json`: the image metadata cache.
  - `secrets.json`: the preview secrets, when they are not in the environment.

Deleting `.cms/<site>/` also deletes the unpublished saves on `cms/work`. Publish or copy them first.

## 7. What a site must satisfy today

From the second-site spike of 2.14a ([2.14a-SECOND-SITE.md](../Workplans/Proposals/2.14a-SECOND-SITE.md), a dated record), brought up to date after 2.14a-1 to 2.14a-3.

**How a site gets its packages (decision U3, 2026-11-23).** For the MVP the workspace provides them (option A). The CMS installs nothing: every package that the site imports (its Astro config, pages, layouts, components) must resolve from the workspace's `node_modules`, which today means what `sample-site`'s dependencies bring (the bigspring template). The build also uses the workspace's Astro, not the site's own pin; the spike saw a site pinned at 7.4.13 build on 7.4.12 with no error, and nothing compares the two. The target is option B, the preview integration installed into the site as a package, so that a site brings its own packages; it is built in phase 4.

Consequences of option A:

- **A site that imports a package the workspace lacks fails to build** (the first build fails and the log names the import). The official Astro blog template needs `@astrojs/rss`, which the workspace does not have. AstroWind (2.14a-4) needed 16 packages the workspace lacks: `@astrojs/rss`, `@astrojs/partytown`, `@astro-community/astro-embed-twitter`, `@astro-community/astro-embed-vimeo`, `@astro-community/astro-embed-youtube`, `astro-icon`, `astro-seo`, `astro-compress`, `@iconify-json/flat-color-icons`, `@iconify-json/tabler`, `limax`, `lodash.merge`, `unpic`, `js-yaml`, `reading-time` and `tailwind-merge`. To try a site before option B, run `npm run site:deps -- <site folder>` (WORKPLAN 3.8b): it installs, in **one** `npm install --no-save` command at the repo root, every package the site's package.json names and the workspace lacks. Each `--no-save` install removes the earlier ones, and `npm ci` resets the workspace.
- **A site that keeps content in module state is not editable yet.** AstroWind's `src/utils/blog.ts` loads the posts once and keeps them, so only the first render reads the collection; the editor then lists no document on any page (2.14a-4, finding 8). The blog template has no such cache. A site that reads its files by a relative path (`src/config.yaml`) works: the build runs in the site's folder (PR #98).
- The site's preview config lives inside the workspace (`previewSiteConfig`). Its `buildTimeFields` may name only files the site has, and its `readOnlyCollections` only collections the site has. A `buildTimeFields` file that does not exist fails the build with `documents.json not written: <cause>`.
- The site's content collections load through `astro:content` with glob (or file) loaders; Markdown and MDX documents both list in the editor.
- **`Astro.site`** reaches the render container from the site's Astro config (2.14a-1, recorded in `bundle.json`), so layouts that read it render. It has been tested with a fixture; the first real site that reads it is the 2.14a-4 run.
- A build that cannot write `documents.json` fails with the cause, and a restart rebuilds a bundle whose files are invalid (2.14a-2).
- The site's remote has the branch named in `branch` (`main` by default); see section 3 for credentials.
- Node: a template's `engines.node` must accept the workspace's Node (26).

### Known issues

- A 401 on the first editor load after a start: reload the page. Not reproduced yet (2.15d).

## 8. Browsers and systems

- **Browser:** the editor and its preview are tested in Chromium (the preview cookie, a partitioned `SameSite=None` cookie, was checked in Chromium 156). Firefox is untested. WebKit (a Playwright smoke on Windows) dropped the cookie in every variant, so Safari is expected not to show the preview until the phase 4 fallback (one registrable site for both origins). The same-site cookie spike (2.14e item 4) has not been run; it is a phase 4 item.
- **Systems:** developed and run on Windows 11 (Node 26). CI runs the main jobs on Linux, a weekly Windows job, and a weekly macOS smoke job that starts `cms-server` (2.14g).
- **Network:** the server binds to `127.0.0.1` and has no login before phase 4. Run it on a machine you trust, not on an open address.
