import type { DocumentListItem } from 'cms-contract';
import { describe, expect, it } from 'vitest';
import { choicesOf, referenceIdOf } from './reference-choices.ts';

/** A list item of the answer of GET /api/documents?collection=. */
function item(key: string, title: string, error?: true): DocumentListItem {
  return {
    key,
    revision: 'r',
    format: 'json',
    editable: true,
    buildTime: false,
    title,
    ...(error === undefined ? {} : { error }),
  };
}

describe('choicesOf: the choices of a reference (WORKPLAN 3.4d)', () => {
  it('gives each document of the collection its id as the value and its title as the name', () => {
    const documents = [
      item('authors/ana-torres', 'Ana Torres'),
      item('authors/kofi-mensah', 'Kofi Mensah'),
    ];
    expect(choicesOf('authors', documents)).toEqual([
      { id: 'ana-torres', name: 'Ana Torres' },
      { id: 'kofi-mensah', name: 'Kofi Mensah' },
    ]);
  });

  it('keeps the order of the list', () => {
    const documents = [item('authors/b', 'B'), item('authors/a', 'A')];
    expect(choicesOf('authors', documents).map((c) => c.id)).toEqual([
      'b',
      'a',
    ]);
  });

  it('leaves out the documents of other collections, and keys that only share the name', () => {
    const documents = [
      item('authors/ana', 'Ana'),
      item('blog/ana', 'Blog ana'),
      item('authorsx/ana', 'Other'),
      item('authors', 'No slash'),
      item('author/ana', 'Singular'),
    ];
    expect(choicesOf('authors', documents)).toEqual([
      { id: 'ana', name: 'Ana' },
    ]);
  });

  it('leaves out a document with no id after its collection', () => {
    expect(choicesOf('authors', [item('authors/', 'Empty id')])).toEqual([]);
  });

  it('leaves out a document the editor cannot read', () => {
    const documents = [
      item('authors/broken', 'Broken', true),
      item('authors/ana', 'Ana'),
    ];
    expect(choicesOf('authors', documents)).toEqual([
      { id: 'ana', name: 'Ana' },
    ]);
  });

  it('gives no choices for a collection with no documents', () => {
    expect(choicesOf('authors', [])).toEqual([]);
  });
});

describe('referenceIdOf: the id a reference value holds (WORKPLAN 3.4d review)', () => {
  it.each<[string, unknown, string | undefined]>([
    ['a string', 'ana-torres', 'ana-torres'],
    ['an empty string', '', ''],
    ['an object with a string id', { id: 'lena-fischer' }, 'lena-fischer'],
    ['an object with a number id', { id: 1 }, undefined],
    ['an object with no id', { name: 'Lena' }, undefined],
    ['an object whose id is inherited', Object.create({ id: 'x' }), undefined],
    ['an array', ['ana'], undefined],
    ['null', null, undefined],
    ['undefined', undefined, undefined],
    ['a number', 5, undefined],
  ])('gives %s its id', (_name, value, id) => {
    expect(referenceIdOf(value)).toBe(id);
  });
});
