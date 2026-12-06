import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { PublishAnswer } from 'cms-contract';
import { revisionOf } from 'preview-contract';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestApp, fakeAppDeps } from '../../test/helpers/app-deps.ts';
import {
  bundleFolder,
  removeBundleFolders,
} from '../../test/helpers/bundle.ts';
import { git, makeTestRoot, removeTestRoot } from '../../test/helpers/git.ts';
import { saveRepoIn } from '../../test/helpers/repo.ts';
import { previewSays } from '../../test/helpers/save-context.ts';
import { type BundleSource, directoryBundleSource } from '../bundle/source.ts';
import type { Repo } from '../git/ops.ts';
import { createStatus } from '../preview/status.ts';
import { createApp } from './app.ts';
import { registerOverlayRoutes } from './overlay-routes.ts';

// The overlay routes are spied on, so a test can read the arguments createApp gives them. The spy runs the real function.
vi.mock('./overlay-routes.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./overlay-routes.ts')>();
  return {
    ...actual,
    registerOverlayRoutes: vi.fn(actual.registerOverlayRoutes),
  };
});

// A bundle source with no bundle: a registered bundle route answers 503 `no-bundle`, an unregistered one 404 `not_found`.
const noBundle: BundleSource = { current: async () => null };
const repo = {} as Repo;
const WORKING_COPY = 'unused-working-copy';

