// The overlay the preview renders with (PHASE-3-DESIGN 5.4): GET /api/overlay (the working copy against the
// bundle), with the dirty drafts on top, drafts winning. Media follows the same rule. Pure: it returns a new
// envelope and leaves its inputs as they are.

import type { OverlayBody } from 'cms-contract';
import type { DraftEntry } from './draft-store.ts';

type MediaMap = OverlayBody['media'];
type MediaInfo = MediaMap[string];

/** The overlay for the bridge. The result is built from Maps, so a document key such as `__proto__` stays an
 *  own key (DOCS/Guidelines/IMPLEMENTATION-RECOMMENDATIONS.md, 1). Only dirty drafts count: a clean draft
 *  equals the server's value, so it adds nothing. */
export function mergeOverlay(
  overlay: OverlayBody,
  drafts: ReadonlyMap<string, Pick<DraftEntry, 'value' | 'dirty'>>,
  mediaDrafts: MediaMap,
): OverlayBody {
  const documents = new Map<string, unknown>(Object.entries(overlay.documents));
  for (const [documentKey, draft] of drafts)
    if (draft.dirty) documents.set(documentKey, draft.value);

  const mediaEntries = new Map<string, MediaInfo>(
    Object.entries(overlay.media),
  );
  for (const [ref, info] of Object.entries(mediaDrafts))
    mediaEntries.set(ref, info);

  return {
    documents: Object.fromEntries(documents),
    media: Object.fromEntries(mediaEntries),
  };
}
