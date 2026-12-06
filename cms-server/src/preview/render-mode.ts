// The render isolation mode that GET /api/status shows (WORKPLAN 3.0d, PHASE-3-DESIGN 6.2). The preview node answers its
// render, warm and validate routes with `x-avc-render-mode: fresh|shared`. The browser calls render itself, so cms-server
// learns the mode from the answers to its own warm and validate calls, and keeps the last value it saw.
import type { RenderIsolation } from 'preview-contract';

/** What the status shows: the mode the node last answered in, or `auto (checking)` under `auto` until it has answered. */
export type RenderModeName = 'fresh' | 'shared' | 'auto (checking)';

export interface RenderModeTracker {
  /** Records the header of one node answer. A value that is not `fresh` or `shared` (or no header) is ignored. */
  record(header: string | null): void;
  /** The mode to show. */
  current(): RenderModeName;
}

/** Starts at the configured mode: `fresh` and `shared` show as they are, `auto` shows as `auto (checking)`. */
export function createRenderModeTracker(
  configured: RenderIsolation,
): RenderModeTracker {
  let current: RenderModeName =
    configured === 'auto' ? 'auto (checking)' : configured;
  return {
    record(header) {
      if (header === 'fresh' || header === 'shared') current = header;
    },
    current: () => current,
  };
}
