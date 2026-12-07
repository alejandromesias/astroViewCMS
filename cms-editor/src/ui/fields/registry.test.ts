import { describe, expect, it } from 'vitest';
import type { FieldNode } from '../../model/field-tree.ts';
import { WIDGETS, widgetOf } from './registry.ts';

const base = { path: 'x', label: 'X', hidden: false } as const;

describe('widgetOf: the widget of each field kind (PHASE-3-DESIGN 5.2, WORKPLAN 3.4a)', () => {
  it.each<[string, FieldNode, string]>([
    ['a string', { ...base, kind: 'string' }, 'text-line'],
    [
      'a public-image string',
      { ...base, kind: 'string', publicImage: true },
      'public-image',
    ],
    ['a text', { ...base, kind: 'text' }, 'text-area'],
    ['a markdown string', { ...base, kind: 'markdown' }, 'markdown'],
    ['an enum', { ...base, kind: 'enum', options: ['a'] }, 'select'],
    ['a number', { ...base, kind: 'number' }, 'number'],
    ['a boolean', { ...base, kind: 'boolean' }, 'checkbox'],
    ['a date', { ...base, kind: 'date' }, 'date'],
    ['a date-time', { ...base, kind: 'date', dateTime: true }, 'date'],
    ['an image (for now json)', { ...base, kind: 'image' }, 'json'],
    [
      'a reference (for now json)',
      { ...base, kind: 'reference', collection: 'authors' },
      'json',
    ],
    [
      'a list',
      { ...base, kind: 'list', item: { ...base, kind: 'string' } },
      'list',
    ],
    ['a group', { ...base, kind: 'group', fields: [] }, 'group'],
    [
      'a union (for now json)',
      { ...base, kind: 'union', discriminator: 'type', branches: [] },
      'json',
    ],
    ['a json field', { ...base, kind: 'json' }, 'json'],
  ])('gives %s its widget', (_name, node, widget) => {
    expect(widgetOf(node)).toBe(widget);
  });

  it('has a component for every widget', () => {
    for (const component of Object.values(WIDGETS))
      expect(component).toBeTypeOf('function');
  });
});
