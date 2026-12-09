// The `astro:content` API as site code sees it in a preview build: the real
// module's data with the request's draft overlay applied (SYSTEM-DESIGN.md
// D2, D3, D4, D5, D10). Built as a factory so tests can hand it fakes; the
// binding to the real module is content-shim.ts.

import posix from 'node:path/posix';
import type { ImageMetadata } from 'astro';
import { errorMessage } from '../error-message.ts';
import type { CollectionInfo, SchemaHooks } from '../schema/stubs-flavor2.ts';
import { setBundlePlaceholder } from './bundle-placeholder.ts';
import type { OverlayContext } from './context.ts';
import { currentOverlay, hasDocument } from './context.ts';
import { reviveDates } from './dates.ts';
import type { FieldIssue } from './errors.ts';
import { DraftError } from './errors.ts';
import { DATA_PREFIX, entryKey, splitKey } from './keys.ts';
import { mediaMetadata } from './media.ts';
import { addPlaceholder, placeholderOf } from './placeholder.ts';
import { emptyPublicImages } from './public-images.ts';

/** Marks entries built from a draft; `render()` needs to tell them apart. */
export const DRAFT = Symbol.for('preview-render-server.draft');

/** One field of one document that the schema rejects (the validate route's answer). */
export interface ValidationError extends FieldIssue {
  key: string;
}

interface DraftInfo {
  /** The file extension of the document that holds the draft (`md`, `json`, ...). */
  extension: string;
}

// biome-ignore lint/suspicious/noExplicitAny: Astro's entry types depend on the site's collections
type Loose = any;

interface RealContent {
  getCollection(
    collection: string,
    filter?: (entry: Loose) => unknown,
  ): Promise<Loose[]>;
  getEntry(...args: Loose[]): Promise<Loose>;
  render(entry: Loose): Promise<Loose>;
}

export interface ContentApiDeps {
  real: RealContent;
  /** The site's collections compiled with the flavor 2 stubs (D3). */
  collections: Record<string, CollectionInfo> | undefined;
  /** Every image in the bundle, by project path. */
  images: Record<string, ImageMetadata>;
  /** The stubs' hooks; the API fills them in. */
  hooks: SchemaHooks;
  /** Renders a Markdown draft's body (D2). Without it, such drafts render empty. */
  renderMarkdown?: (entry: Loose) => Promise<Loose>;
  /** What a draft MDX body renders when there is nothing saved to show. */
  emptyContent: () => Loose;
  /** The collection's schema entry in schema.json (its uiHints included), for a save's public-image check (3.5d). Undefined: no such check. */
  schemaOf?: (collection: string) => unknown;
}

const BODY_EXTENSIONS = new Set(['md', 'mdx', 'markdown']);

/** The object the schema parse reads for a document: a Markdown or MDX draft's frontmatter, otherwise the document (3.5d). */
function parsedDataOf(file: string, raw: Loose): Loose {
  return BODY_EXTENSIONS.has(extensionOf(file)) ? (raw?.data ?? {}) : raw;
}

/** Whether two issue paths name the same field (3.5d). */
function samePath(
  a: readonly (string | number)[],
  b: readonly (string | number)[],
): boolean {
  return a.length === b.length && a.every((part, index) => part === b[index]);
}

/** The document's format, as the editor's field tree reads it. */
function formatOf(file: string): 'json' | 'md' | 'mdx' {
  const extension = extensionOf(file);
  if (extension === 'mdx') return 'mdx';
  return BODY_EXTENSIONS.has(extension) ? 'md' : 'json';
}

function extensionOf(file: string): string {
  return posix.extname(file).slice(1).toLowerCase();
}

