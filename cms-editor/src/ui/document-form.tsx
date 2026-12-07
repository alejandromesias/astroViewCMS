// The form of the open document (PHASE-3-DESIGN 5.2, 5.3 and 5.5): one widget per visible field of the tree, the body, and
// "Other fields" as json. The form holds no value: it reads the draft through the session and writes back through it. A 422
// marks the fields it names; an empty required field is marked before any round trip.
import type { FieldError } from 'preview-protocol';
import type { DocumentSession } from '../model/document-session.ts';
import type { FieldNode } from '../model/field-tree.ts';
import {
  dataOf,
  fieldPathOf,
  isEmptyValue,
  isMarkdown,
  messagesOf,
  otherKeysOf,
} from '../model/field-values.ts';
import { getPath, isRefusedKey } from '../model/paths.ts';
import type { Strings } from '../strings/strings.ts';
import type { FieldProps } from './fields/field-props.ts';
import { WIDGETS, widgetOf } from './fields/registry.ts';

export interface DocumentFormProps {
  readonly session: DocumentSession;
  /** The fields the last refused draft names (the shell's `draftErrors`). */
  readonly errors: readonly FieldError[];
  /** The origin of the preview, where a public image's thumbnail is read from. */
  readonly previewOrigin: string | undefined;
  readonly strings: Strings;
}

const NO_OPTIONS: readonly string[] = [];
/** The key of the body in the ids of the form (a field named body has its own id). */
const BODY = '#body';

/** The id of a field's control, from its path: unique in the form, and a valid id for any key. */
function idOf(path: string): string {
  return `field-${encodeURIComponent(path)}`;
}

export function DocumentForm({
  session,
  errors,
  previewOrigin,
  strings,
}: DocumentFormProps) {
  const open = session.current.value;
  const failure = session.failure.value;
  if (open === undefined)
    return (
      <section class="form">
        {failure !== undefined && (
          <p role="alert">{strings.documentFailed(failure)}</p>
        )}
        <p>{strings.noDocumentOpen}</p>
      </section>
    );

  const value = session.value.value;
  const markdown = isMarkdown(open.format);
  const { tree } = open;
  // A document with one field of the whole file (path '') is edited as one json field: no body, no other fields.
  const whole = tree.fields.length === 1 && tree.fields[0]?.path === '';
  const disabled = tree.readOnly !== undefined || open.unreadable !== undefined;
  const readOnly =
    tree.readOnly === 'collection'
      ? strings.readOnlyCollection
      : tree.readOnly === 'format'
        ? strings.readOnlyFormat
        : undefined;
  const messages = messagesOf(errors, open.key);
  /** The value at a field's path (the whole value for the whole file). Keys are looked up, never walked into. */
  const valueAt = (nodePath: string): unknown =>
    nodePath === '' ? value : getPath(dataOf(markdown, value), [nodePath]);
  const others = whole
    ? []
    : otherKeysOf(
        dataOf(markdown, value),
        new Set(tree.fields.map((node) => node.path)),
      );

  return (
    <section class="form">
      {failure !== undefined && (
        <p role="alert">{strings.documentFailed(failure)}</p>
      )}
      <h2>{strings.editingDocument(open.key)}</h2>
      {open.restoredChanged && <p role="alert">{strings.draftChanged}</p>}
      {open.unreadable !== undefined && (
        <p role="alert">{strings.documentUnreadable(open.unreadable)}</p>
      )}
      {readOnly !== undefined && <p role="note">{readOnly}</p>}
      {!whole && messages.has('') && <p role="alert">{messages.get('')}</p>}
      <div key={open.key}>
        {tree.fields
          .filter((node) => !node.hidden)
          .map((node) => (
            <FieldView
              key={node.path}
              id={idOf(node.path)}
              node={node}
              value={valueAt(node.path)}
              serverError={messages.get(node.path)}
              disabled={disabled}
              previewOrigin={previewOrigin}
              strings={strings}
              onChange={(next) =>
                session.write(fieldPathOf(markdown, node.path), next)
              }
            />
          ))}
        {tree.body !== undefined && !whole && (
          <FieldView
            key="body"
            id={idOf(BODY)}
            node={tree.body}
            value={getPath(value, ['body'])}
            serverError={undefined}
            disabled={disabled}
            previewOrigin={previewOrigin}
            strings={strings}
            onChange={(next) => session.write(['body'], next)}
          />
        )}
        {others.length > 0 && (
          <fieldset>
            <legend>{strings.otherFields}</legend>
            {others.map((key) => (
              <FieldView
                key={key}
                id={idOf(key)}
                node={{ kind: 'json', path: key, label: key, hidden: false }}
                value={valueAt(key)}
                serverError={messages.get(key)}
                disabled={disabled}
                previewOrigin={previewOrigin}
                strings={strings}
                onChange={(next) =>
                  session.write(fieldPathOf(markdown, key), next)
                }
              />
            ))}
          </fieldset>
        )}
      </div>
    </section>
  );
}

interface FieldViewProps {
  readonly id: string;
  readonly node: FieldNode;
  readonly value: unknown;
  /** The 422 message of this field, if the last refused draft named it. */
  readonly serverError: string | undefined;
  readonly disabled: boolean;
  readonly previewOrigin: string | undefined;
  readonly strings: Strings;
  readonly onChange: (value: unknown) => void;
}

/** One field: its widget, with the props its node and value give it. */
function FieldView({
  id,
  node,
  value,
  serverError,
  disabled,
  previewOrigin,
  strings,
  onChange,
}: FieldViewProps) {
  const Widget = WIDGETS[widgetOf(node)];
  // A key the editor refuses cannot be written: its field is read-only and says why, and an edit is not sent (3.4a review).
  const refused = isRefusedKey(node.path);
  const props: FieldProps = {
    id,
    label: node.label,
    value,
    required: node.required === true,
    nullable: node.nullable === true,
    disabled: disabled || refused,
    note: refused ? strings.refusedKey : noteText(node.note, strings),
    error: refused
      ? undefined
      : node.required === true && isEmptyValue(value)
        ? strings.requiredField
        : serverError,
    options: node.kind === 'enum' ? node.options : NO_OPTIONS,
    dateTime: node.kind === 'date' && node.dateTime === true,
    thumbnail: thumbnailOf(node, value, previewOrigin),
    strings,
    onChange: refused ? () => undefined : onChange,
  };
  return <Widget {...props} />;
}

/** The text of a field's note, or undefined for no note. */
function noteText(
  note: FieldNode['note'],
  strings: Strings,
): string | undefined {
  switch (note) {
    case 'applies-after-rebuild':
      return strings.appliesAfterRebuild;
    case 'body-preview-after-save':
      return strings.bodyPreviewAfterSave;
    case 'value-mismatch':
      return strings.valueMismatch;
    case undefined:
      return undefined;
  }
}

/** The address of a public image's thumbnail: the preview's file, for a value that is a path on the site. */
function thumbnailOf(
  node: FieldNode,
  value: unknown,
  previewOrigin: string | undefined,
): string | undefined {
  if (
    node.kind !== 'string' ||
    node.publicImage !== true ||
    previewOrigin === undefined ||
    typeof value !== 'string' ||
    !value.startsWith('/')
  )
    return undefined;
  return `${previewOrigin}${value}`;
}
