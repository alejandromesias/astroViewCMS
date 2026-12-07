// The placeholder of a draft image in a render (WORKPLAN 3.4f): an empty or unresolved image shows the bundle's smallest
// image, so that the render succeeds and the render's limits say so. A save's check never uses it (the flag is off there).
import type { ImageMetadata } from 'astro';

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
