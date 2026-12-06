// Group `cms-editor-app` of scripts/lib/stryker-plan.ts (cms-editor/src, the Preact editor of WORKPLAN 3.0b). Its Vitest config runs the package happy-dom tests.
// Triage config: the base config with a scoped Vitest config and its own incremental file, so a
// focused run does not execute every package's tests or overwrite the baseline report.
// Use: node scripts/stryker-run.mjs stryker.cms-editor-app.config.mjs --mutate "<files>"
import { readFileSync } from 'node:fs';

const base = JSON.parse(readFileSync(new URL('./stryker.config.json', import.meta.url), 'utf8'));

export default {
  ...base,
  vitest: { ...base.vitest, configFile: 'vitest.mutation.cms-editor-app.config.ts' },
  incrementalFile: 'reports/stryker-triage-cms-editor-app.json',
  reporters: ['clear-text', 'progress', 'json'],
  // The JSON report is judged by scripts/lib/stryker-reports.ts (WORKPLAN 2.1l), so Stryker never fails on the score.
  jsonReporter: { fileName: 'reports/mutation/triage-cms-editor-app.json' },
  thresholds: { ...base.thresholds, break: null },
};
