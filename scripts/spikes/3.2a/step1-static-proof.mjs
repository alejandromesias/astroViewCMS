// Step 1 static proof (3.2a, 2026-12-06). Run from the repo root: node scripts/spikes/3.2a/step1-static-proof.mjs
// Built <head> + rendered <body>, fresh Chrome page load. Result: PASS (see WORKPLAN 3.2a).
import fs from 'node:fs';
import { chromium } from 'playwright';
import { startPreviewServer } from '../../../preview-render-server/test/support/preview-server.ts';

const PATH = '/landing/home-v2';
const preview = await startPreviewServer('sites/sample-site.config.ts');
let browser;
try {
  const built = await (await fetch(`${preview.baseUrl}${PATH}`)).text();
  const home = JSON.parse(
    fs.readFileSync('sample-site/src/content/landing/home-v2.json', 'utf8'),
  );
  const render = async (title) => {
    const doc = structuredClone(home);
    if (title) doc.blocks[0].title = title;
    const r = await fetch(
      `${preview.baseUrl}/__preview/render?path=${encodeURIComponent(PATH)}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          documents: title ? { 'landing/home-v2': doc } : {},
        }),
      },
    );
    if (!r.ok) throw new Error(await r.text());
    return (await r.json()).html;
  };
  const SRC =
    /<script\b[^>]*\bsrc="[^"]*\?astro&(?:amp;)?type=script[^"]*"[^>]*><\/script>/g;
  const bodyOf = (h) =>
    /<body\b[^>]*>([\s\S]*)<\/body>/i.exec(h)[1].replace(SRC, '');
  const compose = (rendered) => {
    const m = /<body\b[^>]*>[\s\S]*<\/body>/i.exec(built);
    const rb = /<body\b[^>]*>/i.exec(rendered)[0];
    return built.replace(m[0], `${rb}${bodyOf(rendered)}</body>`);
  };
  const draft = 'Reload spike draft title';
  const cases = {
    control: compose(await render(null)),
    edited: compose(await render(draft)),
    renderOnly: await render(draft), // what B served: rendered document as is
  };
  browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH ||
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
  });
  for (const [name, html] of Object.entries(cases)) {
    const page = await browser.newPage();
    const errors = [];
    page.on(
      'console',
      (m) =>
        ['error', 'warning'].includes(m.type()) &&
        errors.push(m.text().slice(0, 120)),
    );
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 120)));
    await page.route('**/__spike/page', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: html,
      }),
    );
    await page.goto(`${preview.baseUrl}/__spike/page`);
    await page.waitForTimeout(2500);
    const carousels = await page.evaluate(() =>
      [...document.querySelectorAll('.swiper')].map((el) => ({
        init: el.classList.contains('swiper-initialized'),
        slides: el.querySelectorAll('.swiper-slide').length,
        bullets: el.querySelectorAll('.swiper-pagination-bullet').length,
        width: Math.round(el.getBoundingClientRect().width),
      })),
    );
    const results = [];
    for (let i = 0; i < carousels.length; i++) {
      const bullets = page
        .locator('.swiper')
        .nth(i)
        .locator('.swiper-pagination-bullet');
      let moved = null;
      if ((await bullets.count()) > 1) {
        await bullets.nth(1).click();
        await page.waitForTimeout(600);
        moved = await page
          .locator('.swiper')
          .nth(i)
          .evaluate((el) => {
            const slides = [...el.querySelectorAll('.swiper-slide')];
            return slides.findIndex((s) =>
              s.classList.contains('swiper-slide-active'),
            );
          });
      }
      results.push({ ...carousels[i], activeAfterBullet2: moved });
    }
    const marker = await page.evaluate(
      (t) => document.body.textContent.includes(t),
      draft,
    );
    console.log(name, JSON.stringify({ marker, carousels: results, errors }));
    await page.close();
  }
} finally {
  await browser?.close();
  await preview.stop();
}
