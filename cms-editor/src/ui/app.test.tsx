// @vitest-environment happy-dom
import { signal } from '@preact/signals';
import { render } from 'preact';
import { describe, expect, it, vi } from 'vitest';
import type {
  DocumentSession,
  OpenDocument,
} from '../model/document-session.ts';
import { createDraftStore } from '../model/draft-store.ts';
import { createSaveWorkflow } from '../model/save-workflow.ts';
import type { Shell, ShellView } from '../shell/shell.ts';
import { en } from '../strings/en.ts';
import { App } from './app.tsx';

const EMPTY: ShellView = {
  originOnly: false,
  frameSrc: undefined,
  frameText: undefined,
  unanswered: false,
  path: undefined,
  documents: [],
  lastValid: false,
  draftErrors: [],
  status: undefined,
  message: undefined,
};

function shellWith(view: ShellView) {
  const state = signal(view);
  const shell: Shell = {
    view: state,
    start: () => () => undefined,
    frameLoaded: vi.fn(),
    reload: vi.fn(),
    draftsChanged: vi.fn(),
    refreshOverlay: vi.fn(async () => undefined),
  };
  return { shell, state };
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
      strings={en}
      siteName={signal(siteName)}
    />,
    root,
  );
  return { root, state, session };
}

describe('App', () => {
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
        format: 'json',
        tree: {
          fields: [
            {
              kind: 'string',
              publicImage: true,
              path: 'image',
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
