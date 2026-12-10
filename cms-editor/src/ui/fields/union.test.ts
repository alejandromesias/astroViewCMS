import type { FieldNode } from 'cms-contract';
import { describe, expect, it } from 'vitest';
import {
  branchOf,
  firstEmptyRequiredOf,
  keyOf,
  newBlockOf,
  type UnionBranch,
  type UnionNode,
} from './union.ts';

/** The discriminator field of a branch: hidden and required, as the field tree builds it. */
function discriminatorOf(): FieldNode {
  return {
    path: 'blocks[].type',
    key: 'type',
    label: 'Type',
    hidden: true,
    required: true,
    kind: 'string',
  };
}

/** A union of a list's blocks: a text block with a required title and an optional body, and a count block. */
function blocksUnion(): UnionNode {
  return {
    path: 'blocks[]',
    label: 'Blocks',
    hidden: false,
    kind: 'union',
    discriminator: 'type',
    branches: [
      {
        type: 'text',
        fields: [
          discriminatorOf(),
          {
            path: 'blocks[].title',
            key: 'title',
            label: 'Title',
            hidden: false,
            required: true,
            kind: 'string',
          },
          {
            path: 'blocks[].body',
            key: 'body',
            label: 'Body',
            hidden: false,
            kind: 'text',
          },
        ],
      },
      {
        type: 'count',
        fields: [
          discriminatorOf(),
          {
            path: 'blocks[].count',
            key: 'count',
            label: 'Count',
            hidden: false,
            required: true,
            kind: 'number',
          },
        ],
      },
    ],
  };
}

/** The branch of a type in a union. Each test builds its own union, so this finds the branch of that one. */
function branchNamed(node: UnionNode, type: string): UnionBranch {
  const branch = node.branches.find((item) => item.type === type);
  if (branch === undefined) throw new Error(`no branch ${type}`);
  return branch;
}

describe('firstEmptyRequiredOf: the first empty required field of a new block (WORKPLAN 3.4f)', () => {
  /** A branch with a required number, then a required title, then a required json field. */
  function branchWith(fields: FieldNode[]): UnionBranch {
    return { type: 'text', fields: [discriminatorOf(), ...fields] };
  }

  it('is the first required field that holds no value: an empty text, not a number at zero', () => {
    const node = blocksUnion();
    expect(
      firstEmptyRequiredOf(node, node.branches[0] as UnionBranch),
    ).toStrictEqual(['title']);
    expect(
      firstEmptyRequiredOf(node, node.branches[1] as UnionBranch),
    ).toBeUndefined();
  });

  it('names a required field by its own key, dots included, not by the last part of its path (3.5d)', () => {
    const node = blocksUnion();
    const branch = branchWith([
      {
        kind: 'string',
        path: 'blocks[].a.b',
        key: 'a.b',
        label: 'A',
        hidden: false,
        required: true,
      },
    ]);
    expect(firstEmptyRequiredOf(node, branch)).toStrictEqual(['a.b']);
  });

  it('skips a required field that holds a value (zero, false, an enum option) and an optional empty one', () => {
    const node = blocksUnion();
    const branch = branchWith([
      {
        path: 'blocks[].count',
        key: 'count',
        label: 'Count',
        hidden: false,
        required: true,
        kind: 'number',
      },
      {
        path: 'blocks[].flag',
        key: 'flag',
        label: 'Flag',
        hidden: false,
        required: true,
        kind: 'boolean',
      },
      {
        path: 'blocks[].note',
        key: 'note',
        label: 'Note',
        hidden: false,
        kind: 'string',
      },
      {
        path: 'blocks[].title',
        key: 'title',
        label: 'Title',
        hidden: false,
        required: true,
        kind: 'string',
      },
    ]);
    expect(firstEmptyRequiredOf(node, branch)).toStrictEqual(['title']);
  });

  it('treats a null json field as empty, and a hidden field as not shown', () => {
    const node = blocksUnion();
    expect(
      firstEmptyRequiredOf(
        node,
        branchWith([
          {
            path: 'blocks[].hidden',
            key: 'hidden',
            label: 'Hidden',
            hidden: true,
            required: true,
            kind: 'string',
          },
          {
            path: 'blocks[].data',
            key: 'data',
            label: 'Data',
            hidden: false,
            required: true,
            kind: 'json',
          },
        ]),
      ),
    ).toStrictEqual(['data']);
  });

  it('searches a group, required or not, down to its empty required field', () => {
    const node = blocksUnion();
    const branch = branchWith([
      {
        path: 'blocks[].seo',
        key: 'seo',
        label: 'Seo',
        hidden: false,
        kind: 'group',
        fields: [
          {
            path: 'blocks[].seo.title',
            key: 'title',
            label: 'Title',
            hidden: false,
            required: true,
            kind: 'string',
          },
        ],
      },
    ]);
    expect(firstEmptyRequiredOf(node, branch)).toStrictEqual(['seo', 'title']);
  });

  it('a required group with no fields holds no empty field', () => {
    const node = blocksUnion();
    const branch = branchWith([
      {
        path: 'blocks[].seo',
        key: 'seo',
        label: 'Seo',
        hidden: false,
        required: true,
        kind: 'group',
        fields: [],
      },
    ]);
    expect(firstEmptyRequiredOf(node, branch)).toBeUndefined();
  });

  it('a required group whose required fields hold values is skipped, and the search goes on', () => {
    const node = blocksUnion();
    const branch = branchWith([
      {
        path: 'blocks[].seo',
        key: 'seo',
        label: 'Seo',
        hidden: false,
        required: true,
        kind: 'group',
        fields: [
          {
            path: 'blocks[].seo.count',
            key: 'count',
            label: 'Count',
            hidden: false,
            required: true,
            kind: 'number',
          },
        ],
      },
      {
        path: 'blocks[].title',
        key: 'title',
        label: 'Title',
        hidden: false,
        required: true,
        kind: 'string',
      },
    ]);
    expect(firstEmptyRequiredOf(node, branch)).toStrictEqual(['title']);
  });

  it('is undefined when every required field has a value', () => {
    const node = blocksUnion();
    const branch = branchWith([
      {
        path: 'blocks[].count',
        key: 'count',
        label: 'Count',
        hidden: false,
        required: true,
        kind: 'number',
      },
    ]);
    expect(firstEmptyRequiredOf(node, branch)).toBeUndefined();
  });
});

