import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { diagnosticsAnswerSchema, type StatusBody } from 'cms-contract';
import { Hono } from 'hono';
import { afterEach, describe, expect, it } from 'vitest';
import type { BundleSource } from '../bundle/source.ts';
import type { StatusSource } from '../preview/status.ts';
import { registerDiagnosticsRoutes } from './diagnostics-routes.ts';

const TOKEN = 'remote-token-value';
const SECRET = 'preview-secret-value';
const DOCUMENT_TEXT = 'a line of a post that must never leave the site';

const made: string[] = [];

afterEach(async () => {
  for (const dir of made.splice(0))
    await rm(dir, { recursive: true, force: true });
});

/** A site folder with one post, whose text is DOCUMENT_TEXT. */
async function siteWithPost(): Promise<string> {
  const site = await mkdtemp(join(tmpdir(), 'avc-diagnostics-'));
  made.push(site);
  await mkdir(join(site, 'src', 'content', 'posts'), { recursive: true });
  await writeFile(
    join(site, 'src', 'content', 'posts', 'a.md'),
    `---\ntitle: A\n---\n${DOCUMENT_TEXT}\n`,
  );
  return site;
}

const STATUS: StatusBody = {
  builder: 'on',
  build: { state: 'failed', error: `build saw ${SECRET}`, failedCommit: null },
  node: { state: 'ready', bundleId: 'b-1', error: null },
  lastSync: null,
  syncError: `fetch of https://user:${TOKEN}@host failed`,
  renamed: [],
  changesetSize: null,
  publish: { state: 'idle', error: null },
  renderMode: 'shared',
  renderSpares: null,
  errors: { protocolMismatch: null, upstreamBuildFailed: null, swap: null },
};

const status: StatusSource = { snapshot: async () => STATUS };

const bundle: BundleSource = {
  current: async () => ({
    dir: 'unused',
    identity: {
      bundleId: 'b-1',
      siteCommit: null,
      protocolVersion: 2,
      astroVersion: '5.7.1',
      builtAt: '2026-12-06T10:00:00.000Z',
    },
  }),
};

/** An app with GET /api/diagnostics over a site folder, the remote, the secrets and the bundle and status given. */
function appWith(siteFolder: string, source: BundleSource = bundle): Hono {
  const app = new Hono();
  registerDiagnosticsRoutes(app, {
    site: 'demo',
    versions: {
      avc: '0.1.0-alpha.0',
      protocol: 2,
      astro: null,
      node: '26.0.0',
    },
    renderIsolation: { mode: 'auto', spares: 2, idleMinutes: 15 },
    remote: `https://user:${TOKEN}@host/repo.git?x=1`,
    siteFolder,
    secrets: [SECRET],
    bundle: source,
    status,
  });
  return app;
}

describe('GET /api/diagnostics', () => {
  it('answers a body that its cms-contract schema parses, with no key the schema lacks', async () => {
    const body: unknown = await (
      await appWith(await siteWithPost()).request('/api/diagnostics')
    ).json();
    expect(diagnosticsAnswerSchema.parse(body)).toStrictEqual(body);
  });

  it('answers 200 with the remote without its token or query, and the status errors without the secret', async () => {
    const response = await appWith(await siteWithPost()).request(
      '/api/diagnostics',
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      remote: string;
      errors: { build: string; sync: string };
    };
    expect(body.remote).toBe('https://host/repo.git');
    expect(body.errors.build).toBe('build saw ***');
    expect(body.errors.sync).toBe('fetch of https://***:***@host failed');
  });

  it('never answers the token, the secret, or the text of a document', async () => {
    const text = JSON.stringify(
      await (
        await appWith(await siteWithPost()).request('/api/diagnostics')
      ).json(),
    );
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain(DOCUMENT_TEXT);
  });

  it('answers 200 with no bundle when the source has none', async () => {
    const response = await appWith(await siteWithPost(), {
      current: async () => null,
    }).request('/api/diagnostics');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ bundle: null });
  });
});
