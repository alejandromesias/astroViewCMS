// Stored drafts whose document no longer exists (PHASE-3-DESIGN 5.4, review amendment). Such a draft is not
// restored into a form: it is listed under "Drafts for missing documents", with "copy as JSON" and "discard".
// Identity is the path (A18), so a renamed or deleted document has no draft to restore.

/** Splits drafts by whether their document is in the server's document list. Keeps the order of the input.
 *  Pure: the caller reads the list from the server. */
export function partitionStoredDrafts<
  T extends { readonly documentKey: string },
>(
  drafts: readonly T[],
  documentKeys: Iterable<string>,
): { present: T[]; missing: T[] } {
  const known = new Set(documentKeys);
  const present: T[] = [];
  const missing: T[] = [];
  for (const draft of drafts)
    (known.has(draft.documentKey) ? present : missing).push(draft);
  return { present, missing };
}
