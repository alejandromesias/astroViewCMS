import { type Browser, chromium, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { git } from '../helpers/git.ts';
import { withRig } from './rig.ts';

const bundle = inject('bundleDir');
const post = 'blog/blog-1';
const author = 'authors/ana-torres';
let browser: Browser;

beforeAll(async () => {
  browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH ||
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
  });
}, 120_000);
afterAll(async () => {
  await browser?.close();
});

async function openPost(page: Page, cmsOrigin: string, previewOrigin: string) {
  await page.goto(`${cmsOrigin}/editor/`);
  await page
    .locator('footer p[data-level="ok"]')
    .filter({ hasText: /^Rendered \/ in / })
    .waitFor();
  const frame = page
    .frames()
    .find((item) => item.url().startsWith(previewOrigin));
  if (!frame) throw new Error('preview frame missing');
  await frame.evaluate(() => location.assign('/blog/blog-1'));
  await page
    .locator('footer p[data-level="ok"]')
    .filter({ hasText: /^Rendered \/blog\/blog-1 in / })
    .waitFor();
}

async function openDocument(page: Page, key: string) {
  await page
    .locator('aside li', { hasText: key })
    .getByRole('button', { name: key, exact: true })
    .click();
  await page.getByRole('heading', { name: `Editing ${key}` }).waitFor();
}

function field(page: Page, label: RegExp) {
  return page
    .locator('section.form .field')
    .filter({ has: page.locator('.label', { hasText: label }) })
    .locator('input, textarea, select')
    .first();
}

describe('editor save and publish', () => {
  it('saves two documents, clears their drafts, and publishes to the remote', async () => {
    await withRig(bundle, async ({ cmsOrigin, previewOrigin, remote }) => {
      const context = await browser.newContext();
      try {
        const page = await context.newPage();
        await openPost(page, cmsOrigin, previewOrigin);
        await openDocument(page, post);
        await field(page, /^Title/).fill('Saved browser title');
        await openDocument(page, author);
        await field(page, /^Name/).fill('Saved browser author');
        const before = (await git(remote, ['rev-parse', 'main'])).trim();
        const save = page.waitForResponse(
          (response) =>
            response.url().endsWith('/api/changes') &&
            response.request().method() === 'PUT',
        );
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        expect((await save).status()).toBe(200);
        await page.getByText('Saved.', { exact: true }).waitFor();
        await page.reload();
        expect(
          await page.evaluate(() =>
            Object.keys(localStorage).filter((key) =>
              key.startsWith('avc:v1:'),
            ),
          ),
        ).toEqual([]);
        const publish = page.waitForResponse(
          (response) =>
            response.url().endsWith('/api/publish') &&
            response.request().method() === 'POST',
        );
        await page
          .getByRole('button', { name: 'Publish', exact: true })
          .click();
        const answer = await publish;
        expect(answer.status()).toBe(200);
        const body: { commit: string } = await answer.json();
        expect(body.commit).not.toBe(before);
        expect((await git(remote, ['rev-parse', 'main'])).trim()).toBe(
          body.commit,
        );
      } finally {
        await context.close();
      }
    });
  }, 240_000);

  it('flags a restored draft when the server revision changed', async () => {
    await withRig(bundle, async ({ cmsOrigin, previewOrigin }) => {
      const context = await browser.newContext();
      try {
        const page = await context.newPage();
        await openPost(page, cmsOrigin, previewOrigin);
        await openDocument(page, post);
        await field(page, /^Title/).fill('My restored draft');
        await page.waitForFunction(() =>
          Object.keys(localStorage).some((key) => key.endsWith('blog/blog-1')),
        );
        const status = await page.evaluate(async (key) => {
          const response = await fetch(
            `/api/documents?key=${encodeURIComponent(key)}`,
          );
          const doc: {
            revision: string;
            value: { data: Record<string, unknown>; body: string };
          } = await response.json();
          const changed = await fetch('/api/changes', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              changes: [
                {
                  document: key,
                  baseRevision: doc.revision,
                  data: {
                    ...doc.value,
                    data: { ...doc.value.data, title: 'Changed elsewhere' },
                  },
                },
              ],
            }),
          });
          return changed.status;
        }, post);
        expect(status).toBe(200);
        await openPost(page, cmsOrigin, previewOrigin);
        await openDocument(page, post);
        expect(await field(page, /^Title/).inputValue()).toBe(
          'My restored draft',
        );
        await page
          .getByText('This document changed since you started this draft.', {
            exact: true,
          })
          .waitFor();
        expect(
          await page.getByRole('button', { name: 'Keep mine' }).count(),
        ).toBe(1);
        expect(
          await page.getByRole('button', { name: 'Discard mine' }).count(),
        ).toBe(1);
      } finally {
        await context.close();
      }
    });
  }, 240_000);
});
