// The form of the open document (PHASE-3-DESIGN 5.2, 5.3 and 5.5): one widget per visible field of the tree, the body, and
// "Other fields" as json. The form holds no value: it reads the draft through the session and writes back through it. A 422
// marks the fields it names; an empty required field is marked before any round trip.

import type { FieldNode } from 'cms-contract';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import type { FieldError } from 'preview-protocol';
import type { DocumentSession } from '../model/document-session.ts';
import {
  dataOf,
  fieldPathOf,
  isEmptyValue,
  isMarkdown,
  messagesOf,
  otherKeysOf,
} from '../model/field-values.ts';
import {
  type ImageMarks,
  type ImageState,
  imageMarksOf,
  isImageMarked,
  NO_IMAGE_STATE,
} from '../model/image-marks.ts';
import {
  type FieldPath,
  getPath,
  isRefusedKey,
  setPath,
} from '../model/paths.ts';
import { thumbnailAddressOf } from '../model/thumbnail.ts';
import type { Strings } from '../strings/strings.ts';
import type { FieldProps, FieldServices } from './fields/field-props.ts';
import { initialValue } from './fields/initial-value.ts';
import { WIDGETS, widgetOf } from './fields/registry.ts';
import {
  branchOf,
  firstEmptyRequiredOf,
  keyOf,
  newBlockOf,
} from './fields/union.ts';

export interface DocumentFormProps {
  readonly session: DocumentSession;
  /** The fields the last refused draft names (the shell's `draftErrors`). */
  readonly errors: readonly FieldError[];
  /** What the page's last render says about images: the image fields it marks (3.5d). Undefined: none are marked. */
  readonly images?: ImageState;
  /** The origin of the preview, where a public image's thumbnail is read from. */
  readonly previewOrigin: string | undefined;
  /** The requests the widgets make: an image upload, and a reference's choices (WORKPLAN 3.4d). */
  readonly services: FieldServices;
  readonly strings: Strings;
}

const NO_OPTIONS: readonly string[] = [];
/** The key of the body in the ids of the form (a field named body has its own id). */
const BODY = '#body';

/** The id of a field's control, from its path: unique in the form, and a valid id for any key. */
function idOf(path: string): string {
  return `field-${encodeURIComponent(path)}`;
}

/** The id of a list row: its list's id and the row's position. Every row id, and every lookup of one, uses this. */
function idOfRow(list: string, index: number): string {
  return `${list}-${index}`;
}

/** The id of a child field: the parent's id, and the child's key encoded (the parent's id is encoded already). Every child
 *  id, and every lookup of one (the focus of a new block), uses this, so a key that needs encoding is found (3.4f). */
function idOfChild(parent: string, key: string): string {
  return `${parent}-${encodeURIComponent(key)}`;
}

