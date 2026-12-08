import type { ImageMetadata } from 'astro';
import { describe, expect, it } from 'vitest';
import {
  bundlePlaceholder,
  setBundlePlaceholder,
} from './bundle-placeholder.ts';

describe('the bundle placeholder slot (3.4f)', () => {
  it('is undefined until a content API sets it, then holds what it set, or nothing', () => {
    const image: ImageMetadata = {
      src: '/_astro/a.png',
      width: 2,
      height: 3,
      format: 'png',
    };
    setBundlePlaceholder(undefined);
    expect(bundlePlaceholder()).toBeUndefined();
    setBundlePlaceholder(image);
    expect(bundlePlaceholder()).toBe(image);
    setBundlePlaceholder(undefined);
    expect(bundlePlaceholder()).toBeUndefined();
  });
});
