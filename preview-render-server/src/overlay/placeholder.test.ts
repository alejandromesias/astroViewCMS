import type { ImageMetadata } from 'astro';
import { describe, expect, it } from 'vitest';
import { createOverlayContext } from './context.ts';
import { placeholderOf, traceEmptyReads } from './placeholder.ts';

describe('traceEmptyReads (3.4f)', () => {
  const traced = (data: unknown) => {
    const context = createOverlayContext({ imagePlaceholders: true });
    return {
      context,
      value: traceEmptyReads(data, 'landing/product', context),
    };
  };
  type Block = { type: string; title: string; content: string; image: string };
  const landing = (): { blocks: Block[] } => ({
    blocks: [
      { type: 'cta', title: 'Hi', content: '', image: '' },
      { type: 'workflow', title: '', content: '', image: '' },
    ],
  });

  it('returns the same values, and an array or object it wraps is still an array or object', () => {
    const { value } = traced(landing());
    const doc = value as { blocks: Block[] };
    expect(Array.isArray(doc.blocks)).toBe(true);
    expect(doc.blocks).toHaveLength(2);
    expect(doc.blocks[0]?.title).toBe('Hi');
    expect(doc.blocks[0]?.type).toBe('cta');
  });

  it('records the path of the last empty string read, in a block of an array', () => {
    const { context, value } = traced(landing());
    const block = (value as { blocks: Block[] }).blocks[1];
    void block?.title;
    void block?.content;
    void block?.image;
    expect(context.emptyRead).toStrictEqual({
      document: 'landing/product',
      path: 'blocks[1].image',
    });
  });

  it('keeps the last empty read when a later read is not empty', () => {
    const { context, value } = traced(landing());
    const block = (value as { blocks: Block[] }).blocks[0];
    void block?.image;
    void block?.title;
    expect(context.emptyRead?.path).toBe('blocks[0].image');
  });

  it('names a field of a nested object by its dotted path, and a root field by its key', () => {
    const { context, value } = traced({ seo: { description: '' }, title: '' });
    const doc = value as { seo: { description: string }; title: string };
    void doc.seo.description;
    expect(context.emptyRead?.path).toBe('seo.description');
    void doc.title;
    expect(context.emptyRead?.path).toBe('title');
  });

  it('reads a spread of a block in key order, so the last empty key is the one named', () => {
    const { context, value } = traced(landing());
    const block = (value as { blocks: Block[] }).blocks[0];
    const copy = { ...block };
    expect(copy.image).toBe('');
    expect(context.emptyRead?.path).toBe('blocks[0].image');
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
    expect(context.emptyRead).toBeUndefined();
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
