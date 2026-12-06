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
  portsOf,
  type RunCommand,
} from './doctor.ts';

const exits =
  (status: number | null, timedOut = false): RunCommand =>
  () => ({ status, timedOut });

describe('checkNode', () => {
  it('passes at or above the engines major', () => {
    expect(checkNode('v26.1.0', '>=26')).toEqual({ ok: true });
  });
  it('fails below it, naming the version', () => {
    const result = checkNode('v24.0.0', '>=26');
    expect(result).toMatchObject({ ok: false });
    expect(JSON.stringify(result)).toContain('v24.0.0');
  });
  it('fails when engines.node is missing', () => {
    expect(checkNode('v26.0.0', undefined)).toMatchObject({ ok: false });
  });
});

describe('checkGit', () => {
  it('passes when git runs', () => {
    expect(checkGit(exits(0))).toEqual({ ok: true });
  });
  it('fails when it does not', () => {
    expect(checkGit(exits(null))).toMatchObject({ ok: false });
  });
});

describe('checkHost', () => {
  it('passes for loopback addresses', async () => {
    expect(
      await checkHost('cms.localhost', async () => ['127.0.0.1', '::1']),
    ).toEqual({ ok: true });
  });
  it('fails for a non-loopback address', async () => {
    expect(
      await checkHost('cms.localhost', async () => ['10.0.0.5']),
    ).toMatchObject({ ok: false });
  });
  it('fails when the lookup throws', async () => {
    const result = await checkHost('cms.localhost', async () => {
      throw new Error('ENOTFOUND');
    });
    expect(result).toMatchObject({ ok: false });
  });
});

describe('checkPort', () => {
  it('passes for a free port', async () => {
    expect(await checkPort(4400, async () => true)).toEqual({ ok: true });
  });
  it('fails for a port in use, naming it', async () => {
    const result = await checkPort(4400, async () => false);
    expect(result).toMatchObject({ ok: false });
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
    ).toEqual({ ok: true });
  });
  it('fails with the rule when it does not', () => {
    const result = checkConfigInWorkspace('/out/cms.config.ts', () => {
      throw new Error('dependencies-missing: astro cannot be resolved');
    });
    expect(result).toMatchObject({ ok: false });
    expect(JSON.stringify(result)).toContain('dependencies-missing');
  });
});

describe('checkRemote', () => {
  it('passes when ls-remote succeeds', () => {
    expect(checkRemote('git@x:y.git', exits(0))).toEqual({ ok: true });
  });
  it('fails when ls-remote fails', () => {
    expect(checkRemote('git@x:y.git', exits(128))).toMatchObject({ ok: false });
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
    expect(checkSitePackages(pkg, () => true)).toEqual({ ok: true });
  });
  it('fails naming the missing packages', () => {
    const result = checkSitePackages(pkg, (name) => name !== 'b');
    expect(result).toMatchObject({ ok: false });
    expect(JSON.stringify(result)).toContain('b');
  });
});
