// The English texts of the editor (the alpha's only language, D32). Every key of `Strings` is here; the type refuses a gap.
import { numberOf, timeOf } from './format.ts';
import type { Strings } from './strings.ts';

export const en: Strings = {
  appTitle: 'Editor',
  previewTitle: 'Site preview',
  documentsHeading: 'Documents on this page',
  noDocuments: 'This page reads no documents.',
  savePublishLabel: 'Save and publish',
  save: 'Save',
  publish: 'Publish',
  changesetHeading: 'Saved changes',
  keepMine: 'Keep mine',
  discardMine: 'Discard mine',
  changeStates: {
    created: 'Created',
    modified: 'Modified',
    deleted: 'Deleted',
  },
  draftsNotKept: 'Drafts are not being kept in this browser.',
  missingDrafts: 'Drafts for missing documents',
  copyDraft: 'Copy as JSON',
  discardDraft: 'Discard',
  retryDrafts: 'Retry loading drafts',
  frameWaiting: 'The preview opens when the preview node is ready.',
  nodeStopped: 'The preview node is stopped.',
  nodeStarting: 'The preview node is starting.',
  nodeRestarting: 'The preview node is restarting.',
  nodeFailed: (line) => `The preview node failed: ${line}`,
  previewUnanswered:
    'The preview did not answer. This browser probably blocks the preview cookie: use a Chromium-based browser (Chrome, Edge, Brave). If you already do, press Reload preview.',
  reloadPreview: 'Reload preview',
  notCmsOrigin:
    'Open the editor on origins.cms. This address is another origin, where the preview and saving do not work.',
  previewMismatch:
    'The preview bundle speaks another protocol version: rebuild the site, or update the editor.',
  pageReady: (path) => `Page ready: ${path}`,
  rendered: (path, ms) => `Rendered ${path} in ${numberOf(ms)} ms`,
  imagePlaceholder: 'image missing, placeholder shown',
  renderFailed: (path, text) => `Could not render ${path}: ${text}`,
  renderTimeout:
    'The render ran too long and was stopped. Reload the preview to try again.',
  renderWorkerFailed: (line) => `The site's code did not load: ${line}`,
  requestFailed: (text) => `Could not reach the server: ${text}`,
  savedChanges: (count) => {
    if (count === 0) return 'No saved changes';
    const one = new Intl.PluralRules('en').select(count) === 'one';
    return `${numberOf(count)} saved ${one ? 'change' : 'changes'}`;
  },
  buildStates: {
    off: 'Builds are off',
    idle: 'No build running',
    building: 'Building the site',
  },
  buildFailed: (line) => `Build failed: ${line}`,
  synced: (time) => `Synced at ${timeOf(time)}`,
  neverSynced: 'Not synced yet',
  syncFailed: (line) => `Sync failed: ${line}`,
  isolation: (mode) => `Preview mode: ${mode}`,
  isolationModes: {
    fresh: 'fresh',
    shared: 'shared',
    'auto (checking)': 'auto, checking',
  },
  editingDocument: (key) => `Editing ${key}`,
  noDocumentOpen: 'Choose a document in the list to edit it here.',
  documentFailed: (text) => `Could not open the document: ${text}`,
  draftChanged: 'This document changed since you started this draft.',
  readOnlyCollection:
    'This collection is read-only: its documents are shown, and cannot be changed here.',
  readOnlyFormat:
    'The editor does not write this file format, so the document cannot be changed here.',
  appliesAfterRebuild: 'Applies after the site is rebuilt.',
  bodyPreviewAfterSave: 'The body is previewed after a save.',
  valueMismatch:
    'This value does not fit the field its schema describes, so it is edited as JSON.',
  requiredField: 'This field is required.',
  requiredMark: 'required',
  invalidJson: (text) => `Not valid JSON: ${text}`,
  otherFields: 'Other fields',
  clearChoice: 'None',
  addItem: 'Add item',
  removeItem: 'Remove',
  moveUp: 'Move up',
  moveDown: 'Move down',
  moveUpItem: (position) => `Move item ${position} up`,
  moveDownItem: (position) => `Move item ${position} down`,
  removeItemAt: (position) => `Remove item ${position}`,
  addBlock: (type) => `Add ${type} block`,
  blockType: (type) => `Block: ${type}`,
  refusedKey: 'The editor cannot write this key, so this field is read-only.',
  yes: 'Yes',
  no: 'No',
  documentUnreadable: (text) => `This file could not be read: ${text}`,
  lastValidVersion:
    'Showing the last valid version: the draft does not fit its schema. The fields that do not fit are marked.',
  thumbnailOf: (path) => `Thumbnail of ${path}`,
  clearImage: 'Clear image',
  uploadingImage: 'Uploading the image…',
  imageFileMissing: 'file not found',
  imageUploadFailed: (text) => `The image was not uploaded: ${text}`,
  choicesFailed: (text) => `The choices could not be loaded: ${text}`,
  reportProblem: 'Report a problem',
  reportProblemHint:
    'Downloads the setup of this CMS and the first line of each error. Read the file before you attach it to an issue: issues in this repo are public.',
};
