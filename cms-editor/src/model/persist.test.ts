// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StoredDraft } from './draft-store.ts';
import {
  browserStorage,
  createDraftPersister,
  DRAFT_WRITE_PAUSE_MS,
  type DraftStorage,
  draftStorageKey,
  readStoredDrafts,
} from './persist.ts';

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

/** A Storage stand-in. `fail.set` and `fail.remove` make the call throw; a test may change them between calls. */
type Failures = { set?: Error | undefined; remove?: Error | undefined };

function memoryStorage(fail: Failures) {
  const items = new Map<string, string>();
  const storage: DraftStorage = {
    get length() {
      return items.size;
    },
    key: (index) => [...items.keys()][index] ?? null,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      if (fail.set !== undefined) throw fail.set;
      items.set(key, value);
    },
    removeItem: (key) => {
      if (fail.remove !== undefined) throw fail.remove;
      items.delete(key);
    },
  };
  return { items, storage };
}

/** A persister with fake storage and a fake page. The timers are the real ones (use fake timers in a test). */
function fakePersister(
  options: { storage?: DraftStorage | null; fail?: Failures } = {},
) {
  const fail: Failures = options.fail ?? {};
  const stored = memoryStorage(fail);
  const target = new EventTarget();
  const doc = Object.assign(new EventTarget(), {
    visibilityState: 'visible' as DocumentVisibilityState,
  });
  const persister = createDraftPersister('acme', {
    storage: options.storage === undefined ? stored.storage : options.storage,
    target,
    doc,
    debounceMs: DRAFT_WRITE_PAUSE_MS,
  });
  return { persister, items: stored.items, target, doc, fail };
}

const draft = (value: unknown): StoredDraft => ({ baseRevision: 'r1', value });
const keyOf = (documentKey: string): string =>
  draftStorageKey('acme', documentKey);

describe('draftStorageKey', () => {
  it('is avc:v1:<site>:<document key>', () => {
    expect(draftStorageKey('acme', 'blog/post.md')).toBe(
      'avc:v1:acme:blog/post.md',
    );
  });
});

