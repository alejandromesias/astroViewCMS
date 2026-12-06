// Memory of the preview node and its render children, for comparing runs by hand. Not a gate.
// Builds a site with PREVIEW_DEV=1, starts the node in its own process under one render isolation mode and reports, at three
// points, the commit charge of the node, of each child process it forked (the render pool, WORKPLAN 3.0d), and their sum:
// idle (listening, no request), after warm-up (POST /__preview/warm; under `fresh` the spares have loaded and warmed), and
// after 50 renders (50 saves), and with `--idle-minutes N` once the editing session has ended (the dormant node: no child). The children of a used worker end at once, so the node's own growth since idle is what stays
// behind. Also rss from /__dev/memory, as in the figures of SYSTEM-DESIGN.md.
//   node scripts/measure-memory.mjs [--site sample|astrowind] [--mode fresh,shared,auto] [--spares 0|1|2] [--renders 50]
// `sample` (the default) is sites/sample-site.config.ts and renders landing/home-v2 with an edit each time, as the budget
// test does. `astrowind` is a built copy of the user's test repo in .cms/astrowind (DOCS/Guidelines/QUALITY-TOOLING.md) and
// renders its home page. Commit charge is PrivateMemorySize64 on Windows (the memory the process has committed), the private
// working set (Private_Clean + Private_Dirty in /proc/<pid>/smaps_rollup) on Linux. DOCS/Guidelines/QUALITY-TOOLING.md says how to run it.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER_DIR = path.join(ROOT, 'preview-render-server');
const MB = 1024 * 1024;
// Astro sends `astro` commands to the background when it detects an AI agent;
// clear those markers for the child processes (as test/support does).
const AGENT_VARS = [
  'AI_AGENT',
  'CLAUDECODE',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_AGENT_SDK_VERSION',
];

function option(name, fallback) {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? fallback : (process.argv[at + 1] ?? fallback);
}
const SITE = option('site', 'sample');
const MODES = option('mode', 'fresh,shared').split(',');
const SPARES = Number(option('spares', '2'));
const RENDERS = Number(option('renders', '50'));
// With --idle-minutes, the editing session ends that long after the last call: a last row shows the dormant node.
const IDLE_MINUTES = option('idle-minutes', undefined);

const SITES = {
  sample: {
    config: path.join(SERVER_DIR, 'sites/sample-site.config.ts'),
    cwd: SERVER_DIR,
    name: 'sample-site',
  },
  astrowind: {
    config: path.join(ROOT, '.cms/astrowind.config.ts'),
    cwd: path.join(ROOT, '.cms/astrowind/repo'), // AstroWind reads src/config.yaml from the current folder
    name: 'astrowind',
  },
};
const site = SITES[SITE];
if (!site) throw new Error(`unknown site ${SITE}`);

/** The commit charge of a process, in bytes. */
function commitBytes(pid) {
  if (process.platform === 'win32') {
    const ps = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `(Get-Process -Id ${pid} -ErrorAction Stop).PrivateMemorySize64`,
      ],
      { encoding: 'utf8' },
    );
    const bytes = Number.parseInt(ps.stdout.trim(), 10);
    if (!Number.isFinite(bytes))
      throw new Error(`no commit charge for ${pid}: ${ps.stderr}`);
    return bytes;
  }
  if (process.platform === 'linux') {
    const rollup = fs.readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8');
    const kb = rollup
      .split('\n')
      .filter((line) => /^Private_(Clean|Dirty):/.test(line))
      .reduce(
        (sum, line) => sum + Number.parseInt(line.split(/\s+/)[1], 10),
        0,
      );
    return kb * 1024;
  }
  throw new Error(`commit charge is not read on ${process.platform}`);
}

/** The process ids of the children of `pid`. */
function childPids(pid) {
  if (process.platform === 'win32') {
    const ps = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `(Get-CimInstance Win32_Process -Filter "ParentProcessId=${pid}").ProcessId`,
      ],
      { encoding: 'utf8' },
    );
    return ps.stdout
      .split(/\s+/)
      .filter(Boolean)
      .map(Number)
      .filter(Number.isFinite);
  }
  const ps = spawnSync('pgrep', ['-P', String(pid)], { encoding: 'utf8' });
  return ps.stdout.split(/\s+/).filter(Boolean).map(Number);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

async function waitForListening(port, server, output, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (server.exitCode !== null)
      throw new Error(`server exited:\n${output()}`);
    const up = await new Promise((resolve) => {
      const socket = net.connect(port, '127.0.0.1');
      socket.once('connect', () => {
        socket.destroy();
        resolve(true);
      });
      socket.once('error', () => resolve(false));
    });
    if (up) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`server did not listen within ${timeoutMs} ms:\n${output()}`);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The node and each child, in MB, and the sum. `expected` children: waits until that many exist (the pool starts them one at a time). */
async function measure(stage, pid, baseUrl, expected = 0) {
  const deadline = Date.now() + 90_000;
  let children = childPids(pid);
  while (children.length < expected && Date.now() < deadline) {
    await sleep(500);
    children = childPids(pid);
  }
  // The spares are warm once their children stop growing: give the last warm-up time to finish.
  if (expected > 0) await sleep(4000);
  children = childPids(pid);
  const dev = await (await fetch(`${baseUrl}/__dev/memory`)).json();
  const node = commitBytes(pid);
  const kids = children.map((child) => commitBytes(child));
  return {
    stage,
    rss: dev.rss,
    node,
    children: kids,
    total: node + kids.reduce((a, b) => a + b, 0),
  };
}

