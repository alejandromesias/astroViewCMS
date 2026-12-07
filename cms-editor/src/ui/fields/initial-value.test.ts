import { describe, expect, it } from 'vitest';
import type { FieldNode } from '../../model/field-tree.ts';
import { initialValue } from './initial-value.ts';

const base = { path: 'x', label: 'X', hidden: false } as const;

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
