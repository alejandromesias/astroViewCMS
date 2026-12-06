// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { en } from '../strings/en.ts';
import { createShell, type ShellDeps } from './shell.ts';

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

/** The usual answers: the overlay is empty, and the preview URL carries the token `t1`. */
function standardReplies(status: () => unknown) {
  return (url: string): Reply => {
    if (url.startsWith('/api/status')) return { status: 200, body: status() };
    if (url.startsWith('/api/overlay'))
      return { status: 200, body: { documents: {}, media: {} } };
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
  readonly listeners: Set<(event: unknown) => void>;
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
  } = {},
): Harness {
  let status: unknown = options.status ?? statusBody('starting');
  const api = apiWith(options.replies ?? standardReplies(() => status));
  const frame = { postMessage: vi.fn() };
  const listeners = new Set<(event: unknown) => void>();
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
      addEventListener: (_type, listener) => {
        listeners.add(listener as (event: unknown) => void);
      },
      removeEventListener: (_type, listener) => {
        listeners.delete(listener as (event: unknown) => void);
      },
    },
    schedule,
  };
  const shell = createShell(deps);
  return {
    deps,
    shell,
    calls: api.calls,
    frame,
    listeners,
    timers,
    fireTimers() {
      for (const timer of timers)
        if (!timer.cancelled && !timer.done) {
          timer.done = true;
          timer.run();
        }
    },
    deliver(event) {
      for (const listener of listeners) listener(event);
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

describe('the shell and the node', () => {
  it('does not ask for a page while the node is starting, and says so', async () => {
    const h = harness({ status: statusBody('starting') });
    h.shell.start();
    await settle();
    expect(h.shell.view.value.frameSrc).toBeUndefined();
    expect(h.shell.view.value.frameText).toBe('The preview node is starting.');
    expect(h.calls.some((url) => url.startsWith('/api/preview-url'))).toBe(
      false,
    );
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
    expect(
      h.calls.filter((url) => url.startsWith('/api/preview-url')),
    ).toHaveLength(1);
    h.setStatus(statusBody('restarting'));
    h.fireTimers();
    await settle();
    expect(h.shell.view.value.frameText).toBe(
      'The preview node is restarting.',
    );
    h.setStatus(statusBody('ready'));
    h.fireTimers();
    await vi.waitFor(() =>
      expect(
        h.calls.filter((url) => url.startsWith('/api/preview-url')),
      ).toHaveLength(2),
    );
    stop();
  });

  it('shows the node error, and a failed node says its first line', async () => {
    const h = harness({ status: statusBody('failed') });
    h.shell.start();
    await settle();
    expect(h.shell.view.value.frameText).toBe('The preview node failed: boom');
    expect(h.shell.view.value.status?.isolation).toBeUndefined();
  });

  it('shows the frame waiting text when the status has no node part', async () => {
    const h = harness({ status: {} });
    h.shell.start();
    await settle();
    expect(h.shell.view.value.frameText).toBe(en.frameWaiting);
  });

  it('shows the status bar texts of each answer', async () => {
    const h = harness({
      status: statusBody('starting', { changesetSize: 1, renderMode: 'fresh' }),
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
          return { status: 200, body: { documents: {}, media: {} } };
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
    h.fireTimers();
    await settle();
    expect(
      h.calls.filter((url) => url.startsWith('/api/preview-url')),
    ).toHaveLength(1);
  });

  it('asks again on the next read after a failed URL request, and says why', async () => {
    let refused = true;
    const h = harness({
      replies: (url) => {
        if (url.startsWith('/api/status'))
          return { status: 200, body: statusBody('ready') };
        if (url.startsWith('/api/overlay'))
          return { status: 200, body: { documents: {}, media: {} } };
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

  it('keeps going when the overlay cannot be read, and says so', async () => {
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
    expect(h.shell.view.value.message?.text).toBe(
      'Could not reach the server: bad overlay',
    );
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

  it('posts the overlay to the frame, on the origin the URL named, after the pause', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: { type: 'preview:ready', path: '/', protocol: 2 },
    });
    h.fireTimers();
    expect(h.frame.postMessage).toHaveBeenCalledExactlyOnceWith(
      { type: 'preview:draft', protocol: 2, documents: {}, media: {} },
      ORIGIN,
    );
  });

  it('ignores a message from another window or another origin', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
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

  it('ignores every message while no frame exists or no URL was given', () => {
    const h = harness({ frameMissing: true });
    h.shell.start();
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: { type: 'preview:ready', path: '/', protocol: 2 },
    });
    expect(h.shell.view.value.path).toBeUndefined();
  });

  it('shows a mismatch of protocol as an error, and does not count it as an answer', async () => {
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
    h.shell.frameLoaded();
    expect(h.timers).toStrictEqual([]);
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

  it('reloads the preview with a new URL, and starts the check again at its load', async () => {
    const h = harness({ status: statusBody('ready') });
    h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    h.shell.frameLoaded();
    h.fireTimers();
    expect(h.shell.view.value.unanswered).toBe(true);
    h.shell.reload();
    await vi.waitFor(() =>
      expect(
        h.calls.filter((url) => url.startsWith('/api/preview-url')),
      ).toHaveLength(2),
    );
    expect(h.shell.view.value.unanswered).toBe(false);
    const created = h.timers.length;
    h.shell.frameLoaded();
    expect(h.timers.slice(created).map((timer) => timer.ms)).toStrictEqual([
      5000,
    ]);
  });

  it('does nothing on reload while the node is not ready', async () => {
    const h = harness({ status: statusBody('starting') });
    h.shell.start();
    await settle();
    h.shell.reload();
    await settle();
    expect(h.calls.some((url) => url.startsWith('/api/preview-url'))).toBe(
      false,
    );
  });
});

describe('the shell stops', () => {
  it('stops its reads and ignores the frame afterwards', async () => {
    const h = harness({ status: statusBody('ready') });
    const stop = h.shell.start();
    await vi.waitFor(() => expect(h.shell.view.value.frameSrc).toBeDefined());
    stop();
    expect(h.listeners.size).toBe(0);
    h.deliver({
      source: h.frame,
      origin: ORIGIN,
      data: { type: 'preview:ready', path: '/late', protocol: 2 },
    });
    expect(h.shell.view.value.path).toBeUndefined();
  });
});
