import { existsSync, realpathSync } from 'node:fs';
import { mkdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestRoot, removeTestRoot } from '../../test/helpers/git.ts';
import type { Logger } from '../log.ts';
import {
  type BuildCommitOptions,
  type BuildExit,
  createBuilder,
  defaultSpawn,
  type SpawnBuild,
  signalProcessGroup,
  treeKillCommand,
  type WorktreeLock,
} from './build-commit.ts';
import type { BuildJob } from './build-runner.ts';

const SITE = 'demo';
const SITE_DIR = 'site';
const SITE_CONFIG = '/configs/sample-site.config.ts';
const JOB: BuildJob = { commit: 'c1', bundleId: 'b1' };
// What the test process gives to the build: the allowlisted names, and secrets and git settings that must not go on.
const PARENT = {
  PATH: '/bin',
  TMPDIR: '/tmp',
  NODE_OPTIONS: '--max-old-space-size=4096',
  PREVIEW_TOKEN_SECRET: 'leaked',
  PREVIEW_INTERNAL_SECRET: 'leaked',
  SSH_AUTH_SOCK: '/agent.sock',
  GIT_DIR: '/repo/.git',
  GITHUB_TOKEN: 'leaked',
};
// The pid of the fake child. Its process group is recorded in `groupKills`, never signalled for real.
const CHILD_PID = 4321;
const ALLOWED = new Set([
  'PATH',
  'TEMP',
  'TMP',
  'TMPDIR',
  'SYSTEMROOT',
  'WINDIR',
  'NODE_OPTIONS',
  'ASTRO_TELEMETRY_DISABLED',
]);
// The environment of a build given PARENT: the allowlisted names of PARENT, and the telemetry switch.
const BUILD_ENV = {
  PATH: '/bin',
  TMPDIR: '/tmp',
  NODE_OPTIONS: '--max-old-space-size=4096',
  ASTRO_TELEMETRY_DISABLED: '1',
};

interface SpawnCall {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
}

interface LogCall {
  readonly level: 'info' | 'warn' | 'error';
  readonly message: string;
  readonly fields:
    | Record<string, string | number | boolean | string[]>
    | undefined;
}

let root: string;
let cmsDir: string;
let buildScript: string;
let events: string[];
let spawned: SpawnCall[];
let kills: NodeJS.Signals[];
let groupKills: number[];
let logged: LogCall[];

beforeEach(async () => {
  root = await makeTestRoot();
  cmsDir = path.join(root, '.cms');
  buildScript = path.join(root, 'renderer', 'src', 'build.ts');
  events = [];
  spawned = [];
  kills = [];
  groupKills = [];
  logged = [];
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await removeTestRoot(root);
});

// The worktree repo of the tests. Every lock and worktree call is recorded in `events`. `addError` makes the
// worktree fail to be added, and `removeError` makes its removal fail.
function fakeRepo(addError?: Error, removeError?: Error): WorktreeLock {
  return {
    async locked(holder, work) {
      events.push(`lock ${holder}`);
      return work({
        async worktreeAdd(ref, name) {
          events.push(`add ${ref} ${name}`);
          if (addError !== undefined) throw addError;
          const worktree = path.join(cmsDir, SITE, 'worktrees', name);
          // A real worktree holds the site folder: the build child starts in it.
          await mkdir(path.join(worktree, SITE_DIR), { recursive: true });
          return worktree;
        },
        async worktreeRemove(name) {
          events.push(`remove ${name}`);
          if (removeError !== undefined) throw removeError;
        },
      });
    },
  };
}

// A child that ends with `exit` at once, or never ends (`'never'`) until it is killed. Each spawn is recorded. The child
// reports CHILD_PID as its pid, or no pid at all when `withPid` is false (a process that could not be started). A
// `taskkill` child ends at once with code 0, as a real one does once it has killed the tree.
function fakeSpawn(
  exit: BuildExit | 'never' = { code: 0, signal: null, output: '' },
  withPid = true,
): SpawnBuild {
  return (command, args, options) => {
    spawned.push({ command, args, cwd: options.cwd, env: options.env });
    let end: (value: BuildExit) => void = () => undefined;
    const exited = new Promise<BuildExit>((resolve) => {
      end = resolve;
    });
    if (exit !== 'never') end(exit);
    else if (command === 'taskkill') end({ code: 0, signal: null, output: '' });
    return {
      pid: withPid ? CHILD_PID : undefined,
      exited,
      kill: (signal) => {
        kills.push(signal);
        end({ code: null, signal, output: 'killed\n' });
      },
    };
  };
}

