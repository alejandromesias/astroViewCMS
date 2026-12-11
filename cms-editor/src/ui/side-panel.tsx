// The side panel: the documents the page read in its last render (the render's read log, PHASE-3-DESIGN 4), and the dirty
// drafts of the page even when a failed render read none (3.5h). A document is opened in the form by its button, and a dirty
// draft can be discarded here.
import type { Strings } from '../strings/strings.ts';

export interface SidePanelProps {
  readonly documents: readonly string[];
  /** The documents with a dirty draft: listed after `documents`, and each has a discard button. */
  readonly dirtyDocuments?: readonly string[];
  readonly strings: Strings;
  /** Opens a document in the form. */
  readonly onOpen: (key: string) => void;
  /** Discards the draft of a dirty document (3.5h). */
  readonly onDiscardDraft?: (key: string) => void;
}

/** The keys the side panel lists: the render's reads in their order, then each dirty document the render did not read. */
export function sidePanelDocuments(
  documents: readonly string[],
  dirtyDocuments: readonly string[],
): readonly string[] {
  const listed = new Set(documents);
  const keys = [...documents];
  for (const key of dirtyDocuments) {
    if (listed.has(key)) continue;
    listed.add(key);
    keys.push(key);
  }
  return keys;
}

export function SidePanel({
  documents,
  dirtyDocuments = [],
  strings,
  onOpen,
  onDiscardDraft,
}: SidePanelProps) {
  const dirty = new Set(dirtyDocuments);
  const listed = sidePanelDocuments(documents, dirtyDocuments);
  return (
    <aside aria-labelledby="documents-heading">
      <h2 id="documents-heading">{strings.documentsHeading}</h2>
      {listed.length === 0 ? (
        <p>{strings.noDocuments}</p>
      ) : (
        <ul>
          {listed.map((key) => (
            <li key={key} data-key={key}>
              <button type="button" onClick={() => onOpen(key)}>
                {key}
              </button>
              {dirty.has(key) && onDiscardDraft !== undefined && (
                <button type="button" onClick={() => onDiscardDraft(key)}>
                  {strings.discardDraft}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
