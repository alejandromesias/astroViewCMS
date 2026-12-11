// `npm run site:deps -- <site folder>` (WORKPLAN 3.8b, PHASE-3-DESIGN 9.2): installs in one command the packages that a site
// names (its dependencies and devDependencies) and the workspace lacks. The workspace holds the packages a site imports
// (D23 option A), so the install runs at the repo root with --no-save: it leaves package.json alone, and `npm ci` removes
// the packages it added. Relative paths are read from the repo root, where npm runs. Usage: npm run site:deps -- <folder>
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolvesFrom } from './doctor.ts';

const REPO = resolve(import.meta.dirname, '..');
const USAGE = 'Usage: npm run site:deps -- <site folder>';
/** A URL spec (`https:`, `git+ssh:`, ...): a remote, never local. */
const URL_SPEC = /^[a-z][a-z0-9+.-]*:\/\//i;
/** npm's hosted git prefixes. `github:example/demo.tgz` is a git spec to npm, whatever its suffix. */
const HOSTED_SPEC = /^(?:github|gitlab|bitbucket|gist):/i;
/** The scp-like form `user@host:path` (`git@github.com:u/r.git`), which is git. */
const SCP_SPEC = /^[^/\\]+@[^/\\]+:/;
/** A path: `file:`, `link:` or `workspace:`, or a name that starts with `.`, `/`, `~`, a drive (`C:\`) or `\\` (UNC). */
const PATH_SPEC = /^(?:(?:file|link|workspace):|[.\\/~]|[a-z]:[\\/]|\\\\)/i;
/** The GitHub shorthand `owner/repo`, with an optional `#ref`. npm reads it as git. */
const SHORTHAND_SPEC = /^[^/\\]+\/[^/\\#]+(?:#.*)?$/;
/** A bare tarball file name (no folder), which npm reads as a local file. */
const BARE_TARBALL_SPEC = /^[^/\\:]+\.(?:tgz|tar|tar\.gz)$/i;

/**
 * True when npm would resolve the spec from the repo root, not from the site: a path, a file, a link or a workspace, as
 * npm classifies them. A registry range or alias, a git spec (hosted prefix, scp-like, or `owner/repo`), and a remote
 * URL are not local. Checked against npm-package-arg's own classification in site-deps.test.ts.
 */
export function isLocalSpec(spec: string): boolean {
  if (URL_SPEC.test(spec) || HOSTED_SPEC.test(spec) || SCP_SPEC.test(spec)) {
    return false;
  }
  if (spec.startsWith('npm:')) return false;
  if (PATH_SPEC.test(spec)) return true;
  if (SHORTHAND_SPEC.test(spec)) return false;
  if (/[\\/]/.test(spec)) return true;
  return BARE_TARBALL_SPEC.test(spec);
}

/** A package a site names: its name, and the version range (or other spec) the site gives it. */
export interface SitePackage {
  readonly name: string;
  readonly spec: string;
}

/** The fields of a package.json, read as a record when the value is an object (not an array, not null). */
function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** One dependency table of the package.json, as name and spec pairs. A missing table is empty; a table that is not an object of strings throws. */
function tableOf(
  packageJson: Record<string, unknown>,
  field: string,
): Array<[string, string]> {
  if (!Object.hasOwn(packageJson, field)) return [];
  const table = recordOf(packageJson[field]);
  if (table === undefined)
    throw new Error(`${field} in the package.json is not an object.`);
  const entries: Array<[string, unknown]> = Object.entries(table);
  return entries.map(([name, spec]) => {
    if (typeof spec !== 'string')
      throw new Error(`${field}.${name} in the package.json is not a string.`);
    return [name, spec];
  });
}

/**
 * The packages a site's package.json names: dependencies first, then devDependencies. A name in both keeps the
 * dependencies entry. Throws when the file is not an object or a table is not an object of strings.
 */
export function sitePackagesOf(packageJson: unknown): SitePackage[] {
  const record = recordOf(packageJson);
  if (record === undefined)
    throw new Error('The package.json is not a JSON object.');
  const found = new Map<string, string>();
  for (const field of ['dependencies', 'devDependencies']) {
    for (const [name, spec] of tableOf(record, field)) {
      if (!found.has(name)) found.set(name, spec);
    }
  }
  return [...found].map(([name, spec]) => ({ name, spec }));
}

/** The packages that `resolves` does not find from the workspace, in their order. */
export function missingPackagesOf(
  packages: readonly SitePackage[],
  resolves: (name: string) => boolean,
): SitePackage[] {
  return packages.filter((pkg) => !resolves(pkg.name));
}

/** The npm arguments of the one install: every package as `name@spec`, with --no-save. */
export function installArgsOf(packages: readonly SitePackage[]): string[] {
  return [
    'install',
    '--no-save',
    ...packages.map(({ name, spec }) => `${name}@${spec}`),
  ];
}

/** The effects of the command. `realSiteDepsDeps` holds the real ones. */
export interface SiteDepsDeps {
  /** The text of a file, or undefined when there is no file. */
  readFile(path: string): string | undefined;
  /** True when `name` resolves from the workspace (the rule doctor uses). */
  resolves(name: string): boolean;
  /** Runs npm with `args` at the repo root and returns its exit code. */
  npm(args: string[]): number;
  print(line: string): void;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Parses a package.json text. Throws with the file's name when it is not JSON. */
function parsedOf(text: string, file: string): unknown {
  try {
    const value: unknown = JSON.parse(text);
    return value;
  } catch {
    throw new Error(`${file} is not valid JSON.`);
  }
}

function listOf(packages: readonly SitePackage[]): string {
  return packages.map(({ name, spec }) => `${name}@${spec}`).join(', ');
}

/** Runs the command and returns its exit code: 0 when every package resolves, or after one install that worked. */
export function runSiteDeps(
  argv: readonly string[],
  deps: SiteDepsDeps,
): number {
  const folderArg = argv[0];
  if (folderArg === undefined) {
    deps.print(USAGE);
    return 1;
  }
  const folder = resolve(folderArg);
  const file = join(folder, 'package.json');
  const text = deps.readFile(file);
  if (text === undefined) {
    deps.print(`No package.json in ${folder}. ${USAGE}`);
    return 1;
  }
  let packages: SitePackage[];
  try {
    packages = sitePackagesOf(parsedOf(text, file));
  } catch (error) {
    deps.print(messageOf(error));
    return 1;
  }
  const local = packages.filter((pkg) => isLocalSpec(pkg.spec));
  if (local.length > 0) {
    deps.print(
      `These packages name a local path, which npm would resolve from the repo root: ${listOf(local)}. Install them by hand.`,
    );
    return 1;
  }
  const missing = missingPackagesOf(packages, deps.resolves);
  if (missing.length === 0) {
    deps.print(
      `All ${packages.length} packages of ${folder} resolve from the workspace. Nothing to install.`,
    );
    return 0;
  }
  deps.print(
    `Installing ${missing.length} package(s) the workspace lacks, in one npm install --no-save: ${listOf(missing)}`,
  );
  const code = deps.npm(installArgsOf(missing));
  if (code !== 0) {
    deps.print(
      `npm install failed with exit code ${code}. Read the lines above.`,
    );
    return code;
  }
  deps.print(
    `Installed ${missing.length} package(s). npm ci removes them: run this command again after an npm ci.`,
  );
  return 0;
}

/**
 * Runs npm the way `npm run` started it: its CLI file under this Node, with the arguments as an argv array (no shell, so
 * a spec from a site's package.json is never read by one). Without `npm_execpath` (the command was run with Node
 * directly) the CLI cannot be located, so it says to use `npm run` and returns 1.
 */
export function npmOf(
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
  run: typeof spawnSync = spawnSync,
): number {
  const npmCli = env.npm_execpath;
  if (npmCli === undefined) {
    console.log(
      `Run this command through npm: ${USAGE.replace('Usage: ', '')}`,
    );
    return 1;
  }
  return (
    run(process.execPath, [npmCli, ...args], {
      cwd: REPO,
      stdio: 'inherit',
      windowsHide: true,
    }).status ?? 1
  );
}

export const realSiteDepsDeps: SiteDepsDeps = {
  readFile: (path) =>
    existsSync(path) ? readFileSync(path, 'utf8') : undefined,
  resolves: (name) => resolvesFrom(REPO, name),
  npm: npmOf,
  print: (line) => console.log(line),
};

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  process.exitCode = runSiteDeps(process.argv.slice(2), realSiteDepsDeps);
}
