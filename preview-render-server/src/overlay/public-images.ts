// The empty-image check of a save (3.5d): an image() field and a field the site marks as a public image (`ui.widget:
// 'public-image'`) must not be empty. The walk reads the editor's field tree (cms-contract), so the save and the form see the
// same fields: a nullable image is its base kind (null passes), a union is followed only through its cmsDiscriminator, and any
// other shape is json and is not checked. The parse also refuses an empty image() ("image not found"); content-api drops that
// issue where this walk reports the same field. Keys come from content: the walk reads only the keys the tree names.
import { type FieldNode, fieldTree } from 'cms-contract';

/** A public-image field of a document that is empty: its path in the document's data, and the message the save gives. */
export interface EmptyPublicImage {
  readonly path: (string | number)[];
  readonly message: string;
}

type Obj = Readonly<Record<string, unknown>>;

/** The public-image fields of one document's data that are empty. `entry` is the collection's entry in schema.json, and
 *  `format` the document's format (a Markdown or MDX draft's data is its frontmatter, given here as `data`). */
export function emptyPublicImages(
  data: unknown,
  entry: unknown,
  format: 'json' | 'md' | 'mdx',
): EmptyPublicImage[] {
  const errors: EmptyPublicImage[] = [];
  const visit = (
    node: FieldNode,
    value: unknown,
    path: (string | number)[],
    where: string,
    field: string,
  ): void => {
    if (value === '' && isImageField(node))
      errors.push({ path, message: `${where}${field} is missing` });
    switch (node.kind) {
      case 'group':
        if (isObject(value)) visitChildren(node.fields, value, path, where);
        return;
      case 'list':
        if (Array.isArray(value))
          for (const [index, item] of value.entries())
            visit(
              node.item,
              item,
              [...path, index],
              where,
              `image ${index + 1}`,
            );
        return;
      case 'union': {
        if (!isObject(value)) return;
        const type = value[node.discriminator];
        const branch = node.branches.find((item) => item.type === type);
        if (branch !== undefined)
          visitChildren(branch.fields, value, path, blockLabelOf(path, type));
        return;
      }
      default:
        return;
    }
  };
  const visitChildren = (
    children: readonly FieldNode[],
    value: Obj,
    path: (string | number)[],
    where: string,
  ): void => {
    for (const child of children) {
      const key = keyOf(child);
      if (Object.hasOwn(value, key))
        visit(child, value[key], [...path, key], where, key);
    }
  };
  const tree = fieldTree({ document: { format }, entry, value: data });
  if (isObject(data)) visitChildren(tree.fields, data, [], '');
  return errors;
}

/** A field that must not be empty: an image(), or a string the site marks as a public image. */
function isImageField(node: FieldNode): boolean {
  return (
    node.kind === 'image' ||
    (node.kind === 'string' && node.publicImage === true)
  );
}

/** The label a union block gets in a list: `Block 3 (cta): `. Empty for a union that is not a list item. */
function blockLabelOf(path: (string | number)[], type: unknown): string {
  const index = path.at(-1);
  if (typeof index !== 'number') return '';
  return `Block ${index + 1} (${String(type)}): `;
}

/** The key of a field from its tree path: the last name, after a dot or a `[]`. */
function keyOf(node: FieldNode): string {
  const match = /(?:\[\]\.|\.)([^.[\]]+)$/.exec(node.path);
  return match?.[1] ?? node.path;
}

function isObject(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
