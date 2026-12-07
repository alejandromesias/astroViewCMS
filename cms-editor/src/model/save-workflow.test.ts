import { signal } from '@preact/signals';
import { describe, expect, it, vi } from 'vitest';
import type { FetchLike } from '../api/api.ts';
import { createDraftStore } from './draft-store.ts';
import { createSaveWorkflow } from './save-workflow.ts';

describe('save workflow', () => {
  it('saves dirty documents only and keeps edits made during the request', async () => {
    const store = createDraftStore();
    store.open('blog/a', { revision: 'r1', value: { title: 'old' } });
    store.open('blog/b', { revision: 'r2', value: { title: 'unchanged' } });
    store.set('blog/a', ['title'], 'sent');
    let respond: (response: Response) => void = () => undefined;
    const fetchImpl = vi.fn<FetchLike>(
      () =>
        new Promise((resolve) => {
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
    await workflow.publish();
    expect(workflow.messages.value).toEqual([
      { level: 'ok', text: 'Published abcdef0.' },
    ]);
  });
});
