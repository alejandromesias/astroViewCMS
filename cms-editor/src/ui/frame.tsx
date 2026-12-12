// The preview frame (PHASE-3-DESIGN 9.4): the site, in an iframe on the preview origin. Until the node is ready the frame
// shows why it is not loaded. The 9.4 message and the Reload preview button stay under it.
import type { Shell, ShellView } from '../shell/shell.ts';
import type { Strings } from '../strings/strings.ts';

export interface FrameProps {
  readonly view: ShellView;
  readonly shell: Shell;
  readonly strings: Strings;
}

export function Frame({ view, shell, strings }: FrameProps) {
  return (
    <section aria-label={strings.previewTitle} className="preview-pane">
      {/* The reload and the messages sit above the site, where they are seen without scrolling past it. */}
      <div className="preview-tools">
        {view.frameText !== undefined && <p role="status">{view.frameText}</p>}
        {view.unanswered && <p role="alert">{strings.previewUnanswered}</p>}
        {view.lastValid && <p role="status">{strings.lastValidVersion}</p>}
        <button type="button" onClick={() => shell.reload()}>
          {strings.reloadPreview}
        </button>
      </div>
      <iframe
        id="preview"
        title={strings.previewTitle}
        src={view.frameSrc}
        onLoad={() => shell.frameLoaded()}
      />
    </section>
  );
}