describe('branchOf: the branch a block names by its discriminator (WORKPLAN 3.4c)', () => {
  it.each(['text', 'count'])(
    'finds the branch of a block of type %s',
    (type) => {
      const node = blocksUnion();
      expect(branchOf(node, { type, title: 'Hi' })).toBe(
        branchNamed(node, type),
      );
    },
  );

  it.each<[string, unknown]>([
    ['no value', undefined],
    ['null', null],
    ['a string', 'text'],
    ['a number', 3],
    ['an array', [{ type: 'text' }]],
    ['an object with no discriminator', { title: 'Hi' }],
    ['an object with an unknown type', { type: 'quote' }],
    ['an object with another case of a type', { type: 'Text' }],
    ['an object with a type that is not a string', { type: ['text'] }],
  ])('names no branch for %s', (_name, value) => {
    expect(branchOf(blocksUnion(), value)).toBeUndefined();
  });

  it('reads the discriminator only as an own property of the block', () => {
    const inherited: unknown = Object.create({ type: 'text' });
    expect(branchOf(blocksUnion(), inherited)).toBeUndefined();
  });

  it('reads the discriminator the union names, not another key', () => {
    const node: UnionNode = { ...blocksUnion(), discriminator: 'kind' };
    expect(branchOf(node, { type: 'text' })).toBeUndefined();
    expect(branchOf(node, { kind: 'text' })).toBe(branchNamed(node, 'text'));
  });
});

describe('keyOf: the key a block field is read by (WORKPLAN 3.4c, 3.5d)', () => {
  it("reads the field's own key", () => {
    const node = blocksUnion();
    const [, title] = branchNamed(node, 'text').fields;
    if (title === undefined) throw new Error('no title field');
    expect(keyOf(title)).toBe('title');
  });

  it('reads a key with a dot, or an empty key, as that whole key', () => {
    const fields = [
      {
        kind: 'string',
        path: 'blocks[].a.b',
        key: 'a.b',
        label: 'A',
        hidden: false,
      },
      { kind: 'string', path: 'blocks[].', key: '', label: '', hidden: false },
    ] as const;
    expect(fields.map((field) => keyOf(field))).toStrictEqual(['a.b', '']);
  });

  it('refuses a node with no key, instead of guessing one from its path', () => {
    const item = {
      kind: 'string',
      path: 'blocks[]',
      label: 'Blocks',
      hidden: false,
    } as const;
    expect(() => keyOf(item)).toThrow('a field of an object has no key');
  });
});

