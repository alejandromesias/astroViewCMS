// The postMessage protocol between an editor (parent window) and the bridge
// (preview-render-server/src/client/bridge.ts, inside the previewed page), v2
// (WORKPLAN tasks 1.6, 1.6a), and the shapes of the render route's answers.
// Any editor that speaks it can drive the preview. No dependencies.

/** Bumped when a message changes shape. Carried by `preview:ready` and
 *  `preview:draft`; the render route's answers don't carry it (the route and
 *  the bridge ship in the same bundle). */
export const PROTOCOL_VERSION = 2;

/** What a render could not show (SYSTEM-DESIGN.md D2, D3, D11). Add new
 *  values here so the render route and the editor agree on them. */
export type Limit =
  | 'mdx-body' // an MDX draft shows its saved body (D11)
  | 'schema-refinement' // a schema refinement threw instead of returning false (D3)
  | 'image-placeholder' // an empty or unresolved draft image shows the bundle's smallest image (3.4f); the render names no document
  | 'markdown-plugins' // a Markdown plugin failed; the draft rendered without plugins (D2)
  | `code-language:${string}`; // a fence in a language not highlighted until publish (D2)

/** Whether a limit is an image placeholder. */
export function isImagePlaceholderLimit(limit: string): boolean {
  return limit === 'image-placeholder';
}

/** The head data of a rendered page that the bridge patches. */
export interface RenderedHead {
  title?: string;
  meta: Array<Record<string, string>>;
}

/** An image placeholder of a render: the `src` it received (`""` for an empty image). Once per `src`, with no document: the
 *  render does not know which document an empty image belongs to (3.4f). */
export interface ImagePlaceholder {
  src: string;
}

/** 200 answer of POST /__preview/render. */
export interface RenderResponse {
  html: string;
  head: RenderedHead;
  /** Keys of the documents the page read. */
  documents: string[];
  limits: Limit[];
  /** The image placeholders of the render, once per `src`: an empty image of either kind, and an unresolved path of an
   *  `image()` field. Each limit is the bare `image-placeholder`. */
  placeholders: ImagePlaceholder[];
  renderMs: number;
}

/** Why a field failed (D3). `invalid`: the schema rejected the value.
 *  `refinement-threw`: a refinement or transform threw instead of returning
 *  false, so the schema never judged the value (the site's code is at fault). */
export type FieldErrorKind = 'invalid' | 'refinement-threw';

/** One failing field, in the 422 answers of POST /__preview/render and /__preview/validate.
 *  `kind` is optional: bundles built before it existed send none, and a missing
 *  `kind` must be read as `invalid`. */
export interface FieldError {
  key: string;
  path: (string | number)[];
  message: string;
  kind?: FieldErrorKind;
}

/** 422 answer of POST /__preview/render and /__preview/validate. */
export interface ValidationResponse {
  errors: FieldError[];
}

/** Metadata of an image that is not in the site's bundle (D12). */
export interface MediaInfo {
  url: string;
  width: number;
  height: number;
  format: string;
}

/** editor -> page: the whole overlay, on every change. */
export interface DraftMessage {
  type: 'preview:draft';
  protocol: number;
  /** Document key to its raw value; `null` means deleted in the draft. */
  documents: Record<string, unknown>;
  media: Record<string, MediaInfo>;
  /** The editor's counter for this draft (3.5d). Optional and additive: the answer to the draft echoes it. */
  draftId?: number;
}

/** page -> editor */
export type PageMessage =
  | { type: 'preview:ready'; path: string; protocol: number }
  | {
      type: 'preview:rendered';
      path: string;
      documents: string[];
      limits: Limit[];
      /** The render's image placeholders (3.5d). Optional: a bundle built before it existed sends none, and then no field is marked. */
      placeholders?: ImagePlaceholder[];
      /** The id of the draft this render answers (3.5d). Absent from a bundle built before it existed. */
      draftId?: number;
      renderMs: number;
    }
  | {
      type: 'preview:error';
      path: string;
      status: number;
      message: string;
      errors?: FieldError[];
      /** The id of the draft this failure answers (3.5d). Absent from a bundle built before it existed. */
      draftId?: number;
    };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Runtime check for what the bridge receives. Only the envelope is checked;
 *  the render route validates the documents and the media entries. */
export function isDraftMessage(data: unknown): data is DraftMessage {
  return (
    isObject(data) &&
    data.type === 'preview:draft' &&
    isObject(data.documents) &&
    isObject(data.media)
  );
}

/** Runtime check for what the editor receives from the bridge. */
export function isPageMessage(data: unknown): data is PageMessage {
  if (!isObject(data) || typeof data.path !== 'string') return false;
  switch (data.type) {
    case 'preview:ready':
      return true;
    case 'preview:rendered':
      return (
        Array.isArray(data.documents) &&
        // Each limit is a string: the editor reads them as strings, and a null one would throw in the shell.
        Array.isArray(data.limits) &&
        data.limits.every((limit) => typeof limit === 'string') &&
        // Optional and additive (no protocol bump): absent from an old bundle, and an unknown key is ignored.
        (data.placeholders === undefined ||
          (Array.isArray(data.placeholders) &&
            data.placeholders.every(
              (item) => isObject(item) && typeof item.src === 'string',
            ))) &&
        (data.draftId === undefined || typeof data.draftId === 'number') &&
        typeof data.renderMs === 'number'
      );
    case 'preview:error':
      return (
        typeof data.status === 'number' &&
        typeof data.message === 'string' &&
        (data.errors === undefined || Array.isArray(data.errors)) &&
        (data.draftId === undefined || typeof data.draftId === 'number')
      );
    default:
      return false;
  }
}

/** Why a message from the other side can't be trusted to mean what we think,
 *  or null when its version matches. A missing `protocol` counts as a
 *  mismatch: it comes from a bundle built before the field existed. The guards
 *  above accept both shapes on purpose, so a mismatch is reported rather than
 *  looking like a preview that never loads. */
export function protocolMismatch(message: {
  protocol?: unknown;
}): string | null {
  if (message.protocol === PROTOCOL_VERSION) return null;
  const theirs =
    message.protocol === undefined ? 'none' : String(message.protocol);
  return `protocol mismatch: this side speaks ${PROTOCOL_VERSION}, the other sent ${theirs}; rebuild the preview bundle or update the editor`;
}
