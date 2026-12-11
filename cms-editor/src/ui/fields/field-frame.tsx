// The frame every widget sits in: the label (with the word for a required field), the note beside the field and the error
// under it. The control is inside the label, so the label is the control's name.
import type { ComponentChildren } from 'preact';
import type { FieldProps } from './field-props.ts';

export interface FieldFrameProps extends FieldProps {
  readonly children: ComponentChildren;
  /** A fact about the field's value, shown under it, that does not block saving (3.5i). */
  readonly hint?: string | undefined;
}

export function FieldFrame({
  id,
  label,
  required,
  note,
  hint,
  error,
  strings,
  children,
}: FieldFrameProps) {
  return (
    <div class="field" data-invalid={error === undefined ? undefined : 'true'}>
      <label htmlFor={id}>
        <span class="label">
          {label}
          {required && <span class="required"> {strings.requiredMark}</span>}
        </span>
      </label>
      {children}
      {note !== undefined && <p class="note">{note}</p>}
      {hint !== undefined && <p class="hint">{hint}</p>}
      {error !== undefined && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
