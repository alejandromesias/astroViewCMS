// The 422 messages of a document, placed on the field each path names (PHASE-3-DESIGN 5.5, WORKPLAN 3.4e). A path is a
// segment array and is walked as one: a display string such as `blocks[].title` is never parsed back. Keys come from the
// site's content, so the tree is made of Maps and no lookup reads a prototype. Pure.

import type { FieldSegment } from 'cms-contract';
import type { FieldError } from 'preview-protocol';

/** The 422 messages of one document, by path segment. A node's message is the first error whose path names that node. */
export interface ErrorTree {
  /** The message of the first error whose path names this node. A path that ends in a list index names the list. */
  readonly message?: string;
  /** The errors inside this node, by the segment that starts them. */
  readonly within: ReadonlyMap<FieldSegment, ErrorTree>;
}

interface MutableErrorTree {
  message?: string;
  readonly within: Map<FieldSegment, MutableErrorTree>;
}

/** The errors of one document (those whose `key` is `key`), as a tree. A path that ends in a list index names the list: an item
 *  has no field of its own, so its message is the list's (3.4e). */
export function errorTreeOf(
  errors: readonly FieldError[],
  key: string,
): ErrorTree {
  const root: MutableErrorTree = { within: new Map() };
  for (const error of errors) {
    if (error.key !== key) continue;
    let node = root;
    for (const segment of namedBy(error.path)) {
      let child = node.within.get(segment);
      if (child === undefined) {
        child = { within: new Map() };
        node.within.set(segment, child);
      }
      node = child;
    }
    node.message ??= error.message;
  }
  return root;
}

/** The segments an error names: its path, without a list index at the end. */
function namedBy(path: readonly FieldSegment[]): readonly FieldSegment[] {
  const last = path[path.length - 1];
  return typeof last === 'number' ? path.slice(0, -1) : path;
}

/** The message a field shows: its own, else the first message inside it that none of the children it shows takes (`shown`,
 *  the segments of those children). A message that no shown child takes is shown here, not dropped (3.4e). */
export function messageOf(
  tree: ErrorTree | undefined,
  shown: readonly FieldSegment[],
): string | undefined {
  if (tree === undefined) return undefined;
  if (tree.message !== undefined) return tree.message;
  for (const [segment, child] of tree.within) {
    if (shown.includes(segment)) continue;
    const message = firstMessageOf(child);
    if (message !== undefined) return message;
  }
  return undefined;
}

/** Every message under a tree with its path, as JSON of the `[path, message]` pairs, so no path or message runs into another
 *  (3.4g). It changes when a result names other fields or says other things, so a field can tell a new 422 from the one it
 *  showed before (3.4e). Empty when the tree has no message. */
export function signatureOf(tree: ErrorTree | undefined): string {
  const pairs: [readonly FieldSegment[], string][] = [];
  const walk = (node: ErrorTree, path: readonly FieldSegment[]): void => {
    if (node.message !== undefined) pairs.push([path, node.message]);
    for (const [segment, child] of node.within) walk(child, [...path, segment]);
  };
  if (tree !== undefined) walk(tree, []);
  // '' (not '[]') when there is no message: the group reopens only for a result, so an empty one must stay distinct.
  return pairs.length === 0 ? '' : JSON.stringify(pairs);
}

/** The first message of a node, or of anything under it. */
function firstMessageOf(tree: ErrorTree): string | undefined {
  if (tree.message !== undefined) return tree.message;
  for (const child of tree.within.values()) {
    const message = firstMessageOf(child);
    if (message !== undefined) return message;
  }
  return undefined;
}
