import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { type FieldNode, type FieldTree, fieldTree } from './field-tree.ts';

/** A document as the field tree takes it (its format and flags), so the tests need no other package's types. */
type DocumentRecord = Parameters<typeof fieldTree>[0]['document'] & {
  readonly key: string;
};

/** A collection entry in schema.json, as far as these tests read it. */
type CollectionEntry = { readonly schema?: Obj };

type Obj = Record<string, unknown>;

/** The sample bundle of cms-server (its fixture, written by the build). Read by a relative path, not imported:
 *  cms-server never imports the editor, and the editor reads the sample's files only. */
const FIXTURE = path.resolve(
  import.meta.dirname,
  '../../cms-server/test/fixtures/bundle',
);

/** The tree of one field `x` of an object schema, in a json document. */
function nodeOf(field: unknown): FieldNode {
  const tree = fieldTree({
    document: { format: 'json' },
    entry: { schema: { type: 'object', properties: { x: field } } },
  });
  const node = tree.fields[0];
  if (node === undefined) throw new Error('the tree has no field x');
  return unkeyed(node);
}

/** The fields of an object schema, in a json document. */
function fieldsOf(schema: unknown): readonly FieldNode[] {
  return fieldTree({
    document: { format: 'json' },
    entry: { schema },
  }).fields.map(unkeyed);
}

/** A node without its raw key, all the way down. These tests state a node's shape; the key has its own tests (3.5d). */
function unkeyed(node: FieldNode): FieldNode {
  const { key: _key, ...rest } = node;
  switch (node.kind) {
    case 'group':
      return { ...rest, fields: node.fields.map(unkeyed) } as FieldNode;
    case 'list':
      return { ...rest, item: unkeyed(node.item) } as FieldNode;
    case 'union':
      return {
        ...rest,
        branches: node.branches.map((branch) => ({
          ...branch,
          fields: branch.fields.map(unkeyed),
        })),
      } as FieldNode;
    default:
      return rest as FieldNode;
  }
}

/** A field and every node below it, depth first. */
function allNodes(nodes: readonly FieldNode[]): FieldNode[] {
  return nodes.flatMap((node) => [node, ...childrenOf(node)]);
}

function childrenOf(node: FieldNode): FieldNode[] {
  switch (node.kind) {
    case 'list':
      return allNodes([node.item]);
    case 'group':
      return allNodes(node.fields);
    case 'union':
      return node.branches.flatMap((branch) => allNodes(branch.fields));
    default:
      return [];
  }
}

/** The node at a path, in the whole tree. */
function at(tree: FieldTree, nodePath: string): FieldNode | undefined {
  const node = allNodes(tree.fields).find((item) => item.path === nodePath);
  return node === undefined ? undefined : unkeyed(node);
}

