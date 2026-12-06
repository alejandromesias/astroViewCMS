// `npm run doctor` (WORKPLAN 3.8a): checks that this machine can run the CMS. One function per check; each
// returns `ok` or the text that tells the user how to fix it. The effects (DNS, ports, commands) are injected,
// so the tests drive each pass and failure. Usage: npm run doctor [-- <path-to-cms.config.ts>]
import { spawnSync } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig } from '../cms-server/src/config/load.ts';
import type { CmsConfig } from '../cms-server/src/config/schema.ts';
import { checkAstroResolves } from '../cms-server/src/preview/dependencies.ts';

/** The result of a check: `ok`, or the text that says how to fix it. */
export type CheckResult =
  | { level: 'ok' }
  | { level: 'skip'; reason: string }
  | { level: 'warn' | 'fail'; fix: string };

const OK: CheckResult = { level: 'ok' };
const fail = (fix: string): CheckResult => ({ level: 'fail', fix });
const skip = (reason: string): CheckResult => ({ level: 'skip', reason });
const warn = (fix: string): CheckResult => ({ level: 'warn', fix });

/** The ports the run guide (RUN-CMS-SERVER.md, section 2) names for cms-server and the preview node. */
export const DEFAULT_PORTS = { cms: 4400, preview: 4401 } as const;
const DEFAULT_HOSTS = ['cms.localhost', 'preview.localhost'] as const;
const REMOTE_TIMEOUT_MS = 15_000;

export type RunCommand = (
  command: string,
  args: string[],
  timeoutMs?: number,
) => { status: number | null; timedOut: boolean };

/** 1. The running Node's major version satisfies `engines.node` (">=N") of the root package.json. */
export function checkNode(
  nodeVersion: string,
  enginesNode: unknown,
): CheckResult {
  const required = /^>=\s*(\d+)/.exec(String(enginesNode ?? ''));
  if (required === null) {
    return fail(
      'The root package.json has no engines.node of the form ">=N". Add it.',
    );
  }
  const need = Number(required[1]);
  const have = Number(nodeVersion.replace(/^v/, '').split('.')[0]);
  return have >= need
    ? OK
    : fail(
        `Node ${need} or newer is needed, this is ${nodeVersion}. Install Node ${need} (see .node-version).`,
      );
}

/** 2. git is on PATH. */
export function checkGit(run: RunCommand): CheckResult {
  return run('git', ['--version']).status === 0
    ? OK
    : fail('git was not found on PATH. Install git and open a new terminal.');
}

/** The hosts file of the OS, named in the warning. */
function hostsFile(platform: string): string {
  return platform === 'win32'
    ? 'C:\\Windows\\System32\\drivers\\etc\\hosts'
    : '/etc/hosts';
}

/**
 * 3. A host name resolves to loopback. Pass: it does. Warn: it does not resolve (browsers map *.localhost
 * themselves). Fail: it resolves to an address that is not loopback, a real misconfiguration.
 */
export async function checkHost(
  host: string,
  resolveHost: (host: string) => Promise<string[]>,
  platform: string = process.platform,
): Promise<CheckResult> {
  let addresses: string[];
  try {
    addresses = await resolveHost(host);
  } catch {
    addresses = [];
  }
  if (addresses.length === 0) {
    return warn(
      `Chrome, Edge and Firefox map *.localhost themselves. Safari, curl and other tools may need a hosts entry in ${hostsFile(platform)}: \`127.0.0.1 ${host}\``,
    );
  }
  const loopback = (a: string) => a === '::1' || a.startsWith('127.');
  return addresses.every(loopback)
    ? OK
    : fail(
        `${host} resolves to ${addresses.join(', ')}, not to loopback. Point it at 127.0.0.1 in ${hostsFile(platform)}.`,
      );
}

/** The host names to check: those of the configured origins, or the defaults. IP addresses and plain localhost are skipped. */
export function hostsOf(
  config: Pick<CmsConfig, 'origins'> | undefined,
): string[] {
  const names =
    config === undefined
      ? [...DEFAULT_HOSTS]
      : [config.origins.cms, config.origins.preview].map(
          (origin) => new URL(origin).hostname,
        );
  const isIp = (h: string) => /^[\d.]+$/.test(h) || h.includes(':');
  return [...new Set(names)].filter((h) => h !== 'localhost' && !isIp(h));
}

/** Prints-ready lines and the exit code: only a fail makes it non-zero. */
export function summarize(results: Array<[string, CheckResult]>): {
  lines: string[];
  exitCode: number;
} {
  const count = { ok: 0, warn: 0, fail: 0, skip: 0 };
  const lines = results.map(([label, result]) => {
    count[result.level] += 1;
    if (result.level === 'ok') return `ok   ${label}`;
    if (result.level === 'skip') return `skip ${label}: ${result.reason}`;
    const tag = result.level === 'warn' ? 'WARN' : 'FAIL';
    return `${tag} ${label}: ${result.fix}`;
  });
  const skipped = count.skip > 0 ? `, ${count.skip} skip` : '';
  lines.push(
    `${count.ok} ok, ${count.warn} warn, ${count.fail} fail${skipped}`,
  );
  return { lines, exitCode: count.fail > 0 ? 1 : 0 };
}