async function runMode(mode, buildDir, env) {
  const port = await freePort();
  const settings =
    mode === 'shared' && IDLE_MINUTES === undefined
      ? JSON.stringify(mode)
      : JSON.stringify({
          mode,
          spares: SPARES,
          ...(IDLE_MINUTES === undefined
            ? {}
            : { idleMinutes: Number(IDLE_MINUTES) }),
        });
  // A generated config next to the site's, so its `root` still resolves.
  const generated = path.join(
    path.dirname(site.config),
    `.memory-${mode}.config.ts`,
  );
  fs.writeFileSync(
    generated,
    `import base from './${path.basename(site.config)}';\nexport default { ...base, renderIsolation: ${settings} };\n`,
  );
  let output = '';
  const server = spawn(
    process.execPath,
    [
      '--expose-gc',
      path.join(SERVER_DIR, 'src/start.ts'),
      generated,
      '--out',
      path.join(buildDir, site.name),
    ],
    {
      cwd: site.cwd,
      env: {
        ...env,
        HOST: '127.0.0.1',
        PORT: String(port),
        PREVIEW_INSECURE: '1',
      },
      stdio: ['pipe', 'pipe', 'pipe'], // the node exits when its stdin closes (2.1i): keep the pipe open
    },
  );
  server.stdout.on('data', (chunk) => (output += chunk));
  server.stderr.on('data', (chunk) => (output += chunk));
  try {
    await waitForListening(port, server, () => output);
    const baseUrl = `http://127.0.0.1:${port}`;
    const sampleHome = 'landing/home-v2';
    const home =
      SITE === 'sample'
        ? JSON.parse(
            fs.readFileSync(
              path.join(ROOT, `sample-site/src/content/${sampleHome}.json`),
              'utf8',
            ),
          )
        : undefined;
    const expectedChildren = mode === 'fresh' ? SPARES : 0;
    const rows = [await measure('idle', server.pid, baseUrl)];

    const warm = await fetch(`${baseUrl}/__preview/warm`, { method: 'POST' });
    if (!warm.ok) throw new Error(`warm-up answered ${warm.status}`);
    rows.push(
      await measure(
        'after warm-up',
        server.pid,
        baseUrl,
        mode === 'shared' ? 1 : expectedChildren,
      ),
    );

    for (let i = 0; i < RENDERS; i++) {
      let url = `${baseUrl}/__preview/render?path=${encodeURIComponent('/')}`;
      let body = '{"documents":{},"media":{}}';
      if (home) {
        home.blocks[0].title = `Memory edit ${i}`;
        url = `${baseUrl}/__preview/render?path=${encodeURIComponent(`/${sampleHome}`)}`;
        body = JSON.stringify({ documents: { [sampleHome]: home } });
      }
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
      });
      if (res.status !== 200)
        throw new Error(`render ${i} answered ${res.status}`);
      await res.text();
    }
    rows.push(
      await measure(
        `after ${RENDERS} renders`,
        server.pid,
        baseUrl,
        mode === 'shared' ? 1 : expectedChildren,
      ),
    );
    if (IDLE_MINUTES !== undefined) {
      // The session ends IDLE_MINUTES after the last render or warm call; the workers exit.
      await sleep(Number(IDLE_MINUTES) * 60_000 + 6000);
      rows.push(await measure('after idle (dormant)', server.pid, baseUrl));
    }
    const effective = (await fetch(`${baseUrl}/__preview/config`)).headers.get(
      'x-avc-render-mode',
    );

    console.log(
      `\nmode ${mode}${mode === 'shared' ? '' : ` (spares ${SPARES})`}, effective ${effective}, ${SITE}, ${process.platform}, node pid ${server.pid}`,
    );
    console.log(
      'stage'.padEnd(20),
      'rss MB'.padStart(8),
      'node MB'.padStart(9),
      'children MB'.padStart(30),
      'total MB'.padStart(10),
    );
    for (const row of rows) {
      console.log(
        row.stage.padEnd(20),
        (row.rss / MB).toFixed(1).padStart(8),
        (row.node / MB).toFixed(1).padStart(9),
        row.children
          .map((c) => (c / MB).toFixed(1))
          .join(' + ')
          .padStart(30),
        (row.total / MB).toFixed(1).padStart(10),
      );
    }
    // What the node itself keeps once its children are gone (the children of a used worker end at once): its growth since idle.
    const last = rows.at(-1);
    console.log(
      `node growth since idle: ${((last.node - rows[0].node) / MB).toFixed(1)} MB; children alive now: ${last.children.length}`,
    );
  } finally {
    server.kill();
    fs.rmSync(generated, { force: true });
  }
}

const buildRoot = path.join(SERVER_DIR, '.build');
fs.mkdirSync(buildRoot, { recursive: true });
const buildDir = fs.mkdtempSync(path.join(buildRoot, 'memory-'));
const env = { ...process.env, PREVIEW_DEV: '1' };
for (const name of AGENT_VARS) delete env[name];

try {
  const build = spawnSync(
    process.execPath,
    [
      path.join(SERVER_DIR, 'src/build.ts'),
      site.config,
      '--out',
      path.join(buildDir, site.name),
    ],
    { cwd: site.cwd, env, encoding: 'utf8', timeout: 240_000 },
  );
  if (build.status !== 0)
    throw new Error(`build failed:\n${build.stdout}\n${build.stderr}`);
  for (const mode of MODES) await runMode(mode, buildDir, env);
} finally {
  fs.rmSync(buildDir, { recursive: true, force: true });
}
