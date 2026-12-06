// Makes the text of a problem report safe to show (3.3b, PHASE-3-DESIGN 5.8; IMPLEMENTATION-RECOMMENDATIONS 6). Every secret
// value is replaced by `***` wherever it occurs, longest first, so a value that contains a shorter one is caught whole. Every
// absolute path is made relative: the site folder (the folder of cms.config.ts) shows as `.`, and the user's home folder as
// `~`. Both separators are tried, since git prints forward slashes on Windows.

export interface ScrubOptions {
  /** The values that must not show. An empty one is skipped: it occurs in every text. */
  readonly secrets: readonly string[];
  readonly siteFolder: string;
  readonly homeFolder: string;
}

/** Makes the scrubber of `options`: text in, the same text with its secrets and absolute paths replaced out. */
export function scrubberOf({
  secrets,
  siteFolder,
  homeFolder,
}: ScrubOptions): (text: string) => string {
  const values = secrets
    .filter((value) => value !== '')
    .sort((a, b) => b.length - a.length);
  const folders: ReadonlyArray<readonly [string, string]> = [
    [siteFolder, '.'],
    [homeFolder, '~'],
  ];
  return (text) => {
    let shown = text;
    for (const value of values) shown = shown.replaceAll(value, '***');
    for (const [folder, name] of folders) {
      if (folder === '') continue;
      for (const form of new Set([folder, folder.replaceAll('\\', '/')]))
        shown = shown.replace(folderPattern(form), name);
    }
    return shown;
  };
}

// A folder matches only where its name ends: not before a name character, so `site` is not found in `site2`, nor `~` in `alejandro`.
function folderPattern(folder: string): RegExp {
  const escaped = folder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`${escaped}(?![\\w.-])`, 'g');
}