describe('createDraftPersister: writes', () => {
  it('clears only a removed draft failure and cancels the timer on flush', () => {
    vi.useFakeTimers();
    const fail: Failures = { set: new Error('blocked') };
    const { persister } = fakePersister({ fail });
    persister.schedule('a', draft('A'));
    persister.flush();
    expect(persister.status.value).toBe('unavailable');
    expect(vi.getTimerCount()).toBe(0);
    fail.set = undefined;
    persister.remove('a');
    expect(persister.status.value).toBe('kept');
  });
  it('keeps the status failing while another document still fails', () => {
    const fail: Failures = { set: new Error('blocked') };
    const { persister } = fakePersister({ fail });
    persister.schedule('a', draft('A'));
    persister.schedule('b', draft('B'));
    persister.flush();
    expect(persister.status.value).toBe('unavailable');
    fail.set = undefined;
    persister.schedule('a', draft('A2'));
    persister.flush();
    expect(persister.status.value).toBe('unavailable');
    persister.schedule('b', draft('B2'));
    persister.flush();
    expect(persister.status.value).toBe('kept');
    persister.dispose();
  });

  it('does not clear a timer when no timer exists', () => {
    const clearTimer = vi.fn();
    const { storage } = memoryStorage({});
    const persister = createDraftPersister('s', { storage, clearTimer });
    persister.flush();
    expect(clearTimer).not.toHaveBeenCalled();
    persister.dispose();
  });

  it('clears no timer on the first write, and clears the pending one on the next', () => {
    const clearTimer = vi.fn();
    const { storage } = memoryStorage({});
    const persister = createDraftPersister('s', { storage, clearTimer });
    persister.schedule('a', draft('x'));
    expect(clearTimer).not.toHaveBeenCalled();
    persister.schedule('b', draft('y'));
    expect(clearTimer).toHaveBeenCalledTimes(1);
    persister.dispose();
  });

  it('keeps the warning when another document writes successfully', () => {
    const fail: Failures = { set: new Error('blocked') };
    const { persister } = fakePersister({ fail });
    persister.schedule('a', draft('A'));
    persister.flush();
    expect(persister.status.value).toBe('unavailable');
    fail.set = undefined;
    persister.schedule('b', draft('B'));
    persister.flush();
    expect(persister.status.value).toBe('unavailable');
    persister.schedule('a', draft('A'));
    persister.flush();
    expect(persister.status.value).toBe('kept');
  });
  it('writes the latest draft once, after the pause, and restarts the pause on each change', () => {
    vi.useFakeTimers();
    const { persister, items } = fakePersister();
    persister.schedule('a', draft({ t: 'B' }));
    vi.advanceTimersByTime(DRAFT_WRITE_PAUSE_MS - 200);
    persister.schedule('a', draft({ t: 'C' }));
    vi.advanceTimersByTime(DRAFT_WRITE_PAUSE_MS - 1);
    expect(items.size).toBe(0);
    vi.advanceTimersByTime(1);
    expect(items.get(keyOf('a'))).toBe(
      JSON.stringify({ baseRevision: 'r1', value: { t: 'C' } }),
    );
    expect(persister.status.value).toBe('kept');
  });

  it('flushes the pending write at once on pagehide', () => {
    vi.useFakeTimers();
    const { persister, items, target } = fakePersister();
    persister.schedule('a', draft('B'));
    target.dispatchEvent(new Event('pagehide'));
    expect(items.get(keyOf('a'))).toBe(
      JSON.stringify({ baseRevision: 'r1', value: 'B' }),
    );
  });

  it('flushes when the page becomes hidden, but not when it becomes visible', () => {
    vi.useFakeTimers();
    const { persister, items, doc } = fakePersister();
    persister.schedule('a', draft('B'));
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(items.size).toBe(0);
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(items.get(keyOf('a'))).toBe(
      JSON.stringify({ baseRevision: 'r1', value: 'B' }),
    );
  });

  it('removes a stored draft, and drops its queued write', () => {
    vi.useFakeTimers();
    const { persister, items } = fakePersister();
    items.set(keyOf('old'), 'x');
    persister.schedule('a', draft('B'));
    persister.remove('a');
    persister.remove('old');
    vi.advanceTimersByTime(DRAFT_WRITE_PAUSE_MS);
    expect(items.size).toBe(0);
  });

  it('reports a quota failure, keeps nothing in storage, and reports kept again after a write that works', () => {
    const { persister, items, fail } = fakePersister({
      fail: { set: quotaError() },
    });
    persister.schedule('a', draft('B'));
    persister.flush();
    expect(persister.status.value).toBe('quota');
    expect(items.size).toBe(0);
    fail.set = undefined;
    persister.schedule('a', draft('C'));
    persister.flush();
    expect(persister.status.value).toBe('kept');
    expect(items.get(keyOf('a'))).toBe(
      JSON.stringify({ baseRevision: 'r1', value: 'C' }),
    );
  });

  it('reports a quota failure from the name NS_ERROR_DOM_QUOTA_REACHED too', () => {
    const { persister } = fakePersister({
      fail: { set: named('NS_ERROR_DOM_QUOTA_REACHED') },
    });
    persister.schedule('a', draft('B'));
    persister.flush();
    expect(persister.status.value).toBe('quota');
  });

  it('reports any other write error as unavailable', () => {
    const { persister } = fakePersister({
      fail: { set: named('SecurityError') },
    });
    persister.schedule('a', draft('B'));
    persister.flush();
    expect(persister.status.value).toBe('unavailable');
  });

  it('reports a write with no storage as unavailable', () => {
    const { persister } = fakePersister({ storage: null });
    persister.schedule('a', draft('B'));
    persister.flush();
    expect(persister.status.value).toBe('unavailable');
  });

  it('reports a failed removal as unavailable, and does nothing without storage', () => {
    const failing = fakePersister({ fail: { remove: named('SecurityError') } });
    failing.persister.remove('a');
    expect(failing.persister.status.value).toBe('unavailable');
    const none = fakePersister({ storage: null });
    none.persister.remove('a');
    expect(none.persister.status.value).toBe('kept');
  });
});

describe('createDraftPersister: dispose', () => {
  it('flushes, then stops listening to the page', () => {
    vi.useFakeTimers();
    const { persister, items, target, doc } = fakePersister();
    persister.schedule('a', draft('B'));
    persister.dispose();
    expect(items.get(keyOf('a'))).toBe(
      JSON.stringify({ baseRevision: 'r1', value: 'B' }),
    );
    persister.schedule('b', draft('C'));
    target.dispatchEvent(new Event('pagehide'));
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(items.has(keyOf('b'))).toBe(false);
  });
});

