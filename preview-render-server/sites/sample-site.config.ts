import type { SiteConfig } from '../src/types.ts';

// The richer sample site (bigspring template plus additions). No regions yet:
// phase 1 replaces regions with page rendering and a content overlay.
export default {
  // Site folder, relative to this file.
  root: '../../sample-site',

  regions: {},

  // Fields that build code reads (D1). The import scan already finds both
  // files; the list narrows config.json to the fields astro.config.mjs uses,
  // because the rest of it (nav_button, params, ...) is read by components.
  buildTimeFields: {
    'data:src/config/config.json': [
      'site.base_url',
      'site.base_path',
      'site.trailing_slash',
    ],
    'data:src/config/theme.json': ['*'],
  },

  // The test-only fixtures collection (task 1.8a item 3) is not sample content,
  // so the editor must not list it (item 7).
  readOnlyCollections: ['fixtures'],

  // UI hints for the CMS forms (WORKPLAN 2.14c). `[]` marks array items; the landing hint applies to every block type with a title.
  uiHints: {
    'blog.description': { widget: 'textarea' },
    'blog.image': { widget: 'public-image' },
    // The image of the cta and workflow blocks (3.5d). The same path is the banner block's image, which is a public path too.
    // If a block type ever uses Astro's image() under this key, the hint must become per-block.
    'landing.blocks[].image': { widget: 'public-image' },
    // The images of a services block are public paths too: each item of the `images` list (3.5d). `[]` marks the list items.
    'landing.blocks[].items[].images[]': { widget: 'public-image' },
    'landing.blocks[].title': { label: 'Heading' },
  },

  port: 4401,
} satisfies SiteConfig;
