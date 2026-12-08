import type { ImageMetadata } from 'astro';
import { describe, expect, it } from 'vitest';
import { createOverlayContext } from './context.ts';
import { addPlaceholder, placeholderOf } from './placeholder.ts';

describe('addPlaceholder (3.4f)', () => {
  it('records each src once, with no document', () => {
    const context = createOverlayContext({ imagePlaceholders: true });
    addPlaceholder(context, '');
    addPlaceholder(context, '');
    addPlaceholder(context, 'missing.png');
    expect(context.placeholders).toStrictEqual([
      { src: '' },
      { src: 'missing.png' },
    ]);
  });

  it('compares the src exactly: an empty one and a space are two placeholders', () => {
    const context = createOverlayContext({ imagePlaceholders: true });
    addPlaceholder(context, '');
    addPlaceholder(context, ' ');
    expect(context.placeholders).toStrictEqual([{ src: '' }, { src: ' ' }]);
  });
});

const image = (width: number, height: number): ImageMetadata => ({
  src: `/_astro/${width}x${height}.png`,
  width,
  height,
  format: 'png',
});

describe('placeholderOf (3.4f)', () => {
  it('is undefined for a bundle with no image', () => {
    expect(placeholderOf({})).toBeUndefined();
  });

  it('is the only image of a bundle with one', () => {
    const only = image(40, 30);
    expect(placeholderOf({ 'src/assets/a.png': only })).toBe(only);
  });

  it('is the smallest image by its area, not by its width', () => {
    const wide = image(100, 10); // area 1000, width 100
    const square = image(40, 40); // area 1600, width 40
    const small = image(20, 30); // area 600, width 20
    expect(
      placeholderOf({
        'src/assets/wide.png': wide,
        'src/assets/square.png': square,
        'src/assets/small.png': small,
      }),
    ).toBe(small);
  });

  it('keeps the first path in order on a tie', () => {
    const later = image(10, 20);
    const first = image(20, 10);
    expect(
      placeholderOf({
        'src/assets/z.png': later,
        'src/assets/b.png': first,
      }),
    ).toBe(first);
  });
});
