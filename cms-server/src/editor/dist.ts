// The built editor (cms-editor/dist/, PHASE-3-DESIGN 5.1). `npm run build -w cms-editor` bundles it and writes
// manifest.json; this module only reads those files, runs no bundler, and never imports cms-editor. The /editor/ HTML is
// made from the manifest, which is read again when its mtime changes (so the watch build's rebuilds show at once).
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

/** The build command a missing dist/ names. */
export const BUILD_COMMAND = 'npm run build -w cms-editor';

/** The folder of the built editor: `dist/` of the cms-editor package, beside cms-server in the repo. */
export const DEFAULT_DIST_DIR = fileURLToPath(
  new URL('../../../cms-editor/dist/', import.meta.url),
);

/** What cms-editor/scripts/build.ts writes to manifest.json. */
interface Manifest {
  readonly entry: string;
  readonly css: readonly string[];
  readonly files: readonly string[];
}

interface DistFile {
  readonly body: Uint8Array;
  readonly contentType: string;
}

export interface EditorDist {
  /** The /editor/ page, for this site. Throws when the manifest cannot be read. */
  html(siteName: string): Promise<string>;
  /** One built file of the manifest, or undefined for any other name (including a path that leaves the folder). */
  file(name: string): Promise<DistFile | undefined>;
}

const TYPES: Readonly<Record<string, string>> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

function typeOf(name: string): string | undefined {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? undefined : TYPES[name.slice(dot)];
}

function escapeAttribute(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function isManifest(value: unknown): value is Manifest {
  if (typeof value !== 'object' || value === null) return false;
  const { entry, css, files } = value as Record<string, unknown>;
  const names = (list: unknown): boolean =>
    Array.isArray(list) && list.every((item) => typeof item === 'string');
  return typeof entry === 'string' && names(css) && names(files);
}

/** The /editor/ page for a manifest. The site name goes to the entry script in `data-site`. */
export function renderEditorHtml(manifest: Manifest, siteName: string): string {
  const styles = manifest.css
    .map((name) => `    <link rel="stylesheet" href="/editor/${name}" />\n`)
    .join('');
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Editor</title>
${styles}  </head>
  <body>
    <div id="app" data-site="${escapeAttribute(siteName)}"></div>
    <script type="module" src="/editor/${manifest.entry}"></script>
  </body>
</html>
`;
}

/**
 * Opens the built editor in `dir`. Rejects with a message that names the build command when the folder or its manifest
 * is missing, so a start without a build stops before it listens.
 */
export async function openEditorDist(
  dir: string = DEFAULT_DIST_DIR,
): Promise<EditorDist> {
  const manifestPath = `${dir.replace(/[/]+$/, '')}/manifest.json`;
  let cached: { mtimeMs: number; manifest: Manifest } | undefined;

  async function manifest(): Promise<Manifest> {
    const { mtimeMs } = await stat(manifestPath);
    if (cached?.mtimeMs === mtimeMs) return cached.manifest;
    const parsed: unknown = JSON.parse(await readFile(manifestPath, 'utf8'));
    if (!isManifest(parsed))
      throw new Error(`${manifestPath} is not a cms-editor manifest`);
    cached = { mtimeMs, manifest: parsed };
    return parsed;
  }

  try {
    await manifest();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error(
        `The editor is not built: ${manifestPath} is missing. Run \`${BUILD_COMMAND}\` first.`,
      );
    }
    throw error;
  }

  return {
    async html(siteName) {
      return renderEditorHtml(await manifest(), siteName);
    },
    async file(name) {
      const contentType = typeOf(name);
      if (contentType === undefined) return undefined;
      if (!(await manifest()).files.includes(name)) return undefined;
      return {
        body: await readFile(
          `${manifestPath.slice(0, -'manifest.json'.length)}${name}`,
        ),
        contentType,
      };
    },
  };
}
