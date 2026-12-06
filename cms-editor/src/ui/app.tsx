// The editor's root view (PHASE-3-DESIGN 4): the side panel with the documents of the page, the frame with the site, and the status
// bar. On an origin other than origins.cms it shows its one message and nothing else. It holds no text of its own: each
// text is a key of `strings`.
import type { ReadonlySignal } from '@preact/signals';
import type { Shell } from '../shell/shell.ts';
import type { Strings } from '../strings/strings.ts';
import { Frame } from './frame.tsx';
import { SidePanel } from './side-panel.tsx';
import { StatusBar } from './status-bar.tsx';

export interface AppProps {
  readonly shell: Shell;
  readonly strings: Strings;
  readonly siteName: ReadonlySignal<string>;
}

export function App({ shell, strings, siteName }: AppProps) {
  const view = shell.view.value;
  if (view.originOnly)
    return (
      <main>
        <p role="alert">{strings.notCmsOrigin}</p>
      </main>
    );
  return (
    <main>
      <h1>{strings.appTitle}</h1>
      <p data-testid="site-name">{siteName}</p>
      <SidePanel documents={view.documents} strings={strings} />
      <Frame view={view} shell={shell} strings={strings} />
      <StatusBar view={view} />
    </main>
  );
}
