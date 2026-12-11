// The draft store (PHASE-3-DESIGN 5.4): one entry per document key, held in signals. An entry is
// { baseRevision, value, dirty }. `dirty` is true only when `value` differs from the base the document was
// opened with, so opening a document and saving it without an edit sends nothing.

import {
  computed,
  type ReadonlySignal,
  type Signal,
  signal,
} from '@preact/signals';
import { type FieldPath, getPath, setPath } from './paths.ts';

export interface DraftEntry {
  readonly baseRevision: string | null;
  readonly value: unknown;
  readonly dirty: boolean;
}

/** The server's copy of a document: its revision and its value. */
interface ServerDocument {
  readonly revision: string | null;
  readonly value: unknown;
}

/** A draft as persist.ts keeps it: the revision it was started from, and its value. */
export interface StoredDraft {
  readonly baseRevision: string | null;
  readonly value: unknown;
}

/** What `open` found. `fresh`: no stored draft. `restored`: the stored draft is on the server's revision.
 *  `restored-changed`: the document changed since the draft was started (the form shows "changed since you
 *  started", with "keep mine" and "discard mine"). */
type OpenOutcome = 'fresh' | 'restored' | 'restored-changed';

export interface DraftStore {
  /** Opens a document. A stored draft is restored over the server's value; without one, the entry is clean. */
  open(
    documentKey: string,
    server: ServerDocument,
    stored?: StoredDraft,
  ): OpenOutcome;
  /** The entry signal of an open document, or undefined when it is not open. Every write replaces the entry object, so an
   *  entry read earlier is an older version of the document, even when a later write brings its value back (3.5d). */
  entry(documentKey: string): ReadonlySignal<DraftEntry> | undefined;
  /** A signal of the value at one field path. It changes only when that path's value changes. */
  field(documentKey: string, path: FieldPath): ReadonlySignal<unknown>;
  /** Sets the value at a field path. Throws when the document is not open. */
  set(documentKey: string, path: FieldPath, value: unknown): void;
  /** Returns an open document to its server value (the "discard changes" of 5.4). Throws when it is not open. */
  discard(documentKey: string): void;
  /** Accept a saved snapshot as the new base, preserving edits made during the request. */
  saved(documentKey: string, revision: string | null, value: unknown): void;
  /** Every open document's entry, dirty or not. */
  entries(): ReadonlyMap<string, DraftEntry>;
  /** The keys of the documents that differ from their base. */
  dirtyKeys(): string[];
  /** The dirty keys as a signal. It notifies only when the set of dirty documents changes, so a component that reads it
   *  does not re-render on each keystroke (3.5h). */
  dirtyKeysChanged(): ReadonlySignal<readonly string[]>;
}

interface OpenDocument {
  base: ServerDocument;
  readonly entry: Signal<DraftEntry>;
}

export function createDraftStore(): DraftStore {
  const documents = new Map<string, OpenDocument>();
  // Bumped when a document opens, so the dirty list is recomputed for it.
  const membership = signal(0);
  let dirtyNow: readonly string[] = [];
  // The same array comes back while the dirty keys are unchanged, so subscribers are not notified on each write.
  const dirtySet = computed(() => {
    membership.value;
    const keys = [...documents]
      .filter(([, doc]) => doc.entry.value.dirty)
      .map(([key]) => key);
    if (!sameKeys(keys, dirtyNow)) dirtyNow = keys;
    return dirtyNow;
  });

  function openedDocument(documentKey: string): OpenDocument {
    const doc = documents.get(documentKey);
    if (doc === undefined)
      throw new Error(`document is not open: ${documentKey}`);
    return doc;
  }

  function put(
    documentKey: string,
    base: ServerDocument,
    draft: StoredDraft,
  ): void {
    const entry: DraftEntry = {
      baseRevision: draft.baseRevision,
      value: draft.value,
      dirty: !sameValue(draft.value, base.value),
    };
    const existing = documents.get(documentKey);
    if (existing === undefined) {
      documents.set(documentKey, { base, entry: signal(entry) });
      membership.value += 1;
      return;
    }
    // Reopening keeps the same signal, so subscribers see the new value.
    existing.base = base;
    existing.entry.value = entry;
  }

  return {
    open(documentKey, server, stored) {
      if (stored === undefined) {
        put(documentKey, server, {
          baseRevision: server.revision,
          value: server.value,
        });
        return 'fresh';
      }
      put(documentKey, server, stored);
      return stored.baseRevision === server.revision
        ? 'restored'
        : 'restored-changed';
    },

    entry(documentKey) {
      return documents.get(documentKey)?.entry;
    },

    field(documentKey, path) {
      const { entry } = openedDocument(documentKey);
      return computed(() => getPath(entry.value.value, path));
    },

    set(documentKey, path, value) {
      const doc = openedDocument(documentKey);
      const current = doc.entry.peek();
      const next = setPath(current.value, path, value);
      doc.entry.value = {
        baseRevision: current.baseRevision,
        value: next,
        dirty: !sameValue(next, doc.base.value),
      };
    },

    discard(documentKey) {
      const doc = openedDocument(documentKey);
      doc.entry.value = {
        baseRevision: doc.base.revision,
        value: doc.base.value,
        dirty: false,
      };
    },

    saved(documentKey, revision, value) {
      const doc = openedDocument(documentKey);
      const current = doc.entry.peek().value;
      doc.base = { revision, value };
      doc.entry.value = {
        baseRevision: revision,
        value: current,
        dirty: !sameValue(current, value),
      };
    },

    entries() {
      return new Map(
        [...documents].map(([key, doc]): [string, DraftEntry] => [
          key,
          doc.entry.peek(),
        ]),
      );
    },

    dirtyKeysChanged() {
      return dirtySet;
    },

    dirtyKeys() {
      return [...documents]
        .filter(([, doc]) => doc.entry.peek().dirty)
        .map(([key]) => key);
    },
  };
}

/** Whether two key lists hold the same keys in the same order. */
function sameKeys(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((key, index) => key === b[index]);
}

/** Structural equality of two JSON-like values: arrays by position, objects by their own keys in any order. */
function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, i) => sameValue(item, b[i]))
    );
  }
  if (!isRecord(a) || !isRecord(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && sameValue(a[key], b[key]))
  );
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;
