// Browser (WORKPLAN 3.4a, PHASE-3-DESIGN 5.2 to 5.4). Chromium opens the shell at /editor/ on cms.localhost, opens a document of
// the page in the form and edits it: a text field (a scalar widget) and a list, which is the json fallback. Each edit reaches
// the preview on preview.localhost, and the draft stays when the frame goes on to another page. The texts are the English
// ones of cms-editor/src/strings/en.ts; this test does not import cms-editor (a cms-server test never does).
import {
  type Browser,
  type BrowserContext,
  chromium,
  type Frame,
  type Page,
} from 'playwright';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { withRig } from './rig.ts';

const BUNDLE = inject('bundleDir');
const POST = 'blog/blog-1';
const TITLE = 'Edited in the form';
const TAG = 'a tag from the fallback';

let browser: Browser | undefined;

beforeAll(async () => {
  browser = await chromium.launch({ headless: true });
}, 120_000);

afterAll(async () => {
  await browser?.close();
});

function browserOf(): Browser {
  if (browser === undefined) throw new Error('Chromium did not start');
  return browser;
}

/** The frame on the preview origin, whatever its path is now. */
function frameOf(page: Page, previewOrigin: string): Frame {
  const frame = page
    .frames()
    .find((item) => item.url().startsWith(previewOrigin));
  if (frame === undefined) throw new Error('no preview frame');
  return frame;
}

/** The status line of the footer whose text matches (its `ok` level). */
function statusLine(page: Page, text: string | RegExp) {
  return page.locator('footer p[data-level="ok"]').filter({ hasText: text });
}

/** Moves the frame to a page of the site, as a click inside it would: the frame keeps its preview cookie. */
async function goTo(
  page: Page,
  previewOrigin: string,
  path: string,
): Promise<void> {
  await frameOf(page, previewOrigin).evaluate((next) => {
    location.assign(next);
  }, path);
}

/** The control (input, text area or select) of the form's field whose label starts with `label`. */
function fieldOf(page: Page, label: RegExp) {
  return page
    .locator('section.form .field')
    .filter({ has: page.locator('.label', { hasText: label }) })
    .locator('input, textarea, select')
    .first();
}

describe('the form of the open document at /editor/ on the CMS origin', () => {
  it('edits a text field and a list (the json fallback), and each edit reaches the preview', async () => {
    await withRig(BUNDLE, async ({ cmsOrigin, previewOrigin }) => {
      const context: BrowserContext = await browserOf().newContext();
      try {
        const page = await context.newPage();
        await page.goto(`${cmsOrigin}/editor/`);
        await statusLine(page, /^Rendered \/ in /).waitFor();

        // The frame goes to the post, and the editor opens the post's form from the side panel.
        await goTo(page, previewOrigin, '/blog/blog-1');
        await statusLine(page, /^Rendered \/blog\/blog-1 in /).waitFor();
        await page
          .locator('aside li', { hasText: POST })
          .getByRole('button')
          .click();
        await page.getByRole('heading', { name: `Editing ${POST}` }).waitFor();

        // A text edit: the title is a one-line field, and the post shows the new title in the frame.
        await fieldOf(page, /^Title/).fill(TITLE);
        await frameOf(page, previewOrigin)
          .getByText(TITLE)
          .first()
          .waitFor({ timeout: 30_000 });

        // The frame goes on to the blog and back to the post: the draft is still there, since each page gets the drafts.
        await goTo(page, previewOrigin, '/blog');
        await statusLine(page, /^Rendered \/blog in /).waitFor();
        await goTo(page, previewOrigin, '/blog/blog-1');
        await statusLine(page, /^Rendered \/blog\/blog-1 in /).waitFor();
        await frameOf(page, previewOrigin)
          .getByText(TITLE)
          .first()
          .waitFor({ timeout: 30_000 });

        // A fallback edit: the tags are a list, edited as json in its own text area. The post shows its tags.
        await fieldOf(page, /^Tags/).fill(JSON.stringify([TAG]));
        await frameOf(page, previewOrigin)
          .getByText(TAG)
          .first()
          .waitFor({ timeout: 30_000 });
        // The text area keeps the text that was typed: it is not rewritten while it is edited.
        expect(await fieldOf(page, /^Tags/).inputValue()).toBe(
          JSON.stringify([TAG]),
        );
      } finally {
        await context.close();
      }
    });
  }, 180_000);
});
