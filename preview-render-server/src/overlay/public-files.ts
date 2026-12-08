// What a save's public-image check reads from the bundle (3.5d): the schema of each collection, as the build wrote it to
// manifest/schema.json (with the site's uiHints), and the site's public files, which Astro copies to the client folder.
import fs from 'node:fs';
import path from 'node:path';
import { bundleFolder } from '../bundle-folder.ts';

/** The public files a save checks against, and the schema it checks a collection with. */
export interface PublicFiles {
  /** The schema of a collection, or undefined when the bundle has none for it. */
  schemaOf(collection: string): unknown;
  /** Whether a site path (`/images/a.png`) names a file under public/. */
  exists(file: string): boolean;
}

/** The public files of the bundle that runs this code. */
export const bundlePublicFiles: PublicFiles = {
  schemaOf: (collection) =>
    schemasOf(bundleFolder('manifest', import.meta.url)).get(collection),
  exists: (file) =>
    publicFileExistsIn(bundleFolder('client', import.meta.url), file),
};

/** Whether `file` (a site path) names a regular file inside `root`. A path that leaves `root` after normalising is not a file
 *  there, whatever it names. */
export function publicFileExistsIn(root: string, file: string): boolean {
  if (!file.startsWith('/')) return false;
  const base = path.resolve(root);
  const target = path.resolve(base, `.${file}`);
  if (!target.startsWith(`${base}${path.sep}`)) return false;
  return fs.statSync(target, { throwIfNoEntry: false })?.isFile() === true;
}

/** The schema of each collection in the bundle's schema manifest, read once per bundle folder. */
const cache = new Map<string, Map<string, unknown>>();

function schemasOf(manifestDir: string): Map<string, unknown> {
  const known = cache.get(manifestDir);
  if (known !== undefined) return known;
  const parsed: unknown = JSON.parse(
    fs.readFileSync(path.join(manifestDir, 'schema.json'), 'utf8'),
  );
  const schemas = new Map<string, unknown>();
  if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed))
    for (const [name, entry] of Object.entries(parsed))
      if (typeof entry === 'object' && entry !== null && 'schema' in entry)
        schemas.set(name, entry.schema);
  cache.set(manifestDir, schemas);
  return schemas;
}
