// The render isolation setting of a site config (WORKPLAN 3.0d, PHASE-3-DESIGN 6.2): a mode, and for `fresh` the number of warm
// spares. The preview node reads it to start its render pool, and cms-server reads the same file to report it, so one function
// resolves it for both.

/** How the preview node isolates renders: `fresh` is a use-once worker (a child process) per render, `shared` is one long-lived
 *  worker, `auto` starts shared and switches to `fresh` when the site keeps state between renders. */
export type RenderIsolation = 'fresh' | 'shared' | 'auto';

/** The warm spares kept under `fresh`: a small machine runs with fewer. */
export type Spares = 0 | 1 | 2;

/** A mode alone, or the mode with the number of warm spares (default `auto` and 2). */
export type RenderIsolationConfig =
  | RenderIsolation
  | { mode?: RenderIsolation; spares?: Spares; idleMinutes?: number };

export interface RenderIsolationSettings {
  readonly mode: RenderIsolation;
  readonly spares: Spares;
  /** The editing session ends after this many minutes with no render or warm call, and the workers exit. */
  readonly idleMinutes: number;
}

const MODES: readonly RenderIsolation[] = ['fresh', 'shared', 'auto'];
const SPARES: readonly Spares[] = [0, 1, 2];
const DEFAULT_SPARES: Spares = 2;
export const DEFAULT_IDLE_MINUTES = 15;

function modeOf(value: unknown): RenderIsolation {
  const mode = MODES.find((candidate) => candidate === value);
  if (mode === undefined) {
    throw new Error(
      `renderIsolation must be "fresh", "shared" or "auto", not ${JSON.stringify(value)}`,
    );
  }
  return mode;
}

function sparesOf(value: unknown): Spares {
  const spares = SPARES.find((candidate) => candidate === value);
  if (spares === undefined) {
    throw new Error(
      `renderIsolation.spares must be 0, 1 or 2, not ${JSON.stringify(value)}`,
    );
  }
  return spares;
}

function idleMinutesOf(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new Error(
      `renderIsolation.idleMinutes must be a number above 0, not ${JSON.stringify(value)}`,
    );
  }
  return value;
}

/** The settings of a config value: nothing is `auto` with 2 spares and 15 idle minutes, a string is a mode, and an object has
 *  `mode`, `spares` and `idleMinutes` (all optional). Anything else, and any other key of the object, throws. */
export function resolveRenderIsolation(
  value: unknown,
): RenderIsolationSettings {
  if (value === undefined) {
    return {
      mode: 'auto',
      spares: DEFAULT_SPARES,
      idleMinutes: DEFAULT_IDLE_MINUTES,
    };
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return {
      mode: modeOf(value),
      spares: DEFAULT_SPARES,
      idleMinutes: DEFAULT_IDLE_MINUTES,
    };
  }
  const entries = Object.entries(value);
  const unknown = entries.find(
    ([key]) => key !== 'mode' && key !== 'spares' && key !== 'idleMinutes',
  );
  if (unknown !== undefined) {
    throw new Error(
      `renderIsolation has no setting "${unknown[0]}": use "mode", "spares" and "idleMinutes"`,
    );
  }
  const settings = Object.fromEntries(entries);
  return {
    mode: 'mode' in settings ? modeOf(settings.mode) : 'auto',
    spares: 'spares' in settings ? sparesOf(settings.spares) : DEFAULT_SPARES,
    idleMinutes:
      'idleMinutes' in settings
        ? idleMinutesOf(settings.idleMinutes)
        : DEFAULT_IDLE_MINUTES,
  };
}
