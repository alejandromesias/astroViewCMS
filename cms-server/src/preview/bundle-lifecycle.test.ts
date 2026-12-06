import {
  copyFile,
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  utimes,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  type BundleJson,
  bundleJsonSchema,
  SCHEMA_VERSION,
} from 'preview-contract';
import { PROTOCOL_VERSION } from 'preview-protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIXTURE_BUNDLE } from '../../test/helpers/bundle.ts';
import { BundleError } from '../bundle/read.ts';
import type { BundleRef } from '../bundle/source.ts';
import type { RepoTx } from '../git/ops.ts';
import type { Logger } from '../log.ts';
import type { BuildJob, BuildResult } from './build-runner.ts';
import {
  type BundleLifecycle,
  type Candidate,
  createBundleLifecycle,
  type LifecycleOptions,
  type LifecycleRepo,
  type TriggerReason,
} from './bundle-lifecycle.ts';
import { collectBundles } from './bundles.ts';
import { emptyState, type PreviewState, type StateStore } from './state.ts';
import { createStatus, type Status } from './status.ts';
import type { Supervisor } from './supervisor.ts';

// A bundle folder that cannot be removed while a test sets `failure`: discard's warning (2.10m). Otherwise the real removal runs.
const removals = vi.hoisted(() => ({
  failure: undefined as Error | undefined,
}));
vi.mock('./bundles.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('./bundles.ts')>();
  return {
    ...original,
    removeBundle: async (bundlesDir: string, bundleId: string) => {
      if (removals.failure !== undefined) throw removals.failure;
      return original.removeBundle(bundlesDir, bundleId);
    },
  };
});

// The commit cms/work points to, and origin's branch. Both are full SHAs, as git prints them.
const HEAD = 'h'.repeat(40);
const BASE = 'b'.repeat(40);
// The bundles folder of the fakes. Only paths are built from it; the files of a bundle are read through the fakes.
const BUNDLES = path.resolve('lifecycle-test-bundles');
// The bundle the state names before a test's trigger.
const OLD = 'old-bundle';

type SwapAnswer = Awaited<ReturnType<Supervisor['swap']>>;
type StartAnswer = Awaited<ReturnType<Supervisor['start']>>;

/** A logger whose calls are spies. */
function spyLog() {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn() } satisfies Logger;
}

/** The result of a build that passes, for the bundle the job names. */
function okBuild(job: BuildJob): Promise<BuildResult> {
  return Promise.resolve({
    bundleId: job.bundleId,
    dir: path.join(BUNDLES, job.bundleId),
    ok: true,
    firstError: null,
  });
}

/** A build answer that fails, with `message` as its first error in `file` (or none). */
function failedBuild(message: string, file: string | null = null) {
  return (job: BuildJob): Promise<BuildResult> =>
    Promise.resolve({
      bundleId: job.bundleId,
      dir: path.join(BUNDLES, job.bundleId),
      ok: false,
      firstError: { file, message },
    });
}

/** A builder whose calls are spies. `stop` is a spy too. */
function fakeBuilder(
  answer: (job: BuildJob) => Promise<BuildResult> = okBuild,
) {
  return Object.assign(vi.fn(answer), {
    stop: vi.fn(() => Promise.resolve()),
  });
}

/** A supervisor whose calls are spies. `swap` and `start` answer `ok` unless the test gives an answer. */
function fakeSupervisor(answers: {
  swap?: (() => Promise<SwapAnswer>) | undefined;
  start?: (() => Promise<StartAnswer>) | undefined;
}) {
  return {
    start: vi.fn(
      answers.start ?? (() => Promise.resolve<StartAnswer>({ ok: true })),
    ),
    swap: vi.fn(
      answers.swap ?? (() => Promise.resolve<SwapAnswer>({ ok: true })),
    ),
    stop: vi.fn(() => Promise.resolve()),
    status: vi.fn(() => ({
      state: 'ready' as const,
      port: 4401,
      bundleId: null,
      failures: 0,
      error: null,
    })),
  };
}

/**
 * A state store in memory, whose `set` is a spy. A write applies at once. `holdWrite` makes the next write that has no hold
 * settle only when the function it returns is called (2.10m-1: a write still in flight while another swap runs).
 */
function memoryStore(initial: PreviewState) {
  let state = initial;
  const holds: Promise<void>[] = [];
  return {
    get: (): PreviewState => state,
    set: vi.fn((next: PreviewState) => {
      state = next;
      return holds.shift() ?? Promise.resolve();
    }),
    holdWrite(): () => void {
      let release: () => void = () => undefined;
      holds.push(
        new Promise<void>((resolve) => {
          release = resolve;
        }),
      );
      return () => release();
    },
    keptBundles: (): ReadonlySet<string> => new Set<string>(),
  } satisfies StateStore & { set: unknown; holdWrite: () => () => void };
}

/**
 * The repo of the tests: `cms/work` resolves to HEAD, and origin's branch to `upstream` (BASE, until a test moves it).
 * Each read is recorded in order. `gate`, when given, holds each read until it resolves (a read that is still pending).
 */
function fakeRepo(gate: Promise<void> = Promise.resolve()) {
  const locks: string[] = [];
  const reads: string[] = [];
  let upstream = BASE;
  let head = HEAD;
  // The fake's history, one parent per commit: `HEAD` is a save made on `BASE`, as on a synced upstream (2.10f).
  const parents = new Map<string, string>([[HEAD, BASE]]);
  const repo: LifecycleRepo = {
    locked: (holder, work) => {
      locks.push(holder);
      const tx: Pick<RepoTx, 'revParse' | 'isAncestor'> = {
        revParse: async (ref) => {
          await gate;
          reads.push(ref);
          return ref === 'origin/main' ? upstream : head;
        },
        isAncestor: async (ancestor, descendant) => {
          for (
            let commit: string | undefined = descendant;
            commit !== undefined;
            commit = parents.get(commit)
          )
            if (commit === ancestor) return true;
          return false;
        },
      };
      return work(tx);
    },
  };
  return {
    repo,
    locks,
    reads,
    /** Moves origin's branch, as a sync that fetched a new commit would. */
    moveUpstream: (sha: string) => {
      upstream = sha;
    },
    /** Moves `cms/work`, as a sync that re-applied new saves would. */
    moveHead: (sha: string) => {
      head = sha;
    },
  };
}

/**
 * The fixture's bundle.json, parsed, with its protocolVersion set to `protocolVersion`, and its schemaVersion set to
 * `schemaVersion` (null: the bundle.json has none).
 */
async function identityWith(
  protocolVersion: number,
  schemaVersion: number | null = SCHEMA_VERSION,
): Promise<BundleJson> {
  const text = await readFile(path.join(FIXTURE_BUNDLE, 'bundle.json'), 'utf8');
  return {
    ...bundleJsonSchema.parse(JSON.parse(text)),
    protocolVersion,
    schemaVersion: schemaVersion ?? undefined,
  };
}

/** The bundle id of a manifest folder: the folder above `manifest/`. */
function bundleIdOf(manifestDir: string): string {
  return path.basename(path.dirname(manifestDir));
}

interface RigOptions {
  readonly state?: PreviewState;
  readonly build?: (job: BuildJob) => Promise<BuildResult>;
  readonly swap?: () => Promise<SwapAnswer>;
  readonly start?: () => Promise<StartAnswer>;
  /** The protocolVersion of each bundle, by bundleId. A bundle absent here is the server's own. `null` is no bundle.json. */
  readonly versions?: ReadonlyMap<string, number | null>;
  /** The default: a fake reader over `versions`. `real` leaves the lifecycle's own reader, which reads the folder. */
  readonly reader?: 'fake' | 'real';
  /** Replaces the fake reader with `readBundle`. Ignored with `reader: 'real'`. */
  readonly readBundle?: LifecycleOptions['readBundle'];
  /** Replaces the file reader of the start-up check. Not given: the lifecycle's own reader, which reads the folder. */
  readonly readFiles?: LifecycleOptions['readFiles'];
  readonly bundlesDir?: string;
  /** Holds every read of the repo until it resolves, so a test can stop the lifecycle while a read is pending. */
  readonly gate?: Promise<void>;
}

/** A lifecycle over fakes, with the parts a test checks. Bundle ids are `b-1`, `b-2`, ... in build order. */
async function rigOf(options: RigOptions = {}) {
  const log = spyLog();
  const { repo, locks, reads, moveUpstream, moveHead } = fakeRepo(options.gate);
  const build = fakeBuilder(options.build);
  const supervisor = fakeSupervisor({
    swap: options.swap,
    start: options.start,
  });
  const store = memoryStore(options.state ?? emptyState());
  const status: Status = createStatus({
    builder: 'on',
    renderMode: () => 'shared',
    renderSpares: () => null,
    node: () => supervisor.status(),
    changedPaths: () => Promise.resolve([]),
  });
  const versions = options.versions ?? new Map<string, number | null>();
  const fakeReader: LifecycleOptions['readBundle'] = async (manifestDir) => {
    const bundleId = bundleIdOf(manifestDir);
    const version = versions.has(bundleId)
      ? versions.get(bundleId)
      : PROTOCOL_VERSION;
    if (version === null || version === undefined) return null;
    const ref: BundleRef = {
      dir: manifestDir,
      identity: await identityWith(version),
    };
    return ref;
  };
  let made = 0;
  const lifecycle: BundleLifecycle = createBundleLifecycle({
    repo,
    upstreamRef: 'origin/main',
    build,
    supervisor,
    state: store,
    status,
    bundlesDir: options.bundlesDir ?? BUNDLES,
    log,
    readBundle:
      options.reader === 'real'
        ? undefined
        : (options.readBundle ?? fakeReader),
    readFiles: options.readFiles,
    newBundleId: () => {
      made += 1;
      return `b-${made}`;
    },
  });
  return {
    lifecycle,
    build,
    supervisor,
    store,
    status,
    log,
    locks,
    reads,
    moveUpstream,
    moveHead,
  };
}

/** An entry of the state: a bundle id with the base it was built on. */
const entry = (bundleId: string) => ({ bundleId, baseCommit: BASE });

/** A state that names `OLD` as both the served and the last good bundle. */
const oldState = (): PreviewState => ({
  ...emptyState(),
  current: entry(OLD),
  lastGood: entry(OLD),
});

/** Waits a macrotask, so the promises the test started have run as far as they can. */
function settle(): Promise<void> {
  // 20 ms, not 5: under a loaded run the queued triggers need more than a few timer ticks to reach the runner (2.10f's
  // check reads one more value under the lock).
  return new Promise((resolve) => setTimeout(resolve, 20));
}

const mismatchOf = (bundleId: string, speaks: number) =>
  `Bundle ${bundleId} speaks protocol ${speaks}, and the server speaks protocol ${PROTOCOL_VERSION}`;
const noBundleJson = (bundleId: string) =>
  `Bundle ${bundleId} has no bundle.json, so it was built before the protocol versions. The server speaks protocol ${PROTOCOL_VERSION}`;

afterEach(() => {
  vi.clearAllMocks();
});

