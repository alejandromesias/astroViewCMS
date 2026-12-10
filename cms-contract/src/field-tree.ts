// The field tree (PHASE-3-DESIGN 5.2): a pure function from one collection's schema.json entry, with its `ui` hints,
// and the document's record to the nodes the form renders. The view renders these nodes and never reads JSON Schema.
// The entry is `unknown`, because /api/schema answers it so: every key is checked before it is used, and a shape this
// module does not know becomes a `json` node (the fallback of 5.3), never an error. Schema types are type-only imports.
/** The part of a document's record the tree reads: the format, whether the CMS writes it, and its build-time fields. The
 *  shape of preview-contract's DocumentRecord, which this browser-safe leaf does not import. */
interface TreeRecord {
  readonly format: 'json' | 'md' | 'mdx' | 'yaml' | 'toml' | 'other';
  readonly editable?: false;
  readonly buildTimeFields?: readonly string[];
}

/** A note the form shows beside a field: a build-time field (D1), the body of an MDX document, or a value that does not
 *  match its node, which is then edited as json (5.3). */
type FieldNote =
  | 'applies-after-rebuild'
  | 'body-preview-after-save'
  | 'value-mismatch';

/** Why a whole document is read-only: its collection is listed as read-only, or its format is not written (D13). */
type ReadOnlyReason = 'collection' | 'format';

/** One variant of a union: the constant of its discriminator and the fields of that variant. */
interface UnionBranch {
  readonly type: string;
  readonly fields: readonly FieldNode[];
}

/** One step of a path into a document's value: a key of an object, or the index of a list item (3.5d). Keys are the
 *  schema's own names, which may hold dots or brackets; a path is never re-read from its dotted text. */
export type FieldSegment = string | number;

/** A path into a document's value, from the root (3.5d). */
export type FieldSegments = readonly FieldSegment[];

/** The one JSON type a json node's schema names (`null` ignored). A new json field starts at the empty value of its type,
 *  so a required non-nullable one is not null (3.4e). Absent when the schema names none, or several. */
export type JsonType =
  | 'string'
  | 'number'
  | 'integer'
  | 'boolean'
  | 'object'
  | 'array';

interface FieldBase {
  /** The dotted path (`site.base_url`, `blocks[].title`). `[]` marks a list item, and `''` the whole file. */
  readonly path: string;
  readonly label: string;
  readonly hidden: boolean;
  /** The field's own name in its object, as the schema holds it (`hero.image` for a key with a dot). Absent for the whole
   *  document and for a list item: their value is not read by name (3.5d). */
  readonly key?: string;
  readonly note?: FieldNote;
  /** The field may hold null: its schema is nullable (an `anyOf` of one schema and null), and clearing it writes null. */
  readonly nullable?: true;
  /** The schema requires the field: the form marks it when it is empty. */
  readonly required?: true;
}

/** A node of the field tree, by its `kind` (PHASE-3-DESIGN 5.2). */
export type FieldNode = FieldBase &
  (
    | { readonly kind: 'string'; readonly publicImage?: true }
    | {
        readonly kind: 'text' | 'markdown' | 'image' | 'number' | 'boolean';
      }
    | { readonly kind: 'json'; readonly jsonType?: JsonType }
    | { readonly kind: 'date'; readonly dateTime?: true }
    | { readonly kind: 'enum'; readonly options: readonly string[] }
    | { readonly kind: 'reference'; readonly collection: string }
    | { readonly kind: 'list'; readonly item: FieldNode }
    | { readonly kind: 'group'; readonly fields: readonly FieldNode[] }
    | {
        readonly kind: 'union';
        readonly discriminator: string;
        readonly branches: readonly UnionBranch[];
      }
  );

/** The field tree of one document. */
export interface FieldTree {
  /** The fields in the schema's order. A document with no usable schema has one `json` node for the whole file. */
  readonly fields: readonly FieldNode[];
  /** The body of a Markdown or MDX document: one more `markdown` node, outside its data. */
  readonly body?: FieldNode;
  /** Set when the whole document is read-only: every widget is disabled and the reason is shown. */
  readonly readOnly?: ReadOnlyReason;
}

/** What a field tree is built from. */
interface FieldTreeInput {
  /** The document's record in documents.json: its format, its `editable` flag and its build-time fields. */
  readonly document: Pick<
    TreeRecord,
    'format' | 'editable' | 'buildTimeFields'
  >;
  /** The document's collection in schema.json, as /api/schema answers it; undefined when the collection has none. */
  readonly entry: unknown;
  /** The document's data, when the caller has it. Only the line-break rule of string fields reads it. */
  readonly value?: unknown;
}

