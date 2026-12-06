import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { schemaJsonSchema } from 'preview-contract';
import { describe, expect, it } from 'vitest';

const FIXTURE = path.resolve(import.meta.dirname, '../fixtures/bundle');

/** The sample's schema.json, read and parsed as the CMS reads it. The field kinds of its fields are tested in
 *  cms-editor/src/model/field-tree.test.ts, which walks the same file. */
async function sampleBundle() {
  const schemas = schemaJsonSchema.parse(
    JSON.parse(await readFile(path.join(FIXTURE, 'schema.json'), 'utf8')),
  );
  return { schemas };
}

describe('the sample bundle', () => {
  it('exports blog.date as the date marker', async () => {
    const { schemas } = await sampleBundle();
    const blog = schemas.blog?.schema as
      | { properties: Record<string, unknown> }
      | undefined;
    expect(blog?.properties.date).toStrictEqual({
      type: 'string',
      cms: 'date',
    });
  });

  it('carries the UI hints of the site config onto the fields they name', async () => {
    const { schemas } = await sampleBundle();
    const blog = schemas.blog?.schema as {
      properties: Record<string, unknown>;
    };
    expect(blog.properties.description).toStrictEqual({
      type: 'string',
      ui: { widget: 'textarea' },
    });
    expect(blog.properties.image).toStrictEqual({
      type: 'string',
      ui: { widget: 'public-image' },
    });
    const landing = schemas.landing?.schema as {
      properties: {
        blocks: { items: { oneOf: Array<{ properties: object }> } };
      };
    };
    const [banner] = landing.properties.blocks.items.oneOf;
    expect((banner!.properties as { title: unknown }).title).toStrictEqual({
      type: 'string',
      ui: { label: 'Heading' },
    });
  });
});