function recordingLog(): Logger {
  const record =
    (level: LogCall['level']) =>
    (message: string, fields?: LogCall['fields']) => {
      logged.push({ level, message, fields });
    };
  return { info: record('info'), warn: record('warn'), error: record('error') };
}

// True once no process has `pid`, polled every 50 ms for up to `ms`.
async function stoppedWithin(pid: number, ms: number): Promise<boolean> {
  for (let waited = 0; waited <= ms; waited += 50) {
    if (!isRunning(pid)) return true;
    await sleep(50);
  }
  return false;
}

// Whether a process with `pid` exists. Signal 0 checks for it and sends nothing.
function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

// The builder of the tests. Its platform is POSIX unless a case says otherwise, and its process-group signal is recorded,
// so no case signals a real process.
function builderWith(overrides: Partial<BuildCommitOptions> = {}) {
  return createBuilder({
    repo: fakeRepo(),
    cmsDir,
    site: SITE,
    siteDir: SITE_DIR,
    siteConfig: SITE_CONFIG,
    buildScript,
    spawn: fakeSpawn(),
    parentEnv: PARENT,
    log: recordingLog(),
    platform: 'linux',
    signalGroup: (pgid) => {
      groupKills.push(pgid);
    },
    ...overrides,
  });
}

const bundlesDir = () => path.join(cmsDir, SITE, 'bundles');
const bundleDir = (id: string) => path.join(bundlesDir(), id);
const logPath = (id: string) => path.join(cmsDir, SITE, 'logs', `${id}.log`);
const worktreeSite = () =>
  path.join(cmsDir, SITE, 'worktrees', 'build-b1', SITE_DIR);

describe('the stop of a builder (2.9c-B)', () => {
  // Waits until the build has spawned its child, so stop() has a build in flight to kill.
  async function untilSpawned(): Promise<void> {
    while (spawned.length === 0) await sleep(5);
  }

  it('kills the build in flight through its process group, then the build itself, and the build fails', async () => {
    const build = builderWith({ spawn: fakeSpawn('never') });
    const pending = build({ commit: 'c'.repeat(40), bundleId: 'b1' });
    await untilSpawned();
    await build.stop();
    expect(groupKills).toStrictEqual([CHILD_PID]);
    expect(kills).toStrictEqual(['SIGKILL']);
    expect((await pending).ok).toBe(false);
  });

  it('runs the tree kill on Windows before the build is killed', async () => {
    const build = builderWith({
      spawn: fakeSpawn('never'),
      platform: 'win32',
    });
    const pending = build({ commit: 'c'.repeat(40), bundleId: 'b1' });
    await untilSpawned();
    await build.stop();
    expect(spawned.map((call) => call.command)).toContain('taskkill');
    expect(groupKills).toStrictEqual([]);
    expect(kills).toStrictEqual(['SIGKILL']);
    expect((await pending).ok).toBe(false);
  });

  it('a stop that comes while the worktree is still being added starts no child, and the build fails', async () => {
    let finishAdd: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      finishAdd = resolve;
    });
    const slowRepo: WorktreeLock = {
      locked: (_holder, work) =>
        gate.then(() =>
          work({
            worktreeAdd: async () => path.join(cmsDir, 'worktree'),
            worktreeRemove: async () => undefined,
          }),
        ),
    };
    const build = builderWith({ repo: slowRepo, spawn: fakeSpawn() });
    const pending = build({ commit: 'c'.repeat(40), bundleId: 'b1' });
    await build.stop();
    finishAdd();
    const result = await pending;
    expect(spawned).toStrictEqual([]);
    expect(result.ok).toBe(false);
    expect(result.firstError).toStrictEqual({
      file: null,
      message: 'The build was stopped before it started',
    });
  });

  it('does nothing when no build is in flight', async () => {
    const build = builderWith();
    await build.stop();
    expect(groupKills).toStrictEqual([]);
    expect(kills).toStrictEqual([]);
  });
});

