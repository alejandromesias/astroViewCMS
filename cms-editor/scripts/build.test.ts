import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { OutputAsset, OutputChunk } from 'rolldown';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildEditor,
  DEFAULT_OUT_DIR,
  type EditorManifest,
  findNodeImports,
  manifestFrom,
} from './build.ts';

function chunk(fileName: string, isEntry: boolean, code = ''): OutputChunk {
  return { type: 'chunk', fileName, isEntry, code } as unknown as OutputChunk;
}
function asset(fileName: string): OutputAsset {
  return { type: 'asset', fileName } as unknown as OutputAsset;
}

describe('manifestFrom', () => {
  it('names the entry chunk, the stylesheets, and every file sorted', () => {
    expect(
      manifestFrom([
        chunk('lazy-b.js', false),
        asset('main-a.css'),
        chunk('main-a.js', true),
      ]),
    ).toEqual({
      entry: 'main-a.js',
      css: ['main-a.css'],
      files: ['lazy-b.js', 'main-a.css', 'main-a.js'],
    });
  });

  it('throws when no chunk is an entry', () => {
    expect(() => manifestFrom([chunk('a.js', false), asset('a.css')])).toThrow(
      'rolldown produced no entry chunk',
    );
  });
});

describe('findNodeImports', () => {
  it.each([
    ['import fs from "node:fs";', ['node:fs']],
    ["import{a}from'node:path';", ['node:path']],
    ['const x = await import("node:url");', ['node:url']],
    ['const y = require("node:os");', ['node:os']],
    ['import "node:crypto";', ['node:crypto']],
    ['import "node:fs"; import "node:fs";', ['node:fs']],
  ])('finds the specifier in %s', (code, expected) => {
    expect(findNodeImports(code)).toEqual(expected);
  });

  it('ignores other imports and a node: text in a string', () => {
    expect(findNodeImports('import a from "preact"; x("node:fs");')).toEqual(
      [],
    );
  });
});

/** The checks every built folder passes, a fresh build or the one in cms-editor/dist. */
function expectBuilt(dir: string): void {
  const manifest = JSON.parse(
    readFileSync(path.join(dir, 'manifest.json'), 'utf8'),
  ) as EditorManifest;
  expect(manifest.entry).toMatch(/^main-[\w-]{8,}\.js$/);
  expect(manifest.files).toContain(manifest.entry);
  expect(readdirSync(dir).sort()).toEqual(
    [...manifest.files, 'manifest.json'].sort(),
  );
  for (const file of manifest.files.filter((name) => name.endsWith('.js'))) {
    expect(findNodeImports(readFileSync(path.join(dir, file), 'utf8'))).toEqual(
      [],
    );
  }
}

describe('buildEditor', () => {
  let dir: string | undefined;
  afterEach(async () => {
    if (dir !== undefined) await rm(dir, { recursive: true, force: true });
    dir = undefined;
  });

  it('writes hashed files and a manifest that names them, with no node: import', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'cms-editor-build-'));
    await buildEditor(dir);
    expectBuilt(dir);
    const manifest = JSON.parse(
      await readFile(path.join(dir, 'manifest.json'), 'utf8'),
    ) as EditorManifest;
    const script = await readFile(path.join(dir, manifest.entry), 'utf8');
    expect(script).toContain('Editor');
  });
});

describe.skipIf(!existsSync(path.join(DEFAULT_OUT_DIR, 'manifest.json')))(
  'cms-editor/dist, when it is built',
  () => {
    it('holds hashed files, a manifest, and no node: import', () => {
      expectBuilt(DEFAULT_OUT_DIR);
    });
  },
);