type Obj = Readonly<Record<string, unknown>>;

/** The `buildTimeFields` entry that covers the whole file (D1). */
const WHOLE_FILE = '*';
/** The only `$ref` form that is followed: a name in the root's `$defs`. */
const DEFS = '#/$defs/';
const LINE_BREAK = /[\r\n]/;

/** What the walk shares: the schema root for `$ref`, the build-time fields and the paths whose value holds a line break. */
interface Context {
  readonly root: Obj;
  readonly buildTime: readonly string[];
  readonly multiline: ReadonlySet<string>;
}

/** The field tree of one document. Pure: the same input always gives the same tree. */
export function fieldTree(input: FieldTreeInput): FieldTree {
  const { document: record, entry, value } = input;
  const schema = schemaOf(entry);
  const ctx: Context = {
    root: schema ?? {},
    buildTime: record.buildTimeFields ?? [],
    multiline: multilinePaths(value),
  };
  const root =
    schema === undefined
      ? undefined
      : buildNode(
          schema,
          { path: '', label: 'Document', at: value, required: false },
          ctx,
          new Set(),
        );
  const body = bodyOf(record.format, ctx);
  const readOnly = readOnlyOf(record.editable, entry);
  return {
    fields:
      root?.kind === 'group' ? root.fields : [jsonNode('', 'Document', ctx)],
    ...(body === undefined ? {} : { body }),
    ...(readOnly === undefined ? {} : { readOnly }),
  };
}

/** The schema of an entry, when the entry is an object and its `schema` is an object. */
function schemaOf(entry: unknown): Obj | undefined {
  if (!isObject(entry)) return undefined;
  const schema: unknown = entry.schema;
  return isObject(schema) ? schema : undefined;
}

/** Why the document is read-only, if it is: its collection is listed as read-only, else its format is not written. */
function readOnlyOf(
  editable: false | undefined,
  entry: unknown,
): ReadOnlyReason | undefined {
  if (isObject(entry) && entry.readOnly === true) return 'collection';
  return editable === false ? 'format' : undefined;
}

/** The body node of a Markdown or MDX document. The MDX form says its preview comes after a save. */
function bodyOf(
  format: TreeRecord['format'],
  ctx: Context,
): FieldNode | undefined {
  if (format !== 'md' && format !== 'mdx') return undefined;
  const note =
    noteOf('body', ctx) ??
    (format === 'mdx' ? 'body-preview-after-save' : undefined);
  return {
    kind: 'markdown',
    path: 'body',
    label: 'Body',
    hidden: false,
    ...noteField(note),
  };
}

/** Where a node sits: its path and label, its value when the caller has one (undefined when there is none), and whether
 *  the schema requires it. */
interface Slot {
  /** The field's own name, for a field of an object (its key); absent for a list item (3.5d). */
  readonly key?: string;
  readonly path: string;
  readonly label: string;
  readonly at: unknown;
  readonly required: boolean;
}

/** The node of a schema node at a slot. A value that does not fit the node's kind makes the node json, with a note (5.3). */
function buildNode(
  node: unknown,
  slot: Slot,
  ctx: Context,
  refs: ReadonlySet<string>,
): FieldNode {
  const built = nodeOf(node, slot, ctx, refs);
  const fitted = fits(built, slot.at) ? built : valueMismatch(built);
  return {
    ...fitted,
    ...(slot.required ? { required: true } : {}),
    ...(slot.key === undefined ? {} : { key: slot.key }),
  };
}

/** The node of a schema node at a slot, before the value is checked. */
function nodeOf(
  node: unknown,
  slot: Slot,
  ctx: Context,
  refs: ReadonlySet<string>,
): FieldNode {
  if (!isObject(node)) return jsonNode(slot.path, slot.label, ctx);
  const ref = refOf(node);
  // A `$ref` already followed on this path is a cycle: the recursive part is the json fallback.
  const target =
    ref !== undefined && refs.has(ref) ? undefined : resolve(node, ctx.root);
  if (target === undefined) return jsonNode(slot.path, slot.label, ctx);
  const ui = uiOf(target, ctx.root);
  const base: FieldBase = {
    path: slot.path,
    label: typeof ui.label === 'string' ? ui.label : slot.label,
    hidden: ui.hidden === true,
    ...noteField(noteOf(slot.path, ctx)),
  };
  return shape(
    target,
    base,
    slot.at,
    ctx,
    ref === undefined ? refs : new Set(refs).add(ref),
  );
}

