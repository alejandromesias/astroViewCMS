// The address of a field's thumbnail (WORKPLAN 3.4a, 3.4d). A public image's path is a file of the site, which the preview serves.
// An image field also shows a staged upload: the CMS serves it at `<cms origin>/media/staging/<name>` (cms-server media.ts).
// Any other value has no thumbnail.
import type { FieldNode } from 'cms-contract';

/** A staged upload's address: an origin, then `/media/staging/` and one file name, with no query or fragment. */
const STAGED_URL = /^https?:\/\/[^/?#]+\/media\/staging\/[^/?#]+$/;

/** The address of the thumbnail of a field whose value is `value`, or undefined for none. `previewOrigin` is the preview's origin. */
export function thumbnailAddressOf(
  node: FieldNode,
  value: unknown,
  previewOrigin: string | undefined,
): string | undefined {
  if (typeof value !== 'string') return undefined;
  const isImage =
    node.kind === 'image' ||
    (node.kind === 'string' && node.publicImage === true);
  if (!isImage) return undefined;
  if (STAGED_URL.test(value)) return value;
  if (previewOrigin === undefined || !value.startsWith('/')) return undefined;
  return `${previewOrigin}${value}`;
}
