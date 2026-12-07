// An empty draft must leave the built page's carousels initialized.
import { afterEach, describe, expect, it } from 'vitest';
import { openPreview, type Preview } from './harness.ts';

let preview: Preview | undefined;
afterEach(() => {
  preview?.close();
  preview = undefined;
});

describe('Swiper carousel', () => {
  it('keeps the carousels initialized after an empty draft', async () => {
    preview = await openPreview('/landing/home-v2');
    const page = preview;
    // Let the carousel initialise (its script runs at page load).
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const census = `JSON.stringify({ initialised: document.querySelectorAll('.swiper-initialized').length, slides: document.querySelectorAll('.swiper-slide').length, activeSlides: document.querySelectorAll('.swiper-slide-active').length })`;
    const before = await page.eval<string>(census);

    const answer = await page.draft({});
    expect(answer.type).toBe('preview:rendered');
    await new Promise((resolve) => setTimeout(resolve, 500));

    expect(before).toBe('{"initialised":3,"slides":9,"activeSlides":3}');
    expect(await page.eval<string>(census)).toBe(before);
  });
});
