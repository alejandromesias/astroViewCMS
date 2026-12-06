// Two tabs on one document (PHASE-3-DESIGN 5.4, review amendment). localStorage is shared, so the last tab to
// write wins; there is no locking. A tab that gets a `storage` event for a document it holds as dirty marks
// that form "this document is being edited in another tab".

import { draftStorageKey } from './persist.ts';

/** The document key whose draft a `storage` event touches, when this tab holds that document as dirty.
 *  Undefined when the event is for another site, another document, another format, or a clear (key null).
 *  The key is compared as a whole (`draftStorageKey`), so a colon in a document key cannot mislead it. */
export function editedInAnotherTab(
  event: { readonly key: string | null },
  site: string,
  dirtyKeys: Iterable<string>,
): string | undefined {
  // `storage.clear()` (key null) is ignored on purpose: it names no document, and a clear is not an edit.
  if (event.key === null) return undefined;
  for (const documentKey of dirtyKeys)
    if (draftStorageKey(site, documentKey) === event.key) return documentKey;
  return undefined;
}
