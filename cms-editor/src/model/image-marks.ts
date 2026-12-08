// What the page's last render says about its images (3.5d): the documents Save refuses, and the fields the form marks as
// "image missing, placeholder shown". The render names no document or field for a placeholder, so the editor decides here:
// a field is marked only when its value is a placeholder's `src` exactly, or when it is empty and the render used an empty
// `src`, and only for an image field (kind `image`, or a public-image string). A plain string is never marked.
import type { FieldNode } from './field-tree.ts';

/** What the page's last render says about its images, and so what Save refuses (3.5d). */
export interface ImageState {
  /** `placeholder`: the render showed a placeholder for an empty or unresolved image. `error`: the render failed. `none`: neither. */
  readonly kind: 'none' | 'placeholder' | 'error';
  /** The documents Save refuses while the state holds: the documents the render read, or the page's documents after an error. */
  readonly documents: readonly string[];
  /** The `src` of each placeholder (`""` for an empty image). Empty for a bundle that names none, or after an error. */
  readonly srcs: readonly string[];
}

export const NO_IMAGE_STATE: ImageState = {
  kind: 'none',
  documents: [],
  srcs: [],
};

/** Why Save refuses a dirty document: a render of its page showed a placeholder for an image, the page's render failed, its
 *  draft got no answer in time (`silent`), or its latest value has no answer from the page it belongs to (`unverified`, 3.5d). */
export type Refusal = 'placeholder' | 'error' | 'silent' | 'unverified';

/** The documents Save refuses, from every page's state: a placeholder's documents, and a failed page's. A render error wins
 *  over a placeholder for the same document. A page that rendered clean refuses none, and keeps the others' refusals. */
export function refusalsOf(
  states: ReadonlyMap<string, ImageState>,
): ReadonlyMap<string, Refusal> {
  const refusals = new Map<string, Refusal>();
  for (const state of states.values()) {
    if (state.kind === 'none') continue;
    const refusal: Refusal = state.kind === 'error' ? 'error' : 'placeholder';
    for (const key of state.documents)
      if (refusals.get(key) !== 'error') refusals.set(key, refusal);
  }
  return refusals;
}

export const NO_REFUSALS: ReadonlyMap<string, Refusal> = new Map();

/** The marks of one document: the non-empty placeholder `src` values, and whether one of the placeholders is empty. */
export interface ImageMarks {
  readonly srcs: ReadonlySet<string>;
  readonly empty: boolean;
}

/** The marks of a document, or undefined when the state marks none: the render did not read the document, or it named no
 *  placeholder `src` (an old bundle). */
export function imageMarksOf(
  state: ImageState,
  key: string,
): ImageMarks | undefined {
  if (state.kind !== 'placeholder' || state.srcs.length === 0) return undefined;
  if (!state.documents.includes(key)) return undefined;
  return {
    srcs: new Set(state.srcs.filter((src) => src !== '')),
    empty: state.srcs.includes(''),
  };
}

/** Whether a field shows "image missing, placeholder shown": an image field whose value is a placeholder's `src`, or is
 *  empty when the render used an empty `src`. Any other field is not marked: a plain string is never guessed at. */
export function isImageMarked(
  node: FieldNode,
  value: unknown,
  marks: ImageMarks | undefined,
): boolean {
  if (marks === undefined || !isImageField(node)) return false;
  if (typeof value !== 'string') return false;
  return value === '' ? marks.empty : marks.srcs.has(value);
}

/** An image field: a cms `image`, or a string the site marks as a public image (a `uiHints` widget). */
function isImageField(node: FieldNode): boolean {
  return (
    node.kind === 'image' ||
    (node.kind === 'string' && node.publicImage === true)
  );
}
