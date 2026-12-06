// The memory cap of the render pool (WORKPLAN 3.0d, PHASE-3-DESIGN 6.2 as amended on 2026-12-06): at start the pool reads the
// memory limit of its machine, and runs with fewer spares when the node, one live worker and the configured spares do not fit.
import fs from 'node:fs';
import os from 'node:os';
import type { Spares } from '../types.ts';

const MB = 1024 * 1024;

/** The commit charge of each kind of process, in MB, with the margin included. */
export interface Footprint {
  /** The preview node itself. */
  readonly baseMB: number;
  /** A worker that renders. */
  readonly liveMB: number;
  /** A worker that waits warm. */
  readonly spareMB: number;
}

/** The most a spare count may cost: what the cap holds, with the reason when it is fewer than asked. */
export interface SpareSizing {
  readonly spares: Spares;
  /** Why the count is lower than asked; null when it is not. */
  readonly reason: string | null;
}

/** Where the cap came from. */
export interface MemoryCap {
  readonly bytes: number;
  readonly source: 'cgroup v2' | 'cgroup v1' | 'total RAM';
}

/**
 * How many of the `requested` spares fit in `capBytes`: the most, down to 0, with base + one live worker + that many spares
 * under the cap. When even 0 do not fit it answers 0, with the reason: the pool cannot do better, and renders still run.
 */
export function sizeSpares(
  requested: Spares,
  capBytes: number,
  footprint: Footprint,
): SpareSizing {
  const need = (spares: number): number =>
    (footprint.baseMB + footprint.liveMB + spares * footprint.spareMB) * MB;
  let spares: Spares = requested;
  while (spares > 0 && need(spares) > capBytes) spares = (spares - 1) as Spares;
  if (spares === requested) return { spares, reason: null };
  const capMB = Math.floor(capBytes / MB);
  return {
    spares,
    reason: `${requested} spares need ${Math.ceil(need(requested) / MB)} MB with the node and one live worker, and the memory cap is ${capMB} MB: running with ${spares}`,
  };
}

/** What the memory cap reader needs of the machine. */
export interface CapEnvironment {
  readonly platform: NodeJS.Platform;
  readonly readFile: (file: string) => string | undefined;
  readonly totalMemory: () => number;
}

const realEnvironment: CapEnvironment = {
  platform: process.platform,
  readFile: (file) => {
    try {
      return fs.readFileSync(file, 'utf8');
    } catch {
      return undefined;
    }
  },
  totalMemory: () => os.totalmem(),
};

/** A cgroup limit written as a number of bytes, or undefined for `max`, a missing file, or anything else. */
function parseLimit(text: string | undefined): number | undefined {
  const trimmed = text?.trim();
  if (trimmed === undefined || !/^\d+$/.test(trimmed)) return undefined;
  return Number(trimmed);
}

/**
 * The memory the node may use: the cgroup limit on Linux when there is one below the machine's RAM (v2 `memory.max`, then v1
 * `memory.limit_in_bytes`), else the total RAM. Windows has no cgroup and answers the total RAM.
 */
export function readMemoryCap(
  environment: CapEnvironment = realEnvironment,
): MemoryCap {
  const total = environment.totalMemory();
  if (environment.platform === 'linux') {
    const v2 = parseLimit(environment.readFile('/sys/fs/cgroup/memory.max'));
    if (v2 !== undefined && v2 < total) {
      return { bytes: v2, source: 'cgroup v2' };
    }
    const v1 = parseLimit(
      environment.readFile('/sys/fs/cgroup/memory/memory.limit_in_bytes'),
    );
    if (v1 !== undefined && v1 < total) {
      return { bytes: v1, source: 'cgroup v1' };
    }
  }
  return { bytes: total, source: 'total RAM' };
}

/**
 * The measured figures of 3.0d (Windows, commit charge per process, WORKPLAN section 6) with the 20% margin, from the heavier of
 * the two sites (AstroWind): the node 58 MB, a live worker 288 MB, a warm spare 233 MB.
 */
export const FOOTPRINT: Footprint = { baseMB: 70, liveMB: 346, spareMB: 280 };
