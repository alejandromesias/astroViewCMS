// The browser entry: builds the shell on the page's own window and mounts the App into #app. The server writes the site name
// into data-site (cms-server/src/editor/dist.ts). Excluded from mutation testing: the browser tests drive it.
import { signal } from '@preact/signals';
import { render } from 'preact';
import { createDocumentSession } from './model/document-session.ts';
import { createDraftStore } from './model/draft-store.ts';
import {
  browserStorage,
  createDraftPersister,
  readStoredDrafts,
} from './model/persist.ts';
import { createShell, scheduleTimeout } from './shell/shell.ts';
import { en } from './strings/en.ts';
import { App } from './ui/app.tsx';

const root = document.getElementById('app');
if (root) {
  const drafts = createDraftStore();
  const site = root.dataset.site ?? '';
  const storage = browserStorage();
  const persister = createDraftPersister(site, { storage });
  const stored = new Map(
    readStoredDrafts(site, storage).map((draft) => [draft.documentKey, draft]),
  );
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
  const session = createDocumentSession({
    fetchImpl: window.fetch.bind(window),
    store: drafts,
    changed: () => shell.draftsChanged(),
    storedDraft: (key) => stored.get(key),
    persistDraft: (key) => {
      const entry = drafts.entry(key)?.peek();
      if (entry?.dirty) persister.schedule(key, entry);
      else persister.remove(key);
      stored.delete(key);
    },
  });
  render(
    <App
      shell={shell}
      session={session}
      strings={en}
      siteName={signal(site)}
    />,
    root,
  );
  shell.start();
}
