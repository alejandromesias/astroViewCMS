// Media-map images bypass the image optimizer (SYSTEM-DESIGN.md D12). Draft
// images come from the request's media map and are rendered as-is: their URL
// never reaches Astro's `/_image` endpoint, so a URL chosen by whoever sends
// the request can't make the preview node fetch an arbitrary address. The
// site's own image service handles everything else.
import type { ImageMetadata } from 'astro';
import type { Plugin } from 'vite';
import { imagePlaceholderLimit } from 'preview-protocol';
import { currentOverlay } from './context.ts';
import { isMediaMetadata } from './media.ts';
import { placeholderOf } from './placeholder.ts';

interface ImageServiceLike {
  getURL: (options: unknown, imageConfig: unknown) => string | Promise<string>;
  validateOptions?: (options: unknown, ...rest: unknown[]) => unknown;
  [key: string]: unknown;
}

/** The site's image service, except that `getURL` returns the `src` of
 *  media-map metadata unchanged, and a render shows the placeholder for an
 *  empty `src` (3.4f). `images` is the bundle's, for the placeholder. */
export function wrapService<T extends ImageServiceLike>(
  service: T,
  images: Readonly<Record<string, ImageMetadata>>,
): T {
  const placeholder = placeholderOf(images);
  return {
    ...service,
    getURL: (options, imageConfig) => {
      const src = (options as { src?: unknown } | undefined)?.src;
      return isMediaMetadata(src)
        ? src.src
        : service.getURL(options, imageConfig);
    },
    validateOptions: (options, ...rest) => {
      const shown = withPlaceholder(options, placeholder);
      return service.validateOptions
        ? service.validateOptions(shown, ...rest)
        : shown;
    },
  };
}

/** The options with the placeholder as `src` when a render gives an empty one. The limit names the draft document and the
 *  field of the last empty string the render read, or stays unnamed when it read none. Other options pass unchanged, so
 *  a save's check and a site without an image still fail as they did. */
function withPlaceholder(
  options: unknown,
  placeholder: ImageMetadata | undefined,
): unknown {
  const src =
    typeof options === 'object' && options !== null
      ? (options as { src?: unknown }).src
      : undefined;
  if (src !== '' || placeholder === undefined) return options;
  const context = currentOverlay();
  if (context?.imagePlaceholders !== true) return options;
  const { emptyRead } = context;
  context.limits.add(
    emptyRead === undefined
      ? 'image-placeholder'
      : imagePlaceholderLimit(emptyRead.document, emptyRead.path),
  );
  return { ...(options as object), src: { ...placeholder } };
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
        'import { images } from "virtual:preview-site";',
        'export default wrapService(service, images);',
      ].join('\n');
    },
  };
}
