// The browser entry: builds the shell on the page's own window and mounts the App into #app. The server writes the site name
// into data-site (cms-server/src/editor/dist.ts). Excluded from mutation testing: the browser tests drive it.
import { signal } from '@preact/signals';
import { render } from 'preact';
import { createShell, scheduleTimeout } from './shell/shell.ts';
import { en } from './strings/en.ts';
import { App } from './ui/app.tsx';

const root = document.getElementById('app');
if (root) {
  const shell = createShell({
    fetchImpl: window.fetch.bind(window),
    strings: en,
    frameWindow: () =>
      (document.getElementById('preview') as HTMLIFrameElement | null)
        ?.contentWindow ?? undefined,
    win: window,
    schedule: scheduleTimeout,
  });
  render(
    <App
      shell={shell}
      strings={en}
      siteName={signal(root.dataset.site ?? '')}
    />,
    root,
  );
  shell.start();
}
