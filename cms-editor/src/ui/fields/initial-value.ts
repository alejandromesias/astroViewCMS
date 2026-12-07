// The value a new row or a new block starts from, by the kind of its node (WORKPLAN 3.4b, 3.4c). Pure.
import type { FieldNode } from '../../model/field-tree.ts';

/** The value a new row of this node starts from: empty for text and dates, zero, false, the first option of an enum. */
export function initialValue(node: FieldNode): unknown {
  switch (node.kind) {
    case 'group':
      return {};
    case 'list':
      return [];
    case 'boolean':
      return false;
    case 'number':
      return 0;
    case 'enum':
      return node.options[0] ?? '';
    case 'json':
    case 'union':
      return null;
    default:
      return '';
  }
}
