// The status bar (PHASE-3-DESIGN 4): the saved changes, the build with its first error line, the sync, the render mode, and
// the last message. Each part is a text from the status view, and a part the server did not report is left out.
import type { ShellMessage, ShellView } from '../shell/shell.ts';

export interface StatusBarProps {
  readonly view: ShellView;
}

function shownMessage(message: ShellMessage) {
  return <p data-level={message.level}>{message.text}</p>;
}

export function StatusBar({ view }: StatusBarProps) {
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
    </footer>
  );
}
