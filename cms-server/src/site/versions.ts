// The versions GET /api/site and GET /api/diagnostics report (3.3b, PHASE-3-DESIGN 5.8): the CMS's own version (the root
// package.json, the only one with a version of its own), the protocol of the preview node, the Astro version the site
// installs, and Node. Read once at start. The site's Astro is the one its folder resolves, as the build resolves it.
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { VersionsBody } from 'cms-contract';
import { PROTOCOL_VERSION } from 'preview-protocol';

/** The root package.json of the workspace, whose version is the CMS's (the alpha tag). */
export const AVC_PACKAGE = fileURLToPath(
  new URL('../../../package.json', import.meta.url),
);

/**
 * The versions of this start. `siteFolder` is the clone's site folder, from which Astro resolves. `avcPackage` is the file
 * read for the CMS's version; it throws when that file has no string `version`, because that is a broken install.
 */
export async function readVersions(
  siteFolder: string,
  avcPackage: string = AVC_PACKAGE,
): Promise<VersionsBody> {
  const avc = await versionField(avcPackage);
  if (avc === null) throw new Error(`${avcPackage} has no version`);
  return {
    avc,
    protocol: PROTOCOL_VERSION,
    astro: await astroVersionOf(siteFolder),
    node: process.versions.node,
  };
}

/** The Astro version the site resolves, or null when Astro does not resolve from the folder or its package.json has no version. */
export async function astroVersionOf(
  siteFolder: string,
): Promise<string | null> {
  try {
    const file = createRequire(join(siteFolder, 'package.json')).resolve(
      'astro/package.json',
    );
    return await versionField(file);
  } catch {
    return null;
  }
}

/** The `version` of a package.json, or null when the file has none as a string. The file is parsed, so its value is checked. */
async function versionField(file: string): Promise<string | null> {
  const parsed: unknown = JSON.parse(await readFile(file, 'utf8'));
  if (typeof parsed !== 'object' || parsed === null) return null;
  const version: unknown = Reflect.get(parsed, 'version');
  return typeof version === 'string' ? version : null;
}