function isObj(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Every field path of a schema, by the walk of WORKPLAN 2.14c: each property, the items of an array (`[]`), and the
 *  properties of each union branch at the same path. Written here, apart from the editor, so that the test checks the
 *  tree against the schema and not against itself. */
function schemaPaths(node: unknown, prefix = ''): string[] {
  if (!isObj(node)) return [];
  const out: string[] = [];
  if (isObj(node.properties)) {
    for (const [key, child] of Object.entries(node.properties)) {
      const own = prefix === '' ? key : `${prefix}.${key}`;
      out.push(own, ...schemaPaths(child, own));
    }
  }
  if (isObj(node.items)) {
    const own = `${prefix}[]`;
    out.push(own, ...schemaPaths(node.items, own));
  }
  if (Array.isArray(node.oneOf)) {
    for (const branch of node.oneOf) out.push(...schemaPaths(branch, prefix));
  }
  return out;
}

describe('fieldTree: the node kind of each schema shape (PHASE-3-DESIGN 5.2)', () => {
  it.each<[string, unknown, string]>([
    ['a string', { type: 'string' }, 'string'],
    [
      'a textarea widget',
      { type: 'string', ui: { widget: 'textarea' } },
      'text',
    ],
    [
      'a markdown widget',
      { type: 'string', ui: { widget: 'markdown' } },
      'markdown',
    ],
    [
      'the public-image widget, which stays a string',
      { type: 'string', ui: { widget: 'public-image' } },
      'string',
    ],
    [
      'a widget the editor does not know, which is ignored',
      { type: 'string', ui: { widget: 'slider' } },
      'string',
    ],
    ['a date marker', { type: 'string', cms: 'date' }, 'date'],
    ['an image marker', { type: 'string', cms: 'image' }, 'image'],
    [
      'a reference marker',
      { type: 'string', cms: 'reference', collection: 'authors' },
      'reference',
    ],
    ['an enum of strings', { type: 'string', enum: ['a', 'b'] }, 'enum'],
    ['a number', { type: 'number' }, 'number'],
    ['an integer', { type: 'integer' }, 'number'],
    ['a boolean', { type: 'boolean' }, 'boolean'],
    [
      'an array with items',
      { type: 'array', items: { type: 'string' } },
      'list',
    ],
    ['an object with properties', { type: 'object', properties: {} }, 'group'],
    [
      'a union with a discriminator',
      {
        oneOf: [
          {
            type: 'object',
            properties: { type: { type: 'string', const: 'a' } },
          },
        ],
        cmsDiscriminator: 'type',
      },
      'union',
    ],
    ['a nullable string', { type: ['string', 'null'] }, 'string'],
    ['a nullable date', { type: ['string', 'null'], cms: 'date' }, 'date'],
  ])('gives %s its kind', (_name, field, kind) => {
    expect(nodeOf(field).kind).toBe(kind);
  });

  it.each<[string, unknown]>([
    ['a node with no type', {}],
    ['a null only', { type: 'null' }],
    ['two types that are not null', { type: ['string', 'number'] }],
    ['a $ref that names nothing', { $ref: '#/$defs/missing' }],
    [
      'a oneOf with no cmsDiscriminator',
      { oneOf: [{ type: 'object', properties: { type: { const: 'a' } } }] },
    ],
    ['an anyOf', { anyOf: [{ type: 'string' }], cmsDiscriminator: 'type' }],
  ])('gives %s the json kind, with no json type (3.4e)', (_name, field) => {
    expect(nodeOf(field)).toStrictEqual({
      kind: 'json',
      path: 'x',
      label: 'X',
      hidden: false,
    });
  });

  it.each<[string, unknown, string]>([
    [
      'a record: an object with no properties',
      { type: 'object', propertyNames: { type: 'string' } },
      'object',
    ],
    ['an array with no items', { type: 'array' }, 'array'],
    [
      'an array whose items are not a schema',
      { type: 'array', items: true },
      'array',
    ],
    [
      'a cms marker the editor does not know',
      { type: 'string', cms: 'slug' },
      'string',
    ],
    [
      'a cms marker on an array',
      { type: 'array', items: { type: 'string' }, cms: 'image' },
      'array',
    ],
    ['an integer with a cms marker', { type: 'integer', cms: 'x' }, 'integer'],
    [
      'a reference with no collection',
      { type: 'string', cms: 'reference' },
      'string',
    ],
    ['a date on a number', { type: 'number', cms: 'date' }, 'number'],
    ['an enum on a number', { type: 'number', enum: [1, 2] }, 'number'],
    ['an enum on a boolean', { type: 'boolean', enum: [true] }, 'boolean'],
    [
      'an enum with a value that is not a string',
      { type: 'string', enum: ['a', 1] },
      'string',
    ],
    ['an empty enum', { type: 'string', enum: [] }, 'string'],
  ])(
    'gives %s the json kind, with the json type its schema names (3.4e)',
    (_name, field, jsonType) => {
      expect(nodeOf(field)).toStrictEqual({
        kind: 'json',
        path: 'x',
        label: 'X',
        hidden: false,
        jsonType,
      });
    },
  );

  it('gives a property whose schema is not an object the json kind at its path', () => {
    expect(nodeOf(true)).toStrictEqual({
      kind: 'json',
      path: 'x',
      label: 'X',
      hidden: false,
    });
  });

  it('gives a json field for a whole document whose entry is missing, unusable or has no schema', () => {
    const whole = { kind: 'json', path: '', label: 'Document', hidden: false };
    expect(
      fieldTree({ document: { format: 'json' }, entry: undefined }).fields,
    ).toStrictEqual([whole]);
    expect(
      fieldTree({ document: { format: 'json' }, entry: 'nope' }).fields,
    ).toStrictEqual([whole]);
    expect(
      fieldTree({ document: { format: 'json' }, entry: null }).fields,
    ).toStrictEqual([whole]);
    expect(
      fieldTree({ document: { format: 'json' }, entry: { error: 'no export' } })
        .fields,
    ).toStrictEqual([whole]);
    expect(
      fieldTree({ document: { format: 'json' }, entry: { schema: [] } }).fields,
    ).toStrictEqual([whole]);
    expect(
      fieldTree({
        document: { format: 'json' },
        entry: { schema: { type: 'object' } },
      }).fields,
    ).toStrictEqual([whole]);
    expect(
      fieldTree({
        document: { format: 'json' },
        entry: { schema: { type: 'string' } },
      }).fields,
    ).toStrictEqual([whole]);
  });
});

describe('fieldTree: labels, hidden fields and order', () => {
  it('labels a field by ui.label, else by its key made readable', () => {
    const schema = {
      type: 'object',
      properties: {
        meta_title: { type: 'string' },
        'call-to-action': { type: 'string' },
        URL: { type: 'string' },
        a__b: { type: 'string' },
        _lead: { type: 'string' },
        titled: { type: 'string', ui: { label: 'Heading' } },
        bad: { type: 'string', ui: { label: 3 } },
      },
    };
    expect(fieldsOf(schema).map((node) => node.label)).toStrictEqual([
      'Meta title',
      'Call to action',
      'URL',
      'A b',
      'Lead',
      'Heading',
      'Bad',
    ]);
  });

  it('keeps a hidden field, marked hidden, and treats only the boolean true as hidden', () => {
    const schema = {
      type: 'object',
      properties: {
        secret: { type: 'string', ui: { hidden: true } },
        loose: { type: 'string', ui: { hidden: 'yes' } },
      },
    };
    expect(
      fieldsOf(schema).map((node) => [node.path, node.hidden]),
    ).toStrictEqual([
      ['secret', true],
      ['loose', false],
    ]);
  });

  it("keeps the schema's property order", () => {
    const schema = {
      type: 'object',
      properties: {
        z: { type: 'string' },
        a: { type: 'string' },
        m: { type: 'string' },
      },
    };
    expect(fieldsOf(schema).map((node) => node.path)).toStrictEqual([
      'z',
      'a',
      'm',
    ]);
  });

  it('gives a list item the label of its list, and a nested group its own paths', () => {
    const schema = {
      type: 'object',
      properties: {
        tags: { type: 'array', items: { type: 'string' } },
        site: { type: 'object', properties: { base_url: { type: 'string' } } },
      },
    };
    const tree = fieldTree({ document: { format: 'json' }, entry: { schema } });
    expect(at(tree, 'tags[]')).toStrictEqual({
      kind: 'string',
      path: 'tags[]',
      label: 'Tags',
      hidden: false,
    });
    expect(at(tree, 'site.base_url')).toStrictEqual({
      kind: 'string',
      path: 'site.base_url',
      label: 'Base url',
      hidden: false,
    });
  });
});

describe('fieldTree: the shape of each node', () => {
  it('gives an enum its options, a reference its collection', () => {
    expect(nodeOf({ type: 'string', enum: ['a', 'b'] })).toStrictEqual({
      kind: 'enum',
      path: 'x',
      label: 'X',
      hidden: false,
      options: ['a', 'b'],
    });
    expect(
      nodeOf({ type: 'string', cms: 'reference', collection: 'authors' }),
    ).toStrictEqual({
      kind: 'reference',
      path: 'x',
      label: 'X',
      hidden: false,
      collection: 'authors',
    });
  });

  it('gives a list its item, a union its discriminator and branches, each branch listing its fields', () => {
    const schema = {
      type: 'object',
      properties: {
        blocks: {
          type: 'array',
          items: {
            oneOf: [
              {
                type: 'object',
                properties: {
                  type: { type: 'string', const: 'banner' },
                  title: { type: 'string' },
                },
              },
            ],
            cmsDiscriminator: 'type',
          },
        },
      },
    };
    expect(
      fieldTree({ document: { format: 'json' }, entry: { schema } }).fields.map(
        unkeyed,
      ),
    ).toStrictEqual([
      {
        kind: 'list',
        path: 'blocks',
        label: 'Blocks',
        hidden: false,
        item: {
          kind: 'union',
          path: 'blocks[]',
          label: 'Blocks',
          hidden: false,
          discriminator: 'type',
          branches: [
            {
              type: 'banner',
              fields: [
                {
                  kind: 'string',
                  path: 'blocks[].type',
                  label: 'Type',
                  hidden: true,
                },
                {
                  kind: 'string',
                  path: 'blocks[].title',
                  label: 'Title',
                  hidden: false,
                },
              ],
            },
          ],
        },
      },
    ]);
  });

  it('gives a nested group and its list items their full paths', () => {
    const field = {
      type: 'object',
      properties: {
        a: {
          type: 'object',
          properties: {
            b: {
              type: 'array',
              items: { type: 'object', properties: { c: { type: 'string' } } },
            },
          },
        },
      },
    };
    expect(allNodes([nodeOf(field)]).map((node) => node.path)).toStrictEqual([
      'x',
      'x.a',
      'x.a.b',
      'x.a.b[]',
      'x.a.b[].c',
    ]);
  });

  it('reads the keys __proto__, constructor and toString as fields', () => {
    const schema = JSON.parse(
      '{"type":"object","properties":{"__proto__":{"type":"string"},"constructor":{"type":"number"},"toString":{"type":"boolean"}}}',
    );
    expect(
      fieldsOf(schema).map((node) => [node.path, node.kind]),
    ).toStrictEqual([
      ['__proto__', 'string'],
      ['constructor', 'number'],
      ['toString', 'boolean'],
    ]);
  });
});

describe('fieldTree: unions (cmsDiscriminator)', () => {
  const branch = (properties: unknown): unknown => ({
    type: 'object',
    properties,
  });

  it('takes each branch type from the constant of its discriminator', () => {
    const union = nodeOf({
      oneOf: [
        branch({ kind: { const: 'a' } }),
        branch({ kind: { const: 'b' } }),
      ],
      cmsDiscriminator: 'kind',
    });
    expect(union).toMatchObject({
      kind: 'union',
      discriminator: 'kind',
      branches: [{ type: 'a' }, { type: 'b' }],
    });
  });

  it.each<[string, unknown]>([
    [
      'a branch whose discriminator has no constant',
      {
        oneOf: [branch({ kind: { type: 'string' } })],
        cmsDiscriminator: 'kind',
      },
    ],
    [
      'a branch that is not an object',
      { oneOf: [true], cmsDiscriminator: 'kind' },
    ],
    [
      'a branch with no properties',
      { oneOf: [{ type: 'object' }], cmsDiscriminator: 'kind' },
    ],
    ['an empty oneOf', { oneOf: [], cmsDiscriminator: 'kind' }],
    [
      'a discriminator that is not a string',
      { oneOf: [branch({ kind: { const: 'a' } })], cmsDiscriminator: 1 },
    ],
    [
      'a discriminator that the branch does not declare, though Object.prototype has it',
      { oneOf: [branch({})], cmsDiscriminator: 'toString' },
    ],
    [
      'one bad branch among good ones',
      {
        oneOf: [branch({ kind: { const: 'a' } }), true],
        cmsDiscriminator: 'kind',
      },
    ],
  ])('gives json for %s', (_name, field) => {
    expect(nodeOf(field).kind).toBe('json');
  });

  it('gives a branch named constructor its constant', () => {
    const union = nodeOf({
      oneOf: [branch({ constructor: { const: 'a' } })],
      cmsDiscriminator: 'constructor',
    });
    expect(union).toMatchObject({
      kind: 'union',
      discriminator: 'constructor',
      branches: [{ type: 'a' }],
    });
  });
});

describe('fieldTree: $ref into $defs', () => {
  it('follows a $ref into $defs, and the node keywords that sit beside it win', () => {
    const schema = {
      type: 'object',
      properties: { day: { $ref: '#/$defs/day', ui: { label: 'Published' } } },
      $defs: { day: { type: 'string', cms: 'date' } },
    };
    expect(fieldsOf(schema)).toStrictEqual([
      { kind: 'date', path: 'day', label: 'Published', hidden: false },
    ]);
  });

  it.each<[string, unknown]>([
    ['a $ref outside $defs', { $ref: '#/definitions/day' }],
    ['a $defs name that is not in $defs', { $ref: '#/$defs/constructor' }],
    ['a $defs entry that is not a schema', { $ref: '#/$defs/flag' }],
  ])('gives json for %s', (_name, field) => {
    const schema = {
      type: 'object',
      properties: { x: field },
      $defs: { flag: true },
    };
    expect(fieldsOf(schema)).toStrictEqual([
      { kind: 'json', path: 'x', label: 'X', hidden: false },
    ]);
  });

  it('cuts a cycle: the recursive field is json, and the tree stays finite', () => {
    const schema = {
      type: 'object',
      properties: { self: { $ref: '#/$defs/node' } },
      $defs: {
        node: {
          type: 'object',
          properties: { child: { $ref: '#/$defs/node' } },
        },
      },
    };
    expect(fieldsOf(schema)).toStrictEqual([
      {
        kind: 'group',
        path: 'self',
        label: 'Self',
        hidden: false,
        fields: [
          { kind: 'json', path: 'self.child', label: 'Child', hidden: false },
        ],
      },
    ]);
  });

  it('cuts a cycle that runs through a nullable $ref too', () => {
    const schema = {
      type: 'object',
      properties: { self: { $ref: '#/$defs/node' } },
      $defs: {
        node: {
          type: 'object',
          properties: {
            child: { anyOf: [{ $ref: '#/$defs/node' }, { type: 'null' }] },
          },
        },
      },
    };
    expect(fieldsOf(schema)).toStrictEqual([
      {
        kind: 'group',
        path: 'self',
        label: 'Self',
        hidden: false,
        fields: [
          { kind: 'json', path: 'self.child', label: 'Child', hidden: false },
        ],
      },
    ]);
  });
});

/** A schema with a string `title` and a list of objects with a string `text`. */
function lineBreakSchema(): unknown {
  return {
    type: 'object',
    properties: {
      title: { type: 'string' },
      blocks: {
        type: 'array',
        items: { type: 'object', properties: { text: { type: 'string' } } },
      },
    },
  };
}

describe('fieldTree: line breaks in a value (PHASE-3-DESIGN 5.2)', () => {
  it.each(['a\nb', 'a\r\nb', 'a\rb'])(
    'makes a string whose value holds a line break (%j) text',
    (text) => {
      const tree = fieldTree({
        document: { format: 'json' },
        entry: { schema: lineBreakSchema() },
        value: { title: text },
      });
      expect(at(tree, 'title')?.kind).toBe('text');
    },
  );

  it('keeps a string with no line break, and a backslash n in its text, a string', () => {
    const tree = fieldTree({
      document: { format: 'json' },
      entry: { schema: lineBreakSchema() },
      value: { title: 'a\\nb' },
    });
    expect(at(tree, 'title')?.kind).toBe('string');
  });

  it('applies to the items of a list that hold a line break', () => {
    const tree = fieldTree({
      document: { format: 'json' },
      entry: { schema: lineBreakSchema() },
      value: { blocks: [{ text: 'one' }, { text: 'two\nthree' }] },
    });
    expect(
      allNodes(tree.fields).map((node) => [node.path, node.kind]),
    ).toStrictEqual([
      ['title', 'string'],
      ['blocks', 'list'],
      ['blocks[]', 'group'],
      ['blocks[].text', 'text'],
    ]);
  });

  it('changes nothing when the line break is in a field the schema does not name; a value that is not an object is a json document', () => {
    const plain = fieldTree({
      document: { format: 'json' },
      entry: { schema: lineBreakSchema() },
      value: 'a\nb',
    });
    const other = fieldTree({
      document: { format: 'json' },
      entry: { schema: lineBreakSchema() },
      value: { other: 'a\nb' },
    });
    expect(plain.fields).toStrictEqual([
      { kind: 'json', path: '', label: 'Document', hidden: false },
    ]);
    expect(at(other, 'title')?.kind).toBe('string');
  });

  it('keeps an enum an enum with a line break in its value', () => {
    const tree = fieldTree({
      document: { format: 'json' },
      entry: {
        schema: {
          type: 'object',
          properties: { kind: { type: 'string', enum: ['a\nb'] } },
        },
      },
      value: { kind: 'a\nb' },
    });
    expect(at(tree, 'kind')?.kind).toBe('enum');
  });
});

describe('fieldTree: the body of a Markdown or MDX document', () => {
  it('gives a Markdown document a markdown body outside its fields', () => {
    const tree = fieldTree({ document: { format: 'md' }, entry: undefined });
    expect(tree.body).toStrictEqual({
      kind: 'markdown',
      path: 'body',
      label: 'Body',
      hidden: false,
    });
  });

  it('notes that an MDX body is previewed after a save', () => {
    const tree = fieldTree({ document: { format: 'mdx' }, entry: undefined });
    expect(tree.body).toStrictEqual({
      kind: 'markdown',
      path: 'body',
      label: 'Body',
      hidden: false,
      note: 'body-preview-after-save',
    });
  });

  it.each<DocumentRecord['format']>(['json', 'yaml', 'toml', 'other'])(
    'gives a %s document no body',
    (format) => {
      expect(
        fieldTree({ document: { format }, entry: undefined }).body,
      ).toBeUndefined();
    },
  );

  it('notes a body that is read at build time as rebuilt, not as previewed', () => {
    const tree = fieldTree({
      document: { format: 'mdx', buildTimeFields: ['*'] },
      entry: undefined,
    });
    expect(tree.body?.note).toBe('applies-after-rebuild');
  });
});

describe('fieldTree: build-time fields (D1)', () => {
  it('notes every field of a document listed as the whole file ("*")', () => {
    const schema = {
      type: 'object',
      properties: {
        title: { type: 'string' },
        site: { type: 'object', properties: { base: { type: 'string' } } },
      },
    };
    const tree = fieldTree({
      document: { format: 'json', buildTimeFields: ['*'] },
      entry: { schema },
    });
    expect(allNodes(tree.fields).map((node) => node.note)).toStrictEqual([
      'applies-after-rebuild',
      'applies-after-rebuild',
      'applies-after-rebuild',
    ]);
  });

  it('notes a listed field, the group above it and the fields under it, and no other', () => {
    const schema = {
      type: 'object',
      properties: {
        site: {
          type: 'object',
          properties: {
            base_url: { type: 'string' },
            base_path: { type: 'string' },
          },
        },
        sitemap: { type: 'string' },
        title: { type: 'string' },
      },
    };
    const tree = fieldTree({
      document: { format: 'json', buildTimeFields: ['site.base_url'] },
      entry: { schema },
    });
    expect(
      allNodes(tree.fields).map((node) => [node.path, node.note]),
    ).toStrictEqual([
      ['site', 'applies-after-rebuild'],
      ['site.base_url', 'applies-after-rebuild'],
      ['site.base_path', undefined],
      ['sitemap', undefined],
      ['title', undefined],
    ]);
  });

  it('notes the items of a listed list', () => {
    const schema = {
      type: 'object',
      properties: {
        blocks: {
          type: 'array',
          items: { type: 'object', properties: { title: { type: 'string' } } },
        },
        other: { type: 'string' },
      },
    };
    const tree = fieldTree({
      document: { format: 'json', buildTimeFields: ['blocks'] },
      entry: { schema },
    });
    expect(
      allNodes(tree.fields).map((node) => [node.path, node.note]),
    ).toStrictEqual([
      ['blocks', 'applies-after-rebuild'],
      ['blocks[]', 'applies-after-rebuild'],
      ['blocks[].title', 'applies-after-rebuild'],
      ['other', undefined],
    ]);
  });

  it('notes the whole-file json node of a data document when any of its fields is read at build time', () => {
    const listed = fieldTree({
      document: { format: 'json', buildTimeFields: ['site.base_url'] },
      entry: undefined,
    });
    const none = fieldTree({ document: { format: 'json' }, entry: undefined });
    expect(listed.fields).toStrictEqual([
      {
        kind: 'json',
        path: '',
        label: 'Document',
        hidden: false,
        note: 'applies-after-rebuild',
      },
    ]);
    expect(none.fields).toStrictEqual([
      { kind: 'json', path: '', label: 'Document', hidden: false },
    ]);
  });
});

/** A schema with one string field `title`. */
function titleSchema(): unknown {
  return { type: 'object', properties: { title: { type: 'string' } } };
}

describe('fieldTree: read-only documents', () => {
  it('gives a document of a read-only collection the reason "collection"', () => {
    const tree = fieldTree({
      document: { format: 'json' },
      entry: { schema: titleSchema(), readOnly: true },
    });
    expect(tree.readOnly).toBe('collection');
  });

  it('gives a document whose format is not written the reason "format"', () => {
    const tree = fieldTree({
      document: { format: 'toml', editable: false },
      entry: { schema: titleSchema() },
    });
    expect(tree.readOnly).toBe('format');
  });

  it('gives the collection reason first when both apply', () => {
    const tree = fieldTree({
      document: { format: 'json', editable: false },
      entry: { schema: titleSchema(), readOnly: true },
    });
    expect(tree.readOnly).toBe('collection');
  });

  it('gives an editable document no read-only reason at all', () => {
    const tree = fieldTree({
      document: { format: 'json' },
      entry: { schema: titleSchema(), readOnly: false },
    });
    expect({ ...tree, fields: tree.fields.map(unkeyed) }).toStrictEqual({
      fields: [
        { kind: 'string', path: 'title', label: 'Title', hidden: false },
      ],
    });
  });
});

describe('the sample bundle', () => {
  it('gives a node for every field of every editable sample document; the four data documents give json', async () => {
    const documents = JSON.parse(
      await readFile(path.join(FIXTURE, 'documents.json'), 'utf8'),
    ) as DocumentRecord[];
    const schemas = JSON.parse(
      await readFile(path.join(FIXTURE, 'schema.json'), 'utf8'),
    ) as Record<string, unknown>;
    const dataDocuments: string[] = [];
    const missing: string[] = [];
    const kinds = new Set<string>();
    for (const doc of documents) {
      if (doc.editable === false) continue;
      const collection = doc.key.split('/')[0] ?? '';
      const entry: CollectionEntry | undefined = Object.hasOwn(
        schemas,
        collection,
      )
        ? (schemas[collection] as CollectionEntry)
        : undefined;
      const tree = fieldTree({ document: doc, entry });
      if (entry?.schema === undefined) {
        dataDocuments.push(
          `${doc.key}: ${tree.fields.map((node) => node.kind).join(',')}`,
        );
        continue;
      }
      const have = new Set(allNodes(tree.fields).map((node) => node.path));
      for (const fieldPath of schemaPaths(entry.schema)) {
        if (!have.has(fieldPath)) missing.push(`${doc.key}: ${fieldPath}`);
      }
      for (const node of allNodes(tree.fields)) kinds.add(node.kind);
    }
    expect(dataDocuments).toStrictEqual([
      'data:src/config/config.json: json',
      'data:src/config/menu.json: json',
      'data:src/config/social.json: json',
      'data:src/config/theme.json: json',
    ]);
    expect(missing).toStrictEqual([]);
    // The kinds the sample uses, exactly. A kind the sample starts to use (enum, say) is added here with its field.
    expect(kinds).toStrictEqual(
      new Set([
        'string',
        'text',
        'date',
        'image',
        'reference',
        'number',
        'boolean',
        'list',
        'group',
        'union',
      ]),
    );
  });

  it('gives a Markdown or MDX body to each editable Markdown document, and notes the MDX one', async () => {
    const documents = JSON.parse(
      await readFile(path.join(FIXTURE, 'documents.json'), 'utf8'),
    ) as DocumentRecord[];
    const schemas = JSON.parse(
      await readFile(path.join(FIXTURE, 'schema.json'), 'utf8'),
    ) as Record<string, unknown>;
    const withoutBody: string[] = [];
    const previewed: string[] = [];
    const bodiesOfOthers: string[] = [];
    for (const doc of documents) {
      if (doc.editable === false) continue;
      const collection = doc.key.split('/')[0] ?? '';
      const tree = fieldTree({
        document: doc,
        entry: Object.hasOwn(schemas, collection)
          ? schemas[collection]
          : undefined,
      });
      if (doc.format === 'md' || doc.format === 'mdx') {
        if (tree.body?.kind !== 'markdown') withoutBody.push(doc.key);
        if (tree.body?.note === 'body-preview-after-save')
          previewed.push(doc.key);
      } else if (tree.body !== undefined) {
        bodiesOfOthers.push(doc.key);
      }
    }
    expect(withoutBody).toStrictEqual([]);
    expect(previewed).toStrictEqual(['pages/elements']);
    expect(bodiesOfOthers).toStrictEqual([]);
  });

  it('reads the ui hints and the cms markers of the sample into their nodes', async () => {
    const schemas = JSON.parse(
      await readFile(path.join(FIXTURE, 'schema.json'), 'utf8'),
    ) as Record<string, unknown>;
    const blog = fieldTree({ document: { format: 'md' }, entry: schemas.blog });
    expect(at(blog, 'description')).toStrictEqual({
      kind: 'text',
      path: 'description',
      label: 'Description',
      hidden: false,
    });
    expect(at(blog, 'date')).toStrictEqual({
      kind: 'date',
      path: 'date',
      label: 'Date',
      hidden: false,
    });
    expect(at(blog, 'author')).toStrictEqual({
      kind: 'reference',
      path: 'author',
      label: 'Author',
      hidden: false,
      collection: 'authors',
    });
    const landing = fieldTree({
      document: { format: 'json' },
      entry: schemas.landing,
    });
    expect(at(landing, 'blocks[].title')?.label).toBe('Heading');
  });
});

describe('fieldTree: nullable fields (PHASE-3-DESIGN 5.2)', () => {
  it.each<[string, unknown, Partial<FieldNode>]>([
    [
      'an anyOf of a string and null',
      { anyOf: [{ type: 'string' }, { type: 'null' }] },
      { kind: 'string' },
    ],
    [
      'a oneOf with null first',
      { oneOf: [{ type: 'null' }, { type: 'number' }] },
      { kind: 'number' },
    ],
    [
      'a date with null in its type list',
      { type: ['string', 'null'], cms: 'date' },
      { kind: 'date' },
    ],
    [
      'an enum with null',
      { anyOf: [{ type: 'string', enum: ['a', 'b'] }, { type: 'null' }] },
      { kind: 'enum', options: ['a', 'b'] },
    ],
  ])('gives %s its kind, nullable', (_name, field, expected) => {
    expect(nodeOf(field)).toStrictEqual({
      path: 'x',
      label: 'X',
      hidden: false,
      nullable: true,
      ...expected,
    });
  });

  it('gives a nullable date the date-time flag of its format', () => {
    expect(
      nodeOf({
        anyOf: [
          { type: 'string', cms: 'date', format: 'date-time' },
          { type: 'null' },
        ],
      }),
    ).toStrictEqual({
      kind: 'date',
      dateTime: true,
      nullable: true,
      path: 'x',
      label: 'X',
      hidden: false,
    });
  });

  it('follows a $ref to a nullable schema in $defs, and the node keywords beside it win', () => {
    const tree = fieldTree({
      document: { format: 'json' },
      entry: {
        schema: {
          type: 'object',
          $defs: { title: { type: 'string', ui: { label: 'Title' } } },
          properties: {
            x: { anyOf: [{ $ref: '#/$defs/title' }, { type: 'null' }] },
          },
        },
      },
    });
    expect(tree.fields.map(unkeyed)[0]).toStrictEqual({
      kind: 'string',
      nullable: true,
      path: 'x',
      label: 'Title',
      hidden: false,
    });
  });

  it('gives a union of two schemas that are not null, and a union of null twice, the json kind', () => {
    expect(
      nodeOf({ anyOf: [{ type: 'string' }, { type: 'number' }] }),
    ).toStrictEqual({ kind: 'json', path: 'x', label: 'X', hidden: false });
    expect(
      nodeOf({ anyOf: [{ type: 'null' }, { type: 'null' }] }),
    ).toStrictEqual({ kind: 'json', path: 'x', label: 'X', hidden: false });
  });

  it('gives a field that is not nullable no nullable key at all', () => {
    expect(nodeOf({ type: 'string' })).toStrictEqual({
      kind: 'string',
      path: 'x',
      label: 'X',
      hidden: false,
    });
  });
});

describe('fieldTree: required fields, public images and date-time dates', () => {
  it('marks the fields the schema requires, and only those', () => {
    const fields = fieldsOf({
      type: 'object',
      properties: { title: { type: 'string' }, body: { type: 'string' } },
      required: ['title'],
    });
    expect(fields[0]).toStrictEqual({
      kind: 'string',
      path: 'title',
      label: 'Title',
      hidden: false,
      required: true,
    });
    expect(fields[1]).toStrictEqual({
      kind: 'string',
      path: 'body',
      label: 'Body',
      hidden: false,
    });
  });

  it('marks the fields of a nested group that the group requires', () => {
    const group = nodeOf({
      type: 'object',
      properties: { a: { type: 'string' } },
      required: ['a'],
    });
    expect(group).toStrictEqual({
      kind: 'group',
      path: 'x',
      label: 'X',
      hidden: false,
      fields: [
        {
          kind: 'string',
          path: 'x.a',
          label: 'A',
          hidden: false,
          required: true,
        },
      ],
    });
  });

  it('reads a required list that is not a list of names as no requirement', () => {
    const fields = fieldsOf({
      type: 'object',
      properties: { title: { type: 'string' } },
      required: 'title',
    });
    expect(fields[0]).toStrictEqual({
      kind: 'string',
      path: 'title',
      label: 'Title',
      hidden: false,
    });
  });

  it('gives a public-image string its flag, and a plain string none', () => {
    expect(
      nodeOf({ type: 'string', ui: { widget: 'public-image' } }),
    ).toStrictEqual({
      kind: 'string',
      publicImage: true,
      path: 'x',
      label: 'X',
      hidden: false,
    });
    expect(nodeOf({ type: 'string' })).not.toHaveProperty('publicImage');
  });

  it('gives a date-time date the dateTime flag, and a date-only one none', () => {
    expect(
      nodeOf({ type: 'string', cms: 'date', format: 'date-time' }),
    ).toStrictEqual({
      kind: 'date',
      dateTime: true,
      path: 'x',
      label: 'X',
      hidden: false,
    });
    expect(
      nodeOf({ type: 'string', cms: 'date', format: 'date' }),
    ).toStrictEqual({ kind: 'date', path: 'x', label: 'X', hidden: false });
  });
});

describe('fieldTree: values that do not fit their node (PHASE-3-DESIGN 5.3)', () => {
  it.each<[string, unknown, unknown]>([
    ['a string for a string', { type: 'string' }, 'a'],
    [
      'null for a nullable string',
      { anyOf: [{ type: 'string' }, { type: 'null' }] },
      null,
    ],
    ['a number for a number', { type: 'number' }, 3],
    ['a boolean for a boolean', { type: 'boolean' }, false],
    ['an option for an enum', { type: 'string', enum: ['a', 'b'] }, 'b'],
    [
      'an array for a list',
      { type: 'array', items: { type: 'string' } },
      ['a'],
    ],
    ['an object for a group', { type: 'object', properties: {} }, {}],
    ['no value at all', { type: 'string' }, undefined],
  ])('keeps %s as its own kind', (_name, field, value) => {
    const node = fieldTree({
      document: { format: 'json' },
      entry: { schema: { type: 'object', properties: { x: field } } },
      value: { x: value },
    }).fields.map(unkeyed)[0];
    expect(node?.kind).toBe((nodeOf(field) as { kind: string }).kind);
    expect(node).not.toHaveProperty('note');
  });

  it.each<[string, unknown, unknown]>([
    ['a number for a string', { type: 'string' }, 3],
    ['null for a string that is not nullable', { type: 'string' }, null],
    ['a string for a number', { type: 'number' }, 'three'],
    ['a string for a boolean', { type: 'boolean' }, 'true'],
    ['an option that is not in the enum', { type: 'string', enum: ['a'] }, 'c'],
    ['a string for a list', { type: 'array', items: { type: 'string' } }, 'a'],
    ['a string for a group', { type: 'object', properties: {} }, 'a'],
  ])('gives json with a note for %s', (_name, field, value) => {
    const node = fieldTree({
      document: { format: 'json' },
      entry: { schema: { type: 'object', properties: { x: field } } },
      value: { x: value },
    }).fields.map(unkeyed)[0];
    expect(node).toStrictEqual({
      kind: 'json',
      path: 'x',
      label: 'X',
      hidden: false,
      note: 'value-mismatch',
    });
  });

  it('keeps the label, the hidden flag and the required flag of a mismatched field', () => {
    const tree = fieldTree({
      document: { format: 'json' },
      entry: {
        schema: {
          type: 'object',
          properties: {
            x: { type: 'string', ui: { label: 'Name', hidden: true } },
          },
          required: ['x'],
        },
      },
      value: { x: 3 },
    });
    expect(tree.fields.map(unkeyed)[0]).toStrictEqual({
      kind: 'json',
      path: 'x',
      label: 'Name',
      hidden: true,
      required: true,
      note: 'value-mismatch',
    });
  });

  it('checks the fields of a group against the value under each key, and not the items of a list', () => {
    const tree = fieldTree({
      document: { format: 'json' },
      entry: {
        schema: {
          type: 'object',
          properties: {
            g: {
              type: 'object',
              properties: { a: { type: 'string' } },
            },
            l: { type: 'array', items: { type: 'string' } },
          },
        },
      },
      value: { g: { a: 3 }, l: ['a', 3] },
    });
    expect(at(tree, 'g.a')).toStrictEqual({
      kind: 'json',
      path: 'g.a',
      label: 'A',
      hidden: false,
      note: 'value-mismatch',
    });
    expect(at(tree, 'l')?.kind).toBe('list');
    expect(at(tree, 'l[]')?.kind).toBe('string');
  });

  it('gives the whole document json, without a note, when its value is not an object', () => {
    const tree = fieldTree({
      document: { format: 'json' },
      entry: {
        schema: { type: 'object', properties: { x: { type: 'string' } } },
      },
      value: 'not an object',
    });
    expect(tree.fields).toStrictEqual([
      { kind: 'json', path: '', label: 'Document', hidden: false },
    ]);
  });
});

describe('fieldTree: the raw key of each field (3.5d)', () => {
  it('names each field by its own key, dots and brackets included, and a list item by no key', () => {
    const tree = fieldTree({
      document: { format: 'json' },
      entry: {
        schema: {
          type: 'object',
          properties: {
            'a.b': { type: 'string' },
            'c[0]': {
              type: 'object',
              properties: { 'd.e': { type: 'string' } },
            },
            l: { type: 'array', items: { type: 'string' } },
          },
        },
      },
    });
    expect(tree.fields.map((node) => node.key)).toStrictEqual([
      'a.b',
      'c[0]',
      'l',
    ]);
    const [, group, list] = tree.fields;
    expect(
      group?.kind === 'group' ? group.fields.map((node) => node.key) : [],
    ).toStrictEqual(['d.e']);
    expect(
      list?.kind === 'list' ? list.item.key : 'a list item',
    ).toBeUndefined();
  });

  it('keeps the key of a field whose value does not fit its node', () => {
    const tree = fieldTree({
      document: { format: 'json' },
      entry: {
        schema: {
          type: 'object',
          properties: { 'a.b': { type: 'string' } },
        },
      },
      value: { 'a.b': 3 },
    });
    expect(tree.fields[0]).toMatchObject({
      kind: 'json',
      key: 'a.b',
      note: 'value-mismatch',
    });
  });
});

describe('fieldTree: a hint on a nullable wrapper (3.5d)', () => {
  it('keeps the widget of the inner schema when the wrapper holds other hints', () => {
    const tree = fieldTree({
      document: { format: 'json' },
      entry: {
        schema: {
          type: 'object',
          properties: {
            image: {
              anyOf: [
                { type: 'string', ui: { widget: 'public-image' } },
                { type: 'null' },
              ],
              ui: { label: 'Picture' },
            },
          },
        },
      },
    });
    expect(tree.fields[0]).toMatchObject({
      kind: 'string',
      label: 'Picture',
      nullable: true,
      publicImage: true,
    });
  });

  it('gives a nullable public image, when the hint sits on the wrapper as applyUiHints puts it', () => {
    const tree = fieldTree({
      document: { format: 'json' },
      entry: {
        schema: {
          type: 'object',
          properties: {
            image: {
              anyOf: [{ type: 'string' }, { type: 'null' }],
              ui: { widget: 'public-image' },
            },
          },
        },
      },
    });
    expect(tree.fields[0]).toMatchObject({
      kind: 'string',
      nullable: true,
      publicImage: true,
    });
  });
});

describe('fieldTree: the ui of a $ref merges with the target in $defs (3.5d)', () => {
  it("keeps the target's widget when the referencing node sets only a label", () => {
    const tree = fieldTree({
      document: { format: 'json' },
      entry: {
        schema: {
          type: 'object',
          properties: {
            image: { $ref: '#/$defs/img', ui: { label: 'Picture' } },
          },
          $defs: {
            img: { type: 'string', ui: { widget: 'public-image' } },
          },
        },
      },
    });
    expect(tree.fields[0]).toMatchObject({
      kind: 'string',
      label: 'Picture',
      publicImage: true,
    });
  });

  it("lets the referencing node's own widget override the target's", () => {
    const tree = fieldTree({
      document: { format: 'json' },
      entry: {
        schema: {
          type: 'object',
          properties: {
            image: {
              $ref: '#/$defs/img',
              ui: { widget: 'public-image' },
            },
          },
          $defs: {
            img: { type: 'string', ui: { widget: 'textarea' } },
          },
        },
      },
    });
    expect(tree.fields[0]).toMatchObject({
      kind: 'string',
      publicImage: true,
    });
  });
});
