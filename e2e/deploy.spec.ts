import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { test as base, expect } from '@playwright/test';
import { headersFor, readHeaders } from './support/headers';
import { serveBuild, type StaticServer } from './support/static-server';
import { SEGMENTS } from './support/tour';

/**
 * Cloudflare deployment (README, Deploy): the headers in the built dist/_headers, and the
 * whole app running under them, with no Content Security Policy violations.
 */

const NO_CACHE = ['/', '/index.html', '/sw.js', '/manifest.webmanifest'];
const IMMUTABLE = 'public, max-age=31536000, immutable';
const CSP =
  "default-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; " +
  "frame-ancestors 'none'";
const EVERY_RESPONSE = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), geolocation=(), microphone=(self)',
  'content-security-policy': CSP,
};

/** Every file in dist/ as a URL path, e.g. "/assets/index-abc.js". */
function builtPaths(dir = 'dist'): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return builtPaths(path);
    return [`/${relative('dist', path).split(sep).join('/')}`];
  });
}

const test = base.extend<object, { headersServer: StaticServer }>({
  // The build served with dist/_headers applied, on its own origin (one per worker).
  headersServer: [
    // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured argument
    async ({}, use) => {
      const server = await serveBuild('dist', { applyHeaders: true });
      await use(server);
      await server.close();
    },
    { scope: 'worker' },
  ],
  baseURL: async ({ headersServer }, use) => {
    await use(headersServer.url);
  },
});

test.describe('dist/_headers', () => {
  test.skip(
    ({ browserName, isMobile }) => browserName !== 'chromium' || isMobile,
    'File checks run once, in desktop Chromium',
  );

  test('is in the build, and is not one of the precached files', () => {
    expect(existsSync('dist/_headers')).toBe(true);
    expect(readHeaders().length).toBeGreaterThan(0);
    // Cloudflare answers 404 for /_headers, which would make the worker's install fail.
    expect(readFileSync('dist/sw.js', 'utf8')).not.toContain('_headers');
  });

  test('app shell, service worker and manifest are revalidated on every load', () => {
    const rules = readHeaders();
    // vite-plugin-pwa writes registerSW.js only with injectRegister; this app registers the
    // worker from its bundle. If that changes, add a no-cache rule for /registerSW.js.
    expect(existsSync('dist/registerSW.js')).toBe(false);
    for (const path of NO_CACHE) {
      expect(headersFor(rules, path)['cache-control'], path).toBe('no-cache');
    }
  });

  test('hashed assets are cached for a year; nothing else is', () => {
    const rules = readHeaders();
    const paths = builtPaths();
    const assets = paths.filter((p) => p.startsWith('/assets/'));
    expect(assets.length).toBeGreaterThan(0);
    for (const path of paths) {
      const cache = headersFor(rules, path)['cache-control'];
      if (path.startsWith('/assets/')) {
        expect(path, 'asset file names carry a content hash').toMatch(/-[\w-]{8,}\.\w+$/);
        expect(cache, path).toBe(IMMUTABLE);
      } else {
        expect(cache, path).not.toBe(IMMUTABLE);
      }
    }
  });

  test('every response carries the security headers and a self-only CSP', () => {
    const rules = readHeaders();
    for (const path of [...builtPaths(), '/', '/a/missing/page']) {
      expect(headersFor(rules, path), path).toMatchObject(EVERY_RESPONSE);
    }
    // Only 'self' and 'none' as sources: no inline code, eval, wildcards or other origins.
    for (const directive of CSP.split(';')) {
      const [, ...sources] = directive.trim().split(/\s+/);
      for (const source of sources) expect(["'self'", "'none'"], directive).toContain(source);
    }
  });
});

test.describe('the app under the dist/_headers headers', () => {
  test.skip(({ isMobile }) => isMobile, 'Runs in desktop Chromium and WebKit');

  test('the test server sends them', async ({ request }) => {
    const res = await request.get('./');
    expect(res.headers()).toMatchObject({ ...EVERY_RESPONSE, 'cache-control': 'no-cache' });
  });

  for (const segment of SEGMENTS) {
    test(`${segment.name}: no Content Security Policy violations`, async ({
      page,
      context,
      browserName,
    }) => {
      test.skip(
        segment.chromiumOnly === true && browserName !== 'chromium',
        'Needs the service worker / offline emulation: desktop Chromium only',
      );
      const problems: string[] = [];
      await page.exposeFunction('reportCspViolation', (text: string) => {
        problems.push(text);
      });
      await page.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', (e) => {
          const report = (window as unknown as { reportCspViolation: (t: string) => void })
            .reportCspViolation;
          report(`${e.effectiveDirective} blocked ${e.blockedURI || '(inline)'}`);
        });
      });
      page.on('console', (message) => {
        if (/content security policy|refused to/i.test(message.text())) {
          problems.push(message.text());
        }
      });
      page.on('pageerror', (error) => {
        problems.push(`page error: ${error.message}`);
      });

      await segment.run(
        page,
        (state) => {
          expect.soft(problems, state).toEqual([]);
          return Promise.resolve();
        },
        context,
      );
      expect(problems).toEqual([]);
    });
  }
});
