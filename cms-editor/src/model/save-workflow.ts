import { computed, type ReadonlySignal, signal } from '@preact/signals';
import type { ChangedDocument, ConflictingDocument } from 'cms-contract';
import type { FieldError } from 'preview-protocol';
import {
  type FetchLike,
  getChanges,
  getDocument,
  publishChanges,
  saveChanges,
} from '../api/api.ts';
import {
  failureMessages,
  type Message,
  publishFailureMessages,
  publishMessages,
  renderFailedMessage,
  saveMessages,
} from '../api/messages.ts';
import type { DraftEntry, DraftStore } from './draft-store.ts';

export interface SaveWorkflow {
  readonly busy: ReadonlySignal<boolean>;
  readonly canSave: ReadonlySignal<boolean>;
  readonly canPublish: ReadonlySignal<boolean>;
  readonly messages: ReadonlySignal<readonly Message[]>;
  readonly changes: ReadonlySignal<readonly ChangedDocument[]>;
  readonly conflicts: ReadonlySignal<readonly ConflictingDocument[]>;
  changed(): void;
  refreshChanges(): Promise<void>;
  addConflict(conflict: ConflictingDocument): void;
  resolve(key: string, choice: 'keep' | 'discard'): Promise<void>;
  save(): Promise<void>;
  publish(): Promise<void>;
}

/** Whether a document is still the entry Save submitted. The store replaces a document's entry object on every write, even a
 *  write that brings back an earlier value, so the entry's identity is the document's version (3.5d). A value is not
 *  compared: a scalar edited 2 -> 3 -> 2 is equal to its submitted value again, and its late answer must not apply. */
function stillSubmitted(
  store: DraftStore,
  submitted: ReadonlyMap<string, DraftEntry>,
  document: string,
): boolean {
  const entry = submitted.get(document);
  return entry !== undefined && store.entry(document)?.peek() === entry;
}

export function createSaveWorkflow(deps: {
  readonly fetchImpl: FetchLike;
  readonly store: DraftStore;
  readonly ready: ReadonlySignal<boolean>;
  readonly restored?: ReadonlySignal<boolean>;
  /** The documents of a page whose newest render failed: not saved, since the preview has no render of their value (3.5d). */
  readonly renderFailed?: ReadonlySignal<readonly string[]>;
  /** Marks the fields a save refused with a 422 (5.5). */
  readonly onInvalid?: (errors: readonly FieldError[]) => void;
  /** The documents a save was accepted for: their marks from a refused save are gone (3.5d). */
  readonly onAccepted?: (documents: readonly string[]) => void;
  readonly persist: (key: string) => void;
  readonly refresh: () => Promise<void>;
  readonly resolved?: (key: string) => void;
  /** A conflicted draft was discarded: called when the discard commits, so writes made before it are dropped (3.5h). */
  readonly discarded?: (key: string) => void;
}): SaveWorkflow {
  const busy = signal(false);
  const messages = signal<readonly Message[]>([]);
  const changes = signal<readonly ChangedDocument[]>([]);
  const conflicts = signal<readonly ConflictingDocument[]>([]);
  const addConflict = (conflict: ConflictingDocument) => {
    conflicts.value = [
      ...conflicts.peek().filter((item) => item.key !== conflict.key),
      conflict,
    ];
  };
  async function refreshChanges() {
    const answer = await getChanges(deps.fetchImpl);
    if (answer.ok) changes.value = answer.body.documents;
    else messages.value = failureMessages(answer.failure);
  }
  const version = signal(0);
  const changed = () => {
    version.value += 1;
  };
  const canSave = computed(() => {
    version.value;
    return (
      deps.ready.value &&
      (deps.restored?.value ?? true) &&
      !busy.value &&
      conflicts.value.length === 0 &&
      deps.store.dirtyKeys().length > 0
    );
  });
  const canPublish = computed(() => {
    version.value;
    return (
      (deps.restored?.value ?? true) &&
      !busy.value &&
      conflicts.value.length === 0 &&
      deps.store.dirtyKeys().length === 0
    );
  });
  return {
    busy,
    canSave,
    canPublish,
    messages,
    changes,
    conflicts,
    changed,
    addConflict,
    refreshChanges,
    async resolve(key, choice) {
      const conflict = conflicts.peek().find((item) => item.key === key);
      if (conflict === undefined || busy.peek()) return;
      busy.value = true;
      try {
        let { revision, value } = conflict;
        if (revision !== null && value === undefined) {
          const answer = await getDocument(deps.fetchImpl, key);
          if (!answer.ok) {
            messages.value = failureMessages(answer.failure);
            return;
          }
          revision = answer.body.revision;
          value = answer.body.value;
        }
        deps.store.saved(key, revision, value);
        if (choice === 'discard') {
          deps.store.discard(key);
          deps.discarded?.(key);
        }
        deps.persist(key);
        conflicts.value = conflicts.peek().filter((item) => item.key !== key);
        deps.resolved?.(key);
        changed();
        await deps.refresh();
      } finally {
        busy.value = false;
      }
    },
    async save() {
      if (!canSave.peek()) return;
      busy.value = true;
      try {
        const failed = new Set(deps.renderFailed?.peek() ?? []);
        const dirty = [...deps.store.entries()].filter(
          ([, entry]) => entry.dirty,
        );
        // A document of a page whose newest render failed is not saved: the preview has no render of its value (3.5d).
        const refusals = dirty
          .filter(([document]) => failed.has(document))
          .map(([document]) => renderFailedMessage(document));
        const sent = dirty.filter(([document]) => !failed.has(document));
        const changes = sent.map(([document, entry]) => ({
          document,
          baseRevision: entry.baseRevision,
          data: entry.value,
        }));
        // The entry object each document is sent with: its version, checked when the answer comes (3.5d).
        const submitted = new Map(sent);
        if (changes.length === 0) {
          messages.value = refusals;
          return;
        }
        const answer = await saveChanges(deps.fetchImpl, { changes });
        if (!answer.ok) {
          if (answer.failure.code === 'conflict')
            for (const conflict of answer.failure.body.documents)
              addConflict(conflict);
          if (answer.failure.code === 'invalid')
            deps.onInvalid?.(
              answer.failure.body.errors
                // A document edited during the request is no longer the value that was refused: its mark would be stale,
                // and the document stays dirty for the next Save to check (3.5d).
                .filter((issue) =>
                  stillSubmitted(deps.store, submitted, issue.key),
                )
                .map((issue) => ({
                  key: issue.key,
                  path: [...issue.path],
                  message: issue.message,
                })),
            );
          messages.value = [...refusals, ...failureMessages(answer.failure)];
          return;
        }
        messages.value = [...refusals, ...saveMessages(answer.body)];
        for (const change of changes) {
          if (!Object.hasOwn(answer.body.revisions, change.document)) continue;
          const revision = answer.body.revisions[change.document];
          if (revision === undefined) continue;
          deps.store.saved(change.document, revision, change.data);
          deps.persist(change.document);
        }
        deps.onAccepted?.(changes.map((change) => change.document));
        changed();
        await deps.refresh();
        await refreshChanges();
      } finally {
        busy.value = false;
      }
    },
    async publish() {
      if (!canPublish.peek()) return;
      busy.value = true;
      try {
        const answer = await publishChanges(deps.fetchImpl);
        messages.value = answer.ok
          ? publishMessages(answer.body)
          : publishFailureMessages(answer.failure);
        if (answer.ok) {
          await deps.refresh();
          await refreshChanges();
        }
      } finally {
        busy.value = false;
      }
    },
  };
}
