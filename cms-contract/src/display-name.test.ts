import { describe, expect, it } from 'vitest';
import { documentDisplayName } from './display-name.ts';

describe('documentDisplayName', () => {
  it.each<[string, unknown, string]>([
    ['the title', { title: 'Ana', name: 'Other' }, 'Ana'],
    ['the name when there is no title', { name: 'Kofi', body: 'hi' }, 'Kofi'],
    [
      'the first string field when there is neither',
      { count: 3, label: 'Shelf', body: 'x' },
      'Shelf',
    ],
    ['the title only if it is a string', { title: 3, name: 'Ana' }, 'Ana'],
    [
      'the next rule when the title is empty',
      { title: '', name: 'Ana' },
      'Ana',
    ],
    [
      'the next rule when the title is blank',
      { title: '   ', name: 'Ana' },
      'Ana',
    ],
    ['the value as it is, untrimmed', { title: ' Ana ' }, ' Ana '],
    [
      'the first string field, skipping an empty one',
      { note: '', label: 'Shelf' },
      'Shelf',
    ],
  ])('uses %s', (_name, value, expected) => {
    expect(documentDisplayName(value, 'id')).toBe(expected);
  });

  it.each<[string, unknown]>([
    ['no string field', { count: 3, flag: true }],
    ['an empty object', {}],
    ['a null', null],
    ['a string', 'Ana'],
    ['an array of strings', ['Ana']],
  ])('falls back to the id for %s', (_name, value) => {
    expect(documentDisplayName(value, 'authors/ana')).toBe('authors/ana');
  });

  it('reads a hostile key as data: a __proto__ or constructor field is a field', () => {
    expect(documentDisplayName(JSON.parse('{"__proto__": "Ana"}'), 'id')).toBe(
      'Ana',
    );
    expect(
      documentDisplayName(JSON.parse('{"constructor": "Kofi"}'), 'id'),
    ).toBe('Kofi');
  });

  it('does not read a title or name inherited from the prototype', () => {
    const inherited = Object.create({
      title: 'Inherited',
      name: 'Inherited',
    }) as Record<string, unknown>;
    expect(documentDisplayName(inherited, 'id')).toBe('id');
  });
});
