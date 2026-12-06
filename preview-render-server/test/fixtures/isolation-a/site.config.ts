import type { SiteConfig } from '../../../src/types.ts';

// Fixture A (WORKPLAN 3.0d): the home page reads a collection through a helper that keeps the result in module state, as AstroWind's
// blog.ts does. A shared render finds the posts on its first render and none on the later ones.
export default {
  root: '.',
  regions: {},
  port: 4421,
} satisfies SiteConfig;
