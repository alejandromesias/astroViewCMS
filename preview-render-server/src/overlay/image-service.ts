// Media-map images bypass the image optimizer (SYSTEM-DESIGN.md D12). Draft
// images come from the request's media map and are rendered as-is: their URL
// never reaches Astro's `/_image` endpoint, so a URL chosen by whoever sends
// the request can't make the preview node fetch an arbitrary address. The
// site's own image service handles everything else.
import type { ImageMetadata } from 'astro';
import type { Plugin } from 'vite';
import { currentOverlay, type OverlayContext } from './context.ts';
import { bundlePlaceholder } from './bundle-placeholder.ts';
import { isMediaMetadata } from './media.ts';
import { addPlaceholder } from './placeholder.ts';

interface ImageServiceLike {
  getURL: (options: unknown, imageConfig: unknown) => string | Promise<string>;
  validateOptions?: (options: unknown, ...rest: unknown[]) => unknown;
  [key: string]: unknown;
}

/** The site's image service, except that `getURL` returns the `src` of
 *  media-map metadata unchanged, and a render shows the placeholder for an
 *  empty `src` (3.4f). `placeholder` gives the bundle's, and is read only for
 *  an empty `src` in a render: any other request runs the site's service as
 *  it did before. */
export function wrapService<T extends ImageServiceLike>(
  service: T,
  placeholder: () => ImageMetadata | undefined = bundlePlaceholder,
): T {
  return {
    ...service,
    getURL: (options, imageConfig) => {
      const src = (options as { src?: unknown } | undefined)?.src;
      return isMediaMetadata(src)
        ? src.src
        : service.getURL(options, imageConfig);
    },
    validateOptions: (options, ...rest) => {
      const context = placeholderContextOf(options);
      const image = context === undefined ? undefined : placeholder();
      const shown =
        context === undefined || image === undefined
          ? options
          : withPlaceholder(context, image, options);
      return service.validateOptions
        ? service.validateOptions(shown, ...rest)
        : shown;
    },
  };
}

/** The render's overlay, when `options` give an empty `src` in a render with placeholders on: the one case that takes a
 *  placeholder. Undefined otherwise. */
function placeholderContextOf(options: unknown): OverlayContext | undefined {
  const context = currentOverlay();
  return srcOf(options) === '' && context?.imagePlaceholders === true
    ? context
    : undefined;
}

function srcOf(options: unknown): unknown {
  return typeof options === 'object' && options !== null
    ? (options as { src?: unknown }).src
    : undefined;
}

/** The options with the placeholder as `src`. The render's placeholders and its limit record the empty `src`; the limit is
 *  bare, since a placeholder names no document (3.4f). */
function withPlaceholder(
  context: OverlayContext,
  image: ImageMetadata,
  options: unknown,
): unknown {
  addPlaceholder(context, '');
  context.limits.add('image-placeholder');
  return { ...(options as object), src: { ...image } };
}

const PREFIX = '\0preview-image-service:';

/** Vite plugin: for the server build, `virtual:image-service` (which Astro
 *  resolves to the site's service) becomes a module that wraps that service. */
export function previewImageService({
  wrapperFile,
}: {
  wrapperFile: string;
}): Plugin {
  return {
    name: 'preview-render-server:image-service',
    enforce: 'pre',
    async resolveId(id, importer, options) {
      if (id !== 'virtual:image-service' || this.environment?.name === 'client')
        return;
      const original = await this.resolve(id, importer, {
        ...options,
        skipSelf: true,
      });
      return original ? `${PREFIX}${original.id}` : undefined;
    },
    load(id) {
      if (!id.startsWith(PREFIX)) return;
      return [
        `import service from ${JSON.stringify(id.slice(PREFIX.length))};`,
        `import { wrapService } from ${JSON.stringify(wrapperFile.replaceAll('\\', '/'))};`,
        'export default wrapService(service);',
      ].join('\n');
    },
  };
}
