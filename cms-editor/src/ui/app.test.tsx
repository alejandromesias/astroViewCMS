// @vitest-environment happy-dom
import { signal } from '@preact/signals';
import { render } from 'preact';
import { describe, expect, it, vi } from 'vitest';
import type {
  DocumentSession,
  OpenDocument,
} from '../model/document-session.ts';
import { createDraftStore } from '../model/draft-store.ts';
import { NO_IMAGE_STATE } from '../model/image-marks.ts';
import { createDraftPersister } from '../model/persist.ts';
import { createSaveWorkflow } from '../model/save-workflow.ts';
import type { Shell, ShellView } from '../shell/shell.ts';
import { en } from '../strings/en.ts';
import { App } from './app.tsx';
import type { FieldServices } from './fields/field-props.ts';

const EMPTY: ShellView = {
  originOnly: false,
  frameSrc: undefined,
  frameText: undefined,
  unanswered: false,
  path: undefined,
  documents: [],
  lastValid: false,
  draftErrors: [],
  placeholder: undefined,
  status: undefined,
  message: undefined,
};

function shellWith(view: ShellView) {
  const state = signal(view);
  const shell: Shell = {
    view: state,
    imageState: signal(NO_IMAGE_STATE),
    renderFailed: signal<readonly string[]>([]),
    saveRefused: vi.fn(),
    saveAccepted: vi.fn(),
    documentEdited: vi.fn(),
    draftDiscarded: vi.fn(),
    noteOpened: vi.fn(),
    start: () => () => undefined,
    frameLoaded: vi.fn(),
    reload: vi.fn(),
    draftsChanged: vi.fn(),
    refreshOverlay: vi.fn(async () => undefined),
    uploadImage: vi.fn(),
  };
  return { shell, state };
}

/** The requests of the form's widgets, each answered with a network failure: no test here makes one. */
function servicesStub(): FieldServices {
  const failure = {
    ok: false as const,
    failure: { kind: 'network' as const, status: 0, text: 'no server' },
  };
  return {
    uploadImage: () => Promise.resolve(failure),
    listCollection: () => Promise.resolve(failure),
  };
}

/** A session that opens nothing: the form is empty, and the open is a spy. */
function sessionStub() {
  const session: DocumentSession = {
    current: signal<OpenDocument | undefined>(undefined),
    value: signal<unknown>(undefined),
    failure: signal<string | undefined>(undefined),
    open: vi.fn(async () => undefined),
    write: vi.fn(),
  };
  return session;
}

async function mounted(
  view: ShellView,
  siteName = 'Acme',
  session = sessionStub(),
) {
  const { shell, state } = shellWith(view);
  const root = document.createElement('div');
  render(
    <App
      shell={shell}
      session={session}
      services={servicesStub()}
      strings={en}
      siteName={signal(siteName)}
    />,
    root,
  );
  return { root, state, session };
}

