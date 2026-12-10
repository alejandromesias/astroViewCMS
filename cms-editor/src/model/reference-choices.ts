// The choices of a reference field (WORKPLAN 3.4d, PHASE-3-DESIGN 5.2): the documents of the field's collection. A reference holds
// the id of a document (cms-server/src/references/reference-index.ts), so a choice's value is that id and its name is the
// document's display name, which the server sends as `title` (cms-contract display-name.ts).
import type { DocumentListItem } from 'cms-contract';

/** One choice of a reference select: the id a reference holds, and the name it shows. */
export interface ReferenceChoice {
  readonly id: string;
  readonly name: string;
}

/** The id a reference value holds: the string itself, or the `id` of an object (`{ id }`), as the server reads it
 *  (cms-server references/reference-index.ts). Any other value holds no id. A key is read as an own property only. */
export function referenceIdOf(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (
    typeof value !== 'object' ||
    value === null ||
    !Object.hasOwn(value, 'id')
  )
    return undefined;
  const id: unknown = (value as { readonly id?: unknown }).id;
  return typeof id === 'string' ? id : undefined;
}

/** The choices of a collection from its list. A document that the editor cannot read (its `error`) is not a choice. */
export function choicesOf(
  collection: string,
  documents: readonly DocumentListItem[],
): ReferenceChoice[] {
  const prefix = `${collection}/`;
  return documents.flatMap((doc) =>
    doc.error === undefined &&
    doc.key.startsWith(prefix) &&
    doc.key.length > prefix.length
      ? [{ id: doc.key.slice(prefix.length), name: doc.title }]
      : [],
  );
}