describe('newBlockOf: the block a new row of a branch starts as (WORKPLAN 3.4c)', () => {
  it('starts a required json field at the empty value of its JSON type, so a non-nullable object is not null (3.4e)', () => {
    const node: UnionNode = {
      ...blocksUnion(),
      branches: [
        {
          type: 'card',
          fields: [
            discriminatorOf(),
            {
              path: 'blocks[].meta',
              key: 'meta',
              label: 'Meta',
              hidden: false,
              required: true,
              kind: 'json',
              jsonType: 'object',
            },
            {
              path: 'blocks[].tags',
              key: 'tags',
              label: 'Tags',
              hidden: false,
              required: true,
              kind: 'json',
              jsonType: 'array',
            },
            {
              path: 'blocks[].extra',
              key: 'extra',
              label: 'Extra',
              hidden: false,
              required: true,
              kind: 'json',
            },
          ],
        },
      ],
    };
    expect(newBlockOf(node, branchNamed(node, 'card'))).toStrictEqual({
      type: 'card',
      meta: {},
      tags: [],
      extra: null,
    });
  });

  it('sets the discriminator to the branch type, and each required field to its initial value', () => {
    const node = blocksUnion();
    expect(newBlockOf(node, branchNamed(node, 'text'))).toStrictEqual({
      type: 'text',
      title: '',
    });
    expect(newBlockOf(node, branchNamed(node, 'count'))).toStrictEqual({
      type: 'count',
      count: 0,
    });
  });

  it('leaves out an optional field, and a branch with no required field has only its type', () => {
    const node = blocksUnion();
    expect(
      Object.hasOwn(newBlockOf(node, branchNamed(node, 'text')), 'body'),
    ).toBe(false);
    const bare: UnionNode = {
      ...node,
      branches: [{ type: 'divider', fields: [] }],
    };
    expect(newBlockOf(bare, branchNamed(bare, 'divider'))).toStrictEqual({
      type: 'divider',
    });
  });

  it('starts each required field from the value of its kind', () => {
    const node: UnionNode = {
      ...blocksUnion(),
      branches: [
        {
          type: 'form',
          fields: [
            {
              path: 'blocks[].flag',
              key: 'flag',
              label: 'Flag',
              hidden: false,
              required: true,
              kind: 'boolean',
            },
            {
              path: 'blocks[].pick',
              key: 'pick',
              label: 'Pick',
              hidden: false,
              required: true,
              kind: 'enum',
              options: ['first', 'second'],
            },
            {
              path: 'blocks[].items',
              key: 'items',
              label: 'Items',
              hidden: false,
              required: true,
              kind: 'list',
              item: {
                path: 'blocks[].items[]',
                label: 'Items',
                hidden: false,
                kind: 'string',
              },
            },
          ],
        },
      ],
    };
    expect(newBlockOf(node, branchNamed(node, 'form'))).toStrictEqual({
      type: 'form',
      flag: false,
      pick: 'first',
      items: [],
    });
  });

  it('keeps a required field named like an object property as a field of its own', () => {
    const node: UnionNode = {
      ...blocksUnion(),
      branches: [
        {
          type: 'odd',
          fields: [
            {
              path: 'blocks[].constructor',
              key: 'constructor',
              label: 'Constructor',
              hidden: false,
              required: true,
              kind: 'string',
            },
          ],
        },
      ],
    };
    const block = newBlockOf(node, branchNamed(node, 'odd'));
    expect(Object.hasOwn(block, 'constructor')).toBe(true);
    expect(block).toStrictEqual({ type: 'odd', constructor: '' });
  });

  it('does not let a required discriminator field override the branch type', () => {
    const node: UnionNode = {
      ...blocksUnion(),
      branches: [{ type: 'text', fields: [discriminatorOf()] }],
    };
    expect(newBlockOf(node, branchNamed(node, 'text'))).toStrictEqual({
      type: 'text',
    });
  });

  it('fills a required group with its required fields, and leaves out its optional fields and its optional groups', () => {
    const node: UnionNode = {
      ...blocksUnion(),
      branches: [
        {
          type: 'link',
          fields: [
            discriminatorOf(),
            {
              path: 'blocks[].button',
              key: 'button',
              label: 'Button',
              hidden: false,
              required: true,
              kind: 'group',
              fields: [
                {
                  path: 'blocks[].button.label',
                  key: 'label',
                  label: 'Label',
                  hidden: false,
                  required: true,
                  kind: 'string',
                },
                {
                  path: 'blocks[].button.link',
                  key: 'link',
                  label: 'Link',
                  hidden: false,
                  kind: 'string',
                },
              ],
            },
            {
              path: 'blocks[].extra',
              key: 'extra',
              label: 'Extra',
              hidden: false,
              kind: 'group',
              fields: [
                {
                  path: 'blocks[].extra.note',
                  key: 'note',
                  label: 'Note',
                  hidden: false,
                  required: true,
                  kind: 'string',
                },
              ],
            },
          ],
        },
      ],
    };
    expect(newBlockOf(node, branchNamed(node, 'link'))).toStrictEqual({
      type: 'link',
      button: { label: '' },
    });
  });

  it('fills a required group inside a required group, and starts a required json field at null', () => {
    const node: UnionNode = {
      ...blocksUnion(),
      branches: [
        {
          type: 'deep',
          fields: [
            discriminatorOf(),
            {
              path: 'blocks[].outer',
              key: 'outer',
              label: 'Outer',
              hidden: false,
              required: true,
              kind: 'group',
              fields: [
                {
                  path: 'blocks[].outer.inner',
                  key: 'inner',
                  label: 'Inner',
                  hidden: false,
                  required: true,
                  kind: 'group',
                  fields: [
                    {
                      path: 'blocks[].outer.inner.deep',
                      key: 'deep',
                      label: 'Deep',
                      hidden: false,
                      required: true,
                      kind: 'string',
                    },
                  ],
                },
              ],
            },
            {
              path: 'blocks[].meta',
              key: 'meta',
              label: 'Meta',
              hidden: false,
              required: true,
              kind: 'json',
            },
          ],
        },
      ],
    };
    expect(newBlockOf(node, branchNamed(node, 'deep'))).toStrictEqual({
      type: 'deep',
      outer: { inner: { deep: '' } },
      meta: null,
    });
  });
});
