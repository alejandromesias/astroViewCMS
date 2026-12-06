// The editor's texts (PHASE-3-DESIGN 5.1, D32). Every text a view shows is a key of `Strings`. A text with a number, a
// name or a time is a function, and dates and numbers go through Intl (format.ts). A second language is one more object of
// this type, and TypeScript refuses one that misses a key. Technical text from below the editor (a build's error line) stays
// as the server wrote it.

/** The states of the build, as the status bar labels them (`build.state` of GET /api/status, without `failed`'s line). */
type BuildLabel = 'off' | 'idle' | 'building' | 'failed';

/** The render modes the status bar can show (`renderMode` of GET /api/status). */
type IsolationLabel = 'fresh' | 'shared' | 'auto (checking)';

export interface Strings {
  readonly appTitle: string;
  readonly previewTitle: string;
  readonly documentsHeading: string;
  readonly noDocuments: string;
  /** Shown in the frame's place before the node has answered at all. */
  readonly frameWaiting: string;
  readonly nodeStopped: string;
  readonly nodeStarting: string;
  readonly nodeRestarting: string;
  readonly nodeFailed: (line: string) => string;
  /** The 9.4 message: the frame loaded and the node is ready, but no `preview:ready` came. */
  readonly previewUnanswered: string;
  readonly reloadPreview: string;
  /** Shown alone on any origin but origins.cms (PHASE-3-DESIGN 9.4 and the 2.12c note). */
  readonly notCmsOrigin: string;
  readonly previewMismatch: string;
  readonly pageReady: (path: string) => string;
  readonly rendered: (path: string, ms: number) => string;
  readonly renderFailed: (path: string, text: string) => string;
  readonly renderTimeout: string;
  readonly renderWorkerFailed: (line: string) => string;
  readonly requestFailed: (text: string) => string;
  readonly savedChanges: (count: number) => string;
  readonly buildStates: Readonly<Record<Exclude<BuildLabel, 'failed'>, string>>;
  readonly buildFailed: (line: string) => string;
  readonly synced: (time: string) => string;
  readonly neverSynced: string;
  readonly syncFailed: (line: string) => string;
  readonly isolation: (mode: string) => string;
  readonly isolationModes: Readonly<Record<IsolationLabel, string>>;
}
