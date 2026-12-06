// The json fallback of one field (PHASE-3-DESIGN 5.3): a small text area holding the field's value as json. A text that
// parses is written at once; a text that does not parse keeps the last valid value in the draft and shows the parser's
// message under the field.
import { useState } from 'preact/hooks';
import { jsonTextOf, parseJsonText } from '../../model/field-values.ts';
import { FieldFrame } from './field-frame.tsx';
import type { FieldProps } from './field-props.ts';

export function JsonField(props: FieldProps) {
  const [text, setText] = useState(() => jsonTextOf(props.value));
  const [parseError, setParseError] = useState<string | undefined>(undefined);
  const error = parseError ?? props.error;
  return (
    <FieldFrame {...props} error={error}>
      <textarea
        id={props.id}
        class="json"
        rows={6}
        spellcheck={false}
        value={text}
        disabled={props.disabled}
        aria-invalid={error === undefined ? undefined : 'true'}
        onInput={(event) => {
          const next = event.currentTarget.value;
          setText(next);
          const parsed = parseJsonText(next);
          if (parsed.ok) {
            setParseError(undefined);
            props.onChange(parsed.value);
          } else {
            setParseError(props.strings.invalidJson(parsed.message));
          }
        }}
      />
    </FieldFrame>
  );
}
