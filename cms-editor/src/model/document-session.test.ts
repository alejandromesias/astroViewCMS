import { describe, expect, it, vi } from 'vitest';
import type { FetchLike } from '../api/api.ts';
import { createDocumentSession } from './document-session.ts';
import { createDraftStore } from './draft-store.ts';

const SCHEMA = {
  collections: [
    {
      name: 'blog',
      schema: {
        type: 'object',
        properties: { title: { type: 'string' } },
      },
    },
    { name: 'fixtures', schema: {}, readOnly: true },
  ],
};

const DOCUMENTS: Record<string, unknown> = {
  'blog/a': {
    key: 'blog/a',
    format: 'md',
    editable: true,
    revision: 'r-a',
    buildTime: false,
    value: { data: { title: 'Hello' }, body: 'Text' },
  },
  'data:src/config.json': {
    key: 'data:src/config.json',
    format: 'json',
    editable: true,
    revision: 'r-c',
    buildTime: false,
    value: { site: 'x' },
  },
  'blog/locked': {
    key: 'blog/locked',
    format: 'json',
    editable: false,
    revision: 'r-l',
    buildTime: false,
    value: { title: 'L' },
  },
  'blog/broken': {
    key: 'blog/broken',
    format: 'json',
    editable: false,
    revision: null,
    buildTime: false,
    error: { code: 'parse-error', message: 'Unexpected token' },
  },
  'blog/built': {
    key: 'blog/built',
    format: 'json',
    editable: true,
    revision: 'r-b',
    buildTime: false,
    buildTimeFields: ['title'],
    value: { title: 'B' },
  },
  'fixtures/f': {
    key: 'fixtures/f',
    format: 'json',
    revision: null,
    buildTime: false,
    editable: false,
    value: undefined,
  },
};

/** A fake fetch: the schema, and the document of each key. Each call is recorded. */
function fakeFetch(answers: Record<string, Response> = {}) {
  return vi.fn<FetchLike>(async (url) => {
    if (url === '/api/schema') return Response.json(SCHEMA);
    const key = decodeURIComponent(url.split('key=')[1] ?? '');
    const answer = answers[key];
    if (answer !== undefined) return answer;
    const doc = DOCUMENTS[key];
    if (doc === undefined)
      return Response.json(
        { error: 'unknown-document', message: 'Unknown document' },
        { status: 404 },
      );
    return Response.json(doc);
  });
}

function sessionWith(fetchImpl: ReturnType<typeof fakeFetch>) {
  const store = createDraftStore();
  const changed = vi.fn();
  const persistDraft = vi.fn();
  const session = createDocumentSession({
    fetchImpl,
    store,
    changed,
    persistDraft,
  });
  return { session, store, changed, persistDraft };
}

describe('createDocumentSession.write (3.5d)', () => {
  it('reports the key of the open document to edited, on each write', async () => {
    const store = createDraftStore();
    const edited = vi.fn();
    const session = createDocumentSession({
      fetchImpl: fakeFetch(),
      store,
      changed: vi.fn(),
      edited,
    });
    await session.open('blog/a');
    session.write([], { title: 'Edited' });
    expect(edited).toHaveBeenCalledWith('blog/a');
  });
});

