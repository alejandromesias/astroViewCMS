# Check `site:deps` on your AstroWind repo

This is the user step of task 3.8b. It proves one thing: that `npm run site:deps` installs the packages AstroWind needs, in one command. It does not prove that AstroWind is editable (see [What this does not cover](#what-this-does-not-cover)).

## Before you start

1. Work in the CMS repo, on `main`, up to date. `git status --short` shows nothing.
2. `npm ci` has run. (It also resets anything an earlier `site:deps` installed.)
3. `npm run doctor` runs. The two `*.localhost` lines may warn on this machine; that is designed.
4. Your AstroWind repo is on disk, and its folder holds a `package.json`. Note the folder's path.

## Run it

From the CMS repo root, through npm:

```
npm run site:deps -- <path to your AstroWind folder>
```

For example, on Windows: `npm run site:deps -- C:\path\to\astrowind`. A relative path is read from the CMS repo root. Do not run `node scripts/site-deps.ts` directly: the command then cannot find npm and stops.

## What you should see

1. One line: `Installing N package(s) the workspace lacks, in one npm install --no-save: name@range, ...`. N counts only the packages the workspace lacks. The 2.14a-4 spike needed 16 (`@astrojs/rss`, `@astrojs/partytown`, `@astro-community/astro-embed-twitter`, `-vimeo`, `-youtube`, `astro-icon`, `astro-seo`, `astro-compress`, `@iconify-json/flat-color-icons`, `@iconify-json/tabler`, `limax`, `lodash.merge`, `unpic`, `js-yaml`, `reading-time`, `tailwind-merge`). Your count may differ with AstroWind's current `package.json`.
2. npm's own output, as one install.
3. `Installed N package(s). npm ci removes them: run this command again after an npm ci.` The exit code is 0.

Then run the same command again. This time it must say `All M packages of <folder> resolve from the workspace. Nothing to install.` and exit 0. That is the proof that the first run installed everything.

Last, `git status --short` in the CMS repo must still show nothing: `--no-save` leaves `package.json` and `package-lock.json` alone.

## If it stops

| Message | Meaning and next step |
| --- | --- |
| `Usage: npm run site:deps -- <site folder>` | No folder given. Add the path. |
| `No package.json in <folder>.` | Wrong folder. Point at the folder that holds AstroWind's `package.json`. |
| `<file> is not valid JSON.` or `... is not an object.` / `... is not a string.` | The site's `package.json` is malformed. Send the message. |
| `These packages name a local path, which npm would resolve from the repo root: ...` | A dependency uses `file:`, `link:`, `workspace:` or a path. Nothing was installed. This is a known limit; send the list. |
| `npm install failed with exit code N. Read the lines above.` | npm failed. Send the lines above it. |
| `Run this command through npm: ...` | You ran it without `npm run`. Use the command above. |

## Send back

Paste into the thread:

- the full output of the first run (the lines above), and the exit code;
- the output of the second run;
- the output of `git status --short` (expected: empty);
- the AstroWind commit or version you used.

I record them as the 3.8b result.

## What this does not cover

- **Editing AstroWind.** AstroWind's `src/utils/blog.ts` keeps its posts in module state, so only the first render reads the collection and the editor lists no document on any page (spike 2.14a-4, finding 8; RUN-CMS-SERVER.md section 7). Expect this if you start the CMS on AstroWind. It is a known issue for the alpha.
- **A preview config for AstroWind.** The repo has `preview-render-server/sites/sample-site.config.ts` only. Starting the CMS on your own site needs your own `cms.config.ts` (`remote`, `site`, `previewSiteConfig`; see RUN-CMS-SERVER.md section 2) and a preview config that names files your site has. That is a separate step and not part of the 3.8b done-when.
- **Cleanup.** `npm ci` removes what `site:deps` installed. Run `site:deps` again after any `npm ci`, and do not run other `npm install` commands in between: each `--no-save` install removes the earlier ones.