describe('the triggers', () => {
  it.each([
    'first-start',
    'save-rebuild',
    'protocol-mismatch',
    'sync-code',
    'publish',
  ] satisfies TriggerReason[])(
    '%s builds the commit cms/work points to, under the lock, and serves it',
    async (reason) => {
      const rig = await rigOf();
      expect(await rig.lifecycle.trigger(reason)).toStrictEqual({
        kind: 'served',
        bundleId: 'b-1',
      });
      expect(rig.build.mock.calls).toStrictEqual([
        [{ commit: HEAD, bundleId: 'b-1' }],
      ]);
      expect(rig.locks).toStrictEqual(['build head']);
      expect(rig.reads).toStrictEqual(['refs/heads/cms/work', 'origin/main']);
    },
  );

  it('logs the reason of each build it is asked for', async () => {
    const rig = await rigOf();
    await rig.lifecycle.trigger('save-rebuild');
    expect(rig.log.info).toHaveBeenCalledWith('A build was asked for', {
      reason: 'save-rebuild',
    });
  });

  it('serves the built bundle at its folder, and the state names it with the base it was built on', async () => {
    const rig = await rigOf();
    await rig.lifecycle.trigger('publish');
    expect(rig.supervisor.swap.mock.calls).toStrictEqual([
      [{ bundleId: 'b-1', dir: path.join(BUNDLES, 'b-1') }],
    ]);
    expect(rig.store.get()).toStrictEqual({
      current: entry('b-1'),
      lastGood: entry('b-1'),
      protocolAttempts: new Map(),
    });
  });

  it('after stop, a trigger builds nothing and says it stopped', async () => {
    const rig = await rigOf();
    await rig.lifecycle.stop();
    expect(await rig.lifecycle.trigger('publish')).toStrictEqual({
      kind: 'stopped',
    });
    expect(rig.build).not.toHaveBeenCalled();
  });
});

describe('a failed build', () => {
  it('is reported with its file and message, and the node and the state keep what they had', async () => {
    const initial = oldState();
    const rig = await rigOf({
      state: initial,
      build: failedBuild('unexpected token', 'src/pages/a.astro'),
    });
    expect(await rig.lifecycle.trigger('save-rebuild')).toStrictEqual({
      kind: 'build-failed',
      error: 'src/pages/a.astro: unexpected token',
    });
    expect(rig.supervisor.swap).not.toHaveBeenCalled();
    expect(rig.store.set).not.toHaveBeenCalled();
    expect((await rig.status.snapshot()).build).toStrictEqual({
      state: 'failed',
      error: 'src/pages/a.astro: unexpected token',
      failedCommit: HEAD,
    });
  });

  it('without a first error says that the build failed', async () => {
    const rig = await rigOf({
      build: (job) =>
        Promise.resolve({
          bundleId: job.bundleId,
          dir: BUNDLES,
          ok: false,
          firstError: null,
        }),
    });
    expect(await rig.lifecycle.trigger('publish')).toStrictEqual({
      kind: 'build-failed',
      error: 'The build failed',
    });
  });

  it('whose build rejects is a failed build with the rejection message', async () => {
    const rig = await rigOf({
      build: () => Promise.reject(new Error('spawn failed')),
    });
    expect(await rig.lifecycle.trigger('publish')).toStrictEqual({
      kind: 'build-failed',
      error: 'spawn failed',
    });
    expect((await rig.status.snapshot()).build.state).toBe('failed');
  });

  it('is cleared from the status by the next build that passes', async () => {
    const rig = await rigOf({ build: failedBuild('bad') });
    await rig.lifecycle.trigger('publish');
    expect((await rig.status.snapshot()).build.error).toBe('bad');
    rig.build.mockImplementation(okBuild);
    rig.moveHead('c'.repeat(40));
    await rig.lifecycle.trigger('publish');
    expect((await rig.status.snapshot()).build).toStrictEqual({
      state: 'idle',
      error: null,
      failedCommit: null,
    });
  });

  it('a trigger for the commit that failed is not built again, and gets the same outcome', async () => {
    const rig = await rigOf({ build: failedBuild('bad') });
    await rig.lifecycle.trigger('save-rebuild');
    expect(await rig.lifecycle.trigger('sync-code')).toStrictEqual({
      kind: 'build-failed',
      error: 'bad',
    });
    expect(rig.build).toHaveBeenCalledTimes(1);
    expect((await rig.status.snapshot()).build).toStrictEqual({
      state: 'failed',
      error: 'bad',
      failedCommit: HEAD,
    });
  });

  it('a trigger for a new commit builds it, and clears the failed commit', async () => {
    const rig = await rigOf({ build: failedBuild('bad') });
    await rig.lifecycle.trigger('save-rebuild');
    rig.build.mockImplementation(okBuild);
    rig.moveHead('c'.repeat(40));
    expect(await rig.lifecycle.trigger('sync-code')).toStrictEqual({
      kind: 'served',
      bundleId: 'b-2',
    });
    expect(rig.build).toHaveBeenLastCalledWith(
      expect.objectContaining({ commit: 'c'.repeat(40) }),
    );
    expect((await rig.status.snapshot()).build).toStrictEqual({
      state: 'idle',
      error: null,
      failedCommit: null,
    });
  });

  it('a restart (a new lifecycle) builds the commit that failed before', async () => {
    const before = await rigOf({ build: failedBuild('bad') });
    await before.lifecycle.start();
    expect((await before.status.snapshot()).build.failedCommit).toBe(HEAD);
    const after = await rigOf({ build: okBuild });
    await after.lifecycle.start();
    expect(after.build).toHaveBeenCalledTimes(1);
    expect(after.store.get().current?.bundleId).toBe('b-1');
    expect((await after.status.snapshot()).build.failedCommit).toBeNull();
  });

  it('a trigger that resolves to the failed commit while its build runs is not built again', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const rig = await rigOf({
      build: async (job) => {
        await gate;
        return failedBuild('bad')(job);
      },
    });
    const first = rig.lifecycle.trigger('save-rebuild');
    const second = rig.lifecycle.trigger('sync-code');
    await settle();
    release();
    expect(await first).toStrictEqual({ kind: 'build-failed', error: 'bad' });
    expect(await second).toStrictEqual({ kind: 'build-failed', error: 'bad' });
    expect(rig.build).toHaveBeenCalledTimes(1);
  });
});

describe('a swap that fails', () => {
  it('rolled back: the failed bundle stays out of the state, and its error is in the status', async () => {
    const initial = oldState();
    const rig = await rigOf({
      state: initial,
      swap: () =>
        Promise.resolve({ ok: false, error: 'node down', rolledBack: true }),
    });
    expect(await rig.lifecycle.trigger('save-rebuild')).toStrictEqual({
      kind: 'swap-failed',
      error: 'node down',
      rolledBack: true,
    });
    expect(rig.store.get()).toStrictEqual(initial);
    expect(rig.store.set).not.toHaveBeenCalled();
    expect(rig.supervisor.start).not.toHaveBeenCalled();
    expect((await rig.status.snapshot()).errors.swap).toBe('node down');
  });

  it('not rolled back: the last good bundle is started again on its folder', async () => {
    const rig = await rigOf({
      state: oldState(),
      swap: () =>
        Promise.resolve({ ok: false, error: 'no port', rolledBack: false }),
    });
    expect(await rig.lifecycle.trigger('save-rebuild')).toStrictEqual({
      kind: 'swap-failed',
      error: 'no port',
      rolledBack: false,
    });
    expect(rig.supervisor.start.mock.calls).toStrictEqual([
      [{ bundleId: OLD, dir: path.join(BUNDLES, OLD) }],
    ]);
  });

  it('not rolled back with no last good bundle starts nothing', async () => {
    const rig = await rigOf({
      swap: () =>
        Promise.resolve({ ok: false, error: 'no port', rolledBack: false }),
    });
    await rig.lifecycle.trigger('first-start');
    expect(rig.supervisor.start).not.toHaveBeenCalled();
  });

  it('whose last good bundle does not restart is logged with its error', async () => {
    const rig = await rigOf({
      state: oldState(),
      swap: () =>
        Promise.resolve({ ok: false, error: 'no port', rolledBack: false }),
      start: () => Promise.resolve({ ok: false, error: 'still busy' }),
    });
    await rig.lifecycle.trigger('save-rebuild');
    expect(rig.log.error).toHaveBeenCalledWith(
      'The last good bundle did not restart',
      { bundle: OLD, error: 'still busy' },
    );
  });

  it('is cleared from the status by the next swap that passes', async () => {
    let answer: SwapAnswer = { ok: false, error: 'bad', rolledBack: true };
    const rig = await rigOf({ swap: () => Promise.resolve(answer) });
    await rig.lifecycle.trigger('publish');
    expect((await rig.status.snapshot()).errors.swap).toBe('bad');
    answer = { ok: true };
    await rig.lifecycle.trigger('publish');
    expect((await rig.status.snapshot()).errors.swap).toBeNull();
  });
});

describe('start-up', () => {
  it('starts the node on the current bundle and builds nothing', async () => {
    const rig = await rigOf({ state: oldState() });
    await rig.lifecycle.start();
    expect(rig.supervisor.start.mock.calls).toStrictEqual([
      [{ bundleId: OLD, dir: path.join(BUNDLES, OLD) }],
    ]);
    expect(rig.build).not.toHaveBeenCalled();
  });

  it('with no state, builds the first bundle and serves it', async () => {
    const rig = await rigOf();
    await rig.lifecycle.start();
    expect(rig.build).toHaveBeenCalledTimes(1);
    expect(rig.supervisor.swap).toHaveBeenCalledTimes(1);
    expect(rig.log.info).toHaveBeenCalledWith('A build was asked for', {
      reason: 'first-start',
    });
  });

  it('logs a node that does not start, with its bundle and error', async () => {
    const rig = await rigOf({
      state: oldState(),
      start: () => Promise.resolve({ ok: false, error: 'boom' }),
    });
    await rig.lifecycle.start();
    expect(rig.log.error).toHaveBeenCalledWith(
      'The preview node did not start',
      { bundle: OLD, error: 'boom' },
    );
  });

  it('asks for a build when a file of the state bundle is invalid, and serves that build', async () => {
    const rig = await rigOf({
      state: oldState(),
      readFiles: () =>
        Promise.reject(new BundleError('documents.json', 'is missing')),
    });
    await rig.lifecycle.start();
    expect(rig.log.warn).toHaveBeenCalledWith(
      'The bundle the state names is invalid, so a build is asked for',
      { bundle: OLD, error: 'documents.json: is missing' },
    );
    expect(rig.log.info).toHaveBeenCalledWith('A build was asked for', {
      reason: 'invalid-bundle',
    });
    expect(rig.build.mock.calls).toStrictEqual([
      [{ commit: HEAD, bundleId: 'b-1' }],
    ]);
    expect(rig.supervisor.swap.mock.calls).toStrictEqual([
      [{ bundleId: 'b-1', dir: path.join(BUNDLES, 'b-1') }],
    ]);
    expect(rig.store.get().current).toStrictEqual(entry('b-1'));
  });

  it('leaves a bundle.json that cannot be read to the protocol check, which asks for its own rebuild', async () => {
    const rig = await rigOf({
      state: oldState(),
      versions: new Map<string, number | null>([[OLD, null]]),
      readFiles: () =>
        Promise.reject(new BundleError('bundle.json', 'is not valid JSON')),
    });
    await rig.lifecycle.start();
    expect(rig.log.info.mock.calls).toStrictEqual([
      ['A build was asked for', { reason: 'protocol-mismatch' }],
    ]);
  });

  it('reads the files of the state bundle from its folder by default: a folder with no documents.json is asked for a build', async () => {
    const bundles = await mkdtemp(path.join(tmpdir(), 'lifecycle-start-'));
    try {
      const manifest = path.join(bundles, OLD, 'manifest');
      await cp(FIXTURE_BUNDLE, manifest, { recursive: true });
      await rm(path.join(manifest, 'documents.json'));
      const rig = await rigOf({ state: oldState(), bundlesDir: bundles });
      await rig.lifecycle.start();
      expect(rig.log.warn).toHaveBeenCalledWith(
        'The bundle the state names is invalid, so a build is asked for',
        { bundle: OLD, error: 'documents.json: is missing' },
      );
      expect(rig.build).toHaveBeenCalledTimes(1);
    } finally {
      await rm(bundles, { recursive: true, force: true });
    }
  });

  it('serves a complete bundle folder at start, with no build', async () => {
    const bundles = await mkdtemp(path.join(tmpdir(), 'lifecycle-start-'));
    try {
      await cp(FIXTURE_BUNDLE, path.join(bundles, OLD, 'manifest'), {
        recursive: true,
      });
      const rig = await rigOf({ state: oldState(), bundlesDir: bundles });
      await rig.lifecycle.start();
      expect(rig.build).not.toHaveBeenCalled();
      expect(rig.supervisor.start.mock.calls).toStrictEqual([
        [{ bundleId: OLD, dir: path.join(bundles, OLD) }],
      ]);
    } finally {
      await rm(bundles, { recursive: true, force: true });
    }
  });
});

