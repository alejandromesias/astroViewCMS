import { signal } from '@preact/signals';
import { describe, expect, it, vi } from 'vitest';
import type { FetchLike } from '../api/api.ts';
import { renderFailedMessage } from '../api/messages.ts';
import { createDraftStore } from './draft-store.ts';
import { createSaveWorkflow } from './save-workflow.ts';

describe('save workflow', () => {
  it('keeps Save disabled for a clean store even when the preview is ready', () => {
    const workflow = createSaveWorkflow({
      store: createDraftStore(),
      ready: signal(true),
      fetchImpl: vi.fn(),
      persist: vi.fn(),
      refresh: vi.fn(async () => undefined),
    });
    expect(workflow.canSave.value).toBe(false);
    workflow.addConflict({ key: 'a', revision: 'r', value: 1 });
    expect(workflow.canPublish.value).toBe(false);
  });
  it('does not fetch a deleted conflicting document when keeping the draft', async () => {
    const store = createDraftStore();
    store.open('a', { revision: 'r', value: 1 });
    store.set('a', [], 2);
    const fetchImpl = vi.fn<FetchLike>();
    const workflow = createSaveWorkflow({
      store,
      ready: signal(true),
      fetchImpl,
      persist: vi.fn(),
      refresh: vi.fn(async () => undefined),
    });
    workflow.addConflict({ key: 'a', revision: null });
    await workflow.resolve('a', 'keep');
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(store.entry('a')?.value).toEqual({
      baseRevision: null,
      value: 2,
      dirty: true,
    });
  });
  it('refreshes overlay and changes after a successful publish', async () => {
    const fetchImpl = vi.fn<FetchLike>(async (_url, init) =>
      init === undefined
        ? Response.json({ documents: [], createdRecords: [], fileErrors: [] })
        : Response.json({ commit: null, overwritten: [], renamed: [] }),
    );
    const refresh = vi.fn(async () => undefined);
    const workflow = createSaveWorkflow({
      store: createDraftStore(),
      ready: signal(true),
      fetchImpl,
      persist: vi.fn(),
      refresh,
    });
    await workflow.publish();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenCalledOnce();
    expect(workflow.busy.value).toBe(false);
  });
  it('refuses a document of a page whose newest render failed, and saves the other dirty documents (3.5d)', async () => {
    const store = createDraftStore();
    store.open('landing/product', { revision: 'r1', value: 1 });
    store.set('landing/product', [], 2);
    store.open('blog/a', { revision: 'r2', value: 1 });
    store.set('blog/a', [], 2);
    const fetchImpl = vi.fn<FetchLike>(async (_url, init) =>
      init === undefined
        ? Response.json({ documents: [], createdRecords: [], fileErrors: [] })
        : Response.json({
            revisions: { 'blog/a': 'r3' },
            warnings: [],
            rebuild: false,
          }),
    );
    const workflow = createSaveWorkflow({
      store,
      ready: signal(true),
      fetchImpl,
      renderFailed: signal(['landing/product']),
      persist: vi.fn(),
      refresh: vi.fn(async () => undefined),
    });
    await workflow.save();
    expect(fetchImpl.mock.calls[0]?.[1]?.body).toBe(
      JSON.stringify({
        changes: [{ document: 'blog/a', baseRevision: 'r2', data: 2 }],
      }),
    );
    expect(workflow.messages.value).toEqual([
      renderFailedMessage('landing/product'),
      { level: 'ok', text: 'Saved.' },
    ]);
    expect(store.dirtyKeys()).toEqual(['landing/product']);
  });
  it('does not refuse a document because its page shows a placeholder: the preview notice is not a save rule (3.5d)', async () => {
    const store = createDraftStore();
    store.open('landing/product', { revision: 'r1', value: 1 });
    store.set('landing/product', [], 2);
    const fetchImpl = vi.fn<FetchLike>(async (_url, init) =>
      init === undefined
        ? Response.json({ documents: [], createdRecords: [], fileErrors: [] })
        : Response.json({
            revisions: { 'landing/product': 'r2' },
            warnings: [],
            rebuild: false,
          }),
    );
    const workflow = createSaveWorkflow({
      store,
      ready: signal(true),
      fetchImpl,
      persist: vi.fn(),
      refresh: vi.fn(async () => undefined),
    });
    await workflow.save();
    expect(workflow.messages.value).toEqual([{ level: 'ok', text: 'Saved.' }]);
    expect(store.dirtyKeys()).toEqual([]);
  });
  it('tells the form which documents a save was accepted for, and not a refused one (3.5d)', async () => {
    const store = createDraftStore();
    store.open('landing/product', { revision: 'r1', value: 1 });
    store.set('landing/product', [], 2);
    const onAccepted = vi.fn();
    const workflow = createSaveWorkflow({
      store,
      ready: signal(true),
      fetchImpl: vi.fn<FetchLike>(async (_url, init) =>
        init === undefined
          ? Response.json({ documents: [], createdRecords: [], fileErrors: [] })
          : Response.json({
              revisions: { 'landing/product': 'r2' },
              warnings: [],
              rebuild: false,
            }),
      ),
      onAccepted,
      persist: vi.fn(),
      refresh: vi.fn(async () => undefined),
    });
    await workflow.save();
    expect(onAccepted).toHaveBeenCalledWith(['landing/product']);
  });
  it('a 422 that arrives after its document was edited marks nothing on the corrected document (3.5d)', async () => {
    const store = createDraftStore();
    store.open('landing/product', { revision: 'r1', value: 1 });
    store.set('landing/product', [], 2);
    let answer: ((response: Response) => void) | undefined;
    const fetchImpl = vi.fn<FetchLike>(async (_url, init) =>
      init === undefined
        ? Response.json({ documents: [], createdRecords: [], fileErrors: [] })
        : new Promise<Response>((resolve) => {
            answer = resolve;
          }),
    );
    const onInvalid = vi.fn();
    const workflow = createSaveWorkflow({
      store,
      ready: signal(true),
      fetchImpl,
      onInvalid,
      persist: vi.fn(),
      refresh: vi.fn(async () => undefined),
    });
    const saving = workflow.save();
    await vi.waitFor(() => expect(answer).toBeDefined());
    store.set('landing/product', [], 3);
    answer?.(
      Response.json(
        {
          error: 'invalid',
          errors: [
            {
              key: 'landing/product',
              path: ['blocks', 2, 'image'],
              message: 'Block 3 (cta): image is missing',
            },
          ],
        },
        { status: 422 },
      ),
    );
    await saving;
    expect(onInvalid.mock.calls.flatMap(([errors]) => errors)).toStrictEqual(
      [],
    );
    expect(store.entry('landing/product')?.peek()).toMatchObject({
      dirty: true,
      value: 3,
    });
  });

  it('a save accepted after an edit keeps the edit dirty, on the revision the save made (3.5d)', async () => {
    const store = createDraftStore();
    store.open('landing/product', { revision: 'r1', value: 1 });
    store.set('landing/product', [], 2);
    let answer: ((response: Response) => void) | undefined;
    const fetchImpl = vi.fn<FetchLike>(async (_url, init) =>
      init === undefined
        ? Response.json({ documents: [], createdRecords: [], fileErrors: [] })
        : new Promise<Response>((resolve) => {
            answer = resolve;
          }),
    );
    const workflow = createSaveWorkflow({
      store,
      ready: signal(true),
      fetchImpl,
      persist: vi.fn(),
      refresh: vi.fn(async () => undefined),
    });
    const saving = workflow.save();
    await vi.waitFor(() => expect(answer).toBeDefined());
    store.set('landing/product', [], 3);
    answer?.(
      Response.json({
        revisions: { 'landing/product': 'r2' },
        warnings: [],
        rebuild: false,
      }),
    );
    await saving;
    expect(store.entry('landing/product')?.peek()).toMatchObject({
      baseRevision: 'r2',
      dirty: true,
      value: 3,
    });
  });
  it('a late 422 does not apply after an edit that brings back the submitted value (3.5d)', async () => {
    const store = createDraftStore();
    store.open('landing/product', { revision: 'r1', value: 1 });
    store.set('landing/product', [], 2);
    let answer: ((response: Response) => void) | undefined;
    const fetchImpl = vi.fn<FetchLike>(async (_url, init) =>
      init === undefined
        ? Response.json({ documents: [], createdRecords: [], fileErrors: [] })
        : new Promise<Response>((resolve) => {
            answer = resolve;
          }),
    );
    const onInvalid = vi.fn();
    const workflow = createSaveWorkflow({
      store,
      ready: signal(true),
      fetchImpl,
      onInvalid,
      persist: vi.fn(),
      refresh: vi.fn(async () => undefined),
    });
    const saving = workflow.save();
    await vi.waitFor(() => expect(answer).toBeDefined());
    store.set('landing/product', [], 3);
    store.set('landing/product', [], 2);
    answer?.(
      Response.json(
        {
          error: 'invalid',
          errors: [
            {
              key: 'landing/product',
              path: ['blocks', 2, 'image'],
              message: 'Block 3 (cta): image is missing',
            },
          ],
        },
        { status: 422 },
      ),
    );
    await saving;
    expect(onInvalid.mock.calls.flatMap(([errors]) => errors)).toStrictEqual(
      [],
    );
    expect(store.entry('landing/product')?.peek()).toMatchObject({
      dirty: true,
      value: 2,
    });
  });

  it('a document that was not edited during the request keeps its marks, and an edited one does not (3.5d)', async () => {
    const store = createDraftStore();
    store.open('landing/product', { revision: 'r1', value: 1 });
    store.set('landing/product', [], 2);
    store.open('blog/a', { revision: 'r2', value: { title: 'A' } });
    store.set('blog/a', ['title'], 'B');
    let answer: ((response: Response) => void) | undefined;
    const fetchImpl = vi.fn<FetchLike>(async (_url, init) =>
      init === undefined
        ? Response.json({ documents: [], createdRecords: [], fileErrors: [] })
        : new Promise<Response>((resolve) => {
            answer = resolve;
          }),
    );
    const onInvalid = vi.fn();
    const workflow = createSaveWorkflow({
      store,
      ready: signal(true),
      fetchImpl,
      onInvalid,
      persist: vi.fn(),
      refresh: vi.fn(async () => undefined),
    });
    const saving = workflow.save();
    await vi.waitFor(() => expect(answer).toBeDefined());
    store.set('blog/a', ['title'], 'C');
    answer?.(
      Response.json(
        {
          error: 'invalid',
          errors: [
            { key: 'landing/product', path: ['title'], message: 'Too short' },
            { key: 'blog/a', path: ['title'], message: 'Too short' },
          ],
        },
        { status: 422 },
      ),
    );
    await saving;
    expect(
      onInvalid.mock.calls.flatMap(([errors]) =>
        errors.map((e: { key: string }) => e.key),
      ),
    ).toStrictEqual(['landing/product']);
  });

  it('hands the fields a 422 names to the form, and keeps the save message (3.5d)', async () => {
    const store = createDraftStore();
    store.open('landing/product', { revision: 'r1', value: 1 });
    store.set('landing/product', [], 2);
    const onInvalid = vi.fn();
    const workflow = createSaveWorkflow({
      store,
      ready: signal(true),
      fetchImpl: vi.fn<FetchLike>(async () =>
        Response.json(
          {
            error: 'invalid',
            errors: [
              {
                key: 'landing/product',
                path: ['blocks', 2, 'image'],
                message: 'choose an image',
              },
            ],
          },
          { status: 422 },
        ),
      ),
      onInvalid,
      persist: vi.fn(),
      refresh: vi.fn(async () => undefined),
    });
    await workflow.save();
    expect(onInvalid).toHaveBeenCalledWith([
      {
        key: 'landing/product',
        path: ['blocks', 2, 'image'],
        message: 'choose an image',
      },
    ]);
    expect(workflow.messages.value).toHaveLength(1);
    expect(workflow.messages.value[0]?.level).toBe('error');
    expect(store.dirtyKeys()).toEqual(['landing/product']);
  });
  it('shows a failed changeset read', async () => {
    const workflow = createSaveWorkflow({
      store: createDraftStore(),
      ready: signal(true),
      fetchImpl: async () => new Response('offline', { status: 503 }),
      persist: vi.fn(),
      refresh: vi.fn(async () => undefined),
    });
    await workflow.refreshChanges();
    expect(workflow.messages.value[0]?.level).toBe('error');
    expect(workflow.changes.value).toEqual([]);
  });
  it('does not overlap save, publish or conflict resolution while a save is in flight', async () => {
    const store = createDraftStore();
    store.open('a', { revision: 'r', value: 1 });
    store.set('a', [], 2);
    let respond: (response: Response) => void = () => undefined;
    const fetchImpl = vi.fn<FetchLike>((_url, init) =>
      init === undefined
        ? Promise.resolve(
            Response.json({
              documents: [],
              createdRecords: [],
              fileErrors: [],
            }),
          )
        : new Promise((resolve) => {
            respond = resolve;
          }),
    );
    const workflow = createSaveWorkflow({
      store,
      fetchImpl,
      ready: signal(true),
      persist: vi.fn(),
      refresh: vi.fn(async () => undefined),
    });
    const saving = workflow.save();
    expect(workflow.busy.value).toBe(true);
    await workflow.save();
    await workflow.publish();
    workflow.addConflict({ key: 'a', revision: 'r2', value: 3 });
    await workflow.resolve('a', 'discard');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(workflow.conflicts.value).toEqual([
      { key: 'a', revision: 'r2', value: 3 },
    ]);
    respond(
      Response.json({ revisions: { a: 'new' }, warnings: [], rebuild: false }),
    );
    await saving;
    expect(workflow.busy.value).toBe(false);
  });

  it('keeps the workflow busy while a resolve waits for the refresh', async () => {
    const store = createDraftStore();
    store.open('a', { revision: 'r', value: 1 });
    store.set('a', [], 2);
    let finish: () => void = () => undefined;
    const workflow = createSaveWorkflow({
      store,
      ready: signal(true),
      fetchImpl: vi.fn(),
      persist: vi.fn(),
      refresh: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      ),
    });
    workflow.addConflict({ key: 'a', revision: null });
    const resolving = workflow.resolve('a', 'keep');
    expect(workflow.busy.value).toBe(true);
    finish();
    await resolving;
    expect(workflow.busy.value).toBe(false);
  });

  it('tells the session which conflict was resolved', async () => {
    const store = createDraftStore();
    store.open('a', { revision: 'r', value: 1 });
    store.set('a', [], 2);
    const resolved = vi.fn();
    const workflow = createSaveWorkflow({
      store,
      ready: signal(true),
      fetchImpl: vi.fn(),
      persist: vi.fn(),
      refresh: vi.fn(async () => undefined),
      resolved,
    });
    workflow.addConflict({ key: 'a', revision: null });
    await workflow.resolve('a', 'keep');
    expect(resolved).toHaveBeenCalledOnce();
    expect(resolved).toHaveBeenCalledWith('a');
  });

  it.each(['constructor', 'toString', '__proto__'])(
    'keeps the draft of "%s" dirty when the save answer does not name it',
    async (documentKey) => {
      const store = createDraftStore();
      store.open(documentKey, { revision: 'r', value: 1 });
      store.set(documentKey, [], 2);
      const persist = vi.fn();
      const workflow = createSaveWorkflow({
        store,
        ready: signal(true),
        persist,
        refresh: vi.fn(async () => undefined),
        fetchImpl: async (_url, init) =>
          init === undefined
            ? Response.json({
                documents: [],
                createdRecords: [],
                fileErrors: [],
              })
            : Response.json({ revisions: {}, warnings: [], rebuild: false }),
      });
      await workflow.save();
      expect(store.entry(documentKey)?.value).toEqual({
        baseRevision: 'r',
        value: 2,
        dirty: true,
      });
      expect(persist).not.toHaveBeenCalled();
    },
  );

  it('marks the workflow busy while a publish is in flight', async () => {
    let respond: (response: Response) => void = () => undefined;
    const fetchImpl = vi.fn<FetchLike>(
      () =>
        new Promise<Response>((resolve) => {
          respond = resolve;
        }),
    );
    const workflow = createSaveWorkflow({
      store: createDraftStore(),
      ready: signal(true),
      fetchImpl,
      persist: vi.fn(),
      refresh: vi.fn(async () => undefined),
    });
    const publishing = workflow.publish();
    expect(workflow.busy.value).toBe(true);
    respond(new Response('offline', { status: 503 }));
    await publishing;
    expect(workflow.busy.value).toBe(false);
    expect(workflow.messages.value[0]?.level).toBe('error');
  });

  it('reports a publish failure without refreshing saved changes', async () => {
    const refresh = vi.fn(async () => undefined);
    const fetchImpl = vi.fn<FetchLike>(
      async () => new Response('offline', { status: 503 }),
    );
    const workflow = createSaveWorkflow({
      store: createDraftStore(),
      ready: signal(true),
      persist: vi.fn(),
      refresh,
      fetchImpl,
    });
    await workflow.publish();
    expect(workflow.messages.value[0]?.level).toBe('error');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
    expect(workflow.busy.value).toBe(false);
  });

  it('keeps a sent draft dirty if the save answer has no revision for it', async () => {
    const store = createDraftStore();
    store.open('a', { revision: 'r', value: 1 });
    store.set('a', [], 2);
    const persist = vi.fn();
    const workflow = createSaveWorkflow({
      store,
      ready: signal(true),
      persist,
      refresh: vi.fn(async () => undefined),
      fetchImpl: async (_url, init) =>
        init === undefined
          ? Response.json({ documents: [], createdRecords: [], fileErrors: [] })
          : Response.json({ revisions: {}, warnings: [], rebuild: false }),
    });
    await workflow.save();
    expect(store.entry('a')?.value).toEqual({
      baseRevision: 'r',
      value: 2,
      dirty: true,
    });
    expect(persist).not.toHaveBeenCalled();
    expect(workflow.canSave.value).toBe(true);
  });
  it('replaces only the named conflict, reads a missing value, and keeps other conflicts', async () => {
    const store = createDraftStore();
    store.open('a', { revision: 'r1', value: 1 });
    store.open('b', { revision: 'r1', value: 1 });
    store.set('a', [], 2);
    const fetchImpl = vi.fn<FetchLike>(async () =>
      Response.json({
        key: 'a',
        revision: 'r3',
        format: 'json',
        editable: true,
        buildTime: false,
        value: 3,
      }),
    );
    const resolved = vi.fn();
    const workflow = createSaveWorkflow({
      store,
      fetchImpl,
      ready: signal(true),
      persist: vi.fn(),
      refresh: vi.fn(async () => undefined),
      resolved,
    });
    expect(workflow.messages.value).toEqual([]);
    expect(workflow.changes.value).toEqual([]);
    workflow.addConflict({ key: 'a', revision: 'r2', value: 4 });
    workflow.addConflict({ key: 'b', revision: 'r2', value: 5 });
    workflow.addConflict({ key: 'a', revision: 'r3' });
    expect(workflow.conflicts.value).toEqual([
      { key: 'b', revision: 'r2', value: 5 },
      { key: 'a', revision: 'r3' },
    ]);
    await workflow.resolve('absent', 'keep');
    expect(fetchImpl).not.toHaveBeenCalled();
    await workflow.resolve('a', 'keep');
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(store.entry('a')?.value).toEqual({
      baseRevision: 'r3',
      value: 2,
      dirty: true,
    });
    expect(workflow.conflicts.value).toEqual([
      { key: 'b', revision: 'r2', value: 5 },
    ]);
    expect(resolved).toHaveBeenCalledExactlyOnceWith('a');
    expect(workflow.busy.value).toBe(false);
  });

  it('keeps a conflict when its latest value cannot be read', async () => {
    const store = createDraftStore();
    store.open('a', { revision: 'r', value: 1 });
    const workflow = createSaveWorkflow({
      store,
      ready: signal(true),
      persist: vi.fn(),
      refresh: vi.fn(async () => undefined),
      fetchImpl: async () => new Response('offline', { status: 503 }),
    });
    workflow.addConflict({ key: 'a', revision: 'new' });
    await workflow.resolve('a', 'discard');
    expect(workflow.conflicts.value).toEqual([{ key: 'a', revision: 'new' }]);
    expect(workflow.messages.value[0]?.level).toBe('error');
    expect(store.entry('a')?.value.value).toBe(1);
    expect(workflow.busy.value).toBe(false);
  });

  it('blocks save and publish until restoration ends and the drafts are saved', async () => {
    const store = createDraftStore();
    store.open('a', { revision: 'r', value: 1 });
    const restored = signal(false);
    const fetchImpl = vi.fn<FetchLike>(async () =>
      Response.json({ commit: null, overwritten: [], renamed: [] }),
    );
    const workflow = createSaveWorkflow({
      store,
      fetchImpl,
      restored,
      ready: signal(true),
      persist: vi.fn(),
      refresh: vi.fn(async () => undefined),
    });
    expect(workflow.canSave.value).toBe(false);
    expect(workflow.canPublish.value).toBe(false);
    await workflow.publish();
    expect(fetchImpl).not.toHaveBeenCalled();
    restored.value = true;
    expect(workflow.canPublish.value).toBe(true);
    store.set('a', [], 2);
    workflow.changed();
    expect(workflow.canSave.value).toBe(true);
    expect(workflow.canPublish.value).toBe(false);
    await workflow.publish();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it('turns a save conflict into a choice without losing the draft', async () => {
    const store = createDraftStore();
    store.open('a', { revision: 'r1', value: 'old' });
    store.set('a', [], 'mine');
    const workflow = createSaveWorkflow({
      store,
      ready: signal(true),
      persist: vi.fn(),
      refresh: vi.fn(async () => undefined),
      fetchImpl: async () =>
        Response.json(
          {
            error: 'conflict',
            documents: [{ key: 'a', revision: 'r2', value: 'theirs' }],
          },
          { status: 409 },
        ),
    });
    await workflow.save();
    expect(workflow.conflicts.value).toEqual([
      { key: 'a', revision: 'r2', value: 'theirs' },
    ]);
    expect(store.entry('a')?.value).toEqual({
      baseRevision: 'r1',
      value: 'mine',
      dirty: true,
    });
    expect(workflow.canSave.value).toBe(false);
  });
  it('saves dirty documents only and keeps edits made during the request', async () => {
    const store = createDraftStore();
    store.open('blog/a', { revision: 'r1', value: { title: 'old' } });
    store.open('blog/b', { revision: 'r2', value: { title: 'unchanged' } });
    store.set('blog/a', ['title'], 'sent');
    let respond: (response: Response) => void = () => undefined;
    const fetchImpl = vi.fn<FetchLike>((_url, init) =>
      init === undefined
        ? Promise.resolve(
            Response.json({
              documents: [],
              createdRecords: [],
              fileErrors: [],
            }),
          )
        : new Promise((resolve) => {
            respond = resolve;
          }),
    );
    const ready = signal(false);
    const persist = vi.fn();
    const refresh = vi.fn(async () => undefined);
    const workflow = createSaveWorkflow({
      store,
      fetchImpl,
      ready,
      persist,
      refresh,
    });
    await workflow.save();
    expect(fetchImpl).not.toHaveBeenCalled();
    ready.value = true;
    const saving = workflow.save();
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith('/api/changes', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        changes: [
          { document: 'blog/a', baseRevision: 'r1', data: { title: 'sent' } },
        ],
      }),
    });
    store.set('blog/a', ['title'], 'later');
    respond(
      Response.json({
        revisions: { 'blog/a': 'r3' },
        warnings: [],
        rebuild: false,
      }),
    );
    await saving;
    expect(store.entry('blog/a')?.value).toEqual({
      baseRevision: 'r3',
      value: { title: 'later' },
      dirty: true,
    });
    expect(persist).toHaveBeenCalledExactlyOnceWith('blog/a');
    expect(refresh).toHaveBeenCalledOnce();
    expect(workflow.messages.value).toEqual([{ level: 'ok', text: 'Saved.' }]);
  });

  it('keeps drafts on failure and reports a publish answer', async () => {
    const store = createDraftStore();
    store.open('a', { revision: 'r', value: 1 });
    store.set('a', [], 2);
    const fetchImpl = vi
      .fn<FetchLike>()
      .mockResolvedValueOnce(new Response('unavailable', { status: 503 }))
      .mockResolvedValueOnce(
        Response.json({ commit: 'abcdef012345', overwritten: [], renamed: [] }),
      )
      .mockResolvedValueOnce(
        Response.json({ documents: [], createdRecords: [], fileErrors: [] }),
      );
    const workflow = createSaveWorkflow({
      store,
      fetchImpl,
      ready: signal(true),
      persist: vi.fn(),
      refresh: vi.fn(async () => undefined),
    });
    await workflow.save();
    expect(store.dirtyKeys()).toEqual(['a']);
    expect(workflow.messages.value[0]?.level).toBe('error');
    store.discard('a');
    workflow.changed();
    await workflow.publish();
    expect(workflow.messages.value).toEqual([
      { level: 'ok', text: 'Published abcdef0.' },
    ]);
  });

  it('offers both choices for a conflict and refreshes the changeset', async () => {
    const store = createDraftStore();
    store.open('a', { revision: 'r1', value: 'old' });
    store.set('a', [], 'mine');
    const persist = vi.fn();
    const workflow = createSaveWorkflow({
      store,
      ready: signal(true),
      persist,
      refresh: vi.fn(async () => undefined),
      fetchImpl: async () =>
        Response.json({
          documents: [{ key: 'a', status: 'modified', baseRevision: 'r1' }],
          createdRecords: [],
          fileErrors: [],
        }),
    });
    workflow.addConflict({ key: 'a', revision: 'r2', value: 'theirs' });
    expect(workflow.canSave.value).toBe(false);
    await workflow.resolve('a', 'keep');
    expect(store.entry('a')?.value).toEqual({
      baseRevision: 'r2',
      value: 'mine',
      dirty: true,
    });
    workflow.addConflict({ key: 'a', revision: 'r3', value: 'new' });
    await workflow.resolve('a', 'discard');
    expect(store.entry('a')?.value).toEqual({
      baseRevision: 'r3',
      value: 'new',
      dirty: false,
    });
    expect(persist).toHaveBeenCalledTimes(2);
    await workflow.refreshChanges();
    expect(workflow.changes.value).toEqual([
      { key: 'a', status: 'modified', baseRevision: 'r1' },
    ]);
  });

  it('calls discarded when a conflicted discard commits, and not for keep mine (3.5h)', async () => {
    const store = createDraftStore();
    store.open('a', { revision: 'r1', value: 1 });
    const discarded = vi.fn();
    const workflow = createSaveWorkflow({
      store,
      fetchImpl: async () => Response.json({}),
      ready: signal(true),
      persist: vi.fn(),
      refresh: vi.fn(async () => undefined),
      discarded,
    });
    workflow.addConflict({ key: 'a', revision: 'r2', value: 3 });
    await workflow.resolve('a', 'keep');
    expect(discarded).not.toHaveBeenCalled();
    workflow.addConflict({ key: 'a', revision: 'r2', value: 3 });
    await workflow.resolve('a', 'discard');
    expect(discarded).toHaveBeenCalledExactlyOnceWith('a');
  });
});