/** The node of a resolved schema node (PHASE-3-DESIGN 5.2). A nullable schema is its non-null schema, with `nullable`. */
function shape(
  target: Obj,
  base: FieldBase,
  at: unknown,
  ctx: Context,
  refs: ReadonlySet<string>,
): FieldNode {
  const inner = nullableInner(target, ctx.root);
  if (inner === undefined) return shapeOfType(target, base, at, ctx, refs);
  // The hints of a nullable field sit on its wrapper (applyUiHints puts them there, 3.5d). The inner schema takes them, as
  // uiOf reads them, so its kind sees the same widget: a hinted image is a public image whether or not it is nullable.
  const hinted = isObject(target.ui)
    ? {
        ...inner,
        ui: { ...(isObject(inner.ui) ? inner.ui : {}), ...target.ui },
      }
    : inner;
  return { ...shapeOfType(hinted, base, at, ctx, refs), nullable: true };
}

/** The node of a schema node that is not nullable, by its shape. Any shape the table does not name is json. */
function shapeOfType(
  target: Obj,
  base: FieldBase,
  at: unknown,
  ctx: Context,
  refs: ReadonlySet<string>,
): FieldNode {
  if (target.oneOf !== undefined || target.anyOf !== undefined)
    return union(target, base, at, ctx, refs);
  const type = singleType(target.type);
  // A marker (`cms`) or an enum belongs to a string only; on any other type it makes the field json.
  if (
    (target.cms !== undefined || target.enum !== undefined) &&
    type !== 'string'
  )
    return jsonOf(base, target);
  switch (type) {
    case 'string':
      return stringNode(target, base, ctx);
    case 'boolean':
      return { ...base, kind: 'boolean' };
    case 'number':
    case 'integer':
      return { ...base, kind: 'number' };
    case 'array':
      return isObject(target.items)
        ? {
            ...base,
            kind: 'list',
            // The items are not checked one by one: a list's value is checked as an array, the items are not.
            item: buildNode(
              target.items,
              {
                path: `${base.path}[]`,
                label: base.label,
                at: undefined,
                required: false,
              },
              ctx,
              refs,
            ),
          }
        : jsonOf(base, target);
    case 'object':
      return isObject(target.properties)
        ? {
            ...base,
            kind: 'group',
            fields: fieldsOf(
              target.properties,
              base.path,
              ctx,
              refs,
              at,
              requiredOf(target),
            ),
          }
        : jsonOf(base, target);
    default:
      return jsonOf(base, target);
  }
}

/** A string: its `cms` marker or its enum decides the kind; `ui.widget` or a line break picks the text widget. */
function stringNode(target: Obj, base: FieldBase, ctx: Context): FieldNode {
  if (target.cms !== undefined) return cmsNode(target, base);
  if (target.enum !== undefined) {
    const options = stringsOf(target.enum);
    return options === undefined
      ? jsonOf(base, target)
      : { ...base, kind: 'enum', options };
  }
  const ui: unknown = target.ui;
  const widget = isObject(ui) ? ui.widget : undefined;
  if (widget === 'markdown') return { ...base, kind: 'markdown' };
  if (widget === 'public-image')
    return { ...base, kind: 'string', publicImage: true };
  if (widget === 'textarea' || ctx.multiline.has(base.path))
    return { ...base, kind: 'text' };
  return { ...base, kind: 'string' };
}

/** The `cms` marker of a string: a date, an image, or a reference to a collection. Any other marker is json. */
function cmsNode(target: Obj, base: FieldBase): FieldNode {
  if (target.cms === 'date')
    return target.format === 'date-time'
      ? { ...base, kind: 'date', dateTime: true }
      : { ...base, kind: 'date' };
  if (target.cms === 'image') return { ...base, kind: 'image' };
  if (target.cms === 'reference' && typeof target.collection === 'string') {
    return { ...base, kind: 'reference', collection: target.collection };
  }
  return jsonOf(base, target);
}

/** A `oneOf` with a `cmsDiscriminator`: each branch is an object whose discriminator is a string constant. */
function union(
  target: Obj,
  base: FieldBase,
  at: unknown,
  ctx: Context,
  refs: ReadonlySet<string>,
): FieldNode {
  const discriminator: unknown = target.cmsDiscriminator;
  const branches: unknown = target.oneOf;
  if (
    typeof discriminator !== 'string' ||
    !Array.isArray(branches) ||
    branches.length === 0
  ) {
    return jsonOf(base, target);
  }
  const variants: UnionBranch[] = [];
  for (const branch of branches) {
    if (!isObject(branch) || !isObject(branch.properties))
      return jsonOf(base, target);
    const type = constOf(branch.properties, discriminator);
    if (type === undefined) return jsonOf(base, target);
    // The discriminator stays in the branch but hidden: a change of type is not offered (3.4c), and hidden keeps the value.
    const discriminatorPath = joinPath(base.path, discriminator);
    variants.push({
      type,
      fields: fieldsOf(
        branch.properties,
        base.path,
        ctx,
        refs,
        at,
        requiredOf(branch),
      ).map((node) =>
        node.path === discriminatorPath ? { ...node, hidden: true } : node,
      ),
    });
  }
  return { ...base, kind: 'union', discriminator, branches: variants };
}

