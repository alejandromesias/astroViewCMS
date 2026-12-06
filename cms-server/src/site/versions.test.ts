import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PROTOCOL_VERSION } from 'preview-protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { AVC_PACKAGE, astroVersionOf, readVersions } from './versions.ts';

// Each test makes its own folders, and removes them after.
const made: string[] = [];

async function folder(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'avc-versions-'));
  made.push(dir);
  return dir;
}

/** A site folder with astro installed at `version`, as the workspace's node_modules gives it. */
async function siteWithAstro(version: unknown): Promise<string> {
  const site = await folder();
  const astro = join(site, 'node_modules', 'astro');
  await mkdir(astro, { recursive: true });
  await writeFile(
    join(astro, 'package.json'),
    JSON.stringify({ name: 'astro', version }),
  );
  return site;
}

/** A package.json file of `contents`, as the CMS's own root package.json is read. */
async function packageFile(contents: unknown): Promise<string> {
  const file = join(await folder(), 'package.json');
  await writeFile(file, JSON.stringify(contents));
  return file;
}

afterEach(async () => {
  for (const dir of made.splice(0))
    await rm(dir, { recursive: true, force: true });
});

describe('readVersions', () => {
  it('answers the CMS version, the protocol, the site Astro version and Node', async () => {
    const versions = await readVersions(
      await siteWithAstro('5.7.1'),
      await packageFile({ name: 'x', version: '0.1.0-alpha.0' }),
    );
    expect(versions).toStrictEqual({
      avc: '0.1.0-alpha.0',
      protocol: PROTOCOL_VERSION,
      astro: '5.7.1',
      node: process.versions.node,
    });
  });

  it('reads the CMS version from the root package.json by default', async () => {
    const root = JSON.parse(await readFile(AVC_PACKAGE, 'utf8')) as {
      version?: unknown;
    };
    const versions = await readVersions(await siteWithAstro('5.7.1'));
    expect(versions.avc).toBe(root.version);
  });

  it('refuses a root package.json that holds no object, with the same message', async () => {
    const file = await packageFile(null);
    await expect(readVersions(await folder(), file)).rejects.toThrow(
      new Error(`${file} has no version`),
    );
  });

  it('answers astro as null when the site does not install it', async () => {
    const versions = await readVersions(
      await folder(),
      await packageFile({ version: '0.1.0' }),
    );
    expect(versions.astro).toBeNull();
  });

  it('refuses a root package.json with no version, naming the file', async () => {
    const file = await packageFile({ name: 'x' });
    await expect(readVersions(await folder(), file)).rejects.toThrow(
      new Error(`${file} has no version`),
    );
  });

  it('refuses a root version that is not a string', async () => {
    const file = await packageFile({ version: 1 });
    await expect(readVersions(await folder(), file)).rejects.toThrow(
      `${file} has no version`,
    );
  });
});

describe('astroVersionOf', () => {
  it('reads the version of the astro the site folder resolves', async () => {
    expect(await astroVersionOf(await siteWithAstro('9.9.9'))).toBe('9.9.9');
  });

  it('answers null for a folder that resolves no astro', async () => {
    expect(await astroVersionOf(await folder())).toBeNull();
  });

  it('answers null when the astro package.json has no version', async () => {
    expect(await astroVersionOf(await siteWithAstro(undefined))).toBeNull();
  });

  it('answers null when the astro version is not a string', async () => {
    expect(await astroVersionOf(await siteWithAstro(4))).toBeNull();
  });
});
