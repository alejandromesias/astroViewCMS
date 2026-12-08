// The preview controller (PHASE-3-DESIGN 4 and 5.4): the protocol with the bridge. It sends the overlay (`preview:draft`) after
// a 120 ms pause, and only the newest one: a change made while a send waits replaces it, so the bridge renders once for a run
// of changes (newest wins). It turns each page message into an event for the shell, and drops a message whose protocol
// does not match. The module names no DOM type: the shell checks the origin and the source, and passes `post` in.
import {
  type DraftMessage,
  type FieldError,
  isPageMessage,
  type Limit,
  type MediaInfo,
  PROTOCOL_VERSION,
  protocolMismatch,
} from 'preview-protocol';

/** The pause after the last change, before the overlay is sent. */
export const DRAFT_PAUSE_MS = 120;

/** The envelope the bridge renders with: the documents (a null value is a deletion) and the media, as the editor sends them. */
interface Envelope {
  readonly documents: Readonly<Record<string, unknown>>;
  readonly media: Readonly<Record<string, MediaInfo>>;
}

/** What a page message means for the shell. A `superseded` render is not an event: the shell never shows it. */
export type PreviewEvent =
  | { readonly kind: 'ready'; readonly path: string }
  | {
      readonly kind: 'rendered';
      readonly path: string;
      readonly documents: readonly string[];
      readonly limits: readonly Limit[];
      /** The `src` of each image placeholder of the render (`""` for an empty image). Empty for a bundle that names none (3.5d). */
      readonly placeholders: readonly string[];
      readonly renderMs: number;
    }
  | {
      readonly kind: 'failed';
      readonly path: string;
      readonly status: number;
      readonly message: string;
      /** The fields a 422 names (PHASE-3-DESIGN 5.5). Absent for any other failure. */
      readonly errors?: readonly FieldError[];
    }
  | { readonly kind: 'mismatch'; readonly path: string };

export interface PreviewControllerOptions {
  /** Posts the draft to the frame. The shell checks the origin before it posts. */
  readonly post: (message: DraftMessage) => void;
  /** Runs `run` after `ms` and returns a function that cancels it. */
  readonly schedule: (run: () => void, ms: number) => () => void;
  /** The pause before a send. Defaults to DRAFT_PAUSE_MS. */
  readonly pauseMs?: number;
}

export interface PreviewController {
  /** Sets the envelope to send. The send waits for the pause; a newer envelope replaces this one. */
  setEnvelope(envelope: Envelope): void;
  /** Reads one message from the frame. Returns its event, or undefined for a message that is not the protocol's. */
  handle(data: unknown): PreviewEvent | undefined;
}

export function createPreviewController(
  options: PreviewControllerOptions,
): PreviewController {
  const { post, schedule, pauseMs = DRAFT_PAUSE_MS } = options;
  let envelope: Envelope = { documents: {}, media: {} };
  let cancelSend: (() => void) | undefined;
  /** Set by a page whose protocol does not match: nothing is sent to it. */
  let mismatched = false;

  function send(): void {
    cancelSend = undefined;
    if (mismatched) return;
    post({
      type: 'preview:draft',
      protocol: PROTOCOL_VERSION,
      documents: { ...envelope.documents },
      media: { ...envelope.media },
    });
  }

  function sendLater(): void {
    cancelSend?.();
    cancelSend = schedule(send, pauseMs);
  }

  return {
    setEnvelope(next) {
      envelope = { documents: { ...next.documents }, media: { ...next.media } };
      sendLater();
    },
    handle(data) {
      if (!isPageMessage(data)) return undefined;
      if (data.type === 'preview:ready') {
        const mismatch = protocolMismatch(data);
        mismatched = mismatch !== null;
        if (mismatch !== null) return { kind: 'mismatch', path: data.path };
        // The page (re)loaded: it gets the overlay again, so its first render learns its documents.
        sendLater();
        return { kind: 'ready', path: data.path };
      }
      if (data.type === 'preview:rendered') {
        return {
          kind: 'rendered',
          path: data.path,
          documents: data.documents.filter(
            (key): key is string => typeof key === 'string',
          ),
          limits: data.limits,
          placeholders: (data.placeholders ?? []).map((item) => item.src),
          renderMs: data.renderMs,
        };
      }
      return {
        kind: 'failed',
        path: data.path,
        status: data.status,
        message: data.message,
        ...(data.errors === undefined ? {} : { errors: data.errors }),
      };
    },
  };
}
