// What a form needs from a document's value (PHASE-3-DESIGN 5.3 and 5.5): where a field's value sits in the draft, the keys
// the schema does not name ("Other fields"), the empty check of a required field, the text of a json field, and the 422
// messages of each field. Pure. Keys come from the site's content, so they are hostile: lookups go through Map.

import type { FieldSegment } from 'cms-contract';
import type { FieldError } from 'preview-protocol';
import type { FieldPath } from './paths.ts';

/** A Markdown or MDX document: its value is `{ data, body }`, and its fields are in `data`. */
export function isMarkdown(format: string): boolean {
  return format === 'md' || format === 'mdx';
}

/** The path of a field's value in the draft, from the field's own key (3.5d). A field with no key is the whole file: the
 *  value itself, at the empty path. A key of '' is a field like any other. */
export function fieldPathOf(
  markdown: boolean,
  key: string | undefined,
): FieldPath {
  if (key === undefined) return [];
  return markdown ? ['data', key] : [key];
}

/** The data of a document's value: a Markdown document's `data`, else the value itself. */
export function dataOf(markdown: boolean, value: unknown): unknown {
  if (!markdown) return value;
  return isRecord(value) ? value.data : undefined;
}

/** The keys of the data that the schema does not name, in the data's order. Data that is not an object has none. */
export function otherKeysOf(
  data: unknown,
  named: ReadonlySet<string>,
): string[] {
  if (!isRecord(data)) return [];
  return Object.keys(data).filter((key) => !named.has(key));
}

/** Whether a required field is empty: nothing, null or the empty text. A zero or a false is a value. */
export function isEmptyValue(value: unknown): boolean {
  return value === undefined || value === null || value === '';
}

/** The text of a json field: the value, pretty-printed. An absent value is the empty text. */
export function jsonTextOf(value: unknown): string {
  return value === undefined ? '' : (JSON.stringify(value, null, 2) ?? '');
}

/** A json field's text, parsed. The message is the parser's, for the field to show. */
export function parseJsonText(
  text: string,
):
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly message: string } {
  try {
    const value: unknown = JSON.parse(text);
    return { ok: true, value };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

/** The 422 messages of one document, by the raw first segment of each path: the field's own key, or undefined for the whole
 *  document (a path with no segment). A key of '' is kept apart from the whole document (3.5d). The first message of a
 *  field wins. A path inside a field names that field. */
export function messagesOf(
  errors: readonly FieldError[],
  key: string,
): ReadonlyMap<FieldSegment | undefined, string> {
  const messages = new Map<FieldSegment | undefined, string>();
  for (const error of errors) {
    if (error.key !== key) continue;
    const [first] = error.path;
    if (!messages.has(first)) messages.set(first, error.message);
  }
  return messages;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
