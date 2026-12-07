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
 * Wraps a draft's data so that each read of an empty string in it is recorded, with the draft's document (`context.emptyReads`,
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
  const wrap = (value: unknown): unknown => {
    if (!isPlain(value)) return value;
    const known = wrapped.get(value);
    if (known !== undefined) return known;
    const proxy = new Proxy(value, {
      get(target, key, receiver) {
        const read: unknown = Reflect.get(target, key, receiver);
        if (typeof key === 'symbol') return read;
        if (read === '') context.emptyReads.push({ document, claimed: false });
        return wrap(read);
      },
    });
    wrapped.set(value, proxy);
    return proxy;
  };
  return wrap(data);
}

/**
 * The document of the image placeholder that an empty `src` in a render takes (3.4f): the document of the newest empty read
 * that no placeholder has taken yet, marked as taken. `context.placeholders` gets `{ document, src }` once per document and
 * `src`. Undefined when no read is left, so the placeholder is then unnamed.
 *
 * Astro renders the blocks of a page and then asks the image service for each image, asynchronously, so the newest read is
 * not always the one of the image. The document is the one of the read, which can be another empty field of the same
 * document, or, with two documents with unrelated empty fields in one render, another document. Only the document is
 * named: the field of an image needs a schema marker.
 */
export function claimPlaceholder(
  context: OverlayContext,
  src: string,
): string | undefined {
  for (let i = context.emptyReads.length - 1; i >= 0; i--) {
    const read = context.emptyReads[i];
    if (read === undefined || read.claimed) continue;
    read.claimed = true;
    const { document } = read;
    if (
      !context.placeholders.some(
        (p) => p.document === document && p.src === src,
      )
    )
      context.placeholders.push({ document, src });
    return document;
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
