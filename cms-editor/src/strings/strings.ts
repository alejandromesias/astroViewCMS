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
  readonly savePublishLabel: string;
  readonly save: string;
  readonly publish: string;
  readonly changesetHeading: string;
  readonly keepMine: string;
  readonly discardMine: string;
  readonly changeStates: Readonly<
    Record<'created' | 'modified' | 'deleted', string>
  >;
  readonly draftsNotKept: string;
  readonly missingDrafts: string;
  readonly copyDraft: string;
  readonly discardDraft: string;
  readonly retryDrafts: string;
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
  /** The status bar's part while a render showed a placeholder for an empty or unresolved image (3.4f). */
  readonly imagePlaceholder: string;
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
  /** The heading of the open document's form. */
  readonly editingDocument: (key: string) => string;
  readonly noDocumentOpen: string;
  readonly documentFailed: (text: string) => string;
  readonly draftChanged: string;
  readonly readOnlyCollection: string;
  readonly readOnlyFormat: string;
  /** The note of a field that the build reads: it changes after the site is rebuilt. */
  readonly appliesAfterRebuild: string;
  /** The note of the MDX body, which the preview shows only after a save. */
  readonly bodyPreviewAfterSave: string;
  /** The note of a field whose value does not fit its kind (PHASE-3-DESIGN 5.3). */
  readonly valueMismatch: string;
  readonly requiredField: string;
  /** The word that marks a required field's label. */
  readonly requiredMark: string;
  readonly invalidJson: (text: string) => string;
  readonly otherFields: string;
  /** The blank choice of a nullable enum: it writes null. */
  readonly clearChoice: string;
  readonly addItem: string;
  readonly removeItem: string;
  readonly moveUp: string;
  readonly moveDown: string;
  /** The names of a row's buttons, for a screen reader: the row's number (the first row is 1) is the argument. */
  readonly moveUpItem: (position: number) => string;
  readonly moveDownItem: (position: number) => string;
  readonly removeItemAt: (position: number) => string;
  /** The button that adds a block of one union branch: the block's type is the argument. */
  readonly addBlock: (type: string) => string;
  /** The legend of a block, which names its type. */
  readonly blockType: (type: string) => string;
  /** Shown on a field whose key the editor cannot write: the field is read-only. */
  readonly refusedKey: string;
  /** The two values of a nullable boolean's select. */
  readonly yes: string;
  readonly no: string;
  /** Shown above the form of a document whose file does not parse; the parser's message is the argument. */
  readonly documentUnreadable: (text: string) => string;
  /** Shown over the preview after a refused draft (422): the frame shows the last valid version. */
  readonly lastValidVersion: string;
  readonly thumbnailOf: (path: string) => string;
  /** The image widget: the button that clears the field, and the note while an upload runs. */
  readonly clearImage: string;
  readonly uploadingImage: string;
  /** Shown under an image field whose thumbnail does not load (3.5i). It is a hint: it does not block Save. */
  readonly imageFileMissing: string;
  /** Shown under an image field whose upload failed; the failure's text is the argument. */
  readonly imageUploadFailed: (text: string) => string;
  /** Shown under a reference field whose choices could not be read; the failure's text is the argument. */
  readonly choicesFailed: (text: string) => string;
  /** The status bar's link that downloads GET /api/diagnostics (3.8b), and the line under it. */
  readonly reportProblem: string;
  readonly reportProblemHint: string;
}
