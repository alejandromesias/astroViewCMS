// Browser (WORKPLAN 3.5i). Chromium opens the editor at /editor/ on cms.localhost. A post's image is a public-image
// string: a path with no file makes its thumbnail fail, and the editor shows "file not found" under the field; a valid
// path shows no hint and loads. An author's avatar is an image field: its thumbnail fails too, and Save still sends the
// change. The text is the English one of cms-editor/src/strings/en.ts; this test does not import cms-editor.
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
const AUTHOR = 'authors/ana-torres';
const MISSING = '/images/no-such-file.png';
const VALID = '/images/blog-2.jpg';
/** A 1 by 1 PNG: the smallest image the upload takes. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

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

/** The field of the form whose label starts with `label`. */
function fieldOf(page: Page, label: RegExp) {
  return page
    .locator('section.form .field')
    .filter({ has: page.locator('.label', { hasText: label }) });
}

/** Moves the preview frame to a page of the site, as a click inside it would. */
async function goTo(
  page: Page,
  previewOrigin: string,
  path: string,
): Promise<void> {
  await frameOf(page, previewOrigin).evaluate((next) => {
    location.assign(next);
  }, path);
  await frameOf(page, previewOrigin).waitForURL(`**${path}`);
  await statusLine(page, new RegExp(`^Rendered ${path} in `)).waitFor();
}

/** Opens a document in the editor's form, from its entry in the side panel. */
async function openDocument(page: Page, key: string): Promise<void> {
  await page.locator('aside li', { hasText: key }).getByRole('button').click();
  await page.getByRole('heading', { name: `Editing ${key}` }).waitFor();
}

/** Whether the field's thumbnail finished loading with a real image. */
async function thumbnailLoaded(field: ReturnType<typeof fieldOf>) {
  return field.locator('img.thumbnail').evaluate(
    (image) =>
      new Promise<boolean>((resolve) => {
        const thumbnail = image as HTMLImageElement;
        if (thumbnail.complete) resolve(thumbnail.naturalWidth > 0);
        else {
          thumbnail.addEventListener('load', () => resolve(true), {
            once: true,
          });
          thumbnail.addEventListener('error', () => resolve(false), {
            once: true,
          });
        }
      }),
  );
}

describe('the missing-file hint of an image field at /editor/ on the CMS origin', () => {
  it('shows the hint for a missing public-image path, and none for a valid path', async () => {
    await withRig(BUNDLE, async ({ cmsOrigin, previewOrigin }) => {
      const context: BrowserContext = await browserOf().newContext();
      try {
        const page = await context.newPage();
        const pageErrors: string[] = [];
        page.on('pageerror', (error) => pageErrors.push(error.message));
        await page.goto(`${cmsOrigin}/editor/`);
        await statusLine(page, /^Rendered \/ in /).waitFor();
        await goTo(page, previewOrigin, '/blog/blog-1');
        await openDocument(page, POST);

        // The post's image is /images/blog-1.jpg, which exists: its thumbnail loads and no hint shows.
        const image = fieldOf(page, /^Image/);
        const input = image.locator('input[type="text"]');
        expect(await input.inputValue()).toBe('/images/blog-1.jpg');
        await browserExpect(image.locator('p.hint')).toHaveCount(0);

        // A path with no file: the thumbnail fails, and the hint shows under the field.
        await input.fill(MISSING);
        await browserExpect(image.locator('p.hint')).toHaveText(
          'file not found',
          { timeout: 30_000 },
        );

        // A valid path: the hint goes, and the new file loads.
        await input.fill(VALID);
        await browserExpect(image.locator('img.thumbnail')).toHaveAttribute(
          'src',
          `${previewOrigin}${VALID}`,
          { timeout: 30_000 },
        );
        await browserExpect(image.locator('p.hint')).toHaveCount(0);
        expect(await thumbnailLoaded(image)).toBe(true);
        expect(pageErrors).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }, 180_000);

  it('shows the hint for an image field whose thumbnail fails, and Save still sends the change', async () => {
    await withRig(BUNDLE, async ({ cmsOrigin, previewOrigin }) => {
      const context: BrowserContext = await browserOf().newContext();
      try {
        const page = await context.newPage();
        const pageErrors: string[] = [];
        page.on('pageerror', (error) => pageErrors.push(error.message));
        await page.goto(`${cmsOrigin}/editor/`);
        await statusLine(page, /^Rendered \/ in /).waitFor();
        await goTo(page, previewOrigin, '/blog');
        await openDocument(page, AUTHOR);

        // Fail the editor's own request for the staged file, as a missing file would; the preview frame still loads it.
        await context.route(
          (url) => url.pathname.startsWith('/media/staging/'),
          async (route) => {
            if (route.request().frame() === page.mainFrame())
              await route.abort();
            else await route.continue();
          },
        );
        const avatar = fieldOf(page, /^Avatar/);
        await avatar.locator('input[type="file"]').setInputFiles({
          name: 'missing.png',
          mimeType: 'image/png',
          buffer: PNG,
        });
        await browserExpect(avatar.locator('p.value')).toContainText(
          '/media/staging/',
          { timeout: 30_000 },
        );
        await browserExpect(avatar.locator('p.hint')).toHaveText(
          'file not found',
          { timeout: 30_000 },
        );

        // The hint is editorial only: Save sends the change while the hint is still shown.
        const save = page.waitForResponse(
          (response) =>
            response.url().endsWith('/api/changes') &&
            response.request().method() === 'PUT',
          { timeout: 30_000 },
        );
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        expect((await save).status()).toBe(200);
        await page.getByText('Saved.', { exact: true }).waitFor();
        expect(pageErrors).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }, 180_000);
});
