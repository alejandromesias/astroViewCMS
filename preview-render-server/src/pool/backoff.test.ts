import { describe, expect, it } from 'vitest';
import { BACKOFF_MAX_MS, BACKOFF_START_MS, backoffMs } from './backoff.ts';

describe('backoffMs', () => {
  it('starts at the start value and doubles', () => {
    expect(BACKOFF_START_MS).toBe(1000);
    expect([1, 2, 3, 4, 5].map(backoffMs)).toEqual([
      1000, 2000, 4000, 8000, 16000,
    ]);
  });

  it.each([6, 7, 20, 2000])('stops at the maximum after %i failures', (n) => {
    expect(BACKOFF_MAX_MS).toBe(30_000);
    expect(backoffMs(n)).toBe(30_000);
  });
});
