// Drafts in localStorage (PHASE-3-DESIGN 5.4). The key is avc:v1:<site>:<document key>; the v1 segment
// lets a later format change migrate or drop old drafts. Writes wait for a pause in typing. The pending
// write is flushed at once on pagehide, and on visibilitychange to hidden, so closing the tab keeps the last
// keystrokes. A write that fails (quota, or no storage) leaves the draft in memory and sets the status.

import { type ReadonlySignal, signal } from '@preact/signals';
import type { StoredDraft } from './draft-store.ts';

/** How long the editor waits after the last change before it writes a draft. */
export const DRAFT_WRITE_PAUSE_MS = 500;

/** 'kept': the last write worked. 'quota': the browser's storage is full. 'unavailable': there is no storage,
 *  or another write error. */
type PersistStatus = 'kept' | 'quota' | 'unavailable';

/** The part of Storage this module uses. */
export type DraftStorage = Pick<
  Storage,
  'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'
>;

type TimerHandle = ReturnType<typeof setTimeout>;

/** Everything the persister reaches outside itself. The defaults are the page's own; tests pass fakes. */
export interface DraftPersisterDeps {
  readonly storage: DraftStorage | null;
  readonly target: EventTarget;
  readonly doc: EventTarget & {
    readonly visibilityState: DocumentVisibilityState;
  };
  readonly debounceMs: number;
  readonly setTimer: (run: () => void, ms: number) => TimerHandle;
  readonly clearTimer: (handle: TimerHandle) => void;
}

export interface DraftPersister {
  /** The status of the last write. The status bar says drafts are not being kept when it is not 'kept'. */
  readonly status: ReadonlySignal<PersistStatus>;
  /** Queues a write of one document's draft. A later call for the same document replaces it. */
  schedule(documentKey: string, draft: StoredDraft): void;
  /** Removes a document's stored draft, and drops its queued write. */
  remove(documentKey: string): void;
  /** Writes every queued draft now. */
  flush(): void;
  /** Flushes, then stops listening to the page. */
  dispose(): void;
}

/** The localStorage key of one document's draft. */
export function draftStorageKey(site: string, documentKey: string): string {
  return `avc:v1:${site}:${documentKey}`;
}

/** This page's localStorage, or null when the browser does not give one (reading the property can throw). */
export function browserStorage(): DraftStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Creates the persister for one site. Writes go to storage after a pause, and on the page's hide events. */
export function createDraftPersister(
  site: string,
  deps: Partial<DraftPersisterDeps> = {},
): DraftPersister {
  const {
    storage = browserStorage(),
    target = window,
    doc = document,
    debounceMs = DRAFT_WRITE_PAUSE_MS,
    setTimer = (run, ms) => setTimeout(run, ms),
    clearTimer = (handle) => clearTimeout(handle),
  } = deps;

  const pending = new Map<string, StoredDraft>();
  const failed = new Map<string, Exclude<PersistStatus, 'kept'>>();
  const status = signal<PersistStatus>('kept');
  let timer: TimerHandle | undefined;

  function report(
    documentKey: string,
    failure?: Exclude<PersistStatus, 'kept'>,
  ): void {
    if (failure === undefined) failed.delete(documentKey);
    else failed.set(documentKey, failure);
    status.value = failed.values().next().value ?? 'kept';
  }

  function writeOne(documentKey: string, draft: StoredDraft): void {
    if (storage === null) {
      report(documentKey, 'unavailable');
      return;
    }
    try {
      storage.setItem(
        draftStorageKey(site, documentKey),
        JSON.stringify(draft),
      );
      report(documentKey);
    } catch (error) {
      // The draft stays in the draft store; the next change queues it again.
      report(documentKey, isQuotaError(error) ? 'quota' : 'unavailable');
    }
  }

  function flush(): void {
    if (timer !== undefined) clearTimer(timer);
    timer = undefined;
    for (const [documentKey, draft] of pending) writeOne(documentKey, draft);
    pending.clear();
  }

  function schedule(documentKey: string, draft: StoredDraft): void {
    pending.set(documentKey, draft);
    if (timer !== undefined) clearTimer(timer);
    timer = setTimer(flush, debounceMs);
  }

  function remove(documentKey: string): void {
    pending.delete(documentKey);
    if (storage === null) return;
    try {
      storage.removeItem(draftStorageKey(site, documentKey));
      report(documentKey);
    } catch {
      report(documentKey, 'unavailable');
    }
  }

  const onVisibilityChange = (): void => {
    if (doc.visibilityState === 'hidden') flush();
  };
  target.addEventListener('pagehide', flush);
  doc.addEventListener('visibilitychange', onVisibilityChange);

  return {
    status,
    schedule,
    remove,
    flush,
    dispose() {
      flush();
      target.removeEventListener('pagehide', flush);
      doc.removeEventListener('visibilitychange', onVisibilityChange);
    },
  };
}

const QUOTA_ERROR_NAMES: ReadonlySet<string> = new Set([
  'QuotaExceededError',
  'NS_ERROR_DOM_QUOTA_REACHED',
]);

function isQuotaError(error: unknown): boolean {
  return error instanceof Error && QUOTA_ERROR_NAMES.has(error.name);
}

/** A draft read back from storage, with the document key it belongs to. */
export interface StoredDraftRecord extends StoredDraft {
  readonly documentKey: string;
}

/** Every draft stored for a site. An entry that is not a draft in this format (not JSON, or without a string
 *  baseRevision and a value) is skipped. Keys of other sites and other format versions are not read. */
export function readStoredDrafts(
  site: string,
  storage: DraftStorage | null,
): StoredDraftRecord[] {
  if (storage === null) return [];
  const prefix = draftStorageKey(site, '');
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key?.startsWith(prefix)) keys.push(key);
  }
  const drafts: StoredDraftRecord[] = [];
  for (const key of keys) {
    const draft = parseDraft(storage.getItem(key));
    if (draft !== undefined)
      drafts.push({
        documentKey: key.slice(prefix.length),
        baseRevision: draft.baseRevision,
        value: draft.value,
      });
  }
  return drafts;
}

/** A stored draft from its text, or undefined when the text is not one. JSON.parse returns any, so each
 *  field is checked before it is used. */
function parseDraft(text: string | null): StoredDraft | undefined {
  if (text === null) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (
    !isRecord(parsed) ||
    (parsed.baseRevision !== null && typeof parsed.baseRevision !== 'string')
  )
    return undefined;
  if (!Object.hasOwn(parsed, 'value')) return undefined;
  return { baseRevision: parsed.baseRevision, value: parsed.value };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
