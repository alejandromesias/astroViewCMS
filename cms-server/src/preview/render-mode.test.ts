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

  it('knows no spare count before the node has answered', () => {
    expect(createRenderModeTracker('fresh').spares()).toBeNull();
  });

  it.each(['0', '1', '2'])(
    'keeps the spare count %s the node reports',
    (count) => {
      const tracker = createRenderModeTracker('fresh');
      tracker.record('fresh', count);
      expect(tracker.spares()).toBe(Number(count));
    },
  );

  it('keeps the last count, and a mode and a count are independent', () => {
    const tracker = createRenderModeTracker('auto');
    tracker.record('shared', '2');
    tracker.record('fresh', '1');
    expect(tracker.spares()).toBe(1);
    tracker.record(null, '0');
    expect(tracker.current()).toBe('fresh');
    expect(tracker.spares()).toBe(0);
    tracker.record('shared');
    expect(tracker.spares()).toBe(0);
    expect(tracker.current()).toBe('shared');
  });

  it.each([null, '', '3', '-1', '1.5', 'two', ' 1', '01', 'NaN'])(
    'ignores the spare count %j',
    (count) => {
      const tracker = createRenderModeTracker('fresh');
      tracker.record('fresh', '2');
      tracker.record('fresh', count);
      expect(tracker.spares()).toBe(2);
    },
  );
});