describe('createDraftPersister: the page by default', () => {
  it('writes to localStorage, listens to window and document, and waits on the real timers', () => {
    vi.useFakeTimers();
    const persister = createDraftPersister('acme');
    persister.schedule('a', draft('B'));
    expect(localStorage.getItem(keyOf('a'))).toBeNull();
    vi.advanceTimersByTime(DRAFT_WRITE_PAUSE_MS);
    expect(localStorage.getItem(keyOf('a'))).toBe(
      JSON.stringify({ baseRevision: 'r1', value: 'B' }),
    );
    persister.schedule('b', draft('C'));
    window.dispatchEvent(new Event('pagehide'));
    expect(localStorage.getItem(keyOf('b'))).toBe(
      JSON.stringify({ baseRevision: 'r1', value: 'C' }),
    );
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    persister.schedule('c', draft('D'));
    document.dispatchEvent(new Event('visibilitychange'));
    Reflect.deleteProperty(document, 'visibilityState');
    expect(localStorage.getItem(keyOf('c'))).toBe(
      JSON.stringify({ baseRevision: 'r1', value: 'D' }),
    );
    persister.dispose();
  });

  it('reads the page storage when the browser gives it, and none when reading it throws', () => {
    expect(browserStorage()).toBe(localStorage);
    const descriptor = Object.getOwnPropertyDescriptor(
      globalThis,
      'localStorage',
    );
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('storage is blocked');
      },
    });
    try {
      expect(browserStorage()).toBeNull();
    } finally {
      if (descriptor === undefined)
        Reflect.deleteProperty(globalThis, 'localStorage');
      else Object.defineProperty(globalThis, 'localStorage', descriptor);
    }
  });
});

describe('readStoredDrafts', () => {
  it("reads this site's drafts, and skips every entry that is not a draft in this format", () => {
    const { items, storage } = memoryStorage({});
    items.set(
      keyOf('a'),
      JSON.stringify({ baseRevision: 'r1', value: { t: 'B' } }),
    );
    items.set(
      keyOf('__proto__'),
      JSON.stringify({ baseRevision: 'r2', value: 1 }),
    );
    items.set(
      keyOf('nulled'),
      JSON.stringify({ baseRevision: 'r1', value: null }),
    );
    items.set(
      'avc:v1:other:a',
      JSON.stringify({ baseRevision: 'r1', value: 1 }),
    );
    items.set(
      'avc:v1:acme2:a',
      JSON.stringify({ baseRevision: 'r1', value: 1 }),
    );
    items.set(
      'avc:v2:acme:b',
      JSON.stringify({ baseRevision: 'r1', value: 1 }),
    );
    items.set(keyOf('broken'), '{');
    items.set(keyOf('nothing'), 'null');
    items.set(keyOf('list'), '[]');
    items.set(keyOf('nobase'), JSON.stringify({ value: 1 }));
    items.set(keyOf('numbase'), JSON.stringify({ baseRevision: 3, value: 1 }));
    items.set(keyOf('novalue'), JSON.stringify({ baseRevision: 'r1' }));
    expect(readStoredDrafts('acme', storage)).toStrictEqual([
      { documentKey: 'a', baseRevision: 'r1', value: { t: 'B' } },
      { documentKey: '__proto__', baseRevision: 'r2', value: 1 },
      { documentKey: 'nulled', baseRevision: 'r1', value: null },
    ]);
  });

  it('skips a key the storage does not return, and a key whose text is missing', () => {
    const noKey: DraftStorage = {
      length: 1,
      key: () => null,
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => undefined,
    };
    const noText: DraftStorage = {
      length: 1,
      key: () => keyOf('a'),
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => undefined,
    };
    expect(readStoredDrafts('acme', noKey)).toStrictEqual([]);
    expect(readStoredDrafts('acme', noText)).toStrictEqual([]);
  });

  it("asks storage for each index once, and reads the text of this site's keys only", () => {
    const { items, storage } = memoryStorage({});
    items.set(keyOf('a'), JSON.stringify({ baseRevision: 'r1', value: 1 }));
    items.set(
      'avc:v1:other:a',
      JSON.stringify({ baseRevision: 'r1', value: 2 }),
    );
    const key = vi.fn(storage.key);
    const getItem = vi.fn(storage.getItem);
    expect(
      readStoredDrafts('acme', { ...storage, key, getItem }),
    ).toStrictEqual([{ documentKey: 'a', baseRevision: 'r1', value: 1 }]);
    expect(key.mock.calls).toStrictEqual([[0], [1]]);
    expect(getItem.mock.calls).toStrictEqual([[keyOf('a')]]);
  });

  it('reads nothing without storage', () => {
    expect(readStoredDrafts('acme', null)).toStrictEqual([]);
  });

  it('reads a draft of a new document, whose base revision is null', () => {
    const { items, storage } = memoryStorage({});
    items.set(keyOf('fresh'), JSON.stringify({ baseRevision: null, value: 1 }));
    expect(readStoredDrafts('acme', storage)).toStrictEqual([
      { documentKey: 'fresh', baseRevision: null, value: 1 },
    ]);
  });
});

function quotaError(): Error {
  return named('QuotaExceededError');
}

function named(name: string): Error {
  return Object.assign(new Error(name), { name });
}
