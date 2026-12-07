// @vitest-environment happy-dom
import { render } from 'preact';
import { describe, expect, it } from 'vitest';
import type { ShellView } from '../shell/shell.ts';
import { StatusBar } from './status-bar.tsx';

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

describe('StatusBar', () => {
  it('shows the placeholder part after the status parts (3.4f)', () => {
    const root = document.createElement('div');
    render(
      <StatusBar
        view={{
          ...EMPTY,
          status: {
            saved: undefined,
            build: undefined,
            sync: undefined,
            isolation: undefined,
          },
          placeholder: 'image missing, placeholder shown',
        }}
      />,
      root,
    );
    expect(
      [...root.querySelectorAll('li')].map((item) => item.textContent),
    ).toStrictEqual(['image missing, placeholder shown']);
  });

  it('lists the parts the status reports, and leaves out the others', () => {
    const root = document.createElement('div');
    render(
      <StatusBar
        view={{
          ...EMPTY,
          status: {
            saved: '2 saved changes',
            build: undefined,
            sync: 'Synced at 10:05:09',
            isolation: 'Preview mode: shared',
          },
        }}
      />,
      root,
    );
    expect(
      [...root.querySelectorAll('li')].map((item) => item.textContent),
    ).toStrictEqual([
      '2 saved changes',
      'Synced at 10:05:09',
      'Preview mode: shared',
    ]);
  });

  it('shows the last message with its level, and nothing when there is none', () => {
    const root = document.createElement('div');
    render(<StatusBar view={EMPTY} />, root);
    expect(root.querySelector('li')).toBeNull();
    expect(root.querySelector('p')).toBeNull();
    render(
      <StatusBar
        view={{
          ...EMPTY,
          message: { level: 'error', text: 'Could not render /x' },
        }}
      />,
      root,
    );
    const message = root.querySelector('p');
    expect(message?.textContent).toBe('Could not render /x');
    expect(message?.dataset.level).toBe('error');
  });
});