describe('createApp', () => {
  it('serves the editor page, its stylesheet and its script', async () => {
    const app = createTestApp(fakeAppDeps());
    const page = await app.request('/');
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('<title>Test editor</title>');
    expect((await app.request('/editor.css')).status).toBe(200);
    expect((await app.request('/editor.js')).status).toBe(200);
  });

  it('registers the site and the diagnostics routes only when they are given (3.3b)', async () => {
    const bare = createTestApp(fakeAppDeps());
    expect((await bare.request('/api/site')).status).toBe(404);
    expect((await bare.request('/api/diagnostics')).status).toBe(404);
    const given = createTestApp({
      ...fakeAppDeps(),
      site: {
        site: 'demo',
        previewOrigin: 'http://preview.localhost:4401',
        renderIsolation: { mode: 'auto', spares: 2, idleMinutes: 15 },
        versions: { avc: '0.1.0', protocol: 2, astro: null, node: '26.0.0' },
      },
      diagnostics: {
        site: 'demo',
        versions: { avc: '0.1.0', protocol: 2, astro: null, node: '26.0.0' },
        renderIsolation: { mode: 'auto', spares: 2, idleMinutes: 15 },
        remote: 'https://host/repo.git',
        siteFolder: WORKING_COPY,
        secrets: [],
        bundle: noBundle,
        status: createStatus({
          builder: 'off',
          renderMode: () => 'shared',
          renderSpares: () => null,
          node: () => ({
            state: 'stopped',
            port: 0,
            bundleId: null,
            failures: 0,
            error: null,
          }),
          changedPaths: async () => [],
        }),
      },
    });
    expect((await given.request('/api/site')).status).toBe(200);
    expect((await given.request('/api/diagnostics')).status).toBe(200);
  });

  it('registers no bundle routes without a bundle source', async () => {
    const response = await createTestApp({
      ...fakeAppDeps(),
      workingCopy: WORKING_COPY,
    }).request('/api/schema');
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'not_found' });
  });

  it('registers no bundle routes without a working copy', async () => {
    const response = await createTestApp({
      ...fakeAppDeps(),
      bundle: noBundle,
    }).request('/api/schema');
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'not_found' });
  });

  it('registers the bundle routes with a bundle source and a working copy', async () => {
    const response = await createTestApp({
      ...fakeAppDeps(),
      bundle: noBundle,
      workingCopy: WORKING_COPY,
    }).request('/api/schema');
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'no-bundle' });
  });

  it('registers no change routes without a repo', async () => {
    const app = createTestApp({
      ...fakeAppDeps(),
      bundle: noBundle,
      workingCopy: WORKING_COPY,
    });
    const response = await app.request('/api/changes');
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'not_found' });
    expect((await app.request('/api/schema')).status).toBe(503);
  });

  it('registers the change routes with a bundle source, a working copy and a repo', async () => {
    const response = await createTestApp({
      ...fakeAppDeps(),
      bundle: noBundle,
      workingCopy: WORKING_COPY,
      repo,
    }).request('/api/changes');
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'no-bundle' });
  });

  it.each([
    { missing: 'a bundle source', deps: { workingCopy: WORKING_COPY, repo } },
    { missing: 'a working copy', deps: { bundle: noBundle, repo } },
  ])(
    'registers no change routes without $missing, even with a repo',
    async ({ deps }) => {
      const response = await createTestApp({
        ...fakeAppDeps(),
        ...deps,
      }).request('/api/changes');
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: 'not_found' });
    },
  );

  it('registers GET /api/overlay only with the bundle, the working copy, the repo and the overlay dep', async () => {
    const deps = {
      ...fakeAppDeps(),
      bundle: noBundle,
      workingCopy: WORKING_COPY,
      repo,
    };
    const without = await createTestApp(deps).request('/api/overlay');
    expect(without.status).toBe(404);
    const withOverlay = await createTestApp({
      ...deps,
      overlay: { mediaFolder: 'src/assets/uploads' },
    }).request('/api/overlay');
    expect(withOverlay.status).toBe(503);
    expect(await withOverlay.json()).toStrictEqual({ error: 'no-bundle' });
  });

  it('registers GET /api/preview-url only when its dep is given, and it needs no bundle', async () => {
    expect(
      (await createTestApp(fakeAppDeps()).request('/api/preview-url')).status,
    ).toBe(404);
    const response = await createTestApp({
      ...fakeAppDeps(),
      previewUrl: {
        cmsOrigin: 'http://cms.localhost:4400',
        origin: 'http://preview.localhost:4401',
        site: 'demo',
        tokenSecret: 'a-test-secret',
        warm: async () => {},
      },
    }).request('/api/preview-url', { headers: { host: 'cms.localhost:4400' } });
    expect(response.status).toBe(400);
    expect(await response.json()).toStrictEqual({
      error: 'invalid-path',
      message:
        'The path must start with a single "/" and hold no scheme, host, backslash or control character.',
    });
  });

  it('answers a JSON 404 for an unknown path', async () => {
    const response = await createTestApp(fakeAppDeps()).request('/nope');
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'not_found' });
  });

  it('records each /api call as activity, and no other request (2.10g)', async () => {
    const touch = vi.fn();
    const app = createTestApp({ ...fakeAppDeps(), activity: { touch } });
    await app.request('/');
    expect(touch).not.toHaveBeenCalled();
    await app.request('/api/nope');
    expect(touch).toHaveBeenCalledTimes(1);
  });

  it('records no activity for a request the Host check refuses (2.10g)', async () => {
    const touch = vi.fn();
    const app = createTestApp({ ...fakeAppDeps(), activity: { touch } });
    const response = await app.request('/api/nope', {
      headers: { host: 'evil.example' },
    });
    expect(response.status).toBe(421);
    expect(touch).not.toHaveBeenCalled();
  });

  it.each(['POST', 'PUT', 'DELETE'])(
    'answers a JSON 404 for %s on an unknown path',
    async (method) => {
      const response = await createTestApp(fakeAppDeps()).request(
        '/api/changes',
        {
          method,
        },
      );
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: 'not_found' });
    },
  );
});

// The Host check (2.9f): a rebinding page's Host gets 421 on every route, and its save changes no file.
const MISDIRECTED = {
  error: 'misdirected',
  message: 'The Host header is not an address of this CMS.',
};
const ANA = 'src/content/authors/ana-torres.json';

