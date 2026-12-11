import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type CmsHandle,
  type DemoDeps,
  demoPathsOf,
  realDemoDeps,
  runDemo,
  waitForEditor,
} from './demo.ts';

const EXAMPLE = [
  'export default {',
  "  remote: 'https://github.com/OWNER/REPO.git',",
  '  origins: {',
  "    cms: 'http://cms.localhost:4400',",
  '  },',
  '};',
  '',
].join('\n');

/** The deps of one run, every step succeeding. A test overrides the step it checks. */
function depsOf(overrides: Partial<DemoDeps> = {}): DemoDeps {
  return {
    doctor: () => 0,
    seedRemote: () => {},
    exists: () => false,
    readFile: () => EXAMPLE,
    writeFile: () => {},
    buildEditor: () => 0,
    cmsOriginOf: async () => 'http://cms.localhost:4400',
    startCms: () => ({ stopped: Promise.resolve(0) }),
    waitForEditor: async () => true,
    print: () => {},
    ...overrides,
  };
}

describe('demoPathsOf', () => {
  it('names the remote, the sample site and the two config files under the root', () => {
    const root = resolve('repo-root');
    expect(demoPathsOf(root)).toStrictEqual({
      remoteDir: join(root, '.dev', 'remote.git'),
      siteDir: join(root, 'sample-site'),
      config: join(root, 'cms.config.ts'),
      example: join(root, 'cms.config.example.ts'),
    });
  });
});

describe('runDemo', () => {
  it('stops before any other step when doctor fails, and says to run the demo again', async () => {
    const seedRemote = vi.fn();
    const buildEditor = vi.fn(() => 0);
    const print = vi.fn();
    const paths = demoPathsOf(resolve('repo-root'));
    const code = await runDemo(
      paths,
      depsOf({ doctor: () => 1, seedRemote, buildEditor, print }),
    );
    expect(code).toBe(1);
    expect(seedRemote).not.toHaveBeenCalled();
    expect(buildEditor).not.toHaveBeenCalled();
    expect(print.mock.calls).toStrictEqual([
      [
        'The checks above failed. Fix each FAIL line, then run npm run demo again.',
      ],
    ]);
  });

  it('seeds the remote from the sample site, then writes the config that names it', async () => {
    const paths = demoPathsOf(resolve('repo-root'));
    const seedRemote = vi.fn();
    const writeFile = vi.fn();
    await runDemo(paths, depsOf({ seedRemote, writeFile }));
    expect(seedRemote.mock.calls).toStrictEqual([
      [paths.remoteDir, paths.siteDir],
    ]);
    const remote = JSON.stringify(pathToFileURL(paths.remoteDir).href);
    expect(writeFile.mock.calls).toStrictEqual([
      [
        paths.config,
        EXAMPLE.replace("'https://github.com/OWNER/REPO.git'", remote),
      ],
    ]);
  });

  it('keeps an existing config, and says so', async () => {
    const paths = demoPathsOf(resolve('repo-root'));
    const writeFile = vi.fn();
    const print = vi.fn();
    await runDemo(
      paths,
      depsOf({ exists: (path) => path === paths.config, writeFile, print }),
    );
    expect(writeFile).not.toHaveBeenCalled();
    expect(print.mock.calls[0]).toStrictEqual([
      `Kept ${paths.config}; delete it to write a new one for the sample site.`,
    ]);
  });

  it('stops before the CMS starts when the editor does not build', async () => {
    const startCms = vi.fn(() => ({ stopped: Promise.resolve(0) }));
    const code = await runDemo(
      demoPathsOf(resolve('repo-root')),
      depsOf({ buildEditor: () => 2, startCms }),
    );
    expect(code).toBe(1);
    expect(startCms).not.toHaveBeenCalled();
  });

  it('starts the CMS on its config, prints the editor URL, and returns the exit code of the CMS', async () => {
    const paths = demoPathsOf(resolve('repo-root'));
    const startCms = vi.fn(() => ({ stopped: Promise.resolve(5) }));
    const print = vi.fn();
    const code = await runDemo(paths, depsOf({ startCms, print }));
    expect(startCms.mock.calls).toStrictEqual([[paths.config]]);
    expect(print.mock.calls.at(-1)).toStrictEqual([
      'Editor: http://cms.localhost:4400/  (press Ctrl+C to stop the CMS)',
    ]);
    expect(code).toBe(5);
  });

  it('says the editor did not answer, and returns the exit code of the CMS', async () => {
    const print = vi.fn();
    const code = await runDemo(
      demoPathsOf(resolve('repo-root')),
      depsOf({
        waitForEditor: async () => false,
        startCms: () => ({ stopped: Promise.resolve(3) }),
        print,
      }),
    );
    expect(code).toBe(3);
    expect(print.mock.calls.at(-1)).toStrictEqual([
      'The editor did not answer at http://cms.localhost:4400/. Read the messages above for the reason.',
    ]);
  });

  it('reads the origin from the config file it is about to start', async () => {
    const paths = demoPathsOf(resolve('repo-root'));
    const cmsOriginOf = vi.fn(async () => 'http://cms.localhost:4400');
    await runDemo(paths, depsOf({ cmsOriginOf }));
    expect(cmsOriginOf.mock.calls).toStrictEqual([[paths.config]]);
  });
});

