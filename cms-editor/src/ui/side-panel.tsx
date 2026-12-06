// The side panel: the documents the page read in its last render (the render's read log, PHASE-3-DESIGN 4).
import type { Strings } from '../strings/strings.ts';

export interface SidePanelProps {
  readonly documents: readonly string[];
  readonly strings: Strings;
}

export function SidePanel({ documents, strings }: SidePanelProps) {
  return (
    <aside aria-labelledby="documents-heading">
      <h2 id="documents-heading">{strings.documentsHeading}</h2>
      {documents.length === 0 ? (
        <p>{strings.noDocuments}</p>
      ) : (
        <ul>
          {documents.map((key) => (
            <li key={key} data-key={key}>
              {key}
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
