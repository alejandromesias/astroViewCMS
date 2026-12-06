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
  "img-src 'self'",
  `frame-src ${PREVIEW_ORIGIN}`,
  "frame-ancestors 'none'",
].join('; ');

describe('editor routes', () => {
  it('serves the page at / with its type and security headers', async () => {
    const deps = fakeAppDeps();
    const response = await createTestApp(deps).request('/');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe(
      'text/html; charset=utf-8',
    );
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    expect(response.headers.get('content-security-policy')).toBe(CSP);
    expect(await response.text()).toBe(deps.editor.page.html);
  });

  it.each([
    ['/editor.css', 'text/css; charset=utf-8', 'css'],
    ['/editor.js', 'text/javascript; charset=utf-8', 'script'],
  ] as const)(
    'serves %s with its type and the same headers',
    async (path, type, field) => {
      const deps = fakeAppDeps();
      const response = await createTestApp(deps).request(path);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe(type);
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');
      expect(response.headers.get('content-security-policy')).toBe(CSP);
      expect(await response.text()).toBe(deps.editor.page[field]);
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
      expect(response.status).not.toBe(200);
    });
  });
});
