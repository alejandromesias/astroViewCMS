import { computed, type ReadonlySignal, signal } from '@preact/signals';
import { type FetchLike, getDocument } from '../api/api.ts';
import { failureMessages, type Message } from '../api/messages.ts';
import type { DraftStore } from './draft-store.ts';
import type { StoredDraftRecord } from './persist.ts';

export interface DraftRestoration {
  readonly ready: ReadonlySignal<boolean>;
  readonly pending: ReadonlySignal<boolean>;
  readonly missing: ReadonlySignal<readonly StoredDraftRecord[]>;
  readonly errors: ReadonlySignal<readonly Message[]>;
  restore(): Promise<void>;
  discard(key: string): void;
}

export function createDraftRestoration(deps: {
  readonly fetchImpl: FetchLike;
  readonly store: DraftStore;
  readonly drafts: readonly StoredDraftRecord[];
  readonly remove: (key: string) => void;
  readonly changed: () => void;
  readonly conflict: (
    key: string,
    revision: string | null,
    value: unknown,
  ) => void;
}): DraftRestoration {
  const pending = signal(false);
  const ready = signal(deps.drafts.length === 0);
  const errors = signal<readonly Message[]>([]);
  const missing = signal<readonly StoredDraftRecord[]>([]);
  const discarded = new Set<string>();
  return {
    ready: computed(() => ready.value && !pending.value),
    pending,
    errors,
    missing,
    async restore() {
      if (pending.peek()) return;
      pending.value = true;
      ready.value = false;
      const failures: Message[] = [];
      const absent: StoredDraftRecord[] = [];
      try {
        for (const draft of deps.drafts) {
          if (
            discarded.has(draft.documentKey) ||
            deps.store.entry(draft.documentKey) !== undefined
          )
            continue;
          const answer = await getDocument(deps.fetchImpl, draft.documentKey);
          if (!answer.ok) {
            if (
              answer.failure.code === 'unknown-document' ||
              answer.failure.code === 'document-missing'
            )
              absent.push(draft);
            else
              failures.push(
                ...failureMessages(answer.failure).map((message) => ({
                  ...message,
                  field: draft.documentKey,
                })),
              );
            continue;
          }
          const doc = answer.body;
          const outcome = deps.store.open(
            draft.documentKey,
            { revision: doc.revision, value: doc.value },
            draft,
          );
          if (outcome === 'restored-changed')
            deps.conflict(draft.documentKey, doc.revision, doc.value);
          deps.changed();
        }
        missing.value = absent;
        errors.value = failures;
        ready.value = failures.length === 0;
      } finally {
        pending.value = false;
      }
    },
    discard(key) {
      discarded.add(key);
      deps.remove(key);
      missing.value = missing
        .peek()
        .filter((draft) => draft.documentKey !== key);
    },
  };
}
