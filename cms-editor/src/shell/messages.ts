// The texts of a failed render, as the bridge passes it on (`preview:error`). The bridge sends the render route's answer as
// text, a JSON body with a `message`; a 503 names the site's first error line, a 504 is a timeout. The 409 `superseded`
// answer is not a failure: the shell does not show it (WORKPLAN 3.3a). Pure.

import type { Strings } from '../strings/strings.ts';
import { firstLine } from './status-view.ts';

/** The `message` of a JSON answer body, or the body trimmed when it is not one. */
export function messageOf(body: string): string {
  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed === 'object' && parsed !== null) {
      const message = (parsed as { readonly message?: unknown }).message;
      if (typeof message === 'string') return message;
    }
  } catch {
    // Not JSON: the body itself is the message.
  }
  return body.trim();
}

/** The text the status bar shows for a failed render of `path`. */
export function renderFailureText(
  strings: Strings,
  path: string,
  status: number,
  body: string,
): string {
  if (status === 504) return strings.renderTimeout;
  const message = messageOf(body);
  if (status === 503) return strings.renderWorkerFailed(firstLine(message));
  return strings.renderFailed(path, message);
}
