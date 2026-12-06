// The browser entry: mounts the App into #app. The server writes the site name into data-site (cms-server/src/editor/dist.ts).
import { signal } from '@preact/signals';
import { render } from 'preact';
import { App } from './ui/app.tsx';

const root = document.getElementById('app');
if (root) render(<App siteName={signal(root.dataset.site ?? '')} />, root);
