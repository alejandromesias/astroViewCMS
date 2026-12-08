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
const BLOG: Target = { page: 'blog/blog-1', path: '/blog/blog-1' };
const PLACEHOLDER = 'image missing, placeholder shown';
const REFUSED = 'Not saved: an image is missing on this page.';
const UNVERIFIED = 'this change has not been checked by its page';
const SILENT = 'the preview did not answer';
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

/** Holds the next render request until the returned function is called, then lets it through (3.5d). */
async function holdNextRender(page: Page): Promise<() => void> {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let held = false;
  await page.route('**/__preview/render**', async (route) => {
    if (!held) {
      held = true;
      await gate;
    }
    await route.continue();
  });
  return () => release();
}

/** The cta block of landing/product, in the form. */
function productCta(page: Page): Locator {
  return page
    .getByRole('group', { name: /^Blocks/ })
    .locator('legend')
    .filter({ hasText: 'Block: cta' })
    .locator('xpath=..');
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
  it('refuses a cta block with no image: no change is sent, and Save says an image is missing on this page', async () => {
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
        await openPage(page, previewOrigin);

        const cta = await addBlock(page, 'cta');
        await fieldIn(cta, 'title').fill('Refused cta');
        await fieldIn(cta, 'content').fill('Refused cta content');
        await browserExpect(placeholderLine(page)).toBeVisible();
        // The empty image field of the cta block is marked, beside it (3.5d): the refusal names the field.
        await browserExpect(
          cta.locator('p.note', { hasText: PLACEHOLDER }),
        ).toBeVisible();

        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await browserExpect(page.getByText(REFUSED)).toBeVisible();
        expect(saves).toEqual([]);
        await browserExpect(
          page.getByText('Saved.', { exact: true }),
        ).toHaveCount(0);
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

  it('refuses a document whose placeholder names no image field: the page notice shows, and no field is marked', async () => {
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

        // The services block renders each image with Astro's Image. A new, empty image in its first item is a plain string in
        // a list: its placeholder has no image field to mark, so the form marks none (3.5d).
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
          page.locator('section.form p.note', { hasText: PLACEHOLDER }),
        ).toHaveCount(0);

        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await browserExpect(page.getByText(REFUSED)).toBeVisible();
        expect(saves).toEqual([]);
        expect(pageErrors).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }, 240_000);

  it('refuses a cta image cleared just before Save: Save waits for the preview to answer the cleared value (3.5d)', async () => {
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
        await openPage(page, previewOrigin);

        const cta = await addBlock(page, 'cta');
        await fieldIn(cta, 'title').fill('Cleared cta');
        await fieldIn(cta, 'content').fill('Cleared cta content');
        await browserExpect(placeholderLine(page)).toBeVisible();
        await fieldIn(cta, 'image').fill(CTA_IMAGE);
        await browserExpect(placeholderLine(page)).toHaveCount(0);

        // The render of the cleared value is held: Save starts while the preview has not answered, and sends nothing.
        const release = await holdNextRender(page);
        await fieldIn(cta, 'image').fill('');
        await page.waitForRequest((request) =>
          request.url().includes('/__preview/render'),
        );
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await page.waitForTimeout(1000);
        expect(saves).toEqual([]);
        release();
        await browserExpect(page.getByText(REFUSED)).toBeVisible();
        expect(saves).toEqual([]);
        expect(pageErrors).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }, 240_000);

  it("sends a Save that excludes page A's refused document after the frame goes to page B, and includes B's dirty document (3.5d)", async () => {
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
            saves.push(request.postData() ?? '');
        });
        await page.goto(`${cmsOrigin}/editor/`);
        await openPage(page, previewOrigin);

        const cta = await addBlock(page, 'cta');
        await fieldIn(cta, 'title').fill('Refused cta');
        await fieldIn(cta, 'content').fill('Refused cta content');
        await browserExpect(placeholderLine(page)).toBeVisible();
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await browserExpect(page.getByText(REFUSED)).toBeVisible();
        expect(saves).toEqual([]);

        // The frame goes to page B, which renders clean. Page A's refusal stays.
        await frameOf(page, previewOrigin).evaluate((next) => {
          location.assign(next);
        }, BLOG.path);
        await frameOf(page, previewOrigin).waitForURL(`**${BLOG.path}`);
        await statusLine(
          page,
          new RegExp(`^Rendered ${BLOG.path} in `),
        ).waitFor();
        await browserExpect(placeholderLine(page)).toHaveCount(0);
        await page
          .locator('aside li', { hasText: BLOG.page })
          .getByRole('button')
          .click();
        await page
          .getByRole('heading', { name: `Editing ${BLOG.page}` })
          .waitFor();
        await fieldIn(page.locator('section.form'), 'title').fill(
          'Edited blog',
        );

        // Save waits for the page to answer the edit: B's dirty document is sent, A's is not.
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await browserExpect(
          page.getByText('Saved.', { exact: true }),
        ).toBeVisible();
        expect(saves).toHaveLength(1);
        const sent: { changes: { document: string }[] } = JSON.parse(
          saves[0] ?? '{}',
        );
        expect(sent.changes.map((change) => change.document)).toEqual([
          BLOG.page,
        ]);
        expect(pageErrors).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }, 240_000);

  it("holds page A's draft, moves the frame to page B, and sends only B's document: A's change is not checked (3.5d)", async () => {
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
            saves.push(request.postData() ?? '');
        });
        await page.goto(`${cmsOrigin}/editor/`);
        await openPage(page, previewOrigin);

        // A's render of the cleared image is held and never answers; the frame goes to page B, which renders clean.
        await holdNextRender(page);
        await fieldIn(productCta(page), 'image').fill('');
        await page.waitForRequest((request) =>
          request.url().includes('/__preview/render'),
        );
        await frameOf(page, previewOrigin).evaluate((next) => {
          location.assign(next);
        }, BLOG.path);
        await frameOf(page, previewOrigin).waitForURL(`**${BLOG.path}`);
        await statusLine(
          page,
          new RegExp(`^Rendered ${BLOG.path} in `),
        ).waitFor();
        await page
          .locator('aside li', { hasText: BLOG.page })
          .getByRole('button')
          .click();
        await page
          .getByRole('heading', { name: `Editing ${BLOG.page}` })
          .waitFor();
        await fieldIn(page.locator('section.form'), 'title').fill(
          'Edited blog',
        );

        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await browserExpect(
          page.getByText('Saved.', { exact: true }),
        ).toBeVisible();
        await browserExpect(page.getByText(UNVERIFIED)).toBeVisible();
        expect(saves).toHaveLength(1);
        const sent: { changes: { document: string }[] } = JSON.parse(
          saves[0] ?? '{}',
        );
        expect(sent.changes.map((change) => change.document)).toEqual([
          BLOG.page,
        ]);
        expect(pageErrors).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }, 240_000);

  it('holds a draft that never gets an answer: Save says so after the bound and releases busy, then sends once the preview answers (3.5d)', async () => {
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
            saves.push(request.postData() ?? '');
        });
        await page.goto(`${cmsOrigin}/editor/`);
        await openPage(page, previewOrigin);

        // The preview never answers a render from now on.
        await page.route('**/__preview/render**', () => undefined);
        await fieldIn(productCta(page), 'image').fill('');
        await page.waitForRequest((request) =>
          request.url().includes('/__preview/render'),
        );
        const save = page.getByRole('button', { name: 'Save', exact: true });
        await save.click();
        await browserExpect(save).toBeDisabled();
        await browserExpect(page.getByText(SILENT)).toBeVisible({
          timeout: 90_000,
        });
        await browserExpect(save).toBeEnabled();
        expect(saves).toEqual([]);

        // The preview answers again: the edit sends the draft, and Save sends it. (The saved image would leave nothing to save.)
        await page.unroute('**/__preview/render**');
        await fieldIn(productCta(page), 'image').fill(WORKFLOW_IMAGE);
        await save.click();
        await browserExpect(
          page.getByText('Saved.', { exact: true }),
        ).toBeVisible();
        expect(saves).toHaveLength(1);
        const sent: { changes: { document: string }[] } = JSON.parse(
          saves[0] ?? '{}',
        );
        expect(sent.changes.map((change) => change.document)).toEqual([
          'landing/product',
        ]);
        expect(pageErrors).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }, 240_000);
});