describe('createBuilder', () => {
  it('builds the commit in a worktree, then removes the worktree', async () => {
    const build = builderWith({
      spawn: fakeSpawn({ code: 0, signal: null, output: 'built\n' }),
    });
    expect(await build(JOB)).toEqual({
      bundleId: 'b1',
      dir: bundleDir('b1'),
      ok: true,
      firstError: null,
    });
    expect(events).toEqual([
      'lock build b1',
      'add c1 build-b1',
      'lock build b1',
      'remove build-b1',
    ]);
    expect(kills).toEqual([]);
  });

  it('runs build.ts on the site folder of the worktree, into the bundle folder, with the bundle id', async () => {
    await builderWith()(JOB);
    expect(spawned).toEqual([
      {
        command: process.execPath,
        args: [
          buildScript,
          SITE_CONFIG,
          '--root',
          worktreeSite(),
          '--out',
          bundleDir('b1'),
          '--bundle-id',
          'b1',
        ],
        cwd: worktreeSite(),
        env: BUILD_ENV,
      },
    ]);
  });

  it('writes the log of the build to the logs folder', async () => {
    await builderWith({
      spawn: fakeSpawn({ code: 0, signal: null, output: 'built\n' }),
    })(JOB);
    expect(await readFile(logPath('b1'), 'utf8')).toBe(
      'commit c1\nbundle b1\nresult ok\n\nbuilt\n',
    );
    expect(logged).toEqual([
      {
        level: 'info',
        message: 'Build finished',
        fields: { bundleId: 'b1', commit: 'c1', ok: true },
      },
    ]);
  });

  it('gives the build only the allowlisted variables, so no token, SSH setting or GIT_* variable reaches it', async () => {
    await builderWith({
      parentEnv: {
        Path: '/bin',
        TMPDIR: '/tmp',
        SYSTEMROOT: 'C:\\Windows',
        NODE_OPTIONS: '--max-old-space-size=4096',
        PREVIEW_TOKEN_SECRET: 'leaked',
        PREVIEW_INTERNAL_SECRET: 'leaked',
        SSH_AUTH_SOCK: '/agent.sock',
        GIT_DIR: '/repo/.git',
        GITHUB_TOKEN: 'leaked',
        UNSET: undefined,
      },
    })(JOB);
    expect(spawned[0]?.env).toEqual({
      Path: '/bin',
      TMPDIR: '/tmp',
      SYSTEMROOT: 'C:\\Windows',
      NODE_OPTIONS: '--max-old-space-size=4096',
      ASTRO_TELEMETRY_DISABLED: '1',
    });
  });

  it('reads the environment of cms-server when no parent environment is given', async () => {
    vi.stubEnv('CMS_TEST_LEAK', 'leaked');
    const build = createBuilder({
      repo: fakeRepo(),
      cmsDir,
      site: SITE,
      siteDir: SITE_DIR,
      siteConfig: SITE_CONFIG,
      buildScript,
      spawn: fakeSpawn(),
      log: recordingLog(),
    });
    await build(JOB);
    const env = spawned[0]?.env ?? {};
    expect(env).not.toHaveProperty('CMS_TEST_LEAK');
    expect(
      Object.keys(env).every((name) => ALLOWED.has(name.toUpperCase())),
    ).toBe(true);
  });

  it('removes the bundle folder of a failed build, and reports the first error of its output', async () => {
    await mkdir(path.join(bundleDir('b1'), 'manifest'), { recursive: true });
    await mkdir(`${bundleDir('b1')}-regions`);
    // The first location is outside the site folder, so it is not the failing file.
    const output = [
      `file:///C:/repo/node_modules/astro/compile.js:63:9`,
      `[plugin astro:build] ${worktreeSite().replaceAll('\\', '/')}/src/pages/broken.astro:2:14`,
      'CompilerError: Unexpected token',
      '',
    ].join('\n');
    const build = builderWith({
      spawn: fakeSpawn({ code: 1, signal: null, output }),
    });
    expect(await build(JOB)).toEqual({
      bundleId: 'b1',
      dir: bundleDir('b1'),
      ok: false,
      firstError: {
        file: 'src/pages/broken.astro',
        message: 'CompilerError: Unexpected token',
      },
    });
    expect(existsSync(bundleDir('b1'))).toBe(false);
    expect(existsSync(`${bundleDir('b1')}-regions`)).toBe(false);
    expect(events).toContain('remove build-b1');
  });

  it.each([
    {
      output: 'Error [ERR_MODULE_NOT_FOUND]: Cannot find module x\n',
      message: 'Error [ERR_MODULE_NOT_FOUND]: Cannot find module x',
    },
    {
      output: 'stopped\n',
      message: 'The build exited (code 3, signal none)',
    },
  ])(
    'reports the error line of a failed build with no located error: $message',
    async ({ output, message }) => {
      const build = builderWith({
        spawn: fakeSpawn({ code: 3, signal: null, output }),
      });
      expect(await build(JOB)).toMatchObject({
        ok: false,
        firstError: { file: null, message },
      });
    },
  );

  it('names the thrown cause, not the generic line before it, when a hook fails', async () => {
    const output = [
      '[preview-render-server] An unhandled error occurred while running the "astro:build:done" hook',
      'Error: documents.json not written: ENOENT: no such file or directory',
      '    at astro:build:done (integration.ts:267:17)',
    ].join('\n');
    const build = builderWith({
      spawn: fakeSpawn({ code: 1, signal: null, output }),
    });
    expect(await build(JOB)).toMatchObject({
      firstError: {
        file: null,
        message:
          'Error: documents.json not written: ENOENT: no such file or directory',
      },
    });
  });

  it.each([
    { late: 'Error without a colon', message: 'first error line' },
    { late: '1Error: not a name', message: 'first error line' },
    { late: 'TypeError: late cause', message: 'TypeError: late cause' },
    {
      late: 'Error [E_CODE]: late cause',
      message: 'Error [E_CODE]: late cause',
    },
    {
      late: 'Error [ERR_HTTP2_X]: late cause',
      message: 'Error [ERR_HTTP2_X]: late cause',
    },
  ])(
    'for the line "$late", the reason is "$message"',
    async ({ late, message }) => {
      const output = `first error line
${late}
`;
      const build = builderWith({
        spawn: fakeSpawn({ code: 1, signal: null, output }),
      });
      expect((await build(JOB)).firstError?.message).toBe(message);
    },
  );

  it('logs why a build failed, and nothing extra for a build that passed', async () => {
    const output = 'Error: boom\n';
    await builderWith({
      spawn: fakeSpawn({ code: 1, signal: null, output }),
    })(JOB);
    expect(logged).toEqual([
      {
        level: 'info',
        message: 'Build finished',
        fields: {
          bundleId: 'b1',
          commit: 'c1',
          ok: false,
          error: 'Error: boom',
        },
      },
    ]);
  });

  it('logs the file with the reason when the error is located', async () => {
    const output = `${worktreeSite()}/src/pages/a.astro:5:1: boom\n`;
    await builderWith({
      spawn: fakeSpawn({ code: 1, signal: null, output }),
    })(JOB);
    expect(logged[0]?.fields).toEqual({
      bundleId: 'b1',
      commit: 'c1',
      ok: false,
      error: 'src/pages/a.astro: boom',
    });
  });

  it('kills a build that runs over the timeout, and fails with the timeout message', async () => {
    const build = builderWith({ spawn: fakeSpawn('never'), timeoutMs: 20 });
    expect(await build(JOB)).toEqual({
      bundleId: 'b1',
      dir: bundleDir('b1'),
      ok: false,
      firstError: {
        file: null,
        message: 'The build did not finish within 20 ms',
      },
    });
    expect(kills).toEqual(['SIGKILL']);
    expect(events).toEqual([
      'lock build b1',
      'add c1 build-b1',
      'lock build b1',
      'remove build-b1',
    ]);
  });

  it('reports a commit that cannot be added as a worktree as a failed build, with no child started', async () => {
    const build = builderWith({
      repo: fakeRepo(new Error('fatal: invalid reference: c1')),
    });
    expect(await build(JOB)).toEqual({
      bundleId: 'b1',
      dir: bundleDir('b1'),
      ok: false,
      firstError: { file: null, message: 'fatal: invalid reference: c1' },
    });
    expect(spawned).toEqual([]);
    expect(events).toEqual(['lock build b1', 'add c1 build-b1']);
    expect(await readFile(logPath('b1'), 'utf8')).toBe(
      'commit c1\nbundle b1\nresult failed\n\nfatal: invalid reference: c1',
    );
  });

  it('deletes a worktree that git cannot remove, logs why, and the build result stands', async () => {
    const folder = worktreeSite();
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, 'index.html'), '<h1>built</h1>\n');
    const build = builderWith({
      spawn: fakeSpawn({ code: 0, signal: null, output: '' }),
      repo: fakeRepo(undefined, new Error('locked by another process')),
    });
    expect(await build(JOB)).toMatchObject({ ok: true, firstError: null });
    expect(existsSync(path.join(cmsDir, SITE, 'worktrees', 'build-b1'))).toBe(
      false,
    );
    expect(logged[0]).toEqual({
      level: 'warn',
      message: 'Could not remove the build worktree',
      fields: {
        worktree: 'build-b1',
        error: 'locked by another process',
        stderr: '',
      },
    });
  });

  it('collects the old bundles after a build, keeping the two newest', async () => {
    for (const [id, written] of [
      ['old', 1_000_000],
      ['mid', 2_000_000],
      ['new', 3_000_000],
    ] as const) {
      const file = path.join(bundleDir(id), 'manifest', 'bundle.json');
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, '{}\n');
      const time = new Date(written);
      await utimes(file, time, time);
    }
    await builderWith()(JOB);
    expect(existsSync(bundleDir('old'))).toBe(false);
    expect(existsSync(bundleDir('mid'))).toBe(true);
    expect(existsSync(bundleDir('new'))).toBe(true);
  });

  // A bundle folder with a manifest, as a build that got that far leaves it.
  async function writeManifest(id: string): Promise<void> {
    const file = path.join(bundleDir(id), 'manifest', 'bundle.json');
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, '{}\n');
  }

  it('removes the bundle folder of a failed build even when it holds a manifest, and keeps that of a good build', async () => {
    await writeManifest('b1');
    await builderWith({
      spawn: fakeSpawn({ code: 1, signal: null, output: 'failed\n' }),
    })(JOB);
    expect(existsSync(bundleDir('b1'))).toBe(false);

    await writeManifest('b1');
    await builderWith()(JOB);
    expect(existsSync(bundleDir('b1'))).toBe(true);
  });

  it('kills the whole tree of a build over the timeout with taskkill on Windows, then the build itself', async () => {
    const build = builderWith({
      spawn: fakeSpawn('never'),
      timeoutMs: 20,
      platform: 'win32',
    });
    await build(JOB);
    expect(spawned.slice(1)).toEqual([
      {
        command: 'taskkill',
        args: ['/PID', '4321', '/T', '/F'],
        cwd: path.join(root, 'renderer'),
        env: BUILD_ENV,
      },
    ]);
    expect(groupKills).toEqual([]);
    expect(kills).toEqual(['SIGKILL']);
  });

  it('kills the build only after the tree-kill command has finished', async () => {
    // The taskkill child stays open until the test ends it, and the build records each kill, so the order is seen.
    const order: string[] = [];
    let finishTaskkill: (value: BuildExit) => void = () => undefined;
    let endBuild: (value: BuildExit) => void = () => undefined;
    const spawn: SpawnBuild = (command, args, options) => {
      spawned.push({ command, args, cwd: options.cwd, env: options.env });
      if (command === 'taskkill') {
        return {
          pid: undefined,
          exited: new Promise<BuildExit>((resolve) => {
            finishTaskkill = resolve;
          }),
          kill: () => undefined,
        };
      }
      return {
        pid: CHILD_PID,
        exited: new Promise<BuildExit>((resolve) => {
          endBuild = resolve;
        }),
        kill: (signal) => {
          order.push(`build ${signal}`);
          endBuild({ code: null, signal, output: '' });
        },
      };
    };
    const pending = builderWith({
      spawn,
      timeoutMs: 20,
      platform: 'win32',
    })(JOB);
    await vi.waitFor(() => {
      expect(spawned.map((call) => call.command)).toContain('taskkill');
    });
    expect(order).toEqual([]);
    order.push('taskkill exited');
    finishTaskkill({ code: 0, signal: null, output: '' });
    expect(await pending).toEqual({
      bundleId: 'b1',
      dir: bundleDir('b1'),
      ok: false,
      firstError: {
        file: null,
        message: 'The build did not finish within 20 ms',
      },
    });
    expect(order).toEqual(['taskkill exited', 'build SIGKILL']);
  });

  it('signals the process group of a build over the timeout where there is no taskkill, then the build itself', async () => {
    await builderWith({ spawn: fakeSpawn('never'), timeoutMs: 20 })(JOB);
    expect(spawned).toHaveLength(1);
    expect(groupKills).toEqual([4321]);
    expect(kills).toEqual(['SIGKILL']);
  });

  it('uses the platform of the machine when none is given', async () => {
    await createBuilder({
      repo: fakeRepo(),
      cmsDir,
      site: SITE,
      siteDir: SITE_DIR,
      siteConfig: SITE_CONFIG,
      buildScript,
      spawn: fakeSpawn('never'),
      parentEnv: PARENT,
      log: recordingLog(),
      timeoutMs: 20,
      signalGroup: (pgid) => {
        groupKills.push(pgid);
      },
    })(JOB);
    const onWindows = process.platform === 'win32';
    expect(spawned.slice(1).map((call) => call.command)).toEqual(
      onWindows ? ['taskkill'] : [],
    );
    expect(groupKills).toEqual(onWindows ? [] : [4321]);
  });

  it('kills only the build over the timeout when it has no process id', async () => {
    await builderWith({
      spawn: fakeSpawn('never', false),
      timeoutMs: 20,
    })(JOB);
    expect(spawned).toHaveLength(1);
    expect(groupKills).toEqual([]);
    expect(kills).toEqual(['SIGKILL']);
  });

  it('starts a real build in the site folder of the worktree, so a site reads its files by a relative path', async () => {
    // A stand-in build: it writes its current folder to the file named by its first argument (the site config here).
    const script = path.join(root, 'renderer', 'src', 'cwd-probe.mjs');
    await mkdir(path.dirname(script), { recursive: true });
    await writeFile(
      script,
      [
        "import { writeFileSync } from 'node:fs';",
        'writeFileSync(process.argv[2], process.cwd());',
        '',
      ].join('\n'),
    );
    const cwdFile = path.join(root, 'build.cwd');
    await createBuilder({
      repo: fakeRepo(),
      cmsDir,
      site: SITE,
      siteDir: SITE_DIR,
      siteConfig: cwdFile,
      buildScript: script,
      parentEnv: process.env,
      log: recordingLog(),
      timeoutMs: 20_000,
    })(JOB);
    expect(realpathSync(await readFile(cwdFile, 'utf8'))).toBe(
      realpathSync(worktreeSite()),
    );
  });

  it('kills a real build over the timeout together with the process it started', async () => {
    // A stand-in build: it starts a grandchild that sleeps, writes the grandchild's pid to the file named by its
    // first argument (the site config here), and then sleeps itself.
    const script = path.join(root, 'renderer', 'src', 'grandchild.mjs');
    await mkdir(path.dirname(script), { recursive: true });
    await writeFile(
      script,
      [
        "import { spawn } from 'node:child_process';",
        "import { writeFileSync } from 'node:fs';",
        "const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });",
        'writeFileSync(process.argv[2], String(grandchild.pid));',
        'setInterval(() => {}, 1000);',
        '',
      ].join('\n'),
    );
    const pidFile = path.join(root, 'grandchild.pid');
    const build = createBuilder({
      repo: fakeRepo(),
      cmsDir,
      site: SITE,
      siteDir: SITE_DIR,
      siteConfig: pidFile,
      buildScript: script,
      parentEnv: process.env,
      log: recordingLog(),
      timeoutMs: 2_000,
    });
    expect(await build(JOB)).toEqual({
      bundleId: 'b1',
      dir: bundleDir('b1'),
      ok: false,
      firstError: {
        file: null,
        message: 'The build did not finish within 2000 ms',
      },
    });
    const grandchild = Number(await readFile(pidFile, 'utf8'));
    expect(await stoppedWithin(grandchild, 5_000)).toBe(true);
  }, 30_000);

  it('keeps a bundle the node serves, though it is older than the two newest', async () => {
    for (const [id, written] of [
      ['served', 1_000_000],
      ['mid', 2_000_000],
      ['new', 3_000_000],
    ] as const) {
      const file = path.join(bundleDir(id), 'manifest', 'bundle.json');
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, '{}\n');
      const time = new Date(written);
      await utimes(file, time, time);
    }
    await builderWith({ keptBundles: () => new Set(['served']) })(JOB);
    expect(existsSync(bundleDir('served'))).toBe(true);
    expect(existsSync(bundleDir('mid'))).toBe(true);
    expect(existsSync(bundleDir('new'))).toBe(true);
  });

  it('leaves no timer behind when the build ends before the timeout', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await builderWith()(JOB);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reads a located error through colour codes, indentation and blank lines', async () => {
    const location = `${worktreeSite().replaceAll('\\', '/')}/src/pages/a.astro:2:14`;
    const output = [
      `  \u001b[31m[plugin astro:build]\u001b[39m ${location}  `,
      '',
      '  CompilerError: Unexpected token  ',
    ].join('\n');
    expect(
      await builderWith({
        spawn: fakeSpawn({ code: 1, signal: null, output }),
      })(JOB),
    ).toMatchObject({
      firstError: {
        file: 'src/pages/a.astro',
        message: 'CompilerError: Unexpected token',
      },
    });
  });

  it('reads a location with backslashes, and the message on the same line', async () => {
    const output = `${worktreeSite()}\\src\\pages\\a.astro:5:1: boom\n`;
    expect(
      await builderWith({
        spawn: fakeSpawn({ code: 1, signal: null, output }),
      })(JOB),
    ).toMatchObject({
      firstError: { file: 'src/pages/a.astro', message: 'boom' },
    });
  });

  it('reads a located error when the site folder ends with a slash', async () => {
    const location = `${worktreeSite().replaceAll('\\', '/')}/src/x.astro:1:1`;
    const output = `${location}\nbad token\n`;
    expect(
      await builderWith({
        siteDir: `${SITE_DIR}/`,
        spawn: fakeSpawn({ code: 1, signal: null, output }),
      })(JOB),
    ).toMatchObject({
      firstError: { file: 'src/x.astro', message: 'bad token' },
    });
  });

  it('names the file when a located error has no message on its line or after it', async () => {
    const location = `${worktreeSite().replaceAll('\\', '/')}/src/x.astro`;
    const output = `${location}:1:1\n`;
    expect(
      await builderWith({
        spawn: fakeSpawn({ code: 1, signal: null, output }),
      })(JOB),
    ).toMatchObject({
      firstError: {
        file: 'src/x.astro',
        message: `The build failed in ${location}`,
      },
    });
  });

  it('reports a build that was stopped by a signal with no exit code', async () => {
    expect(
      await builderWith({
        spawn: fakeSpawn({ code: null, signal: 'SIGTERM', output: '' }),
      })(JOB),
    ).toMatchObject({
      firstError: {
        file: null,
        message: 'The build exited (code none, signal SIGTERM)',
      },
    });
  });

  it('does not log a second warning when git cannot remove a worktree whose folder is already gone', async () => {
    await builderWith({
      repo: fakeRepo(undefined, new Error('locked by another process')),
    })(JOB);
    expect(logged.map((call) => call.message)).toEqual([
      'Could not remove the build worktree',
      'Build finished',
    ]);
  });

  it('logs when the folder of a worktree cannot be deleted either, and the build result stands', async () => {
    // A path with a null byte makes fs.rm reject, on every platform.
    const repo: WorktreeLock = {
      locked: (_holder, work) =>
        work({
          worktreeAdd: async () => 'bad\0folder',
          worktreeRemove: async () => {
            throw new Error('locked by another process');
          },
        }),
    };
    expect(await builderWith({ repo })(JOB)).toMatchObject({ ok: true });
    expect(logged[1]).toMatchObject({
      level: 'warn',
      message: 'Could not delete the build worktree folder',
      fields: { worktree: 'build-b1' },
    });
    expect(String(logged[1]?.fields?.error)).toContain('null bytes');
  });

  it('logs when the old bundles cannot be collected, and the build result stands', async () => {
    // The child replaces the bundles folder with a file, so the folder cannot be listed.
    const spawn: SpawnBuild = () => ({
      pid: undefined,
      exited: rm(bundlesDir(), { recursive: true, force: true })
        .then(() => writeFile(bundlesDir(), 'not a folder'))
        .then(() => ({ code: 0, signal: null, output: '' })),
      kill: () => undefined,
    });
    expect(await builderWith({ spawn })(JOB)).toMatchObject({ ok: true });
    expect(logged[0]).toMatchObject({
      level: 'warn',
      message: 'Could not collect the old bundles',
      fields: { bundleId: 'b1' },
    });
    expect(typeof logged[0]?.fields?.error).toBe('string');
  });
});

