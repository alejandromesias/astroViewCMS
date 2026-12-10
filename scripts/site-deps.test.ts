import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  installArgsOf,
  missingPackagesOf,
  realSiteDepsDeps,
  runSiteDeps,
  type SiteDepsDeps,
  sitePackagesOf,
} from './site-deps.ts';

/** The deps of one run: no file, every name resolves, npm succeeds. A test overrides the step it checks. */
function depsOf(overrides: Partial<SiteDepsDeps> = {}): SiteDepsDeps {
  return {
    readFile: () => undefined,
    resolves: () => true,
    npm: () => 0,
    print: () => {},
    ...overrides,
  };
}

/** The deps of a run whose site folder has `text` as its package.json. */
function siteWith(folder: string, text: string): SiteDepsDeps {
  return depsOf({
    readFile: (path) =>
      path === join(folder, 'package.json') ? text : undefined,
  });
}

describe('sitePackagesOf', () => {
  it('lists the dependencies, then the devDependencies, each with its spec', () => {
    expect(
      sitePackagesOf({
        dependencies: { a: '^1.0.0' },
        devDependencies: { b: '~2.0.0' },
      }),
    ).toStrictEqual([
      { name: 'a', spec: '^1.0.0' },
      { name: 'b', spec: '~2.0.0' },
    ]);
  });

  it('keeps the dependencies entry when a name is in both tables', () => {
    expect(
      sitePackagesOf({
        dependencies: { a: '^1' },
        devDependencies: { a: '^2' },
      }),
    ).toStrictEqual([{ name: 'a', spec: '^1' }]);
  });

  it('reads a package.json with no dependency tables as no packages', () => {
    expect(sitePackagesOf({ name: 'site' })).toStrictEqual([]);
  });

  it('keeps a name such as __proto__ as an ordinary package', () => {
    const parsed: unknown = JSON.parse('{"dependencies":{"__proto__":"^1"}}');
    expect(sitePackagesOf(parsed)).toStrictEqual([
      { name: '__proto__', spec: '^1' },
    ]);
  });

  it('refuses a package.json that is not an object', () => {
    expect(() => sitePackagesOf([])).toThrow(
      new Error('The package.json is not a JSON object.'),
    );
  });

  it('refuses a dependency table that is not an object', () => {
    expect(() => sitePackagesOf({ dependencies: [] })).toThrow(
      new Error('dependencies in the package.json is not an object.'),
    );
  });

  it('refuses a spec that is not a string, and names it', () => {
    expect(() => sitePackagesOf({ devDependencies: { a: 3 } })).toThrow(
      new Error('devDependencies.a in the package.json is not a string.'),
    );
  });
});

describe('missingPackagesOf', () => {
  it('keeps the packages that the workspace does not resolve, in order', () => {
    expect(
      missingPackagesOf(
        [
          { name: 'a', spec: '1' },
          { name: 'b', spec: '2' },
          { name: 'c', spec: '3' },
        ],
        (name) => name === 'a',
      ),
    ).toStrictEqual([
      { name: 'b', spec: '2' },
      { name: 'c', spec: '3' },
    ]);
  });
});

describe('installArgsOf', () => {
  it('makes one no-save install with every package as name@spec', () => {
    expect(
      installArgsOf([
        { name: '@astrojs/rss', spec: '^4.0.0' },
        { name: 'limax', spec: '~3.1.0' },
      ]),
    ).toStrictEqual([
      'install',
      '--no-save',
      '@astrojs/rss@^4.0.0',
      'limax@~3.1.0',
    ]);
  });
});