describe('the protocol check', () => {
  it('a bundle with no bundle.json counts as a mismatch: it is rebuilt once, and the rebuilt one is only reported', async () => {
    const rig = await rigOf({
      versions: new Map<string, number | null>([
        ['b-1', null],
        ['b-2', null],
      ]),
    });
    await rig.lifecycle.trigger('first-start');
    expect(rig.build.mock.calls).toStrictEqual([
      [{ commit: HEAD, bundleId: 'b-1' }],
      [{ commit: HEAD, bundleId: 'b-2' }],
    ]);
    expect(rig.store.get()).toStrictEqual({
      current: entry('b-2'),
      lastGood: entry('b-2'),
      protocolAttempts: new Map([
        ['b-1', 1],
        ['b-2', 1],
      ]),
    });
    expect((await rig.status.snapshot()).errors.protocolMismatch).toBe(
      noBundleJson('b-2'),
    );
    expect(rig.log.warn).toHaveBeenCalledWith(
      'The bundle does not match the protocol or the schema version, so it is rebuilt once',
      { bundle: 'b-1', problem: noBundleJson('b-1') },
    );
  });

  it('a protocolVersion that differs is reported, and a rebuild that matches clears it', async () => {
    const rig = await rigOf({ versions: new Map([['b-1', 1]]) });
    await rig.lifecycle.trigger('publish');
    expect(rig.build).toHaveBeenCalledTimes(2);
    expect((await rig.status.snapshot()).errors.protocolMismatch).toBeNull();
    expect(rig.store.get().protocolAttempts).toStrictEqual(
      new Map([
        ['b-1', 1],
        ['b-2', 1],
      ]),
    );
  });

  it('a bundle that was rebuilt once before is only reported on start-up: no second rebuild', async () => {
    const rig = await rigOf({
      state: {
        ...oldState(),
        protocolAttempts: new Map([[OLD, 1]]),
      },
      versions: new Map([[OLD, 1]]),
    });
    await rig.lifecycle.start();
    expect(rig.build).not.toHaveBeenCalled();
    expect((await rig.status.snapshot()).errors.protocolMismatch).toBe(
      mismatchOf(OLD, 1),
    );
  });

  it('a bundle.json that cannot be read is a mismatch, with the reason, and the rebuild that reads is served clean', async () => {
    const rig = await rigOf({
      readBundle: async (manifestDir) => {
        if (bundleIdOf(manifestDir) === 'b-1') throw new Error('bad json');
        return {
          dir: manifestDir,
          identity: await identityWith(PROTOCOL_VERSION),
        };
      },
    });
    await rig.lifecycle.trigger('publish');
    expect(rig.build).toHaveBeenCalledTimes(2);
    expect(rig.log.warn).toHaveBeenCalledWith(
      'The bundle does not match the protocol or the schema version, so it is rebuilt once',
      {
        bundle: 'b-1',
        problem: 'Bundle b-1 has a bundle.json that cannot be read: bad json',
      },
    );
    expect((await rig.status.snapshot()).errors.protocolMismatch).toBeNull();
  });

  it('a bundle that matches clears a mismatch shown for an earlier bundle', async () => {
    const rig = await rigOf({
      state: { ...oldState(), protocolAttempts: new Map([[OLD, 1]]) },
      versions: new Map([[OLD, 1]]),
    });
    await rig.lifecycle.start();
    expect((await rig.status.snapshot()).errors.protocolMismatch).toBe(
      mismatchOf(OLD, 1),
    );
    await rig.lifecycle.trigger('publish');
    expect((await rig.status.snapshot()).errors.protocolMismatch).toBeNull();
  });

  it('reads bundle.json from the bundle folder by default: a folder without one is a mismatch', async () => {
    const bundles = await mkdtemp(path.join(tmpdir(), 'lifecycle-real-'));
    try {
      const rig = await rigOf({ bundlesDir: bundles, reader: 'real' });
      await rig.lifecycle.trigger('publish');
      expect(rig.build).toHaveBeenCalledTimes(2);
      expect((await rig.status.snapshot()).errors.protocolMismatch).toBe(
        noBundleJson('b-2'),
      );
    } finally {
      await rm(bundles, { recursive: true, force: true });
    }
  });

  it('reads bundle.json from the bundle folder by default: a matching one is served with no rebuild', async () => {
    const bundles = await mkdtemp(path.join(tmpdir(), 'lifecycle-real-'));
    try {
      const manifest = path.join(bundles, 'b-1', 'manifest');
      await mkdir(manifest, { recursive: true });
      await copyFile(
        path.join(FIXTURE_BUNDLE, 'bundle.json'),
        path.join(manifest, 'bundle.json'),
      );
      const rig = await rigOf({ bundlesDir: bundles, reader: 'real' });
      await rig.lifecycle.trigger('publish');
      expect(rig.build).toHaveBeenCalledTimes(1);
      expect((await rig.status.snapshot()).errors.protocolMismatch).toBeNull();
    } finally {
      await rm(bundles, { recursive: true, force: true });
    }
  });
});

describe('the schema version of a bundle (2.14c): the protocol path, with its own message', () => {
  const noSchemaVersion = (bundleId: string) =>
    `Bundle ${bundleId} has no schema version, and the server expects schema version ${SCHEMA_VERSION}`;
  const schemaMismatchOf = (bundleId: string, has: number) =>
    `Bundle ${bundleId} has schema version ${has}, and the server expects schema version ${SCHEMA_VERSION}`;
  /** A reader whose bundle.json holds the schemaVersion `schemaOf` gives its bundle (null: none). */
  const readerWithSchema =
    (
      schemaOf: (bundleId: string) => number | null,
    ): LifecycleOptions['readBundle'] =>
    async (manifestDir) => ({
      dir: manifestDir,
      identity: await identityWith(
        PROTOCOL_VERSION,
        schemaOf(bundleIdOf(manifestDir)),
      ),
    });

  it('a bundle with no schemaVersion is rebuilt once, then reported with its own message', async () => {
    const rig = await rigOf({ readBundle: readerWithSchema(() => null) });
    await rig.lifecycle.trigger('publish');
    expect(rig.build.mock.calls).toStrictEqual([
      [{ commit: HEAD, bundleId: 'b-1' }],
      [{ commit: HEAD, bundleId: 'b-2' }],
    ]);
    expect((await rig.status.snapshot()).errors.protocolMismatch).toBe(
      noSchemaVersion('b-2'),
    );
    expect(rig.log.warn).toHaveBeenCalledWith(
      'The bundle does not match the protocol or the schema version, so it is rebuilt once',
      { bundle: 'b-1', problem: noSchemaVersion('b-1') },
    );
  });

  it('a bundle with a different schemaVersion is reported, and a rebuild that matches clears it', async () => {
    const rig = await rigOf({
      readBundle: readerWithSchema((id) => (id === 'b-1' ? 1 : SCHEMA_VERSION)),
    });
    await rig.lifecycle.trigger('publish');
    expect(rig.build).toHaveBeenCalledTimes(2);
    expect((await rig.status.snapshot()).errors.protocolMismatch).toBeNull();
    expect(rig.log.warn).toHaveBeenCalledWith(
      'The bundle does not match the protocol or the schema version, so it is rebuilt once',
      { bundle: 'b-1', problem: schemaMismatchOf('b-1', 1) },
    );
  });

  it('a protocolVersion that differs is reported before a schemaVersion that differs', async () => {
    const rig = await rigOf({
      readBundle: async (manifestDir) => ({
        dir: manifestDir,
        identity: await identityWith(1, 1),
      }),
    });
    await rig.lifecycle.trigger('publish');
    expect(rig.log.warn).toHaveBeenCalledWith(
      'The bundle does not match the protocol or the schema version, so it is rebuilt once',
      {
        bundle: 'b-1',
        problem: `Bundle b-1 speaks protocol 1, and the server speaks protocol ${PROTOCOL_VERSION}`,
      },
    );
  });
});

describe('review fixes: one swap per build, no swap after stop, the base read with the head', () => {
  it('triggers that share one build result swap the node once, and all get the same outcome', async () => {
    let release: (result: BuildResult) => void = () => undefined;
    let calls = 0;
    const rig = await rigOf({
      build: (job) => {
        calls += 1;
        if (calls === 1) {
          return new Promise<BuildResult>((resolve) => {
            release = resolve;
          });
        }
        return okBuild(job);
      },
    });
    const first = rig.lifecycle.trigger('save-rebuild');
    await settle();
    // The two triggers queue behind the held build, and the runner merges them into one queued build.
    const second = rig.lifecycle.trigger('publish');
    const third = rig.lifecycle.trigger('sync-code');
    await settle();
    release({
      bundleId: 'b-1',
      dir: path.join(BUNDLES, 'b-1'),
      ok: true,
      firstError: null,
    });
    expect(await first).toStrictEqual({ kind: 'served', bundleId: 'b-1' });
    expect(await second).toStrictEqual({ kind: 'served', bundleId: 'b-2' });
    expect(await third).toStrictEqual({ kind: 'served', bundleId: 'b-2' });
    expect(rig.supervisor.swap.mock.calls).toStrictEqual([
      [{ bundleId: 'b-1', dir: path.join(BUNDLES, 'b-1') }],
      [{ bundleId: 'b-2', dir: path.join(BUNDLES, 'b-2') }],
    ]);
  });

  it('stop() while a read is pending: the build is refused, and no swap follows', async () => {
    let open: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const rig = await rigOf({ gate });
    const pending = rig.lifecycle.trigger('publish');
    await settle();
    const stopping = rig.lifecycle.stop();
    open();
    await stopping;
    expect(await pending).toStrictEqual({
      kind: 'build-failed',
      error: 'The preview is stopping, so no build starts',
    });
    expect(rig.build).not.toHaveBeenCalled();
    expect(rig.supervisor.swap).not.toHaveBeenCalled();
  });

  it('stop() while the build runs: a build that answers after the stop is not swapped in', async () => {
    let release: (result: BuildResult) => void = () => undefined;
    const rig = await rigOf({
      build: () =>
        new Promise<BuildResult>((resolve) => {
          release = resolve;
        }),
    });
    const pending = rig.lifecycle.trigger('publish');
    await settle();
    const stopping = rig.lifecycle.stop();
    release({
      bundleId: 'b-1',
      dir: path.join(BUNDLES, 'b-1'),
      ok: true,
      firstError: null,
    });
    await stopping;
    expect(await pending).toStrictEqual({ kind: 'stopped' });
    expect(rig.supervisor.swap).not.toHaveBeenCalled();
    expect(rig.store.set).not.toHaveBeenCalled();
  });

  it('the entry keeps the origin SHA read with the head at the trigger, though origin moved during the build', async () => {
    const moved = 'd'.repeat(40);
    const rig = await rigOf({
      build: (job) => {
        rig.moveUpstream(moved);
        return okBuild(job);
      },
    });
    expect(await rig.lifecycle.trigger('publish')).toStrictEqual({
      kind: 'served',
      bundleId: 'b-1',
    });
    expect(rig.store.get().current).toStrictEqual(entry('b-1'));
    expect(rig.store.get().current?.baseCommit).toBe(BASE);
  });
});