describe('App', () => {
  it('hides the persistence warning and missing section when storage is kept and no drafts are missing', () => {
    const { shell } = shellWith(EMPTY);
    const restoration = {
      ready: signal(true),
      pending: signal(false),
      errors: signal([]),
      missing: signal([]),
      restore: vi.fn(async () => undefined),
      discard: vi.fn(),
    };
    const root = document.createElement('div');
    render(
      <App
        shell={shell}
        session={sessionStub()}
        services={servicesStub()}
        restoration={restoration}
        persistence={signal('kept')}
        siteName={signal('site')}
        strings={en}
      />,
      root,
    );
    expect(root.textContent).not.toContain(en.draftsNotKept);
    expect(root.textContent).not.toContain(en.missingDrafts);
    expect(root.textContent).not.toContain(en.retryDrafts);
  });
  it('shows restore errors by document and retries, but blocks opening while restoration is pending', () => {
    const { shell } = shellWith({ ...EMPTY, documents: ['blog/a'] });
    const session = sessionStub();
    const restore = vi.fn(async () => undefined);
    const restoration = {
      ready: signal(false),
      pending: signal(false),
      errors: signal([
        { level: 'error' as const, text: 'offline', field: 'blog/b' },
      ]),
      missing: signal([]),
      restore,
      discard: vi.fn(),
    };
    const root = document.createElement('div');
    render(
      <App
        shell={shell}
        session={session}
        services={servicesStub()}
        restoration={restoration}
        siteName={signal('site')}
        strings={en}
      />,
      root,
    );
    expect(root.querySelector('[role="alert"]')?.textContent).toBe(
      'blog/b: offline',
    );
    [...root.querySelectorAll('button')]
      .find((button) => button.textContent === en.retryDrafts)
      ?.click();
    expect(restore).toHaveBeenCalledOnce();
    root.querySelector<HTMLButtonElement>('aside li button')?.click();
    expect(session.open).not.toHaveBeenCalled();
  });
  it('shows the restored-draft warning on the open form', () => {
    const { shell } = shellWith(EMPTY);
    const session: DocumentSession = {
      ...sessionStub(),
      current: signal<OpenDocument | undefined>({
        key: 'a',
        generation: 1,
        format: 'json',
        tree: { fields: [] },
        restoredChanged: true,
      }),
    };
    const root = document.createElement('div');
    render(
      <App
        shell={shell}
        session={session}
        services={servicesStub()}
        siteName={signal('site')}
        strings={en}
      />,
      root,
    );
    expect(root.querySelector('section.form [role="alert"]')?.textContent).toBe(
      en.draftChanged,
    );
  });
  it('offers recovery for a missing draft and removes it only on discard', () => {
    const { shell } = shellWith(EMPTY);
    const discard = vi.fn();
    const restoration = {
      ready: signal(true),
      pending: signal(false),
      errors: signal([]),
      missing: signal([
        { documentKey: 'gone/a', baseRevision: 'r', value: { title: 'kept' } },
      ]),
      restore: vi.fn(async () => undefined),
      discard,
    };
    const root = document.createElement('div');
    render(
      <App
        shell={shell}
        session={sessionStub()}
        services={servicesStub()}
        restoration={restoration}
        siteName={signal('site')}
        strings={en}
      />,
      root,
    );
    expect(root.querySelector('textarea')?.value).toBe(
      '{\n  "title": "kept"\n}',
    );
    expect(
      [...root.querySelectorAll('button')].map((button) => button.textContent),
    ).toEqual([en.copyDraft, en.discardDraft, en.reloadPreview]);
    const button = [...root.querySelectorAll('button')].find(
      (item) => item.textContent === en.discardDraft,
    );
    button?.click();
    expect(discard).toHaveBeenCalledExactlyOnceWith('gone/a');
  });
  it('copies a missing draft as JSON', () => {
    const descriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    try {
      const { shell } = shellWith(EMPTY);
      const restoration = {
        ready: signal(true),
        pending: signal(false),
        errors: signal([]),
        missing: signal([
          { documentKey: 'gone/a', baseRevision: 'r', value: { text: 'mine' } },
        ]),
        restore: vi.fn(async () => undefined),
        discard: vi.fn(),
      };
      const root = document.createElement('div');
      render(
        <App
          shell={shell}
          session={sessionStub()}
          services={servicesStub()}
          restoration={restoration}
          siteName={signal('site')}
          strings={en}
        />,
        root,
      );
      [...root.querySelectorAll('button')]
        .find((item) => item.textContent === en.copyDraft)
        ?.click();
      expect(writeText).toHaveBeenCalledExactlyOnceWith(
        '{\n  "text": "mine"\n}',
      );
    } finally {
      if (descriptor === undefined)
        Reflect.deleteProperty(navigator, 'clipboard');
      else Object.defineProperty(navigator, 'clipboard', descriptor);
    }
  });
  it('copies nothing and raises no error when the page has no clipboard', () => {
    const descriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: undefined,
    });
    const errors: unknown[] = [];
    const onError = (event: ErrorEvent) => {
      errors.push(event.error);
    };
    window.addEventListener('error', onError);
    try {
      const { shell } = shellWith(EMPTY);
      const restoration = {
        ready: signal(true),
        pending: signal(false),
        errors: signal([]),
        missing: signal([
          { documentKey: 'gone/a', baseRevision: 'r', value: { text: 'mine' } },
        ]),
        restore: vi.fn(async () => undefined),
        discard: vi.fn(),
      };
      const root = document.createElement('div');
      render(
        <App
          shell={shell}
          session={sessionStub()}
          services={servicesStub()}
          restoration={restoration}
          siteName={signal('site')}
          strings={en}
        />,
        root,
      );
      [...root.querySelectorAll('button')]
        .find((item) => item.textContent === en.copyDraft)
        ?.click();
      expect(errors).toEqual([]);
    } finally {
      window.removeEventListener('error', onError);
      if (descriptor === undefined)
        Reflect.deleteProperty(navigator, 'clipboard');
      else Object.defineProperty(navigator, 'clipboard', descriptor);
    }
  });
  it('shows storage failure, names each document error, and uses translated change states', () => {
    const persister = createDraftPersister('site', { storage: null });
    persister.schedule('a', { baseRevision: 'r', value: 1 });
    persister.flush();
    const { shell } = shellWith(EMPTY);
    const base = createSaveWorkflow({
      fetchImpl: async () => Response.json({}),
      store: createDraftStore(),
      ready: signal(true),
      persist: vi.fn(),
      refresh: vi.fn(async () => undefined),
    });
    const workflow = {
      ...base,
      messages: signal([
        { level: 'error' as const, text: 'title: Required', field: 'blog/a' },
        { level: 'error' as const, text: 'title: Required', field: 'blog/b' },
        { level: 'ok' as const, text: 'Saved.' },
      ]),
      changes: signal([
        { key: 'blog/a', status: 'modified' as const, baseRevision: 'r' },
      ]),
    };
    const root = document.createElement('div');
    render(
      <App
        shell={shell}
        session={sessionStub()}
        services={servicesStub()}
        workflow={workflow}
        persistence={persister.status}
        siteName={signal('site')}
        strings={{
          ...en,
          changeStates: { created: 'uno', modified: 'dos', deleted: 'tres' },
        }}
      />,
      root,
    );
    expect(
      [...root.querySelectorAll('[role="alert"]')].map((p) => p.textContent),
    ).toEqual([
      en.draftsNotKept,
      'blog/a: title: Required',
      'blog/b: title: Required',
    ]);
    expect(root.querySelector('[role="status"]')?.textContent).toBe('Saved.');
    expect(
      root.querySelector('section[aria-label="Save and publish"] li')
        ?.textContent,
    ).toBe('blog/a: dos');
    persister.dispose();
  });

  it('wires save, publish and both conflict buttons with the document key', () => {
    const { shell } = shellWith(EMPTY);
    const base = createSaveWorkflow({
      fetchImpl: async () => Response.json({}),
      store: createDraftStore(),
      ready: signal(true),
      persist: vi.fn(),
      refresh: vi.fn(async () => undefined),
    });
    const save = vi.fn(async () => undefined);
    const publish = vi.fn(async () => undefined);
    const resolve = vi.fn(async () => undefined);
    const workflow = {
      ...base,
      save,
      publish,
      resolve,
      canSave: signal(true),
      canPublish: signal(true),
      conflicts: signal([{ key: 'blog/a', revision: 'r', value: {} }]),
    };
    const root = document.createElement('div');
    render(
      <App
        shell={shell}
        session={sessionStub()}
        services={servicesStub()}
        workflow={workflow}
        siteName={signal('site')}
        strings={en}
      />,
      root,
    );
    const buttons = [
      ...root.querySelectorAll<HTMLButtonElement>(
        'section[aria-label="Save and publish"] button',
      ),
    ];
    expect(buttons.map((button) => button.disabled)).toEqual([
      false,
      false,
      false,
      false,
    ]);
    for (const button of buttons) button.click();
    expect(save).toHaveBeenCalledOnce();
    expect(publish).toHaveBeenCalledOnce();
    expect(resolve.mock.calls).toEqual([
      ['blog/a', 'keep'],
      ['blog/a', 'discard'],
    ]);
  });
  it('disables save, publish and conflict choices when the workflow cannot run', () => {
    const { shell } = shellWith(EMPTY);
    const base = createSaveWorkflow({
      fetchImpl: async () => Response.json({}),
      store: createDraftStore(),
      ready: signal(false),
      persist: vi.fn(),
      refresh: vi.fn(async () => undefined),
    });
    const workflow = {
      ...base,
      busy: signal(true),
      canSave: signal(false),
      canPublish: signal(false),
      conflicts: signal([{ key: 'a', revision: 'r', value: 1 }]),
    };
    const root = document.createElement('div');
    render(
      <App
        shell={shell}
        session={sessionStub()}
        services={servicesStub()}
        workflow={workflow}
        siteName={signal('site')}
        strings={en}
      />,
      root,
    );
    expect(
      [
        ...root.querySelectorAll<HTMLButtonElement>(
          'section[aria-label="Save and publish"] button',
        ),
      ].map((button) => button.disabled),
    ).toEqual([true, true, true, true]);
  });
  it('takes save controls and the draft warning from the strings supplied to it', () => {
    const { shell } = shellWith(EMPTY);
    const workflow = createSaveWorkflow({
      fetchImpl: async () => Response.json({}),
      store: createDraftStore(),
      ready: signal(true),
      persist: vi.fn(),
      refresh: vi.fn(async () => undefined),
    });
    workflow.addConflict({ key: 'blog/a', revision: 'r', value: {} });
    const root = document.createElement('div');
    render(
      <App
        shell={shell}
        session={sessionStub()}
        services={servicesStub()}
        workflow={workflow}
        siteName={signal('site')}
        strings={{
          ...en,
          savePublishLabel: 'controls',
          save: 'save-label',
          publish: 'publish-label',
          changesetHeading: 'changes-label',
          keepMine: 'keep-label',
          discardMine: 'discard-label',
          draftChanged: 'warning-label',
        }}
      />,
      root,
    );
    const controls = root.querySelector('section[aria-label="controls"]');
    expect(controls?.textContent).toBe(
      'save-labelpublish-labelchanges-labelblog/a: warning-labelkeep-labeldiscard-label',
    );
  });
  it('shows the title, the site name, the side panel, the frame and the status bar', async () => {
    const { root } = await mounted({
      ...EMPTY,
      frameSrc: 'http://preview.localhost/?preview_token=t',
      documents: ['blog/a'],
      status: {
        saved: '1 saved change',
        build: undefined,
        sync: undefined,
        isolation: undefined,
      },
    });
    expect(root.querySelector('h1')?.textContent).toBe('Editor');
    expect(root.querySelector('[data-testid="site-name"]')?.textContent).toBe(
      'Acme',
    );
    expect(root.querySelector('aside h2')?.textContent).toBe(
      'Documents on this page',
    );
    expect(root.querySelector('iframe')?.getAttribute('src')).toBe(
      'http://preview.localhost/?preview_token=t',
    );
    expect(root.querySelector('footer')?.textContent).toContain(
      '1 saved change',
    );
  });

  it('opens a document in the form when its button in the side panel is pressed', async () => {
    const { root, session } = await mounted({
      ...EMPTY,
      documents: ['blog/a'],
    });
    root.querySelector<HTMLButtonElement>('li button')?.click();
    expect(session.open).toHaveBeenCalledExactlyOnceWith('blog/a');
  });

  it('lists a dirty document the render did not read, and discards its draft from the side panel', () => {
    const drafts = createDraftStore();
    drafts.open('landing/product', { revision: 'r', value: { title: 'A' } });
    drafts.set('landing/product', ['title'], 'B');
    const { shell } = shellWith(EMPTY);
    const restoration = {
      ready: signal(true),
      pending: signal(false),
      errors: signal([]),
      missing: signal([]),
      restore: vi.fn(async () => undefined),
      discard: vi.fn(),
    };
    const root = document.createElement('div');
    render(
      <App
        shell={shell}
        drafts={drafts}
        restoration={restoration}
        session={sessionStub()}
        services={servicesStub()}
        siteName={signal('site')}
        strings={en}
      />,
      root,
    );
    const item = root.querySelector('aside li[data-key="landing/product"]');
    expect(item?.textContent).toBe(`landing/product${en.discardDraft}`);
    [...(item?.querySelectorAll('button') ?? [])][1]?.click();
    expect(drafts.dirtyKeys()).toEqual([]);
    expect(restoration.discard).toHaveBeenCalledExactlyOnceWith(
      'landing/product',
    );
    expect(shell.draftsChanged).toHaveBeenCalledOnce();
  });

  it('lists a document that becomes dirty after the first render', async () => {
    const drafts = createDraftStore();
    drafts.open('landing/product', { revision: 'r', value: { title: 'A' } });
    drafts.set('landing/product', ['title'], 'B');
    const { shell } = shellWith(EMPTY);
    const root = document.createElement('div');
    render(
      <App
        shell={shell}
        drafts={drafts}
        session={sessionStub()}
        services={servicesStub()}
        siteName={signal('site')}
        strings={en}
      />,
      root,
    );
    drafts.open('blog/a', { revision: 'r', value: { title: 'A' } });
    drafts.set('blog/a', ['title'], 'B');
    await new Promise((resolve) => setTimeout(resolve, 0));
    const item = root.querySelector('aside li[data-key="blog/a"]');
    expect(item?.textContent).toBe(`blog/a${en.discardDraft}`);
  });

  it('discards a conflicted draft through the save workflow', () => {
    const drafts = createDraftStore();
    drafts.open('landing/product', { revision: 'r', value: { title: 'A' } });
    drafts.set('landing/product', ['title'], 'B');
    const { shell } = shellWith(EMPTY);
    const restoration = {
      ready: signal(true),
      pending: signal(false),
      errors: signal([]),
      missing: signal([]),
      restore: vi.fn(async () => undefined),
      discard: vi.fn(),
    };
    const base = createSaveWorkflow({
      fetchImpl: async () => Response.json({}),
      store: drafts,
      ready: signal(true),
      persist: vi.fn(),
      refresh: vi.fn(async () => undefined),
    });
    const resolve = vi.fn(async () => undefined);
    const workflow = {
      ...base,
      resolve,
      conflicts: signal([{ key: 'landing/product', revision: 'r', value: {} }]),
    };
    const root = document.createElement('div');
    render(
      <App
        shell={shell}
        drafts={drafts}
        restoration={restoration}
        workflow={workflow}
        session={sessionStub()}
        services={servicesStub()}
        siteName={signal('site')}
        strings={en}
      />,
      root,
    );
    const item = root.querySelector('aside li[data-key="landing/product"]');
    [...(item?.querySelectorAll('button') ?? [])][1]?.click();
    expect(resolve.mock.calls).toEqual([['landing/product', 'discard']]);
    expect(restoration.discard).not.toHaveBeenCalled();
    expect(shell.draftDiscarded).not.toHaveBeenCalled();
  });

  it("clears a conflicted draft's Save marks only once the discard succeeds", async () => {
    const drafts = createDraftStore();
    drafts.open('landing/product', { revision: 'r', value: { title: 'A' } });
    drafts.set('landing/product', ['title'], 'B');
    const { shell } = shellWith(EMPTY);
    const base = createSaveWorkflow({
      fetchImpl: async () => Response.json({}),
      store: drafts,
      ready: signal(true),
      persist: vi.fn(),
      refresh: vi.fn(async () => undefined),
    });
    const conflicts = signal([
      { key: 'landing/product', revision: 'r', value: {} },
    ]);
    const workflow = {
      ...base,
      conflicts,
      resolve: vi.fn(async () => {
        conflicts.value = [];
      }),
    };
    const root = document.createElement('div');
    render(
      <App
        shell={shell}
        drafts={drafts}
        workflow={workflow}
        session={sessionStub()}
        services={servicesStub()}
        siteName={signal('site')}
        strings={en}
      />,
      root,
    );
    const item = root.querySelector('aside li[data-key="landing/product"]');
    [...(item?.querySelectorAll('button') ?? [])][1]?.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(workflow.resolve).toHaveBeenCalledWith('landing/product', 'discard');
    expect(shell.draftDiscarded).toHaveBeenCalledWith('landing/product');
  });

  it('tells the session of a discard, so an upload started before it cannot write back', () => {
    const drafts = createDraftStore();
    drafts.open('landing/product', { revision: 'r', value: { title: 'A' } });
    drafts.set('landing/product', ['title'], 'B');
    const { shell } = shellWith(EMPTY);
    const discarded = vi.fn();
    const session = { ...sessionStub(), discarded };
    const root = document.createElement('div');
    render(
      <App
        shell={shell}
        drafts={drafts}
        session={session}
        services={servicesStub()}
        siteName={signal('site')}
        strings={en}
      />,
      root,
    );
    const item = root.querySelector('aside li[data-key="landing/product"]');
    [...(item?.querySelectorAll('button') ?? [])][1]?.click();
    expect(discarded).toHaveBeenCalledWith('landing/product');
  });

  it('shows its one message alone on another origin', async () => {
    const { root } = await mounted({
      ...EMPTY,
      originOnly: true,
      frameText: 'x',
    });
    expect(root.querySelector('[role="alert"]')?.textContent).toBe(
      en.notCmsOrigin,
    );
    expect(root.querySelector('iframe')).toBeNull();
    expect(root.querySelector('h1')).toBeNull();
    expect(root.querySelector('button')).toBeNull();
    expect(root.textContent).toBe(en.notCmsOrigin);
  });

  it('follows the shell view when it changes', async () => {
    const { root, state } = await mounted({ ...EMPTY, documents: ['blog/a'] });
    expect(root.querySelectorAll('li')).toHaveLength(1);
    state.value = { ...EMPTY, documents: ['blog/a', 'blog/b'] };
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(root.querySelectorAll('li')).toHaveLength(2);
  });

  it('gives a public image the thumbnail on the origin of the frame, and none without a usable address', async () => {
    const session: DocumentSession = {
      ...sessionStub(),
      current: signal<OpenDocument | undefined>({
        key: 'blog/a',
        generation: 1,
        format: 'json',
        tree: {
          fields: [
            {
              kind: 'string',
              publicImage: true,
              path: 'image',
              key: 'image',
              label: 'Image',
              hidden: false,
            },
          ],
        },
      }),
      value: signal<unknown>({ image: '/images/a.png' }),
    };
    const framed = await mounted(
      { ...EMPTY, frameSrc: 'http://preview.localhost:4401/?preview_token=t' },
      'Acme',
      session,
    );
    expect(
      framed.root.querySelector('img.thumbnail')?.getAttribute('src'),
    ).toBe('http://preview.localhost:4401/images/a.png');
    const notUrl = await mounted(
      { ...EMPTY, frameSrc: 'not a url' },
      'Acme',
      session,
    );
    expect(notUrl.root.querySelector('img.thumbnail')).toBeNull();
    const unframed = await mounted({ ...EMPTY }, 'Acme', session);
    expect(unframed.root.querySelector('img.thumbnail')).toBeNull();
  });
});
