// What a widget gets for one field (PHASE-3-DESIGN 5.2). A type only: the widgets and the registry both import it, so it
// stays apart from them (no cycle).
import type { Strings } from '../../strings/strings.ts';

/** What a widget shows and does for one field. The form fills it from the node, the draft value and the messages; a widget
 *  writes back through `onChange` and never holds the draft itself. */
export interface FieldProps {
  /** The id of the field's control, which its label names. */
  readonly id: string;
  readonly label: string;
  /** The field's value in the draft; undefined when the document has none. */
  readonly value: unknown;
  readonly required: boolean;
  /** The schema allows null: clearing the field writes null. */
  readonly nullable: boolean;
  readonly disabled: boolean;
  /** The text beside the field, when there is a reason to show one. */
  readonly note: string | undefined;
  /** The text under the field: the required check, a message of the preview, or a json text that does not parse. */
  readonly error: string | undefined;
  /** An enum's options; empty for the other kinds. */
  readonly options: readonly string[];
  /** A date that is a date-time, so that a new value takes the ISO form with `Z` (WORKPLAN 3.4a). */
  readonly dateTime: boolean;
  /** The address of a public image's thumbnail, when the value names one on the preview. */
  readonly thumbnail: string | undefined;
  readonly strings: Strings;
  readonly onChange: (value: unknown) => void;
}