describe('createApp: the Host check', () => {
  it.each([
    ['GET', '/'],
    ['GET', '/editor.js'],
    ['GET', '/api/schema'],
    ['GET', '/api/documents?key=authors/ana-torres'],
    ['GET', '/api/changes'],
    ['GET', '/api/overlay'],
    ['GET', '/api/preview-url?path=%2F'],
    ['GET', '/api/status'],
    ['PUT', '/api/changes'],
    ['POST', '/api/publish'],
    ['POST', '/api/media'],
    ['GET', '/nope'],
  ])('refuses %s %s from a rebinding Host with 421', async (method, path) => {
    const app = createApp({
      ...fakeAppDeps(),
      bundle: noBundle,
      workingCopy: WORKING_COPY,
      repo,
      overlay: { mediaFolder: 'src/assets/uploads' },
      previewUrl: {
        cmsOrigin: 'http://cms.localhost:4400',
        origin: 'http://preview.localhost:4401',
        site: 'demo',
        tokenSecret: 'a-test-secret',
        warm: async () => {},
      },
    });
    const response = await app.request(path, {
      method,
      headers: { host: 'localhost.evil.test' },
    });
    expect(response.status).toBe(421);
    expect(await response.json()).toStrictEqual(MISDIRECTED);
  });

  it('refuses a request with no Host header, which app.request does not send', async () => {
    const response = await createApp(fakeAppDeps()).request('/api/schema');
    expect(response.status).toBe(421);
    expect(await response.json()).toStrictEqual(MISDIRECTED);
  });
});

// The Origin check (2.14e): a write from another origin gets 403 before its route runs, so it changes nothing; a read passes.
const CROSS_ORIGIN = {
  error: 'cross-origin',
  message: 'The Origin header is not the origin of this CMS.',
};

describe('createApp: the Origin check', () => {
  const app = () =>
    createTestApp({
      ...fakeAppDeps(),
      bundle: noBundle,
      workingCopy: WORKING_COPY,
      repo,
    });

  it.each([
    ['PUT', '/api/changes'],
    ['POST', '/api/media'],
    ['POST', '/api/publish'],
  ])('refuses %s %s from another origin with 403', async (method, path) => {
    const response = await app().request(path, {
      method,
      headers: {
        origin: 'http://evil.test',
        'content-type': 'application/json',
      },
      body: '{}',
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toStrictEqual(CROSS_ORIGIN);
  });

  it('lets a GET from another origin reach its route', async () => {
    const response = await app().request('/api/schema', {
      headers: { origin: 'http://evil.test' },
    });
    expect(response.status).toBe(503);
    expect(await response.json()).toStrictEqual({ error: 'no-bundle' });
  });
});

// Each save here runs real git calls, so one test takes a few seconds under load.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

describe('PUT /api/changes from a rebinding Host', () => {
  const folders: string[] = [];
  afterEach(async () => {
    await removeBundleFolders();
    await Promise.all(
      folders.splice(0).map((folder) => removeTestRoot(folder)),
    );
  });

  // The app with the change routes over a real clone of the sample repo, as changes-routes.test.ts builds it.
  async function saveApp() {
    const root = await makeTestRoot();
    folders.push(root);
    const { repo: saves, state, config } = await saveRepoIn(root);
    const app = createApp({
      ...fakeAppDeps(),
      bundle: directoryBundleSource(await bundleFolder()),
      workingCopy: state.siteFolder,
      repo: saves,
      save: {
        config,
        preview: previewSays(),
        gate: { saveStop: () => undefined, clearFailed: () => undefined },
      },
    });
    return { app, siteFolder: state.siteFolder, repoDir: state.repoDir };
  }

  // A save that renames the author Ana, over `before` (her file as it is now).
  function anaSave(before: string): string {
    return JSON.stringify({
      changes: [
        {
          document: 'authors/ana-torres',
          baseRevision: revisionOf(before),
          data: { ...JSON.parse(before), name: 'Ana Rebound' },
        },
      ],
    });
  }

  it('refuses the save with 421 and changes no file', async () => {
    const { app, siteFolder, repoDir } = await saveApp();
    const before = await readFile(join(siteFolder, ANA), 'utf8');
    const response = await app.request('/api/changes', {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        'sec-fetch-site': 'same-origin',
        host: 'localhost.evil.test',
      },
      body: anaSave(before),
    });
    expect(response.status).toBe(421);
    expect(await response.json()).toStrictEqual(MISDIRECTED);
    expect(await readFile(join(siteFolder, ANA), 'utf8')).toBe(before);
    // No file changed anywhere in the repo, not only the one document.
    expect(await git(repoDir, ['status', '--porcelain'])).toBe('');
  });

  it('saves the same body sent to localhost', async () => {
    const { app, siteFolder } = await saveApp();
    const before = await readFile(join(siteFolder, ANA), 'utf8');
    const response = await app.request('/api/changes', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', host: 'localhost' },
      body: anaSave(before),
    });
    expect(response.status).toBe(200);
    expect(await readFile(join(siteFolder, ANA), 'utf8')).toContain(
      'Ana Rebound',
    );
  });

  // The Origin check (2.14e): a save from another origin is refused with 403 and changes no file; the CMS's own origin saves.
  it('refuses the save from another origin with 403 and changes no file', async () => {
    const { app, siteFolder, repoDir } = await saveApp();
    const before = await readFile(join(siteFolder, ANA), 'utf8');
    const response = await app.request('/api/changes', {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        host: 'localhost',
        origin: 'http://evil.test',
      },
      body: anaSave(before),
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toStrictEqual(CROSS_ORIGIN);
    expect(await readFile(join(siteFolder, ANA), 'utf8')).toBe(before);
    expect(await git(repoDir, ['status', '--porcelain'])).toBe('');
  });

  it('saves the same body sent from the CMS origin', async () => {
    const { app, siteFolder } = await saveApp();
    const before = await readFile(join(siteFolder, ANA), 'utf8');
    const response = await app.request('/api/changes', {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        host: 'localhost',
        origin: 'http://cms.localhost:4400',
      },
      body: anaSave(before),
    });
    expect(response.status).toBe(200);
    expect(await readFile(join(siteFolder, ANA), 'utf8')).toContain(
      'Ana Rebound',
    );
  });
});

