// The editor's root view (PHASE-3-DESIGN 4): the side panel with the documents of the page, the frame with the site, the form
// of the open document, and the status bar. On an origin other than origins.cms it shows its one message and nothing else.
// It holds no text of its own: each text is a key of `strings`.
import type { ReadonlySignal } from '@preact/signals';
import { changeMessage } from '../api/messages.ts';
import type { DocumentSession } from '../model/document-session.ts';
import type { SaveWorkflow } from '../model/save-workflow.ts';
import type { Shell } from '../shell/shell.ts';
import type { Strings } from '../strings/strings.ts';
import { DocumentForm } from './document-form.tsx';
import { Frame } from './frame.tsx';
import { SidePanel } from './side-panel.tsx';
import { StatusBar } from './status-bar.tsx';

export interface AppProps {
  readonly shell: Shell;
  readonly session: DocumentSession;
  readonly strings: Strings;
  readonly siteName: ReadonlySignal<string>;
  readonly workflow?: SaveWorkflow;
}

export function App({ shell, session, strings, siteName, workflow }: AppProps) {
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
      {workflow !== undefined && (
        <section aria-label={strings.savePublishLabel}>
          <button
            type="button"
            disabled={!workflow.canSave.value}
            onClick={() => void workflow.save()}
          >
            {strings.save}
          </button>
          <button
            type="button"
            disabled={workflow.busy.value}
            onClick={() => void workflow.publish()}
          >
            {strings.publish}
          </button>
          {workflow.messages.value.map((message, index) => (
            <p
              key={`${index}:${message.text}`}
              role={message.level === 'error' ? 'alert' : 'status'}
            >
              {message.text}
            </p>
          ))}
          <h2>{strings.changesetHeading}</h2>
          <ul>
            {workflow.changes.value.map((change) => (
              <li key={change.key}>{changeMessage(change)}</li>
            ))}
          </ul>
          {workflow.conflicts.value.map((conflict) => (
            <div key={conflict.key}>
              <p>
                {conflict.key}: {strings.draftChanged}
              </p>
              <button
                type="button"
                disabled={workflow.busy.value}
                onClick={() => void workflow.resolve(conflict.key, 'keep')}
              >
                {strings.keepMine}
              </button>
              <button
                type="button"
                disabled={workflow.busy.value}
                onClick={() => void workflow.resolve(conflict.key, 'discard')}
              >
                {strings.discardMine}
              </button>
            </div>
          ))}
        </section>
      )}
      <SidePanel
        documents={view.documents}
        strings={strings}
        onOpen={(key) => void session.open(key)}
      />
      <Frame view={view} shell={shell} strings={strings} />
      <DocumentForm
        session={session}
        errors={view.draftErrors}
        previewOrigin={originOf(view.frameSrc)}
        strings={strings}
      />
      <StatusBar view={view} />
    </main>
  );
}

/** The origin of the frame's URL, which is the preview's. Undefined before the URL is known, or when it is not a URL. */
function originOf(url: string | undefined): string | undefined {
  if (url === undefined) return undefined;
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
}
