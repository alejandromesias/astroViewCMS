// The wait after a worker failed to load (PHASE-3-DESIGN 6.2): 1, 2, 4 s, up to 30 s.

export const BACKOFF_START_MS = 1000;
export const BACKOFF_MAX_MS = 30_000;

/** The wait, in ms, after `failures` loads failed in a row (1 or more). */
export function backoffMs(failures: number): number {
  return Math.min(BACKOFF_MAX_MS, BACKOFF_START_MS * 2 ** (failures - 1));
}
