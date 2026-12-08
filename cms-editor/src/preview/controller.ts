// The preview controller (PHASE-3-DESIGN 4 and 5.4): the protocol with the bridge. It sends the overlay (`preview:draft`) after
// a 120 ms pause, and only the newest one: a change made while a send waits replaces it, so the bridge renders once for a run
// of changes (newest wins). One draft is in flight at a time: a change made meanwhile is sent when its answer comes, so an
// answer always belongs to its draft, and `settled` resolves once the latest envelope is answered (3.5d). It turns each page message into an event for the shell, and drops a message whose protocol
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
/** How long a draft may wait for its answer. The render route answers within its own timeouts (10 s render, 30 s step), so a
 *  later answer does not come: after this bound the draft is silent and its documents stay unverified (3.5d). */
const ANSWER_BOUND_MS = 60_000;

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
  /** The bound on a draft's answer. Defaults to ANSWER_BOUND_MS. */
  readonly answerBoundMs?: number;
  /** Called when the draft in flight gets no answer within the bound (3.5d). */
  readonly onSilent?: () => void;
}

export interface PreviewController {
  /** Sets the envelope to send. The send waits for the pause; a newer envelope replaces this one. */
  setEnvelope(envelope: Envelope): void;
  /** Resolves when the page has answered the latest envelope: nothing is in flight, waiting or scheduled (3.5d). */
  settled(): Promise<void>;
  /** Reads one message from the frame. Returns its event, or undefined for a message that is not the protocol's. */
  handle(data: unknown): PreviewEvent | undefined;
}

export function createPreviewController(
  options: PreviewControllerOptions,
): PreviewController {
  const {
    post,
    schedule,
    pauseMs = DRAFT_PAUSE_MS,
    answerBoundMs = ANSWER_BOUND_MS,
    onSilent,
  } = options;
  let envelope: Envelope = { documents: {}, media: {} };
  let cancelSend: (() => void) | undefined;
  /** The bound on the answer of the draft in flight: when it elapses with no answer, the draft is silent (3.5d). */
  let cancelBound: (() => void) | undefined;
  /** Set by a page whose protocol does not match: nothing is sent to it. */
  let mismatched = false;
  /** A draft is sent and its answer has not come. Only one is in flight, so an answer belongs to the draft it answers (3.5d). */
  let inFlight = false;
  /** The envelope changed while a draft was in flight: it is sent when that answer comes. */
  let waiting = false;
  /** The `settled` calls that wait for the page to answer the latest envelope. */
  let settledWaiters: (() => void)[] = [];

  /** Nothing is in flight, waiting or scheduled, or the page speaks another protocol and gets no draft at all. */
  function isSettled(): boolean {
    return mismatched || (!inFlight && !waiting && cancelSend === undefined);
  }

  function wakeAll(): void {
    const waiters = settledWaiters;
    settledWaiters = [];
    for (const wake of waiters) wake();
  }

  function wakeIfSettled(): void {
    if (isSettled()) wakeAll();
  }

  function cancelAnswerBound(): void {
    cancelBound?.();
    cancelBound = undefined;
  }

  /** The draft in flight got no answer within the bound: it is silent. Its documents stay unverified (the shell says so); a
   *  change made later, or a ready, sends the draft again. The settled calls wake now, so Save does not wait for a resend. */
  function silent(): void {
    cancelBound = undefined;
    if (!inFlight) return;
    inFlight = false;
    onSilent?.();
    if (waiting) {
      waiting = false;
      sendLater();
    }
    wakeAll();
  }

  function send(): void {
    cancelSend = undefined;
    if (mismatched) {
      wakeIfSettled();
      return;
    }
    if (inFlight) {
      waiting = true;
      return;
    }
    inFlight = true;
    waiting = false;
    cancelAnswerBound();
    cancelBound = schedule(silent, answerBoundMs);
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

  /** The page answered the draft in flight: a change that waited is sent after the pause, and the settled calls may wake. */
  function answered(): void {
    cancelAnswerBound();
    inFlight = false;
    if (waiting) {
      waiting = false;
      sendLater();
    }
    wakeIfSettled();
  }

  return {
    setEnvelope(next) {
      envelope = { documents: { ...next.documents }, media: { ...next.media } };
      if (inFlight) waiting = true;
      else sendLater();
    },
    settled() {
      if (isSettled()) return Promise.resolve();
      return new Promise<void>((wake) => {
        settledWaiters.push(wake);
      });
    },
    handle(data) {
      if (!isPageMessage(data)) return undefined;
      if (data.type === 'preview:ready') {
        const mismatch = protocolMismatch(data);
        mismatched = mismatch !== null;
        // A page that (re)loaded answers no draft of the old one: nothing is in flight to it.
        inFlight = false;
        cancelAnswerBound();
        if (mismatch !== null) {
          wakeIfSettled();
          return { kind: 'mismatch', path: data.path };
        }
        // The page (re)loaded: it gets the overlay again, so its first render learns its documents.
        sendLater();
        return { kind: 'ready', path: data.path };
      }
      if (data.type === 'preview:rendered') {
        answered();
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
      answered();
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
