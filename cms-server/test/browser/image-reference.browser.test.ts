// Browser (WORKPLAN 3.4d, PHASE-3-DESIGN 5.2). Chromium opens the editor at /editor/ on cms.localhost and edits two documents of the
// sample site: an author's avatar, an image field, which takes an upload and then a clear; and a post's author, a reference,
// which takes another author. The texts are the English ones of cms-editor/src/strings/en.ts; this test does not import
// cms-editor (a cms-server test never does).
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
const AUTHOR = 'authors/ana-torres';
const POST = 'blog/blog-1';
const NEW_AUTHOR = 'Lena Fischer';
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

/** The field of the form whose label starts with `label`: its frame, with the controls inside. */
function fieldOf(page: Page, label: RegExp) {
  return page
    .locator('section.form .field')
    .filter({ has: page.locator('.label', { hasText: label }) });
}

describe('the image and reference widgets of the form at /editor/ on the CMS origin', () => {
  it('uploads an image into an image field, shows its thumbnail, and clears it', async () => {
    await withRig(BUNDLE, async ({ cmsOrigin, previewOrigin }) => {
      const context: BrowserContext = await browserOf().newContext();
      try {
        const page = await context.newPage();
        const pageErrors: string[] = [];
        page.on('pageerror', (error) => pageErrors.push(error.message));
        await page.goto(`${cmsOrigin}/editor/`);
        await statusLine(page, /^Rendered \/ in /).waitFor();

        // The author is read by the blog listing, so the side panel lists it there.
        await goTo(page, previewOrigin, '/blog');
        await statusLine(page, /^Rendered \/blog in /).waitFor();
        await page
          .locator('aside li', { hasText: AUTHOR })
          .getByRole('button')
          .click();
        await page
          .getByRole('heading', { name: `Editing ${AUTHOR}` })
          .waitFor();

        // The upload: the file goes to POST /api/media, and the answer's URL is the field's value.
        const avatar = fieldOf(page, /^Avatar/);
        await avatar.locator('input[type="file"]').setInputFiles({
          name: 'new.png',
          mimeType: 'image/png',
          buffer: PNG,
        });
        const value = avatar.locator('p.value');
        await browserExpect(value).toContainText('/media/staging/', {
          timeout: 30_000,
        });
        const url = await value.textContent();
        expect(url?.startsWith(`${cmsOrigin}/media/staging/`)).toBe(true);

        // The thumbnail is that staged file, and it loads on the CMS origin.
        await page.waitForFunction(
          () => {
            const image = document.querySelector<HTMLImageElement>(
              'section.form .field img.thumbnail',
            );
            return image?.complete === true && image.naturalWidth > 0;
          },
          undefined,
          { timeout: 30_000 },
        );
        expect(await avatar.locator('img.thumbnail').getAttribute('src')).toBe(
          url,
        );

        // The preview shows the upload: on the post, the author's card is the uploaded file itself, not the bundle's
        // placeholder (3.4d review). The frame's image is that URL, and it loads.
        await goTo(page, previewOrigin, '/blog/blog-1');
        await statusLine(page, /^Rendered \/blog\/blog-1 in /).waitFor();
        const frame = frameOf(page, previewOrigin);
        await frame.waitForFunction(
          (staged) =>
            [...document.images].some(
              (image) => image.getAttribute('src') === staged,
            ),
          url,
          { timeout: 30_000 },
        );
        // The author's card is below the fold, and its image is lazy: it loads once it is in view.
        await frame.evaluate((staged) => {
          [...document.images]
            .find((image) => image.getAttribute('src') === staged)
            ?.scrollIntoView();
        }, url);
        await frame.waitForFunction(
          (staged) => {
            const image = [...document.images].find(
              (item) => item.getAttribute('src') === staged,
            );
            return image?.complete === true && image.naturalWidth > 0;
          },
          url,
          { timeout: 30_000 },
        );

        // Clear: the value and the thumbnail go.
        await avatar.getByRole('button', { name: 'Clear image' }).click();
        await browserExpect(avatar.locator('img.thumbnail')).toHaveCount(0);
        await browserExpect(avatar.locator('p.value')).toHaveCount(0);
        expect(pageErrors).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }, 180_000);

  it('changes a reference to another author, and the post shows the new author', async () => {
    await withRig(BUNDLE, async ({ cmsOrigin, previewOrigin }) => {
      const context: BrowserContext = await browserOf().newContext();
      try {
        const page = await context.newPage();
        const pageErrors: string[] = [];
        page.on('pageerror', (error) => pageErrors.push(error.message));
        await page.goto(`${cmsOrigin}/editor/`);
        await statusLine(page, /^Rendered \/ in /).waitFor();
        await goTo(page, previewOrigin, '/blog/blog-1');
        await statusLine(page, /^Rendered \/blog\/blog-1 in /).waitFor();
        await page
          .locator('aside li', { hasText: POST })
          .getByRole('button')
          .click();
        await page.getByRole('heading', { name: `Editing ${POST}` }).waitFor();

        // The author's select lists the authors by name, and holds the id of the current one.
        const select = fieldOf(page, /^Author/).locator('select');
        await browserExpect(
          select.getByRole('option', { name: NEW_AUTHOR }),
        ).toHaveCount(1, { timeout: 30_000 });
        expect(await select.inputValue()).toBe('ana-torres');

        await select.selectOption('lena-fischer');
        expect(await select.inputValue()).toBe('lena-fischer');
        await frameOf(page, previewOrigin)
          .getByText(NEW_AUTHOR)
          .first()
          .waitFor({ timeout: 30_000 });
        expect(pageErrors).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }, 180_000);

  it("shows the thumbnail of a site path from the preview origin: the editor's img-src allows it and the preview cookie is sent", async () => {
    await withRig(BUNDLE, async ({ cmsOrigin, previewOrigin }) => {
      const context: BrowserContext = await browserOf().newContext();
      try {
        const page = await context.newPage();
        await page.goto(`${cmsOrigin}/editor/`);
        await statusLine(page, /^Rendered \/ in /).waitFor();
        await goTo(page, previewOrigin, '/blog/blog-1');
        await statusLine(page, /^Rendered \/blog\/blog-1 in /).waitFor();

        // blog-1's image is the site path /images/blog-1.jpg. The preview's own page loads the same file in its frame, so the
        // request is taken from the editor's main frame: the thumbnail's request, with the preview cookie it carried.
        const source = `${previewOrigin}/images/blog-1.jpg`;
        const thumbnailRequest = page.waitForResponse(
          (response) =>
            response.url() === source &&
            response.request().resourceType() === 'image' &&
            response.frame().parentFrame() === null,
          { timeout: 60_000 },
        );
        await page
          .locator('aside li', { hasText: POST })
          .getByRole('button')
          .click();
        await page.getByRole('heading', { name: `Editing ${POST}` }).waitFor();

        const thumbnail = fieldOf(page, /^Image/).locator('img.thumbnail');
        await browserExpect(thumbnail).toHaveAttribute('src', source, {
          timeout: 30_000,
        });
        await page.waitForFunction(
          () => {
            const image = document.querySelector<HTMLImageElement>(
              'section.form .field img.thumbnail',
            );
            return image?.complete === true && image.naturalWidth > 0;
          },
          undefined,
          { timeout: 30_000 },
        );
        const response = await thumbnailRequest;
        expect(response.status()).toBe(200);
        const cookies = (await response.request().allHeaders()).cookie ?? '';
        expect(
          cookies
            .split('; ')
            .some((pair) => pair.startsWith('__Host-preview=')),
        ).toBe(true);
      } finally {
        await context.close();
      }
    });
  }, 180_000);
});
