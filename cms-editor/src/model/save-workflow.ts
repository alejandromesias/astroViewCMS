import { computed, type ReadonlySignal, signal } from '@preact/signals';
import { type FetchLike, publishChanges, saveChanges } from '../api/api.ts';
import {
  failureMessages,
  type Message,
  publishFailureMessages,
  publishMessages,
  saveMessages,
} from '../api/messages.ts';
import type { DraftStore } from './draft-store.ts';

export interface SaveWorkflow {
  readonly busy: ReadonlySignal<boolean>;
  readonly canSave: ReadonlySignal<boolean>;
  readonly messages: ReadonlySignal<readonly Message[]>;
  changed(): void;
  save(): Promise<void>;
  publish(): Promise<void>;
}

export function createSaveWorkflow(deps: {
  readonly fetchImpl: FetchLike;
  readonly store: DraftStore;
  readonly ready: ReadonlySignal<boolean>;
  readonly persist: (key: string) => void;
  readonly refresh: () => Promise<void>;
}): SaveWorkflow {
  const busy = signal(false);
  const messages = signal<readonly Message[]>([]);
  const version = signal(0);
  const changed = () => {
    version.value += 1;
  };
  const canSave = computed(() => {
    version.value;
    return deps.ready.value && !busy.value && deps.store.dirtyKeys().length > 0;
  });
  return {
    busy,
    canSave,
    messages,
    changed,
    async save() {
      if (!canSave.peek()) return;
      const changes = [...deps.store.entries()]
        .filter(([, entry]) => entry.dirty)
        .map(([document, entry]) => ({
          document,
          baseRevision: entry.baseRevision,
          data: entry.value,
        }));
      busy.value = true;
      try {
        const answer = await saveChanges(deps.fetchImpl, { changes });
        if (!answer.ok) {
          messages.value = failureMessages(answer.failure);
          return;
        }
        messages.value = saveMessages(answer.body);
        for (const change of changes) {
          if (!Object.hasOwn(answer.body.revisions, change.document)) continue;
          const revision = answer.body.revisions[change.document];
          if (revision === undefined) continue;
          deps.store.saved(change.document, revision, change.data);
          deps.persist(change.document);
        }
        changed();
        await deps.refresh();
      } finally {
        busy.value = false;
      }
    },
    async publish() {
      if (busy.peek()) return;
      busy.value = true;
      try {
        const answer = await publishChanges(deps.fetchImpl);
        messages.value = answer.ok
          ? publishMessages(answer.body)
          : publishFailureMessages(answer.failure);
        if (answer.ok) await deps.refresh();
      } finally {
        busy.value = false;
      }
    },
  };
}
