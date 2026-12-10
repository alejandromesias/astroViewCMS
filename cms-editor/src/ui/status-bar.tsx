// The status bar (PHASE-3-DESIGN 4): the saved changes, the build with its first error line, the sync, the render mode, and
// the last message. Each part is a text from the status view, and a part the server did not report is left out.
import type { ShellMessage, ShellView } from '../shell/shell.ts';

/** The route that answers the diagnostics file (cms-server, 3.3b) and the name the browser saves it under (3.8b). */
export const DIAGNOSTICS_PATH = '/api/diagnostics';
export const DIAGNOSTICS_FILE = 'avc-diagnostics.json';

export interface StatusBarProps {
  readonly view: ShellView;
  /** The link's text and the line under it (strings.reportProblem, strings.reportProblemHint). */
  readonly reportProblem: string;
  readonly reportProblemHint: string;
}

function shownMessage(message: ShellMessage) {
  return <p data-level={message.level}>{message.text}</p>;
}

export function StatusBar({
  view,
  reportProblem,
  reportProblemHint,
}: StatusBarProps) {
  const { status, message } = view;
  const parts = [
    status?.saved,
    status?.build,
    status?.sync,
    status?.isolation,
    view.placeholder,
  ].filter((text): text is string => text !== undefined);
  return (
    <footer>
      <ul>
        {parts.map((text) => (
          <li key={text}>{text}</li>
        ))}
      </ul>
      {message !== undefined && shownMessage(message)}
      <div>
        <a href={DIAGNOSTICS_PATH} download={DIAGNOSTICS_FILE}>
          {reportProblem}
        </a>{' '}
        <span>{reportProblemHint}</span>
      </div>
    </footer>
  );
}
