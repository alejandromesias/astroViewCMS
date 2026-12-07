// The field registry (PHASE-3-DESIGN 5.2): the widget of each field node, by its kind. The table is the one place that
// names a widget; the form renders whatever this returns. A kind the editor does not build yet (an image, a reference, a
// union with no block for its value) is a json field for now. Container widgets are rendered recursively by the form.
import type { ComponentType } from 'preact';
import type { FieldNode } from '../../model/field-tree.ts';
import type { FieldProps } from './field-props.ts';
import { JsonField } from './json-field.tsx';
import {
  CheckboxField,
  DateField,
  MarkdownField,
  NumberField,
  PublicImageField,
  SelectField,
  TextAreaField,
  TextLineField,
} from './scalar-fields.tsx';

/** The widgets of scalar fields. A list and a group are rendered by the form itself. */
export type WidgetName =
  | 'text-line'
  | 'public-image'
  | 'text-area'
  | 'markdown'
  | 'select'
  | 'number'
  | 'checkbox'
  | 'date'
  | 'json';

/** A field node a scalar widget renders: every kind but a list and a group. */
export type ScalarNode = Exclude<
  FieldNode,
  { readonly kind: 'list' | 'group' }
>;

/** The widget of a scalar field node, by its kind. */
export function widgetOf(node: ScalarNode): WidgetName {
  switch (node.kind) {
    case 'string':
      return node.publicImage === true ? 'public-image' : 'text-line';
    case 'text':
      return 'text-area';
    case 'markdown':
      return 'markdown';
    case 'enum':
      return 'select';
    case 'number':
      return 'number';
    case 'boolean':
      return 'checkbox';
    case 'date':
      return 'date';
    case 'image':
    case 'reference':
    case 'union':
    case 'json':
      return 'json';
  }
}

/** The component of each widget. */
export const WIDGETS: Readonly<Record<WidgetName, ComponentType<FieldProps>>> =
  {
    'text-line': TextLineField,
    'public-image': PublicImageField,
    'text-area': TextAreaField,
    markdown: MarkdownField,
    select: SelectField,
    number: NumberField,
    checkbox: CheckboxField,
    date: DateField,
    json: JsonField,
  };
