// The placeholder of a draft image in a render (WORKPLAN 3.4f): an empty or unresolved image shows the bundle's smallest
// image, so that the render succeeds and the render's limits say so. A save's check never uses it (the flag is off there).
import type { ImageMetadata } from 'astro';
import type { OverlayContext } from './context.ts';

/** The bundle's smallest image by its area; on a tie, the first path in order. Undefined when the bundle has no image. */
export function placeholderOf(
  images: Readonly<Record<string, ImageMetadata>>,
): ImageMetadata | undefined {
  let smallest: ImageMetadata | undefined;
  for (const path of Object.keys(images).sort()) {
    const image = images[path];
    if (image === undefined) continue;
    if (
      smallest === undefined ||
      image.width * image.height < smallest.width * smallest.height
    )
      smallest = image;
  }
  return smallest;
}

/**
 * Wraps a draft's data so that a read of an empty string in it records where the read was (`context.emptyRead`, 3.4f).
 * The site's <Image> takes its `src` from a field it has just read, so the last empty read before Astro asks for an empty
 * image names that field. Only plain objects and arrays are wrapped: a Date keeps its methods. Symbols are read as they are.
 */
export function traceEmptyReads(
  data: unknown,
  document: string,
  context: OverlayContext,
): unknown {
  const wrapped = new WeakMap<object, unknown>();
  const wrap = (value: unknown, path: string): unknown => {
    if (!isPlain(value)) return value;
    const known = wrapped.get(value);
    if (known !== undefined) return known;
    const proxy = new Proxy(value, {
      get(target, key, receiver) {
        const read: unknown = Reflect.get(target, key, receiver);
        if (typeof key === 'symbol') return read;
        const at = pathOf(path, key, Array.isArray(target));
        if (read === '') context.emptyRead = { document, path: at };
        return wrap(read, at);
      },
    });
    wrapped.set(value, proxy);
    return proxy;
  };
  return wrap(data, '');
}

/** A plain object or an array: the values a draft holds, as the schema parse builds them. */
function isPlain(value: unknown): value is object {
  if (Array.isArray(value)) return true;
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

/** The path of a key under `parent`: `a.b` for an object, `a[0]` for an array item. */
function pathOf(parent: string, key: string, inArray: boolean): string {
  if (inArray) return `${parent}[${key}]`;
  return parent === '' ? key : `${parent}.${key}`;
}