describe('realDemoDeps', () => {
  it('tells whether a file exists, and reads and writes it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'avc-demo-'));
    try {
      const file = join(dir, 'cms.config.ts');
      expect(realDemoDeps.exists(file)).toBe(false);
      realDemoDeps.writeFile(file, 'export default {};\n');
      expect(existsSync(file)).toBe(true);
      expect(realDemoDeps.exists(file)).toBe(true);
      expect(realDemoDeps.readFile(file)).toBe('export default {};\n');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reads origins.cms from a real config file with the loader of cms-server', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'avc-demo-'));
    try {
      const file = join(dir, 'cms.config.ts');
      writeFileSync(
        file,
        [
          'export default {',
          "  site: 'sample-site',",
          "  remote: 'https://github.com/OWNER/REPO.git',",
          "  previewSiteConfig: 'preview-render-server/sites/sample-site.config.ts',",
          "  origins: { cms: 'http://cms.localhost:4400', preview: 'http://preview.localhost:4401' },",
          '};',
          '',
        ].join('\n'),
      );
      expect(await realDemoDeps.cmsOriginOf(file)).toBe(
        'http://cms.localhost:4400',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('waitForEditor', () => {
  let servers: Server[] = [];

  afterEach(() => {
    for (const server of servers) server.closeAllConnections();
    servers = [];
  });

  /** A server on a free loopback port that answers every request with 200. */
  async function listening(): Promise<number> {
    const server = createServer((_request, response) => {
      response.writeHead(200, { 'Content-Type': 'text/html' });
      response.end('<!doctype html>');
    });
    servers.push(server);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const address = server.address();
    return typeof address === 'object' && address !== null ? address.port : 0;
  }

  /** A port that nothing listens on: a server is opened on it, then closed. */
  async function closedPort(): Promise<number> {
    const port = await listening();
    servers.at(-1)?.closeAllConnections();
    await new Promise<void>((done) => servers.at(-1)?.close(() => done()));
    return port;
  }

  it('resolves true once the editor page answers on the CMS port', async () => {
    const port = await listening();
    const cms: CmsHandle = { stopped: new Promise<number>(() => {}) };
    expect(
      await waitForEditor(`http://cms.localhost:${port}`, cms, 10_000),
    ).toBe(true);
  });

  it('resolves false at once when the wait has run out', async () => {
    const port = await listening();
    const cms: CmsHandle = { stopped: new Promise<number>(() => {}) };
    expect(await waitForEditor(`http://cms.localhost:${port}`, cms, 0)).toBe(
      false,
    );
  });

  it('resolves false when the CMS stops before any answer', async () => {
    const port = await closedPort();
    const cms: CmsHandle = { stopped: Promise.resolve(1) };
    expect(
      await waitForEditor(`http://cms.localhost:${port}`, cms, 60_000),
    ).toBe(false);
  });
});