describe('createDocumentSession.open', () => {
  it('flags a restored document on open and clears only its own warning when resolved', async () => {
    const { session } = sessionWith(fakeFetch());
    session.flagRestored?.('blog/a');
    session.flagRestored?.('data:src/config.json');
    session.resolved?.('missing');
    await session.open('blog/a');
    expect(session.current.value?.restoredChanged).toBe(true);
    session.resolved?.('data:src/config.json');
    expect(session.current.value?.restoredChanged).toBe(true);
    session.resolved?.('blog/a');
    expect(session.current.value?.restoredChanged).toBeUndefined();
    await session.open('blog/a');
    expect(session.current.value?.restoredChanged).toBeUndefined();
    await session.open('data:src/config.json');
    expect(session.current.value?.restoredChanged).toBeUndefined();
  });
  it('restores and flags a draft from an older revision, including after reopening', async () => {
    const store = createDraftStore();
    const changed = vi.fn();
    const persistDraft = vi.fn();
    const session = createDocumentSession({
      fetchImpl: fakeFetch(),
      store,
      changed,
      persistDraft,
      storedDraft: () => ({
        baseRevision: 'old',
        value: { data: { title: 'Mine' }, body: 'Text' },
      }),
    });
    await session.open('blog/a');
    expect(session.current.value?.restoredChanged).toBe(true);
    expect(session.value.value).toEqual({
      data: { title: 'Mine' },
      body: 'Text',
    });
    expect(changed).toHaveBeenCalledTimes(1);
    await session.open('blog/a');
    expect(session.current.value?.restoredChanged).toBe(true);
    session.write(['data', 'title'], 'New');
    expect(persistDraft).toHaveBeenCalledWith('blog/a');
  });
  it('reads the document and builds its field tree from the schema of its collection', async () => {
    const fetchImpl = fakeFetch();
    const { session, store } = sessionWith(fetchImpl);
    await session.open('blog/a');
    const open = session.current.value;
    expect(store.entry('blog/a')?.peek().baseRevision).toBe('r-a');
    expect(open?.key).toBe('blog/a');
    expect(open?.format).toBe('md');
    expect(open?.tree.fields).toStrictEqual([
      {
        kind: 'string',
        path: 'title',
        key: 'title',
        label: 'Title',
        hidden: false,
      },
    ]);
    expect(open?.tree.body).toStrictEqual({
      kind: 'markdown',
      path: 'body',
      label: 'Body',
      hidden: false,
    });
    expect(session.value.value).toStrictEqual({
      data: { title: 'Hello' },
      body: 'Text',
    });
    expect(session.failure.value).toBeUndefined();
  });

  it('reads the schema once, and each document once per open', async () => {
    const fetchImpl = fakeFetch();
    const { session } = sessionWith(fetchImpl);
    await session.open('blog/a');
    await session.open('data:src/config.json');
    expect(fetchImpl.mock.calls.map(([url]) => url)).toStrictEqual([
      '/api/schema',
      '/api/documents?key=blog%2Fa',
      '/api/documents?key=data%3Asrc%2Fconfig.json',
    ]);
  });

  it('gives a data document, whose key names no collection, the whole-document json field', async () => {
    const { session } = sessionWith(fakeFetch());
    await session.open('data:src/config.json');
    expect(session.current.value?.tree.fields).toStrictEqual([
      { kind: 'json', path: '', label: 'Document', hidden: false },
    ]);
    expect(session.value.value).toStrictEqual({ site: 'x' });
  });

  it('gives a document of a read-only collection the reason "collection", and no value', async () => {
    const { session, store } = sessionWith(fakeFetch());
    await session.open('fixtures/f');
    expect(session.current.value?.tree.readOnly).toBe('collection');
    expect(store.entry('fixtures/f')?.peek().value).toBeUndefined();
    expect(store.entry('fixtures/f')?.peek().baseRevision).toBe('');
  });

  it('keeps the failure of the schema read, and leaves the open document as it was', async () => {
    const documents = fakeFetch();
    const fetchImpl = vi.fn<FetchLike>(async (...args) =>
      args[0] === '/api/schema'
        ? Response.json(
            { error: 'unavailable', message: 'The server is busy' },
            { status: 503 },
          )
        : documents(...args),
    );
    const { session } = sessionWith(fetchImpl);
    await session.open('blog/a');
    expect(session.failure.value).toBe('The server is busy');
    expect(session.current.value).toBeUndefined();
  });

  it('keeps the failure of a document read, and the document that was open before', async () => {
    const { session } = sessionWith(fakeFetch());
    await session.open('blog/a');
    await session.open('blog/missing');
    expect(session.failure.value).toBe('Unknown document');
    expect(session.current.value?.key).toBe('blog/a');
  });

  it('shows the draft of a document that already has one, and does not replace it', async () => {
    const { session } = sessionWith(fakeFetch());
    await session.open('blog/a');
    session.write(['data', 'title'], 'Edited');
    await session.open('data:src/config.json');
    await session.open('blog/a');
    expect(session.value.value).toStrictEqual({
      data: { title: 'Edited' },
      body: 'Text',
    });
  });

  it('builds the tree from the draft, so a reopened document shows the node and the value the form holds', async () => {
    const { session } = sessionWith(fakeFetch());
    await session.open('blog/a');
    session.write(['data', 'title'], 3);
    await session.open('data:src/config.json');
    await session.open('blog/a');
    expect(session.current.value?.tree.fields).toStrictEqual([
      {
        kind: 'json',
        path: 'title',
        key: 'title',
        label: 'Title',
        hidden: false,
        note: 'value-mismatch',
      },
    ]);
    expect(session.value.value).toStrictEqual({
      data: { title: 3 },
      body: 'Text',
    });
  });

  it('drops the failure of an earlier open whose schema read answers after a later open', async () => {
    const schemaAnswers: Array<(response: Response) => void> = [];
    const documents = fakeFetch();
    const fetchImpl = vi.fn<FetchLike>(async (...args) => {
      if (args[0] === '/api/schema')
        return new Promise<Response>((resolve) => schemaAnswers.push(resolve));
      return documents(...args);
    });
    const { session } = sessionWith(fetchImpl);
    const first = session.open('blog/a');
    await vi.waitFor(() => expect(schemaAnswers).toHaveLength(1));
    const second = session.open('data:src/config.json');
    await vi.waitFor(() => expect(schemaAnswers).toHaveLength(2));
    schemaAnswers[1]?.(Response.json(SCHEMA));
    await second;
    schemaAnswers[0]?.(
      Response.json(
        { error: 'unavailable', message: 'The server is busy' },
        { status: 503 },
      ),
    );
    await first;
    expect(session.failure.value).toBeUndefined();
    expect(session.current.value?.key).toBe('data:src/config.json');
  });

  it('gives a file that does not parse its error, and no read-only reason', async () => {
    const { session } = sessionWith(fakeFetch());
    await session.open('blog/broken');
    expect(session.current.value?.unreadable).toBe('Unexpected token');
    expect(session.current.value?.tree.readOnly).toBeUndefined();
  });

  it('gives a document the format does not write the reason "format"', async () => {
    const { session } = sessionWith(fakeFetch());
    await session.open('blog/locked');
    expect(session.current.value?.tree.readOnly).toBe('format');
  });

  it('gives the build-time note of a field the schema lists as built', async () => {
    const { session } = sessionWith(fakeFetch());
    await session.open('blog/built');
    expect(session.current.value?.tree.fields[0]?.note).toBe(
      'applies-after-rebuild',
    );
  });

  it('keeps the last open when an earlier open answers last', async () => {
    const pending: Array<(response: Response) => void> = [];
    const base = fakeFetch();
    const fetchImpl = vi.fn<FetchLike>(async (...args) => {
      if (args[0] === '/api/documents?key=blog%2Fa')
        return new Promise<Response>((resolve) => pending.push(resolve));
      return base(...args);
    });
    const { session } = sessionWith(fetchImpl);
    await session.open('data:src/config.json');
    const first = session.open('blog/a');
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    await session.open('data:src/config.json');
    pending[0]?.(Response.json(DOCUMENTS['blog/a']));
    await first;
    expect(session.current.value?.key).toBe('data:src/config.json');
    expect(session.value.value).toStrictEqual({ site: 'x' });
  });
});

