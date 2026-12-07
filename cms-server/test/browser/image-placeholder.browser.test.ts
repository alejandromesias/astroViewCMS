// Browser (WORKPLAN 3.4f). Chromium opens the shell at /editor/ on cms.localhost and adds a cta and a workflow block to
// landing/product with no image. The preview on preview.localhost renders both without an error, shows their texts, and the
// status bar says a placeholder is shown for the missing images. The texts are the English ones of cms-editor/src/strings/en.ts;
// this test does not import cms-editor (a cms-server test never does).
import {
  type Browser,
  type BrowserContext,
  chromium,
  type Frame,
  type Locator,
  type Page,
} from 'playwright';
import { expect as browserExpect } from 'playwright/test';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { withRig } from './rig.ts';

const PAGE = 'landing/product';
const PATH = '/landing/product';
const PLACEHOLDER = 'image missing, placeholder shown';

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

/** The control of the field with this key, inside `scope` (one block of the form). */
function fieldIn(scope: Locator, key: string): Locator {
  return scope.locator(`input[id$="-${key}"], textarea[id$="-${key}"]`).first();
}

describe('a block with no image at /editor/ on the CMS origin', () => {
  it('a cta and a workflow block without an image render, and the status bar says a placeholder is shown', async () => {
    await withRig(inject('bundleDir'), async ({ cmsOrigin, previewOrigin }) => {
      const context: BrowserContext = await browserOf().newContext();
      try {
        const page = await context.newPage();
        const pageErrors: string[] = [];
        page.on('pageerror', (error) => pageErrors.push(error.message));
        await page.goto(`${cmsOrigin}/editor/`);
        await statusLine(page, /^Rendered \/ in /).waitFor();

        // The frame goes to the page, which lists its documents in the side panel; the editor opens the form from there.
        await frameOf(page, previewOrigin).evaluate((next) => {
          location.assign(next);
        }, PATH);
        await frameOf(page, previewOrigin).waitForURL(`**${PATH}`);
        await statusLine(page, /^Rendered \/landing\/product in /).waitFor();
        await page
          .locator('aside li', { hasText: PAGE })
          .getByRole('button')
          .click();
        await page.getByRole('heading', { name: `Editing ${PAGE}` }).waitFor();

        const blocks = page.getByRole('group', { name: /^Blocks/ });
        const legends = blocks
          .locator('legend')
          .filter({ hasText: /^Block: / });
        const existing = await legends.count();
        const blockAt = (position: number) =>
          legends.nth(position).locator('xpath=..');

        // A cta block with a title and content, and no image; then a workflow block with a title and no image.
        await blocks
          .getByRole('button', { name: 'Add cta block', exact: true })
          .click();
        await browserExpect(legends).toHaveCount(existing + 1);
        await fieldIn(blockAt(existing), 'title').fill('Edited cta');
        await fieldIn(blockAt(existing), 'content').fill('Edited cta content');

        await blocks
          .getByRole('button', { name: 'Add workflow block', exact: true })
          .click();
        await browserExpect(legends).toHaveCount(existing + 2);
        await fieldIn(blockAt(existing + 1), 'title').fill('Edited workflow');

        // The preview renders both blocks: their texts show, and no render error is reported.
        const frame = frameOf(page, previewOrigin);
        await frame
          .getByText('Edited cta', { exact: true })
          .waitFor({ timeout: 30_000 });
        await frame
          .getByText('Edited workflow', { exact: true })
          .waitFor({ timeout: 30_000 });
        await statusLine(page, /^Rendered \/landing\/product in /).waitFor();
        await browserExpect(
          page.locator('footer li', { hasText: PLACEHOLDER }),
        ).toBeVisible();
        expect(pageErrors).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }, 240_000);
});
