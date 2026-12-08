// Browser (WORKPLAN 3.4f). Chromium opens the shell at /editor/ on cms.localhost and adds a cta block to landing/product. The new
// block's first empty required field (its title) takes the focus, so that the editor's user can type at once. The texts are the
// English ones of cms-editor/src/strings/en.ts; this test does not import cms-editor (a cms-server test never does).
import {
  type Browser,
  type BrowserContext,
  chromium,
  type Frame,
  type Page,
} from 'playwright';
import { expect as browserExpect } from 'playwright/test';
import { afterAll, beforeAll, describe, inject, it } from 'vitest';
import { withRig } from './rig.ts';

const PAGE = 'landing/product';
const PATH = '/landing/product';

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

describe('the focus of a new block at /editor/ on the CMS origin', () => {
  it('moves the focus to the title of a new cta block, the first empty required field', async () => {
    await withRig(inject('bundleDir'), async ({ cmsOrigin, previewOrigin }) => {
      const context: BrowserContext = await browserOf().newContext();
      try {
        const page = await context.newPage();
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

        // The new block is the last row of the blocks list, so its id is the list's id and its position.
        const blocks = page.getByRole('group', { name: /^Blocks/ });
        const legends = blocks
          .locator('legend')
          .filter({ hasText: /^Block: / });
        const existing = await legends.count();
        const add = blocks.getByRole('button', {
          name: 'Add cta block',
          exact: true,
        });
        await add.scrollIntoViewIfNeeded();
        await add.click();
        await browserExpect(legends).toHaveCount(existing + 1);

        await browserExpect(
          page.locator(`#field-blocks-${existing}-title`),
        ).toBeFocused();
      } finally {
        await context.close();
      }
    });
  }, 240_000);
});
