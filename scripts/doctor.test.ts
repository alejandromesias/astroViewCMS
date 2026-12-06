import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkConfigInWorkspace,
  checkGit,
  checkHost,
  checkNode,
  checkPort,
  checkRemote,
  checkSitePackages,
  DEFAULT_PORTS,
  hostsOf,
  portsOf,
  type RunCommand,
  resolvesFrom,
  summarize,
} from './doctor.ts';

const exits =
  (status: number | null, timedOut = false): RunCommand =>
  () => ({ status, timedOut });

describe('checkNode', () => {
  it('passes at or above the engines major', () => {
    expect(checkNode('v26.1.0', '>=26')).toEqual({ level: 'ok' });
  });
  it('fails below it, naming the version', () => {
    const result = checkNode('v24.0.0', '>=26');
    expect(result).toMatchObject({ level: 'fail' });
    expect(JSON.stringify(result)).toContain('v24.0.0');
  });
  it('fails when engines.node is missing', () => {
    expect(checkNode('v26.0.0', undefined)).toMatchObject({ level: 'fail' });
  });
});

describe('checkGit', () => {
  it('passes when git runs', () => {
    expect(checkGit(exits(0))).toEqual({ level: 'ok' });
  });
  it('fails when it does not', () => {
    expect(checkGit(exits(null))).toMatchObject({ level: 'fail' });
  });
});

describe('checkHost', () => {
  it('passes for loopback addresses', async () => {
    expect(
      await checkHost('cms.localhost', async () => ['127.0.0.1', '::1']),
    ).toEqual({ level: 'ok' });
  });
  it('warns when the name does not resolve, naming the hosts file', async () => {
    const lookup = async (): Promise<string[]> => {
      throw new Error('ENOTFOUND');
    };
    const win = await checkHost('cms.localhost', lookup, 'win32');
    expect(win).toMatchObject({ level: 'warn' });
    expect(JSON.stringify(win)).toContain('drivers');
    expect(
      JSON.stringify(await checkHost('cms.localhost', lookup, 'linux')),
    ).toContain('/etc/hosts');
  });
  it('fails when it resolves to a non-loopback address', async () => {
    expect(
      await checkHost('cms.localhost', async () => ['10.0.0.5']),
    ).toMatchObject({ level: 'fail' });
  });
});

describe('hostsOf', () => {
  it('uses the default names without a config', () => {
    expect(hostsOf(undefined)).toEqual(['cms.localhost', 'preview.localhost']);
  });
  it('uses the origins hosts and skips IPs and plain localhost', () => {
    expect(
      hostsOf({
        origins: {
          cms: 'http://127.0.0.1:4400',
          preview: 'http://localhost:4401',
        },
      }),
    ).toEqual([]);
    expect(
      hostsOf({
        origins: { cms: 'http://a.test:1', preview: 'http://b.test:2' },
      }),
    ).toEqual(['a.test', 'b.test']);
  });
});

describe('summarize', () => {
  it('exits 0 on a warn and counts each level', () => {
    const out = summarize([
      ['a', { level: 'ok' }],
      ['b', { level: 'warn', fix: 'x' }],
    ]);
    expect(out.exitCode).toBe(0);
    expect(out.lines.at(-1)).toBe('1 ok, 1 warn, 0 fail');
  });
  it('exits non-zero on a fail', () => {
    const out = summarize([
      ['b', { level: 'warn', fix: 'x' }],
      ['c', { level: 'fail', fix: 'y' }],
    ]);
    expect(out.exitCode).toBe(1);
    expect(out.lines.at(-1)).toBe('0 ok, 1 warn, 1 fail');
  });
});

describe('checkPort', () => {
  it('passes for a free port', async () => {
    expect(await checkPort(4400, async () => true)).toEqual({ level: 'ok' });
  });
  it('fails for a port in use, naming it', async () => {
    const result = await checkPort(4400, async () => false);
    expect(result).toMatchObject({ level: 'fail' });
    expect(JSON.stringify(result)).toContain('4400');
  });
});

describe('portsOf', () => {
  it('uses the defaults without a config', () => {
    expect(portsOf(undefined)).toEqual(DEFAULT_PORTS);
  });
  it('reads the ports from the origins', () => {
    expect(
      portsOf({
        origins: {
          cms: 'http://cms.localhost:5000',
          preview: 'http://preview.localhost:5001',
        },
      }),
    ).toEqual({ cms: 5000, preview: 5001 });
  });
});

describe('checkConfigInWorkspace', () => {
  it('passes when astro resolves from the config folder', () => {
    expect(
      checkConfigInWorkspace(
        '/ws/cms.config.ts',
        () => '/ws/node_modules/astro',
      ),
    ).toEqual({ level: 'ok' });
  });
  it('fails with the rule when it does not', () => {
    const result = checkConfigInWorkspace('/out/cms.config.ts', () => {
      throw new Error('dependencies-missing: astro cannot be resolved');
    });
    expect(result).toMatchObject({ level: 'fail' });
    expect(JSON.stringify(result)).toContain('dependencies-missing');
  });
});

describe('checkRemote', () => {
  it('passes when ls-remote succeeds', () => {
    expect(checkRemote('git@x:y.git', exits(0))).toEqual({ level: 'ok' });
  });
  it('fails when ls-remote fails', () => {
    expect(checkRemote('git@x:y.git', exits(128))).toMatchObject({
      level: 'fail',
    });
  });
  it('says so on a timeout', () => {
    expect(
      JSON.stringify(checkRemote('git@x:y.git', exits(null, true))),
    ).toContain('timed out');
  });
});

describe('checkSitePackages', () => {
  const pkg = { dependencies: { a: '1' }, devDependencies: { b: '1' } };
  it('passes when every package resolves', () => {
    expect(checkSitePackages(pkg, () => true)).toEqual({ level: 'ok' });
  });
  it('fails naming the missing packages', () => {
    const result = checkSitePackages(pkg, (name) => name !== 'b');
    expect(result).toMatchObject({ level: 'fail' });
    expect(JSON.stringify(result)).toContain('b');
  });
});

describe('resolvesFrom (the site clone)', () => {
  it('finds a package in the clone and fails on a missing one', () => {
    const clone = mkdtempSync(join(tmpdir(), 'doctor-'));
    try {
      const pkg = join(clone, 'node_modules', 'local-only-pkg');
      mkdirSync(pkg, { recursive: true });
      writeFileSync(join(pkg, 'package.json'), '{"name":"local-only-pkg"}');
      expect(resolvesFrom(clone, 'local-only-pkg')).toBe(true);
      expect(resolvesFrom(clone, 'definitely-not-installed-pkg')).toBe(false);
    } finally {
      rmSync(clone, { recursive: true, force: true });
    }
  });
});

describe('summarize with a skip', () => {
  it('prints the skip, counts it and keeps the exit code at 0', () => {
    const out = summarize([['remote', { level: 'skip', reason: 'no config' }]]);
    expect(out.exitCode).toBe(0);
    expect(out.lines[0]).toBe('skip remote: no config');
    expect(out.lines.at(-1)).toContain('1 skip');
  });
});
