// The shell (PHASE-3-DESIGN 4, 5.6, 9.4 and 9.5): the one place that decides what the editor shows. It polls GET /api/status
// and opens the frame only when the preview node is `ready` (the answer to 2.15d's 401 on the first load: the frame never
// asks for a page the node cannot serve). It asks for the preview URL just before it loads the frame (a token lives 60 s),
// reads the bridge's messages from the frame's own origin, and runs the 5 s check of 9.4. The view is a signal; the
// components only render it. The DOM is passed in: `frameWindow` and `win` are the frame's window and the page's messages.
import { computed, type ReadonlySignal, signal } from '@preact/signals';
import type { MediaBody, OverlayBody, StatusAnswerBody } from 'cms-contract';
import { type FieldError, isImagePlaceholderLimit } from 'preview-protocol';
import {
  type ApiResult,
  type FetchLike,
  getOverlay,
  getPreviewUrl,
  uploadMedia,
} from '../api/api.ts';
import { startStatusPolling } from '../api/status.ts';
import type { DraftStore } from '../model/draft-store.ts';
import { type ImageState, NO_IMAGE_STATE } from '../model/image-marks.ts';
import { mergeOverlay } from '../model/overlay.ts';
import { createAnswerWatch } from '../preview/answer-watch.ts';
import {
  createPreviewController,
  type PreviewEvent,
} from '../preview/controller.ts';
import type { Strings } from '../strings/strings.ts';
import { renderFailureText } from './messages.ts';
import { nodeTextOf, type StatusView, statusViewOf } from './status-view.ts';

/** A line of the status bar's message: the last thing that happened. */
export interface ShellMessage {
  readonly level: 'ok' | 'error';
  readonly text: string;
}

/** Everything the components show. A new object replaces the old one on each change. */
export interface ShellView {
  /** True on an origin other than origins.cms: the shell shows its one message and nothing else. */
  readonly originOnly: boolean;
  /** The URL of the frame, or undefined until the node is ready and the URL is asked for. */
  readonly frameSrc: string | undefined;
  /** Why the frame is not loaded (the node's state), or undefined when it is ready. */
  readonly frameText: string | undefined;
  /** True after the frame's first load found no `preview:ready` within 5 s (9.4). */
  readonly unanswered: boolean;
  /** The page the frame showed last, from its `preview:ready`. */
  readonly path: string | undefined;
  /** The documents the last render of the page read, in the order it read them. */
  readonly documents: readonly string[];
  /** True after a render refused a draft (422): the frame shows the last valid version until a render succeeds (5.5). */
  readonly lastValid: boolean;
  /** The fields the last refused draft names. Empty once a render succeeds. */
  readonly draftErrors: readonly FieldError[];
  /** The status bar's text while the last render showed a placeholder for an empty or unresolved image (3.4f), else undefined. */
  readonly placeholder: string | undefined;
  readonly status: StatusView | undefined;
  readonly message: ShellMessage | undefined;
}

/** The part of a window the shell posts to. */
interface PostTarget {
  postMessage(message: unknown, targetOrigin: string): void;
}

/** The part of a window the shell listens to: the page's messages. */
interface MessageSource {
  addEventListener(
    type: 'message',
    listener: (event: {
      readonly source: unknown;
      readonly origin: string;
      readonly data: unknown;
    }) => void,
  ): void;
  removeEventListener(
    type: 'message',
    listener: (event: {
      readonly source: unknown;
      readonly origin: string;
      readonly data: unknown;
    }) => void,
  ): void;
}

export interface ShellDeps {
  readonly fetchImpl: FetchLike;
  readonly strings: Strings;
  /** The time zone of the sync time. Undefined: the browser's. */
  readonly timeZone?: string;
  /** The frame's window, or undefined while there is no frame. */
  readonly frameWindow: () => PostTarget | undefined;
  readonly win: MessageSource;
  /** Runs `run` after `ms` and returns a function that cancels it. */
  readonly schedule: (run: () => void, ms: number) => () => void;
  /** The drafts that go to the preview on top of the overlay. Undefined: none. */
  readonly drafts?: Pick<DraftStore, 'entries'>;
}

