import type { ImageMetadata } from 'astro';
import { describe, expect, it } from 'vitest';
import { imagePlaceholderLimit } from 'preview-protocol';
import { createOverlayContext } from './context.ts';
import {
  claimPlaceholder,
  placeholderOf,
  traceEmptyReads,
} from './placeholder.ts';

describe('traceEmptyReads and claimPlaceholder (3.4f)', () => {
  const traced = (data: unknown, document = 'landing/product') => {
    const context = createOverlayContext({ imagePlaceholders: true });
    return { context, value: traceEmptyReads(data, document, context) };
  };
  type Block = { type: string; title: string; content: string; image: string };
  const landing = (): { blocks: Block[] } => ({
    blocks: [
      { type: 'cta', title: 'Hi', content: '', image: '' },
      { type: 'workflow', title: '', content: '', image: '' },
    ],
  });
  const read = (document: string) => ({ document, claimed: false });

  it('returns the same values, and an array or object it wraps is still an array or object', () => {
    const { value } = traced(landing());
    const doc = value as { blocks: Block[] };
    expect(Array.isArray(doc.blocks)).toBe(true);
    expect(doc.blocks).toHaveLength(2);
    expect(doc.blocks[0]?.title).toBe('Hi');
    expect(doc.blocks[0]?.type).toBe('cta');
  });

  it('records one read per empty string read, with the draft document', () => {
    const { context, value } = traced(landing(), 'landing/a');
    const block = (value as { blocks: Block[] }).blocks[1];
    void block?.title;
    void block?.content;
    void block?.image;
    expect(context.emptyReads).toStrictEqual([
      read('landing/a'),
      read('landing/a'),
      read('landing/a'),
    ]);
  });

  it('records the empty reads of a nested object too', () => {
    const { context, value } = traced({ seo: { description: '' }, title: '' });
    const doc = value as { seo: { description: string }; title: string };
    void doc.seo.description;
    void doc.title;
    expect(context.emptyReads).toStrictEqual([
      read('landing/product'),
      read('landing/product'),
    ]);
  });

  it('records the empty keys of a spread of a block', () => {
    const { context, value } = traced(landing());
    const block = (value as { blocks: Block[] }).blocks[0];
    const copy = { ...block };
    expect(copy.image).toBe('');
    expect(context.emptyReads).toStrictEqual([
      read('landing/product'),
      read('landing/product'),
    ]);
  });

  it('returns the same proxy for the same object, and leaves a Date a Date', () => {
    const when = new Date(0);
    const { value } = traced({ when, blocks: [{ title: 'x' }] });
    const doc = value as { when: Date; blocks: unknown[] };
    expect(doc.blocks).toBe(doc.blocks);
    expect(doc.when).toBeInstanceOf(Date);
    expect(doc.when.getTime()).toBe(0);
  });

  it('records nothing for a read that is not an empty string', () => {
    const { context, value } = traced({ count: 0, flag: false, title: 'x' });
    const doc = value as { count: number; flag: boolean; title: string };
    void doc.count;
    void doc.flag;
    void doc.title;
    expect(context.emptyReads).toStrictEqual([]);
  });

  it('a placeholder takes the newest empty read that no placeholder has taken, and names its document', () => {
    const context = createOverlayContext({ imagePlaceholders: true });
    context.emptyReads.push(read('landing/a'), read('landing/b'));
    expect(claimPlaceholder(context, '')).toBe('landing/b');
    expect(claimPlaceholder(context, '')).toBe('landing/a');
    expect(claimPlaceholder(context, '')).toBeUndefined();
    expect(context.placeholders).toStrictEqual([
      { document: 'landing/b', src: '' },
      { document: 'landing/a', src: '' },
    ]);
  });

  it('lists one placeholder per document and src', () => {
    const context = createOverlayContext({ imagePlaceholders: true });
    context.emptyReads.push(read('landing/a'), read('landing/a'));
    claimPlaceholder(context, '');
    claimPlaceholder(context, '');
    expect(context.placeholders).toStrictEqual([
      { document: 'landing/a', src: '' },
    ]);
  });

  it('a second src of the same document is a second placeholder', () => {
    const context = createOverlayContext({ imagePlaceholders: true });
    context.emptyReads.push(read('landing/a'), read('landing/a'));
    claimPlaceholder(context, '');
    claimPlaceholder(context, 'other.png');
    expect(context.placeholders).toStrictEqual([
      { document: 'landing/a', src: '' },
      { document: 'landing/a', src: 'other.png' },
    ]);
  });

  it('a cta then a faq with an empty title in one document names the document and no field', () => {
    const { context, value } = traced(
      {
        blocks: [
          { type: 'cta', title: 'Hi', image: '' },
          { type: 'faq', title: '' },
        ],
      },
      'landing/product',
    );
    const doc = value as { blocks: Array<{ image?: string; title: string }> };
    void doc.blocks[0]?.image;
    void doc.blocks[1]?.title;
    const document = claimPlaceholder(context, '');
    expect(document).toBe('landing/product');
    expect(imagePlaceholderLimit(document ?? '')).toBe(
      'image-placeholder: landing/product',
    );
    expect(context.placeholders).toStrictEqual([
      { document: 'landing/product', src: '' },
    ]);
    expect(JSON.stringify(context.placeholders)).not.toContain('blocks');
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
