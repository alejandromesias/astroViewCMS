// @vitest-environment happy-dom
import { signal } from '@preact/signals';
import { render } from 'preact';
import { describe, expect, it, vi } from 'vitest';
import { NO_IMAGE_STATE } from '../model/image-marks.ts';
import type { Shell, ShellView } from '../shell/shell.ts';
import { en } from '../strings/en.ts';
import { Frame } from './frame.tsx';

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

function mount(view: ShellView) {
  const shell: Shell = {
    view: signal(view),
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
  const root = document.createElement('div');
  render(<Frame view={view} shell={shell} strings={en} />, root);
  return { root, shell };
}

describe('Frame', () => {
  it('holds the site in an iframe, and reports its load to the shell', () => {
    const { root, shell } = mount({
      ...EMPTY,
      frameSrc: 'http://preview.localhost/',
    });
    const iframe = root.querySelector('iframe');
    expect(iframe?.id).toBe('preview');
    expect(iframe?.title).toBe('Site preview');
    expect(iframe?.getAttribute('src')).toBe('http://preview.localhost/');
    iframe?.dispatchEvent(new Event('load'));
    expect(shell.frameLoaded).toHaveBeenCalledOnce();
  });

  it('shows why the frame is not loaded, and no 9.4 message while it is not', () => {
    const { root } = mount({
      ...EMPTY,
      frameText: 'The preview node is starting.',
    });
    expect(root.querySelector('[role="status"]')?.textContent).toBe(
      'The preview node is starting.',
    );
    expect(root.querySelector('[role="alert"]')).toBeNull();
  });

  it('shows the 9.4 message when the bridge did not answer', () => {
    const { root } = mount({ ...EMPTY, unanswered: true });
    expect(root.querySelector('[role="alert"]')?.textContent).toBe(
      en.previewUnanswered,
    );
    expect(root.querySelector('[role="status"]')).toBeNull();
  });

  it('has the Reload preview button, which asks the shell to reload', () => {
    const { root, shell } = mount(EMPTY);
    const button = root.querySelector('button');
    expect(button?.textContent).toBe('Reload preview');
    button?.click();
    expect(shell.reload).toHaveBeenCalledOnce();
  });

  it('shows the last valid note only while the frame shows the last valid version', () => {
    const plain = mount({ ...EMPTY, frameSrc: 'http://preview.localhost/' });
    expect(plain.root.textContent).not.toContain(en.lastValidVersion);
    const lastValid = mount({
      ...EMPTY,
      frameSrc: 'http://preview.localhost/',
      lastValid: true,
    });
    expect(lastValid.root.querySelector('p[role="status"]')?.textContent).toBe(
      en.lastValidVersion,
    );
  });
});