describe('review fixes 2: swaps in order, and the build state while another trigger runs', () => {
  it('a swap for a newer bundle waits for the swap before it, and the older swap does not restart last-good over it', async () => {
    let releaseFirst: (answer: SwapAnswer) => void = () => undefined;
    let swaps = 0;
    const rig = await rigOf({
      state: oldState(),
      swap: () => {
        swaps += 1;
        if (swaps === 1) {
          return new Promise<SwapAnswer>((resolve) => {
            releaseFirst = resolve;
          });
        }
        return Promise.resolve({ ok: true });
      },
    });
    const first = rig.lifecycle.trigger('publish');
    const second = rig.lifecycle.trigger('save-rebuild');
    await settle();
    // The second bundle is built while the first swap waits for readiness, but its swap does not start until that one settles.
    expect(rig.supervisor.swap.mock.calls).toStrictEqual([
      [{ bundleId: 'b-1', dir: path.join(BUNDLES, 'b-1') }],
    ]);
    releaseFirst({ ok: false, error: 'not ready', rolledBack: false });
    expect(await first).toStrictEqual({
      kind: 'swap-failed',
      error: 'not ready',
      rolledBack: false,
    });
    expect(await second).toStrictEqual({ kind: 'served', bundleId: 'b-2' });
    // The older swap failed, but a newer one was asked for: last-good is not started over the newer bundle.
    expect(rig.supervisor.start).not.toHaveBeenCalled();
    expect(rig.supervisor.swap.mock.calls).toStrictEqual([
      [{ bundleId: 'b-1', dir: path.join(BUNDLES, 'b-1') }],
      [{ bundleId: 'b-2', dir: path.join(BUNDLES, 'b-2') }],
    ]);
    expect(rig.store.get().current).toStrictEqual(entry('b-2'));
  });

  it('the build state stays building while a queued build runs behind a finished swap, and is idle only once both are settled', async () => {
    let release: (result: BuildResult) => void = () => undefined;
    let builds = 0;
    const rig = await rigOf({
      build: (job) => {
        builds += 1;
        if (builds === 2) {
          return new Promise<BuildResult>((resolve) => {
            release = resolve;
          });
        }
        return okBuild(job);
      },
    });
    const first = rig.lifecycle.trigger('publish');
    const second = rig.lifecycle.trigger('save-rebuild');
    expect(await first).toStrictEqual({ kind: 'served', bundleId: 'b-1' });
    expect((await rig.status.snapshot()).build.state).toBe('building');
    release({
      bundleId: 'b-2',
      dir: path.join(BUNDLES, 'b-2'),
      ok: true,
      firstError: null,
    });
    expect(await second).toStrictEqual({ kind: 'served', bundleId: 'b-2' });
    expect((await rig.status.snapshot()).build.state).toBe('idle');
  });
});

describe('review fix 3: the protocol count of a serve shared by two triggers', () => {
  // A normal trigger and a protocol rebuild (count 1) share one queued build. Whichever registers first, the bundle is
  // stored with count 1, so its own mismatch is only reported: two builds in all, not a third one.
  it.each(['normal-first', 'protocol-first'] as const)(
    'the shared bundle keeps the count 1 when the %s',
    async (order) => {
      let releaseHeld: (result: BuildResult) => void = () => undefined;
      let builds = 0;
      const rig = await rigOf({
        state: oldState(),
        // The old bundle mismatches, so start() rebuilds it (count 1), and the rebuilt bundle mismatches too.
        versions: new Map([
          [OLD, 1],
          ['b-2', 1],
        ]),
        build: (job) => {
          builds += 1;
          if (builds === 1) {
            return new Promise<BuildResult>((resolve) => {
              releaseHeld = resolve;
            });
          }
          return okBuild(job);
        },
      });
      // The first build is held, so the next two requests queue behind it and share one queued build.
      const held = rig.lifecycle.trigger('save-rebuild');
      await settle();
      let normal: ReturnType<BundleLifecycle['trigger']>;
      let protocol: Promise<void>;
      if (order === 'normal-first') {
        normal = rig.lifecycle.trigger('publish');
        await settle();
        protocol = rig.lifecycle.start();
      } else {
        protocol = rig.lifecycle.start();
        await settle();
        normal = rig.lifecycle.trigger('publish');
      }
      await settle();
      releaseHeld({
        bundleId: 'b-1',
        dir: path.join(BUNDLES, 'b-1'),
        ok: true,
        firstError: null,
      });
      await held;
      expect(await normal).toStrictEqual({ kind: 'served', bundleId: 'b-2' });
      await protocol;
      expect(rig.build.mock.calls).toHaveLength(2);
      expect(rig.store.get().current).toStrictEqual(entry('b-2'));
      expect(rig.store.get().protocolAttempts).toStrictEqual(
        new Map([
          [OLD, 1],
          ['b-2', 1],
        ]),
      );
      expect((await rig.status.snapshot()).errors.protocolMismatch).toBe(
        mismatchOf('b-2', 1),
      );
    },
  );
});