// The routes createApp registers beside the editor's: the media upload, the publish, and the overlay's arguments.
describe('createApp: the media, publish and overlay routes', () => {
  it('registers POST /api/media, which answers its own refusal of a type that is not an image', async () => {
    const response = await createTestApp(fakeAppDeps()).request('/api/media', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: 'not an image',
    });
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('Not Found');
  });

  it('registers POST /api/publish only with its dep, and answers what the publish answers', async () => {
    const init = {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    };
    const without = await createTestApp(fakeAppDeps()).request(
      '/api/publish',
      init,
    );
    expect(without.status).toBe(404);
    expect(await without.json()).toStrictEqual({ error: 'not_found' });

    const answer: PublishAnswer = {
      status: 200,
      body: { commit: 'c1', overwritten: [], renamed: [] },
    };
    const publish = vi.fn(async () => answer);
    const response = await createTestApp({
      ...fakeAppDeps(),
      publish: { publish },
    }).request('/api/publish', init);
    expect(response.status).toBe(200);
    expect(await response.json()).toStrictEqual({
      commit: 'c1',
      overwritten: [],
      renamed: [],
    });
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it('gives the overlay route its bundle, repo, working copy, media and log', () => {
    const deps = fakeAppDeps();
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    createApp({
      ...deps,
      bundle: noBundle,
      workingCopy: WORKING_COPY,
      repo,
      overlay: { mediaFolder: 'src/assets/uploads', log },
    });
    expect(registerOverlayRoutes).toHaveBeenLastCalledWith(expect.anything(), {
      source: noBundle,
      repo,
      siteFolder: WORKING_COPY,
      media: deps.media,
      mediaFolder: 'src/assets/uploads',
      log,
    });
  });

  it('does not register the overlay route without a repo, even with the bundle, the working copy and the overlay dep', async () => {
    const response = await createTestApp({
      ...fakeAppDeps(),
      bundle: noBundle,
      workingCopy: WORKING_COPY,
      overlay: { mediaFolder: 'src/assets/uploads' },
    }).request('/api/overlay');
    expect(response.status).toBe(404);
    expect(await response.json()).toStrictEqual({ error: 'not_found' });
  });
});
