# Alpha walkthrough (task 3.9a, your part)

About 45 minutes. You do this on a clean clone, as a tester would. Write down anything odd as you go; each problem becomes a task. Do not fix anything during the run.

Records go outside the repo, for example `C:\Users\aleja\DesignWork\alpha-run\notes.md`. Use one line per finding: where, what you did, what you saw, what you expected.

## Part 1: clean clone and the demo (10 min)

1. In Git Bash, in a new empty folder:
   ```sh
   git clone git@github.com:alezias/AnangkeCMS.git
   cd AnangkeCMS
   node --version
   npm ci
   npm run demo
   ```
   `node --version` must say 26.x.
2. Wait for `Editor: http://cms.localhost:4400/`. The first start clones and builds the sample site and can take a few minutes; the status bar shows the build.
3. Open that address, exactly as printed, in Chrome, Edge or Brave.

**Expect:** the editor loads. A 401 on the very first load is a known issue; reload once.
**Note:** how long the first start took, and anything confusing in the terminal or the page.

## Part 2: edit, save, publish on the sample (15 min)

1. Pick a page in "Documents on this page". The middle frame shows it.
2. Change a text. **Expect:** the frame updates a moment later. Note how long, and whether typing feels slow on a long page (known issue: 300 to 560 ms).
3. Change a few other kinds of field if the page has them: a list (add, reorder, remove a row), a group, an image, a reference to another document, a date.
4. Press **Save**. **Expect:** the status bar counts your saved changes.
5. Press **Publish**. **Expect:** one commit. Check in a second terminal:
   ```sh
   git -C .dev/remote.git log --oneline -3
   ```
6. Make an invalid change (for example, clear a required field) and press **Save**. **Expect:** Save is refused and the reason shows next to the field.
7. Drafts: edit a document, do not save, reload the browser tab. **Expect:** the draft comes back. Press **Discard** on it. **Expect:** the draft is gone and the document is back to its saved text.
8. Images: set an image field to a path that does not exist. **Expect:** "file not found" next to the field.
9. If the preview does not change, press **Reload preview**.

## Part 3: report a problem (5 min)

1. Press **Report a problem** in the status bar. **Expect:** `avc-diagnostics.json` downloads.
2. Open it and read it. **Check:** no password, token or document text beyond an error's first line.
3. Do not submit the issue; just look at the form: `github.com/alezias/AnangkeCMS/issues/new/choose`.

Stop the demo with Ctrl+C when you are done with Parts 1 to 3.

## Part 4: your own site, AstroWind (15 min)

`site:deps` already passed on 2026-12-11 (29 packages, then "Nothing to install"). What this part adds: the editor on AstroWind. The setup is part 2 of `DOCS/Workplans/Proposals/2.14a-4-SECOND-SITE-RUN.md`: the preview config for the site, the CMS config with your repo, and the run steps. Use the new folder name `AnangkeCMS` where that guide says `astroViewCMS`, and the new remote for the CMS repo.

Remember two known limits: AstroWind keeps its posts in module state, so the document list may be empty, and there is no ready-made AstroWind preview config in the repo. If the editor starts and lists no documents, record that and stop; it is a known issue, not a new one.

If it does list documents:
1. Open a page and edit a field. **Expect:** the preview updates.
2. Add an image block and leave the image empty. **Expect:** the preview shows a placeholder, and **Save** refuses it with a message about the image (task 3.4f and 3.5d).
3. Save and publish a real change to your throwaway remote. **Expect:** one commit there.

## Part 5: wrap up

1. Send me `notes.md`, or paste the findings. I turn each one into a task (3.10a onward) or a line in the release notes.
2. Tell me whether you accept the alpha. If yes, I do the rest: close wave 17 (`mutation-full`, tag `wave-17-closed`), tag `v0.1.0-alpha.1` on the same commit and create the GitHub release from `DOCS/Releases/v0.1.0-alpha.1.md`.

## If something goes wrong

- **A port is in use:** `npm run demo` names it. Stop the other program, or the earlier demo.
- **The editor opens but shows no preview:** check you use Chrome, Edge or Brave, and the address is `cms.localhost`, not `localhost` or `127.0.0.1`.
- **`doctor` fails the remote check:** expected on your own site until `cms.config.ts` names a repository you can reach.
- **A build fails on a missing package:** run `npm run site:deps -- <site folder>` again, then restart.
