// The public-image check of a save (3.5d): a string field the site marks as a public image (`ui.widget: 'public-image'` in
// its schema) must name a file under the site's public/ folder. An empty value and a missing file are errors. Other fields
// are not checked here: an image() field is checked by the parse, and a plain string is not an image. The walk follows the
// schema of one collection, so it only reads keys the schema names (content keys are hostile: own keys only).

/** One public-image field of a document that fails: its path in the document's data, and what is wrong. */
export interface PublicImageError {
  readonly path: (string | number)[];
  readonly message: string;
}

type Obj = Readonly<Record<string, unknown>>;

/** The only `$ref` form that is followed: a name in the root's `$defs`. */
const DEFS = '#/$defs/';

/** The errors of one document's data, checked with the schema of its collection. `exists` says whether a site path names a
 *  file under public/. A missing schema checks nothing. */
export function publicImageErrors(
  data: unknown,
  schema: unknown,
  exists: (file: string) => boolean,
): PublicImageError[] {
  const root: Obj = isObject(schema) ? schema : {};
  const errors: PublicImageError[] = [];
  const visit = (
    value: unknown,
    node: unknown,
    path: (string | number)[],
  ): void => {
    if (!isObject(node)) return;
    const target = resolve(node, root);
    if (target === undefined) return;
    if (isPublicImage(target)) {
      if (typeof value !== 'string') return;
      const message = problemOf(value, exists);
      if (message !== undefined) errors.push({ path, message });
      return;
    }
    const branch = branchOf(target, value);
    if (branch !== undefined) {
      visit(value, branch, path);
      return;
    }
    if (isObject(target.properties) && isObject(value)) {
      for (const key of Object.keys(target.properties))
        if (Object.hasOwn(value, key))
          visit(value[key], target.properties[key], [...path, key]);
      return;
    }
    if (isObject(target.items) && Array.isArray(value))
      for (const [index, item] of value.entries())
        visit(item, target.items, [...path, index]);
  };
  visit(data, schema, []);
  return errors;
}

/** The message of a public-image value that fails, or undefined when it names a file. */
function problemOf(
  value: string,
  exists: (file: string) => boolean,
): string | undefined {
  if (value === '') return 'choose an image';
  return exists(value) ? undefined : 'the image is not in the public folder';
}

function isPublicImage(node: Obj): boolean {
  return isObject(node.ui) && node.ui.widget === 'public-image';
}

/** The schema a `$ref` to a root `$defs` name stands for, with the node's own keys over its target's. */
function resolve(node: Obj, root: Obj): Obj | undefined {
  const { $ref: ref, ...own } = node;
  if (ref === undefined) return node;
  if (typeof ref !== 'string' || !ref.startsWith(DEFS)) return undefined;
  const name = ref.slice(DEFS.length);
  const defs = root.$defs;
  if (!isObject(defs) || !Object.hasOwn(defs, name)) return undefined;
  const target = defs[name];
  return isObject(target) ? { ...target, ...own } : undefined;
}

/** The branch of a discriminated union that the value's discriminator picks (a `cmsDiscriminator` with a string constant
 *  per branch). Undefined for any other node. */
function branchOf(node: Obj, value: unknown): Obj | undefined {
  const discriminator = node.cmsDiscriminator;
  const branches = node.oneOf ?? node.anyOf;
  if (
    typeof discriminator !== 'string' ||
    !Array.isArray(branches) ||
    !isObject(value)
  )
    return undefined;
  for (const branch of branches) {
    if (!isObject(branch) || !isObject(branch.properties)) continue;
    const property = branch.properties[discriminator];
    if (isObject(property) && property.const === value[discriminator])
      return branch;
  }
  return undefined;
}

function isObject(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
