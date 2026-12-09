// Browser (WORKPLAN 3.3a, PHASE-3-DESIGN 4 and 9.4). Chromium opens the new shell at /editor/ on cms.localhost; the shell's
// frame is the preview on preview.localhost. The shell reads the status, loads the frame once the node is ready, and lists the
// documents each page of the frame reads. The texts are the English ones of cms-editor/src/strings/en.ts; this test does not
// import cms-editor (a cms-server test never does).
import {
  type Browser,
  type BrowserContext,
  chromium,
  type Frame,
  type Page,
} from 'playwright';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { withRig } from './rig.ts';

const BUNDLE = inject('bundleDir');
const UNANSWERED =
  'The preview did not answer. This browser probably blocks the preview cookie: use a Chromium-based browser (Chrome, Edge, Brave). If you already do, press Reload preview.';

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

/** The document keys the side panel lists, in order. */
function listedDocuments(page: Page): Promise<string[]> {
  return page.locator('aside li').allTextContents();
}

describe('the shell at /editor/ on the CMS origin', () => {
  it('waits for the node, then lists the documents of two pages the frame navigates to', async () => {
    await withRig(BUNDLE, async ({ cmsOrigin, previewOrigin }) => {
      const context: BrowserContext = await browserOf().newContext();
      try {
        const page = await context.newPage();
        await page.goto(`${cmsOrigin}/editor/`);
        await statusLine(page, /^Rendered \/ in /).waitFor();
        const home = await listedDocuments(page);
        expect(home).toStrictEqual([
          'data:src/config/config.json',
          'data:src/config/menu.json',
          'data:src/config/social.json',
          'data:src/config/theme.json',
          'homepage/-index',
        ]);

        // A link of the sample's menu, clicked inside the frame: the bridge announces the new page and its render lists its documents.
        // The sample header folds its menu below the md breakpoint, which the frame is at: open the menu, then click the link.
        const frame = frameOf(page, previewOrigin);
        await frame.locator('#show-button').click();
        await frame.locator('a[href="/blog"]:visible').first().click();
        await statusLine(page, /^Rendered \/blog in /).waitFor();
        expect(await listedDocuments(page)).toStrictEqual([
          'authors/ana-torres',
          'authors/lena-fischer',
          'authors/marco-rossi',
          'authors/noor-haddad',
          'blog/-index',
          'blog/blog-1',
          'blog/blog-2',
          'blog/blog-3',
          'blog/blog-4',
          'blog/blog-5',
          'data:src/config/config.json',
          'data:src/config/menu.json',
          'data:src/config/social.json',
          'data:src/config/theme.json',
        ]);
      } finally {
        await context.close();
      }
    });
  }, 180_000);
});

describe('the shell with the preview cookie blocked (9.4)', () => {
  it('shows the message and the Reload preview button after the refused frame, and no page becomes ready', async () => {
    await withRig(BUNDLE, async ({ cmsOrigin, previewOrigin }) => {
      const context: BrowserContext = await browserOf().newContext();
      try {
        // The browser drops the preview cookie: the frame's next request has none, so the gate answers 401.
        await context.route(
          (url) => url.origin === previewOrigin,
          async (route, request) => {
            if (!request.url().includes('preview_token'))
              await context.clearCookies({ name: '__Host-preview' });
            await route.continue();
          },
        );
        const answers: { status: number; at: number }[] = [];
        const page = await context.newPage();
        page.on('response', (response) => {
          if (response.url().startsWith(previewOrigin))
            answers.push({ status: response.status(), at: Date.now() });
        });
        await page.goto(`${cmsOrigin}/editor/`);

        const message = page.getByRole('alert').filter({ hasText: UNANSWERED });
        await message.waitFor({ timeout: 30_000 });
        const shownAt = Date.now();
        const refused = answers.find((answer) => answer.status === 401);
        expect(refused).toBeDefined();
        // The check waits five seconds after the frame's load, and the load follows the refused answer.
        expect(shownAt - (refused?.at ?? shownAt)).toBeGreaterThanOrEqual(4500);
        await page.getByRole('button', { name: 'Reload preview' }).waitFor();
        expect(await page.locator('footer').textContent()).not.toContain(
          'Page ready',
        );

        // Reload preview asks for a new URL: the frame is refused again, and the message comes back after five seconds.
        const refusedAgain = page.waitForResponse(
          (response) =>
            response.url().startsWith(previewOrigin) &&
            response.status() === 401,
        );
        await page.getByRole('button', { name: 'Reload preview' }).click();
        await refusedAgain;
        await message.waitFor({ timeout: 30_000 });
      } finally {
        await context.close();
      }
    });
  }, 180_000);
});
