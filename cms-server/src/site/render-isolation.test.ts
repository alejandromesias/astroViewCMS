import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readRenderIsolation } from './render-isolation.ts';

const FILE = '/sites/demo.config.ts';
const loaderOf = (module: unknown) => async () => module;

describe('readRenderIsolation', () => {
  it.each([
    [{ default: { root: '.' } }, { mode: 'auto', spares: 2, idleMinutes: 15 }],
    [
      { default: { renderIsolation: 'fresh' } },
      { mode: 'fresh', spares: 2, idleMinutes: 15 },
    ],
    [
      { default: { renderIsolation: 'shared' } },
      { mode: 'shared', spares: 2, idleMinutes: 15 },
    ],
    [
      {
        default: {
          renderIsolation: { mode: 'fresh', spares: 1, idleMinutes: 15 },
        },
      },
      { mode: 'fresh', spares: 1, idleMinutes: 15 },
    ],
    [
      { default: { renderIsolation: { spares: 0 } } },
      { mode: 'auto', spares: 0, idleMinutes: 15 },
    ],
    [{}, { mode: 'auto', spares: 2, idleMinutes: 15 }],
    [{ default: null }, { mode: 'auto', spares: 2, idleMinutes: 15 }],
    [{ default: 'text' }, { mode: 'auto', spares: 2, idleMinutes: 15 }],
  ])('reads %j as %j', async (module, expected) => {
    expect(await readRenderIsolation(FILE, loaderOf(module))).toEqual(expected);
  });

  it('asks the loader for the file it was given', async () => {
    const asked: string[] = [];
    await readRenderIsolation(FILE, async (file) => {
      asked.push(file);
      return {};
    });
    expect(asked).toEqual([FILE]);
  });

  it('names the file when the setting is not valid', async () => {
    await expect(
      readRenderIsolation(
        FILE,
        loaderOf({ default: { renderIsolation: 'always' } }),
      ),
    ).rejects.toThrow(
      `${FILE}: renderIsolation must be "fresh", "shared" or "auto", not "always"`,
    );
    await expect(
      readRenderIsolation(
        FILE,
        loaderOf({ default: { renderIsolation: { spares: 3 } } }),
      ),
    ).rejects.toThrow(
      `${FILE}: renderIsolation.spares must be 0, 1 or 2, not 3`,
    );
  });

  it('names the file when it cannot be loaded', async () => {
    await expect(
      readRenderIsolation(FILE, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow(`Cannot read the site config ${FILE}: boom`);
    await expect(
      readRenderIsolation(FILE, async () => {
        throw 'plain text';
      }),
    ).rejects.toThrow(`Cannot read the site config ${FILE}: plain text`);
  });
});

describe('readRenderIsolation with the real import', () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  it('imports a config file from disk', async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avc-site-config-'));
    const file = path.join(dir, 'site.config.mjs');
    fs.writeFileSync(
      file,
      "export default { root: '.', renderIsolation: { mode: 'fresh', spares: 1, idleMinutes: 15 } };\n",
    );
    expect(await readRenderIsolation(file)).toEqual({
      mode: 'fresh',
      spares: 1,
      idleMinutes: 15,
    });
  });

  it('fails for a file that is not there', async () => {
    await expect(
      readRenderIsolation(path.join(os.tmpdir(), 'avc-no-such-config.mjs')),
    ).rejects.toThrow(/^Cannot read the site config /);
  });

  it('reads the sample site’s config, which sets nothing', async () => {
    const sample = path.resolve(
      import.meta.dirname,
      '../../../preview-render-server/sites/sample-site.config.ts',
    );
    expect(await readRenderIsolation(sample)).toEqual({
      mode: 'auto',
      spares: 2,
      idleMinutes: 15,
    });
  });
});
