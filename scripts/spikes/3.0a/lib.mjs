import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { Worker } from 'node:worker_threads';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const RESULTS = path.join(import.meta.dirname, 'results');
const WORKER = path.join(import.meta.dirname, 'worker.mjs');
const BUILDS = path.join(ROOT, 'preview-render-server/.build');

// pages: [label, path]; title: the document the overlay edits and the page that shows it.
export const SITES = {
  'sample-site': {
    out: path.join(BUILDS, 'sample-site'),
    cwd: path.join(ROOT, 'sample-site'),
    repo: path.join(ROOT, 'sample-site'),
    home: '/',
    blog: '/blog/blog-1',
    feasPages: [
      ['home (images)', '/'],
      ['blog list', '/blog'],
      ['blog post', '/blog/blog-1'],
      ['island landing/home-v2', '/landing/home-v2'],
      ['landing/long', '/landing/long'],
    ],
    title: { key: 'blog/blog-1', page: '/blog/blog-1' },
    trace: { key: 'landing/long', page: '/landing/long' },
  },
  astrowind: {
    out: path.join(BUILDS, 'astrowind'),
    cwd: path.join(ROOT, '.cms/astrowind/repo'),
    repo: path.join(ROOT, '.cms/astrowind/repo'),
    home: '/',
    blog: '/build-websites-with-ai',
    feasPages: [
      ['home', '/'],
      ['post /build-websites-with-ai', '/build-websites-with-ai'],
      ['blog list /blog', '/blog'],
      ['image page /homes/mobile-app', '/homes/mobile-app'],
      ['about', '/about'],
    ],
    title: {
      key: 'post/build-websites-with-ai',
      page: '/build-websites-with-ai',
    },
    trace: {
      key: 'post/build-websites-with-ai',
      page: '/build-websites-with-ai',
    },
  },
};

export function siteOf(name) {
  const site = SITES[name];
  if (!site) throw new Error(`unknown site ${name}`);
  process.chdir(site.cwd); // process-wide, so workers inherit it (AstroWind reads src/config.yaml from cwd)
  return { name, ...site };
}

export const workerOptions = (site, job) => ({
  workerData: { out: site.out, root: ROOT, ...(job ? { job } : {}) },
});

// ---- overlay -------------------------------------------------------------------------------
const require = createRequire(path.join(ROOT, 'package.json'));
export function titleOverlay(site, key, title) {
  const documents = JSON.parse(
    fs.readFileSync(path.join(site.out, 'manifest/documents.json'), 'utf8'),
  );
  const record = documents.find((d) => d.key === key);
  if (!record) throw new Error(`no document ${key}`);
  const text = fs.readFileSync(path.join(site.repo, record.file), 'utf8');
  if (record.format === 'json')
    return { documents: { [key]: { ...JSON.parse(text), title } }, media: {} };
  const yaml = require('js-yaml');
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) throw new Error(`no frontmatter in ${record.file}`);
  const data = yaml.load(m[1], { schema: yaml.JSON_SCHEMA });
  return {
    documents: { [key]: { data: { ...data, title }, body: m[2] } },
    media: {},
  };
}

// ---- workers -------------------------------------------------------------------------------
export function spawnSpare(site, { warm = false } = {}) {
  const started = performance.now();
  const worker = new Worker(WORKER, workerOptions(site));
  const pending = new Map();
  let nextId = 1;
  worker.on('message', (m) => {
    if (m.type === 'result' || m.type === 'bytes' || m.type === 'warm')
      pending.get(m.id)?.(m);
  });
  const loaded = new Promise((resolve, reject) => {
    worker.once('message', (m) =>
      m.type === 'ready'
        ? resolve({ ...m, readyMs: performance.now() - started })
        : reject(new Error('unexpected')),
    );
    worker.once('error', reject);
  });
  const exited = new Promise((resolve) => worker.once('exit', resolve));
  const call = (msg) =>
    new Promise((resolve) => {
      const id = nextId++;
      pending.set(id, resolve);
      worker.postMessage({ ...msg, id });
    });
  // "ready" = module loaded and, with `warm`, POST /__preview/warm done (readyMs counts both)
  const state = { isReady: false };
  const ready = loaded.then(async (m) => {
    if (warm) await call({ type: 'warm' });
    state.isReady = true;
    return { ...m, readyMs: performance.now() - started };
  });
  return {
    worker,
    ready,
    state,
    exited,
    started,
    warm: () => call({ type: 'warm' }),
    render: (pagePath, envelope) =>
      call({ type: 'render', path: pagePath, envelope }),
    bytes: (urlPath) => call({ type: 'bytes', path: urlPath }),
    close: () => {
      worker.postMessage({ type: 'close' });
      return exited;
    },
    kill: () => worker.terminate(),
  };
}

/** A use-once worker: loads, renders the job, exits. Resolves at the answer; `exited` later. */
export function spawnOnce(site, job) {
  const started = performance.now();
  const worker = new Worker(WORKER, workerOptions(site, job));
  const exited = new Promise((resolve) => worker.once('exit', resolve));
  const result = new Promise((resolve, reject) => {
    worker.once('message', (m) =>
      resolve({ ...m, totalMs: performance.now() - started }),
    );
    worker.once('error', reject);
  });
  return { worker, result, exited, started };
}

// ---- measurement ---------------------------------------------------------------------------
export function privateBytes(pid = process.pid) {
  const out = execFileSync(
    'powershell',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `$p = Get-Process -Id ${pid}; "$($p.PrivateMemorySize64) $($p.WorkingSet64)"`,
    ],
    { encoding: 'utf8' },
  )
    .trim()
    .split(' ');
  return {
    privateMB: +(Number(out[0]) / 1048576).toFixed(1),
    workingSetMB: +(Number(out[1]) / 1048576).toFixed(1),
  };
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const sha = (s) =>
  crypto.createHash('sha256').update(s).digest('hex').slice(0, 12);
export const round = (n) => Math.round(n * 10) / 10;
export function stats(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)];
  return {
    n: s.length,
    mean: round(xs.reduce((a, b) => a + b, 0) / xs.length),
    min: round(s[0]),
    max: round(s[s.length - 1]),
    median: round(q(0.5)),
    p95: round(q(0.95)),
  };
}
export function environment() {
  return {
    node: process.version,
    os: `${os.type()} ${os.release()} (${os.version()})`,
    arch: os.arch(),
    cpus: os.cpus().length,
    cpuModel: os.cpus()[0]?.model,
    totalMemMB: Math.round(os.totalmem() / 1048576),
    freeMemMB: Math.round(os.freemem() / 1048576),
    at: new Date().toISOString(),
  };
}
export function save(name, site, data) {
  fs.mkdirSync(RESULTS, { recursive: true });
  const file = path.join(RESULTS, `${site}.${name}.json`);
  fs.writeFileSync(
    file,
    `${JSON.stringify({ site, env: environment(), ...data }, null, 2)}\n`,
  );
  console.log(JSON.stringify(data));
}
export function saveHtml(name, html) {
  const dir = path.join(RESULTS, 'html');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), html);
}
