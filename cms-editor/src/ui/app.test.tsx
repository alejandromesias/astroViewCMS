// @vitest-environment happy-dom
import { signal } from '@preact/signals';
import { render } from 'preact';
import { describe, expect, it, vi } from 'vitest';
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
  };
  return { shell, state };
}

async function mounted(view: ShellView, siteName = 'Acme') {
  const { shell, state } = shellWith(view);
  const root = document.createElement('div');
  render(<App shell={shell} strings={en} siteName={signal(siteName)} />, root);
  return { root, state };
}

describe('App', () => {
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
});
