# Quick start

This runs the astroViewCMS editor on the sample site, on your machine, in one command. Then it shows how to use it on your own site, how to report a problem, and what is known to be missing.

The project is in an **alpha**: it runs, and it is missing things. Read [Known issues](#known-issues) before you judge it.

## 1. Prerequisites

- **Node 26** (see `.node-version`). Check with `node --version`.
- **git** on your PATH. Check with `git --version`.
- **A Chromium-based browser**: Chrome, Edge or Brave. See [Browsers](#browsers).
- **Ports 4400 and 4401 free.** `npm run demo` checks them and says which one is in use.

Developed on Windows 11. The main checks run on Linux in CI; a macOS smoke run is weekly.

## 2. Browsers

Use Chrome, Edge or Brave. The preview is a page inside the editor, and it works only in Chromium-based browsers for now.

- **Safari:** the preview does not show. The editor says so and offers a reload.
- **Firefox:** untested.

## 3. The one command

```sh
npm ci
npm run demo
```

`npm run demo` does, in order:

1. Runs `doctor`, which checks Node, git, the two `*.localhost` names, the two ports and the config. A failed check prints its fix; run the demo again after you apply it.
2. Makes a local bare git repository from `sample-site` in `.dev/remote.git`.
3. Writes `cms.config.ts` for that repository. An existing `cms.config.ts` is kept.
4. Builds the editor into `cms-editor/dist/`.
5. Starts the CMS and waits for the editor to answer. Then it prints the editor's address:

```
Editor: http://cms.localhost:4400/  (press Ctrl+C to stop the CMS)
```

Open that address in a Chromium-based browser. Open it exactly as printed: opened on `127.0.0.1` or `localhost`, the editor shows a message and no preview, and its saves are refused.

The CMS writes its log as JSON lines in the same terminal. The first start also clones the sample site and builds its preview, which can take a few minutes; the status bar shows the build while it runs. Press Ctrl+C to stop.

**A second run** reuses the remote, the config and the clone under `.cms/`, so it reaches the editor faster. If the first run is still going, stop it first: its ports are in use.

## 4. A five-minute tour

1. **Pick a page.** The left panel lists "Documents on this page". Choose one: the frame in the middle shows the page of the sample site.
2. **Edit a field.** The form on the right shows the fields of the document. Change a text. The frame updates a moment later.
3. **Save.** Press **Save**. The status bar counts your saved changes. Nothing has left your machine yet.
4. **Publish.** Press **Publish**. Your saved changes become one commit on the `main` branch of `.dev/remote.git`. Check it with `git -C .dev/remote.git log --oneline`.
5. **If the preview does not change**, press **Reload preview**. If the frame stays empty and the editor says the preview did not answer, your browser is probably not Chromium-based.

## 5. Your own site (experimental)

Your own site works only if the workspace has its packages. This is the first step that is not yet automatic.

- **Limits of `site:deps`.** It stops before installing anything when a package names a local folder or file (`file:`, `link:`, or a path), because npm would resolve it from the CMS root; move that package into the workspace yourself. It installs only the packages the workspace does not resolve by name, so a package that is present at another version is left as it is.
- **Config.** Copy `cms.config.example.ts` to `cms.config.ts` and set `remote` to your site's repository. The remote needs sign-in that already works on this machine (see RUN-CMS-SERVER.md, section 3).
- **Packages.** Run `npm run site:deps -- <site folder>`. It reads the site's `package.json` and installs, in one command, the packages the workspace lacks. The folder is relative to the repo root. `npm ci` removes what it installed, so run it again after an `npm ci`.
- **Check.** `npm run doctor` checks that the site's packages resolve, once the CMS has cloned the site.
- **Compatibility.** Not every site works. The list of what a site must satisfy is RUN-CMS-SERVER.md, section 7. A site that imports a package the workspace lacks fails its first build, and the log names the import.
- **Same site.** The editor and the preview must be on the same site: `cms.localhost` and `preview.localhost` as the demo uses, or two subdomains of one domain. The preview cookie and the image thumbnails are sent across the two origins, and a setup that puts them on different sites breaks both.
- **Render isolation.** A site's code never runs in the CMS process: preview rendering runs in a separate process. In `fresh` mode each render gets a new child process; in `shared` mode one child is reused between renders; `auto` picks between them. The mode is chosen per site, and the status bar shows the mode in use. See PHASE-3-DESIGN, section 6.

## 6. Known issues

- **Safari:** the preview does not show. Use Chrome, Edge or Brave.
- **Firefox:** untested.
- **First load:** a 401 on the first editor load after a start. Reload the page. Not reproduced yet.
- **Reload, not live patching:** the preview changes after **Reload preview**. The automatic reload mode is not in this alpha.
- **Typing on long pages:** on the development machine, typing latency was 301 to 563 ms at the 95th percentile, against a 250 ms budget.
- **Date-times** are shown in your local time zone.

If you hit something not on this list, report it (next section).

## 7. Report a problem

Press **Report a problem** in the status bar. The browser downloads `avc-diagnostics.json`. It holds the setup of this CMS (versions, operating system, the remote without its password, the state of the build and the sync) and the first line of each error. It is meant to hold no content and no secret, but an error's first line can still show some text, so read it before you share it.

Then open a new issue in this repository and choose **Problem report**. The form asks for what happened, the operating system and the browser, and the diagnostics file.

**Issues in this repository are public.** Read the downloaded file before you attach it, and remove anything you do not want to share.

## 8. License

- The project is licensed under the **Apache License 2.0** (`LICENSE`).
- The sample site in `sample-site/` keeps its own **MIT** license (`sample-site/LICENSE`).
