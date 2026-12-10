// The blocks of a union (PHASE-3-DESIGN 5.2, WORKPLAN 3.4c). A union is a list of blocks: each block is an object whose
// discriminator names its branch. A block's type is set when the block is added, and is not changed after that (remove
// and add instead). Pure: the form shows the branch a block names; a value that names none is edited as json (5.3).
import type { FieldNode } from 'cms-contract';
import { isEmptyValue } from '../../model/field-values.ts';
import { initialValue } from './initial-value.ts';

/** A union node of the field tree. */
export type UnionNode = Extract<FieldNode, { readonly kind: 'union' }>;
/** One branch of a union: the type of its blocks and their fields. */
export type UnionBranch = UnionNode['branches'][number];

/** The key a field of a block or a group is read by: its own name, which the tree gives every field of an object (3.5d). A
 *  node with no key is not an object's field, and is never read by a name guessed from its path. */
export function keyOf(child: FieldNode): string {
  if (child.key === undefined)
    throw new Error(`a field of an object has no key: ${child.path}`);
  return child.key;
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
          child.required === true && keyOf(child) !== node.discriminator,
      )
      .map((child): [string, unknown] => [keyOf(child), startOf(child)]),
  ];
  return Object.fromEntries(entries);
}

/** The value a required field starts with in a new block. A group holds its own required fields, each at its start, so a
 *  required field inside it is not missing; any other kind starts at its initial value. A json field starts at the empty
 *  value of its JSON type (3.4e), so a non-nullable object shape is not null; a json field with no single type starts at null. */
function startOf(node: FieldNode): unknown {
  if (node.kind !== 'group') return initialValue(node);
  return Object.fromEntries(
    node.fields
      .filter((child) => child.required === true)
      .map((child): [string, unknown] => [keyOf(child), startOf(child)]),
  );
}

/** The keys, from the block down, of the first required field of a new block that holds no value (WORKPLAN 3.4f). A group
 *  is searched whether or not it is required, since the form shows its required fields. Hidden fields are not shown, so
 *  they are not searched. Undefined when every required field has a value. */
export function firstEmptyRequiredOf(
  node: UnionNode,
  branch: UnionBranch,
): readonly string[] | undefined {
  return emptyKeysIn(branch.fields, newBlockOf(node, branch));
}

/** The first empty required key path among `fields`, whose values are in `value`; a group recurses into its own fields. */
function emptyKeysIn(
  fields: readonly FieldNode[],
  value: unknown,
): readonly string[] | undefined {
  for (const child of fields) {
    if (child.hidden) continue;
    const key = keyOf(child);
    const at =
      isRecord(value) && Object.hasOwn(value, key) ? value[key] : undefined;
    if (child.kind === 'group') {
      const inner = emptyKeysIn(child.fields, at);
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
