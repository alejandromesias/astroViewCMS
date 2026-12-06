import { describe, expect, it } from 'vitest';
import { createRenderModeTracker } from './render-mode.ts';

describe('createRenderModeTracker', () => {
  it.each([
    ['fresh', 'fresh'],
    ['shared', 'shared'],
    ['auto', 'auto (checking)'],
  ] as const)(
    'starts at the configured mode: %s shows as %s',
    (configured, shown) => {
      expect(createRenderModeTracker(configured).current()).toBe(shown);
    },
  );

  it('keeps the last mode the node answered in', () => {
    const tracker = createRenderModeTracker('auto');
    tracker.record('shared');
    expect(tracker.current()).toBe('shared');
    tracker.record('fresh');
    expect(tracker.current()).toBe('fresh');
    tracker.record('shared');
    expect(tracker.current()).toBe('shared');
  });

  it.each([null, '', 'auto', 'Fresh', 'fresh ', 'toString', '__proto__'])(
    'ignores the header %j',
    (header) => {
      const tracker = createRenderModeTracker('auto');
      tracker.record('fresh');
      tracker.record(header);
      expect(tracker.current()).toBe('fresh');
    },
  );

  it('ignores a header before any answer too, and keeps showing the configured mode', () => {
    const tracker = createRenderModeTracker('auto');
    tracker.record(null);
    expect(tracker.current()).toBe('auto (checking)');
  });
});
