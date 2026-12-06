// End-to-end: render isolation of the preview node (WORKPLAN 3.0d). The real node, real child processes, the real builds of two
// fixture sites that keep state in module state (fixture A on the home page, fixture B on /archive only), and sample-site as the
// stateless control (the server of global-setup, which runs with the default `auto`).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, inject, it } from 'vitest';
import {
  type IsolationNode,
  startIsolationNode,
} from '../support/isolation-node.ts';

const builds = inject('isolationBuilds');
const nodes: IsolationNode[] = [];
afterEach(async () => {
  for (const node of nodes.splice(0)) await node.stop();
});

async function start(
  fixture: 'isolation-a' | 'isolation-b',
  isolation: Parameters<typeof startIsolationNode>[2],
  outDir = fixture === 'isolation-a' ? builds.a : builds.b,
): Promise<IsolationNode> {
  const node = await startIsolationNode(fixture, outDir, isolation);
  nodes.push(node);
  return node;
}

interface Answer {
  status: number;
  mode: string | null;
  retryAfter: string | null;
  json: any;
}

async function render(base: string, page: string): Promise<Answer> {
  const response = await fetch(
    `${base}/__preview/render?path=${encodeURIComponent(page)}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"documents":{},"media":{}}',
    },
  );
  const text = await response.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return {
    status: response.status,
    mode: response.headers.get('x-avc-render-mode'),
    retryAfter: response.headers.get('retry-after'),
    json,
  };
}

const POSTS = ['posts/one', 'posts/three', 'posts/two'];

describe('fixture A: the home page keeps a collection in module state', () => {
  it('lists the same documents on three renders under fresh', async () => {
    const node = await start('isolation-a', 'fresh');
    const answers = [];
    for (let i = 0; i < 3; i++) answers.push(await render(node.baseUrl, '/'));
    expect(answers.map((a) => a.status)).toEqual([200, 200, 200]);
    expect(answers.map((a) => [...a.json.documents].sort())).toEqual([
      POSTS,
      POSTS,
      POSTS,
    ]);
    expect(answers.map((a) => a.mode)).toEqual(['fresh', 'fresh', 'fresh']);
    for (const a of answers) {
      for (const title of ['Post one', 'Post two', 'Post three']) {
        expect(a.json.html).toContain(title);
      }
    }
  }, 60_000);

  it('lists the same documents on three renders under auto, which finds the state at the warm-up and renders fresh', async () => {
    const node = await start('isolation-a', 'auto');
    const warm = await fetch(`${node.baseUrl}/__preview/warm`, {
      method: 'POST',
    });
    expect(warm.status).toBe(204);
    // The answer to the warm call already carries the mode the check decided.
    expect(warm.headers.get('x-avc-render-mode')).toBe('fresh');
    const answers = [];
    for (let i = 0; i < 3; i++) answers.push(await render(node.baseUrl, '/'));
    expect(answers.map((a) => [...a.json.documents].sort())).toEqual([
      POSTS,
      POSTS,
      POSTS,
    ]);
    expect(answers.map((a) => a.mode)).toEqual(['fresh', 'fresh', 'fresh']);
    expect(node.output()).toContain(
      '/ read 0 documents after 3: the site keeps state between renders, so renders run in fresh workers',
    );
  }, 90_000);

  it('would list the documents once and then none under shared: the state is real', async () => {
    const node = await start('isolation-a', 'shared');
    const counts = [];
    for (let i = 0; i < 3; i++) {
      const answer = await render(node.baseUrl, '/');
      counts.push(answer.json.documents.length);
      expect(answer.mode).toBe('shared');
    }
    expect(counts).toEqual([3, 0, 0]);
  }, 60_000);

  it('answers a warm call 204 under fresh with the mode, without warming the node’s own renderer', async () => {
    const node = await start('isolation-a', 'fresh');
    const warm = await fetch(`${node.baseUrl}/__preview/warm`, {
      method: 'POST',
    });
    expect(warm.status).toBe(204);
    expect(warm.headers.get('x-avc-render-mode')).toBe('fresh');
    // No shared child was started for it: with two spares the node has exactly its two warm children, or fewer while they load.
    expect(node.output()).not.toContain('did not warm up');
  }, 60_000);
});

describe('fixture B: only /archive keeps state', () => {
  it('is switched to fresh at run time under auto, and the request that found it is rendered again', async () => {
    const node = await start('isolation-b', 'auto');
    const warm = await fetch(`${node.baseUrl}/__preview/warm`, {
      method: 'POST',
    });
    // The home page reads the posts every time, so the warm-up check leaves the site in shared.
    expect(warm.headers.get('x-avc-render-mode')).toBe('shared');
    const first = await render(node.baseUrl, '/archive');
    expect(first.mode).toBe('shared');
    expect(first.json.documents).toHaveLength(3);
    // The second render of /archive reads none in the shared worker: the pool switches and renders it again in a fresh one.
    const second = await render(node.baseUrl, '/archive');
    expect(second.mode).toBe('fresh');
    expect([...second.json.documents].sort()).toEqual(POSTS);
    const third = await render(node.baseUrl, '/archive');
    expect(third.mode).toBe('fresh');
    expect(third.json.documents).toHaveLength(3);
    const home = await render(node.baseUrl, '/');
    expect(home.mode).toBe('fresh');
  }, 90_000);

  it('answers 500 for a page whose import throws and goes on serving', async () => {
    const node = await start('isolation-b', 'fresh');
    const broken = await render(node.baseUrl, '/broken');
    expect(broken.status).toBe(500);
    expect(broken.json).toContain('fixture import failure');
    const home = await render(node.baseUrl, '/');
    expect(home.status).toBe(200);
  }, 60_000);

  it('stops a render that hangs at the timeout and answers render-timeout', async () => {
    const node = await start('isolation-b', 'fresh');
    const started = Date.now();
    const hung = await render(node.baseUrl, '/hang');
    const took = Date.now() - started;
    expect(hung.status).toBe(504);
    expect(hung.json).toMatchObject({
      error: 'render-timeout',
      code: 'render-timeout',
    });
    expect(took).toBeGreaterThanOrEqual(10_000);
    expect(took).toBeLessThan(25_000);
    // The node and the pool are fine: the next page renders.
    expect((await render(node.baseUrl, '/')).status).toBe(200);
  }, 60_000);
});

describe('sample-site, the stateless control, under auto', () => {
  // Its own node on the sample build: the shared server renders drafts of other tests, and a draft that hides a document
  // lowers the count a path reads, which the run-time check takes for state.
  const sampleBuild = () => path.join(inject('buildDir'), 'sample-site');

  it('stays on shared', async () => {
    const node = await start('isolation-a', 'auto', sampleBuild());
    const base = node.baseUrl;
    const warm = await fetch(`${base}/__preview/warm`, { method: 'POST' });
    expect(warm.status).toBe(204);
    expect(warm.headers.get('x-avc-render-mode')).toBe('shared');
    for (const page of ['/', '/blog/blog-1', '/landing/long', '/']) {
      const answer = await render(base, page);
      expect(answer.status).toBe(200);
      expect(answer.mode).toBe('shared');
    }
  }, 60_000);

  it('carries the mode on the validate answer too', async () => {
    const node = await start('isolation-a', 'auto', sampleBuild());
    await fetch(`${node.baseUrl}/__preview/warm`, { method: 'POST' });
    const response = await fetch(`${node.baseUrl}/__preview/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"documents":{},"media":{}}',
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('x-avc-render-mode')).toBe('shared');
  });
});

