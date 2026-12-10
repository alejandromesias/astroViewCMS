// `npm run demo` (WORKPLAN 3.8b, PHASE-3-DESIGN 9.1): the first run of the CMS on the sample site, in one command. It runs
// `doctor`, makes the local bare remote from sample-site and writes cms.config.ts for it (each only when it is missing, so a
// second run reuses them and the clone), builds the editor, starts cms-server and prints the editor's URL. Every outside call
// is a field of DemoDeps; the real ones are the default, so the tests drive each step. Usage: npm run demo
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { renderConfig, seedRemote } from '../cms-server/scripts/dev-remote.ts';
import { loadConfig } from '../cms-server/src/config/load.ts';

const REPO = resolve(import.meta.dirname, '..');
/** How long the editor may take to answer once the CMS is started, in milliseconds. */
export const EDITOR_WAIT_MS = 60_000;
const POLL_MS = 500;

/** The files a demo reads and writes. */
export interface DemoPaths {
  readonly remoteDir: string;
  readonly siteDir: string;
  readonly config: string;
  readonly example: string;
}

/** A started CMS. `stopped` resolves with its exit code when it ends. */
export interface CmsHandle {
  readonly stopped: Promise<number>;
}

/** Every outside call of the demo. `realDemoDeps` holds the real ones. */
export interface DemoDeps {
  /** Runs `doctor` (3.8a) and returns its exit code. */
  doctor(): number;
  /** Makes the bare remote from the site's folder when it is missing (dev-remote.ts). */
  seedRemote(remoteDir: string, siteDir: string): void;
  exists(path: string): boolean;
  readFile(path: string): string;
  writeFile(path: string, text: string): void;
  /** Builds the editor into cms-editor/dist/ and returns the build's exit code. */
  buildEditor(): number;
  /** The CMS origin named by the config (`origins.cms`). */
  cmsOriginOf(configPath: string): Promise<string>;
  startCms(configPath: string): CmsHandle;
  /** Resolves true once the editor answers on the CMS port, false when the CMS stops first or the wait runs out. */
  waitForEditor(origin: string, cms: CmsHandle): Promise<boolean>;
  print(line: string): void;
}

/** The paths of a demo under the repo root `root`. */
export function demoPathsOf(root: string): DemoPaths {
  return {
    remoteDir: join(root, '.dev', 'remote.git'),
    siteDir: join(root, 'sample-site'),
    config: join(root, 'cms.config.ts'),
    example: join(root, 'cms.config.example.ts'),
  };
}

/**
 * Runs the demo and returns its exit code. A failed check or a failed editor build stops it before the CMS starts. Once
 * the editor answers, the exit code is the CMS's own, when it stops.
 */
export async function runDemo(
  paths: DemoPaths,
  deps: DemoDeps,
): Promise<number> {
  if (deps.doctor() !== 0) {
    deps.print(
      'The checks above failed. Fix each FAIL line, then run npm run demo again.',
    );
    return 1;
  }
  deps.seedRemote(paths.remoteDir, paths.siteDir);
  if (deps.exists(paths.config)) {
    deps.print(
      `Kept ${paths.config}; delete it to write a new one for the sample site.`,
    );
  } else {
    const remote = pathToFileURL(paths.remoteDir).href;
    deps.writeFile(
      paths.config,
      renderConfig(deps.readFile(paths.example), remote),
    );
    deps.print(`Wrote ${paths.config} for the sample site's remote.`);
  }
  if (deps.buildEditor() !== 0) {
    deps.print(
      'The editor did not build: read the error above, then run npm run demo again.',
    );
    return 1;
  }
  const origin = await deps.cmsOriginOf(paths.config);
  const cms = deps.startCms(paths.config);
  if (await deps.waitForEditor(origin, cms)) {
    deps.print(
      `Editor: ${new URL('/', origin).href}  (press Ctrl+C to stop the CMS)`,
    );
  } else {
    deps.print(
      `The editor did not answer at ${new URL('/', origin).href}. Read the messages above for the reason.`,
    );
  }
  return cms.stopped;
}

/** True when a GET to `url` gets a 2xx answer. A connection that is refused is not an answer. */
async function answers(url: string): Promise<boolean> {
  try {
    const response = await fetch(url);
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Polls the editor's page on the CMS port until it answers, the CMS stops, or `waitMs` passes. The request goes to
 * 127.0.0.1, because not every system resolves `*.localhost`; the Host header is then 127.0.0.1, which the CMS allows.
 */
export async function waitForEditor(
  origin: string,
  cms: CmsHandle,
  waitMs: number = EDITOR_WAIT_MS,
): Promise<boolean> {
  let stopped = false;
  void cms.stopped.then(() => {
    stopped = true;
  });
  const url = new URL('/', origin);
  url.hostname = '127.0.0.1';
  const deadline = Date.now() + waitMs;
  while (!stopped && Date.now() < deadline) {
    if (await answers(url.href)) return true;
    await new Promise((done) => setTimeout(done, POLL_MS));
  }
  return false;
}

/** Runs a script with Node in the repo root, and returns its exit code (1 when it was ended by a signal). */
function runNode(script: string): number {
  return (
    spawnSync(process.execPath, [script], {
      cwd: REPO,
      stdio: 'inherit',
      windowsHide: true,
    }).status ?? 1
  );
}

/** Starts cms-server on the config. Its log goes to this terminal; the exit code is its own. */
function startCmsProcess(configPath: string): CmsHandle {
  const child: ChildProcess = spawn(
    process.execPath,
    [join(REPO, 'cms-server', 'src', 'main.ts'), configPath],
    { cwd: REPO, stdio: 'inherit', windowsHide: true },
  );
  return {
    stopped: new Promise((done) => {
      child.once('exit', (code) => done(code ?? 1));
      child.once('error', () => done(1));
    }),
  };
}

export const realDemoDeps: DemoDeps = {
  doctor: () => runNode(join(REPO, 'scripts', 'doctor.ts')),
  seedRemote,
  exists: existsSync,
  readFile: (path) => readFileSync(path, 'utf8'),
  writeFile: (path, text) => writeFileSync(path, text, 'utf8'),
  buildEditor: () => runNode(join(REPO, 'cms-editor', 'scripts', 'build.ts')),
  cmsOriginOf: async (path) => (await loadConfig(path)).origins.cms,
  startCms: startCmsProcess,
  waitForEditor,
  print: (line) => console.log(line),
};

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  process.exitCode = await runDemo(demoPathsOf(REPO), realDemoDeps);
}