/** The fields of an object's properties, in their order. A property whose schema is not an object is a json field. */
function fieldsOf(
  properties: Obj,
  prefix: string,
  ctx: Context,
  refs: ReadonlySet<string>,
  at: unknown,
  required: readonly string[],
): FieldNode[] {
  return Object.entries(properties).map(([key, child]) =>
    buildNode(
      child,
      {
        path: joinPath(prefix, key),
        label: readableLabel(key),
        at: isObject(at) && Object.hasOwn(at, key) ? at[key] : undefined,
        required: required.includes(key),
        key,
      },
      ctx,
      refs,
    ),
  );
}

/** A `$ref` followed into the root's `$defs`. The node's own keywords (a `ui`, say) win over the target's. */
function resolve(node: Obj, root: Obj): Obj | undefined {
  const { $ref: ref, ...own } = node;
  if (ref === undefined) return node;
  if (typeof ref !== 'string' || !ref.startsWith(DEFS)) return undefined;
  const name = ref.slice(DEFS.length);
  const defs: unknown = root.$defs;
  if (!isObject(defs) || !Object.hasOwn(defs, name)) return undefined;
  const target: unknown = defs[name];
  if (!isObject(target)) return undefined;
  // The referencing node's keywords win, but its ui merges with the target's: a widget in $defs survives a node that sets
  // only other hints (3.5d). The node's keys win on conflict.
  if (isObject(own.ui) && isObject(target.ui))
    return { ...target, ...own, ui: { ...target.ui, ...own.ui } };
  return { ...target, ...own };
}

/** The one JSON type a node names, ignoring `null` (a nullable field). Undefined when there is none or several. */
function singleType(type: unknown): string | undefined {
  const names: unknown[] = Array.isArray(type) ? type : [type];
  const others = names.filter((name) => name !== 'null');
  const [only] = others;
  return others.length === 1 && typeof only === 'string' ? only : undefined;
}

/** The `$ref` a node follows: its own, or the one of its non-null branch when the node is nullable, so that a cycle
 *  through a nullable field is cut too (5.3). */
function refOf(node: Obj): string | undefined {
  if (typeof node.$ref === 'string') return node.$ref;
  const branches: unknown = node.anyOf ?? node.oneOf;
  if (!Array.isArray(branches) || branches.length !== 2) return undefined;
  const [first, second] = branches;
  const other = isNullSchema(first)
    ? second
    : isNullSchema(second)
      ? first
      : undefined;
  return isObject(other) && typeof other.$ref === 'string'
    ? other.$ref
    : undefined;
}

/** The non-null schema of a nullable one (PHASE-3-DESIGN 5.2): an `anyOf` or `oneOf` of one schema and `{type: "null"}`
 *  (Zod 4's `.nullable()`), or a `type` list that holds "null". Undefined when the schema is not nullable. */
function nullableInner(target: Obj, root: Obj): Obj | undefined {
  const types: unknown = target.type;
  if (Array.isArray(types) && types.includes('null'))
    return { ...target, type: types.filter((name) => name !== 'null') };
  const branches: unknown = target.anyOf ?? target.oneOf;
  if (!Array.isArray(branches) || branches.length !== 2) return undefined;
  const [first, second] = branches;
  const other = isNullSchema(first)
    ? second
    : isNullSchema(second)
      ? first
      : undefined;
  if (!isObject(other) || isNullSchema(other)) return undefined;
  return resolve(other, root) ?? {};
}

/** The `ui` hints of a schema node. A nullable node may carry them on its non-null schema instead. */
function uiOf(target: Obj, root: Obj): Obj {
  if (isObject(target.ui)) return target.ui;
  const inner = nullableInner(target, root);
  return inner !== undefined && isObject(inner.ui) ? inner.ui : {};
}

function isNullSchema(value: unknown): boolean {
  return isObject(value) && value.type === 'null';
}

/** The names a schema lists as required. A missing or odd `required` lists none. */
function requiredOf(target: Obj): readonly string[] {
  return Array.isArray(target.required) ? target.required.filter(isString) : [];
}