describe('the bundles a pending swap keeps from collection (2.9c review)', () => {
  /** A bundles folder with one complete bundle per id: its bundle.json is dated `seconds`, so the collection ranks it. */
  async function bundlesAt(
    root: string,
    written: Readonly<Record<string, number>>,
  ): Promise<void> {
    for (const [bundleId, seconds] of Object.entries(written)) {
      const manifest = path.join(root, bundleId, 'manifest');
      await mkdir(manifest, { recursive: true });
      const file = path.join(manifest, 'bundle.json');
      await copyFile(path.join(FIXTURE_BUNDLE, 'bundle.json'), file);
      await utimes(file, seconds, seconds);
    }
  }

  /**
   * A lifecycle whose first swap waits until `release` is called (the node is not ready yet); later swaps are ok. The
   * bundles folder is `root`, and `b-1` is the bundle of the first swap.
   */
  async function heldSwapRig(root: string) {
    let releaseFirst: (answer: SwapAnswer) => void = () => undefined;
    let swaps = 0;
    const rig = await rigOf({
      bundlesDir: root,
      swap: () => {
        swaps += 1;
        if (swaps === 1) {
          return new Promise<SwapAnswer>((resolve) => {
            releaseFirst = resolve;
          });
        }
        return Promise.resolve({ ok: true });
      },
    });
    return {
      rig,
      release: (answer: SwapAnswer) => releaseFirst(answer),
    };
  }

  it('a bundle whose swap is waiting for readiness survives a later collection, though two newer bundles exist', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'lifecycle-keep-'));
    try {
      // b-1 is the oldest; b-2, b-3 and b-4 are newer, so the collection keeps only b-3 and b-4 by age.
      await bundlesAt(root, {
        'b-1': 1000,
        'b-2': 2000,
        'b-3': 3000,
        'b-4': 4000,
      });
      const { rig, release } = await heldSwapRig(root);
      const first = rig.lifecycle.trigger('publish');
      await settle();
      expect([...rig.lifecycle.pendingSwaps()]).toStrictEqual(['b-1']);
      await collectBundles(root, rig.lifecycle.pendingSwaps());
      expect((await readdir(root)).sort()).toStrictEqual(['b-1', 'b-3', 'b-4']);
      release({ ok: false, error: 'not ready', rolledBack: true });
      await first;
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('once the swap has settled, the bundle is no longer kept, and a later collection removes it', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'lifecycle-keep-'));
    try {
      await bundlesAt(root, {
        'b-1': 1000,
        'b-2': 2000,
        'b-3': 3000,
        'b-4': 4000,
      });
      const { rig, release } = await heldSwapRig(root);
      const first = rig.lifecycle.trigger('publish');
      await settle();
      release({ ok: false, error: 'not ready', rolledBack: true });
      expect(await first).toStrictEqual({
        kind: 'swap-failed',
        error: 'not ready',
        rolledBack: true,
      });
      expect([...rig.lifecycle.pendingSwaps()]).toStrictEqual([]);
      await collectBundles(root, rig.lifecycle.pendingSwaps());
      expect((await readdir(root)).sort()).toStrictEqual(['b-3', 'b-4']);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('the keep set is read when a collection runs: a set taken at the start of the build does not show the pending swap', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'lifecycle-keep-'));
    try {
      await bundlesAt(root, {
        'b-1': 1000,
        'b-2': 2000,
        'b-3': 3000,
        'b-4': 4000,
      });
      const { rig, release } = await heldSwapRig(root);
      // Taken before the build starts: nothing is pending yet, and a copy does not change afterwards.
      const atStart = rig.lifecycle.pendingSwaps();
      const first = rig.lifecycle.trigger('publish');
      await settle();
      expect([...atStart]).toStrictEqual([]);
      await collectBundles(root, rig.lifecycle.pendingSwaps());
      expect((await readdir(root)).sort()).toStrictEqual(['b-1', 'b-3', 'b-4']);
      release({ ok: false, error: 'not ready', rolledBack: true });
      await first;
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('an adopt whose state write fails after its swap keeps the candidate while the node serves it, though two newer bundles exist', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'lifecycle-keep-'));
    try {
      // b-1 is the candidate and the oldest; b-2 and b-3 are newer, so the collection keeps only them by age.
      await bundlesAt(root, { 'b-1': 1000, 'b-2': 2000, 'b-3': 3000 });
      // The adopt's swap takes; the two later swaps are rolled back, so the node stays on the candidate.
      const answers: SwapAnswer[] = [
        { ok: true },
        { ok: false, error: 'node down', rolledBack: true },
        { ok: false, error: 'node down', rolledBack: true },
      ];
      const rig = await rigOf({
        bundlesDir: root,
        swap: () =>
          Promise.resolve<SwapAnswer>(answers.shift() ?? { ok: true }),
      });
      const outcome = await rig.lifecycle.buildCandidate('c'.repeat(40));
      if (outcome.kind !== 'built')
        throw new Error(`the candidate did not build: ${outcome.error}`);
      rig.store.set.mockRejectedValueOnce(new Error('state write failed'));
      await expect(
        rig.lifecycle.adopt(outcome.candidate, { revParse: async () => BASE }),
      ).rejects.toThrow('state write failed');
      // Each later trigger builds another head, so it swaps again and is rolled back.
      rig.moveHead('d'.repeat(40));
      expect(await rig.lifecycle.trigger('save-rebuild')).toStrictEqual({
        kind: 'swap-failed',
        error: 'node down',
        rolledBack: true,
      });
      rig.moveHead('f'.repeat(40));
      expect(await rig.lifecycle.trigger('save-rebuild')).toStrictEqual({
        kind: 'swap-failed',
        error: 'node down',
        rolledBack: true,
      });
      expect(rig.supervisor.swap).toHaveBeenCalledTimes(3);
      await collectBundles(root, rig.lifecycle.pendingSwaps());
      expect((await readdir(root)).sort()).toStrictEqual(['b-1', 'b-2', 'b-3']);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('a later swap whose state write records its bundle releases the candidate, and a collection removes it', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'lifecycle-keep-'));
    try {
      await bundlesAt(root, { 'b-1': 1000, 'b-2': 2000, 'b-3': 3000 });
      const answers: SwapAnswer[] = [{ ok: true }, { ok: true }];
      const rig = await rigOf({
        bundlesDir: root,
        swap: () =>
          Promise.resolve<SwapAnswer>(answers.shift() ?? { ok: true }),
      });
      const outcome = await rig.lifecycle.buildCandidate('c'.repeat(40));
      if (outcome.kind !== 'built')
        throw new Error(`the candidate did not build: ${outcome.error}`);
      rig.store.set.mockRejectedValueOnce(new Error('state write failed'));
      await expect(
        rig.lifecycle.adopt(outcome.candidate, { revParse: async () => BASE }),
      ).rejects.toThrow('state write failed');
      // The trigger's swap succeeds and its state write names b-2, so b-1 is no longer served.
      expect(await rig.lifecycle.trigger('save-rebuild')).toStrictEqual({
        kind: 'served',
        bundleId: 'b-2',
      });
      expect([...rig.lifecycle.pendingSwaps()]).toStrictEqual([]);
      await collectBundles(root, rig.lifecycle.pendingSwaps());
      expect((await readdir(root)).sort()).toStrictEqual(['b-2', 'b-3']);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('the keep window of serveBundle and adopt (2.10m-1)', () => {
  it('a bundle is kept while its swap runs and while its state write is pending, and not once the write settles', async () => {
    let releaseSwap: (answer: SwapAnswer) => void = () => undefined;
    const rig = await rigOf({
      swap: () =>
        new Promise<SwapAnswer>((resolve) => {
          releaseSwap = resolve;
        }),
    });
    const releaseWrite = rig.store.holdWrite();
    const served = rig.lifecycle.trigger('publish');
    await settle();
    expect([...rig.lifecycle.pendingSwaps()]).toStrictEqual(['b-1']);
    releaseSwap({ ok: true });
    await settle();
    // Swapped, but no state write names b-1 yet: the window of serveBundle keeps it.
    expect([...rig.lifecycle.pendingSwaps()]).toStrictEqual(['b-1']);
    releaseWrite();
    expect(await served).toStrictEqual({ kind: 'served', bundleId: 'b-1' });
    expect([...rig.lifecycle.pendingSwaps()]).toStrictEqual([]);
  });

  it('a state write that fails after the swap keeps the bundle, and the trigger answers build-failed with the write error', async () => {
    const rig = await rigOf();
    rig.store.set.mockRejectedValueOnce(new Error('state write failed'));
    expect(await rig.lifecycle.trigger('publish')).toStrictEqual({
      kind: 'build-failed',
      error: 'state write failed',
    });
    expect([...rig.lifecycle.pendingSwaps()]).toStrictEqual(['b-1']);
  });

  it("a serveBundle write that settles after a later swap keeps that swap's bundle, which no write names yet", async () => {
    const rig = await rigOf();
    // b-1 swaps and its write is held. A second head then swaps b-2 while that write is still in flight.
    const releaseFirstWrite = rig.store.holdWrite();
    const first = rig.lifecycle.trigger('publish');
    await settle();
    const releaseSecondWrite = rig.store.holdWrite();
    rig.moveHead('d'.repeat(40));
    const second = rig.lifecycle.trigger('save-rebuild');
    await settle();
    expect(rig.supervisor.swap).toHaveBeenCalledTimes(2);
    releaseFirstWrite();
    expect(await first).toStrictEqual({ kind: 'served', bundleId: 'b-1' });
    // b-1's write settled after b-2 was swapped: b-2 is what the node serves, and no write names it yet.
    expect([...rig.lifecycle.pendingSwaps()]).toStrictEqual(['b-2']);
    releaseSecondWrite();
    expect(await second).toStrictEqual({ kind: 'served', bundleId: 'b-2' });
    expect([...rig.lifecycle.pendingSwaps()]).toStrictEqual([]);
  });

  it("an adopt whose write settles after a later swap keeps that swap's bundle, which no write names yet", async () => {
    const rig = await rigOf();
    const outcome = await rig.lifecycle.buildCandidate('c'.repeat(40));
    if (outcome.kind !== 'built')
      throw new Error(`the candidate did not build: ${outcome.error}`);
    const releaseAdoptWrite = rig.store.holdWrite();
    const adopting = rig.lifecycle.adopt(outcome.candidate, {
      revParse: async () => BASE,
    });
    await settle();
    const releaseTriggerWrite = rig.store.holdWrite();
    rig.moveHead('d'.repeat(40));
    const second = rig.lifecycle.trigger('save-rebuild');
    await settle();
    releaseAdoptWrite();
    expect(await adopting).toBe(true);
    expect([...rig.lifecycle.pendingSwaps()]).toStrictEqual(['b-2']);
    releaseTriggerWrite();
    expect(await second).toStrictEqual({ kind: 'served', bundleId: 'b-2' });
    expect([...rig.lifecycle.pendingSwaps()]).toStrictEqual([]);
  });
});

describe('the build state after a protocol rebuild (2.9c review)', () => {
  it('a protocol rebuild that fails leaves the status failed, with its error, once everything has settled', async () => {
    let builds = 0;
    const rig = await rigOf({
      // b-1 mismatches, so a protocol rebuild follows the served bundle; that rebuild fails.
      versions: new Map([['b-1', 1]]),
      build: (job) => {
        builds += 1;
        return builds === 1 ? okBuild(job) : failedBuild('boom')(job);
      },
    });
    expect(await rig.lifecycle.trigger('publish')).toStrictEqual({
      kind: 'served',
      bundleId: 'b-1',
    });
    expect(rig.build).toHaveBeenCalledTimes(2);
    expect((await rig.status.snapshot()).build).toStrictEqual({
      state: 'failed',
      error: 'boom',
      failedCommit: HEAD,
    });
  });

  it('a protocol rebuild that succeeds leaves the status idle', async () => {
    const rig = await rigOf({ versions: new Map([['b-1', 1]]) });
    expect(await rig.lifecycle.trigger('publish')).toStrictEqual({
      kind: 'served',
      bundleId: 'b-1',
    });
    expect(rig.build).toHaveBeenCalledTimes(2);
    expect((await rig.status.snapshot()).build).toStrictEqual({
      state: 'idle',
      error: null,
      failedCommit: null,
    });
  });
});

describe('stop', () => {
  it('kills the build in flight, and a build queued behind it is refused and never starts', async () => {
    let release: (result: BuildResult) => void = () => undefined;
    const rig = await rigOf({
      build: () =>
        new Promise<BuildResult>((resolve) => {
          release = resolve;
        }),
    });
    const first = rig.lifecycle.trigger('save-rebuild');
    await settle();
    const queued = rig.lifecycle.trigger('publish');
    await settle();
    // stop() waits for the triggers under way, so it is awaited after the held build is released.
    const stopping = rig.lifecycle.stop();
    await settle();
    expect(rig.build.stop).toHaveBeenCalledTimes(1);
    // The killed build ends, and the queued build is taken next: the runner refuses it because of stop.
    release({
      bundleId: 'b-1',
      dir: path.join(BUNDLES, 'b-1'),
      ok: false,
      firstError: { file: null, message: 'killed' },
    });
    expect(await first).toStrictEqual({
      kind: 'build-failed',
      error: 'killed',
    });
    expect(await queued).toStrictEqual({
      kind: 'build-failed',
      error: 'The preview is stopping, so no build starts',
    });
    expect(rig.build).toHaveBeenCalledTimes(1);
    await stopping;
  });
});

describe('busy and waitForIdle (2.10d)', () => {
  // A rig whose builds stay open until the test releases them, one at a time.
  async function heldRig() {
    const releases: ((result: BuildResult) => void)[] = [];
    const rig = await rigOf({
      build: () =>
        new Promise<BuildResult>((resolve) => {
          releases.push(resolve);
        }),
    });
    const release = (index: number): void =>
      releases[index]?.({
        bundleId: `b-${index + 1}`,
        dir: path.join(BUNDLES, `b-${index + 1}`),
        ok: true,
        firstError: null,
      });
    return { rig, release };
  }

  it('is not busy, and idle at once, when no trigger runs', async () => {
    const rig = await rigOf();
    expect(rig.lifecycle.busy()).toBe(false);
    await expect(rig.lifecycle.waitForIdle(60_000)).resolves.toBe(true);
  });

  it('is busy from the moment a trigger is asked for until it ends', async () => {
    const { rig, release } = await heldRig();
    const pending = rig.lifecycle.trigger('sync-code');
    // Synchronously: the trigger counts as under way as soon as it is asked for, before any await.
    expect(rig.lifecycle.busy()).toBe(true);
    await settle();
    expect(rig.lifecycle.busy()).toBe(true);
    release(0);
    await pending;
    expect(rig.lifecycle.busy()).toBe(false);
  });

  it('waitForIdle resolves true when the trigger ends, and not before', async () => {
    const { rig, release } = await heldRig();
    const pending = rig.lifecycle.trigger('sync-code');
    await settle();
    let answer: boolean | undefined;
    const waiting = rig.lifecycle.waitForIdle(60_000).then((idle) => {
      answer = idle;
    });
    await settle();
    expect(answer).toBeUndefined();
    release(0);
    await pending;
    await waiting;
    expect(answer).toBe(true);
  });

  it('waitForIdle waits for every trigger under way, a nested protocol rebuild included', async () => {
    const { rig, release } = await heldRig();
    const first = rig.lifecycle.trigger('save-rebuild');
    await settle();
    // The second trigger queues behind the first build.
    const second = rig.lifecycle.trigger('sync-code');
    await settle();
    let answer: boolean | undefined;
    const waiting = rig.lifecycle.waitForIdle(60_000).then((idle) => {
      answer = idle;
    });
    release(0);
    await first;
    await settle();
    // The first trigger is done, and the second is still under way.
    expect(rig.lifecycle.busy()).toBe(true);
    expect(answer).toBeUndefined();
    release(1);
    await second;
    await waiting;
    expect(answer).toBe(true);
  });

  it('waitForIdle resolves false after the timeout while a trigger still runs, and that waiter is gone afterwards', async () => {
    const { rig, release } = await heldRig();
    const pending = rig.lifecycle.trigger('sync-code');
    await settle();
    await expect(rig.lifecycle.waitForIdle(20)).resolves.toBe(false);
    expect(rig.lifecycle.busy()).toBe(true);
    release(0);
    await pending;
    await expect(rig.lifecycle.waitForIdle(60_000)).resolves.toBe(true);
  });

  it('a failed build ends the wait too: idle means no trigger under way, not a good build', async () => {
    const rig = await rigOf({ build: failedBuild('does not build') });
    const pending = rig.lifecycle.trigger('sync-code');
    const waiting = rig.lifecycle.waitForIdle(60_000);
    await pending;
    await expect(waiting).resolves.toBe(true);
    expect(rig.lifecycle.busy()).toBe(false);
  });

  it('waitForIdle clears its timer when the wait ends, so the timeout does not keep the process alive', async () => {
    const { rig, release } = await heldRig();
    const pending = rig.lifecycle.trigger('sync-code');
    await settle();
    const cleared = vi.spyOn(globalThis, 'clearTimeout');
    const waiting = rig.lifecycle.waitForIdle(60_000);
    release(0);
    await pending;
    await waiting;
    expect(cleared).toHaveBeenCalledTimes(1);
    cleared.mockRestore();
  });

  it('several waiters are all released by one end', async () => {
    const { rig, release } = await heldRig();
    const pending = rig.lifecycle.trigger('sync-code');
    await settle();
    const waiters = [
      rig.lifecycle.waitForIdle(60_000),
      rig.lifecycle.waitForIdle(60_000),
    ];
    release(0);
    await pending;
    await expect(Promise.all(waiters)).resolves.toStrictEqual([true, true]);
  });
});

describe('the upstream check of a sync-code build (2.10f)', () => {
  // The commit of a candidate of the adopt test, and the origin tip a sync moved to after it integrated BASE.
  const CAND = 'c'.repeat(40);
  const MOVED = 'f'.repeat(40);
  // The upstream failure of BASE, as the check records it.
  const FAILURE = { sha: BASE, firstError: 'src/x.astro: upstream boom' };

  // The builder of the tests: `cms/work` (HEAD) fails with "cms/work boom"; the origin tip (BASE) fails with "upstream boom"
  // when `tip` says so, and builds otherwise.
  const headFails =
    (tip: 'fails' | 'builds') =>
    (job: BuildJob): Promise<BuildResult> => {
      if (job.commit === HEAD)
        return failedBuild('cms/work boom', 'src/a.astro')(job);
      if (tip === 'fails')
        return failedBuild('upstream boom', 'src/x.astro')(job);
      return okBuild(job);
    };

  it('a failed sync-code build whose origin tip fails too records the tip, its sha and its first error, and swaps nothing', async () => {
    const rig = await rigOf({ state: oldState(), build: headFails('fails') });
    expect(await rig.lifecycle.trigger('sync-code', BASE)).toStrictEqual({
      kind: 'build-failed',
      error: 'src/a.astro: cms/work boom',
    });
    expect(rig.build.mock.calls).toStrictEqual([
      [{ commit: HEAD, bundleId: 'b-1' }],
      [{ commit: BASE, bundleId: 'b-2' }],
    ]);
    expect(rig.status.getUpstreamBuildFailed()).toStrictEqual(FAILURE);
    expect(
      (await rig.status.snapshot()).errors.upstreamBuildFailed,
    ).toStrictEqual(FAILURE);
    expect(rig.supervisor.swap).not.toHaveBeenCalled();
    expect(rig.store.set).not.toHaveBeenCalled();
  });

  it('a failed sync-code build whose origin tip builds means the changeset is at fault: nothing upstream is recorded', async () => {
    const rig = await rigOf({ state: oldState(), build: headFails('builds') });
    expect(await rig.lifecycle.trigger('sync-code', BASE)).toStrictEqual({
      kind: 'build-failed',
      error: 'src/a.astro: cms/work boom',
    });
    expect(rig.status.getUpstreamBuildFailed()).toBe(null);
    expect((await rig.status.snapshot()).build.error).toBe(
      'src/a.astro: cms/work boom',
    );
  });

  it('the origin tip candidate is discarded even when it passes', async () => {
    removals.failure = new Error('the folder is still there');
    try {
      const rig = await rigOf({
        state: oldState(),
        build: headFails('builds'),
      });
      await rig.lifecycle.trigger('sync-code', BASE);
      // The discard is attempted (its removal fails here, and the failure is logged with the candidate's bundle id).
      expect(rig.log.warn).toHaveBeenCalledWith(
        'Could not remove the candidate bundle',
        { bundleId: 'b-2', error: 'the folder is still there' },
      );
    } finally {
      removals.failure = undefined;
    }
  });

  it('a sync-code build that passes clears the upstream failure while origin still reads the tip the sync integrated', async () => {
    const rig = await rigOf({ state: oldState() });
    rig.status.setUpstreamBuildFailed(FAILURE);
    expect(await rig.lifecycle.trigger('sync-code', BASE)).toStrictEqual({
      kind: 'served',
      bundleId: 'b-1',
    });
    expect(rig.status.getUpstreamBuildFailed()).toBe(null);
  });

  it('a sync-code build that passes keeps the upstream failure when origin has moved on since the sync', async () => {
    const rig = await rigOf({ state: oldState() });
    rig.status.setUpstreamBuildFailed(FAILURE);
    rig.moveUpstream(MOVED);
    expect(await rig.lifecycle.trigger('sync-code', BASE)).toStrictEqual({
      kind: 'served',
      bundleId: 'b-1',
    });
    expect(rig.status.getUpstreamBuildFailed()).toStrictEqual(FAILURE);
  });

  it.each(['save-rebuild', 'publish'] as const)(
    'a passing %s build clears the upstream failure when its head holds the current origin tip (2.10f)',
    async (reason) => {
      const rig = await rigOf({ state: oldState() });
      rig.status.setUpstreamBuildFailed(FAILURE);
      // Origin reads the commit cms/work is on: the head holds the tip, whatever the trigger.
      rig.moveUpstream(HEAD);
      expect(await rig.lifecycle.trigger(reason)).toStrictEqual({
        kind: 'served',
        bundleId: 'b-1',
      });
      expect(rig.status.getUpstreamBuildFailed()).toBe(null);
    },
  );

  it('a passing build whose head does not hold the origin tip keeps the upstream failure, whatever the trigger (2.10f)', async () => {
    const rig = await rigOf({ state: oldState() });
    rig.status.setUpstreamBuildFailed(FAILURE);
    rig.moveUpstream(MOVED);
    expect(await rig.lifecycle.trigger('save-rebuild')).toStrictEqual({
      kind: 'served',
      bundleId: 'b-1',
    });
    expect(rig.status.getUpstreamBuildFailed()).toStrictEqual(FAILURE);
  });

  it('a failed build keeps the upstream failure, even when its head holds the origin tip (2.10f)', async () => {
    const rig = await rigOf({
      state: oldState(),
      build: failedBuild('cms/work boom', 'src/a.astro'),
    });
    rig.status.setUpstreamBuildFailed(FAILURE);
    rig.moveUpstream(HEAD);
    await rig.lifecycle.trigger('save-rebuild');
    expect(rig.status.getUpstreamBuildFailed()).toStrictEqual(FAILURE);
  });

  it.each(['save-rebuild', 'sync-code'] as const)(
    'a failed %s build that names no origin tip builds no origin tip',
    async (reason) => {
      const rig = await rigOf({ state: oldState(), build: headFails('fails') });
      await rig.lifecycle.trigger(reason);
      expect(rig.build.mock.calls).toStrictEqual([
        [{ commit: HEAD, bundleId: 'b-1' }],
      ]);
      expect(rig.status.getUpstreamBuildFailed()).toBe(null);
    },
  );

  it('adopting a pushed candidate clears the upstream failure: the candidate passed its build on the tip it was pushed on', async () => {
    const rig = await rigOf({ state: oldState() });
    rig.status.setUpstreamBuildFailed(FAILURE);
    const built = await rig.lifecycle.buildCandidate(CAND);
    if (built.kind !== 'built')
      throw new Error(`the candidate did not build: ${built.error}`);
    expect(
      await rig.lifecycle.adopt(built.candidate, {
        revParse: async () => BASE,
      }),
    ).toBe(true);
    expect(rig.status.getUpstreamBuildFailed()).toBe(null);
  });

  it('a candidate whose swap fails leaves the upstream failure set', async () => {
    const rig = await rigOf({
      state: oldState(),
      swap: () =>
        Promise.resolve({ ok: false, error: 'node down', rolledBack: true }),
    });
    rig.status.setUpstreamBuildFailed(FAILURE);
    const built = await rig.lifecycle.buildCandidate(CAND);
    if (built.kind !== 'built')
      throw new Error(`the candidate did not build: ${built.error}`);
    expect(
      await rig.lifecycle.adopt(built.candidate, {
        revParse: async () => BASE,
      }),
    ).toBe(false);
    expect(rig.status.getUpstreamBuildFailed()).toStrictEqual(FAILURE);
  });

  it('a candidate that is not adopted because origin cannot be read leaves the upstream failure set', async () => {
    const rig = await rigOf({ state: oldState() });
    rig.status.setUpstreamBuildFailed(FAILURE);
    const built = await rig.lifecycle.buildCandidate(CAND);
    if (built.kind !== 'built')
      throw new Error(`the candidate did not build: ${built.error}`);
    expect(
      await rig.lifecycle.adopt(built.candidate, {
        revParse: () => Promise.reject(new Error('origin cannot be read')),
      }),
    ).toBe(false);
    expect(rig.status.getUpstreamBuildFailed()).toStrictEqual(FAILURE);
  });
});

describe('the candidate build (2.10m)', () => {
  // The commit of a candidate: a SHA that is neither cms/work nor origin's branch.
  const CAND = 'c'.repeat(40);
  // A second commit: cms/work moves to it in the tests that need a build of another head.
  const OTHER = 'd'.repeat(40);
  // The base origin's branch has once a candidate is adopted under the lock (read with the transaction, not with origin).
  const UNDER_LOCK = 'e'.repeat(40);
  // A transaction whose origin read is `upstream`, as the publish's lock would give.
  const txReading = (upstream: string): Pick<RepoTx, 'revParse'> => ({
    revParse: async () => upstream,
  });
  const folderOf = (bundleId: string) => path.join(BUNDLES, bundleId);

  /** Builds `commit` as a candidate, and returns it. Fails the test when the build does not pass. */
  async function builtCandidate(
    rig: Awaited<ReturnType<typeof rigOf>>,
    commit = CAND,
  ): Promise<Candidate> {
    const outcome = await rig.lifecycle.buildCandidate(commit);
    if (outcome.kind !== 'built')
      throw new Error(`the candidate did not build: ${outcome.error}`);
    return outcome.candidate;
  }

  it('buildCandidate builds the commit into its own bundle, and changes no bundle state', async () => {
    const rig = await rigOf({ state: oldState() });
    expect(await rig.lifecycle.buildCandidate(CAND)).toStrictEqual({
      kind: 'built',
      candidate: { commit: CAND, bundleId: 'b-1', dir: folderOf('b-1') },
    });
    expect(rig.build.mock.calls).toStrictEqual([
      [{ commit: CAND, bundleId: 'b-1' }],
    ]);
    expect(rig.store.set).not.toHaveBeenCalled();
    expect(rig.supervisor.swap).not.toHaveBeenCalled();
    expect((await rig.status.snapshot()).build.state).toBe('idle');
    expect((await rig.status.snapshot()).build.error).toBe(null);
  });

  it('a failed candidate is an outcome with its first error, and changes no state', async () => {
    const rig = await rigOf({
      state: oldState(),
      build: failedBuild('Unexpected token', 'src/pages/a.astro'),
    });
    expect(await rig.lifecycle.buildCandidate(CAND)).toStrictEqual({
      kind: 'failed',
      error: 'src/pages/a.astro: Unexpected token',
    });
    expect(rig.store.set).not.toHaveBeenCalled();
    expect((await rig.status.snapshot()).build.state).toBe('idle');
    expect((await rig.status.snapshot()).build.error).toBe(null);
  });

  it('a failed candidate does not mark its commit as failed: a trigger for that commit builds it again', async () => {
    let calls = 0;
    const rig = await rigOf({
      state: oldState(),
      build: (job) => {
        calls += 1;
        return calls === 1 ? failedBuild('boom')(job) : okBuild(job);
      },
    });
    expect(await rig.lifecycle.buildCandidate(HEAD)).toStrictEqual({
      kind: 'failed',
      error: 'boom',
    });
    expect(await rig.lifecycle.trigger('save-rebuild')).toStrictEqual({
      kind: 'served',
      bundleId: 'b-2',
    });
    expect(rig.build).toHaveBeenCalledTimes(2);
  });

  it('a candidate whose build rejects is a failed candidate, with the rejection message', async () => {
    const rig = await rigOf({
      state: oldState(),
      build: () => Promise.reject(new Error('spawn failed')),
    });
    expect(await rig.lifecycle.buildCandidate(CAND)).toStrictEqual({
      kind: 'failed',
      error: 'spawn failed',
    });
  });

  it('a trigger asked during a candidate build is not merged into it: it builds its own bundle after the candidate', async () => {
    const holds: PromiseWithResolvers<void>[] = [];
    const rig = await rigOf({
      state: oldState(),
      build: (job) => {
        const hold = Promise.withResolvers<void>();
        holds.push(hold);
        return hold.promise.then(() => okBuild(job));
      },
    });
    const candidate = rig.lifecycle.buildCandidate(CAND);
    await settle();
    const trigger = rig.lifecycle.trigger('save-rebuild');
    await settle();
    expect(rig.build.mock.calls).toStrictEqual([
      [{ commit: CAND, bundleId: 'b-1' }],
    ]);
    holds[0]?.resolve();
    expect(await candidate).toStrictEqual({
      kind: 'built',
      candidate: { commit: CAND, bundleId: 'b-1', dir: folderOf('b-1') },
    });
    await settle();
    expect(rig.build.mock.calls).toStrictEqual([
      [{ commit: CAND, bundleId: 'b-1' }],
      [{ commit: HEAD, bundleId: 'b-2' }],
    ]);
    holds[1]?.resolve();
    expect(await trigger).toStrictEqual({ kind: 'served', bundleId: 'b-2' });
  });

  it('adopt swaps the node onto the candidate, writes the base it reads under the lock, and runs no protocol check', async () => {
    const rig = await rigOf({
      state: oldState(),
      versions: new Map<string, number | null>([['b-1', null]]),
    });
    const candidate = await builtCandidate(rig);
    expect(await rig.lifecycle.adopt(candidate, txReading(UNDER_LOCK))).toBe(
      true,
    );
    expect(rig.supervisor.swap.mock.calls).toStrictEqual([
      [{ bundleId: 'b-1', dir: folderOf('b-1') }],
    ]);
    expect(rig.store.get()).toStrictEqual({
      ...oldState(),
      current: { bundleId: 'b-1', baseCommit: UNDER_LOCK },
      lastGood: { bundleId: 'b-1', baseCommit: UNDER_LOCK },
    });
    expect(rig.build).toHaveBeenCalledTimes(1);
    expect((await rig.status.snapshot()).errors.swap).toBe(null);
  });

  it('adopt returns false on a failed swap, with its error, and starts the last good bundle when it was not rolled back', async () => {
    const rig = await rigOf({
      state: oldState(),
      swap: () =>
        Promise.resolve({ ok: false, error: 'no port', rolledBack: false }),
    });
    const candidate = await builtCandidate(rig);
    expect(await rig.lifecycle.adopt(candidate, txReading(BASE))).toBe(false);
    expect(rig.supervisor.start.mock.calls).toStrictEqual([
      [{ bundleId: OLD, dir: folderOf(OLD) }],
    ]);
    expect(rig.store.set).not.toHaveBeenCalled();
    expect((await rig.status.snapshot()).errors.swap).toBe('no port');
  });

  it('adopt returns false on a swap the supervisor rolled back, and starts nothing', async () => {
    const rig = await rigOf({
      state: oldState(),
      swap: () =>
        Promise.resolve({ ok: false, error: 'node down', rolledBack: true }),
    });
    const candidate = await builtCandidate(rig);
    expect(await rig.lifecycle.adopt(candidate, txReading(BASE))).toBe(false);
    expect(rig.supervisor.start).not.toHaveBeenCalled();
    expect(rig.store.set).not.toHaveBeenCalled();
  });

  it('afterAdopt runs the protocol check of the adopted bundle, and a mismatch rebuilds once', async () => {
    const rig = await rigOf({
      state: oldState(),
      versions: new Map<string, number | null>([['b-1', null]]),
    });
    const candidate = await builtCandidate(rig);
    expect(await rig.lifecycle.adopt(candidate, txReading(BASE))).toBe(true);
    expect(rig.build).toHaveBeenCalledTimes(1);
    await rig.lifecycle.afterAdopt(candidate);
    expect(rig.build.mock.calls[1]).toStrictEqual([
      { commit: HEAD, bundleId: 'b-2' },
    ]);
    expect(rig.store.get().current).toStrictEqual(entry('b-2'));
  });

  it('afterAdopt does nothing once a newer bundle is served', async () => {
    const rig = await rigOf({
      state: oldState(),
      versions: new Map<string, number | null>([['b-1', null]]),
    });
    const candidate = await builtCandidate(rig);
    expect(await rig.lifecycle.adopt(candidate, txReading(BASE))).toBe(true);
    expect(await rig.lifecycle.trigger('save-rebuild')).toStrictEqual({
      kind: 'served',
      bundleId: 'b-2',
    });
    await rig.lifecycle.afterAdopt(candidate);
    expect(rig.build).toHaveBeenCalledTimes(2);
    expect(rig.store.get().current).toStrictEqual(entry('b-2'));
  });

  it('a trigger that reads the adopted commit, on its base, is served from the adopted bundle without a build', async () => {
    const rig = await rigOf({ state: oldState() });
    const candidate = await builtCandidate(rig);
    expect(await rig.lifecycle.adopt(candidate, txReading(BASE))).toBe(true);
    rig.moveHead(CAND);
    expect(await rig.lifecycle.trigger('publish')).toStrictEqual({
      kind: 'served',
      bundleId: 'b-1',
    });
    expect(rig.build).toHaveBeenCalledTimes(1);
  });

  it('a trigger for the adopted commit builds again when origin moved since the adoption', async () => {
    const rig = await rigOf({ state: oldState() });
    const candidate = await builtCandidate(rig);
    expect(await rig.lifecycle.adopt(candidate, txReading(BASE))).toBe(true);
    rig.moveHead(CAND);
    rig.moveUpstream(UNDER_LOCK);
    expect(await rig.lifecycle.trigger('publish')).toStrictEqual({
      kind: 'served',
      bundleId: 'b-2',
    });
    expect(rig.build).toHaveBeenCalledTimes(2);
  });

  it('discard removes the folder of the candidate and its regions folder, and keeps the other bundles', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'candidate-discard-'));
    try {
      await mkdir(path.join(dir, 'b-1', 'manifest'), { recursive: true });
      await mkdir(path.join(dir, 'b-1-regions'));
      await mkdir(path.join(dir, 'b-2'));
      const rig = await rigOf({ bundlesDir: dir });
      await rig.lifecycle.discard({
        commit: CAND,
        bundleId: 'b-1',
        dir: path.join(dir, 'b-1'),
      });
      expect((await readdir(dir)).sort()).toStrictEqual(['b-2']);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('after stop, a candidate is refused and no build starts', async () => {
    const rig = await rigOf({ state: oldState() });
    await rig.lifecycle.stop();
    expect(await rig.lifecycle.buildCandidate(CAND)).toStrictEqual({
      kind: 'failed',
      error: 'The preview is stopping, so no build starts',
    });
    expect(rig.build).not.toHaveBeenCalled();
  });

  it('adopt clears the build error the failed build left in the status', async () => {
    let calls = 0;
    const rig = await rigOf({
      state: oldState(),
      build: (job) => {
        calls += 1;
        return calls === 1 ? failedBuild('boom')(job) : okBuild(job);
      },
    });
    expect(await rig.lifecycle.trigger('save-rebuild')).toStrictEqual({
      kind: 'build-failed',
      error: 'boom',
    });
    expect((await rig.status.snapshot()).build.error).toBe('boom');
    const candidate = await builtCandidate(rig);
    expect(await rig.lifecycle.adopt(candidate, txReading(BASE))).toBe(true);
    expect((await rig.status.snapshot()).build.error).toBe(null);
  });

  it('adopt clears the failed flag, so the next trigger that is served ends idle, not failed', async () => {
    let calls = 0;
    const rig = await rigOf({
      state: oldState(),
      build: (job) => {
        calls += 1;
        return calls === 1 ? failedBuild('boom')(job) : okBuild(job);
      },
    });
    expect(await rig.lifecycle.trigger('save-rebuild')).toStrictEqual({
      kind: 'build-failed',
      error: 'boom',
    });
    expect((await rig.status.snapshot()).build.state).toBe('failed');
    const candidate = await builtCandidate(rig);
    expect(await rig.lifecycle.adopt(candidate, txReading(BASE))).toBe(true);
    rig.moveHead(CAND);
    expect(await rig.lifecycle.trigger('publish')).toStrictEqual({
      kind: 'served',
      bundleId: 'b-2',
    });
    expect((await rig.status.snapshot()).build.state).toBe('idle');
  });

  it('adopt clears the swap error a failed swap left in the status', async () => {
    let swaps = 0;
    const rig = await rigOf({
      state: oldState(),
      swap: async (): Promise<SwapAnswer> => {
        swaps += 1;
        return swaps === 1
          ? { ok: false, error: 'node down', rolledBack: true }
          : { ok: true };
      },
    });
    expect(await rig.lifecycle.trigger('save-rebuild')).toStrictEqual({
      kind: 'swap-failed',
      error: 'node down',
      rolledBack: true,
    });
    expect((await rig.status.snapshot()).errors.swap).toBe('node down');
    const candidate = await builtCandidate(rig);
    expect(await rig.lifecycle.adopt(candidate, txReading(BASE))).toBe(true);
    expect((await rig.status.snapshot()).errors.swap).toBe(null);
  });

  it('after stop, adopt swaps nothing and answers false', async () => {
    const rig = await rigOf({ state: oldState() });
    const candidate = await builtCandidate(rig);
    await rig.lifecycle.stop();
    expect(await rig.lifecycle.adopt(candidate, txReading(BASE))).toBe(false);
    expect(rig.supervisor.swap).not.toHaveBeenCalled();
    expect(rig.store.set).not.toHaveBeenCalled();
  });

  it('adopt sets the build state to idle when no trigger is under way', async () => {
    let calls = 0;
    const rig = await rigOf({
      state: oldState(),
      build: (job) => {
        calls += 1;
        return calls === 1 ? failedBuild('boom')(job) : okBuild(job);
      },
    });
    expect(await rig.lifecycle.trigger('save-rebuild')).toStrictEqual({
      kind: 'build-failed',
      error: 'boom',
    });
    expect((await rig.status.snapshot()).build.state).toBe('failed');
    const candidate = await builtCandidate(rig);
    expect(await rig.lifecycle.adopt(candidate, txReading(BASE))).toBe(true);
    expect((await rig.status.snapshot()).build.state).toBe('idle');
  });

  it('adopt leaves the build state alone while a trigger is under way: the trigger sets it when it ends', async () => {
    const holds: PromiseWithResolvers<void>[] = [];
    let calls = 0;
    const rig = await rigOf({
      state: oldState(),
      build: (job) => {
        calls += 1;
        if (calls === 1) return okBuild(job);
        const hold = Promise.withResolvers<void>();
        holds.push(hold);
        return hold.promise.then(() => okBuild(job));
      },
    });
    const candidate = await builtCandidate(rig);
    const pending = rig.lifecycle.trigger('save-rebuild');
    await settle();
    expect((await rig.status.snapshot()).build.state).toBe('building');
    expect(await rig.lifecycle.adopt(candidate, txReading(BASE))).toBe(true);
    expect((await rig.status.snapshot()).build.state).toBe('building');
    holds[0]?.resolve();
    expect(await pending).toStrictEqual({ kind: 'served', bundleId: 'b-2' });
    expect((await rig.status.snapshot()).build.state).toBe('idle');
  });

  it('a protocol rebuild of an adopted candidate is built again, though the candidate serves its commit, and records the count', async () => {
    const rig = await rigOf({
      state: oldState(),
      versions: new Map<string, number | null>([['b-1', null]]),
    });
    const candidate = await builtCandidate(rig);
    expect(await rig.lifecycle.adopt(candidate, txReading(BASE))).toBe(true);
    rig.moveHead(CAND);
    await rig.lifecycle.afterAdopt(candidate);
    expect(rig.build.mock.calls).toStrictEqual([
      [{ commit: CAND, bundleId: 'b-1' }],
      [{ commit: CAND, bundleId: 'b-2' }],
    ]);
    expect(rig.store.get().current).toStrictEqual(entry('b-2'));
    expect(rig.store.get().protocolAttempts).toStrictEqual(
      new Map([
        ['b-1', 1],
        ['b-2', 1],
      ]),
    );
  });

  it('afterAdopt is a trigger under way from the call on: busy, and waitForIdle waits for its protocol check', async () => {
    const holds: PromiseWithResolvers<void>[] = [];
    let calls = 0;
    const rig = await rigOf({
      state: oldState(),
      versions: new Map<string, number | null>([['b-1', null]]),
      build: (job) => {
        calls += 1;
        if (calls === 1) return okBuild(job);
        const hold = Promise.withResolvers<void>();
        holds.push(hold);
        return hold.promise.then(() => okBuild(job));
      },
    });
    const candidate = await builtCandidate(rig);
    expect(await rig.lifecycle.adopt(candidate, txReading(BASE))).toBe(true);
    const check = rig.lifecycle.afterAdopt(candidate);
    expect(rig.lifecycle.busy()).toBe(true);
    const idle: boolean[] = [];
    void rig.lifecycle.waitForIdle(60_000).then((value) => idle.push(value));
    await settle();
    expect(idle).toStrictEqual([]);
    holds[0]?.resolve();
    await check;
    await settle();
    expect(idle).toStrictEqual([true]);
    expect(rig.lifecycle.busy()).toBe(false);
    expect((await rig.status.snapshot()).build.state).toBe('idle');
  });

  it('adopt whose state write fails after the swap rejects with that error, and starts nothing', async () => {
    const rig = await rigOf({ state: oldState() });
    const candidate = await builtCandidate(rig);
    const failure = new Error('the state file is locked');
    rig.store.set.mockRejectedValueOnce(failure);
    await expect(rig.lifecycle.adopt(candidate, txReading(BASE))).rejects.toBe(
      failure,
    );
    expect(rig.supervisor.swap.mock.calls).toStrictEqual([
      [{ bundleId: 'b-1', dir: folderOf('b-1') }],
    ]);
    expect(rig.supervisor.start).not.toHaveBeenCalled();
    expect(rig.store.get()).toStrictEqual(oldState());
  });

  it('adopt that fails reading origin before the swap answers false, and swaps nothing', async () => {
    const rig = await rigOf({ state: oldState() });
    const candidate = await builtCandidate(rig);
    const failure = new Error('origin cannot be read');
    await expect(
      rig.lifecycle.adopt(candidate, {
        revParse: () => Promise.reject(failure),
      }),
    ).resolves.toBe(false);
    expect(rig.supervisor.swap).not.toHaveBeenCalled();
    expect(rig.store.set).not.toHaveBeenCalled();
    expect(rig.log.error).toHaveBeenCalledWith(
      'The candidate was not adopted: origin could not be read',
      { bundleId: 'b-1', error: 'origin cannot be read' },
    );
  });

  it('a trigger for the adopted commit, on its base, builds again once the node serves another bundle', async () => {
    const rig = await rigOf({ state: oldState() });
    const candidate = await builtCandidate(rig);
    expect(await rig.lifecycle.adopt(candidate, txReading(BASE))).toBe(true);
    rig.moveHead(OTHER);
    expect(await rig.lifecycle.trigger('publish')).toStrictEqual({
      kind: 'served',
      bundleId: 'b-2',
    });
    expect(rig.store.get().current).toStrictEqual(entry('b-2'));
    rig.moveHead(CAND);
    expect(await rig.lifecycle.trigger('publish')).toStrictEqual({
      kind: 'served',
      bundleId: 'b-3',
    });
    expect(rig.build.mock.calls).toStrictEqual([
      [{ commit: CAND, bundleId: 'b-1' }],
      [{ commit: OTHER, bundleId: 'b-2' }],
      [{ commit: CAND, bundleId: 'b-3' }],
    ]);
    expect(rig.store.get().current).toStrictEqual(entry('b-3'));
  });

  it('afterAdopt does not run the protocol check once a newer bundle is served: it reads no bundle.json', async () => {
    const readsOf: string[] = [];
    const rig = await rigOf({
      state: oldState(),
      readBundle: async (manifestDir) => {
        readsOf.push(bundleIdOf(manifestDir));
        return {
          dir: manifestDir,
          identity: await identityWith(PROTOCOL_VERSION),
        };
      },
    });
    const candidate = await builtCandidate(rig);
    expect(await rig.lifecycle.adopt(candidate, txReading(BASE))).toBe(true);
    expect(await rig.lifecycle.trigger('save-rebuild')).toStrictEqual({
      kind: 'served',
      bundleId: 'b-2',
    });
    const readsBefore = readsOf.length;
    await rig.lifecycle.afterAdopt(candidate);
    expect(readsOf.slice(readsBefore)).toStrictEqual([]);
    expect(rig.store.get().current).toStrictEqual(entry('b-2'));
    expect(rig.build).toHaveBeenCalledTimes(2);
  });

  it('afterAdopt ends the build state failed when the protocol rebuild it ran fails, and releases the idle waiters', async () => {
    let calls = 0;
    const rig = await rigOf({
      state: oldState(),
      versions: new Map<string, number | null>([['b-1', null]]),
      build: (job) => {
        calls += 1;
        return calls === 1 ? okBuild(job) : failedBuild('boom')(job);
      },
    });
    const candidate = await builtCandidate(rig);
    expect(await rig.lifecycle.adopt(candidate, txReading(BASE))).toBe(true);
    const check = rig.lifecycle.afterAdopt(candidate);
    const idle = rig.lifecycle.waitForIdle(60_000);
    await check;
    expect(await idle).toBe(true);
    expect(rig.build).toHaveBeenCalledTimes(2);
    expect((await rig.status.snapshot()).build.state).toBe('failed');
    expect((await rig.status.snapshot()).build.error).toBe('boom');
  });

  it('afterAdopt ends the build state idle when the protocol rebuild it ran passes, and releases the idle waiters', async () => {
    const rig = await rigOf({
      state: oldState(),
      versions: new Map<string, number | null>([['b-1', null]]),
    });
    const candidate = await builtCandidate(rig);
    expect(await rig.lifecycle.adopt(candidate, txReading(BASE))).toBe(true);
    const check = rig.lifecycle.afterAdopt(candidate);
    const idle = rig.lifecycle.waitForIdle(60_000);
    await check;
    expect(await idle).toBe(true);
    expect(rig.store.get().current).toStrictEqual(entry('b-2'));
    expect((await rig.status.snapshot()).build.state).toBe('idle');
  });

  it('discard logs a candidate folder that cannot be removed, with its id and the error, and does not reject', async () => {
    removals.failure = new Error('the folder is in use');
    try {
      const rig = await rigOf();
      await expect(
        rig.lifecycle.discard({
          commit: CAND,
          bundleId: 'b-1',
          dir: folderOf('b-1'),
        }),
      ).resolves.toBeUndefined();
      expect(rig.log.warn).toHaveBeenCalledWith(
        'Could not remove the candidate bundle',
        { bundleId: 'b-1', error: 'the folder is in use' },
      );
    } finally {
      removals.failure = undefined;
    }
  });

  it('a serve whose swap a stop reaches before it starts answers stopped, and writes nothing to the state', async () => {
    let releaseFirst: (answer: SwapAnswer) => void = () => undefined;
    let swaps = 0;
    const rig = await rigOf({
      state: oldState(),
      swap: () => {
        swaps += 1;
        if (swaps === 1) {
          return new Promise<SwapAnswer>((resolve) => {
            releaseFirst = resolve;
          });
        }
        return Promise.resolve({ ok: true });
      },
    });
    const first = rig.lifecycle.trigger('publish');
    await settle();
    rig.moveHead(OTHER);
    // The second swap queues behind the first, which is still held when the stop comes.
    const second = rig.lifecycle.trigger('save-rebuild');
    await settle();
    expect(rig.supervisor.swap).toHaveBeenCalledTimes(1);
    const stopping = rig.lifecycle.stop();
    releaseFirst({ ok: true });
    expect(await first).toStrictEqual({ kind: 'served', bundleId: 'b-1' });
    expect(await second).toStrictEqual({ kind: 'stopped' });
    await stopping;
    expect(rig.supervisor.swap).toHaveBeenCalledTimes(1);
    expect(rig.store.set).toHaveBeenCalledTimes(1);
    expect(rig.store.get().current).toStrictEqual(entry('b-1'));
  });

  it('an adopt whose swap a stop reaches before it starts answers false, and writes nothing to the state', async () => {
    let releaseFirst: (answer: SwapAnswer) => void = () => undefined;
    let swaps = 0;
    const rig = await rigOf({
      state: oldState(),
      swap: () => {
        swaps += 1;
        if (swaps === 1) {
          return new Promise<SwapAnswer>((resolve) => {
            releaseFirst = resolve;
          });
        }
        return Promise.resolve({ ok: true });
      },
    });
    const first = rig.lifecycle.trigger('publish');
    await settle();
    const candidate = await builtCandidate(rig);
    // The adopt's swap queues behind the first, which is still held when the stop comes.
    const adopting = rig.lifecycle.adopt(candidate, txReading(BASE));
    await settle();
    expect(rig.supervisor.swap).toHaveBeenCalledTimes(1);
    const stopping = rig.lifecycle.stop();
    releaseFirst({ ok: true });
    expect(await first).toStrictEqual({ kind: 'served', bundleId: 'b-1' });
    expect(await adopting).toBe(false);
    await stopping;
    expect(rig.supervisor.swap).toHaveBeenCalledTimes(1);
    expect(rig.store.set).toHaveBeenCalledTimes(1);
    expect(rig.store.get().current).toStrictEqual(entry('b-1'));
  });

  it('an adopt whose swap fails without a rollback does not start last good over a newer swap asked for meanwhile', async () => {
    let releaseFirst: (answer: SwapAnswer) => void = () => undefined;
    let swaps = 0;
    const rig = await rigOf({
      state: oldState(),
      swap: () => {
        swaps += 1;
        if (swaps === 1) {
          return new Promise<SwapAnswer>((resolve) => {
            releaseFirst = resolve;
          });
        }
        return Promise.resolve({ ok: true });
      },
    });
    const candidate = await builtCandidate(rig);
    const adopting = rig.lifecycle.adopt(candidate, txReading(BASE));
    await settle();
    rig.moveHead(OTHER);
    const newer = rig.lifecycle.trigger('save-rebuild');
    await settle();
    expect(rig.supervisor.swap).toHaveBeenCalledTimes(1);
    releaseFirst({ ok: false, error: 'no port', rolledBack: false });
    expect(await adopting).toBe(false);
    expect(await newer).toStrictEqual({ kind: 'served', bundleId: 'b-2' });
    expect(rig.supervisor.start).not.toHaveBeenCalled();
    expect(rig.supervisor.swap.mock.calls).toStrictEqual([
      [{ bundleId: 'b-1', dir: folderOf('b-1') }],
      [{ bundleId: 'b-2', dir: folderOf('b-2') }],
    ]);
    expect(rig.store.get().current).toStrictEqual(entry('b-2'));
  });

  it('the swaps of serves and adopts take their numbers in the order they are asked for: a failed swap restarts last good only while it is the latest', async () => {
    let releaseFirst: (answer: SwapAnswer) => void = () => undefined;
    let swaps = 0;
    const rig = await rigOf({
      state: oldState(),
      swap: () => {
        swaps += 1;
        if (swaps === 1) {
          return new Promise<SwapAnswer>((resolve) => {
            releaseFirst = resolve;
          });
        }
        return Promise.resolve({ ok: true });
      },
    });
    const candidate = await builtCandidate(rig);
    const first = rig.lifecycle.trigger('publish');
    await settle();
    const adopting = rig.lifecycle.adopt(candidate, txReading(BASE));
    await settle();
    rig.moveHead(OTHER);
    const newer = rig.lifecycle.trigger('save-rebuild');
    await settle();
    releaseFirst({ ok: false, error: 'no port', rolledBack: false });
    expect(await first).toStrictEqual({
      kind: 'swap-failed',
      error: 'no port',
      rolledBack: false,
    });
    expect(await adopting).toBe(true);
    expect(await newer).toStrictEqual({ kind: 'served', bundleId: 'b-3' });
    expect(rig.supervisor.start).not.toHaveBeenCalled();
    expect(rig.supervisor.swap.mock.calls).toStrictEqual([
      [{ bundleId: 'b-2', dir: folderOf('b-2') }],
      [{ bundleId: 'b-1', dir: folderOf('b-1') }],
      [{ bundleId: 'b-3', dir: folderOf('b-3') }],
    ]);
    expect(rig.store.get().current).toStrictEqual(entry('b-3'));
  });
});
