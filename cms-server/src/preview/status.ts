// The status of cms-server's preview (WORKPLAN 2.9c, PHASE-2-DESIGN 5.6): what GET /api/status reports beyond the bundle.
// The lifecycle sets the build, swap and protocol fields. The sync, upstream and publish fields are set by 2.10g, 2.10f
// and 2.10d through the setters. The node state is read from the supervisor on each snapshot. The changeset size is read
// from the repo once, then kept until an event that can change it calls `invalidateChangeset` (2.12d-3).
import type { StatusBody } from 'cms-contract';
import type { RenamedDocument } from '../documents/reapply.ts';
import type { RenderModeName } from './render-mode.ts';
import type { Supervisor } from './supervisor.ts';

/** Where the builder stands: `off` with --bundle, otherwise idle, building, or failed (the last build failed). */
type BuildState = 'off' | 'idle' | 'building' | 'failed';

/** The upstream build failure (2.10f): the origin tip that does not build, and its first error. */
type UpstreamBuildFailure = NonNullable<
  StatusBody['errors']['upstreamBuildFailed']
>;

/** The publish state (2.10d): idle, publishing, or failed (the last publish failed). */
type PublishState = 'idle' | 'publishing' | 'failed';

/**
 * The last publish outcome until someone acts on it (2.10d). `error` is the message of a failed publish (a 502 or an
 * unexpected 500) and null in every other state. A 409, 422 or 503 answer leaves it idle: the answer carries the details.
 */
interface PublishStatus {
  readonly state: PublishState;
  readonly error: string | null;
}

/** Anything that answers GET /api/status with the status body. */
export interface StatusSource {
  snapshot(): Promise<StatusBody>;
}

/** The holder: the setters for the fields the lifecycle and later tasks own, and the snapshot that reads them all. */
export interface Status extends StatusSource {
  /** Sets the builder's state: building, idle, or failed. */
  setBuildState(state: BuildState): void;
  /** Sets the error of the last failed build, or clears it with null. */
  setBuildError(error: string | null): void;
  /** Sets the commit of the last failed build, or clears it with null. */
  setFailedCommit(commit: string | null): void;
  /** Sets the error of the last failed swap, or clears it with null. */
  setSwapError(error: string | null): void;
  /** Sets the protocol mismatch text of the served bundle, or clears it with null. */
  setProtocolMismatch(text: string | null): void;
  /** Sets the time of the last sync (2.10g), or clears it with null. */
  setLastSync(at: string | null): void;
  /** Sets the error of the last sync (2.10g), or clears it with null. */
  setSyncError(text: string | null): void;
  /** Sets the renamed documents of the last re-apply (2.10c, 2.10j). */
  setRenamed(renamed: readonly RenamedDocument[]): void;
  /**
   * Sets the upstream build failure (2.10f), or clears it with null. The lifecycle records it from the sync's origin-tip
   * build, and clears it on a passing build of a commit that holds the current origin tip, or on an adopted candidate.
   */
  setUpstreamBuildFailed(failure: UpstreamBuildFailure | null): void;
  /** The upstream build failure as `setUpstreamBuildFailed` set it (2.10f): the publish skips its build check while it is set. */
  getUpstreamBuildFailed(): UpstreamBuildFailure | null;
  /** Sets the publish state (2.10d). `error` is the message of a failed publish; it is cleared (null) by default. */
  setPublish(state: PublishState, error?: string | null): void;
  /** The renamed documents of the last re-apply, as `setRenamed` set them (2.10d: the publish answer carries them). */
  getRenamed(): readonly RenamedDocument[];
  /**
   * Marks the changeset size stale, so the next snapshot counts it again (2.12d-3). A save, a publish, and a sync that
   * fetched new commits or re-applied call it, after the change to `cms/work` or `origin` they make.
   */
  invalidateChangeset(): void;
}

/** The options of the holder. `builder` is `off` with --bundle. `node` is read on each snapshot; `changedPaths` runs only when the count is stale. */
export interface StatusOptions {
  readonly builder: 'on' | 'off';
  readonly node: () => ReturnType<Supervisor['status']>;
  /** The render isolation mode to show (render-mode.ts), read on each snapshot. */
  readonly renderMode: () => RenderModeName;
  /** The warm spares the node keeps (render-mode.ts), or null before it has answered. */
  readonly renderSpares: () => number | null;
  readonly changedPaths: () => Promise<readonly unknown[]>;
}

// The values the setters write. Each field starts as the first start has it.
interface Values {
  buildState: BuildState;
  buildError: string | null;
  buildFailedCommit: string | null;
  swapError: string | null;
  protocolMismatch: string | null;
  lastSync: string | null;
  syncError: string | null;
  renamed: readonly RenamedDocument[];
  upstreamBuildFailed: UpstreamBuildFailure | null;
  publish: PublishStatus;
}

/** Makes the status holder. Its fields start empty, and the builder's state is `off` when the builder is off. */
export function createStatus(options: StatusOptions): Status {
  const { builder, node, renderMode, renderSpares, changedPaths } = options;
  const values: Values = {
    buildState: builder === 'off' ? 'off' : 'idle',
    buildError: null,
    buildFailedCommit: null,
    swapError: null,
    protocolMismatch: null,
    lastSync: null,
    syncError: null,
    renamed: [],
    upstreamBuildFailed: null,
    publish: { state: 'idle', error: null },
  };
  // The changeset size: the paths `cms/work` changes from origin, or null when git cannot count them. It is counted once and
  // kept (2.12d-3), as the promise, so a read that starts while one is in flight shares it. A failed count is not kept.
  let changeset: Promise<number | null> | undefined;
  const countChangeset = (): Promise<number | null> => {
    const count: Promise<number | null> = changedPaths().then(
      (paths) => paths.length,
      () => {
        if (changeset === count) changeset = undefined;
        return null;
      },
    );
    return count;
  };
  const changesetSize = (): Promise<number | null> => {
    changeset ??= countChangeset();
    return changeset;
  };
  return {
    setBuildState(state) {
      values.buildState = state;
    },
    setBuildError(error) {
      values.buildError = error;
    },
    setFailedCommit(commit) {
      values.buildFailedCommit = commit;
    },
    setSwapError(error) {
      values.swapError = error;
    },
    setProtocolMismatch(text) {
      values.protocolMismatch = text;
    },
    setLastSync(at) {
      values.lastSync = at;
    },
    setSyncError(text) {
      values.syncError = text;
    },
    setRenamed(renamed) {
      values.renamed = renamed;
    },
    setUpstreamBuildFailed(failure) {
      values.upstreamBuildFailed = failure;
    },
    getUpstreamBuildFailed() {
      return values.upstreamBuildFailed;
    },
    setPublish(state, error = null) {
      values.publish = { state, error };
    },
    getRenamed() {
      return values.renamed;
    },
    invalidateChangeset() {
      changeset = undefined;
    },
    async snapshot() {
      const current = node();
      return {
        builder,
        build: {
          state: values.buildState,
          error: values.buildError,
          failedCommit: values.buildFailedCommit,
        },
        node: {
          state: current.state,
          bundleId: current.bundleId,
          error: current.error,
        },
        lastSync: values.lastSync,
        syncError: values.syncError,
        renamed: values.renamed,
        renderMode: renderMode(),
        renderSpares: renderSpares(),
        changesetSize: await changesetSize(),
        publish: values.publish,
        errors: {
          protocolMismatch: values.protocolMismatch,
          upstreamBuildFailed: values.upstreamBuildFailed,
          swap: values.swapError,
        },
      };
    },
  };
}
