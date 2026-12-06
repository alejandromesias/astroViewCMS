import { describe, expect, it } from 'vitest';
import { getPath, isRefusedKey, setPath } from './paths.ts';

describe('getPath', () => {
  it('reads a value by string and number keys, and returns the root for an empty path', () => {
    const root = { title: 'A', tags: ['x', { name: 'y' }] };
    expect(getPath(root, [])).toBe(root);
    expect(getPath(root, ['title'])).toBe('A');
    expect(getPath(root, ['tags', 1, 'name'])).toBe('y');
  });

  it('returns undefined for an absent key, and for a step through a value that is not an object', () => {
    const root = { title: 'A', tags: ['x'], empty: null };
    expect(getPath(root, ['missing'])).toBeUndefined();
    expect(getPath(root, ['title', 'length'])).toBeUndefined();
    expect(getPath(root, ['empty', 'deeper'])).toBeUndefined();
    expect(getPath(root, ['tags', 5])).toBeUndefined();
  });

  it.each([
    'hasOwnProperty',
    'valueOf',
    'constructor',
    'toString',
    '__proto__',
  ])('does not read the inherited member %s', (key) => {
    expect(getPath({ title: 'A' }, [key])).toBeUndefined();
  });

  it.each(['__proto__', 'constructor', 'toString'])(
    'refuses %s even when the object has it as an own key',
    (key) => {
      const root: Record<string, unknown> = JSON.parse(
        `{"${key}": {"inner": 1}}`,
      );
      expect(getPath(root, [key])).toBeUndefined();
      expect(getPath(root, [key, 'inner'])).toBeUndefined();
    },
  );
});

describe('isRefusedKey', () => {
  it('refuses the keys that could change a prototype or call one, and no other', () => {
    expect(
      ['__proto__', 'constructor', 'toString'].map((key) => isRefusedKey(key)),
    ).toStrictEqual([true, true, true]);
    expect(
      ['title', 'valueOf', 'hasOwnProperty', ''].map((key) =>
        isRefusedKey(key),
      ),
    ).toStrictEqual([false, false, false, false]);
  });
});

describe('setPath', () => {
  it('returns a copy with the value at the path, and leaves the input as it was', () => {
    const root = { title: 'A', body: { text: 'x' } };
    const next = setPath(root, ['body', 'text'], 'y');
    expect(next).toStrictEqual({ title: 'A', body: { text: 'y' } });
    expect(root).toStrictEqual({ title: 'A', body: { text: 'x' } });
  });

  it('copies only the containers on the path, so the other branches keep their identity', () => {
    const other = { n: 1 };
    const root = { title: 'A', other };
    const next = setPath(root, ['title'], 'B') as typeof root;
    expect(next.title).toBe('B');
    expect(next.other).toBe(other);
  });

  it('keeps keys the schema does not know, including an own __proto__ key', () => {
    const root: Record<string, unknown> = JSON.parse(
      '{"title":"A","legacy":{"n":1},"__proto__":{"kept":true}}',
    );
    const next = setPath(root, ['title'], 'B') as Record<string, unknown>;
    expect(next.legacy).toStrictEqual({ n: 1 });
    expect(Object.hasOwn(next, '__proto__')).toBe(true);
    expect(
      Object.getOwnPropertyDescriptor(next, '__proto__')?.value,
    ).toStrictEqual({ kept: true });
    expect(Object.getPrototypeOf(next)).toBe(Object.prototype);
  });

  it.each(['__proto__', 'constructor', 'toString'])(
    'refuses the key %s at the root and below, and changes nothing',
    (key) => {
      const root = { a: { b: 1 } };
      expect(() => setPath(root, [key], 1)).toThrowError(
        new Error(`refused path key "${key}"`),
      );
      expect(() => setPath(root, ['a', key], 1)).toThrowError(
        new Error(`refused path key "${key}"`),
      );
      expect(root).toStrictEqual({ a: { b: 1 } });
    },
  );

  it('creates a missing container: an array for a number key, an object for a string key', () => {
    expect(setPath({}, ['items', 0, 'name'], 'x')).toStrictEqual({
      items: [{ name: 'x' }],
    });
    expect(setPath({}, ['a', 'b'], 1)).toStrictEqual({ a: { b: 1 } });
    const sparse = setPath({}, ['items', 1], 'x') as { items: unknown[] };
    expect(sparse.items[0]).toBeUndefined();
  });

  it('keeps an array an array when it changes one item', () => {
    expect(setPath({ tags: ['a', 'b'] }, ['tags', 1], 'c')).toStrictEqual({
      tags: ['a', 'c'],
    });
  });

  it('replaces a value that is not an object on the way down', () => {
    expect(setPath({ a: 'text' }, ['a', 'b'], 1)).toStrictEqual({
      a: { b: 1 },
    });
  });

  it('returns the value itself for an empty path', () => {
    expect(setPath({ a: 1 }, [], 'whole')).toBe('whole');
  });
});
