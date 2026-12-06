// The save pipeline (WORKPLAN 2.5c item 2, PHASE-2-DESIGN 5.3): the stages of one PUT /api/changes, run in order inside
// one `locked('save')` call, so the check, the writes and the commit cannot interleave with a sync or another save.
// A stage answers with a stop, or passes. 2.6b, 2.7b and 2.7c add their stage at the slot marked here, and register
// their after-commit hooks, so they do not edit each other's code.
import { apiError, type SaveBody } from 'cms-contract';
import { type Bundle, BundleError } from '../bundle/read.ts';
import type { BundleStore } from '../bundle/store.ts';
import type { CmsConfig } from '../config/schema.ts';
import { writeFileAtomic } from '../fs/atomic.ts';
import type { Repo } from '../git/ops.ts';
import type { Identity } from '../git/repo.ts';
import type { Logger } from '../log.ts';
import type { PublishGate } from '../sync/publish-gate.ts';
import type { SaveChange } from './body.ts';
import { checkRevisions } from './conflicts.ts';
import type {
  AfterCommitHook,
  DeleteGuard,
  MediaFiles,
  PreviewClient,
  SaveAnswer,
  SaveContext,
  SaveStage,
} from './context.ts';
import { checkDeleteGuard, updateIndexAfterCommit } from './delete-guard.ts';
import { rewriteStagedImages } from './images.ts';
import { planChanges } from './plan.ts';
import { validateChanges } from './validate.ts';
import { collectWarnings } from './warnings.ts';
import { copyFileAtomic, writeChanges } from './write.ts';

/** The stages of a save, in order. */
export const SAVE_STAGES: readonly SaveStage[] = [
  checkRevisions,
  checkDeleteGuard,
  rewriteStagedImages,
  planChanges,
  validateChanges,
  collectWarnings,
  writeChanges,
];

/** What a save needs from the outside. The bundle is read inside the lock, so a sync cannot change it mid-save. */
export interface SaveInput {
  readonly changes: readonly SaveChange[];
  /** The author of the commit: the request's actor (3.3b). */
  readonly author: Identity;
  readonly bundles: BundleStore;
  readonly siteFolder: string;
  readonly config: Pick<CmsConfig, 'collections' | 'media'>;
  readonly preview: PreviewClient;
  readonly media: MediaFiles;
  readonly log: Logger;
  readonly afterCommit?: readonly AfterCommitHook[];
  /** The app's delete guard (2.6b): one per app, so that its index is built once per bundle. */
  readonly guard: DeleteGuard;
  /** The publish gate (2.10l): a save that meets it closed answers 409 `publish-in-progress` and writes nothing. */
  readonly gate: Pick<PublishGate, 'saveStop' | 'clearFailed'>;
}

/** The parts of a save that a test replaces: the stages, the file writer and the file copier (the real ones by default). */
export interface SaveDeps {
  readonly stages?: readonly SaveStage[];
  readonly writeFile?: (file: string, text: string) => Promise<void>;
  readonly copyFile?: (from: string, to: string) => Promise<void>;
}

/**
 * Runs `stages` in order on `ctx`. Returns the first stop. When no stage stops, the answer is 200 with the revisions,
 * the warnings and the rebuild flag.
 */
export async function runStages(
  ctx: SaveContext,
  stages: readonly SaveStage[],
): Promise<SaveAnswer> {
  for (const stage of stages) {
    const stop = await stage(ctx);
    if (stop !== undefined) return stop;
  }
  const body: SaveBody = {
    revisions: Object.fromEntries(ctx.revisions),
    warnings: [...ctx.warnings],
    rebuild: ctx.rebuild,
  };
  return { status: 200, body };
}

/**
 * Saves `input` as one commit, under the repo lock. Resolves with the answer of the save: 503 when there is no bundle,
 * and 500 when the bundle does not parse (as the other bundle routes answer).
 */
export async function saveChanges(
  input: SaveInput,
  repo: Repo,
  {
    stages = SAVE_STAGES,
    writeFile = writeFileAtomic,
    copyFile = copyFileAtomic,
  }: SaveDeps = {},
): Promise<SaveAnswer> {
  // Refused before the lock, so a save during a publish does not wait for it (2.10l). The check is repeated under the lock.
  const refused = input.gate.saveStop();
  if (refused !== undefined) return refused;
  return repo.locked('save', async (tx): Promise<SaveAnswer> => {
    const stop = input.gate.saveStop();
    if (stop !== undefined) return stop;
    input.gate.clearFailed();
    let bundle: Bundle | null;
    try {
      bundle = await input.bundles.current();
    } catch (error) {
      if (!(error instanceof BundleError)) throw error;
      return apiError('bundle-invalid', { message: error.message });
    }
    if (bundle === null) return apiError('no-bundle', {});
    return runStages(
      {
        changes: input.changes,
        bundle,
        siteFolder: input.siteFolder,
        // Taken under the lock, so every read of this save's changeset sees one origin tip (2.10c).
        repo: await repo.changesetReader(),
        tx,
        author: input.author,
        config: input.config,
        preview: input.preview,
        media: input.media,
        log: input.log,
        writeFile,
        copyFile,
        afterCommit: [updateIndexAfterCommit, ...(input.afterCommit ?? [])],
        guard: input.guard,
        reads: new Map(),
        stored: new Map(),
        documents: new Map(),
        plan: [],
        refinements: [],
        rebuild: false,
        revisions: new Map(),
        warnings: [],
        copies: [],
      },
      stages,
    );
  });
}
