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

/** Runs the timers scheduled for this delay only, so the pause and the answer bound are told apart. */
function fireAt(timer: ReturnType<typeof fakeTimer>, ms: number): void {
  for (const item of timer.queued)
    if (!item.cancelled && !item.done && item.ms === ms) {
      item.done = true;
      item.run();
    }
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

  it('holds a change made while a draft is in flight, and sends it when that draft is answered (3.5d)', () => {
    const { timer, post, controller } = setup();
    controller.setEnvelope({ documents: { a: 1 }, media: {} });
    fireAt(timer, DRAFT_PAUSE_MS);
    controller.setEnvelope({ documents: { a: 2 }, media: {} });
    expect(
      timer.queued.filter(
        (item) => item.ms === DRAFT_PAUSE_MS && !item.cancelled && !item.done,
      ),
    ).toHaveLength(0);
    fireAt(timer, DRAFT_PAUSE_MS);
    expect(post).toHaveBeenCalledOnce();
    controller.handle({
      type: 'preview:rendered',
      path: '/blog',
      documents: [],
      limits: [],
      renderMs: 1,
    });
    fireAt(timer, DRAFT_PAUSE_MS);
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1]?.[0].documents).toStrictEqual({ a: 2 });
  });

  it('settles when the page has answered the latest envelope, not before (3.5d)', async () => {
    const { timer, controller } = setup();
    const settled = vi.fn();
    controller.setEnvelope({ documents: { a: 1 }, media: {} });
    const pending = controller.settled().then(settled);
    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();
    timer.fire();
    controller.handle({
      type: 'preview:error',
      path: '/blog',
      status: 500,
      message: 'x',
    });
    await pending;
    expect(settled).toHaveBeenCalledOnce();
  });

  it('treats a draft with no answer within the bound as silent, releases settled, and sends again on a later change (3.5d)', async () => {
    const timer = fakeTimer();
    const post = vi.fn<(message: DraftMessage) => void>();
    const onSilent = vi.fn();
    const controller = createPreviewController({
      post,
      schedule: timer.schedule,
      pauseMs: 10,
      answerBoundMs: 1000,
      onSilent,
    });
    controller.setEnvelope({ documents: { a: 1 }, media: {} });
    fireAt(timer, 10);
    expect(post).toHaveBeenCalledOnce();
    const settled = vi.fn();
    const pending = controller.settled().then(settled);
    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();
    fireAt(timer, 1000);
    await pending;
    expect(onSilent).toHaveBeenCalledOnce();
    controller.setEnvelope({ documents: { a: 2 }, media: {} });
    fireAt(timer, 10);
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1]?.[0].documents).toStrictEqual({ a: 2 });
  });

  it('does not call a draft silent when its answer comes within the bound (3.5d)', () => {
    const timer = fakeTimer();
    const onSilent = vi.fn();
    const controller = createPreviewController({
      post: vi.fn(),
      schedule: timer.schedule,
      pauseMs: 10,
      answerBoundMs: 1000,
      onSilent,
    });
    controller.setEnvelope({ documents: { a: 1 }, media: {} });
    fireAt(timer, 10);
    controller.handle({
      type: 'preview:rendered',
      path: '/blog',
      documents: [],
      limits: [],
      renderMs: 1,
    });
    fireAt(timer, 1000);
    expect(onSilent).not.toHaveBeenCalled();
  });

  it('does not call the old draft silent after a ready of the page that replaces it (3.5d)', () => {
    const timer = fakeTimer();
    const onSilent = vi.fn();
    const controller = createPreviewController({
      post: vi.fn(),
      schedule: timer.schedule,
      pauseMs: 10,
      answerBoundMs: 1000,
      onSilent,
    });
    controller.setEnvelope({ documents: { a: 1 }, media: {} });
    fireAt(timer, 10);
    controller.handle({ type: 'preview:ready', path: '/shop', protocol: 2 });
    fireAt(timer, 1000);
    expect(onSilent).not.toHaveBeenCalled();
  });

  it('settles at once when nothing is in flight or waiting (3.5d)', async () => {
    const { controller } = setup();
    const settled = vi.fn();
    await controller.settled().then(settled);
    expect(settled).toHaveBeenCalledOnce();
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
