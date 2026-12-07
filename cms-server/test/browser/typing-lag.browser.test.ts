// Keystroke to the patched title on the 44-block page, using timestamps from both browser frames.
import { chromium } from 'playwright';
import { expect, inject, it } from 'vitest';
import { withRig } from './rig.ts';

it('measures typing lag on landing/long in shared mode', async () => {
  await withRig(inject('bundleDir'), async ({ cmsOrigin, previewOrigin }) => {
    const browser = await chromium.launch({
      headless: true,
      executablePath:
        process.env.CHROME_PATH ??
        'C:/Program Files/Google/Chrome/Application/chrome.exe',
    });
    try {
      const page = await browser.newPage();
      const modes: string[] = [];
      page.on('response', (response) => {
        const mode = response.headers()['x-avc-render-mode'];
        if (mode !== undefined) modes.push(mode);
      });
      await page.goto(`${cmsOrigin}/editor/`);
      await page
        .locator('footer p[data-level="ok"]')
        .filter({ hasText: /^Rendered \/ in / })
        .waitFor();
      const frame = page
        .frames()
        .find((item) => item.url().startsWith(previewOrigin));
      if (frame === undefined) throw new Error('no preview frame');
      await frame.evaluate(() => location.assign('/landing/long'));
      await frame.waitForURL('**/landing/long');
      await page
        .locator('footer p[data-level="ok"]')
        .filter({ hasText: /^Rendered \/landing\/long in / })
        .waitFor();
      await page
        .locator('aside li', { hasText: 'landing/long' })
        .getByRole('button')
        .click();
      await page
        .getByRole('heading', { name: 'Editing landing/long' })
        .waitFor();
      const input = page
        .locator('section.form .field')
        .filter({ has: page.locator('.label', { hasText: /^Title/ }) })
        .locator('input')
        .first();
      const start = await input.inputValue();
      await input.evaluate((element) => {
        const target = window as unknown as Window & {
          typingEvents: { value: string; time: number }[];
        };
        target.typingEvents = [];
        element.addEventListener('input', () =>
          target.typingEvents.push({
            value: (element as HTMLInputElement).value,
            time: performance.timeOrigin + performance.now(),
          }),
        );
      });
      await frame.evaluate(() => {
        const target = window as unknown as Window & {
          titleEvents: { value: string; time: number }[];
        };
        target.titleEvents = [];
        new MutationObserver(() =>
          target.titleEvents.push({
            value: document.title.trim(),
            time: performance.timeOrigin + performance.now(),
          }),
        ).observe(document.head, {
          subtree: true,
          childList: true,
          characterData: true,
        });
      });
      await input.focus();
      await input.press('End');
      let expected = start;
      for (const character of 'abcdefghijklmnopqrst') {
        expected += character;
        await input.press(character);
        await frame.waitForFunction(
          (value) => document.title.trim() === value,
          expected,
          { timeout: 30_000 },
        );
      }
      const typed = await page.evaluate(
        () =>
          (
            window as unknown as Window & {
              typingEvents: { value: string; time: number }[];
            }
          ).typingEvents,
      );
      const patched = await frame.evaluate(
        () =>
          (
            window as unknown as Window & {
              titleEvents: { value: string; time: number }[];
            }
          ).titleEvents,
      );
      const samples = typed
        .map((event) => {
          const match = patched.find(
            (entry) => entry.value === event.value && entry.time >= event.time,
          );
          if (match === undefined)
            throw new Error(`no patched title for ${event.value}`);
          return match.time - event.time;
        })
        .sort((a, b) => a - b);
      expect(samples).toHaveLength(20);
      const median = ((samples[9] ?? 0) + (samples[10] ?? 0)) / 2;
      const p95 = samples[18];
      const mode = modes.at(-1) ?? 'unknown';
      process.stdout.write(
        `TYPING_LAG mode=${mode} median_ms=${median.toFixed(2)} p95_ms=${p95?.toFixed(2)} samples=${samples.length}\n`,
      );
      // The budget for shared mode (PHASE-3-DESIGN 8): p95 at most 250 ms, including the editor's 120 ms render pause.
      expect(mode).toBe('shared');
      expect(p95).toBeLessThanOrEqual(250);
    } finally {
      await browser.close();
    }
  });
}, 240_000);
