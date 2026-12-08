import { computed, type ReadonlySignal, signal } from '@preact/signals';
import type { ChangedDocument, ConflictingDocument } from 'cms-contract';
import {
  type FetchLike,
  getChanges,
  getDocument,
  publishChanges,
  saveChanges,
} from '../api/api.ts';
import {
  failureMessages,
  imageMissingMessage,
  type Message,
  publishFailureMessages,
  publishMessages,
  renderFailedMessage,
  saveMessages,
  silentMessage,
  unverifiedMessage,
} from '../api/messages.ts';
import type { DraftStore } from './draft-store.ts';
import { NO_REFUSALS, type Refusal } from './image-marks.ts';

/** The message of a refused document, by why it is refused (3.5d). */
function refusalMessageOf(refusal: Refusal | undefined, key: string): Message {
  switch (refusal) {
    case 'error':
      return renderFailedMessage(key);
    case 'silent':
      return silentMessage(key);
    case 'unverified':
      return unverifiedMessage(key);
    default:
      return imageMissingMessage(key);
  }
}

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

export function createSaveWorkflow(deps: {
  readonly fetchImpl: FetchLike;
  readonly store: DraftStore;
  readonly ready: ReadonlySignal<boolean>;
  readonly restored?: ReadonlySignal<boolean>;
  /** The dirty documents each page refuses, by its last render: a placeholder or a failure (3.5d). */
  readonly refused?: ReadonlySignal<ReadonlyMap<string, Refusal>>;
  /** Resolves when the preview has answered the latest draft (3.5d). Undefined: nothing to wait for. */
  readonly settled?: () => Promise<void>;
  readonly persist: (key: string) => void;
  readonly refresh: () => Promise<void>;
  readonly resolved?: (key: string) => void;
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
        if (choice === 'discard') deps.store.discard(key);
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
        // Save decides on the preview's verdict for the latest values: a value changed since the last render is not sent
        // unverified (3.5d). A document of a page that shows a placeholder, or failed, is refused; the others are saved.
        if (deps.settled !== undefined) await deps.settled();
        const refused = deps.refused?.peek() ?? NO_REFUSALS;
        const dirty = [...deps.store.entries()].filter(
          ([, entry]) => entry.dirty,
        );
        const refusals = dirty
          .filter(([document]) => refused.has(document))
          .map(([document]) =>
            refusalMessageOf(refused.get(document), document),
          );
        const changes = dirty
          .filter(([document]) => !refused.has(document))
          .map(([document, entry]) => ({
            document,
            baseRevision: entry.baseRevision,
            data: entry.value,
          }));
        if (changes.length === 0) {
          messages.value = refusals;
          return;
        }
        const answer = await saveChanges(deps.fetchImpl, { changes });
        if (!answer.ok) {
          if (answer.failure.code === 'conflict')
            for (const conflict of answer.failure.body.documents)
              addConflict(conflict);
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