/** The drafts of a shell without any: no entry, so the overlay goes unchanged. */
const NO_DRAFTS: Pick<DraftStore, 'entries'> = {
  entries: () => new Map(),
};

export interface Shell {
  readonly view: ReadonlySignal<ShellView>;
  /** The image state of the page the frame is on: its newest render's placeholders, or its render failure (3.5d). */
  readonly imageState: ReadonlySignal<ImageState>;
  /** The documents Save refuses while the page's newest answer is a render failure (3.5d). */
  readonly renderFailed: ReadonlySignal<readonly string[]>;
  /** The save's 422 names fields: they are marked on the form, as a refused draft's are (5.5). */
  saveRefused(errors: readonly FieldError[]): void;
  /** A Save was accepted for these documents: their refusal, if any, is gone (3.5d). */
  saveAccepted(documents: readonly string[]): void;
  /** A field of this document was edited: its Save refusal stands no longer, until it is saved again (3.5d). */
  documentEdited(key: string): void;
  /** A draft of this document was discarded: its Save refusal, if any, goes with the edit it refused (3.5h). */
  draftDiscarded(key: string): void;
  /** A document was opened from the page's side panel. A later render error refuses it, when it is dirty (3.5d). */
  noteOpened(key: string): void;
  /** Uploads an image, and registers it with the preview before the caller writes its URL into a draft (3.4d). */
  uploadImage(file: Blob): Promise<ApiResult<MediaBody>>;
  /** Starts the reads and the listener. Returns the function that stops them. */
  start(): () => void;
  /** The frame's `load` event. */
  frameLoaded(): void;
  /** A draft changed: the new drafts go to the frame, on top of the overlay the shell last read. */
  draftsChanged(): void;
  refreshOverlay(): Promise<void>;
  /** The Reload preview button: asks for a new URL and loads the frame again, when the node is ready. */
  reload(): void;
}

/** The real timer: `setTimeout`, cancelled with `clearTimeout`. */
export function scheduleTimeout(run: () => void, ms: number): () => void {
  const handle = setTimeout(run, ms);
  return () => clearTimeout(handle);
}

