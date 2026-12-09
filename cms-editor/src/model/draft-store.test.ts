import { effect } from '@preact/signals';
import { describe, expect, it } from 'vitest';
import { createDraftStore } from './draft-store.ts';

describe('createDraftStore: open', () => {
  it('opens a document without a stored draft as fresh and clean, at the server revision', () => {
    const store = createDraftStore();
    const outcome = store.open('a.md', {
      revision: 'r1',
      value: { title: 'A' },
    });
    expect(outcome).toBe('fresh');
    expect(store.entry('a.md')?.value).toStrictEqual({
      baseRevision: 'r1',
      value: { title: 'A' },
      dirty: false,
    });
  });

  it('restores a stored draft on the same revision, dirty only when it differs from the server value', () => {
    const store = createDraftStore();
    const outcome = store.open(
      'a',
      { revision: 'r1', value: { title: 'A' } },
      { baseRevision: 'r1', value: { title: 'B' } },
    );
    expect(outcome).toBe('restored');
    expect(store.entry('a')?.value).toStrictEqual({
      baseRevision: 'r1',
      value: { title: 'B' },
      dirty: true,
    });
  });

  it('restores a stored draft equal to the server value as clean, so saving sends nothing', () => {
    const store = createDraftStore();
    store.open(
      'a',
      { revision: 'r1', value: { title: 'A' } },
      { baseRevision: 'r1', value: { title: 'A' } },
    );
    expect(store.entry('a')?.value.dirty).toBe(false);
    expect(store.dirtyKeys()).toStrictEqual([]);
  });

  it('restores a stored draft on another revision as restored-changed, keeping the draft revision', () => {
    const store = createDraftStore();
    const outcome = store.open(
      'a',
      { revision: 'r2', value: { title: 'A' } },
      { baseRevision: 'r1', value: { title: 'B' } },
    );
    expect(outcome).toBe('restored-changed');
    expect(store.entry('a')?.value).toStrictEqual({
      baseRevision: 'r1',
      value: { title: 'B' },
      dirty: true,
    });
  });

  it('marks a restored-changed draft clean when it equals the server value now', () => {
    const store = createDraftStore();
    const outcome = store.open(
      'a',
      { revision: 'r2', value: { title: 'B' } },
      { baseRevision: 'r1', value: { title: 'B' } },
    );
    expect(outcome).toBe('restored-changed');
    expect(store.entry('a')?.value.dirty).toBe(false);
  });

  it('reopening keeps the same signal and replaces its value', () => {
    const store = createDraftStore();
    store.open('a', { revision: 'r1', value: { title: 'A' } });
    const first = store.entry('a');
    store.open('a', { revision: 'r9', value: { title: 'C' } });
    expect(store.entry('a')).toBe(first);
    expect(first?.value).toStrictEqual({
      baseRevision: 'r9',
      value: { title: 'C' },
      dirty: false,
    });
  });

  it('treats a document key named __proto__ as an ordinary key', () => {
    const store = createDraftStore();
    store.open('__proto__', { revision: 'r1', value: { title: 'A' } });
    expect(store.entry('__proto__')?.value.value).toStrictEqual({
      title: 'A',
    });
    expect(store.entry('constructor')).toBeUndefined();
    expect(store.dirtyKeys()).toStrictEqual([]);
  });
});

