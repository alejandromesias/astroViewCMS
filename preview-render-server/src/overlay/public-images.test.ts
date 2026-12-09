import { describe, expect, it } from 'vitest';
import { applyUiHints } from '../schema/ui-hints.ts';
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

describe('emptyPublicImages reads each field by its own key (3.5d)', () => {
  it('a literal key with a dot is read as that whole key, not as its last part', () => {
    const page = entry({ 'hero.image': PUBLIC_IMAGE });
    expect(emptyPublicImages({ 'hero.image': '' }, page, 'json')).toStrictEqual(
      [{ path: ['hero.image'], message: 'hero.image is missing' }],
    );
  });

  it('another value with the same last part is not marked', () => {
    const page = entry({ 'x.image': PUBLIC_IMAGE });
    expect(
      emptyPublicImages({ 'x.image': 'a.png', image: '' }, page, 'json'),
    ).toStrictEqual([]);
  });

  it('keys that hold brackets are read as those keys', () => {
    const page = entry({ 'a[]': PUBLIC_IMAGE, 'b[0]': PUBLIC_IMAGE });
    expect(
      emptyPublicImages({ 'a[]': '', 'b[0]': '' }, page, 'json'),
    ).toStrictEqual([
      { path: ['a[]'], message: 'a[] is missing' },
      { path: ['b[0]'], message: 'b[0] is missing' },
    ]);
  });

  it('a nested key with brackets is looked up by its own name', () => {
    const page = entry({
      'seo[x]': { type: 'object', properties: { image: PUBLIC_IMAGE } },
    });
    expect(
      emptyPublicImages({ 'seo[x]': { image: '' } }, page, 'json'),
    ).toStrictEqual([
      { path: ['seo[x]', 'image'], message: 'image is missing' },
    ]);
  });

  it('a hinted field under dotted keys is checked, and not skipped', () => {
    const page = entry({
      'a.b': { type: 'object', properties: { 'c.image': PUBLIC_IMAGE } },
    });
    expect(
      emptyPublicImages({ 'a.b': { 'c.image': '' } }, page, 'json'),
    ).toStrictEqual([
      { path: ['a.b', 'c.image'], message: 'c.image is missing' },
    ]);
  });
});

describe('emptyPublicImages on a hinted nullable image, through applyUiHints (3.5d)', () => {
  // The production shape: applyUiHints puts the widget on the nullable wrapper, not on the non-null branch.
  const nullable = applyUiHints(
    {
      landing: entry({
        image: { anyOf: [{ type: 'string' }, { type: 'null' }] },
      }),
    },
    { 'landing.image': { widget: 'public-image' } },
    () => {
      throw new Error('the hint names no field');
    },
  ).landing;

  it('refuses an empty string at the field path', () => {
    expect(emptyPublicImages({ image: '' }, nullable, 'json')).toStrictEqual([
      { path: ['image'], message: 'image is missing' },
    ]);
  });

  it('passes null, and a set image', () => {
    expect(emptyPublicImages({ image: null }, nullable, 'json')).toStrictEqual(
      [],
    );
    expect(
      emptyPublicImages({ image: 'a.png' }, nullable, 'json'),
    ).toStrictEqual([]);
  });
});
