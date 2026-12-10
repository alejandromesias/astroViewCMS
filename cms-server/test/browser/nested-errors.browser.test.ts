// Browser (WORKPLAN 3.4e, PHASE-3-DESIGN 5.5). Chromium opens the shell at /editor/ on cms.localhost and the product landing page.
// The yearly price of a plan is optional, so clearing it sends the empty text, which the preview refuses: its render answers 422
// with the path of that field, inside a plan (a list item) of the pricing block. The message shows under that field, once, and not on
// the plans list or the block. The texts are the English ones of cms-editor/src/strings/en.ts; this test does not import
// cms-editor (a cms-server test never does).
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
/** The message the site's schema gives for a number that is the empty text, as the render's 422 shows it. */
const REFUSED = 'Invalid input: expected number, received string';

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

/** The control of the field with this key, inside `scope`. The form gives each control an id that ends with its key. */
function fieldIn(scope: Locator, key: string): Locator {
  return scope.locator(`input[id$="-${key}"], textarea[id$="-${key}"]`).first();
}

describe('a 422 on a field of a list item at /editor/ on the CMS origin', () => {
  it('shows the message of a refused price under that field, inside its plan', async () => {
    await withRig(inject('bundleDir'), async ({ cmsOrigin, previewOrigin }) => {
      const context: BrowserContext = await browserOf().newContext();
      try {
        const page = await context.newPage();
        const pageErrors: string[] = [];
        page.on('pageerror', (error) => pageErrors.push(error.message));
        await page.goto(`${cmsOrigin}/editor/`);
        await statusLine(page, /^Rendered \/ in /).waitFor();

        // The frame goes to the page, and the editor opens its form from the side panel.
        await goTo(page, previewOrigin, PATH);
        await frameOf(page, previewOrigin).waitForURL(`**${PATH}`);
        await statusLine(page, /^Rendered \/landing\/product in /).waitFor();
        await page
          .locator('aside li', { hasText: PAGE })
          .getByRole('button')
          .click();
        await page.getByRole('heading', { name: `Editing ${PAGE}` }).waitFor();

        // The yearly price of the first plan of the pricing block is cleared, and the preview refuses the draft.
        const form = page.locator('section.form');
        const yearly = fieldIn(form, 'price_yearly');
        await yearly.fill('');
        // A number commits on its change event, which the blur sends.
        await yearly.blur();
        const field = form
          .locator('.field')
          .filter({ has: page.locator('.label', { hasText: /^Price yearly/ }) })
          .first();
        await browserExpect(field).toHaveAttribute('data-invalid', 'true', {
          timeout: 30_000,
        });
        await browserExpect(field.locator('.error')).toHaveText(REFUSED);
        // Shown once: on the field, not again on the plans list or the block.
        await browserExpect(form.getByText(REFUSED)).toHaveCount(1);
        expect(pageErrors).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }, 180_000);
});
