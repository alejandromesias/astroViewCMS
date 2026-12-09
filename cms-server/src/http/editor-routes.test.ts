import { describe, expect, it } from 'vitest';
import {
  createTestApp,
  FAKE_DIST_FILES,
  fakeAppDeps,
  PREVIEW_ORIGIN,
} from '../../test/helpers/app-deps.ts';

const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "connect-src 'self'",
  `img-src 'self' ${PREVIEW_ORIGIN}`,
  `frame-src ${PREVIEW_ORIGIN}`,
  "frame-ancestors 'none'",
].join('; ');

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
