// Starts the real preview node (src/start.ts) on a built fixture with a chosen render isolation, for the isolation e2e tests
// (WORKPLAN 3.0d). The node's output is kept, so a test can read its log. The config of the run is written next to the
// fixture's own, so its `root` still resolves, and removed on stop.

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import type { RenderIsolationConfig } from '../../src/types.ts';
import {
  childEnv,
  freePort,
  SERVER_DIR,
  waitForServer,
} from './preview-server.ts';

export interface IsolationNode {
  baseUrl: string;
  /** Everything the node has written to its output so far. */
  output(): string;
  pid: number;
  stop(): Promise<void>;
}

let counter = 0;

/** `fixture` is the folder name under test/fixtures; `outDir` its build (or any build folder, for a node that is meant to fail). */
export async function startIsolationNode(
  fixture: string,
  outDir: string,
  isolation: RenderIsolationConfig,
): Promise<IsolationNode> {
  const fixtureDir = path.join(SERVER_DIR, 'test/fixtures', fixture);
  counter += 1;
  const config = path.join(
    fixtureDir,
    `.run-${process.pid}-${counter}.config.ts`,
  );
  fs.writeFileSync(
    config,
    `import base from './site.config.ts';\nexport default { ...base, renderIsolation: ${JSON.stringify(isolation)} };\n`,
  );
  const inherited = childEnv();
  const port = await freePort();
  const child = spawn(
    process.execPath,
    ['src/start.ts', config, '--out', outDir],
    {
      cwd: SERVER_DIR,
      env: {
        ...inherited,
        HOST: '127.0.0.1',
        PORT: String(port),
        PREVIEW_INSECURE: '1',
      },
      // stdin stays a pipe: start.ts exits when it closes (stdin-exit.ts).
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  );
  let output = '';
  child.stdout?.on('data', (chunk) => (output += chunk));
  child.stderr?.on('data', (chunk) => (output += chunk));
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await waitForServer(baseUrl, child, () => output);
  } catch (error) {
    fs.rmSync(config, { force: true });
    throw error;
  }
  return {
    baseUrl,
    output: () => output,
    pid: child.pid ?? 0,
    stop: async () => {
      fs.rmSync(config, { force: true });
      if (child.exitCode !== null || child.signalCode !== null) return;
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    },
  };
}
