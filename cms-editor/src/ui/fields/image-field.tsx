// The image widget (PHASE-3-DESIGN 5.2, WORKPLAN 3.4d): a thumbnail of the value, an upload through `POST /api/media`, and clear.
// The upload's URL is written to the field; the save moves the staged file into the site (cms-server save/images.ts).
import { useState } from 'preact/hooks';
import { FieldFrame } from './field-frame.tsx';
import type { FieldProps } from './field-props.ts';
import { useThumbnailHint } from './thumbnail-hint.ts';

/** The types an upload may have: the ones `POST /api/media` accepts (cms-server http/media.ts). */
const ACCEPT = 'image/png,image/jpeg,image/webp,image/avif,image/gif';

export function ImageField(props: FieldProps) {
  const [uploading, setUploading] = useState(false);
  const [failure, setFailure] = useState<string | undefined>(undefined);
  const text = typeof props.value === 'string' ? props.value : '';
  const thumbnailHint = useThumbnailHint(props.thumbnail);
  const upload = async (file: Blob) => {
    setUploading(true);
    setFailure(undefined);
    const answer = await props.services.uploadImage(file);
    setUploading(false);
    if (answer.ok) props.onChange(answer.body.url);
    else setFailure(props.strings.imageUploadFailed(answer.failure.text));
  };
  return (
    <FieldFrame
      {...props}
      error={failure ?? props.error}
      hint={thumbnailHint.missing ? props.strings.imageFileMissing : undefined}
    >
      {props.thumbnail !== undefined && (
        <img
          class="thumbnail"
          src={props.thumbnail}
          alt={props.strings.thumbnailOf(text)}
          width={64}
          height={64}
          onError={thumbnailHint.onError}
        />
      )}
      {text !== '' && <p class="value">{text}</p>}
      <input
        id={props.id}
        type="file"
        accept={ACCEPT}
        disabled={props.disabled || uploading}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file !== undefined) void upload(file);
        }}
      />
      <button
        type="button"
        disabled={props.disabled || uploading || text === ''}
        onClick={() => props.onChange(props.nullable ? null : '')}
      >
        {props.strings.clearImage}
      </button>
      {uploading && <p role="status">{props.strings.uploadingImage}</p>}
    </FieldFrame>
  );
}