export function createContentApi(deps: ContentApiDeps) {
  const { real, collections, images, hooks } = deps;
  const placeholder = placeholderOf(images);
  // The image service reads the bundle's placeholder for an empty `src` (3.4f); this API has the bundle's images.
  setBundlePlaceholder(placeholder);

  // Set around each synchronous schema parse, for the image hook (D5).
  let parsingFile = '';

  // Ids of the built entries per collection: reference() checks need them
  // synchronously, so they are loaded before a parse. Built data never changes.
  let builtIdsPromise: Promise<Map<string, Set<string>>> | undefined;
  const builtIds = () =>
    (builtIdsPromise ??= (async () => {
      const index = new Map<string, Set<string>>();
      for (const name of Object.keys(collections ?? {})) {
        index.set(
          name,
          new Set((await real.getCollection(name)).map((entry) => entry.id)),
        );
      }
      return index;
    })());

  // Called right before a synchronous parse, with no await in between, so
  // concurrent renders can't swap the hooks under each other.
  function setHooks(context: OverlayContext, index: Map<string, Set<string>>) {
    hooks.referenceExists = (collection, id) => {
      const key = entryKey(collection, id);
      if (hasDocument(context, key)) return context.documents[key] !== null;
      return index.get(collection)?.has(id) ?? false;
    };
    hooks.resolveImage = (ref) => resolveImage(context, ref);
  }

  function resolveImage(
    context: OverlayContext,
    ref: string,
  ): ImageMetadata | undefined {
    // D5: relative to the folder of the file that holds the document.
    const projectPath = posix.normalize(
      posix.join(posix.dirname(parsingFile), ref),
    );
    // Own keys only: a ref such as `constructor` must not find Object.prototype.
    const normalized = posix.normalize(ref);
    const built = Object.hasOwn(images, projectPath)
      ? images[projectPath]
      : Object.hasOwn(images, normalized)
        ? images[normalized]
        : undefined;
    if (built) return built;
    // D12: images added since the bundle, from the request's media map.
    const entry = Object.hasOwn(context.media, ref)
      ? context.media[ref]
      : Object.hasOwn(context.media, projectPath)
        ? context.media[projectPath]
        : undefined;
    if (entry) return mediaMetadata(entry);
    // 3.4f: a render shows the bundle's smallest image for an empty or unresolved one, and says so in its limits. A save's
    // check has no placeholders, so it still refuses the path, and the placeholder is never saved.
    if (!context.imagePlaceholders || placeholder === undefined)
      return undefined;
    context.limits.add('image-placeholder');
    addPlaceholder(context, ref);
    return placeholder;
  }

  /** The file that holds a document: the built entry's, or where a new one
   *  would be written (the loader's base, or its single file). */
  function holdingFile(
    collection: string,
    id: string,
    built?: { filePath?: string },
  ): string {
    if (built?.filePath) return built.filePath.replaceAll('\\', '/');
    const loader = collections?.[collection]?.loader;
    if (loader?.kind === 'file') return loader.pattern;
    const extension = /\*\.(?:\{([^}]*)\}|([a-z0-9]+))/.exec(
      loader?.pattern ?? '',
    );
    const first = (
      extension?.[1]?.split(',')[0] ??
      extension?.[2] ??
      'json'
    ).trim();
    return posix.join(loader?.base ?? '', `${id}.${first}`);
  }

  /** Parses a draft with the site's schema (flavor 2): defaults, coercion,
   *  transforms, image and reference resolution. */
  async function buildEntry(
    context: OverlayContext,
    collection: string,
    id: string,
    raw: Loose,
    built?: Loose,
  ) {
    const key = entryKey(collection, id);
    const cached = context.parsed.get(key);
    if (cached) return cached;

    const file = holdingFile(collection, id, built);
    const extension = posix.extname(file).slice(1).toLowerCase();
    const hasBody = BODY_EXTENSIONS.has(extension);
    let rawData = parsedDataOf(file, raw);
    const body: string | undefined = hasBody
      ? String(raw?.body ?? '')
      : undefined;

    const schema = collections?.[collection]?.schema;
    let data = rawData;
    if (schema) {
      const index = await builtIds();
      setHooks(context, index);
      parsingFile = file;
      try {
        let result = schema.safeParse(rawData);
        // Plain z.date() fields get ISO strings from JSON: revive and retry (D13).
        for (let round = 0; !result.success && round < 5; round++) {
          const revived = reviveDates(rawData, result.error.issues);
          if (!revived) break;
          rawData = revived;
          result = schema.safeParse(rawData);
        }
        if (!result.success) {
          const issues: FieldIssue[] = result.error.issues.map((issue) => ({
            path: issue.path.map((part) =>
              typeof part === 'symbol' ? String(part) : part,
            ),
            message: issue.message,
            kind: 'invalid',
          }));
          throw new DraftError(key, issues);
        }
        data = result.data;
      } catch (error) {
        if (error instanceof DraftError) throw error;
        // A refinement or transform that throws instead of returning false (D3).
        context.limits.add('schema-refinement');
        throw new DraftError(key, [
          {
            path: [],
            message: errorMessage(error),
            kind: 'refinement-threw',
          },
        ]);
      } finally {
        parsingFile = '';
      }
    }

    const entry = {
      id,
      collection,
      data,
      ...(body === undefined ? {} : { body }),
      filePath: file,
      digest: 'preview-draft',
      [DRAFT]: { extension } satisfies DraftInfo,
    };
    context.parsed.set(key, entry);
    return entry;
  }

  async function getCollection(
    collection: string,
    filter?: (entry: Loose) => unknown,
  ) {
    const context = currentOverlay();
    context?.reads.add(collection);
    const touched = context
      ? Object.keys(context.documents).filter(
          (key) => splitKey(key)?.collection === collection,
        )
      : [];
    if (!context || touched.length === 0)
      return real.getCollection(collection, filter);

    const result: Loose[] = [];
    const seen = new Set<string>();
    for (const built of await real.getCollection(collection)) {
      const key = entryKey(collection, built.id);
      seen.add(key);
      if (!hasDocument(context, key)) result.push(built);
      else if (context.documents[key] !== null)
        result.push(
          await buildEntry(
            context,
            collection,
            built.id,
            context.documents[key],
            built,
          ),
        );
    }
    for (const key of touched) {
      if (seen.has(key) || context.documents[key] === null) continue;
      result.push(
        await buildEntry(
          context,
          collection,
          // biome-ignore lint/style/noNonNullAssertion: touched holds collection keys only
          splitKey(key)!.id,
          context.documents[key],
        ),
      );
    }
    return filter ? result.filter(filter) : result;
  }

  /** `getEntry(collection, id)` and `getEntry({ collection, id })`. */
  async function getEntry(...args: Loose[]) {
    const [first, second] = args;
    const ref =
      typeof first === 'string' ? { collection: first, id: second } : first;
    const context = currentOverlay();
    if (!ref || ref.id === undefined) return real.getEntry(...args);
    const key = entryKey(ref.collection, ref.id);
    context?.reads.add(key);
    if (!context || !hasDocument(context, key)) return real.getEntry(...args);
    const raw = context.documents[key];
    if (raw === null) return undefined;
    return buildEntry(
      context,
      ref.collection,
      ref.id,
      raw,
      await real.getEntry(ref.collection, ref.id),
    );
  }

  /** One result per reference, in order, `undefined` for a missing one (as Astro does). */
  async function getEntries(refs: Loose[]) {
    return Promise.all(refs.map((ref) => getEntry(ref)));
  }

  async function render(entry: Loose) {
    const draft: DraftInfo | undefined = entry?.[DRAFT];
    if (!draft) return real.render(entry);
    if (draft.extension === 'mdx') {
      // D11: MDX bodies aren't compiled at run time. Show the saved body.
      currentOverlay()?.limits.add('mdx-body');
      const saved = await real.getEntry(entry.collection, entry.id);
      return saved
        ? real.render(saved)
        : {
            Content: deps.emptyContent(),
            headings: [],
            remarkPluginFrontmatter: {},
          };
    }
    if (deps.renderMarkdown) return deps.renderMarkdown(entry);
    return {
      Content: deps.emptyContent(),
      headings: [],
      remarkPluginFrontmatter: {},
    };
  }

  /** The empty public-image fields of one draft, from the data the parse reads (3.5d). */
  function publicImageErrorsOf(
    key: string,
    collection: string,
    id: string,
    raw: Loose,
    built: Loose,
  ): ValidationError[] {
    const entry = deps.schemaOf?.(collection);
    if (entry === undefined) return [];
    const file = holdingFile(collection, id, built);
    return emptyPublicImages(
      parsedDataOf(file, raw),
      entry,
      formatOf(file),
    ).map((issue) => ({
      key,
      path: issue.path,
      message: issue.message,
      kind: 'invalid' as const,
    }));
  }

  /** Parses every content document of the overlay with the site's schema and
   *  returns what fails, one item per field. Renders nothing (D3). */
  async function validate(context: OverlayContext): Promise<ValidationError[]> {
    const errors: ValidationError[] = [];
    for (const [key, raw] of Object.entries(context.documents)) {
      // Removed documents and data files have nothing to parse.
      if (raw === null || key.startsWith(DATA_PREFIX)) continue;
      const split = splitKey(key);
      if (!split) {
        errors.push({
          key,
          path: [],
          message:
            'Not a document key (expected "collection/id" or "data:<path>")',
          kind: 'invalid',
        });
      } else if (collections && !collections[split.collection]) {
        errors.push({
          key,
          path: [],
          message: `Unknown collection "${split.collection}"`,
          kind: 'invalid',
        });
      } else {
        let emptyImages: ValidationError[] = [];
        try {
          const built = await real.getEntry(split.collection, split.id);
          // The walk reads the data the parse reads, and runs before it (3.5d).
          emptyImages = publicImageErrorsOf(
            key,
            split.collection,
            split.id,
            raw,
            built,
          );
          errors.push(...emptyImages);
          await buildEntry(context, split.collection, split.id, raw, built);
        } catch (error) {
          if (error instanceof DraftError)
            errors.push(
              // The parse's "image not found" for an empty image() is the walk's message for the same field (3.5d).
              ...error.issues
                .filter(
                  (issue) =>
                    !emptyImages.some((empty) =>
                      samePath(empty.path, issue.path),
                    ),
                )
                .map((issue) => ({ key, ...issue })),
            );
          else throw error;
        }
      }
    }
    return errors;
  }

  return { getCollection, getEntry, getEntries, render, validate };
}
