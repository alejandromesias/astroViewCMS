// Browser (WORKPLAN 3.5h). Chromium opens the editor, a draft of the home page is put in localStorage, and the page is
// reloaded. The restored draft does not fit its schema, so the first render after the reload fails and the home page is
// not in the render's read log. The side panel still lists it, the Discard button there clears it, and a later reload has
// no draft left. The texts are the English ones of cms-editor/src/strings/en.ts; this test does not import cms-editor.
import {
  type Browser,
  type BrowserContext,
  chromium,
  type Page,
} from 'playwright';
import { expect as browserExpect } from 'playwright/test';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { withRig } from './rig.ts';

const DRAFT_KEY = 'homepage/-index';
const DRAFTS_PREFIX = 'avc:v1:';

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

/** The status line of the footer whose text matches (its `ok` or `error` level). */
function statusLine(page: Page, text: string | RegExp) {
  return page.locator('footer p[data-level]').filter({ hasText: text });
}

/** The stored drafts of every document of the page's site. */
function storedDrafts(page: Page): Promise<string[]> {
  return page.evaluate(
    (prefix) =>
      Object.keys(localStorage).filter((key) => key.startsWith(prefix)),
    DRAFTS_PREFIX,
  );
}

/** A draft of the home page that its schema refuses, based on the revision the server has now, and a reload. */
async function restoreBrokenDraft(
  page: Page,
  cmsOrigin: string,
): Promise<void> {
  await page.goto(`${cmsOrigin}/editor/`);
  await statusLine(page, /^Rendered \/ in /).waitFor();
  await page.evaluate(
    async ({ key, prefix }) => {
      const response = await fetch(
        `/api/documents?key=${encodeURIComponent(key)}`,
      );
      const doc: { revision: string } = await response.json();
      const site = document.getElementById('app')?.dataset.site ?? '';
      localStorage.setItem(
        `${prefix}${site}:${key}`,
        JSON.stringify({
          baseRevision: doc.revision,
          value: { data: {}, body: '' },
        }),
      );
    },
    { key: DRAFT_KEY, prefix: DRAFTS_PREFIX },
  );
  await page.reload();
}

describe('a restored draft that breaks the render on /editor/ on the CMS origin', () => {
  it('lists the page in the side panel, discards its draft there, and leaves no draft after a reload', async () => {
    await withRig(inject('bundleDir'), async ({ cmsOrigin }) => {
      const context: BrowserContext = await browserOf().newContext();
      try {
        const page = await context.newPage();
        const pageErrors: string[] = [];
        page.on('pageerror', (error) => pageErrors.push(error.message));
        await restoreBrokenDraft(page, cmsOrigin);
        await statusLine(page, /^Could not render \//).waitFor();
        const site =
          (await page.locator('#app').getAttribute('data-site')) ?? '';
        expect(await storedDrafts(page)).toEqual([
          `${DRAFTS_PREFIX}${site}:${DRAFT_KEY}`,
        ]);

        const item = page.locator(`aside li[data-key="${DRAFT_KEY}"]`);
        await browserExpect(item).toBeVisible();
        await item
          .getByRole('button', { name: 'Discard', exact: true })
          .click();
        await browserExpect(item).toHaveCount(0);
        expect(await storedDrafts(page)).toEqual([]);

        await page.reload();
        await statusLine(page, /^Rendered \/ in /).waitFor();
        expect(await storedDrafts(page)).toEqual([]);
        expect(pageErrors).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }, 240_000);
});
