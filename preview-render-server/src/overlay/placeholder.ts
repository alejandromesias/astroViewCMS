// The placeholder of a draft image in a render (WORKPLAN 3.4f): an empty or unresolved image shows the bundle's smallest
// image, so that the render succeeds and the render's limits say so. A save's check never uses it (the flag is off there).
import type { ImageMetadata } from 'astro';
import type { ImagePlaceholder } from 'preview-protocol';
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
 * Wraps a draft's data so that a read of an empty string in it is recorded, with its document and path (`context.emptyReads`,
 * 3.4f). An image placeholder claims one of these reads afterwards (`claimPlaceholder`). Only plain objects and arrays are
 * wrapped: a Date keeps its methods. Symbols are read as they are.
 *
 * A frozen draft object would throw here: a Proxy's `get` must return the target's own value for a non-writable,
 * non-configurable property, and a wrapped object is not that value. Nothing freezes draft data today; the draft is
 * parsed and built per render.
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
        if (read === '')
          context.emptyReads.push({ document, path: at, claimed: false });
        return wrap(read, at);
      },
    });
    wrapped.set(value, proxy);
    return proxy;
  };
  return wrap(data, '');
}

/**
 * The image placeholder that an empty `src` in a render takes (3.4f): the newest empty read that no placeholder has taken
 * yet, marked as taken. Its document and path join `context.placeholders` once. Undefined when no read is left, so the
 * placeholder is then unnamed.
 *
 * Astro renders the blocks of a page and then asks the image service for each image, asynchronously. The read that belongs
 * to an image is usually the last one before its request, but with two images in one render, the requests come after the
 * reads of both blocks, so the newest reads are taken first. A non-image empty field read after an image can take a
 * placeholder by mistake: the list names a field the form does not know as an image. The exact field needs a schema marker.
 */
export function claimPlaceholder(
  context: OverlayContext,
): ImagePlaceholder | undefined {
  for (let i = context.emptyReads.length - 1; i >= 0; i--) {
    const read = context.emptyReads[i];
    if (read === undefined || read.claimed) continue;
    read.claimed = true;
    const { document, path } = read;
    if (
      !context.placeholders.some(
        (p) => p.document === document && p.path === path,
      )
    )
      context.placeholders.push({ document, path });
    return { document, path };
  }
  return undefined;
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
