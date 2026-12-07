// The blocks of a union (PHASE-3-DESIGN 5.2, WORKPLAN 3.4c). A union is a list of blocks: each block is an object whose
// discriminator names its branch. A block's type is set when the block is added, and is not changed after that (remove
// and add instead). Pure: the form shows the branch a block names; a value that names none is edited as json (5.3).
import type { FieldNode } from '../../model/field-tree.ts';
import { isEmptyValue } from '../../model/field-values.ts';
import { initialValue } from './initial-value.ts';

/** A union node of the field tree. */
export type UnionNode = Extract<FieldNode, { readonly kind: 'union' }>;
/** One branch of a union: the type of its blocks and their fields. */
export type UnionBranch = UnionNode['branches'][number];

/** The key of a field of a node's branch: a branch's fields are named `<node path>.<key>`. */
export function keyOf(node: FieldNode, child: FieldNode): string {
  return child.path.slice(node.path.length + 1);
}

/** The branch a block names by its discriminator. Undefined when the value is not an object, has no own discriminator, or
 *  names no branch. Keys come from the site's content, so only an own property counts. */
export function branchOf(
  node: UnionNode,
  value: unknown,
): UnionBranch | undefined {
  if (!isRecord(value) || !Object.hasOwn(value, node.discriminator))
    return undefined;
  const type = value[node.discriminator];
  return node.branches.find((branch) => branch.type === type);
}

/** A new block of a branch: its discriminator, and each required field at the value its kind starts from. The block is
 *  added with those values, so the site's check does not answer 422 for a missing required field. The discriminator is not
 *  repeated as a field. */
export function newBlockOf(
  node: UnionNode,
  branch: UnionBranch,
): Record<string, unknown> {
  const entries: [string, unknown][] = [
    [node.discriminator, branch.type],
    ...branch.fields
      .filter(
        (child) =>
          child.required === true && keyOf(node, child) !== node.discriminator,
      )
      .map((child): [string, unknown] => [keyOf(node, child), startOf(child)]),
  ];
  return Object.fromEntries(entries);
}

/** The value a required field starts with in a new block. A group holds its own required fields, each at its start, so a
 *  required field inside it is not missing; any other kind starts at its initial value. A json field has no shape the form
 *  knows, so it starts at null, and a site whose json field refuses null answers 422 until that field is filled. */
function startOf(node: FieldNode): unknown {
  if (node.kind !== 'group') return initialValue(node);
  return Object.fromEntries(
    node.fields
      .filter((child) => child.required === true)
      .map((child): [string, unknown] => [keyOf(node, child), startOf(child)]),
  );
}

/** The keys, from the block down, of the first required field of a new block that holds no value (WORKPLAN 3.4f). A group
 *  is searched whether or not it is required, since the form shows its required fields. Hidden fields are not shown, so
 *  they are not searched. Undefined when every required field has a value. */
export function firstEmptyRequiredOf(
  node: UnionNode,
  branch: UnionBranch,
): readonly string[] | undefined {
  return emptyKeysIn(node, branch.fields, newBlockOf(node, branch));
}

/** The first empty required key path among `fields`, whose values are in `value`; a group recurses into its own fields. */
function emptyKeysIn(
  parent: FieldNode,
  fields: readonly FieldNode[],
  value: unknown,
): readonly string[] | undefined {
  for (const child of fields) {
    if (child.hidden) continue;
    const key = child.path.slice(parent.path.length + 1);
    const at =
      isRecord(value) && Object.hasOwn(value, key) ? value[key] : undefined;
    if (child.kind === 'group') {
      const inner = emptyKeysIn(child, child.fields, at);
      if (inner !== undefined) return [key, ...inner];
    } else if (child.required === true && isEmptyValue(at)) {
      return [key];
    }
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
