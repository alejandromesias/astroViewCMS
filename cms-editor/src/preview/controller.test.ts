import type { DraftMessage } from 'preview-protocol';
import { describe, expect, it, vi } from 'vitest';
import { createPreviewController, DRAFT_PAUSE_MS } from './controller.ts';

/** A fake timer: `fire` runs the callbacks that were not cancelled, in the order they were queued. */
function fakeTimer() {
  const queued: {
    run: () => void;
    ms: number;
    cancelled: boolean;
    done: boolean;
  }[] = [];
  return {
    queued,
    schedule: (run: () => void, ms: number) => {
      const timer = { run, ms, cancelled: false, done: false };
      queued.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
    fire() {
      for (const timer of queued)
        if (!timer.cancelled && !timer.done) {
          timer.done = true;
          timer.run();
        }
    },
  };
}

function setup(pauseMs?: number) {
  const timer = fakeTimer();
  const post = vi.fn<(message: DraftMessage) => void>();
  const controller = createPreviewController(
    pauseMs === undefined
      ? { post, schedule: timer.schedule }
      : { post, schedule: timer.schedule, pauseMs },
  );
  return { timer, post, controller };
}

describe('createPreviewController', () => {
  it('pauses 120 ms before it sends the overlay, with the protocol version', () => {
    expect(DRAFT_PAUSE_MS).toBe(120);
    const { timer, post, controller } = setup();
    controller.setEnvelope({
      documents: { 'blog/x': { title: 'T' } },
      media: {},
    });
    expect(timer.queued.map((item) => item.ms)).toStrictEqual([120]);
    expect(post).not.toHaveBeenCalled();
    timer.fire();
    expect(post).toHaveBeenCalledExactlyOnceWith({
      type: 'preview:draft',
      protocol: 2,
      documents: { 'blog/x': { title: 'T' } },
      media: {},
      draftId: 1,
    });
  });

  it('sends only the newest envelope of a run of changes (newest wins)', () => {
    const { timer, post, controller } = setup(50);
    controller.setEnvelope({ documents: { a: 1 }, media: {} });
    controller.setEnvelope({ documents: { a: 2 }, media: {} });
    expect(timer.queued.map((item) => item.cancelled)).toStrictEqual([
      true,
      false,
    ]);
    timer.fire();
    expect(post).toHaveBeenCalledOnce();
    expect(post.mock.calls[0]?.[0].documents).toStrictEqual({ a: 2 });
  });

  it('sends a copy, so a later change to the envelope object does not reach the frame', () => {
    const { timer, post, controller } = setup();
    const documents: Record<string, unknown> = { a: 1 };
    controller.setEnvelope({ documents, media: {} });
    documents.b = 2;
    timer.fire();
    expect(post.mock.calls[0]?.[0].documents).toStrictEqual({ a: 1 });
  });

  it('sends the envelope again after a ready, so the page learns its documents', () => {
    const { timer, post, controller } = setup();
    controller.setEnvelope({ documents: {}, media: {} });
    timer.fire();
    expect(post).toHaveBeenCalledOnce();
    expect(
      controller.handle({ type: 'preview:ready', path: '/blog', protocol: 2 }),
    ).toStrictEqual({ kind: 'ready', path: '/blog' });
    timer.fire();
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('does not send the same envelope twice, so a save that leaves the drafts as they are renders nothing new (3.5d)', () => {
    const { timer, post, controller } = setup();
    controller.setEnvelope({
      documents: { 'blog/a': { title: 'A' } },
      media: {},
    });
    timer.fire();
    controller.setEnvelope({
      documents: { 'blog/a': { title: 'A' } },
      media: {},
    });
    timer.fire();
    expect(post).toHaveBeenCalledOnce();
    controller.setEnvelope({
      documents: { 'blog/a': { title: 'B' } },
      media: {},
    });
    timer.fire();
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1]![0]).toMatchObject({ draftId: 2 });
  });

  it('sends an identical envelope again after a ready, to the new page (3.5d)', () => {
    const { timer, post, controller } = setup();
    controller.setEnvelope({
      documents: { 'blog/a': { title: 'A' } },
      media: {},
    });
    timer.fire();
    controller.handle({ type: 'preview:ready', path: '/blog', protocol: 2 });
    controller.setEnvelope({
      documents: { 'blog/a': { title: 'A' } },
      media: {},
    });
    timer.fire();
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('sends nothing to a page whose protocol does not match, and says so', () => {
    const { timer, post, controller } = setup();
    controller.setEnvelope({ documents: {}, media: {} });
    expect(
      controller.handle({ type: 'preview:ready', path: '/blog', protocol: 1 }),
    ).toStrictEqual({ kind: 'mismatch', path: '/blog' });
    timer.fire();
    controller.setEnvelope({ documents: { a: 1 }, media: {} });
    timer.fire();
    expect(post).not.toHaveBeenCalled();
  });

  it('numbers each draft from a counter, and an answer to an older draft is not current (3.5d)', () => {
    const { timer, post, controller } = setup();
    controller.setEnvelope({ documents: { a: 1 }, media: {} });
    timer.fire();
    controller.setEnvelope({ documents: { a: 2 }, media: {} });
    timer.fire();
    expect(post.mock.calls.map((call) => call[0].draftId)).toStrictEqual([
      1, 2,
    ]);
    const older = controller.handle({
      type: 'preview:rendered',
      path: '/blog',
      documents: [],
      limits: [],
      renderMs: 1,
      draftId: 1,
    });
    const newest = controller.handle({
      type: 'preview:rendered',
      path: '/blog',
      documents: [],
      limits: [],
      renderMs: 1,
      draftId: 2,
    });
    expect(older).toMatchObject({ kind: 'rendered', current: false });
    expect(newest).toMatchObject({ kind: 'rendered', current: true });
  });

  it('an answer without an id, from a bundle built before ids, is current (3.5d)', () => {
    const { controller } = setup();
    expect(
      controller.handle({
        type: 'preview:error',
        path: '/blog',
        status: 500,
        message: 'x',
      }),
    ).toMatchObject({ kind: 'failed', current: true });
  });

  it('after a ready, an answer to a draft sent before it is not current (3.5d)', () => {
    const { timer, post, controller } = setup();
    controller.setEnvelope({ documents: { a: 1 }, media: {} });
    timer.fire();
    expect(post).toHaveBeenCalledOnce();
    controller.handle({ type: 'preview:ready', path: '/shop', protocol: 2 });
    expect(
      controller.handle({
        type: 'preview:rendered',
        path: '/blog',
        documents: [],
        limits: [],
        renderMs: 1,
        draftId: 1,
      }),
    ).toMatchObject({ kind: 'rendered', current: false });
  });

  it('reads a render: its page, its documents without a non-string entry, and its time', () => {
    const { controller } = setup();
    expect(
      controller.handle({
        type: 'preview:rendered',
        path: '/blog',
        documents: ['blog/a', 7, 'authors/b'],
        limits: [],
        renderMs: 12,
      }),
    ).toStrictEqual({
      kind: 'rendered',
      path: '/blog',
      documents: ['blog/a', 'authors/b'],
      limits: [],
      placeholders: [],
      renderMs: 12,
      current: true,
    });
  });

  it('reads the src of each placeholder of a render, and none from a bundle that sends no placeholders (3.5d)', () => {
    const { controller } = setup();
    expect(
      controller.handle({
        type: 'preview:rendered',
        path: '/blog',
        documents: ['blog/a'],
        limits: ['image-placeholder'],
        placeholders: [{ src: '/images/x.png' }, { src: '' }],
        renderMs: 3,
      }),
    ).toStrictEqual({
      kind: 'rendered',
      path: '/blog',
      documents: ['blog/a'],
      limits: ['image-placeholder'],
      placeholders: ['/images/x.png', ''],
      renderMs: 3,
      current: true,
    });
    expect(
      controller.handle({
        type: 'preview:rendered',
        path: '/blog',
        documents: ['blog/a'],
        limits: ['image-placeholder'],
        renderMs: 3,
      }),
    ).toMatchObject({ kind: 'rendered', placeholders: [] });
  });

  it('passes the limits of a render on, so that the shell can say a placeholder was used (3.4f)', () => {
    const { controller } = setup();
    expect(
      controller.handle({
        type: 'preview:rendered',
        path: '/blog',
        documents: [],
        limits: ['image-placeholder'],
        renderMs: 3,
      }),
    ).toStrictEqual({
      kind: 'rendered',
      path: '/blog',
      documents: [],
      limits: ['image-placeholder'],
      placeholders: [],
      renderMs: 3,
      current: true,
    });
  });

  it('reads an error answer: its status and its message', () => {
    const { controller } = setup();
    expect(
      controller.handle({
        type: 'preview:error',
        path: '/blog',
        status: 503,
        message: 'down',
      }),
    ).toStrictEqual({
      kind: 'failed',
      path: '/blog',
      status: 503,
      message: 'down',
      current: true,
    });
  });

  it('reads a 422 answer with the fields it names', () => {
    const { controller } = setup();
    const errors = [{ key: 'blog/a', path: ['title'], message: 'Too short' }];
    expect(
      controller.handle({
        type: 'preview:error',
        path: '/blog',
        status: 422,
        message: 'A draft does not fit its schema',
        errors,
      }),
    ).toStrictEqual({
      kind: 'failed',
      path: '/blog',
      status: 422,
      message: 'A draft does not fit its schema',
      errors,
      current: true,
    });
  });

  it('returns nothing for a message that is not the protocol', () => {
    const { timer, controller } = setup();
    expect(controller.handle(undefined)).toBeUndefined();
    expect(controller.handle({ type: 'other', path: '/' })).toBeUndefined();
    expect(controller.handle({ type: 'preview:ready' })).toBeUndefined();
    expect(timer.queued).toStrictEqual([]);
  });
});

describe('the media of the envelope', () => {
  it('sends the media as a copy, taken when the envelope is set', () => {
    const { timer, post, controller } = setup();
    const media: Record<
      string,
      { url: string; width: number; height: number; format: string }
    > = {
      '/img/a.png': { url: '/img/a.png', width: 2, height: 3, format: 'png' },
    };
    controller.setEnvelope({ documents: {}, media });
    media['/img/b.png'] = {
      url: '/img/b.png',
      width: 1,
      height: 1,
      format: 'png',
    };
    timer.fire();
    expect(post.mock.calls[0]?.[0].media).toStrictEqual({
      '/img/a.png': { url: '/img/a.png', width: 2, height: 3, format: 'png' },
    });
  });
});
