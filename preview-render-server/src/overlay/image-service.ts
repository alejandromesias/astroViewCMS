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
import { bundlePlaceholder } from './bundle-placeholder.ts';
import { claimPlaceholder } from './placeholder.ts';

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
      const shown = needsPlaceholder(options)
        ? withPlaceholder(options, placeholder())
        : options;
      return service.validateOptions
        ? service.validateOptions(shown, ...rest)
        : shown;
    },
  };
}

/** Whether options give an empty `src` in a render, the one case that takes a placeholder. */
function needsPlaceholder(options: unknown): boolean {
  return srcOf(options) === '' && currentOverlay()?.imagePlaceholders === true;
}

function srcOf(options: unknown): unknown {
  return typeof options === 'object' && options !== null
    ? (options as { src?: unknown }).src
    : undefined;
}

/** The options with the placeholder as `src`, and the render's limit for it: named by the document that `claimPlaceholder`
 *  takes, or unnamed when none is left. A site without an image keeps the options as they are, so its empty `src` still
 *  fails as it did. */
function withPlaceholder(
  options: unknown,
  placeholder: ImageMetadata | undefined,
): unknown {
  const context = currentOverlay();
  const src = srcOf(options);
  if (
    typeof src !== 'string' ||
    placeholder === undefined ||
    context === undefined
  )
    return options;
  const document = claimPlaceholder(context, src);
  context.limits.add(
    document === undefined
      ? 'image-placeholder'
      : imagePlaceholderLimit(document),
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
        'export default wrapService(service);',
      ].join('\n');
    },
  };
}
