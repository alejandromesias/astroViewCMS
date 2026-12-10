import { describe, expect, it } from 'vitest';
import { createRowKeys } from './row-keys.ts';

describe('createRowKeys: the keys of a list are kept by its array (WORKPLAN 3.4e)', () => {
  it('gives each row of an array its own key, and the same keys again for the same array', () => {
    const keys = createRowKeys();
    const rows = ['a', 'b'];
    expect(keys.keysOf(rows)).toStrictEqual([0, 1]);
    expect(keys.keysOf(rows)).toStrictEqual([0, 1]);
  });

  it('gives a new array new keys for all its rows, survivors included, so no key is stale', () => {
    const keys = createRowKeys();
    keys.keysOf(['a', 'b']);
    expect(keys.keysOf(['a', 'b'])).toStrictEqual([2, 3]);
    expect(keys.keysOf(['a', 'b', 'c'])).toStrictEqual([4, 5, 6]);
  });

  it('gives an added row a key of its own when a write records the array it stores', () => {
    const keys = createRowKeys();
    const before = ['a'];
    expect(keys.keysOf(before)).toStrictEqual([0]);
    const after = ['a', 'b'];
    keys.record(after, [0, keys.fresh()]);
    expect(keys.keysOf(after)).toStrictEqual([0, 1]);
  });

  it('gives a new array new keys when the keys recorded for it do not match its rows', () => {
    const keys = createRowKeys();
    keys.keysOf(['a']);
    const mismatched = ['p', 'q'];
    keys.record(mismatched, [5]);
    expect(keys.keysOf(mismatched)).toStrictEqual([1, 2]);
  });

  it('keeps the keys of an empty array as none', () => {
    const keys = createRowKeys();
    expect(keys.keysOf([])).toStrictEqual([]);
  });
});
