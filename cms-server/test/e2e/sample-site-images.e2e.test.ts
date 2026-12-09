// The sample site's content and UI hints (3.5d). Stryker's sandbox ignores sample-site/, so these checks live in the end-to-end
// suite, which builds the sample and which Stryker does not mutate: each public-image hint names a field of its collection, the
// blog image is on its schema field, and every services image of the sample is a file under public/. The last one is a check of
// sample data, not a runtime rule: the save does not check files (3.5d).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import sample from '../../../preview-render-server/sites/sample-site.config.ts';
import previewRenderServer from '../../../preview-render-server/src/integration.ts';
import type { ResolvedSiteConfig } from '../../../preview-render-server/src/types.ts';

const SITE = path.resolve(import.meta.dirname, '../../../sample-site');
const PUBLIC = path.join(SITE, 'public');
const LANDING = path.join(SITE, 'src/content/landing');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sample-site-images-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** The messages of the warnings the build gives for the sample, and the schema.json it writes. */
async function buildSample(): Promise<{
  warnings: string[];
  schema: Record<string, unknown>;
}> {
  const target: ResolvedSiteConfig = {
    ...sample,
    root: SITE,
    outDir: path.join(tmp, 'site'),
    regionsDir: path.join(tmp, 'regions'),
    manifestDir: path.join(tmp, 'manifest'),
  };
  const warn = vi.fn();
  const hooks = previewRenderServer(target).hooks as unknown as Record<
    string,
    (options: object) => unknown
  >;
  await hooks['astro:config:setup']!({
    injectRoute: vi.fn(),
    injectScript: vi.fn(),
    updateConfig: vi.fn(),
    logger: { warn },
  });
  await hooks['astro:build:done']!({ logger: { warn } });
  const schema: unknown = JSON.parse(
    fs.readFileSync(path.join(target.manifestDir, 'schema.json'), 'utf8'),
  );
  return {
    warnings: warn.mock.calls.map(([message]) => String(message)),
    schema: schema as Record<string, unknown>,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The `images` of every item of every services block, in every landing document. */
function servicesImages(): string[] {
  return fs
    .readdirSync(LANDING)
    .filter((file) => file.endsWith('.json'))
    .flatMap((file) => {
      const doc: unknown = JSON.parse(
        fs.readFileSync(path.join(LANDING, file), 'utf8'),
      );
      const blocks =
        isRecord(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
      return blocks.flatMap((block: unknown) =>
        isRecord(block) &&
        block.type === 'services' &&
        Array.isArray(block.items)
          ? block.items.flatMap((item: unknown) =>
              isRecord(item) && Array.isArray(item.images)
                ? item.images.filter(
                    (image): image is string => typeof image === 'string',
                  )
                : [],
            )
          : [],
      );
    });
}

/** Whether an image value names a file inside public/: the path, normalised, stays under public/, and is a file. */
function isPublicFile(image: string): boolean {
  if (!image.startsWith('/')) return false;
  const target = path.resolve(PUBLIC, `.${image}`);
  return (
    target.startsWith(`${PUBLIC}${path.sep}`) &&
    fs.existsSync(target) &&
    fs.statSync(target).isFile()
  );
}

describe('the public-image hints of the sample site (3.5d)', () => {
  it('every public-image hint names a field of its collection, so the build applies it', async () => {
    const { warnings } = await buildSample();
    const hinted = Object.entries(sample.uiHints)
      .filter(([, hint]) => 'widget' in hint && hint.widget === 'public-image')
      .map(([key]) => key);
    expect(hinted).toContain('landing.blocks[].items[].images[]');
    expect(
      warnings.filter((message) => message.includes('matches no field')),
    ).toStrictEqual([]);
  });

  it('the blog image hint is on the blog schema field', async () => {
    const { schema } = await buildSample();
    const blog = schema.blog as {
      schema: { properties: Record<string, unknown> };
    };
    expect(blog.schema.properties.image).toMatchObject({
      ui: { widget: 'public-image' },
    });
  });

  it('every services image of the sample is a file under public/', () => {
    const images = servicesImages();
    expect(images.length).toBeGreaterThan(0);
    expect(images.filter((image) => !isPublicFile(image))).toStrictEqual([]);
  });
});
