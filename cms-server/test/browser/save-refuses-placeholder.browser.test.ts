// Browser (WORKPLAN 3.5d). Chromium opens the shell at /editor/ on cms.localhost and works on landing/product. A cta block with
// no image is not saved: Save says an image is missing on this page, and no change is sent. With a valid image the block
// saves, and so does a block whose required title is left empty. The texts are the English ones of cms-editor/src/strings/en.ts
// and cms-editor/src/api/messages.ts; this test does not import cms-editor (a cms-server test never does).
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

/** A landing page: its key in the side panel, and its path on the preview. */
interface Target {
  readonly page: string;
  readonly path: string;
}
const PRODUCT: Target = { page: 'landing/product', path: '/landing/product' };
const HOME: Target = { page: 'landing/home-v2', path: '/landing/home-v2' };
const PLACEHOLDER = 'image missing, placeholder shown';
const CTA_IMAGE = '/images/cta.png';
const WORKFLOW_IMAGE = '/images/banner.png';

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

/** The status bar's placeholder line: shown while the last render used a placeholder for an image. */
function placeholderLine(page: Page): Locator {
  return page.locator('footer li', { hasText: PLACEHOLDER });
}

/** Opens a landing page in the editor's form, from the page's entry in the side panel. */
async function openPage(
  page: Page,
  previewOrigin: string,
  target: Target = PRODUCT,
): Promise<void> {
  await statusLine(page, /^Rendered \/ in /).waitFor();
  await frameOf(page, previewOrigin).evaluate((next) => {
    location.assign(next);
  }, target.path);
  await frameOf(page, previewOrigin).waitForURL(`**${target.path}`);
  await statusLine(page, new RegExp(`^Rendered ${target.path} in `)).waitFor();
  await page
    .locator('aside li', { hasText: target.page })
    .getByRole('button')
    .click();
  await page.getByRole('heading', { name: `Editing ${target.page}` }).waitFor();
}

/** Adds a block of this type to the page's blocks, and returns the block's form. */
async function addBlock(
  page: Page,
  type: 'cta' | 'workflow',
): Promise<Locator> {
  const blocks = page.getByRole('group', { name: /^Blocks/ });
  const legends = blocks.locator('legend').filter({ hasText: /^Block: / });
  const before = await legends.count();
  await blocks
    .getByRole('button', { name: `Add ${type} block`, exact: true })
    .click();
  await browserExpect(legends).toHaveCount(before + 1);
  return legends.nth(before).locator('xpath=..');
}

describe('Save with a missing image on /editor/ on the CMS origin', () => {
  it('refuses a cta block with no image: the preview names the field, and nothing is saved', async () => {
    await withRig(inject('bundleDir'), async ({ cmsOrigin, previewOrigin }) => {
      const context: BrowserContext = await browserOf().newContext();
      try {
        const page = await context.newPage();
        const pageErrors: string[] = [];
        page.on('pageerror', (error) => pageErrors.push(error.message));
        const answers: number[] = [];
        page.on('response', (response) => {
          if (
            response.request().method() === 'PUT' &&
            response.url().endsWith('/api/changes')
          )
            answers.push(response.status());
        });
        await page.goto(`${cmsOrigin}/editor/`);
        await openPage(page, previewOrigin);

        const cta = await addBlock(page, 'cta');
        await fieldIn(cta, 'title').fill('Refused cta');
        await fieldIn(cta, 'content').fill('Refused cta content');
        await browserExpect(placeholderLine(page)).toBeVisible();
        // The empty image field of the cta block is marked, beside it (3.5d).
        await browserExpect(
          cta.locator('p.note', { hasText: PLACEHOLDER }),
        ).toBeVisible();

        await page.getByRole('button', { name: 'Save', exact: true }).click();
        // The preview's check refuses the empty image with a 422 at its path: the answer names it, and nothing is saved.
        // The form shows it on the cta block's image field, the field the path names (3.4e). The blocks list shows none of it.
        await browserExpect(
          cta
            .locator('.field')
            .filter({ hasText: PLACEHOLDER })
            .locator('p.error', { hasText: 'Block 7 (cta): image is missing' }),
        ).toBeVisible();
        await browserExpect(
          page
            .getByRole('group', { name: /^Blocks/ })
            .locator(':scope > p.error'),
        ).toHaveCount(0);
        await browserExpect(
          page.getByRole('alert').filter({
            hasText: 'blocks.6.image: Block 7 (cta): image is missing',
          }),
        ).toBeVisible();
        await browserExpect(
          page.getByText('Saved.', { exact: true }),
        ).toHaveCount(0);
        expect(answers).toEqual([422]);
        expect(pageErrors).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }, 240_000);

  it('saves a cta block with a valid image', async () => {
    await withRig(inject('bundleDir'), async ({ cmsOrigin, previewOrigin }) => {
      const context: BrowserContext = await browserOf().newContext();
      try {
        const page = await context.newPage();
        const pageErrors: string[] = [];
        page.on('pageerror', (error) => pageErrors.push(error.message));
        await page.goto(`${cmsOrigin}/editor/`);
        await openPage(page, previewOrigin);

        const cta = await addBlock(page, 'cta');
        await fieldIn(cta, 'title').fill('Saved cta');
        await fieldIn(cta, 'content').fill('Saved cta content');
        await browserExpect(placeholderLine(page)).toBeVisible();
        await fieldIn(cta, 'image').fill(CTA_IMAGE);
        await browserExpect(placeholderLine(page)).toHaveCount(0);
        await browserExpect(
          cta.locator('p.note', { hasText: PLACEHOLDER }),
        ).toHaveCount(0);

        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await page.getByText('Saved.', { exact: true }).waitFor();
        expect(pageErrors).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }, 240_000);

  it('saves a workflow block whose required title is left empty', async () => {
    await withRig(inject('bundleDir'), async ({ cmsOrigin, previewOrigin }) => {
      const context: BrowserContext = await browserOf().newContext();
      try {
        const page = await context.newPage();
        const pageErrors: string[] = [];
        page.on('pageerror', (error) => pageErrors.push(error.message));
        await page.goto(`${cmsOrigin}/editor/`);
        await openPage(page, previewOrigin);

        const workflow = await addBlock(page, 'workflow');
        await browserExpect(placeholderLine(page)).toBeVisible();
        await fieldIn(workflow, 'image').fill(WORKFLOW_IMAGE);
        await browserExpect(placeholderLine(page)).toHaveCount(0);

        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await page.getByText('Saved.', { exact: true }).waitFor();
        expect(pageErrors).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }, 240_000);

  it('a new empty image in a services block is a public image: the page notice shows, and the form marks the item (3.5d)', async () => {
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
        await page.goto(`${cmsOrigin}/editor/`);
        await openPage(page, previewOrigin, HOME);

        // The services block renders each image with Astro's Image. Its `images` are public paths (the sample's hint on
        // items[].images[]), so a new, empty one is marked beside it, as the cta image is (3.5d).
        const services = page
          .getByRole('group', { name: /^Blocks/ })
          .locator('legend')
          .filter({ hasText: 'Block: services' })
          .locator('xpath=..');
        const images = services.getByRole('group', { name: /^Images/ }).first();
        await images
          .getByRole('button', { name: 'Add item', exact: true })
          .click();
        await browserExpect(placeholderLine(page)).toBeVisible();
        await browserExpect(
          images.locator('p.note', { hasText: PLACEHOLDER }),
        ).toHaveCount(1);

        expect(pageErrors).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }, 240_000);
});
