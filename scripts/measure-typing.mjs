// Typing lag on the 44-block page (landing/long, shared mode), for comparing runs by hand. Not a gate.
// Runs the browser test test/browser/typing-lag.browser.test.ts five times, one vitest run each (as
// `npm run test:browser -w cms-server -- <file>`), reads the TYPING_LAG line each run prints, and prints a table of
// run, mode, median ms and p95 ms, then the median of the medians and the median of the p95s. The test gates only the
// mode, so the p95 is reported, not checked. Exits 1 if a run fails (its first failure line is printed), else 0.
// Needs the editor built first (`npm run build -w cms-editor`) and Chrome at CHROME_PATH or its default path.
//   npm run measure:typing
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUNS = 5;
const COMMAND =
  'npm run test:browser -w cms-server -- test/browser/typing-lag.browser.test.ts';
const LINE = /TYPING_LAG mode=(\S+) median_ms=(\S+) p95_ms=(\S+)/;
const FAILURE = /AssertionError|FAIL |Error:/;

/** The median of a non-empty list: the mean of the two middle values for an even count, as the test computes it. */
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  return sorted.length % 2 === 1
    ? sorted[Math.floor(middle)]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** One vitest run of the typing test: its numbers, or the first line that says why it failed. */
function runOnce() {
  const result = spawnSync(COMMAND, {
    cwd: ROOT,
    shell: true,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  const output = `${result.stdout}${result.stderr}`;
  const match = LINE.exec(output);
  if (result.status === 0 && match !== null) {
    return { mode: match[1], median: Number(match[2]), p95: Number(match[3]) };
  }
  const reason = output.split('\n').find((text) => FAILURE.test(text));
  return {
    error: (reason ?? `exit ${result.status}, no TYPING_LAG line`).trim(),
  };
}

const results = [];
for (let run = 1; run <= RUNS; run += 1) {
  process.stderr.write(`run ${run} of ${RUNS}\n`);
  results.push(runOnce());
}

const measured = results.filter((result) => !('error' in result));
console.table(
  results.map((result, index) =>
    'error' in result
      ? { run: index + 1, mode: 'failed', 'median ms': '-', 'p95 ms': '-' }
      : {
          run: index + 1,
          mode: result.mode,
          'median ms': result.median.toFixed(2),
          'p95 ms': result.p95.toFixed(2),
        },
  ),
);
results.forEach((result, index) => {
  if ('error' in result)
    console.error(`run ${index + 1} failed: ${result.error}`);
});
if (measured.length === 0) {
  console.log('summary: no run measured');
} else {
  const medians = median(measured.map((result) => result.median));
  const p95s = median(measured.map((result) => result.p95));
  console.log(
    `summary (${measured.length} of ${RUNS} runs): median of medians ${medians.toFixed(2)} ms, median of p95s ${p95s.toFixed(2)} ms`,
  );
}
process.exitCode = measured.length === RUNS ? 0 : 1;
