// The reference widget (PHASE-3-DESIGN 5.2, WORKPLAN 3.4d): a select of the documents of the field's collection, each shown by its
// display name. A reference holds the document's id, as a string or as `{ id }`. A value that is not among the choices (a document
// that is gone, or the choices not read yet) is still shown, by its id, so the select never shows a choice the draft does not hold.
// The choices belong to one collection: a list of another collection, or a failed read, is never shown.
import { useEffect, useState } from 'preact/hooks';
import {
  choicesOf,
  type ReferenceChoice,
  referenceIdOf,
} from '../../model/reference-choices.ts';
import { FieldFrame } from './field-frame.tsx';
import type { FieldProps } from './field-props.ts';

/** The last read of the choices: the collection it was for, and its choices or its failure. */
interface ChoicesState {
  readonly collection: string;
  readonly choices: readonly ReferenceChoice[];
  readonly failure: string | undefined;
}

export function ReferenceField(props: FieldProps) {
  const [loaded, setLoaded] = useState<ChoicesState | undefined>(undefined);
  const { collection, services, strings } = props;
  useEffect(() => {
    if (collection === undefined) return;
    // An answer for a collection the field no longer shows is dropped.
    let current = true;
    void services.listCollection(collection).then((answer) => {
      if (!current) return;
      setLoaded(
        answer.ok
          ? {
              collection,
              choices: choicesOf(collection, answer.body.documents),
              failure: undefined,
            }
          : {
              collection,
              choices: [],
              failure: strings.choicesFailed(answer.failure.text),
            },
      );
    });
    return () => {
      current = false;
    };
  }, [collection, services, strings]);
  // The last read counts only for the collection the field shows now.
  const shown = loaded?.collection === collection ? loaded : undefined;
  const choices = shown?.choices ?? [];
  const text = referenceIdOf(props.value) ?? '';
  const listed = choices.some((choice) => choice.id === text);
  return (
    <FieldFrame {...props} error={shown?.failure ?? props.error}>
      <select
        id={props.id}
        value={text}
        disabled={props.disabled}
        onChange={(event) => {
          const next = event.currentTarget.value;
          props.onChange(next === '' && props.nullable ? null : next);
        }}
      >
        {props.nullable ? (
          <option value="">{props.strings.clearChoice}</option>
        ) : (
          text === '' && <option value="" />
        )}
        {text !== '' && !listed && <option value={text}>{text}</option>}
        {choices.map((choice) => (
          <option key={choice.id} value={choice.id}>
            {choice.name}
          </option>
        ))}
      </select>
    </FieldFrame>
  );
}
