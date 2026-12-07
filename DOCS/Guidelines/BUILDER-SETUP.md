# Builder setup

Read this first if you are a subagent (builder) started by the Lead. The brief gives you the task; this file gives you the environment and the rules for being blocked.

## 1. Your checkout

- You work in a worktree of your own. `node_modules` is shared with the main checkout through junctions, so it may be missing or wrong in a worktree the host made.
- If `node_modules` is missing, run `npm run worktree -- link <your folder> --replace` (about a minute, no network). On Windows PowerShell use `npm.cmd` instead of `npm`: `npm` starts `npm.ps1`, which the execution policy blocks. Never run `npm install` or `npm ci` in a worktree: it prunes the links. A task that changes a dependency is the Lead's call (`--own-install`, `DOCS/README.md` section 6).
- The branch you are asked to push may be checked out in another worktree. Then work from a detached HEAD and push with `git push origin HEAD:<branch>`.

## 2. Building and running the sample site

- Run scripts from the repo root with `node` (Node 26 or later).
- The sample build (`startPreviewServer('sites/sample-site.config.ts')`, or `npm run build` in a site) reads Astro's user config outside the repo, which the sandbox blocks. Ask for permission to run it outside the sandbox on the first call. Do not try it inside first.
- Browser checks use Chrome at `C:/Program Files/Google/Chrome/Application/chrome.exe`, or the path in `CHROME_PATH`, with Playwright (`chromium.launch({ executablePath })`, headless).
- The PowerShell profile prints a `Set-PSReadLineOption` error on every command. Ignore it.
- A working example: `scripts/spikes/3.2a/step1-static-proof.mjs` on `spike/3.2a-step1` (build, serve, drive Chrome, print numbers).

## 3. When you are blocked

- Try one fix. If the same step still fails, stop and report: the command, the error line, and what you already tried. Do not spend the run on setup.
- Deliver the first part of the task before you try the second. A partial result that is committed and pushed beats a full plan that is not.
- Never report a check as passed that you did not run. Say "not run" and why.
- Do not edit docs, quality config or production code unless the brief says so.
