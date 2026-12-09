// The collections' schema entries of a bundle, as the build wrote them to schema.json (with the site's uiHints), read once per
// bundle folder (3.5d). The save's public-image check reads them: the same kinds the editor's form reads.
import fs from 'node:fs';
import path from 'node:path';

const SCHEMA_FILE = 'schema.json';

const loaded = new Map<string, ReadonlyMap<string, unknown>>();

/** The schema entry of one collection in the bundle's manifest folder, or undefined when the bundle has none for it. */
export function schemaEntryOf(
  manifestDir: string,
  collection: string,
): unknown {
  let entries = loaded.get(manifestDir);
  if (entries === undefined) {
    entries = readEntries(manifestDir);
    loaded.set(manifestDir, entries);
  }
  return entries.get(collection);
}

/** The entries of a schema.json: one per collection name. A file that is not an object of objects has none. */
function readEntries(manifestDir: string): ReadonlyMap<string, unknown> {
  const parsed: unknown = JSON.parse(
    fs.readFileSync(path.join(manifestDir, SCHEMA_FILE), 'utf8'),
  );
  const entries = new Map<string, unknown>();
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    return entries;
  for (const [name, entry] of Object.entries(parsed)) entries.set(name, entry);
  return entries;
}
