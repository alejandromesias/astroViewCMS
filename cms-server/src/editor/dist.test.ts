import { mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BUILD_COMMAND,
  DEFAULT_DIST_DIR,
  openEditorDist,
  renderEditorHtml,
} from './dist.ts';

const MANIFEST = {
  entry: 'main-aaa.js',
  css: ['main-aaa.css'],
  files: ['main-aaa.css', 'main-aaa.js'],
};

describe('renderEditorHtml', () => {
  it('links the stylesheets and the entry script, and writes the site name escaped', () => {
    const html = renderEditorHtml(MANIFEST, 'A "b" <c> & d');
    expect(html).toContain(
      '<link rel="stylesheet" href="/editor/main-aaa.css" />',
    );
    expect(html).toContain(
      '<script type="module" src="/editor/main-aaa.js"></script>',
    );
    expect(html).toContain('data-site="A &quot;b&quot; &lt;c&gt; &amp; d"');
    expect(html).toMatch(/^<!doctype html>/);
  });

  it('has no stylesheet link when the build made none', () => {
    expect(renderEditorHtml({ ...MANIFEST, css: [] }, 'x')).not.toContain(
      '<link',
    );
  });
});

describe('openEditorDist', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'editor-dist-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function build(manifest: unknown = MANIFEST): Promise<void> {
    await writeFile(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
    await writeFile(path.join(dir, 'main-aaa.js'), 'console.log(1)');
    await writeFile(path.join(dir, 'main-aaa.css'), 'body{}');
    await writeFile(path.join(dir, 'secret.js'), 'not listed');
  }

  it('looks for the build in cms-editor/dist of the repo by default', () => {
    expect(DEFAULT_DIST_DIR.replaceAll('\\', '/')).toMatch(
      /\/cms-editor\/dist\/$/,
    );
  });

  it('names the build command when the folder is missing', async () => {
    await expect(openEditorDist(path.join(dir, 'nope'))).rejects.toThrow(
      `Run \`${BUILD_COMMAND}\` first.`,
    );
  });

  it('names the build command when the folder has no manifest', async () => {
    await expect(openEditorDist(dir)).rejects.toThrow(BUILD_COMMAND);
  });

  it('rejects a manifest that is not a cms-editor manifest, and invalid JSON', async () => {
    await build({ entry: 1 });
    await expect(openEditorDist(dir)).rejects.toThrow(
      'is not a cms-editor manifest',
    );
    await writeFile(path.join(dir, 'manifest.json'), '{');
    await expect(openEditorDist(dir)).rejects.toThrow(SyntaxError);
  });

  it('serves the listed files with their types, and nothing else', async () => {
    await build();
    const dist = await openEditorDist(dir);
    const script = await dist.file('main-aaa.js');
    expect(script?.contentType).toBe('text/javascript; charset=utf-8');
    expect(new TextDecoder().decode(script?.body)).toBe('console.log(1)');
    expect((await dist.file('main-aaa.css'))?.contentType).toBe(
      'text/css; charset=utf-8',
    );
    expect(await dist.file('secret.js')).toBeUndefined();
    expect(await dist.file('manifest.json')).toBeUndefined();
    expect(await dist.file('../main-aaa.js')).toBeUndefined();
    expect(await dist.file('main-aaa')).toBeUndefined();
  });

  it('serves a file only when its type is known, even if the manifest lists it', async () => {
    await build({ ...MANIFEST, files: [...MANIFEST.files, 'a.map'] });
    await writeFile(path.join(dir, 'a.map'), '{}');
    expect(await (await openEditorDist(dir)).file('a.map')).toBeUndefined();
  });

  it('accepts a folder name that ends in a separator', async () => {
    await build();
    const dist = await openEditorDist(`${dir}${path.sep}`);
    expect(await dist.html('s')).toContain('/editor/main-aaa.js');
  });

  it('keeps the manifest it read while the mtime is the same, and reads again when it changes', async () => {
    await build();
    const dist = await openEditorDist(dir);
    const manifestPath = path.join(dir, 'manifest.json');
    const when = new Date(Date.now() - 60_000);
    await utimes(manifestPath, when, when);
    expect(await dist.html('s')).toContain('main-aaa.js');
    const next = JSON.stringify({
      entry: 'main-bbb.js',
      css: [],
      files: ['main-bbb.js'],
    });
    await writeFile(manifestPath, next);
    await utimes(manifestPath, when, when);
    expect(await dist.html('s')).toContain('main-aaa.js');
    const later = new Date(Date.now() + 60_000);
    await utimes(manifestPath, later, later);
    const html = await dist.html('s');
    expect(html).toContain('/editor/main-bbb.js');
    expect(html).not.toContain('main-aaa');
  });
});
