// The public-image hints of the sample site (3.5d, sample-site.config.ts) must name fields of its content config. A hint that
// names no field is a warning in the build, not a failure, so this test is what keeps the sample's hints honest: it builds the
// sample's schema.json the way the integration does and checks that each public-image hint is applied.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import sample from '../sites/sample-site.config.ts';
import previewRenderServer from './integration.ts';
import type { ResolvedSiteConfig } from './types.ts';

const SITE = path.resolve(import.meta.dirname, '../../sample-site');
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
});
