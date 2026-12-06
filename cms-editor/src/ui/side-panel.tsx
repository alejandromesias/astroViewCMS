// The side panel: the documents the page read in its last render (the render's read log, PHASE-3-DESIGN 4). A document is
// opened in the form by its button.
import type { Strings } from '../strings/strings.ts';

export interface SidePanelProps {
  readonly documents: readonly string[];
  readonly strings: Strings;
  /** Opens a document in the form. */
  readonly onOpen: (key: string) => void;
}

export function SidePanel({ documents, strings, onOpen }: SidePanelProps) {
  return (
    <aside aria-labelledby="documents-heading">
      <h2 id="documents-heading">{strings.documentsHeading}</h2>
      {documents.length === 0 ? (
        <p>{strings.noDocuments}</p>
      ) : (
        <ul>
          {documents.map((key) => (
            <li key={key} data-key={key}>
              <button type="button" onClick={() => onOpen(key)}>
                {key}
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