describe('defaultSpawn', () => {
  const run = (script: string, env: NodeJS.ProcessEnv = {}) =>
    defaultSpawn(process.execPath, ['-e', script], { cwd: root, env });

  it('keeps stdout and stderr together in the order they arrive, with the exit code', async () => {
    const child = run(
      "process.stdout.write('out '); setTimeout(() => process.stderr.write('err\\n'), 200)",
    );
    expect(await child.exited).toEqual({
      code: 0,
      signal: null,
      output: 'out err\n',
    });
  });

  it('reports the exit code of a failed child', async () => {
    expect(await run('process.exit(3)').exited).toEqual({
      code: 3,
      signal: null,
      output: '',
    });
  });

  it('runs in the given folder, with only the given environment', async () => {
    vi.stubEnv('PARENT_ONLY', 'leaked');
    const child = run(
      'console.log(JSON.stringify([process.cwd(), process.env.CHILD_VAR, process.env.PARENT_ONLY ?? null]))',
      { CHILD_VAR: 'x' },
    );
    const [cwd, childVar, parentOnly] = JSON.parse((await child.exited).output);
    expect(realpathSync(cwd)).toBe(realpathSync(root));
    expect(childVar).toBe('x');
    expect(parentOnly).toBeNull();
  });

  it('closes the input of the child', async () => {
    const child = run(
      "process.stdin.on('end', () => console.log('eof')).resume()",
    );
    expect((await child.exited).output).toBe('eof\n');
  });

  it('decodes output as UTF-8 even when a character arrives in two chunks', async () => {
    const child = run(
      'process.stdout.write(Buffer.from([0xc3])); setTimeout(() => process.stdout.write(Buffer.from([0xa9])), 200)',
    );
    expect((await child.exited).output).toBe('é');
  });

  it('settles with the error message when the command cannot be started', async () => {
    const command = path.join(root, 'no-such-command');
    const child = defaultSpawn(command, [], { cwd: root, env: {} });
    expect(await child.exited).toEqual({
      code: null,
      signal: null,
      output: `spawn ${command} ENOENT\n`,
    });
  });

  it('kills the child with the signal given', async () => {
    const child = run('setInterval(() => undefined, 1000)');
    child.kill('SIGKILL');
    expect(await child.exited).toEqual({
      code: null,
      signal: 'SIGKILL',
      output: '',
    });
  });
});

