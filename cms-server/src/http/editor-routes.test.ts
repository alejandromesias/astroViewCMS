import { describe, expect, it } from 'vitest';
import {
  createTestApp,
  FAKE_DIST_FILES,
  fakeAppDeps,
  PREVIEW_ORIGIN,
} from '../../test/helpers/app-deps.ts';
import { editorRoutes } from './editor-routes.ts';

/** The Content-Security-Policy of the editor for a preview origin (editor-routes.ts). */
function cspFor(previewOrigin: string): string {
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "connect-src 'self'",
    `img-src 'self' ${previewOrigin}`,
    `frame-src ${previewOrigin}`,
    "frame-ancestors 'none'",
  ].join('; ');
}

const CSP = cspFor(PREVIEW_ORIGIN);

describe('editor routes', () => {
  it('serves the built editor at / with no-cache and its type and security headers', async () => {
    const response = await createTestApp(fakeAppDeps()).request('/');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe(
      'text/html; charset=utf-8',
    );
    expect(response.headers.get('cache-control')).toBe('no-cache');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    expect(response.headers.get('content-security-policy')).toBe(CSP);
    expect(await response.text()).toBe(
      '<!doctype html><title>Editor</title><div id="app" data-site="Test site"></div>',
    );
  });

  it.each([
    'http://localhost:4401',
    'https://preview.example.com',
    'http://[::1]:4401',
  ])(
    'names the plain origin %s in the CSP, and no wildcard',
    async (previewOrigin) => {
      const deps = fakeAppDeps();
      const response = await createTestApp({
        ...deps,
        editor: { ...deps.editor, previewOrigin },
      }).request('/');
      const csp = response.headers.get('content-security-policy');
      expect(csp).toBe(cspFor(previewOrigin));
      expect(csp).not.toContain('*');
    },
  );

  it.each(['https://*.example.com', 'https://*', 'https://exa*mple.com'])(
    'refuses to build the editor with the origin %s, because it would reach the CSP',
    (previewOrigin) => {
      const deps = fakeAppDeps();
      expect(() => editorRoutes({ ...deps.editor, previewOrigin })).toThrow(
        new Error(
          `the preview origin must be a plain origin (scheme, host and port): ${previewOrigin}`,
        ),
      );
    },
  );

  describe('the built editor under /editor/', () => {
    it('serves the page with no-cache and the same security headers as /', async () => {
      const response = await createTestApp(fakeAppDeps()).request('/editor/');
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe(
        'text/html; charset=utf-8',
      );
      expect(response.headers.get('cache-control')).toBe('no-cache');
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');
      expect(response.headers.get('content-security-policy')).toBe(CSP);
      expect(await response.text()).toContain('data-site="Test site"');
    });

    it.each([
      ['main-abc123.js', 'text/javascript; charset=utf-8'],
      ['main-abc123.css', 'text/css; charset=utf-8'],
    ])(
      'serves %s as immutable, with the security headers',
      async (name, type) => {
        const response = await createTestApp(fakeAppDeps()).request(
          `/editor/${name}`,
        );
        expect(response.status).toBe(200);
        expect(response.headers.get('content-type')).toBe(type);
        expect(response.headers.get('cache-control')).toBe(
          'public, max-age=31536000, immutable',
        );
        expect(response.headers.get('content-security-policy')).toBe(CSP);
        expect(await response.text()).toBe(FAKE_DIST_FILES[name]);
      },
    );

    it('does not serve the manifest or a name the build does not list', async () => {
      const app = createTestApp(fakeAppDeps());
      for (const path of ['/editor/manifest.json', '/editor/other.js']) {
        expect((await app.request(path)).status).toBe(404);
      }
    });

    it('redirects /editor to /editor/', async () => {
      const response = await createTestApp(fakeAppDeps()).request('/editor');
      expect(response.status).toBe(302);
      expect(response.headers.get('location')).toBe('/editor/');
    });

    it('refuses a Host that is not the CMS, as every route does', async () => {
      const response = await createTestApp(fakeAppDeps()).request('/editor/', {
        headers: { host: 'evil.example' },
      });
      expect(response.status).toBe(421);
    });
  });
});