export function DocumentForm({
  session,
  errors,
  images = NO_IMAGE_STATE,
  previewOrigin,
  services,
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
  const whole = tree.fields.length === 1 && tree.fields[0]?.key === undefined;
  const disabled = tree.readOnly !== undefined || open.unreadable !== undefined;
  const readOnly =
    tree.readOnly === 'collection'
      ? strings.readOnlyCollection
      : tree.readOnly === 'format'
        ? strings.readOnlyFormat
        : undefined;
  const messages = messagesOf(errors, open.key);
  const marks = imageMarksOf(images, open.key);
  /** The value at a top-level field's key (the whole value for the whole file). Keys are looked up, never walked into (3.5d). */
  const valueAt = (key: string | undefined): unknown =>
    key === undefined ? value : getPath(dataOf(markdown, value), [key]);
  /** The value at a path of the draft now: a write reads it, so writes made before a render build on each other. */
  const storedAt = (path: FieldPath) => (): unknown =>
    getPath(session.value.peek(), path);
  const others = whole
    ? []
    : otherKeysOf(
        dataOf(markdown, value),
        new Set(
          tree.fields.flatMap((node) =>
            node.key === undefined ? [] : [node.key],
          ),
        ),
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
      {!whole && messages.has(undefined) && (
        <p role="alert">{messages.get(undefined)}</p>
      )}
      <div key={open.key}>
        {tree.fields
          .filter((node) => !node.hidden)
          .map((node) => (
            <FieldView
              key={node.path}
              id={idOf(node.path)}
              node={node}
              imageMarks={marks}
              value={valueAt(node.key)}
              serverError={messages.get(node.key)}
              disabled={disabled}
              previewOrigin={previewOrigin}
              services={services}
              strings={strings}
              onChange={(next) =>
                session.write(fieldPathOf(markdown, node.key), next)
              }
              readStored={storedAt(fieldPathOf(markdown, node.key))}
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
            services={services}
            strings={strings}
            onChange={(next) => session.write(['body'], next)}
            readStored={storedAt(['body'])}
          />
        )}
        {others.length > 0 && (
          <fieldset>
            <legend>{strings.otherFields}</legend>
            {others.map((key) => (
              <FieldView
                key={key}
                id={idOf(key)}
                node={{
                  kind: 'json',
                  path: key,
                  key,
                  label: key,
                  hidden: false,
                }}
                value={valueAt(key)}
                serverError={messages.get(key)}
                disabled={disabled}
                previewOrigin={previewOrigin}
                services={services}
                strings={strings}
                onChange={(next) =>
                  session.write(fieldPathOf(markdown, key), next)
                }
                readStored={storedAt(fieldPathOf(markdown, key))}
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
  /** The value this field holds in the draft right now, read at the time of a write. */
  readonly readStored: () => unknown;
  /** The image marks of the document the render read (3.5d); undefined: none. */
  readonly imageMarks?: ImageMarks | undefined;
  readonly services: FieldServices;
}

/** The items of a list value: a value that is not an array has none. */
function arrayOf(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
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
  readStored,
  imageMarks,
  services,
}: FieldViewProps) {
  // Row keys are set on the first render; after that only the add, move and remove handlers change them.
  const rowKeys = useRef<number[] | undefined>(undefined);
  const nextRowKey = useRef(0);
  // The field a new block focuses (3.4f). It is set only when the add was written (see the button). The request ends when
  // the add is undone, or at the first render that shows the row, found or not: a later longer list takes no focus. An
  // effect of an earlier render may run after the click, when the store has the row but the DOM does not: it waits.
  const focusNext = useRef<{ id: string; rows: number } | undefined>(undefined);
  useEffect(() => {
    const next = focusNext.current;
    if (next === undefined) return;
    if (arrayOf(readStored()).length < next.rows) {
      focusNext.current = undefined;
      return;
    }
    if (arrayOf(value).length < next.rows) return;
    focusNext.current = undefined;
    document.getElementById(next.id)?.focus();
  });
  // The field is mounted until its document is closed or its row is removed. A write a widget makes after that (an upload that
  // completes late) is dropped, so it never reaches the document or the row that is open now (3.4d review).
  const mounted = useRef(true);
  // A layout effect: its cleanup is set up at the first commit, so an unmount before the first paint is seen too.
  useLayoutEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  // A key the editor refuses cannot be written: its field is read-only and says why, and an edit is not sent (3.4a review).
  const refused = node.key !== undefined && isRefusedKey(node.key);
  // A union value that names no branch is not a block: it is edited as json, with the note that says so (5.3).
  const block = node.kind === 'union' ? branchOf(node, value) : undefined;
  const unfit =
    node.kind === 'union' &&
    block === undefined &&
    value !== undefined &&
    value !== null;
  // A marked image field says why it has a placeholder in place of its note (3.5d).
  const marked = isImageMarked(node, value, imageMarks);
  const note = refused
    ? strings.refusedKey
    : marked
      ? strings.imagePlaceholder
      : noteText(unfit ? 'value-mismatch' : node.note, strings);
  const error = refused
    ? undefined
    : node.required === true && isEmptyValue(value)
      ? strings.requiredField
      : serverError;
  if (node.kind === 'group') {
    return (
      <details open>
        <summary>
          {node.label}
          {node.required && ` ${strings.requiredMark}`}
        </summary>
        {note !== undefined && <p class="note">{note}</p>}
        {error !== undefined && (
          <p class="error" role="alert">
            {error}
          </p>
        )}
        {node.fields
          .filter((child) => !child.hidden)
          .map((child) => {
            const key = keyOf(child);
            return (
              <FieldView
                key={key}
                id={idOfChild(id, key)}
                node={child}
                imageMarks={imageMarks}
                value={getPath(value, [key])}
                serverError={undefined}
                disabled={disabled || refused}
                previewOrigin={previewOrigin}
                services={services}
                strings={strings}
                onChange={(next) =>
                  onChange(setPath(readStored(), [key], next))
                }
                readStored={() => getPath(readStored(), [key])}
              />
            );
          })}
      </details>
    );
  }
  if (node.kind === 'list') {
    const items = arrayOf(value);
    rowKeys.current ??= items.map(() => nextRowKey.current++);
    // The keys of the rows the stored value has now: a row without a key gets a new one, an extra key is dropped.
    const keysOfStored = (count: number): number[] =>
      Array.from(
        { length: count },
        (_, i) => rowKeys.current?.[i] ?? nextRowKey.current++,
      );
    const blocked = disabled || refused;
    const addRow = (row: unknown) => {
      const rows = arrayOf(readStored());
      rowKeys.current = [...keysOfStored(rows.length), nextRowKey.current++];
      onChange([...rows, row]);
    };
    // The place of a row now, found by its key. A row that was removed has none (-1), so a write made for it is dropped.
    const placeOf = (key: number | undefined): number =>
      key === undefined ? -1 : (rowKeys.current?.indexOf(key) ?? -1);
    // The rows of a union are added by block type: one button for each branch (WORKPLAN 3.4c).
    const unionItem = node.item.kind === 'union' ? node.item : undefined;
    return (
      <fieldset disabled={blocked}>
        <legend>
          {node.label}
          {node.required && ` ${strings.requiredMark}`}
        </legend>
        {note !== undefined && <p class="note">{note}</p>}
        {error !== undefined && (
          <p class="error" role="alert">
            {error}
          </p>
        )}
        {items.map((item, index) => {
          // The row's key as it is now. A row keeps its key when it moves, so a write made later finds the row by it.
          const rowKey = rowKeys.current?.[index];
          return (
            <div key={rowKey}>
              <FieldView
                id={idOfRow(id, index)}
                node={node.item}
                imageMarks={imageMarks}
                value={item}
                serverError={undefined}
                disabled={blocked}
                previewOrigin={previewOrigin}
                services={services}
                strings={strings}
                onChange={(next) => {
                  const at = placeOf(rowKey);
                  if (at !== -1)
                    onChange(
                      arrayOf(readStored()).map((entry, i) =>
                        i === at ? next : entry,
                      ),
                    );
                }}
                readStored={() => {
                  const at = placeOf(rowKey);
                  return at === -1 ? undefined : arrayOf(readStored())[at];
                }}
              />
              <button
                type="button"
                disabled={index === 0}
                aria-label={strings.moveUpItem(index + 1)}
                onClick={() => {
                  const rows = arrayOf(readStored());
                  rowKeys.current = moveItem(
                    keysOfStored(rows.length),
                    index,
                    index - 1,
                  );
                  onChange(moveItem(rows, index, index - 1));
                }}
              >
                {strings.moveUp}
              </button>
              <button
                type="button"
                disabled={index === items.length - 1}
                aria-label={strings.moveDownItem(index + 1)}
                onClick={() => {
                  const rows = arrayOf(readStored());
                  rowKeys.current = moveItem(
                    keysOfStored(rows.length),
                    index,
                    index + 1,
                  );
                  onChange(moveItem(rows, index, index + 1));
                }}
              >
                {strings.moveDown}
              </button>
              <button
                type="button"
                aria-label={strings.removeItemAt(index + 1)}
                onClick={() => {
                  const rows = arrayOf(readStored());
                  rowKeys.current = keysOfStored(rows.length).filter(
                    (_, i) => i !== index,
                  );
                  onChange(rows.filter((_, i) => i !== index));
                }}
              >
                {strings.removeItem}
              </button>
            </div>
          );
        })}
        {unionItem === undefined ? (
          <button type="button" onClick={() => addRow(initialValue(node.item))}>
            {strings.addItem}
          </button>
        ) : (
          unionItem.branches.map((branch) => (
            <button
              key={branch.type}
              type="button"
              onClick={() => {
                // The new block is the last row; its first empty required field takes the focus (3.4f). The request is
                // kept only when the write made the row: a refused add asks for nothing.
                const empty = firstEmptyRequiredOf(unionItem, branch);
                const rows = items.length + 1;
                addRow(newBlockOf(unionItem, branch));
                focusNext.current =
                  empty !== undefined && arrayOf(readStored()).length >= rows
                    ? {
                        id: empty.reduce(idOfChild, idOfRow(id, items.length)),
                        rows,
                      }
                    : undefined;
              }}
            >
              {strings.addBlock(branch.type)}
            </button>
          ))
        )}
      </fieldset>
    );
  }
  // A block: the fields of its branch, without the discriminator, which is set when the block is added.
  if (node.kind === 'union' && block !== undefined) {
    return (
      <fieldset>
        <legend>{strings.blockType(block.type)}</legend>
        {note !== undefined && <p class="note">{note}</p>}
        {block.fields
          .filter((child) => !child.hidden)
          .map((child) => {
            const key = keyOf(child);
            return (
              <FieldView
                key={key}
                id={idOfChild(id, key)}
                node={child}
                imageMarks={imageMarks}
                value={getPath(value, [key])}
                serverError={undefined}
                disabled={disabled || refused}
                previewOrigin={previewOrigin}
                services={services}
                strings={strings}
                onChange={(next) =>
                  onChange(setPath(readStored(), [key], next))
                }
                readStored={() => getPath(readStored(), [key])}
              />
            );
          })}
      </fieldset>
    );
  }
  const widget = widgetOf(node);
  const Widget = WIDGETS[widget];
  const props: FieldProps = {
    id,
    label: node.label,
    value,
    required: node.required === true,
    nullable: node.nullable === true,
    disabled: disabled || refused,
    note,
    error,
    options: node.kind === 'enum' ? node.options : NO_OPTIONS,
    dateTime: node.kind === 'date' && node.dateTime === true,
    collection: node.kind === 'reference' ? node.collection : undefined,
    thumbnail: thumbnailAddressOf(node, value, previewOrigin),
    services,
    strings,
    onChange: refused
      ? () => undefined
      : (next: unknown) => {
          if (mounted.current) onChange(next);
        },
  };
  return <Widget {...props} />;
}

function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const result = [...items];
  [result[from], result[to]] = [result[to] as T, result[from] as T];
  return result;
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
