// The `landing.blocks[].image` hint of the sample site marks each block image as a public image (3.5d, sample-site.config.ts).
// Every such value must be a path under the site's public folder, banner included, so the hint's check of the publish build
// and the form's image marks read the same files. A block type that used Astro's image() under this key would need its own hint.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SITE = path.resolve(import.meta.dirname, '../../sample-site');
const LANDING = path.join(SITE, 'src/content/landing');

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The block type and `image` value of every landing block that has a string image, in every landing document. */
function blockImages(): { type: string; image: string }[] {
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
        typeof block.type === 'string' &&
        typeof block.image === 'string'
          ? [{ type: block.type, image: block.image }]
          : [],
      );
    });
}

describe('the landing block images of the sample site (3.5d)', () => {
  it('checks the banner images too, not only the cta and workflow ones', () => {
    const types = blockImages().map((entry) => entry.type);
    expect(types).toContain('banner');
    expect(types).toContain('cta');
    expect(types).toContain('workflow');
  });

  it('gives every block image a path under public/ that exists', () => {
    const outside = blockImages()
      .filter(
        ({ image }) =>
          !image.startsWith('/images/') ||
          !fs.existsSync(path.join(SITE, 'public', image)),
      )
      .map(({ type, image }) => `${type}: ${image}`);
    expect(outside).toEqual([]);
  });
});
