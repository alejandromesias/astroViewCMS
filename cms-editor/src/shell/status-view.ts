// What the status bar shows of GET /api/status (PHASE-3-DESIGN 4 and 5.8): the saved changes, the build with its first error
// line, the sync, the render mode, and the preview node's state. Pure: the answer and the texts go in, the texts come out.
import type { StatusAnswerBody } from 'cms-contract';
import { timeOf } from '../strings/format.ts';
import type { Strings } from '../strings/strings.ts';

/** The node part of a status answer. */
type NodeBody = NonNullable<StatusAnswerBody['node']>;

/** The status bar's texts. A part the answer does not carry is undefined, and the bar leaves it out. */
export interface StatusView {
  readonly saved: string | undefined;
  readonly build: string | undefined;
  readonly sync: string | undefined;
  readonly isolation: string | undefined;
}

/** The first line of a text from the server, trimmed; '' when there is no line. A build's error is a long text, and the bar shows one line. */
export function firstLine(text: string | null | undefined): string {
  if (text === null || text === undefined) return '';
  return (
    text
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line !== '') ?? ''
  );
}

/** The sentence for the node's state while it is not ready; undefined when it is ready, so the frame loads. */
export function nodeTextOf(
  strings: Strings,
  node: NodeBody | undefined,
): string | undefined {
  if (node === undefined) return strings.frameWaiting;
  switch (node.state) {
    case 'ready':
      return undefined;
    case 'starting':
      return strings.nodeStarting;
    case 'restarting':
      return strings.nodeRestarting;
    case 'stopped':
      return strings.nodeStopped;
    case 'failed':
      return strings.nodeFailed(firstLine(node.error));
  }
}

/** The status bar's texts for one answer. */
export function statusViewOf(
  body: Partial<StatusAnswerBody>,
  strings: Strings,
  timeZone?: string,
): StatusView {
  const { build, changesetSize, lastSync, syncError, renderMode } = body;
  return {
    saved:
      changesetSize === undefined || changesetSize === null
        ? undefined
        : strings.savedChanges(changesetSize),
    build:
      build === undefined
        ? undefined
        : build.state === 'failed'
          ? strings.buildFailed(firstLine(build.error))
          : strings.buildStates[build.state],
    sync:
      syncError !== undefined && syncError !== null
        ? strings.syncFailed(firstLine(syncError))
        : lastSync === undefined
          ? undefined
          : lastSync === null
            ? strings.neverSynced
            : strings.synced(timeOf(lastSync, timeZone)),
    isolation:
      renderMode === undefined
        ? undefined
        : strings.isolation(strings.isolationModes[renderMode]),
  };
}
