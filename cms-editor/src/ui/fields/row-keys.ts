// The keys of a list's rows (WORKPLAN 3.4e). A row keeps its key while the list shows it, so a handler finds its row by the key
// and not by its place, and a write made before the next render still finds the right row. A key belongs to one array value:
// an array the form has not seen (the first render, a restore, a server revision) gets new keys for all of its rows. Pure,
// apart from the counter of the keys this registry hands out.

/** The keys of the rows of list values, each kept by the array value it belongs to. */
export interface RowKeys {
  /** The key of each row of `rows`: those recorded for this array, or new keys when it has none (or not one for each row). */
  keysOf(rows: readonly unknown[]): readonly number[];
  /** A key no row has had: for a row added to a list. */
  fresh(): number;
  /** Records the keys of an array that a write is about to store, so the render after the write finds them. */
  record(rows: readonly unknown[], keys: readonly number[]): void;
}

export function createRowKeys(): RowKeys {
  const known = new WeakMap<readonly unknown[], readonly number[]>();
  let next = 0;
  const fresh = (): number => next++;
  return {
    keysOf(rows) {
      const keys = known.get(rows);
      if (keys !== undefined && keys.length === rows.length) return keys;
      const created = rows.map(fresh);
      known.set(rows, created);
      return created;
    },
    fresh,
    record(rows, keys) {
      known.set(rows, keys);
    },
  };
}