describe('newest render wins', () => {
  it('runs at most two renders for ten requests for one page in a burst', async () => {
    // No spares: each render starts a child, so the first one is still running when the others arrive.
    const node = await start('isolation-a', { mode: 'fresh', spares: 0 });
    const answers = await Promise.all(
      Array.from({ length: 10 }, () => render(node.baseUrl, '/')),
    );
    const done = answers.filter((a) => a.status === 200);
    const superseded = answers.filter((a) => a.status === 409);
    expect(done.length).toBeLessThanOrEqual(2);
    expect(done.length).toBeGreaterThanOrEqual(1);
    expect(done.length + superseded.length).toBe(10);
    for (const a of superseded) {
      expect(a.json).toMatchObject({ error: 'superseded', code: 'superseded' });
    }
  }, 60_000);
});

describe('the editing session', () => {
  it('ends after the idle time with no call: the workers exit, and the next render still answers', async () => {
    const node = await start('isolation-a', {
      mode: 'fresh',
      spares: 2,
      idleMinutes: 0.05,
    });
    const warm = await fetch(`${node.baseUrl}/__preview/warm`, {
      method: 'POST',
    });
    expect(warm.status).toBe(204);
    expect(node.output()).not.toContain('the editing session ended');
    // 0.05 minutes are 3 s with no call.
    await new Promise((resolve) => setTimeout(resolve, 5000));
    expect(node.output()).toContain(
      '[preview] the editing session ended: the render workers exit',
    );
    expect(node.output()).not.toContain('ended on its own');
    const answer = await render(node.baseUrl, '/');
    expect(answer.status).toBe(200);
    expect(answer.mode).toBe('fresh');
  }, 60_000);
});

describe('a worker that fails to load', () => {
  /** A build whose entry loads in the node and throws in the render worker, as a site module that fails there would. */
  function brokenBuild(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avc-broken-build-'));
    fs.mkdirSync(path.join(dir, 'server'));
    fs.writeFileSync(
      path.join(dir, 'server/entry.mjs'),
      [
        "if (process.argv[1]?.endsWith('worker-core.ts')) throw new Error('worker import failed\\n    at the site');",
        "export const options = { mode: 'middleware' };",
        'export const handler = (req, res, next) => next();',
        '',
      ].join('\n'),
    );
    fs.mkdirSync(path.join(dir, 'client'));
    return dir;
  }

  it('reports render-worker-failed with the first error line and Retry-After, and does not start workers in a loop', async () => {
    const dir = brokenBuild();
    try {
      const node = await start('isolation-a', 'shared', dir);
      const first = await render(node.baseUrl, '/');
      expect(first.status).toBe(503);
      expect(first.json).toEqual({
        error: 'render-worker-failed',
        code: 'render-worker-failed',
        message: 'worker import failed',
      });
      expect(first.retryAfter).toBe('1');
      // Asked again inside the backoff, it answers at once and starts nothing.
      const again = await render(node.baseUrl, '/');
      expect(again.status).toBe(503);
      expect(again.json.message).toBe('worker import failed');
      await new Promise((resolve) => setTimeout(resolve, 600));
      const lines = () =>
        node
          .output()
          .split('\n')
          .filter((line) => line.includes('failed to load')).length;
      expect(lines()).toBe(1);
      // After the wait one more try is made, and the wait doubles.
      await new Promise((resolve) => setTimeout(resolve, 600));
      const retry = await render(node.baseUrl, '/');
      expect(retry.status).toBe(503);
      expect(retry.retryAfter).toBe('2');
      expect(lines()).toBe(2);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
