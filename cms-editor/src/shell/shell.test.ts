// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { createDraftStore, type DraftStore } from '../model/draft-store.ts';
import { en } from '../strings/en.ts';
import { createShell, type ShellDeps, scheduleTimeout } from './shell.ts';

const ORIGIN = 'http://preview.localhost:4401';

interface Reply {
  readonly status: number;
  readonly body: unknown;
}

/** The answers of the API by URL path. Each call is recorded, in order. */
function apiWith(replies: (url: string) => Reply) {
  const calls: string[] = [];
  const fetchImpl = vi.fn(async (url: string) => {
    calls.push(url);
    const reply = replies(url);
    return {
      ok: reply.status >= 200 && reply.status < 300,
      status: reply.status,
      json: async () => reply.body,
      text: async () => JSON.stringify(reply.body),
    };
  });
  return { calls, fetchImpl };
}

function statusBody(
  state: 'ready' | 'starting' | 'restarting' | 'failed',
  extra = {},
) {
  return {
    bundle: null,
    node: {
      state,
      bundleId: 'b1',
      error: state === 'failed' ? 'boom\nmore' : null,
    },
    ...extra,
  };
}

const OVERLAY = { documents: {}, media: {} };

/** The usual answers: the overlay is empty, and the preview URL carries the token `t1`. */
function standardReplies(status: () => unknown) {
  return (url: string): Reply => {
    if (url.startsWith('/api/status')) return { status: 200, body: status() };
    if (url.startsWith('/api/overlay')) return { status: 200, body: OVERLAY };
    if (url.startsWith('/api/preview-url'))
      return {
        status: 200,
        body: { url: `${ORIGIN}/?preview_token=t1`, origin: ORIGIN },
      };
    return { status: 404, body: {} };
  };
}

interface Harness {
  readonly deps: ShellDeps;
  readonly shell: ReturnType<typeof createShell>;
  readonly calls: string[];
  readonly frame: { postMessage: ReturnType<typeof vi.fn> };
  readonly listeners: Map<string, Set<(event: unknown) => void>>;
  /** The types the shell listened to, in order. */
  readonly listenedTo: string[];
  readonly timers: {
    run: () => void;
    ms: number;
    cancelled: boolean;
    done: boolean;
  }[];
  readonly fireTimers: () => void;
  readonly deliver: (event: {
    source: unknown;
    origin: string;
    data: unknown;
  }) => void;
  setStatus(status: unknown): void;
}

/** A shell on fakes: the API answers `status` (changeable), the frame is `frame`, the messages go to `listeners`. */
function harness(
  options: {
    status?: unknown;
    replies?: (url: string) => Reply;
    frameMissing?: boolean;
    drafts?: DraftStore;
  } = {},
): Harness {
  let status: unknown = options.status ?? statusBody('starting');
  const api = apiWith(options.replies ?? standardReplies(() => status));
  const frame = { postMessage: vi.fn() };
  /** The listeners by event type: a removal must name the type it was added under, as the browser requires. */
  const listeners = new Map<string, Set<(event: unknown) => void>>();
  const listenedTo: string[] = [];
  const timers: Harness['timers'] = [];
  const schedule = (run: () => void, ms: number) => {
    const timer = { run, ms, cancelled: false, done: false };
    timers.push(timer);
    return () => {
      timer.cancelled = true;
    };
  };
  const deps: ShellDeps = {
    fetchImpl: api.fetchImpl,
    strings: en,
    timeZone: 'UTC',
    frameWindow: () => (options.frameMissing === true ? undefined : frame),
    win: {
      addEventListener: (type, listener) => {
        listenedTo.push(type);
        const set = listeners.get(type) ?? new Set();
        set.add(listener as (event: unknown) => void);
        listeners.set(type, set);
      },
      removeEventListener: (type, listener) => {
        listeners.get(type)?.delete(listener as (event: unknown) => void);
      },
    },
    schedule,
    ...(options.drafts === undefined ? {} : { drafts: options.drafts }),
  };
  const shell = createShell(deps);
  return {
    deps,
    shell,
    calls: api.calls,
    frame,
    listeners,
    listenedTo,
    timers,
    fireTimers() {
      for (const timer of timers)
        if (!timer.cancelled && !timer.done) {
          timer.done = true;
          timer.run();
        }
    },
    deliver(event) {
      for (const listener of listeners.get('message') ?? []) listener(event);
    },
    setStatus(next) {
      status = next;
    },
  };
}

