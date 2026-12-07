// The bundle's placeholder image for an empty image in a render (3.4f). The content API sets it when it is created, since it
// has the bundle's images; the image service reads it when Astro asks for an empty `src`. It is a slot, not an import: an
// import of the bundle's images from the image service changed the island counter of every render (3.4f review).
import type { ImageMetadata } from 'astro';

let placeholder: ImageMetadata | undefined;

/** Sets the bundle's placeholder, or clears it with undefined. */
export function setBundlePlaceholder(image: ImageMetadata | undefined): void {
  placeholder = image;
}

/** The bundle's placeholder, or undefined before a content API has been created (or for a bundle with no image). */
export function bundlePlaceholder(): ImageMetadata | undefined {
  return placeholder;
}
