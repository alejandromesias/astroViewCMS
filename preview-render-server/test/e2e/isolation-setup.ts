// Builds the two isolation fixtures (test/fixtures/isolation-a and isolation-b, WORKPLAN 3.0d) once for the e2e run, each into
// its own folder under .build, and hands the folders to the tests. Both sites are tiny: the two builds take well under a minute.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { TestProject } from 'vitest/node';
import { childEnv, SERVER_DIR } from '../support/preview-server.ts';

declare module 'vitest' {
  export interface ProvidedContext {
    isolationBuilds: { a: string; b: string };
  }
}

const built: string[] = [];

function build(fixture: string): string {
  fs.mkdirSync(path.join(SERVER_DIR, '.build'), { recursive: true });
  const outDir = fs.mkdtempSync(
    path.join(SERVER_DIR, '.build', `e2e-${fixture}-`),
  );
  built.push(outDir);
  const config = `test/fixtures/${fixture}/site.config.ts`;
  const result = spawnSync(
    process.execPath,
    ['src/build.ts', config, '--out', outDir],
    {
      cwd: SERVER_DIR,
      // The prerender imports every page, so the fixture pages that fail or hang at run time need to know it is a build.
      env: childEnv({ PREVIEW_DEV: '1', AVC_FIXTURE_BUILDING: '1' }),
      encoding: 'utf8',
      timeout: 180_000,
    },
  );
  if (result.status !== 0) {
    throw new Error(
      `Build of ${fixture} failed (${result.status}):\n${result.stdout}\n${result.stderr}`,
    );
  }
  return outDir;
}

export function setup(project: TestProject): void {
  project.provide('isolationBuilds', {
    a: build('isolation-a'),
    b: build('isolation-b'),
  });
}

export function teardown(): void {
  for (const dir of built) fs.rmSync(dir, { recursive: true, force: true });
}
