// Field paths into a document's value (PHASE-3-DESIGN 5.4). A path is the list of keys from the root,
// for example ['tags', 0, 'name']. Keys come from the site's content, so they are hostile
// (DOCS/Guidelines/IMPLEMENTATION-RECOMMENDATIONS.md, 1): a refused key never reaches the prototype,
// and a lookup sees own properties only.

export type FieldPath = readonly (string | number)[];

/** Keys refused in any path. Assigning through them would change a prototype or call an Object.prototype member. */
const REFUSED_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'constructor',
  'toString',
]);

/** Whether a key is refused in any path. A field with such a key is shown read-only, since the editor cannot write it (3.4a review). */
export function isRefusedKey(name: string): boolean {
  return REFUSED_KEYS.has(name);
}

const isNode = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** The value at `path`, or undefined when a key is absent or refused, or a step is not an object. */
export function getPath(root: unknown, path: FieldPath): unknown {
  let node: unknown = root;
  for (const key of path) {
    const name = String(key);
    if (!isNode(node) || REFUSED_KEYS.has(name) || !Object.hasOwn(node, name))
      return undefined;
    node = node[name];
  }
  return node;
}

/** A copy of `root` with `value` at `path`. The containers on the path are copied and every other key is
 *  kept as it is, including keys the schema does not know. A missing container is created: an array for a
 *  number key, an object for a string key. A scalar on the way down is replaced by a container, so callers
 *  must pass only paths the field tree produced. Throws, before anything is copied, when a key is refused. */
export function setPath(
  root: unknown,
  path: FieldPath,
  value: unknown,
): unknown {
  for (const key of path) {
    const name = String(key);
    if (REFUSED_KEYS.has(name)) throw new Error(`refused path key "${name}"`);
  }
  return setAt(root, path, value);
}

function setAt(node: unknown, path: FieldPath, value: unknown): unknown {
  const [key, ...rest] = path;
  if (key === undefined) return value;
  const name = String(key);
  const child =
    isNode(node) && Object.hasOwn(node, name) ? node[name] : undefined;
  const parent = copyContainer(node, key);
  // Reflect.set, because `object` has no index signature. Refused keys were rejected in setPath already.
  Reflect.set(parent, name, setAt(child, rest, value));
  return parent;
}

/** A shallow copy of a container that keeps its kind: an array stays an array, an object stays an object.
 *  A missing container becomes an array for a number key and an object otherwise. */
function copyContainer(node: unknown, key: string | number): object {
  if (Array.isArray(node)) return [...node];
  if (isNode(node)) return { ...node };
  return typeof key === 'number' ? [] : {};
}