/** 4. A port is free. `isFree` is the probe. */
export async function checkPort(
  port: number,
  isFree: (port: number) => Promise<boolean>,
): Promise<CheckResult> {
  return (await isFree(port))
    ? OK
    : fail(
        `Port ${port} is in use. Stop the program that holds it, or change the port in the origins of cms.config.ts.`,
      );
}

/** 5. The config file is inside the workspace: astro resolves from its folder (the rule cms-server enforces at start). */
export function checkConfigInWorkspace(
  configPath: string,
  resolveAstro: (folder: string) => string = checkAstroResolves,
): CheckResult {
  try {
    resolveAstro(dirname(resolve(configPath)));
    return OK;
  } catch (error) {
    return fail(
      `${(error as Error).message} Move cms.config.ts into the workspace (the repo root).`,
    );
  }
}

/** 6. The remote answers `git ls-remote`. */
export function checkRemote(remote: string, run: RunCommand): CheckResult {
  const result = run('git', ['ls-remote', remote], REMOTE_TIMEOUT_MS);
  if (result.status === 0) return OK;
  return fail(
    result.timedOut
      ? `git ls-remote ${remote} timed out. Check the network and the remote URL.`
      : `git ls-remote ${remote} failed. Check the URL and the git sign-in (credential helper or SSH key).`,
  );
}

/** 7. Every package the site's package.json names resolves from the workspace (the 9.2 rule). */
export function checkSitePackages(
  packageJson: { dependencies?: object; devDependencies?: object },
  resolvesPackage: (name: string) => boolean,
): CheckResult {
  const names = [
    ...Object.keys(packageJson.dependencies ?? {}),
    ...Object.keys(packageJson.devDependencies ?? {}),
  ];
  const missing = names.filter((name) => !resolvesPackage(name));
  return missing.length === 0
    ? OK
    : fail(
        `The site's clone cannot resolve ${missing.length} package(s) the site names: ${missing.join(', ')}. Install them in one command: npm install --no-save <all packages>.`,
      );
}

/** True when `name` resolves from `folder` upward, by its entry or by its package.json. */
export function resolvesFrom(folder: string, name: string): boolean {
  const require = createRequire(join(folder, 'package.json'));
  for (const request of [name, `${name}/package.json`]) {
    try {
      require.resolve(request);
      return true;
    } catch {
      // try the next form
    }
  }
  return false;
}

const runCommand: RunCommand = (command, args, timeoutMs) => {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    stdio: 'ignore',
    windowsHide: true,
    timeout: timeoutMs,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
  });
  return {
    status: result.status,
    timedOut:
      (result.error as NodeJS.ErrnoException | undefined)?.code === 'ETIMEDOUT',
  };
};

async function resolveLoopback(host: string): Promise<string[]> {
  return (await lookup(host, { all: true })).map((entry) => entry.address);
}

function portIsFree(port: number): Promise<boolean> {
  return new Promise((done) => {
    const server = createServer();
    server.once('error', () => done(false));
    server.listen(port, '127.0.0.1', () => server.close(() => done(true)));
  });
}

/** The ports of the two origins, or the defaults when there is no config. */
export function portsOf(config: Pick<CmsConfig, 'origins'> | undefined): {
  cms: number;
  preview: number;
} {
  if (config === undefined) return { ...DEFAULT_PORTS };
  return {
    cms: Number(new URL(config.origins.cms).port),
    preview: Number(new URL(config.origins.preview).port),
  };
}

/** Runs every check and returns one labelled result per check. */
export async function main(argv: string[], root: string): Promise<number> {
  const results: Array<[string, CheckResult]> = [];
  const rootPackage = JSON.parse(
    readFileSync(join(root, 'package.json'), 'utf8'),
  ) as {
    engines?: { node?: string };
  };
  results.push(['node', checkNode(process.version, rootPackage.engines?.node)]);
  results.push(['git', checkGit(runCommand)]);
  const configPath = resolve(root, argv[0] ?? 'cms.config.ts');
  let config: CmsConfig | undefined;
  if (existsSync(configPath)) {
    try {
      config = await loadConfig(configPath);
    } catch (error) {
      results.push([
        'config',
        fail(`${configPath} did not load: ${(error as Error).message}`),
      ]);
    }
  }
  for (const host of hostsOf(config)) {
    results.push([host, await checkHost(host, resolveLoopback)]);
  }
  const ports = portsOf(config);
  for (const [name, port] of Object.entries(ports)) {
    results.push([`port ${port} (${name})`, await checkPort(port, portIsFree)]);
  }
  if (config !== undefined) {
    results.push(['config in workspace', checkConfigInWorkspace(configPath)]);
    results.push(['remote', checkRemote(config.remote, runCommand)]);
    const clone = join(
      dirname(configPath),
      '.cms',
      config.site,
      'repo',
      config.siteDir,
    );
    const sitePackage = join(clone, 'package.json');
    results.push([
      'site packages',
      existsSync(sitePackage)
        ? checkSitePackages(
            JSON.parse(readFileSync(sitePackage, 'utf8')),
            (name) => resolvesFrom(clone, name),
          )
        : skip('no clone yet: it is made on the first start'),
    ]);
  } else {
    const reason = 'no config to read';
    results.push(['config in workspace', skip(reason)]);
    results.push(['remote', skip(reason)]);
    results.push(['site packages', skip(reason)]);
  }

  const { lines, exitCode } = summarize(results);
  for (const line of lines) console.log(line);
  return exitCode;
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  process.exitCode = await main(process.argv.slice(2), process.cwd());
}
