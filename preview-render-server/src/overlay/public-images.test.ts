import { describe, expect, it } from 'vitest';
import { publicImageErrors } from './public-images.ts';

const BLOCK_IMAGE = { type: 'string', ui: { widget: 'public-image' } };

/** A landing-like schema: a marked image, a list of blocks, and a union of block types picked by `type`. */
const schema = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    image: BLOCK_IMAGE,
    blocks: { type: 'array', items: { $ref: '#/$defs/block' } },
  },
  $defs: {
    block: {
      oneOf: [
        {
          type: 'object',
          properties: { type: { const: 'banner' }, image: BLOCK_IMAGE },
        },
        {
          type: 'object',
          properties: { type: { const: 'text' }, body: { type: 'string' } },
        },
      ],
      cmsDiscriminator: 'type',
    },
  },
};

const hasFile = (file: string) => file === '/images/ok.png';

describe('publicImageErrors (3.5d)', () => {
  it('names the path of each public image that fails: an empty value, and a file that is not there', () => {
    const errors = publicImageErrors(
      {
        image: '',
        blocks: [
          { type: 'banner', image: '/images/ok.png' },
          { type: 'banner', image: '/images/no.png' },
        ],
      },
      schema,
      hasFile,
    );
    expect(errors).toStrictEqual([
      { path: ['image'], message: 'choose an image' },
      {
        path: ['blocks', 1, 'image'],
        message: 'the image is not in the public folder',
      },
    ]);
  });

  it('does not check a string the schema does not mark as a public image', () => {
    const errors = publicImageErrors(
      { title: '', blocks: [{ type: 'text', body: '' }] },
      schema,
      () => false,
    );
    expect(errors).toStrictEqual([]);
  });

  it('a value that names no branch of the union is not read as one', () => {
    const errors = publicImageErrors(
      { blocks: [{ type: 'gallery', image: '' }] },
      schema,
      () => false,
    );
    expect(errors).toStrictEqual([]);
  });

  it('checks nothing without a schema', () => {
    expect(
      publicImageErrors({ image: '' }, undefined, () => false),
    ).toStrictEqual([]);
  });

  it('an absent public image is not an error: only a value that is there is checked', () => {
    expect(
      publicImageErrors({ title: 'T' }, schema, () => false),
    ).toStrictEqual([]);
  });
});
