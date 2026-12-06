// The English texts of the editor (the alpha's only language, D32). Every key of `Strings` is here; the type refuses a gap.
import { numberOf, timeOf } from './format.ts';
import type { Strings } from './strings.ts';

export const en: Strings = {
  appTitle: 'Editor',
  previewTitle: 'Site preview',
  documentsHeading: 'Documents on this page',
  noDocuments: 'This page reads no documents.',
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
};