/** Lets the pending promises of the API calls finish. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

function urlCalls(h: Harness): string[] {
  return h.calls.filter((url) => url.startsWith('/api/preview-url'));
}

describe('the shell and the node', () => {
  it('starts with the frame waiting, an empty panel and no message', () => {
    const h = harness();
    expect(h.shell.view.value).toStrictEqual({
      originOnly: false,
      frameSrc: undefined,
      frameText: 'The preview opens when the preview node is ready.',
      unanswered: false,
      path: undefined,
      documents: [],
      lastValid: false,
      draftErrors: [],
      placeholder: undefined,
      status: undefined,
      message: undefined,
    });
  });

  it('does not ask for a page while the node is starting, and says so', async () => {
    const h = harness({ status: statusBody('starting') });
    h.shell.start();
    await settle();
    expect(h.shell.view.value.frameSrc).toBeUndefined();
    expect(h.shell.view.value.frameText).toBe('The preview node is starting.');
    expect(urlCalls(h)).toStrictEqual([]);
  });

  it('asks for the overlay and then for the URL once the node is ready', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() =>
      expect(h.shell.view.value.frameSrc).toBe(`${ORIGIN}/?preview_token=t1`),
    );
    expect(
      h.calls.filter((url) => !url.startsWith('/api/status')),
    ).toStrictEqual(['/api/overlay', '/api/preview-url?path=%2F']);
    expect(h.shell.view.value.frameText).toBeUndefined();
  });

  it('asks again after the node restarts, and not twice in one ready period', async () => {
    const h = harness({ status: statusBody('ready') });
    const stop = h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    h.setStatus(statusBody('ready'));
    h.fireTimers();
    await settle();
    expect(urlCalls(h)).toHaveLength(1);
    h.setStatus(statusBody('restarting'));
    h.fireTimers();
    await settle();
    expect(h.shell.view.value.frameText).toBe(
      'The preview node is restarting.',
    );
    h.setStatus(statusBody('ready'));
    h.fireTimers();
    await vi.waitFor(() => expect(urlCalls(h)).toHaveLength(2));
    stop();
  });

  it('does nothing on reload before the node has answered', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.reload();
    await settle();
    expect(urlCalls(h)).toStrictEqual([]);
  });

  it('shows the node error, and a failed node says its first line', async () => {
    const h = harness({ status: statusBody('failed') });
    h.shell.start();
    await settle();
    expect(h.shell.view.value.frameText).toBe('The preview node failed: boom');
    expect(h.shell.view.value.status?.isolation).toBeUndefined();
  });

  it('shows the frame waiting text when the status has no node part, and the status bar still updates', async () => {
    const h = harness({ status: { bundle: null, changesetSize: 3 } });
    h.shell.start();
    await vi.waitFor(() =>
      expect(h.shell.view.value.status?.saved).toBe('3 saved changes'),
    );
    expect(h.shell.view.value.frameText).toBe(en.frameWaiting);
  });

  it('shows the status bar texts of each answer', async () => {
    const h = harness({
      status: statusBody('starting', {
        changesetSize: 1,
        renderMode: 'fresh',
      }),
    });
    h.shell.start();
    await settle();
    expect(h.shell.view.value.status).toStrictEqual({
      saved: '1 saved change',
      build: undefined,
      sync: undefined,
      isolation: 'Preview mode: fresh',
    });
  });

  it('keeps the frame text of a node that is not ready, and clears it when ready', async () => {
    const h = harness({ status: statusBody('starting') });
    h.shell.start();
    await settle();
    h.setStatus(statusBody('ready'));
    h.fireTimers();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    expect(h.shell.view.value.frameText).toBeUndefined();
  });

  it('shows the origin message alone on another origin, and asks no more', async () => {
    const h = harness({
      status: statusBody('ready'),
      replies: (url) => {
        if (url.startsWith('/api/status'))
          return { status: 200, body: statusBody('ready') };
        if (url.startsWith('/api/overlay'))
          return { status: 200, body: OVERLAY };
        return {
          status: 403,
          body: { error: 'cross-origin', message: 'not origins.cms' },
        };
      },
    });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.originOnly).toBe(true));
    expect(h.shell.view.value.frameSrc).toBeUndefined();
    expect(h.shell.view.value.frameText).toBeUndefined();
    h.setStatus({ ...statusBody('ready'), changesetSize: 9 });
    h.fireTimers();
    await settle();
    expect(urlCalls(h)).toHaveLength(1);
    expect(h.shell.view.value.status?.saved).toBeUndefined();
  });

  it('keeps the status of an origin-only view empty, however the node answers', async () => {
    let answer: unknown = statusBody('ready');
    const h = harness({
      replies: (url) => {
        if (url.startsWith('/api/status')) return { status: 200, body: answer };
        if (url.startsWith('/api/overlay'))
          return { status: 200, body: OVERLAY };
        return {
          status: 403,
          body: { error: 'cross-origin', message: 'not origins.cms' },
        };
      },
    });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.originOnly).toBe(true));
    const statusBefore = h.shell.view.value.status;
    answer = { ...statusBody('ready'), changesetSize: 9 };
    const statusCalls = () =>
      h.calls.filter((url) => url.startsWith('/api/status')).length;
    const before = statusCalls();
    await vi.waitFor(() => {
      h.fireTimers();
      expect(statusCalls()).toBeGreaterThan(before);
    });
    await settle();
    expect(h.shell.view.value.status).toBe(statusBefore);
  });

  it('asks again on the next read after a failed URL request, and says why', async () => {
    let refused = true;
    const h = harness({
      replies: (url) => {
        if (url.startsWith('/api/status'))
          return { status: 200, body: statusBody('ready') };
        if (url.startsWith('/api/overlay'))
          return { status: 200, body: OVERLAY };
        if (refused)
          return {
            status: 500,
            body: { error: 'x', code: 'x', message: 'no' },
          };
        return {
          status: 200,
          body: { url: `${ORIGIN}/?preview_token=t2`, origin: ORIGIN },
        };
      },
    });
    h.shell.start();
    await vi.waitFor(() =>
      expect(h.shell.view.value.message).toStrictEqual({
        level: 'error',
        text: 'Could not reach the server: no',
      }),
    );
    expect(h.shell.view.value.frameSrc).toBeUndefined();
    refused = false;
    h.fireTimers();
    await vi.waitFor(() =>
      expect(h.shell.view.value.frameSrc).toBe(`${ORIGIN}/?preview_token=t2`),
    );
  });

  it('keeps going when the overlay cannot be read, and says so as an error', async () => {
    const h = harness({
      replies: (url) => {
        if (url.startsWith('/api/status'))
          return { status: 200, body: statusBody('ready') };
        if (url.startsWith('/api/overlay'))
          return { status: 500, body: { message: 'bad overlay' } };
        return {
          status: 200,
          body: { url: `${ORIGIN}/?preview_token=t1`, origin: ORIGIN },
        };
      },
    });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    expect(h.shell.view.value.message).toStrictEqual({
      level: 'error',
      text: 'Could not reach the server: bad overlay',
    });
  });

  it('posts the saved working copy of the overlay to the frame', async () => {
    const saved = { documents: { 'blog/a': { title: 'Saved' } }, media: {} };
    const h = harness({
      status: statusBody('ready'),
      replies: (url) => {
        if (url.startsWith('/api/status'))
          return { status: 200, body: statusBody('ready') };
        if (url.startsWith('/api/overlay')) return { status: 200, body: saved };
        return {
          status: 200,
          body: { url: `${ORIGIN}/?preview_token=t1`, origin: ORIGIN },
        };
      },
    });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: { type: 'preview:ready', path: '/', protocol: 2 },
    });
    h.fireTimers();
    expect(h.frame.postMessage).toHaveBeenCalledExactlyOnceWith(
      {
        type: 'preview:draft',
        protocol: 2,
        documents: { 'blog/a': { title: 'Saved' } },
        media: {},
        draftId: 1,
      },
      ORIGIN,
    );
  });

  it('posts nothing before the URL names an origin', async () => {
    const h = harness({
      status: statusBody('ready'),
      replies: (url) => {
        if (url.startsWith('/api/status'))
          return { status: 200, body: statusBody('ready') };
        if (url.startsWith('/api/overlay'))
          return { status: 200, body: OVERLAY };
        return { status: 500, body: { error: 'x', code: 'x', message: 'no' } };
      },
    });
    h.shell.start();
    await vi.waitFor(() =>
      expect(h.shell.view.value.message?.text).toBe(
        'Could not reach the server: no',
      ),
    );
    h.fireTimers();
    expect(h.frame.postMessage).not.toHaveBeenCalled();
  });

  it('posts nothing while there is no frame', async () => {
    const h = harness({ status: statusBody('ready'), frameMissing: true });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    h.fireTimers();
    expect(h.frame.postMessage).not.toHaveBeenCalled();
  });
});

describe('the shell and the frame', () => {
  it('reads the page and its documents from the frame, and keeps the render time', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: { type: 'preview:ready', path: '/blog', protocol: 2 },
    });
    expect(h.shell.view.value.path).toBe('/blog');
    expect(h.shell.view.value.message).toStrictEqual({
      level: 'ok',
      text: 'Page ready: /blog',
    });
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: {
        type: 'preview:rendered',
        path: '/blog',
        documents: ['blog/a', 'authors/b'],
        limits: [],
        renderMs: 9,
      },
    });
    expect(h.shell.view.value.documents).toStrictEqual(['blog/a', 'authors/b']);
    expect(h.shell.view.value.message).toStrictEqual({
      level: 'ok',
      text: 'Rendered /blog in 9 ms',
    });
  });

  it('shows the placeholder text while the last render shows a placeholder, and drops it on a render without one (3.4f)', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    const rendered = (limits: string[]) =>
      h.deliver({
        source: h.frame,
        origin: ORIGIN,
        data: {
          type: 'preview:rendered',
          path: '/blog',
          documents: ['blog/a'],
          limits,
          renderMs: 4,
        },
      });
    rendered(['image-placeholder']);
    expect(h.shell.view.value.placeholder).toBe(
      'image missing, placeholder shown',
    );
    rendered(['image-placeholder']);
    expect(h.shell.view.value.placeholder).toBe(
      'image missing, placeholder shown',
    );
    rendered([]);
    expect(h.shell.view.value.placeholder).toBeUndefined();
  });

  it('lists the documents of a render that shows a placeholder, and none once a render shows none (3.5d)', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    const rendered = (documents: string[], limits: string[], srcs?: string[]) =>
      h.deliver({
        source: h.frame,
        origin: ORIGIN,
        data: {
          type: 'preview:rendered',
          path: '/blog',
          documents,
          limits,
          ...(srcs === undefined
            ? {}
            : { placeholders: srcs.map((src) => ({ src })) }),
          renderMs: 4,
        },
      });
    expect(h.shell.imageState.value).toEqual({
      kind: 'none',
      documents: [],
      srcs: [],
    });
    rendered(
      ['blog/a', 'blog/b'],
      ['image-placeholder'],
      ['/images/x.png', ''],
    );
    expect(h.shell.imageState.value).toEqual({
      kind: 'placeholder',
      documents: ['blog/a', 'blog/b'],
      srcs: ['/images/x.png', ''],
    });
    rendered(['blog/a'], []);
    expect(h.shell.imageState.value).toEqual({
      kind: 'none',
      documents: [],
      srcs: [],
    });
  });

  it('keeps the placeholder notice and the refusal for a bundle that names no src, with no src to mark (3.5d)', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: {
        type: 'preview:rendered',
        path: '/blog',
        documents: ['blog/a'],
        limits: ['image-placeholder'],
        renderMs: 4,
      },
    });
    expect(h.shell.imageState.value).toEqual({
      kind: 'placeholder',
      documents: ['blog/a'],
      srcs: [],
    });
    expect(h.shell.view.value.placeholder).toBe(
      'image missing, placeholder shown',
    );
  });

  it('refuses the page documents after a render error, and a document opened from the page, but not a refused draft (3.5d)', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    const message = (status: number, data: Record<string, unknown> = {}) =>
      h.deliver({
        source: h.frame,
        origin: ORIGIN,
        data: {
          type: 'preview:error',
          path: '/',
          status,
          message: 'x',
          ...data,
        },
      });
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: {
        type: 'preview:rendered',
        path: '/',
        documents: ['blog/a'],
        limits: [],
        renderMs: 4,
      },
    });
    message(422, { errors: [] });
    expect(h.shell.imageState.value.kind).toBe('none');
    h.shell.noteOpened('blog/x');
    message(500);
    expect(h.shell.imageState.value).toEqual({
      kind: 'error',
      documents: ['blog/a', 'blog/x'],
      srcs: [],
    });
    h.shell.noteOpened('blog/y');
    expect(h.shell.imageState.value.documents).toEqual([
      'blog/a',
      'blog/x',
      'blog/y',
    ]);
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: {
        type: 'preview:rendered',
        path: '/',
        documents: ['blog/a'],
        limits: [],
        renderMs: 4,
      },
    });
    expect(h.shell.imageState.value.kind).toBe('none');
  });

  describe('the marks of a Save refusal (3.5d)', () => {
    const saveError = (key: string, path: (string | number)[]) => ({
      key,
      path,
      message: `${key} ${path.join('.')} is missing`,
    });
    const started = async () => {
      const h = harness({ status: statusBody('ready') });
      h.shell.start();
      await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
      return h;
    };
    const rendered = (h: Awaited<ReturnType<typeof started>>) =>
      h.deliver({
        source: h.frame,
        origin: ORIGIN,
        data: {
          type: 'preview:rendered',
          path: '/',
          documents: ['blog/a'],
          limits: [],
          renderMs: 4,
        },
      });

    it('stays through a clean render, and goes when its document is edited', async () => {
      const h = await started();
      rendered(h);
      const refused = saveError('blog/a', ['blocks', 0, 'image']);
      h.shell.saveRefused([refused]);
      rendered(h);
      expect(h.shell.view.value.draftErrors).toStrictEqual([refused]);
      h.shell.documentEdited('blog/b');
      expect(h.shell.view.value.draftErrors).toStrictEqual([refused]);
      h.shell.documentEdited('blog/a');
      expect(h.shell.view.value.draftErrors).toStrictEqual([]);
    });

    it('goes when a Save of its document is accepted', async () => {
      const h = await started();
      h.shell.saveRefused([saveError('blog/a', ['image'])]);
      h.shell.saveAccepted(['blog/a']);
      expect(h.shell.view.value.draftErrors).toStrictEqual([]);
    });

    it('a later refusal replaces the marks of its documents only', async () => {
      const h = await started();
      const a = saveError('blog/a', ['image']);
      const b = saveError('blog/b', ['image']);
      h.shell.saveRefused([a, b]);
      const newA = saveError('blog/a', ['title']);
      h.shell.saveRefused([newA]);
      expect(h.shell.view.value.draftErrors).toStrictEqual([newA, b]);
    });

    it("a discarded draft takes its own Save refusal, and another document's mark stays", async () => {
      const h = await started();
      const a = saveError('blog/a', ['image']);
      const b = saveError('blog/b', ['image']);
      h.shell.saveRefused([a, b]);
      h.shell.draftDiscarded('blog/a');
      expect(h.shell.view.value.draftErrors).toStrictEqual([b]);
    });

    it('a render refusal and a Save refusal are marked together, and a clean render clears only the render one', async () => {
      const h = await started();
      const renderRefusal = saveError('blog/a', ['title']);
      h.deliver({
        source: h.frame,
        origin: ORIGIN,
        data: {
          type: 'preview:error',
          path: '/',
          status: 422,
          message: 'A draft does not fit its schema',
          errors: [renderRefusal],
        },
      });
      const saveRefusal = saveError('blog/a', ['image']);
      h.shell.saveRefused([saveRefusal]);
      expect(h.shell.view.value.draftErrors).toStrictEqual([
        renderRefusal,
        saveRefusal,
      ]);
      rendered(h);
      expect(h.shell.view.value.draftErrors).toStrictEqual([saveRefusal]);
    });
  });

  it('a ready for the same page keeps its render failure until the page answers again; another page clears it (3.5d)', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    const ready = (path: string) =>
      h.deliver({
        source: h.frame,
        origin: ORIGIN,
        data: { type: 'preview:ready', path, protocol: 2 },
      });
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: {
        type: 'preview:rendered',
        path: '/',
        documents: ['blog/a'],
        limits: [],
        renderMs: 4,
      },
    });
    h.shell.noteOpened('blog/x');
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: { type: 'preview:error', path: '/', status: 500, message: 'x' },
    });
    expect(h.shell.renderFailed.value).toEqual(['blog/a', 'blog/x']);
    ready('/');
    expect(h.shell.renderFailed.value).toEqual(['blog/a', 'blog/x']);
    ready('/other');
    expect(h.shell.renderFailed.value).toEqual([]);
  });

  it('a repeated render error before a success keeps the page documents refused, and a success clears them (3.5d)', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    const error = () =>
      h.deliver({
        source: h.frame,
        origin: ORIGIN,
        data: { type: 'preview:error', path: '/', status: 500, message: 'x' },
      });
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: {
        type: 'preview:rendered',
        path: '/',
        documents: ['blog/a'],
        limits: [],
        renderMs: 4,
      },
    });
    error();
    error();
    expect(h.shell.renderFailed.value).toEqual(['blog/a']);
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: {
        type: 'preview:rendered',
        path: '/',
        documents: ['blog/a'],
        limits: [],
        renderMs: 4,
      },
    });
    expect(h.shell.renderFailed.value).toEqual([]);
  });

  it('ignores a message from another window, another origin, or before any URL', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: { type: 'preview:ready', path: '/early', protocol: 2 },
    });
    expect(h.shell.view.value.path).toBeUndefined();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    h.deliver({
      source: {},
      origin: ORIGIN,
      data: { type: 'preview:ready', path: '/evil', protocol: 2 },
    });
    h.deliver({
      source: h.frame,
      origin: 'http://evil.localhost',
      data: { type: 'preview:ready', path: '/evil', protocol: 2 },
    });
    expect(h.shell.view.value.path).toBeUndefined();
  });

  it('ignores a message that is not the protocol', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    const before = h.shell.view.value;
    h.deliver({ source: h.frame, origin: ORIGIN, data: { type: 'other' } });
    expect(h.shell.view.value).toBe(before);
  });

  it('shows a mismatch of protocol as an error', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: { type: 'preview:ready', path: '/', protocol: 1 },
    });
    expect(h.shell.view.value.message).toStrictEqual({
      level: 'error',
      text: en.previewMismatch,
    });
  });

  it('posts the drafts on top of the overlay, and posts them again after a draft changes', async () => {
    const store = createDraftStore();
    store.open('blog/a', { revision: 'r1', value: { title: 'Saved' } });
    const h = harness({
      status: statusBody('ready'),
      drafts: store,
      replies: (url) => {
        if (url.startsWith('/api/status'))
          return { status: 200, body: statusBody('ready') };
        if (url.startsWith('/api/overlay'))
          return {
            status: 200,
            body: { documents: { 'blog/a': { title: 'Saved' } }, media: {} },
          };
        return {
          status: 200,
          body: { url: `${ORIGIN}/?preview_token=t1`, origin: ORIGIN },
        };
      },
    });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: { type: 'preview:ready', path: '/', protocol: 2 },
    });
    h.fireTimers();
    expect(h.frame.postMessage).toHaveBeenLastCalledWith(
      {
        type: 'preview:draft',
        protocol: 2,
        documents: { 'blog/a': { title: 'Saved' } },
        media: {},
        draftId: 1,
      },
      ORIGIN,
    );
    store.set('blog/a', ['title'], 'Draft');
    h.shell.draftsChanged();
    h.fireTimers();
    expect(h.frame.postMessage).toHaveBeenLastCalledWith(
      {
        type: 'preview:draft',
        protocol: 2,
        documents: { 'blog/a': { title: 'Draft' } },
        media: {},
        draftId: 2,
      },
      ORIGIN,
    );
  });

  it('registers an upload with the preview, so the draft that names its URL is posted with the image (3.4d)', async () => {
    const STAGED = 'http://cms.localhost:4400/media/staging/abc.png';
    const store = createDraftStore();
    store.open('authors/ana', { revision: 'r1', value: { avatar: '' } });
    const h = harness({
      status: statusBody('ready'),
      drafts: store,
      replies: (url) => {
        if (url === '/api/media')
          return {
            status: 201,
            body: {
              id: 'abc',
              url: STAGED,
              width: 1,
              height: 1,
              format: 'png',
            },
          };
        if (url.startsWith('/api/status'))
          return { status: 200, body: statusBody('ready') };
        if (url.startsWith('/api/overlay'))
          return { status: 200, body: OVERLAY };
        return {
          status: 200,
          body: { url: `${ORIGIN}/?preview_token=t1`, origin: ORIGIN },
        };
      },
    });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: { type: 'preview:ready', path: '/', protocol: 2 },
    });
    h.fireTimers();
    const answer = await h.shell.uploadImage(
      new File(['png'], 'a.png', { type: 'image/png' }),
    );
    expect(answer.ok).toBe(true);
    store.set('authors/ana', ['avatar'], STAGED);
    h.shell.draftsChanged();
    h.fireTimers();
    expect(h.frame.postMessage).toHaveBeenLastCalledWith(
      {
        type: 'preview:draft',
        protocol: 2,
        documents: { 'authors/ana': { avatar: STAGED } },
        media: {
          [STAGED]: {
            url: STAGED,
            width: 1,
            height: 1,
            format: 'png',
          },
        },
        draftId: 2,
      },
      ORIGIN,
    );
  });

  it('registers no image whose upload failed', async () => {
    const store = createDraftStore();
    store.open('authors/ana', { revision: 'r1', value: { avatar: '' } });
    const h = harness({
      status: statusBody('ready'),
      drafts: store,
      replies: (url) => {
        if (url === '/api/media') return { status: 415, body: {} };
        if (url.startsWith('/api/status'))
          return { status: 200, body: statusBody('ready') };
        if (url.startsWith('/api/overlay'))
          return { status: 200, body: OVERLAY };
        return {
          status: 200,
          body: { url: `${ORIGIN}/?preview_token=t1`, origin: ORIGIN },
        };
      },
    });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: { type: 'preview:ready', path: '/', protocol: 2 },
    });
    h.fireTimers();
    const answer = await h.shell.uploadImage(
      new File(['png'], 'a.png', { type: 'image/png' }),
    );
    expect(answer.ok).toBe(false);
    store.set(
      'authors/ana',
      ['avatar'],
      'http://cms.localhost:4400/media/staging/x.png',
    );
    h.shell.draftsChanged();
    h.fireTimers();
    expect(h.frame.postMessage).toHaveBeenLastCalledWith(
      {
        type: 'preview:draft',
        protocol: 2,
        documents: {
          'authors/ana': {
            avatar: 'http://cms.localhost:4400/media/staging/x.png',
          },
        },
        media: {},
        draftId: 2,
      },
      ORIGIN,
    );
  });

  it('sends nothing when the drafts change before the overlay was read', () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.draftsChanged();
    h.fireTimers();
    expect(h.frame.postMessage).not.toHaveBeenCalled();
  });

  it('keeps the last valid version and the fields of a refused draft (422), and clears them when a render succeeds', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    const errors = [{ key: 'blog/a', path: ['title'], message: 'Too short' }];
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: {
        type: 'preview:error',
        path: '/blog',
        status: 422,
        message: 'A draft does not fit its schema',
        errors,
      },
    });
    expect(h.shell.view.value.lastValid).toBe(true);
    expect(h.shell.view.value.draftErrors).toStrictEqual(errors);
    expect(h.shell.view.value.message).toStrictEqual({
      level: 'error',
      text: 'Could not render /blog: A draft does not fit its schema',
    });
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: {
        type: 'preview:rendered',
        path: '/blog',
        documents: ['blog/a'],
        limits: [],
        renderMs: 9,
      },
    });
    expect(h.shell.view.value.lastValid).toBe(false);
    expect(h.shell.view.value.draftErrors).toStrictEqual([]);
  });

  it('shows a 422 without fields as a refused draft with no fields to mark', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: {
        type: 'preview:error',
        path: '/',
        status: 422,
        message: 'A draft does not fit its schema',
      },
    });
    expect(h.shell.view.value.lastValid).toBe(true);
    expect(h.shell.view.value.draftErrors).toStrictEqual([]);
  });

  it('does not treat another failure as a refused draft', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: {
        type: 'preview:error',
        path: '/',
        status: 503,
        message: '{"message":"down"}',
      },
    });
    expect(h.shell.view.value.lastValid).toBe(false);
    expect(h.shell.view.value.draftErrors).toStrictEqual([]);
  });

  it('shows a failed render, and a superseded one (409) not at all', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: { type: 'preview:ready', path: '/', protocol: 2 },
    });
    const shown = h.shell.view.value.message;
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: {
        type: 'preview:error',
        path: '/',
        status: 409,
        message: '{"code":"superseded"}',
      },
    });
    expect(h.shell.view.value.message).toBe(shown);
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: {
        type: 'preview:error',
        path: '/',
        status: 503,
        message: '{"message":"bad\\nstack"}',
      },
    });
    expect(h.shell.view.value.message).toStrictEqual({
      level: 'error',
      text: "The site's code did not load: bad",
    });
  });
});

describe('the shell and the browser check (9.4)', () => {
  it('reports no answer when the frame loads and five seconds pass without preview:ready', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    const created = h.timers.length;
    h.shell.frameLoaded();
    expect(h.timers.slice(created).map((timer) => timer.ms)).toStrictEqual([
      5000,
    ]);
    h.fireTimers();
    expect(h.shell.view.value.unanswered).toBe(true);
  });

  it('does not report when preview:ready came before the load', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: { type: 'preview:ready', path: '/', protocol: 2 },
    });
    const created = h.timers.length;
    h.shell.frameLoaded();
    expect(h.timers.slice(created)).toStrictEqual([]);
    expect(h.shell.view.value.unanswered).toBe(false);
  });

  it('does not report for a load that no URL of the shell started', () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    const created = h.timers.length;
    h.shell.frameLoaded();
    expect(h.timers.slice(created)).toStrictEqual([]);
  });

  it('checks only the first load of a navigation', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    h.shell.frameLoaded();
    const created = h.timers.length;
    h.shell.frameLoaded();
    expect(h.timers.slice(created)).toStrictEqual([]);
  });

  it('clears the message when preview:ready comes after it', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    h.shell.frameLoaded();
    h.fireTimers();
    expect(h.shell.view.value.unanswered).toBe(true);
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: { type: 'preview:ready', path: '/', protocol: 2 },
    });
    expect(h.shell.view.value.unanswered).toBe(false);
  });

  it('ends the wait when the bridge answers, so a later timer does not report', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    h.shell.frameLoaded();
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: { type: 'preview:ready', path: '/', protocol: 2 },
    });
    h.fireTimers();
    expect(h.shell.view.value.unanswered).toBe(false);
  });

  it('ends the wait on a protocol mismatch too, since the bridge did answer', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    h.shell.frameLoaded();
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: { type: 'preview:ready', path: '/', protocol: 1 },
    });
    h.fireTimers();
    expect(h.shell.view.value.unanswered).toBe(false);
  });

  it('does not start the check after a mismatch that came before the frame loaded', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: { type: 'preview:ready', path: '/', protocol: 1 },
    });
    h.shell.frameLoaded();
    h.fireTimers();
    expect(h.shell.view.value.unanswered).toBe(false);
  });

  it('fetches the overlay again on each page ready, and not only once per open', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    h.shell.frameLoaded();
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: { type: 'preview:ready', path: '/', protocol: 2 },
    });
    await vi.waitFor(() =>
      expect(
        h.calls.filter((url) => url.startsWith('/api/overlay')),
      ).toHaveLength(2),
    );
  });

  it('reloads the page the frame is on, not the homepage', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    h.shell.frameLoaded();
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: { type: 'preview:ready', path: '/blog', protocol: 2 },
    });
    h.shell.reload();
    await vi.waitFor(() =>
      expect(urlCalls(h)).toStrictEqual([
        '/api/preview-url?path=%2F',
        '/api/preview-url?path=%2Fblog',
      ]),
    );
  });

  it('removes its message listener when stopped', async () => {
    const h = harness({ status: statusBody('ready') });
    const stop = h.shell.start();
    expect(h.listeners.get('message')?.size).toBe(1);
    stop();
    expect(h.listeners.get('message')?.size ?? 0).toBe(0);
  });

  it('reloads the preview with a new URL, and starts the check again at its load', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    h.shell.frameLoaded();
    h.fireTimers();
    expect(h.shell.view.value.unanswered).toBe(true);
    h.shell.reload();
    await vi.waitFor(() => expect(urlCalls(h)).toHaveLength(2));
    expect(h.shell.view.value.unanswered).toBe(false);
    const created = h.timers.length;
    h.shell.frameLoaded();
    expect(h.timers.slice(created).map((timer) => timer.ms)).toStrictEqual([
      5000,
    ]);
  });

  it('ends the wait of the old load when the frame is reloaded', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    h.shell.frameLoaded();
    h.shell.reload();
    await vi.waitFor(() => expect(urlCalls(h)).toHaveLength(2));
    h.fireTimers();
    expect(h.shell.view.value.unanswered).toBe(false);
  });

  it('does nothing on reload while the node is not ready', async () => {
    const h = harness({ status: statusBody('starting') });
    h.shell.start();
    await settle();
    h.shell.reload();
    await settle();
    expect(urlCalls(h)).toStrictEqual([]);
  });
});

describe('the shell stops', () => {
  it('stops its reads, its listener and its wait, and ignores the frame afterwards', async () => {
    const h = harness({ status: statusBody('ready') });
    const stop = h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    h.shell.frameLoaded();
    const calls = h.calls.length;
    stop();
    h.fireTimers();
    await settle();
    expect(h.calls).toHaveLength(calls);
    expect(h.shell.view.value.unanswered).toBe(false);
    expect(h.listeners.get('message')?.size ?? 0).toBe(0);
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: { type: 'preview:ready', path: '/late', protocol: 2 },
    });
    expect(h.shell.view.value.path).toBeUndefined();
  });

  it('listens to the page messages only', () => {
    const h = harness();
    h.shell.start();
    expect(h.listenedTo).toStrictEqual(['message']);
  });
});

describe('scheduleTimeout', () => {
  it('runs once after the delay', async () => {
    const run = vi.fn();
    scheduleTimeout(run, 0);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(run).toHaveBeenCalledOnce();
  });

  it('does not run when it is cancelled before the delay', async () => {
    const run = vi.fn();
    const cancel = scheduleTimeout(run, 0);
    cancel();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(run).not.toHaveBeenCalled();
  });
});
