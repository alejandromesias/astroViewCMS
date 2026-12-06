import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

let dir: string;
let parent: ChildProcess | undefined;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avc-orphans-'));
  fs.mkdirSync(path.join(dir, 'server'));
  fs.writeFileSync(
    path.join(dir, 'server/entry.mjs'),
    "export const options = { mode: 'middleware' };\nexport const handler = (req, res) => { res.writeHead(204); res.end(); };\n",
  );
});
afterEach(() => {
  parent?.kill('SIGKILL');
  parent = undefined;
  fs.rmSync(dir, { recursive: true, force: true });
});

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Starts the stand-in node and waits for its line of process ids. */
function startParent(): Promise<{ parent: number; children: number[] }> {
  const script = path.resolve(
    import.meta.dirname,
    '../../test/support/orphan-parent.ts',
  );
  const started = spawn(process.execPath, [script, dir], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  parent = started;
  return new Promise((resolve, reject) => {
    let text = '';
    started.stdout?.on('data', (chunk: Buffer) => {
      text += chunk;
      if (text.includes('\n')) resolve(JSON.parse(text.split('\n')[0] ?? ''));
    });
    started.once('exit', (code) =>
      reject(new Error(`the parent ended with ${code}`)),
    );
  });
}

/** Kills a process the way a crash or `taskkill /F` does: nothing of it runs. */
function killHard(pid: number): void {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/F', '/PID', String(pid)]);
  } else {
    process.kill(pid, 'SIGKILL');
  }
}

async function allGone(pids: number[]): Promise<boolean> {
  for (let i = 0; i < 100; i++) {
    if (pids.every((pid) => !alive(pid))) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

describe('children die with the node', () => {
  it('leaves no child running when the node is killed hard (taskkill /F on Windows, SIGKILL elsewhere)', async () => {
    const { parent: nodePid, children } = await startParent();
    expect(children).toHaveLength(2);
    expect(children.every((pid) => alive(pid))).toBe(true);
    killHard(nodePid);
    expect(await allGone(children)).toBe(true);
    expect(alive(nodePid)).toBe(false);
  }, 60_000);

  it('leaves no child running when the node is ended by a signal it handles', async () => {
    if (process.platform === 'win32') return; // Windows has no SIGTERM handler: the hard kill above is its case
    const { parent: nodePid, children } = await startParent();
    process.kill(nodePid, 'SIGTERM');
    expect(await allGone(children)).toBe(true);
  }, 60_000);
});
