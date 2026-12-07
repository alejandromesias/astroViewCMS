import { readFile } from 'node:fs/promises';
import { parse, serialize, serializeOuter } from 'parse5';
import { chromium } from 'playwright';
import { startPreviewServer } from '../../../preview-render-server/test/support/preview-server.ts';

const pagePath = '/landing/home-v2';
const editedTitle = 'Retest edited service title';

function find(node, name) {
  if (node.tagName === name) return node;
  for (const child of node.childNodes ?? []) {
    const result = find(child, name);
    if (result) return result;
  }
}

function scripts(node) {
  return [
    ...(node.tagName === 'script' ? [node] : []),
    ...(node.childNodes ?? []).flatMap(scripts),
  ];
}

// Keep the built head and its body scripts, including bundled page scripts.
// The rendered body supplies the content; identical scripts are not doubled.
function compose(builtHtml, renderedHtml) {
  const built = parse(builtHtml);
  const renderedBody = find(parse(renderedHtml), 'body');
  const builtBody = find(built, 'body');
  if (!builtBody || !renderedBody) throw new Error('Document has no body');
  const present = new Set(scripts(renderedBody).map(serializeOuter));
  for (const script of scripts(builtBody)) {
    if (!present.has(serializeOuter(script))) {
      renderedBody.childNodes.push(script);
      script.parentNode = renderedBody;
    }
  }
  const html = find(built, 'html');
  html.childNodes[html.childNodes.indexOf(builtBody)] = renderedBody;
  renderedBody.parentNode = html;
  return serialize(built);
}

async function render(baseUrl, documents) {
  const response = await fetch(
    `${baseUrl}/__preview/render?path=${encodeURIComponent(pagePath)}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ documents }),
    },
  );
  if (!response.ok)
    throw new Error(
      `Render failed: ${response.status} ${await response.text()}`,
    );
  return (await response.json()).html;
}

async function measure(browser, url, name, html) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  const logs = [];
  page.on('console', (msg) => {
    if (['error', 'warning'].includes(msg.type()))
      logs.push(`${msg.type()}: ${msg.text()}`);
  });
  page.on('pageerror', (error) => logs.push(`error: ${error.message}`));
  await page.route(url, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: html }),
  );
  await page.goto(url, { waitUntil: 'networkidle' });
  const containers = page.locator('astro-swiper');
  const carousels = [];
  for (let i = 0; i < (await containers.count()); i++) {
    const carousel = containers.nth(i);
    const before = await carousel.evaluate((el) => ({
      initialized: Boolean(el.astroSwiper?.initialized),
      slides: el.querySelectorAll('.swiper-slide').length,
      bullets: el.querySelectorAll('.swiper-pagination-bullet').length,
      width: el.astroSwiper?.width ?? null,
      elementWidth: el.getBoundingClientRect().width,
    }));
    const bullet = carousel.locator('.swiper-pagination-bullet').nth(1);
    const canClick = (await bullet.count()) > 0;
    if (canClick) {
      await bullet.click();
      await page.waitForTimeout(350);
    }
    const activeIndex = canClick
      ? await carousel.evaluate((el) => el.astroSwiper?.activeIndex ?? null)
      : null;
    carousels.push({ ...before, activeIndex });
  }
  const editedVisible = await page
    .getByText(editedTitle, { exact: true })
    .isVisible()
    .catch(() => false);
  console.log(
    JSON.stringify({ document: name, carousels, editedVisible, logs }),
  );
  await context.close();
}

let server;
let browser;
try {
  server = await startPreviewServer('sites/sample-site.config.ts');
  const url = `${server.baseUrl}${pagePath}`;
  const builtResponse = await fetch(url);
  if (!builtResponse.ok)
    throw new Error(`Built page failed: ${builtResponse.status}`);
  const built = await builtResponse.text();
  const content = JSON.parse(
    await readFile(
      new URL(
        '../../../sample-site/src/content/landing/home-v2.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const services = content.blocks.find((block) => block.type === 'services');
  services.items[0].title = editedTitle;
  const control = await render(server.baseUrl, {});
  const edited = await render(server.baseUrl, { 'landing/home-v2': content });
  browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH ||
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
  });
  await measure(browser, url, 'control', compose(built, control));
  await measure(browser, url, 'edited', compose(built, edited));
  await measure(browser, url, 'render-only', edited);
} finally {
  await browser?.close();
  await server?.stop();
}
