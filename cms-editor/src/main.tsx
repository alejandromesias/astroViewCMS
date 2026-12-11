// The browser entry: builds the shell on the page's own window and mounts the App into #app. The server writes the site name
// into data-site (cms-server/src/editor/dist.ts). Excluded from mutation testing: the browser tests drive it.
import { computed, signal } from '@preact/signals';
import { render } from 'preact';
import { getCollection } from './api/api.ts';
import { createDocumentSession } from './model/document-session.ts';
import { createDraftStore } from './model/draft-store.ts';
import {
  browserStorage,
  createDraftPersister,
  readStoredDrafts,
} from './model/persist.ts';
import { createDraftRestoration } from './model/restore-drafts.ts';
import { createSaveWorkflow } from './model/save-workflow.ts';
import { createShell, scheduleTimeout } from './shell/shell.ts';
import { en } from './strings/en.ts';
import { App } from './ui/app.tsx';

const root = document.getElementById('app');
if (root) {
  const drafts = createDraftStore();
  const site = root.dataset.site ?? '';
  const storage = browserStorage();
  const persister = createDraftPersister(site, { storage });
  const stored = readStoredDrafts(site, storage);
  const shell = createShell({
    fetchImpl: window.fetch.bind(window),
    strings: en,
    frameWindow: () =>
      (document.getElementById('preview') as HTMLIFrameElement | null)
        ?.contentWindow ?? undefined,
    win: window,
    schedule: scheduleTimeout,
    drafts,
  });
  const persistDraft = (key: string) => {
    const entry = drafts.entry(key)?.peek();
    if (entry?.dirty) persister.schedule(key, entry);
    else persister.remove(key);
  };
  const restoration = createDraftRestoration({
    fetchImpl: window.fetch.bind(window),
    store: drafts,
    drafts: stored,
    remove: (key) => persister.remove(key),
    changed: () => {
      shell.draftsChanged();
      workflow.changed();
    },
    conflict: (key, revision, value) => {
      session.flagRestored?.(key);
      workflow.addConflict({ key, revision, value });
    },
  });
  const workflow = createSaveWorkflow({
    fetchImpl: window.fetch.bind(window),
    store: drafts,
    restored: restoration.ready,
    renderFailed: shell.renderFailed,
    onInvalid: (errors) => shell.saveRefused(errors),
    onAccepted: (documents) => shell.saveAccepted(documents),
    ready: computed(
      () =>
        shell.view.value.frameText === undefined &&
        !shell.view.value.originOnly,
    ),
    persist: persistDraft,
    refresh: () => shell.refreshOverlay(),
    resolved: (key) => session.resolved?.(key),
    discarded: (key) => session.discarded?.(key),
  });
  const session = createDocumentSession({
    fetchImpl: window.fetch.bind(window),
    store: drafts,
    changed: () => {
      shell.draftsChanged();
      workflow.changed();
    },
    persistDraft,
    edited: (key) => shell.documentEdited(key),
    restoredChanged: (key, revision, value) =>
      workflow.addConflict({ key, revision, value }),
  });
  const services = {
    uploadImage: (file: Blob) => shell.uploadImage(file),
    listCollection: (collection: string) =>
      getCollection(window.fetch.bind(window), collection),
  };
  render(
    <App
      shell={shell}
      workflow={workflow}
      restoration={restoration}
      persistence={persister.status}
      drafts={drafts}
      session={session}
      services={services}
      strings={en}
      siteName={signal(site)}
    />,
    root,
  );
  shell.start();
  void restoration.restore();
  void workflow.refreshChanges();
}