describe('createDocumentSession.write', () => {
  it('writes the value at the path of the open document, and calls changed', async () => {
    const { session, changed } = sessionWith(fakeFetch());
    await session.open('blog/a');
    session.write(['data', 'title'], 'New title');
    expect(session.value.value).toStrictEqual({
      data: { title: 'New title' },
      body: 'Text',
    });
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('does nothing when no document is open', () => {
    const { session, changed } = sessionWith(fakeFetch());
    session.write(['data', 'title'], 'x');
    expect(session.value.value).toBeUndefined();
    expect(changed).not.toHaveBeenCalled();
  });

  it('writes only while the open document is the generation the write was made for (3.4d review)', async () => {
    const { session, store, changed } = sessionWith(fakeFetch());
    await session.open('blog/a');
    const first = session.current.peek()?.generation;
    await session.open('blog/a');
    const second = session.current.peek()?.generation;
    expect(first).toBe(1);
    expect(second).toBe(2);
    expect(session.write(['data', 'title'], 'Late', first)).toBe(false);
    expect(store.entry('blog/a')?.peek().dirty).toBe(false);
    expect(changed).not.toHaveBeenCalled();
    expect(session.write(['data', 'title'], 'Now', second)).toBe(true);
    expect(session.value.value).toStrictEqual({
      data: { title: 'Now' },
      body: 'Text',
    });
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('does not write a document that is open now for a write made for the document before it', async () => {
    const { session, store } = sessionWith(fakeFetch());
    await session.open('blog/a');
    const before = session.current.peek()?.generation;
    await session.open('data:src/config.json');
    expect(session.write(['site'], 'changed', before)).toBe(false);
    expect(store.entry('data:src/config.json')?.peek().dirty).toBe(false);
  });

  it('keeps a deferred write made before the discard from dirtying or persisting the document (3.5h)', async () => {
    const { session, store, changed, persistDraft } = sessionWith(fakeFetch());
    await session.open('blog/a');
    const started = session.current.peek()?.generation;
    session.discarded?.('blog/a');
    const persisted = persistDraft.mock.calls.length;
    const changes = changed.mock.calls.length;
    expect(session.write(['data', 'title'], 'Late', started)).toBe(false);
    expect(store.entry('blog/a')?.peek().dirty).toBe(false);
    expect(persistDraft.mock.calls.length).toBe(persisted);
    expect(changed.mock.calls.length).toBe(changes);
  });
});
