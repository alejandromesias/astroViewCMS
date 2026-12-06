// The render pool under load, for the 3.0d gates (WORKPLAN 3.0d, PHASE-3-DESIGN 6.3): runs the real pool (real worker
// threads over a built site) in this process, as the preview node does, and prints one JSON line.
//   node scripts/measure-render-pool.mjs trace <site> [fresh|shared|auto]   keystroke to preview: an edit every 150 ms for 10 s
//   node scripts/measure-render-pool.mjs churn <site> [cycles]              worker cycles: a render per cycle, each in a fresh worker
// A child process that ends on its own is counted (`childCrashes`) and the pool recovers; the process itself must not die.
// <site> is `sample-site` (built into preview-render-server/.build/sample-site) or `astrowind` (a built copy of the user's
// test repo in .cms/astrowind, see DOCS/Guidelines/QUALITY-TOOLING.md). The exit code is not 0 when a render failed or the
// process died (a native crash ends it with a signal or a code that is not 0): loop it to count crashes. Not a gate by itself.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'preview-render-server/src/pool');
const { createRenderPool } = await import(
  pathToFileURL(path.join(SRC, 'pool.ts')).href
);
const { childFactory } = await import(
  pathToFileURL(path.join(SRC, 'worker-host.ts')).href
);

const SITES = {
  'sample-site': {
    out: path.join(ROOT, 'preview-render-server/.build/sample-site'),
    repo: path.join(ROOT, 'sample-site'),
    home: '/',
    trace: { key: 'landing/long', page: '/landing/long' },
  },
  astrowind: {
    out: path.join(ROOT, 'preview-render-server/.build/astrowind'),
    repo: path.join(ROOT, '.cms/astrowind/repo'),
    home: '/',
    trace: {
      key: 'post/build-websites-with-ai',
      page: '/build-websites-with-ai',
    },
  },
};

const [command, siteName, arg] = process.argv.slice(2);
const site = SITES[siteName];
if (!site || !['trace', 'churn'].includes(command)) {
  console.error(
    'usage: measure-render-pool.mjs <trace|churn> <sample-site|astrowind> [arg]',
  );
  process.exit(2);
}
// AstroWind reads src/config.yaml from the current folder; workers inherit it.
process.chdir(site.repo);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const round = (n) => Math.round(n * 10) / 10;
function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (p) =>
    sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)];
  return {
    n: sorted.length,
    median: round(at(0.5)),
    p95: round(at(0.95)),
    max: round(sorted.at(-1) ?? NaN),
  };
}

/** The envelope of an edit: the document with a new title. */
function titleEnvelope(key, title) {
  const documents = JSON.parse(
    fs.readFileSync(path.join(site.out, 'manifest/documents.json'), 'utf8'),
  );
  const record = documents.find((d) => d.key === key);
  if (!record) throw new Error(`no document ${key}`);
  const text = fs.readFileSync(path.join(site.repo, record.file), 'utf8');
  if (record.format === 'json') {
    return { documents: { [key]: { ...JSON.parse(text), title } }, media: {} };
  }
  const yaml = createRequire(path.join(ROOT, 'package.json'))('js-yaml');
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) throw new Error(`no frontmatter in ${record.file}`);
  const data = yaml.load(m[1], { schema: yaml.JSON_SCHEMA });
  return {
    documents: { [key]: { data: { ...data, title }, body: m[2] } },
    media: {},
  };
}

const job = (page, envelope) => ({
  page,
  url: `/__preview/render?path=${encodeURIComponent(page)}`,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(envelope),
});

let created = 0;
const factory = childFactory(site.out);
const timeline = [];
const T0 = performance.now();
const stamp = (id, what) => {
  const line = `${Math.round(performance.now() - T0)} w${id} ${what}`;
  timeline.push(line);
  if (process.env.TIMELINE === 'live')
    fs.writeSync(
      2,
      `${line}
`,
    ); // survives a crash
};
// Wraps each step of a worker with timestamps (TIMELINE=1 prints them): the lifecycle of the pool, as seen by the workers.
const createWorker = () => {
  created += 1;
  const id = created;
  const handle = factory();
  const timed =
    (name, fn) =>
    async (...args) => {
      stamp(id, `${name} start`);
      try {
        return await fn(...args);
      } finally {
        stamp(id, `${name} end`);
      }
    };
  return {
    exited: handle.exited,
    load: timed('load', () => handle.load()),
    warm: timed('warm', () => handle.warm()),
    render: timed('render', (j) => handle.render(j)),
    terminate: timed('exit', (f) => handle.terminate(f)),
    get pid() {
      return handle.pid;
    },
  };
};
const logs = [];
const environment = {
  node: process.version,
  os: `${os.type()} ${os.release()}`,
  freeMemMB: Math.round(os.freemem() / 1048576),
};

