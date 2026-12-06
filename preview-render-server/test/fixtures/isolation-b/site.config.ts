import type { SiteConfig } from '../../../src/types.ts';

// Fixture B (WORKPLAN 3.0d): the home page reads the collection every time, and only /archive keeps it in module state, so the
// home check of `auto` finds nothing and the run-time check has to. /broken imports a module that throws.
export default {
  root: '.',
  regions: {},
  port: 4422,
} satisfies SiteConfig;
