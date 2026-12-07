// The browser rig (WORKPLAN 2.12b, 3.3a): the CMS on cms.localhost and its gated preview node on preview.localhost, started
// from the built sample-site bundle (no build). Shared by the browser specs. Two host names, so the preview cookie is the
// preview's own (PHASE-2-DESIGN 5.7).
import net from 'node:net';
import path from 'node:path';
import { vi } from 'vitest';
import { type CmsConfig, parseConfig } from '../../src/config/schema.ts';
import { type Running, realDeps, run } from '../../src/run.ts';
import { makeTestRoot, removeTestRoot, seedRemote } from '../helpers/git.ts';

const CMS_DIR = path.resolve(import.meta.dirname, '../..');
const RENDERER_DIR = path.resolve(CMS_DIR, '../preview-render-server');

/** A port that is free right now on 127.0.0.1. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as net.AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

export interface Rig {
  readonly running: Running;
  readonly cmsOrigin: string;
  readonly previewOrigin: string;
  readonly remote: string;
}

/**
 * Starts the CMS and its preview node from `bundle`, then runs `check`. Both are stopped, and the repo removed, whatever
 * `check` does.
 */
export async function withRig(
  bundle: string,
  check: (rig: Rig) => Promise<void>,
): Promise<void> {
  const root = await makeTestRoot();
  const configPath = path.join(root, 'cms.config.ts');
  const cmsOrigin = `http://cms.localhost:${await freePort()}`;
  const previewOrigin = `http://preview.localhost:${await freePort()}`;
  const remote = await seedRemote(root);
  const config: CmsConfig = parseConfig({
    site: 'sample-site',
    remote,
    previewSiteConfig: 'preview-render-server/sites/sample-site.config.ts',
    origins: { cms: cmsOrigin, preview: previewOrigin },
  });
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  let running: Running | undefined;
  try {
    running = await run(
      ['--bundle', bundle, configPath],
      {},
      {
        ...realDeps,
        loadConfig: () =>
          Promise.resolve({
            ...config,
            previewSiteConfig: path.join(
              RENDERER_DIR,
              'sites',
              'sample-site.config.ts',
            ),
          }),
        logger,
      },
    );
    await check({ running, cmsOrigin, previewOrigin, remote });
  } finally {
    await running?.stop();
    await removeTestRoot(root);
  }
}
