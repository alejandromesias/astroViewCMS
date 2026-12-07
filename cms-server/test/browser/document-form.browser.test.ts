// Browser (WORKPLAN 3.4a, PHASE-3-DESIGN 5.2 to 5.4). Chromium opens the shell at /editor/ on cms.localhost, opens a document of
// the page in the form and edits it: a text field (a scalar widget) and a list. Each edit reaches
// the preview on preview.localhost, and the draft stays when the frame goes on to another page. The texts are the English
// ones of cms-editor/src/strings/en.ts; this test does not import cms-editor (a cms-server test never does).
import {
  type Browser,
  type BrowserContext,
  chromium,
  type Frame,
  type Page,
} from 'playwright';
import { expect as browserExpect } from 'playwright/test';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { withRig } from './rig.ts';

const BUNDLE = inject('bundleDir');
const POST = 'blog/blog-1';
const TITLE = 'Edited in the form';
const TAG = 'a tag from the list';

let browser: Browser | undefined;

beforeAll(async () => {
  browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH ??
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
  });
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
  it('edits a text field and adds, moves and removes a list item', async () => {
    await withRig(BUNDLE, async ({ cmsOrigin, previewOrigin }) => {
      const context: BrowserContext = await browserOf().newContext();
      try {
        const page = await context.newPage();
        const pageErrors: string[] = [];
        page.on('pageerror', (error) => pageErrors.push(error.message));
        await page.goto(`${cmsOrigin}/editor/`);
        await statusLine(page, /^Rendered \/ in /).waitFor();

        // The frame goes to the post, and the editor opens the post's form from the side panel.
        await goTo(page, previewOrigin, '/blog/blog-1');
        await frameOf(page, previewOrigin).waitForURL('**/blog/blog-1');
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
        await frameOf(page, previewOrigin).waitForURL('**/blog/blog-1');
        await statusLine(page, /^Rendered \/blog\/blog-1 in /).waitFor();
        await frameOf(page, previewOrigin)
          .getByText(TITLE)
          .first()
          .waitFor({ timeout: 30_000 });

        const tags = page.getByRole('group', { name: 'Tags' });
        const inputs = tags.locator('input');
        await browserExpect(inputs).toHaveCount(2);
        const add = tags.getByRole('button', { name: 'Add item' });
        // The form is below the preview. Without this scroll, the click sent right after Playwright's own scroll was lost (5 of 5 runs); scroll first, then wait until the button is in view.
        await add.scrollIntoViewIfNeeded();
        await browserExpect(add).toBeInViewport();
        await add.click();
        await browserExpect(inputs).toHaveCount(3);
        await inputs.nth(2).fill(TAG);
        await frameOf(page, previewOrigin)
          .getByText(TAG)
          .first()
          .waitFor({ timeout: 30_000 });
        await tags.getByRole('button', { name: 'Move up' }).nth(2).click();
        expect(
          await inputs.evaluateAll((nodes) =>
            nodes.map((node) => (node as HTMLInputElement).value),
          ),
        ).toEqual(['photography', TAG, 'design']);
        await tags.getByRole('button', { name: 'Remove' }).nth(1).click();
        expect(
          await inputs.evaluateAll((nodes) =>
            nodes.map((node) => (node as HTMLInputElement).value),
          ),
        ).toEqual(['photography', 'design']);
        await frameOf(page, previewOrigin)
          .getByText(TAG)
          .first()
          .waitFor({ state: 'detached', timeout: 30_000 });
        await tags
          .getByRole('button', { name: 'Add item' })
          .evaluate((button) => {
            (button as HTMLButtonElement).click();
            (button as HTMLButtonElement).click();
          });
        await browserExpect(inputs).toHaveCount(4);
        expect(pageErrors).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }, 180_000);
});