describe('createDraftStore: set and dirty', () => {
  it('makes an edited entry dirty, and clean again when the base value is set back', () => {
    const store = createDraftStore();
    store.open('a', { revision: 'r1', value: { title: 'A' } });
    store.set('a', ['title'], 'B');
    expect(store.entry('a')?.value).toStrictEqual({
      baseRevision: 'r1',
      value: { title: 'B' },
      dirty: true,
    });
    store.set('a', ['title'], 'A');
    expect(store.entry('a')?.value).toStrictEqual({
      baseRevision: 'r1',
      value: { title: 'A' },
      dirty: false,
    });
  });

  it('stays clean when a set writes the same primitive', () => {
    const store = createDraftStore();
    store.open('a', { revision: 'r1', value: { title: 'A' } });
    store.set('a', ['title'], 'A');
    expect(store.entry('a')?.value.dirty).toBe(false);
  });

  it.each([
    [
      'an equal object with its keys in another order',
      { y: [1, 2], x: 1 },
      false,
    ],
    ['an array item that differs', { y: [1, 3], x: 1 }, true],
    ['an array that is longer', { y: [1, 2, 3], x: 1 }, true],
    ['an object with one more key', { y: [1, 2], x: 1, z: null }, true],
    ['an object with one key missing', { x: 1 }, true],
    ['an array in place of an object', [], true],
    ['null in place of an object', null, true],
    [
      'an array shorter than the stored one, with its items at the start',
      { y: [1], x: 1 },
      true,
    ],
    [
      'an object with the keys of the stored array',
      { y: { 0: 1, 1: 2 }, x: 1 },
      true,
    ],
    ['a string in place of the stored array', { y: 'ab', x: 1 }, true],
  ])(
    'compares structurally: %s',
    (_label: string, candidate: unknown, dirty: boolean) => {
      const store = createDraftStore();
      store.open('a', {
        revision: 'r1',
        value: { meta: { x: 1, y: [1, 2] } },
      });
      store.set('a', ['meta'], candidate);
      expect(store.entry('a')?.value.dirty).toBe(dirty);
    },
  );

  it('treats an array and a string with the same characters as different', () => {
    const store = createDraftStore();
    store.open('a', { revision: 'r1', value: { items: 'ab' } });
    store.set('a', ['items'], ['a', 'b']);
    expect(store.entry('a')?.value.dirty).toBe(true);
  });

  it('keeps keys the schema does not know when a field is set', () => {
    const store = createDraftStore();
    store.open('a', {
      revision: 'r1',
      value: { title: 'A', legacy: { n: 1 } },
    });
    store.set('a', ['title'], 'B');
    expect(store.entry('a')?.value.value).toStrictEqual({
      title: 'B',
      legacy: { n: 1 },
    });
  });

  it('throws, naming the document, when a set is made on a document that is not open', () => {
    const store = createDraftStore();
    expect(() => store.set('missing', ['a'], 1)).toThrowError(
      new Error('document is not open: missing'),
    );
  });
});

describe('createDraftStore: discard', () => {
  it('returns a document to the server value and revision, clean', () => {
    const store = createDraftStore();
    store.open(
      'a',
      { revision: 'r2', value: { title: 'A' } },
      { baseRevision: 'r1', value: { title: 'B' } },
    );
    store.discard('a');
    expect(store.entry('a')?.value).toStrictEqual({
      baseRevision: 'r2',
      value: { title: 'A' },
      dirty: false,
    });
  });

  it('throws, naming the document, when it is not open', () => {
    const store = createDraftStore();
    expect(() => store.discard('missing')).toThrowError(
      new Error('document is not open: missing'),
    );
  });
});

describe('createDraftStore: field signals', () => {
  it('a field signal runs its readers only when its own path changes', () => {
    const store = createDraftStore();
    store.open('a', { revision: 'r1', value: { title: 'A', body: 'x' } });
    const title = store.field('a', ['title']);
    const seen: unknown[] = [];
    const dispose = effect(() => {
      seen.push(title.value);
    });
    store.set('a', ['body'], 'y');
    expect(seen).toStrictEqual(['A']);
    store.set('a', ['title'], 'B');
    expect(seen).toStrictEqual(['A', 'B']);
    dispose();
  });

  it('throws, naming the document, when a field is asked for on a document that is not open', () => {
    const store = createDraftStore();
    expect(() => store.field('missing', ['a'])).toThrowError(
      new Error('document is not open: missing'),
    );
  });
});

describe('createDraftStore: lookups', () => {
  it('has no entry for a document that is not open', () => {
    const store = createDraftStore();
    expect(store.entry('missing')).toBeUndefined();
  });

  it('lists every open entry, and only the dirty keys', () => {
    const store = createDraftStore();
    store.open('a', { revision: 'r1', value: { t: 'A' } });
    store.open('b', { revision: 'r1', value: { t: 'B' } });
    store.set('b', ['t'], 'C');
    expect([...store.entries().keys()]).toStrictEqual(['a', 'b']);
    expect(store.entries().get('b')?.dirty).toBe(true);
    expect(store.dirtyKeys()).toStrictEqual(['b']);
  });
});

describe('createDraftStore: the entry object is the version of a document (3.5d)', () => {
  it('a write makes a new entry object, also when a later write brings back the value it had', () => {
    const store = createDraftStore();
    store.open('blog/a', { revision: 'r1', value: { title: 'A' } });
    const opened = store.entry('blog/a')?.peek();
    store.set('blog/a', ['title'], 'B');
    store.set('blog/a', ['title'], 'A');
    const back = store.entry('blog/a')?.peek();
    expect(back).not.toBe(opened);
    expect(back).toMatchObject({ dirty: false, value: { title: 'A' } });
  });

  it('a scalar edited 2 -> 3 -> 2 gets a new entry object as well', () => {
    const store = createDraftStore();
    store.open('landing/product', { revision: 'r1', value: 2 });
    const opened = store.entry('landing/product')?.peek();
    store.set('landing/product', [], 3);
    store.set('landing/product', [], 2);
    expect(store.entry('landing/product')?.peek()).not.toBe(opened);
    expect(store.entry('landing/product')?.peek().value).toBe(2);
  });
});