export function createShell(deps: ShellDeps): Shell {
  const { fetchImpl, strings, timeZone, frameWindow, win, schedule } = deps;
  const drafts = deps.drafts ?? NO_DRAFTS;
  const initial: ShellView = {
    originOnly: false,
    frameSrc: undefined,
    frameText: strings.frameWaiting,
    unanswered: false,
    path: undefined,
    documents: [],
    lastValid: false,
    draftErrors: [],
    placeholder: undefined,
    status: undefined,
    message: undefined,
  };
  const view = signal<ShellView>(initial);
  /** The image state of the page the frame is on, from its newest answer (3.5d). */
  const imageState = signal<ImageState>(NO_IMAGE_STATE);
  /** The documents the page's newest render read, and the ones opened from its side panel: what its render failure refuses. */
  let readsOfPage: readonly string[] = [];
  const openedFromPage = new Set<string>();
  const failedDocumentsOfPage = (): readonly string[] => [
    ...new Set([...readsOfPage, ...openedFromPage]),
  ];
  const renderFailed = computed(() =>
    imageState.value.kind === 'error' ? imageState.value.documents : [],
  );
  const update = (patch: Partial<ShellView>): void => {
    view.value = { ...view.value, ...patch };
  };
  /** The field errors of the page's newest render that refused its draft (422). A clean render clears them. */
  let renderErrors: readonly FieldError[] = [];
  /** The field errors of each document a Save refused (3.5d). They stay until that document is edited or saved again. */
  const saveErrors = new Map<string, readonly FieldError[]>();
  /** The field errors the form marks: the render's refusal and every Save refusal that stands. */
  const errorsShown = (): readonly FieldError[] => [
    ...renderErrors,
    ...[...saveErrors.values()].flat(),
  ];

  /** The origin the frame's messages come from: the one the preview URL named. */
  let previewOrigin: string | undefined;
  /** The page the frame is on or was asked for; a reload asks for it again. */
  let path = '/';
  /** True while the node is ready. The frame loads at the step to ready, and again after each one. */
  let nodeReady = false;
  /** True once the frame was asked for a URL in this ready period, so a status read does not ask again. */
  let frameAsked = false;
  /** True from the frame's navigation to its first `preview:ready` of that navigation. */
  let answered = false;
  /** True from a navigation to its `load` event: only that load starts the 5 s check. */
  let awaitingLoad = false;
  /** The overlay the shell last read; the drafts go on top of it. Undefined until the first read. */
  let overlayBody: OverlayBody | undefined;
  /** The images uploaded in this session, by their staging URL: the overlay's media map, which the preview reads (3.4d). */
  const stagedMedia = new Map<string, OverlayBody['media'][string]>();

  const watch = createAnswerWatch({
    schedule,
    onUnanswered: () => update({ unanswered: true }),
  });

  const controller = createPreviewController({
    post(message) {
      const target = frameWindow();
      if (target !== undefined && previewOrigin !== undefined)
        target.postMessage(message, previewOrigin);
    },
    schedule,
  });

  /** Puts a bridge event on the view. A `superseded` render (409) is not shown: a newer render took its place. */
  function react(event: PreviewEvent): void {
    switch (event.kind) {
      case 'ready':
        answered = true;
        watch.answered();
        // A ready for the page the frame is on keeps its render failure and documents until its new answer arrives (3.5d);
        // a ready for another page starts it fresh.
        if (event.path !== path) {
          readsOfPage = [];
          openedFromPage.clear();
          imageState.value = NO_IMAGE_STATE;
        }
        // The page the user navigated to inside the frame: a reload asks for this one.
        path = event.path;
        // Each page answers the overlay again (PHASE-3-DESIGN 5.4 and the page flow): fetch it fresh, not the cached copy.
        void refreshOverlay();
        update({
          path: event.path,
          unanswered: false,
          message: { level: 'ok', text: strings.pageReady(event.path) },
        });
        return;
      case 'mismatch':
        answered = true;
        watch.answered();
        update({ message: { level: 'error', text: strings.previewMismatch } });
        return;
      case 'rendered':
        // Only the newest draft's answer is the preview's state; an older one only updates the document list (3.5d).
        if (!event.current) {
          update({ documents: event.documents });
          return;
        }
        readsOfPage = event.documents;
        renderErrors = [];
        imageState.value = event.limits.some(isImagePlaceholderLimit)
          ? {
              kind: 'placeholder',
              documents: event.documents,
              srcs: event.placeholders,
            }
          : NO_IMAGE_STATE;
        update({
          documents: event.documents,
          lastValid: false,
          draftErrors: errorsShown(),
          placeholder: event.limits.some(isImagePlaceholderLimit)
            ? strings.imagePlaceholder
            : undefined,
          message: {
            level: 'ok',
            text: strings.rendered(event.path, event.renderMs),
          },
        });
        return;
      case 'failed':
        if (event.status === 409 || !event.current) return;
        // A render failure (not a refused draft, 422) refuses the page's documents until its newest answer renders (3.5d).
        imageState.value =
          event.status === 422
            ? NO_IMAGE_STATE
            : { kind: 'error', documents: failedDocumentsOfPage(), srcs: [] };
        if (event.status === 422) renderErrors = event.errors ?? [];
        update({
          // A refused draft: the frame keeps the last valid version, and the form marks the fields it names (5.5).
          ...(event.status === 422
            ? { lastValid: true, draftErrors: errorsShown() }
            : {}),
          message: {
            level: 'error',
            text: renderFailureText(
              strings,
              event.path,
              event.status,
              event.message,
            ),
          },
        });
    }
  }

  function onMessage(event: {
    readonly source: unknown;
    readonly origin: string;
    readonly data: unknown;
  }): void {
    const target = frameWindow();
    if (
      previewOrigin === undefined ||
      target === undefined ||
      event.source !== target ||
      event.origin !== previewOrigin
    )
      return;
    const found = controller.handle(event.data);
    if (found !== undefined) react(found);
  }

  /** Sends the overlay the shell last read, with the drafts and the uploads on top, to the controller (5.4). Nothing is sent before a read. */
  function sendDrafts(): void {
    if (overlayBody !== undefined)
      controller.setEnvelope(
        mergeOverlay(
          overlayBody,
          drafts.entries(),
          Object.fromEntries(stagedMedia),
        ),
      );
  }

  /** Uploads an image (`POST /api/media`). The staged image is registered with the preview here, before the caller writes its URL
   *  into a draft: the preview resolves a draft's image from the overlay's media map, so the draft's preview shows it (3.4d). */
  async function uploadImage(file: Blob): Promise<ApiResult<MediaBody>> {
    const answer = await uploadMedia(fetchImpl, file);
    if (answer.ok) {
      const { url, width, height, format } = answer.body;
      stagedMedia.set(url, { url, width, height, format });
    }
    return answer;
  }

  /** Fetches the overlay and hands it to the controller, which sends it to the frame. A failure shows its message. */
  async function refreshOverlay(): Promise<void> {
    const overlay = await getOverlay(fetchImpl);
    if (overlay.ok) {
      overlayBody = overlay.body;
      sendDrafts();
    } else
      update({
        message: {
          level: 'error',
          text: strings.requestFailed(overlay.failure.text),
        },
      });
  }

  /** Asks for the overlay and a fresh URL, then points the frame at it. A refusal for another origin shows its one message. Returns false when the URL was not given. */
  async function openPreview(): Promise<boolean> {
    await refreshOverlay();
    const answer = await getPreviewUrl(fetchImpl, path);
    if (!answer.ok) {
      if (answer.failure.code === 'cross-origin') {
        update({ originOnly: true, frameSrc: undefined, frameText: undefined });
        return true;
      }
      update({
        message: {
          level: 'error',
          text: strings.requestFailed(answer.failure.text),
        },
      });
      return false;
    }
    previewOrigin = answer.body.origin;
    answered = false;
    awaitingLoad = true;
    watch.answered();
    update({ unanswered: false, frameSrc: answer.body.url });
    return true;
  }

  function onStatusBody(body: StatusAnswerBody): void {
    if (view.value.originOnly) return;
    const node = body.node;
    nodeReady = node?.state === 'ready';
    update({
      status: statusViewOf(body, strings, timeZone),
      frameText: nodeReady ? undefined : nodeTextOf(strings, node),
    });
    if (!nodeReady) {
      frameAsked = false;
      return;
    }
    if (frameAsked) return;
    frameAsked = true;
    void openPreview().then((given) => {
      if (!given) frameAsked = false;
    });
  }

  return {
    view,
    imageState,
    renderFailed,
    noteOpened(key) {
      openedFromPage.add(key);
      const state = imageState.peek();
      if (state.kind === 'error' && !state.documents.includes(key))
        imageState.value = { ...state, documents: [...state.documents, key] };
    },
    saveRefused(errors) {
      for (const key of new Set(errors.map((error) => error.key)))
        saveErrors.set(
          key,
          errors.filter((error) => error.key === key),
        );
      update({ draftErrors: errorsShown() });
    },
    saveAccepted(documents) {
      for (const key of documents) saveErrors.delete(key);
      update({ draftErrors: errorsShown() });
    },
    documentEdited(key) {
      if (saveErrors.delete(key)) update({ draftErrors: errorsShown() });
    },
    draftDiscarded(key) {
      if (saveErrors.delete(key)) update({ draftErrors: errorsShown() });
    },
    start() {
      win.addEventListener('message', onMessage);
      const stopPoll = startStatusPolling({
        fetchImpl,
        schedule,
        onBody: onStatusBody,
      });
      return () => {
        stopPoll();
        watch.answered();
        win.removeEventListener('message', onMessage);
      };
    },
    frameLoaded() {
      if (!awaitingLoad) return;
      awaitingLoad = false;
      if (!answered) watch.arm();
    },
    draftsChanged() {
      sendDrafts();
    },
    refreshOverlay,
    uploadImage,
    reload() {
      if (!nodeReady || view.value.originOnly) return;
      void openPreview();
    },
  };
}
