import type { FieldNode } from 'cms-contract';
import { describe, expect, it } from 'vitest';
import { thumbnailAddressOf } from './thumbnail.ts';

const base = { path: 'x', label: 'X', hidden: false } as const;
const PREVIEW = 'http://preview.localhost:4401';
const STAGED = 'http://cms.localhost:4400/media/staging/abc123.png';

describe('thumbnailAddressOf: the address of a thumbnail (WORKPLAN 3.4a, 3.4d)', () => {
  it('reads a public image path from the preview', () => {
    const node: FieldNode = { ...base, kind: 'string', publicImage: true };
    expect(thumbnailAddressOf(node, '/images/a.png', PREVIEW)).toBe(
      `${PREVIEW}/images/a.png`,
    );
  });

  it('reads an image field path from the preview, as a public image does', () => {
    const node: FieldNode = { ...base, kind: 'image' };
    expect(thumbnailAddressOf(node, '/images/a.png', PREVIEW)).toBe(
      `${PREVIEW}/images/a.png`,
    );
  });

  it('reads a staged upload as it is, with no preview', () => {
    const node: FieldNode = { ...base, kind: 'image' };
    expect(thumbnailAddressOf(node, STAGED, undefined)).toBe(STAGED);
    expect(thumbnailAddressOf(node, STAGED, PREVIEW)).toBe(STAGED);
  });

  it.each([
    ['no name after the folder', 'http://cms.localhost:4400/media/staging/'],
    [
      'a name with a folder in it',
      'http://cms.localhost:4400/media/staging/a/b.png',
    ],
    ['a query', 'http://cms.localhost:4400/media/staging/a.png?x=1'],
    ['a fragment', 'http://cms.localhost:4400/media/staging/a.png#x'],
    ['another folder', 'http://cms.localhost:4400/media/staged/a.png'],
    ['another scheme', 'ftp://cms.localhost:4400/media/staging/a.png'],
  ])('does not read %s as a staged upload', (_name, value) => {
    const node: FieldNode = { ...base, kind: 'image' };
    expect(thumbnailAddressOf(node, value, PREVIEW)).toBeUndefined();
  });

  it('gives no thumbnail to a path that does not start with a slash', () => {
    const node: FieldNode = { ...base, kind: 'image' };
    expect(
      thumbnailAddressOf(node, '../../assets/a.png', PREVIEW),
    ).toBeUndefined();
    expect(thumbnailAddressOf(node, 'images/a.png', PREVIEW)).toBeUndefined();
  });

  it('gives no thumbnail without a preview origin', () => {
    const node: FieldNode = { ...base, kind: 'string', publicImage: true };
    expect(
      thumbnailAddressOf(node, '/images/a.png', undefined),
    ).toBeUndefined();
  });

  it('gives no thumbnail to a string that is not a public image, nor to a value that is not text', () => {
    const plain: FieldNode = { ...base, kind: 'string' };
    expect(thumbnailAddressOf(plain, '/images/a.png', PREVIEW)).toBeUndefined();
    const image: FieldNode = { ...base, kind: 'image' };
    expect(thumbnailAddressOf(image, null, PREVIEW)).toBeUndefined();
    expect(thumbnailAddressOf(image, 1, PREVIEW)).toBeUndefined();
  });
});