describe('treeKillCommand', () => {
  it('is taskkill with the pid, /T and /F on Windows', () => {
    expect(treeKillCommand(4321, 'win32')).toEqual({
      command: 'taskkill',
      args: ['/PID', '4321', '/T', '/F'],
    });
  });

  it.each(['linux', 'darwin'] as const)(
    'is none on %s, where the process group is signalled instead',
    (platform) => {
      expect(treeKillCommand(4321, platform)).toBeUndefined();
    },
  );
});

describe('signalProcessGroup', () => {
  it('does not throw when the group has already ended', () => {
    expect(() => signalProcessGroup(999_999_999)).not.toThrow();
  });

  // POSIX only: Windows has no process groups, and its tree kill is taskkill (treeKillCommand).
  it.skipIf(process.platform === 'win32')(
    'sends SIGKILL to the group, so a process that ignores SIGTERM dies too',
    async () => {
      const child = defaultSpawn(
        process.execPath,
        [
          '-e',
          "process.on('SIGTERM', () => undefined); setInterval(() => undefined, 1000);",
        ],
        { cwd: root, env: {} },
      );
      // Give the child time to install its SIGTERM handler.
      await sleep(300);
      signalProcessGroup(child.pid as number);
      const outcome = await Promise.race([
        child.exited,
        sleep(5_000).then(() => 'still running' as const),
      ]);
      expect(outcome).toEqual({ code: null, signal: 'SIGKILL', output: '' });
    },
    15_000,
  );
});