describe('runSiteDeps', () => {
  it('prints the usage and stops when no folder is given', () => {
    const print = vi.fn();
    expect(runSiteDeps([], depsOf({ print }))).toBe(1);
    expect(print.mock.calls).toStrictEqual([
      ['Usage: npm run site:deps -- <site folder>'],
    ]);
  });

  it('says when the folder has no package.json, and names the folder', () => {
    const folder = resolve('no-site');
    const print = vi.fn();
    expect(runSiteDeps([folder], depsOf({ print }))).toBe(1);
    expect(print.mock.calls).toStrictEqual([
      [
        `No package.json in ${folder}. Usage: npm run site:deps -- <site folder>`,
      ],
    ]);
  });

  it('says when the package.json is not valid JSON', () => {
    const folder = resolve('broken-site');
    const print = vi.fn();
    expect(runSiteDeps([folder], depsOf({ readFile: () => '{', print }))).toBe(
      1,
    );
    expect(print.mock.calls).toStrictEqual([
      [`${join(folder, 'package.json')} is not valid JSON.`],
    ]);
  });

  it('refuses a package with a local path, and installs nothing', () => {
    const folder = resolve('local-site');
    const npm = vi.fn(() => 0);
    const print = vi.fn();
    const deps = {
      ...siteWith(folder, '{"dependencies":{"x":"file:../x"}}'),
      npm,
      print,
    };
    expect(runSiteDeps([folder], deps)).toBe(1);
    expect(npm).not.toHaveBeenCalled();
    expect(print.mock.calls).toStrictEqual([
      [
        'These packages name a local path, which npm would resolve from the repo root: x@file:../x. Install them by hand.',
      ],
    ]);
  });

  it('installs the missing packages in one npm call, and names them', () => {
    const folder = resolve('astro-site');
    const npm = vi.fn(() => 0);
    const print = vi.fn();
    const text = JSON.stringify({
      dependencies: { a: '^1', b: '^2' },
      devDependencies: { c: '^3' },
    });
    const deps = {
      ...siteWith(folder, text),
      resolves: (name: string) => name === 'a',
      npm,
      print,
    };
    expect(runSiteDeps([folder], deps)).toBe(0);
    expect(npm.mock.calls).toStrictEqual([
      [['install', '--no-save', 'b@^2', 'c@^3']],
    ]);
    expect(print.mock.calls).toStrictEqual([
      [
        'Installing 2 package(s) the workspace lacks, in one npm install --no-save: b@^2, c@^3',
      ],
      [
        'Installed 2 package(s). npm ci removes them: run this command again after an npm ci.',
      ],
    ]);
  });

  it('says that nothing is missing when every package resolves, and installs nothing', () => {
    const folder = resolve('full-site');
    const npm = vi.fn(() => 0);
    const print = vi.fn();
    const deps = {
      ...siteWith(folder, '{"dependencies":{"typescript":"^6"}}'),
      npm,
      print,
    };
    expect(runSiteDeps([folder], deps)).toBe(0);
    expect(npm).not.toHaveBeenCalled();
    expect(print.mock.calls).toStrictEqual([
      [
        `All 1 packages of ${folder} resolve from the workspace. Nothing to install.`,
      ],
    ]);
  });

  it('returns the exit code of a failed install', () => {
    const folder = resolve('failing-site');
    const print = vi.fn();
    const deps = {
      ...siteWith(folder, '{"dependencies":{"a":"^1"}}'),
      resolves: () => false,
      npm: () => 7,
      print,
    };
    expect(runSiteDeps([folder], deps)).toBe(7);
    expect(print.mock.calls.at(-1)).toStrictEqual([
      'npm install failed with exit code 7. Read the lines above.',
    ]);
  });
});

describe('realSiteDepsDeps', () => {
  it('reads a file that exists, and reports a missing one as undefined', () => {
    const dir = mkdtempSync(join(tmpdir(), 'avc-site-deps-'));
    try {
      const file = join(dir, 'package.json');
      expect(realSiteDepsDeps.readFile(file)).toBeUndefined();
      writeFileSync(file, '{"name":"site"}');
      expect(realSiteDepsDeps.readFile(file)).toBe('{"name":"site"}');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('resolves a package the repo root has, and not one it lacks', () => {
    expect(realSiteDepsDeps.resolves('typescript')).toBe(true);
    expect(realSiteDepsDeps.resolves('no-such-package-for-avc-tests')).toBe(
      false,
    );
  });
});
