// Browser (WORKPLAN 2.12b, rows R1 and R7; on cms-editor at / since 3.5b). Chromium opens the editor on cms.localhost;
// the editor's iframe is the preview on preview.localhost. Two host names, so the preview cookie is the preview's own
// (PHASE-2-DESIGN 5.7). Node runs the test and drives Chromium with Playwright, the one the workspace already has
// (preview-render-server's devDependency).
import fs from 'node:fs';
import path from 'node:path';
import {
  type Browser,
  type BrowserContext,
  chromium,
  type Frame,
  type Page,
} from 'playwright';
import { bundleJsonSchema } from 'preview-contract';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { withRig } from './rig.ts';

const BUNDLE = inject('bundleDir');
// The page the editor opens: its author card is the author document, and its title is the post document.
const PAGE = '/blog/blog-1';
const AUTHOR = 'authors/ana-torres';
const POST = 'blog/blog-1';
const DRAFT_NAME = 'Ana Draft';
const SAVED_NAME = 'Ana Saved';
const SAVED_TITLE = 'Saved Title For The Browser Test';

let browser: Browser | undefined;

beforeAll(async () => {
  browser = await chromium.launch({ headless: true });
}, 120_000);

afterAll(async () => {
  await browser?.close();
});

function browserOf(): Browser {
  if (browser === undefined) throw new Error('Chromium did not start');
  return browser;
}

/** The status line of the footer whose text matches (its `ok` level). */
function statusLine(page: Page, text: RegExp) {
  return page.locator('footer p[data-level="ok"]').filter({ hasText: text });
}

/**
 * Waits for the editor's first render, then moves the preview frame to PAGE, as a click inside the frame would: the frame
 * keeps its preview cookie. Resolves once the editor has rendered PAGE.
 */
async function showPage(page: Page, previewOrigin: string): Promise<void> {
  await statusLine(page, /^Rendered \/ in /).waitFor();
  await previewFrameOf(page, previewOrigin).evaluate((next) => {
    location.assign(next);
  }, PAGE);
  await statusLine(page, /^Rendered \/blog\/blog-1 in /).waitFor();
}

/** Opens the editor on the CMS origin and shows PAGE in its preview. */
async function openEditor(
  context: BrowserContext,
  cmsOrigin: string,
  previewOrigin: string,
): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`${cmsOrigin}/`);
  await showPage(page, previewOrigin);
  return page;
}

/** The editor's iframe, which holds the preview of the page it shows (PAGE, once showPage has run). */
function previewFrameOf(page: Page, previewOrigin: string): Frame {
  const frame = page
    .frames()
    .find((item) => item.url().startsWith(previewOrigin));
  if (frame === undefined) throw new Error('no preview frame');
  return frame;
}

/** Opens a document of the page from the side panel, as the editor's list does. */
async function openDocument(page: Page, key: string): Promise<void> {
  await page.locator('aside li', { hasText: key }).getByRole('button').click();
  await page.getByRole('heading', { name: `Editing ${key}` }).waitFor();
}

/** The control (input, text area or select) of the open document's form field whose label starts with `label`. */
function fieldOf(page: Page, label: RegExp) {
  return page
    .locator('section.form .field')
    .filter({ has: page.locator('.label', { hasText: label }) })
    .locator('input, textarea, select')
    .first();
}

describe('the editor on the CMS origin drives the preview on its own origin', () => {
  it('the iframe fetches with the cookie of the token exchange, the same preview opened top-level answers 401, and a draft changes the preview', async () => {
    await withRig(BUNDLE, async ({ cmsOrigin, previewOrigin }) => {
      const context = await browserOf().newContext();
      try {
        const page = await openEditor(context, cmsOrigin, previewOrigin);
        const frame = previewFrameOf(page, previewOrigin);

        // The iframe's own request to the node's config route succeeds: the cookie came with the iframe's token exchange.
        const configStatus = await frame.evaluate(async () => {
          const response = await fetch('/__preview/config', {
            credentials: 'same-origin',
          });
          return response.status;
        });
        expect(configStatus).toBe(200);

        // The same preview, opened top-level on its own origin, has no cookie there: 401.
        const top = await context.newPage();
        const answer = await top.goto(`${previewOrigin}${PAGE}`);
        expect(answer?.status()).toBe(401);
        expect(await answer?.text()).toBe('Unauthorized');
        await top.close();

        // A draft typed into the form changes the preview, with no save.
        await openDocument(page, AUTHOR);
        await fieldOf(page, /^Name/).fill(DRAFT_NAME);
        await frame.getByText(DRAFT_NAME).first().waitFor();
      } finally {
        await context.close();
      }
    });
  }, 120_000);

  it('edits two documents, saves, reloads: the preview shows both saved values, with no rebuild', async () => {
    const identity = bundleJsonSchema.parse(
      JSON.parse(
        fs.readFileSync(path.join(BUNDLE, 'manifest', 'bundle.json'), 'utf8'),
      ),
    );
    await withRig(BUNDLE, async ({ running, cmsOrigin, previewOrigin }) => {
      const context = await browserOf().newContext();
      try {
        const page = await openEditor(context, cmsOrigin, previewOrigin);
        await openDocument(page, AUTHOR);
        await fieldOf(page, /^Name/).fill(SAVED_NAME);
        await openDocument(page, POST);
        await fieldOf(page, /^Title/).fill(SAVED_TITLE);
        const frame = previewFrameOf(page, previewOrigin);
        await frame.getByText(SAVED_NAME).first().waitFor();
        await frame.getByText(SAVED_TITLE).first().waitFor();

        // Save: one request, answered 200 with both revisions and no rebuild.
        const put = page.waitForResponse(
          (response) =>
            response.request().method() === 'PUT' &&
            response.url() === `${cmsOrigin}/api/changes`,
        );
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        const saved = await put;
        expect(saved.status()).toBe(200);
        expect(await saved.json()).toStrictEqual({
          revisions: {
            [AUTHOR]: expect.any(String) as string,
            [POST]: expect.any(String) as string,
          },
          warnings: [],
          rebuild: false,
        });
        expect(running.supervisor.status().bundleId).toBe(identity.bundleId);
        await page.getByText('Saved.', { exact: true }).waitFor();

        // The save cleared the drafts stored for this context, so none is left to show.
        expect(
          await page.evaluate(() =>
            Object.keys(localStorage).filter((key) =>
              key.startsWith('avc:v1:'),
            ),
          ),
        ).toEqual([]);

        // A fresh context has no stored drafts: the saved values reach the preview from the saved content alone.
        const fresh = await browserOf().newContext();
        try {
          const reopened = await openEditor(fresh, cmsOrigin, previewOrigin);
          const reloaded = previewFrameOf(reopened, previewOrigin);
          await reloaded.getByText(SAVED_NAME).first().waitFor();
          await reloaded.getByText(SAVED_TITLE).first().waitFor();
        } finally {
          await fresh.close();
        }
      } finally {
        await context.close();
      }
    });
  }, 180_000);
});
