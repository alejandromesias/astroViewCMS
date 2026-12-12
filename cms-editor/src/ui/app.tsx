// The editor's root view (PHASE-3-DESIGN 4): the side panel with the documents of the page, the frame with the site, the form
// of the open document, and the status bar. On an origin other than origins.cms it shows its one message and nothing else.
// It holds no text of its own: each text is a key of `strings`.
import type { ReadonlySignal } from '@preact/signals';
import { changeMessage } from '../api/messages.ts';
import type { DocumentSession } from '../model/document-session.ts';
import type { DraftStore } from '../model/draft-store.ts';
import type { DraftPersister } from '../model/persist.ts';
import type { DraftRestoration } from '../model/restore-drafts.ts';
import type { SaveWorkflow } from '../model/save-workflow.ts';
import type { Shell } from '../shell/shell.ts';
import type { Strings } from '../strings/strings.ts';
import { DocumentForm } from './document-form.tsx';
import type { FieldServices } from './fields/field-props.ts';
import { Frame } from './frame.tsx';
import { SidePanel } from './side-panel.tsx';
import { StatusBar } from './status-bar.tsx';

export interface AppProps {
  readonly shell: Shell;
  readonly session: DocumentSession;
  /** The requests the form's widgets make (WORKPLAN 3.4d). */
  readonly services: FieldServices;
  readonly strings: Strings;
  readonly siteName: ReadonlySignal<string>;
  readonly workflow?: SaveWorkflow;
  readonly restoration?: DraftRestoration;
  readonly persistence?: DraftPersister['status'];
  /** The drafts of the documents: the side panel lists the dirty ones even when the render failed (3.5h). */
  readonly drafts?: Pick<DraftStore, 'dirtyKeysChanged' | 'discard'>;
}

export function App({
  shell,
  session,
  services,
  strings,
  siteName,
  workflow,
  restoration,
  persistence,
  drafts,
}: AppProps) {
  const view = shell.view.value;
  if (view.originOnly)
    return (
      <main>
        <p role="alert">{strings.notCmsOrigin}</p>
      </main>
    );
  return (
    <main>
      <div className="editor-pane">
        <h1>{strings.appTitle}</h1>
        <p data-testid="site-name">{siteName}</p>
        {persistence !== undefined && persistence.value !== 'kept' && (
          <p role="alert">{strings.draftsNotKept}</p>
        )}
        {restoration !== undefined && restoration.errors.value.length > 0 && (
          <section>
            {restoration.errors.value.map((message, index) => (
              <p role="alert" key={`${index}:${message.text}`}>
                {message.field}: {message.text}
              </p>
            ))}
            <button
              type="button"
              disabled={restoration.pending.value}
              onClick={() => void restoration.restore()}
            >
              {strings.retryDrafts}
            </button>
          </section>
        )}
        {restoration !== undefined && restoration.missing.value.length > 0 && (
          <section>
            <h2>{strings.missingDrafts}</h2>
            {restoration.missing.value.map((draft) => (
              <div key={draft.documentKey}>
                <p>{draft.documentKey}</p>
                <textarea
                  readOnly
                  value={JSON.stringify(draft.value, null, 2)}
                  aria-label={draft.documentKey}
                />
                <button
                  type="button"
                  onClick={() =>
                    void navigator.clipboard?.writeText(
                      JSON.stringify(draft.value, null, 2),
                    )
                  }
                >
                  {strings.copyDraft}
                </button>
                <button
                  type="button"
                  onClick={() => restoration.discard(draft.documentKey)}
                >
                  {strings.discardDraft}
                </button>
              </div>
            ))}
          </section>
        )}
        {workflow !== undefined && (
          <section aria-label={strings.savePublishLabel}>
            <div className="save-actions">
              <button
                type="button"
                disabled={!workflow.canSave.value}
                onClick={() => void workflow.save()}
              >
                {strings.save}
              </button>
              <button
                type="button"
                disabled={!workflow.canPublish.value}
                onClick={() => void workflow.publish()}
              >
                {strings.publish}
              </button>
            </div>
            {workflow.messages.value.map((message, index) => (
              <p
                key={`${index}:${message.text}`}
                role={message.level === 'error' ? 'alert' : 'status'}
              >
                {message.field === undefined
                  ? message.text
                  : `${message.field}: ${message.text}`}
              </p>
            ))}
            <h2>{strings.changesetHeading}</h2>
            <ul>
              {workflow.changes.value.map((change) => (
                <li key={change.key}>
                  {changeMessage(change, strings.changeStates)}
                </li>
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
          dirtyDocuments={drafts?.dirtyKeysChanged().value ?? []}
          strings={strings}
          onOpen={(key) => {
            if (restoration === undefined || restoration.ready.value) {
              shell.noteOpened(key);
              void session.open(key);
            }
          }}
          onDiscardDraft={(key) => {
            if (workflow?.busy.peek()) return;
            // A conflicted draft is discarded by the save workflow, which also clears its conflict (3.5a).
            if (workflow?.conflicts.peek().some((item) => item.key === key)) {
              // The workflow drops the conflict only when the discard succeeds; its Save marks go only then (3.5h).
              void workflow.resolve(key, 'discard').then(() => {
                if (!workflow.conflicts.peek().some((item) => item.key === key))
                  shell.draftDiscarded(key);
              });
              return;
            }
            // Writes made for the open document before this discard, such as an upload in flight, are dropped (Codex P2, 3.5h).
            session.discarded?.(key);
            drafts?.discard(key);
            restoration?.discard(key);
            session.resolved?.(key);
            shell.draftsChanged();
            shell.draftDiscarded(key);
            workflow?.changed();
          }}
        />
        <DocumentForm
          session={session}
          errors={view.draftErrors}
          images={shell.imageState.value}
          previewOrigin={originOf(view.frameSrc)}
          services={services}
          strings={strings}
        />
      </div>
      <Frame view={view} shell={shell} strings={strings} />
      <StatusBar
        view={view}
        reportProblem={strings.reportProblem}
        reportProblemHint={strings.reportProblemHint}
      />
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
