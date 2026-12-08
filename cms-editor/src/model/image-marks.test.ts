import { describe, expect, it } from 'vitest';
import type { FieldNode } from './field-tree.ts';
import {
  type ImageMarks,
  type ImageState,
  imageMarksOf,
  isImageMarked,
} from './image-marks.ts';

const base = { path: 'image', label: 'Image', hidden: false };
const IMAGE: FieldNode = { ...base, kind: 'image' };
const PUBLIC: FieldNode = { ...base, kind: 'string', publicImage: true };
const PLAIN: FieldNode = { ...base, kind: 'string' };

const state = (overrides: Partial<ImageState>): ImageState => ({
  kind: 'placeholder',
  documents: ['landing/product'],
  srcs: ['/images/missing.png'],
  ...overrides,
});

describe('imageMarksOf', () => {
  it('marks the non-empty srcs of a document the render read', () => {
    expect(
      imageMarksOf(state({ srcs: ['/a.png', ''] }), 'landing/product'),
    ).toEqual({ srcs: new Set(['/a.png']), empty: true });
  });
  it('marks nothing for a document the render did not read', () => {
    expect(imageMarksOf(state({}), 'blog/a')).toBeUndefined();
  });
  it('marks nothing for a bundle that names no src (an old bundle)', () => {
    expect(
      imageMarksOf(state({ srcs: [] }), 'landing/product'),
    ).toBeUndefined();
  });
  it('marks nothing when the state is not a placeholder, even with srcs', () => {
    expect(
      imageMarksOf(
        state({ kind: 'error', srcs: ['/a.png'] }),
        'landing/product',
      ),
    ).toBeUndefined();
    expect(
      imageMarksOf(
        state({ kind: 'none', srcs: ['/a.png'] }),
        'landing/product',
      ),
    ).toBeUndefined();
  });
});

describe('isImageMarked', () => {
  const marks: ImageMarks = {
    srcs: new Set(['/images/missing.png']),
    empty: false,
  };
  const emptyMarks: ImageMarks = { srcs: new Set(), empty: true };

  it.each([
    ['an image field', IMAGE],
    ['a public-image string', PUBLIC],
  ])('marks %s whose value is the placeholder src exactly', (_, node) => {
    expect(isImageMarked(node, '/images/missing.png', marks)).toBe(true);
  });

  it.each([
    ['a near miss (another file)', '/images/missing.jpg'],
    ['a near miss (a missing slash)', 'images/missing.png'],
    ['a value that only starts with the src', '/images/missing.png.bak'],
  ])('does not mark an image field whose value is %s', (_, value) => {
    expect(isImageMarked(IMAGE, value, marks)).toBe(false);
  });

  it('never marks a plain string, even when its value is the src', () => {
    expect(isImageMarked(PLAIN, '/images/missing.png', marks)).toBe(false);
    expect(isImageMarked(PLAIN, '', emptyMarks)).toBe(false);
  });

  it('marks an empty image field when the render used an empty src', () => {
    expect(isImageMarked(IMAGE, '', emptyMarks)).toBe(true);
    expect(isImageMarked(PUBLIC, '', emptyMarks)).toBe(true);
  });

  it('does not mark an empty image field when the render used no empty src', () => {
    expect(isImageMarked(IMAGE, '', marks)).toBe(false);
  });

  it('marks nothing without marks, and nothing for a value that is not a string', () => {
    expect(isImageMarked(IMAGE, '/images/missing.png', undefined)).toBe(false);
    expect(isImageMarked(IMAGE, undefined, emptyMarks)).toBe(false);
    expect(isImageMarked(IMAGE, null, emptyMarks)).toBe(false);
  });
});