async function trace(mode) {
  const pool = createRenderPool({
    mode,
    createWorker,
    log: (m) => logs.push(m),
  });
  const { key, page } = site.trace;
  const EDITS = 67;
  const envelopes = Array.from({ length: EDITS }, (_, i) =>
    titleEnvelope(key, `Pool edit ${i}`),
  );
  await pool.warm();
  await sleep(Number(process.env.SETTLE_MS ?? 12000)); // the editor warms when a session starts; typing comes later
  const t0 = performance.now();
  const editAt = [];
  const done = []; // { edit, at, status, hasTitle, mode }
  const failures = [];
  const pending = [];
  for (let i = 0; i < EDITS; i++) {
    const wait = t0 + i * 150 - performance.now();
    if (wait > 0) await sleep(wait);
    editAt[i] = performance.now() - t0;
    pending.push(
      pool.render(job(page, envelopes[i])).then(
        (answer) =>
          done.push({
            edit: i,
            at: performance.now() - t0,
            status: answer.status,
            mode: answer.mode,
            hasTitle: Buffer.from(answer.body)
              .toString('utf8')
              .includes(`Pool edit ${i}`),
          }),
        (error) =>
          failures.push({ edit: i, code: error.code ?? String(error) }),
      ),
    );
  }
  await Promise.all(pending);
  const toPreview = editAt.map((t, e) => {
    const c = done.filter((x) => x.edit >= e).sort((a, b) => a.at - b.at)[0];
    return c ? c.at - t : Number.NaN;
  });
  const finite = toPreview.filter(Number.isFinite);
  const childCrashes = pool.stats().crashes;
  await pool.close();
  const superseded = failures.filter((f) => f.code === 'superseded').length;
  const hard = failures.filter((f) => f.code !== 'superseded');
  return {
    command: 'trace',
    site: siteName,
    mode,
    environment,
    edits: EDITS,
    rendersAnswered: done.length,
    superseded,
    failures: hard,
    non200: done.filter((d) => d.status !== 200).length,
    keystrokeToPreviewMs: stats(finite),
    unanswered: toPreview.length - finite.length,
    lastRenderHasFinalTitle: done.sort((a, b) => a.at - b.at).at(-1)?.hasTitle,
    workersCreated: created,
    childCrashes,
    timeline: process.env.TIMELINE ? timeline : undefined,
    answered: done.map((d) => ({
      edit: d.edit,
      at: Math.round(d.at),
      sinceEditMs: Math.round(d.at - editAt[d.edit]),
    })),
    logs,
    ok: hard.length === 0 && done.every((d) => d.status === 200),
  };
}

async function churn(cycles) {
  const pool = createRenderPool({
    mode: 'fresh',
    createWorker,
    log: (m) => logs.push(m),
  });
  await pool.warm();
  const failures = [];
  const times = [];
  for (let i = 0; i < cycles; i++) {
    const started = performance.now();
    try {
      const answer = await pool.render(
        job(site.home, { documents: {}, media: {} }),
      );
      if (answer.status !== 200)
        failures.push({ cycle: i, status: answer.status });
      times.push(performance.now() - started);
    } catch (error) {
      failures.push({ cycle: i, code: error.code ?? String(error) });
    }
  }
  const childCrashes = pool.stats().crashes;
  await pool.close();
  return {
    command: 'churn',
    site: siteName,
    environment,
    cycles,
    workersCreated: created,
    childCrashes,
    renderMs: stats(times),
    failures,
    logs,
    ok: failures.length === 0,
  };
}

const result =
  command === 'trace'
    ? await trace(arg ?? 'fresh')
    : await churn(Number(arg ?? 200));
console.log(JSON.stringify(result));
process.exit(result.ok ? 0 : 1);
