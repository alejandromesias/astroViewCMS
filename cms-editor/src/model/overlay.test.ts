import { describe, expect, it } from 'vitest';
import { mergeOverlay } from './overlay.ts';

const media = (name: string) => ({
  url: `/${name}.png`,
  width: 10,
  height: 20,
  format: 'png',
});

describe('mergeOverlay', () => {
  it('lets a dirty draft replace the overlay document, and leaves a clean draft out', () => {
    const overlay = { documents: { a: 'server A', b: 'server B' }, media: {} };
    const drafts = new Map([
      ['a', { value: 'draft A', dirty: true }],
      ['b', { value: 'same as the server', dirty: false }],
    ]);
    expect(mergeOverlay(overlay, drafts, {})).toStrictEqual({
      documents: { a: 'draft A', b: 'server B' },
      media: {},
    });
  });

  it('adds a dirty draft for a document the overlay does not hold', () => {
    const overlay = { documents: { a: 'server A' }, media: {} };
    const drafts = new Map([['new.md', { value: 'fresh', dirty: true }]]);
    expect(mergeOverlay(overlay, drafts, {})).toStrictEqual({
      documents: { a: 'server A', 'new.md': 'fresh' },
      media: {},
    });
  });

  it('lets a media draft replace the overlay media entry, and keeps the rest', () => {
    const overlay = {
      documents: {},
      media: { x: media('x'), y: media('y') },
    };
    expect(
      mergeOverlay(overlay, new Map(), { y: media('y2'), z: media('z') }),
    ).toStrictEqual({
      documents: {},
      media: { x: media('x'), y: media('y2'), z: media('z') },
    });
  });

  it('keeps a document key or media ref named __proto__ or constructor as an own key', () => {
    const overlay: Parameters<typeof mergeOverlay>[0] = JSON.parse(
      '{"documents":{"__proto__":"server"},"media":{}}',
    );
    const drafts = new Map([
      ['__proto__', { value: 'draft', dirty: true }],
      ['constructor', { value: 'c', dirty: true }],
    ]);
    const mediaDrafts: Parameters<typeof mergeOverlay>[2] = JSON.parse(
      `{"__proto__": ${JSON.stringify(media('p'))}, "constructor": ${JSON.stringify(media('c'))}}`,
    );
    const merged = mergeOverlay(overlay, drafts, mediaDrafts);
    expect(
      Object.getOwnPropertyDescriptor(merged.documents, '__proto__')?.value,
    ).toBe('draft');
    expect(merged.documents.constructor).toBe('c');
    expect(Object.getPrototypeOf(merged.documents)).toBe(Object.prototype);
    expect(
      Object.getOwnPropertyDescriptor(merged.media, '__proto__')?.value,
    ).toStrictEqual(media('p'));
    expect(merged.media.constructor).toStrictEqual(media('c'));
  });

  it('does not change the overlay or the drafts it is given', () => {
    const overlay = { documents: { a: 'server A' }, media: { x: media('x') } };
    const drafts = new Map([['a', { value: 'draft A', dirty: true }]]);
    mergeOverlay(overlay, drafts, { x: media('x2') });
    expect(overlay).toStrictEqual({
      documents: { a: 'server A' },
      media: { x: media('x') },
    });
    expect(drafts.get('a')).toStrictEqual({ value: 'draft A', dirty: true });
  });
});
