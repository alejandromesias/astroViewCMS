// Browser (WORKPLAN 3.5e). After a render error the preview node answers the render with 500, as its render handler does
// for a thrown error, and the shell marks the page's render failed. Then Save is clickable and refuses the dirty document
// with the 3.5d message, and a form field takes a click and typing: nothing covers the editor. The texts are the English
// ones of cms-editor/src/strings/en.ts and cms-editor/src/api/messages.ts; this test does not import cms-editor.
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

const PRODUCT = { page: 'landing/product', path: '/landing/product' };
const REFUSAL =
  "the preview can't render this page with your changes; Save is blocked until it renders";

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

/** Opens the landing page in the editor's form, from the page's entry in the side panel. */
async function openPage(page: Page, previewOrigin: string): Promise<void> {
  await statusLine(page, /^Rendered \/ in /).waitFor();
  await frameOf(page, previewOrigin).evaluate((next) => {
    location.assign(next);
  }, PRODUCT.path);
  await frameOf(page, previewOrigin).waitForURL(`**${PRODUCT.path}`);
  await statusLine(page, new RegExp(`^Rendered ${PRODUCT.path} in `)).waitFor();
  await page
    .locator('aside li', { hasText: PRODUCT.page })
    .getByRole('button')
    .click();
  await page
    .getByRole('heading', { name: `Editing ${PRODUCT.page}` })
    .waitFor();
}

/**
 * Answers the preview's render with 500 while `renders.failing` is set. The test sets the flag after the page is open,
 * so the first render that fails is the one of an edit.
 */
async function failRendersOn(
  context: BrowserContext,
  previewOrigin: string,
): Promise<{ failing: boolean }> {
  const renders = { failing: false };
  await context.route(
    (url) =>
      url.origin === previewOrigin && url.pathname === '/__preview/render',
    async (route) => {
      if (renders.failing)
        await route.fulfill({
          status: 500,
          contentType: 'text/plain',
          body: 'Page render failed: the test render error',
        });
      else await route.continue();
    },
  );
  return renders;
}

/** Whether the element at the centre of `target` is `target` or inside it: nothing covers it. */
async function receivesClicks(target: Locator): Promise<boolean> {
  await target.scrollIntoViewIfNeeded();
  return target.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const hit = document.elementFromPoint(
      box.x + box.width / 2,
      box.y + box.height / 2,
    );
    return hit !== null && element.contains(hit);
  });
}

describe('Save and the form after a render error on /editor/ on the CMS origin', () => {
  it('clicks Save after a render error: the 3.5d refusal shows, and nothing is sent', async () => {
    await withRig(inject('bundleDir'), async ({ cmsOrigin, previewOrigin }) => {
      const context: BrowserContext = await browserOf().newContext();
      try {
        const page = await context.newPage();
        const pageErrors: string[] = [];
        page.on('pageerror', (error) => pageErrors.push(error.message));
        const saves: string[] = [];
        page.on('request', (request) => {
          if (
            request.method() === 'PUT' &&
            request.url().endsWith('/api/changes')
          )
            saves.push(request.url());
        });
        const renders = await failRendersOn(context, previewOrigin);
        await page.goto(`${cmsOrigin}/editor/`);
        await openPage(page, previewOrigin);

        const title = page.locator('input#field-title');
        const save = page.getByRole('button', { name: 'Save', exact: true });
        renders.failing = true;
        await title.fill('Refused title');
        await browserExpect(
          page.locator('footer p[data-level="error"]'),
        ).toContainText(`Could not render ${PRODUCT.path}`);

        expect(await receivesClicks(save)).toBe(true);
        await save.click();
        await browserExpect(
          page.getByRole('alert').filter({ hasText: REFUSAL }),
        ).toBeVisible();
        expect(saves).toEqual([]);
        expect(pageErrors).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }, 240_000);

  it('clicks a form field after a render error, and types into it', async () => {
    await withRig(inject('bundleDir'), async ({ cmsOrigin, previewOrigin }) => {
      const context: BrowserContext = await browserOf().newContext();
      try {
        const page = await context.newPage();
        const pageErrors: string[] = [];
        page.on('pageerror', (error) => pageErrors.push(error.message));
        const renders = await failRendersOn(context, previewOrigin);
        await page.goto(`${cmsOrigin}/editor/`);
        await openPage(page, previewOrigin);

        const title = page.locator('input#field-title');
        renders.failing = true;
        await title.fill('Typed after the error');
        await browserExpect(
          page.locator('footer p[data-level="error"]'),
        ).toContainText(`Could not render ${PRODUCT.path}`);

        expect(await receivesClicks(title)).toBe(true);
        await title.click();
        await page.keyboard.type('!');
        expect(await title.inputValue()).toBe('Typed after the error!');
        expect(pageErrors).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }, 240_000);
});
