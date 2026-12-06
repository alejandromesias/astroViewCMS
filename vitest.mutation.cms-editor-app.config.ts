// Scoped Vitest config for Stryker runs of group cms-editor-app (cms-editor/src, WORKPLAN 3.0b). The tests run in
// happy-dom, set per file by their `@vitest-environment` comment. Use: see stryker.cms-editor-app.config.mjs.
import { defineConfig } from 'vitest/config';

if (process.cwd().includes('.stryker-tmp')) {
  process.env.GIT_CEILING_DIRECTORIES = process.cwd();
}

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'cms-editor-app',
          root: 'cms-editor',
          include: ['src/**/*.test.{ts,tsx}'],
          exclude: ['**/node_modules/**'],
        },
      },
    ],
  },
});
