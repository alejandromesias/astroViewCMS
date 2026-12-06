// Throws when it is imported, unless the build sets AVC_FIXTURE_BUILDING (the prerender imports every page).
if (!process.env.AVC_FIXTURE_BUILDING) {
  throw new Error('fixture import failure');
}

export const value = 'built';
