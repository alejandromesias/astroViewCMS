import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { schemaEntryOf } from './schemas.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'schemas-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** A bundle folder whose schema.json holds `content` (JSON text), in a folder of its own. */
let folders = 0;
const folderWith = (content: string): string => {
  const dir = path.join(tmp, `bundle-${folders++}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'schema.json'), content);
  return dir;
};

describe('schemaEntryOf (3.5d)', () => {
  it('answers the entry of a collection as schema.json holds it', () => {
    const dir = folderWith(
      JSON.stringify({ blog: { schema: { type: 'object' } } }),
    );
    expect(schemaEntryOf(dir, 'blog')).toStrictEqual({
      schema: { type: 'object' },
    });
  });

  it('answers undefined for a collection the bundle does not have', () => {
    const dir = folderWith(JSON.stringify({ blog: {} }));
    expect(schemaEntryOf(dir, 'nope')).toBeUndefined();
  });

  it.each([
    ['an array', '[{"schema":{}}]'],
    ['null', 'null'],
    ['a string', '"blog"'],
  ])('has no entries when schema.json is %s', (_name, content) => {
    expect(schemaEntryOf(folderWith(content), 'blog')).toBeUndefined();
  });

  it('reads a folder once: a later change to its schema.json is not seen', () => {
    const dir = folderWith(JSON.stringify({ blog: { schema: { a: 1 } } }));
    expect(schemaEntryOf(dir, 'blog')).toStrictEqual({ schema: { a: 1 } });
    fs.writeFileSync(
      path.join(dir, 'schema.json'),
      JSON.stringify({ blog: { schema: { a: 2 } } }),
    );
    expect(schemaEntryOf(dir, 'blog')).toStrictEqual({ schema: { a: 1 } });
  });
});