/** Whether a value fits a node's kind. An absent value fits any node; a null fits a nullable one (and a json node). */
function fits(node: FieldNode, value: unknown): boolean {
  if (value === undefined || node.kind === 'json') return true;
  if (value === null) return node.nullable === true;
  switch (node.kind) {
    case 'enum':
      return typeof value === 'string' && node.options.includes(value);
    case 'number':
      return typeof value === 'number';
    case 'boolean':
      return typeof value === 'boolean';
    case 'list':
      return Array.isArray(value);
    case 'group':
    case 'union':
      return isObject(value);
    default:
      return typeof value === 'string';
  }
}

/** The json node of a field whose value does not fit its kind: edited as json, with the note that says why (5.3). */
function valueMismatch(node: FieldNode): FieldNode {
  return {
    kind: 'json',
    path: node.path,
    label: node.label,
    hidden: node.hidden,
    note: 'value-mismatch',
  };
}

/** The strings of an enum, or undefined when it is empty or holds a value that is not a string. */
function stringsOf(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const strings = value.filter(isString);
  return strings.length === value.length ? strings : undefined;
}

/** The constant of a discriminator, when the object has that property as its own and the property is a string constant. */
function constOf(properties: Obj, key: string): string | undefined {
  if (!Object.hasOwn(properties, key)) return undefined;
  const property: unknown = properties[key];
  return isObject(property) && typeof property.const === 'string'
    ? property.const
    : undefined;
}

/** A key made readable: `meta_title` becomes "Meta title" (PHASE-3-DESIGN 5.2). */
function readableLabel(key: string): string {
  const words = key.replace(/[_-]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The paths, in the schema's notation, of every string in `value` that holds a line break. */
function multilinePaths(value: unknown): ReadonlySet<string> {
  const paths = new Set<string>();
  const visit = (node: unknown, path: string): void => {
    if (typeof node === 'string') {
      if (LINE_BREAK.test(node)) paths.add(path);
    } else if (Array.isArray(node)) {
      for (const item of node) visit(item, `${path}[]`);
    } else if (isObject(node)) {
      for (const [key, child] of Object.entries(node))
        visit(child, joinPath(path, key));
    }
  };
  visit(value, '');
  return paths;
}

/** A json node of a schema node the form does not understand. Its JSON type is kept when the schema names one (3.4e). */
function jsonOf(base: FieldBase, target: Obj): FieldNode {
  const jsonType = jsonTypeOf(target);
  return jsonType === undefined
    ? { ...base, kind: 'json' }
    : { ...base, kind: 'json', jsonType };
}

/** The JSON type of a schema node, when it names one of the types a json node starts from (3.4e). */
function jsonTypeOf(target: Obj): JsonType | undefined {
  const type = singleType(target.type);
  return JSON_TYPES.find((name) => name === type);
}

const JSON_TYPES: readonly JsonType[] = [
  'string',
  'number',
  'integer',
  'boolean',
  'object',
  'array',
];

/** The node of a field that is not understood: a json editor for that field alone (PHASE-3-DESIGN 5.3). */
function jsonNode(path: string, label: string, ctx: Context): FieldNode {
  return {
    kind: 'json',
    path,
    label,
    hidden: false,
    ...noteField(noteOf(path, ctx)),
  };
}

/** The note of a field read at build time, if it is one. */
function noteOf(path: string, ctx: Context): FieldNote | undefined {
  return isBuildTime(path, ctx.buildTime) ? 'applies-after-rebuild' : undefined;
}

/** Whether a field is read at build time: the whole file is listed, or the field is listed, lies under a listed field,
 *  or holds one. The whole document's node (path '') is one when any field is listed. */
function isBuildTime(path: string, listed: readonly string[]): boolean {
  if (listed.includes(WHOLE_FILE)) return true;
  if (path === '') return listed.length > 0;
  return listed.some((field) => within(field, path) || within(path, field));
}

/** Whether `child` is `parent` or lies under it: `a.b` under `a`, and `a[].b` under `a[]` or `a`. */
function within(child: string, parent: string): boolean {
  return (
    child === parent ||
    child.startsWith(`${parent}.`) ||
    child.startsWith(`${parent}[]`)
  );
}

/** The note as an optional property, so that a field with no note has no `note` key at all. */
function noteField(note: FieldNote | undefined): { readonly note?: FieldNote } {
  return note === undefined ? {} : { note };
}

function joinPath(prefix: string, key: string): string {
  return prefix === '' ? key : `${prefix}.${key}`;
}

/** A JSON object: a plain object that is not an array. `null` is not one. */
function isObject(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}
