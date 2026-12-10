// @vitest-environment happy-dom
import { render } from 'preact';
import { describe, expect, it } from 'vitest';
import type { ShellView } from '../shell/shell.ts';
import { StatusBar } from './status-bar.tsx';

const REPORT = {
  reportProblem: 'Report a problem',
  reportProblemHint: 'Read the file first.',
};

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
        {...REPORT}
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
        {...REPORT}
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
    render(<StatusBar view={EMPTY} {...REPORT} />, root);
    expect(root.querySelector('li')).toBeNull();
    expect(root.querySelector('p')).toBeNull();
    render(
      <StatusBar
        view={{
          ...EMPTY,
          message: { level: 'error', text: 'Could not render /x' },
        }}
        {...REPORT}
      />,
      root,
    );
    const message = root.querySelector('p');
    expect(message?.textContent).toBe('Could not render /x');
    expect(message?.dataset.level).toBe('error');
  });

  it('offers the diagnostics file as a download under its own name (3.8b)', () => {
    const root = document.createElement('div');
    render(<StatusBar view={EMPTY} {...REPORT} />, root);
    const link = root.querySelector('a');
    expect(link?.getAttribute('href')).toBe('/api/diagnostics');
    expect(link?.getAttribute('download')).toBe('avc-diagnostics.json');
    expect(link?.textContent).toBe('Report a problem');
    expect(root.querySelector('span')?.textContent).toBe(
      'Read the file first.',
    );
  });
});
