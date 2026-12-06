// Scoped Vitest config for Stryker runs of group cms-editor (cms-editor/src/api/ and the test editor in cms-server/editor/, WORKPLAN 2.11e, 3.0c). The tests run in
// happy-dom, set per file by their `@vitest-environment` comment. Use: see stryker.cms-editor.config.mjs.
// Use vitest.mutation.config.ts for the full run.
import { defineConfig } from 'vitest/config';

if (process.cwd().includes('.stryker-tmp')) {
  process.env.GIT_CEILING_DIRECTORIES = process.cwd();
}

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'cms-editor',
          root: 'cms-server',
          include: ['editor/**/*.test.ts'],
          exclude: ['**/node_modules/**'],
        },
      },
      {
        test: {
          name: 'cms-editor-api',
          root: 'cms-editor',
          include: ['src/api/**/*.test.ts'],
          exclude: ['**/node_modules/**'],
        },
      },
    ],
  },
});
