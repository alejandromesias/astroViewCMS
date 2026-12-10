import type { FieldNode, JsonType } from 'cms-contract';
import { describe, expect, it } from 'vitest';
import { initialValue } from './initial-value.ts';

const base = { path: 'x', label: 'X', hidden: false } as const;

describe('initialValue: a json field starts at the empty value of its JSON type (WORKPLAN 3.4e)', () => {
  it.each<[string, JsonType, unknown]>([
    ['an object', 'object', {}],
    ['an array', 'array', []],
    ['a string', 'string', ''],
    ['a number', 'number', 0],
    ['an integer', 'integer', 0],
    ['a boolean', 'boolean', false],
  ])('starts a json field of %s from its type', (_name, jsonType, expected) => {
    const node: FieldNode = { ...base, kind: 'json', jsonType };
    expect(initialValue(node)).toStrictEqual(expected);
  });

  it('starts a json field with no single type at null', () => {
    expect(initialValue({ ...base, kind: 'json' })).toBeNull();
  });
});

describe('initialValue: the value a new row starts from, by kind (WORKPLAN 3.4b, 3.4c)', () => {
  it.each<[string, FieldNode, unknown]>([
    ['a group', { ...base, kind: 'group', fields: [] }, {}],
    [
      'a list',
      { ...base, kind: 'list', item: { ...base, kind: 'string' } },
      [],
    ],
    ['a boolean', { ...base, kind: 'boolean' }, false],
    ['a number', { ...base, kind: 'number' }, 0],
    [
      'an enum, at its first option',
      { ...base, kind: 'enum', options: ['a', 'b'] },
      'a',
    ],
    ['an enum with no options', { ...base, kind: 'enum', options: [] }, ''],
    ['a json field', { ...base, kind: 'json' }, null],
    [
      'a union',
      { ...base, kind: 'union', discriminator: 'type', branches: [] },
      null,
    ],
    ['a string', { ...base, kind: 'string' }, ''],
    ['a text', { ...base, kind: 'text' }, ''],
    ['a markdown text', { ...base, kind: 'markdown' }, ''],
    ['a date', { ...base, kind: 'date' }, ''],
    ['an image', { ...base, kind: 'image' }, ''],
    ['a reference', { ...base, kind: 'reference', collection: 'authors' }, ''],
  ])('starts %s from its value', (_name, node, expected) => {
    expect(initialValue(node)).toStrictEqual(expected);
  });
});
