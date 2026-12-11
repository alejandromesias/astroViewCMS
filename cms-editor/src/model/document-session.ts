// The open document of the form (PHASE-3-DESIGN 4 and 5.4): its field tree, and the writes to its draft. The schema is read
// once (GET /api/schema); each open reads the document (GET /api/documents?key=). A document that already has a draft keeps
// it: opening it again shows the draft and does not replace it. Each write tells the shell, which sends the drafts to the
// preview.

import { computed, type ReadonlySignal, signal } from '@preact/signals';
import type { DocumentBody } from 'cms-contract';
import { type FieldTree, fieldTree } from 'cms-contract';
import type { DocumentRecord } from 'preview-contract';
import { type FetchLike, getDocument, getSchema } from '../api/api.ts';
import type { DraftStore, StoredDraft } from './draft-store.ts';
import { dataOf, isMarkdown } from './field-values.ts';
import type { FieldPath } from './paths.ts';

/** The document the form shows: its key, its format and its field tree (built from the value it was opened with). */
export interface OpenDocument {
  readonly key: string;
  /** Counts the opens of the session: each open is a new generation, even of the same key (3.4d review). */
  readonly generation: number;
  readonly format: DocumentBody['format'];
  readonly tree: FieldTree;
  /** The message of the file's parse error, when the file does not parse: the form shows it and edits nothing. */
  readonly unreadable?: string;
  readonly restoredChanged?: boolean;
}

export interface DocumentSession {
  /** The open document, or undefined before one is opened. */
  readonly current: ReadonlySignal<OpenDocument | undefined>;
  /** The draft value of the open document, whole: a Markdown document's `{ data, body }`. */
  readonly value: ReadonlySignal<unknown>;
  /** The message of the last failed open, or undefined. The open document stays as it was. */
  readonly failure: ReadonlySignal<string | undefined>;
  /** Opens a document, and reads the schema the first time. */
  open(key: string): Promise<void>;
  /** Writes a value at a path of the open document's draft (a path of the stored value), then calls `changed`. With
   *  `generation`, the write is made only while that open is still the open document: a write started for an earlier open
   *  is dropped. Returns whether the write was made. */
  write(path: FieldPath, value: unknown, generation?: number): boolean;
  resolved?(key: string): void;
  /** The document was discarded: a write made for its open before this is dropped, so an upload that started before the
   *  discard cannot write its value back (3.5h). */
  discarded?(key: string): void;
  flagRestored?(key: string): void;
}

export interface DocumentSessionDeps {
  readonly fetchImpl: FetchLike;
  readonly store: DraftStore;
  /** Called after each write, so that the shell sends the drafts to the preview. */
  readonly changed: () => void;
  /** Called after a write to the open document, with its key (3.5d). */
  readonly edited?: (key: string) => void;
  readonly storedDraft?: (key: string) => StoredDraft | undefined;
  readonly persistDraft?: (key: string) => void;
  readonly restoredChanged?: (
    key: string,
    revision: string | null,
    value: unknown,
  ) => void;
}

export function createDocumentSession(
  deps: DocumentSessionDeps,
): DocumentSession {
  const { fetchImpl, store, changed } = deps;
  const current = signal<OpenDocument | undefined>(undefined);
  const failure = signal<string | undefined>(undefined);
  /** The schema entries by collection name, once they are read. */
  let collections: ReadonlyMap<string, unknown> | undefined;
  /** The number of the newest open. An answer to an older open is dropped, so the last open the user made wins. */
  let openSeq = 0;
  /** The number of documents opened so far: the generation of the next one. */
  let openCount = 0;
  const changedDrafts = new Set<string>();

  const value = computed(() => {
    const open = current.value;
    return open === undefined ? undefined : store.entry(open.key)?.value.value;
  });

  /** The schema entries, read on the first call only. A failed read says why. */
  async function entriesOf(): Promise<
    | { readonly ok: true; readonly entries: ReadonlyMap<string, unknown> }
    | { readonly ok: false; readonly text: string }
  > {
    if (collections !== undefined) return { ok: true, entries: collections };
    const answer = await getSchema(fetchImpl);
    if (!answer.ok) return { ok: false, text: answer.failure.text };
    collections = new Map(
      answer.body.collections.map((entry) => [entry.name, entry]),
    );
    return { ok: true, entries: collections };
  }

  return {
    current,
    value,
    failure,

    async open(key) {
      const seq = ++openSeq;
      const schema = await entriesOf();
      if (seq !== openSeq) return;
      if (!schema.ok) {
        failure.value = schema.text;
        return;
      }
      const answer = await getDocument(fetchImpl, key);
      if (seq !== openSeq) return;
      if (!answer.ok) {
        failure.value = answer.failure.text;
        return;
      }
      const doc = answer.body;
      if (store.entry(doc.key) === undefined) {
        const outcome = store.open(
          doc.key,
          { revision: doc.revision ?? '', value: doc.value },
          deps.storedDraft?.(doc.key),
        );
        if (outcome === 'restored-changed') {
          changedDrafts.add(doc.key);
          deps.restoredChanged?.(doc.key, doc.revision, doc.value);
        }
        if (store.entry(doc.key)?.peek().dirty) changed();
      }
      // The tree is built from the draft, the value the form shows: a reopened document keeps what the user wrote (5.4).
      const shown = store.entry(doc.key)?.peek().value;
      // The collection is the key's first segment; a data document's key names no collection, so it has no schema.
      const collection = doc.key.split('/')[0] ?? '';
      const tree = fieldTree({
        document: recordOf(doc),
        entry: schema.entries.get(collection),
        value: dataOf(isMarkdown(doc.format), shown),
      });
      failure.value = undefined;
      current.value = {
        key: doc.key,
        generation: ++openCount,
        format: doc.format,
        tree,
        ...(changedDrafts.has(doc.key) ? { restoredChanged: true } : {}),
        ...(doc.error === undefined ? {} : { unreadable: doc.error.message }),
      };
    },

    write(path, next, generation) {
      const open = current.peek();
      if (open === undefined) return false;
      if (generation !== undefined && generation !== open.generation)
        return false;
      store.set(open.key, path, next);
      deps.persistDraft?.(open.key);
      deps.edited?.(open.key);
      changed();
      return true;
    },
    discarded(key) {
      const open = current.peek();
      if (open?.key === key)
        current.value = { ...open, generation: ++openCount };
    },
    resolved(key) {
      changedDrafts.delete(key);
      const open = current.peek();
      if (open?.key === key) {
        const { restoredChanged: _flag, ...rest } = open;
        current.value = rest;
      }
    },
    flagRestored(key) {
      changedDrafts.add(key);
    },
  };
}

/** The part of a document record the field tree reads, from the document's answer. An absent flag is left out. */
function recordOf(
  doc: DocumentBody,
): Pick<DocumentRecord, 'format' | 'editable' | 'buildTimeFields'> {
  return {
    format: doc.format,
    // A file that does not parse is not editable, but the form shows its error, not the format reason (3.4a review).
    ...(doc.editable || doc.error !== undefined
      ? {}
      : { editable: false as const }),
    ...(doc.buildTimeFields === undefined
      ? {}
      : { buildTimeFields: [...doc.buildTimeFields] }),
  };
}
