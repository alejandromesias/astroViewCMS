// The missing-file hint of an image field's thumbnail (WORKPLAN 3.5i): the browser reports an `img` whose file does not
// exist through `onError`. The hint belongs to the address that failed, so a changed value starts without it.
import { useState } from 'preact/hooks';

/** The hint state of one field's thumbnail. */
export interface ThumbnailHint {
  /** The thumbnail's address failed to load, and the value still has that address. */
  readonly missing: boolean;
  /** The image's `onError`: records that the current address did not load. */
  readonly onError: () => void;
}

/** Tracks whether a field's thumbnail failed to load. A new address, from a changed value, clears the hint. */
export function useThumbnailHint(thumbnail: string | undefined): ThumbnailHint {
  const [failed, setFailed] = useState<string | undefined>(undefined);
  return {
    missing: thumbnail !== undefined && failed === thumbnail,
    onError: () => setFailed(thumbnail),
  };
}
