import { describe, expect, it } from 'vitest';
import { emptyPublicImages } from './public-images.ts';

const PUBLIC_IMAGE = { type: 'string', ui: { widget: 'public-image' } };

/** A collection entry as schema.json holds it: the schema, with the site's hints. */
const entry = (
  properties: Record<string, unknown>,
  extra: Record<string, unknown> = {},
) => ({
  schema: { type: 'object', properties, ...extra },
});

/** A landing-like collection: a list of blocks, each one of a union picked by `type`. */
const landing = entry({
  title: { type: 'string' },
  blocks: {
    type: 'array',
    items: {
      oneOf: [
        {
          type: 'object',
          properties: { type: { const: 'text' }, body: { type: 'string' } },
        },
        {
          type: 'object',
          properties: { type: { const: 'cta' }, image: PUBLIC_IMAGE },
        },
      ],
      cmsDiscriminator: 'type',
    },
  },
});

describe('emptyPublicImages (3.5d)', () => {
  it('names the block and the field of an empty public image in a list of blocks', () => {
    expect(
      emptyPublicImages(
        {
          title: 'T',
          blocks: [
            { type: 'text', body: 'x' },
            { type: 'cta', image: '' },
          ],
        },
        landing,
        'json',
      ),
    ).toStrictEqual([
      {
        path: ['blocks', 1, 'image'],
        message: 'Block 2 (cta): image is missing',
      },
    ]);
  });

  it('checks a public image in the frontmatter of a Markdown document, with no block label', () => {
    const post = entry({ image: PUBLIC_IMAGE, title: { type: 'string' } });
    expect(
      emptyPublicImages({ image: '', title: 'T' }, post, 'md'),
    ).toStrictEqual([{ path: ['image'], message: 'image is missing' }]);
  });

  it('checks an MDX document the same way', () => {
    const post = entry({ image: PUBLIC_IMAGE });
    expect(emptyPublicImages({ image: '' }, post, 'mdx')).toStrictEqual([
      { path: ['image'], message: 'image is missing' },
    ]);
  });

  it("checks a public image inside a group, at the group's path", () => {
    const page = entry({
      seo: { type: 'object', properties: { image: PUBLIC_IMAGE } },
    });
    expect(
      emptyPublicImages({ seo: { image: '' } }, page, 'json'),
    ).toStrictEqual([{ path: ['seo', 'image'], message: 'image is missing' }]);
  });

  it('names each empty image of a list of images by its place in the list', () => {
    const services = entry({
      images: { type: 'array', items: PUBLIC_IMAGE },
    });
    expect(
      emptyPublicImages(
        { images: ['/images/a.png', '', ''] },
        services,
        'json',
      ),
    ).toStrictEqual([
      { path: ['images', 1], message: 'image 2 is missing' },
      { path: ['images', 2], message: 'image 3 is missing' },
    ]);
  });

  it('passes a nullable public image that is null, and refuses one that is empty', () => {
    const page = entry({
      image: { anyOf: [PUBLIC_IMAGE, { type: 'null' }] },
    });
    expect(emptyPublicImages({ image: null }, page, 'json')).toStrictEqual([]);
    expect(emptyPublicImages({ image: '' }, page, 'json')).toStrictEqual([
      { path: ['image'], message: 'image is missing' },
    ]);
  });

  it('does not check a hint inside an ordinary union, which the editor shows as json', () => {
    const page = entry({
      extra: {
        anyOf: [
          { type: 'object', properties: { image: PUBLIC_IMAGE } },
          { type: 'object', properties: { other: { type: 'number' } } },
        ],
      },
    });
    expect(
      emptyPublicImages({ extra: { image: '' } }, page, 'json'),
    ).toStrictEqual([]);
  });

  it('refuses an empty image() field too, and passes it when it is set', () => {
    const page = entry({ cover: { type: 'string', cms: 'image' } });
    expect(emptyPublicImages({ cover: '' }, page, 'json')).toStrictEqual([
      { path: ['cover'], message: 'cover is missing' },
    ]);
    expect(emptyPublicImages({ cover: 'a.png' }, page, 'json')).toStrictEqual(
      [],
    );
  });

  it('does not check a string the schema does not mark, even when it is empty', () => {
    const page = entry({ title: { type: 'string' } });
    expect(emptyPublicImages({ title: '' }, page, 'json')).toStrictEqual([]);
  });

  it('passes a public image that is set, and one the document does not have', () => {
    expect(
      emptyPublicImages(
        { blocks: [{ type: 'cta', image: '/images/cta.png' }] },
        landing,
        'json',
      ),
    ).toStrictEqual([]);
    expect(emptyPublicImages({ title: 'T' }, landing, 'json')).toStrictEqual(
      [],
    );
  });

  it('gives no block label to a union whose discriminator names no branch, and checks nothing in it', () => {
    expect(
      emptyPublicImages(
        { blocks: [{ type: 'gallery', image: '' }] },
        landing,
        'json',
      ),
    ).toStrictEqual([]);
  });

  it('gives no block label to a union that is not a list item', () => {
    const page = entry({
      hero: {
        oneOf: [
          {
            type: 'object',
            properties: { type: { const: 'cta' }, image: PUBLIC_IMAGE },
          },
        ],
        cmsDiscriminator: 'type',
      },
    });
    expect(
      emptyPublicImages({ hero: { type: 'cta', image: '' } }, page, 'json'),
    ).toStrictEqual([{ path: ['hero', 'image'], message: 'image is missing' }]);
  });

  it('checks nothing without a schema entry, and nothing when the data is not an object', () => {
    expect(emptyPublicImages({ image: '' }, undefined, 'json')).toStrictEqual(
      [],
    );
    expect(emptyPublicImages('text', landing, 'json')).toStrictEqual([]);
    expect(emptyPublicImages(null, landing, 'json')).toStrictEqual([]);
  });
});
