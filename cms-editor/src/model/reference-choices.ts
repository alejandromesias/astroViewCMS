// The choices of a reference field (WORKPLAN 3.4d, PHASE-3-DESIGN 5.2): the documents of the field's collection. A reference holds
// the id of a document (cms-server/src/references/reference-index.ts), so a choice's value is that id and its name is the
// document's display name, which the server sends as `title` (cms-contract display-name.ts).
import type { DocumentListItem } from 'cms-contract';

/** One choice of a reference select: the id a reference holds, and the name it shows. */
export interface ReferenceChoice {
  readonly id: string;
  readonly name: string;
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
