import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { answer, installSpeechFakes, lock, startSession } from './support/app';
import { waitForServiceWorker } from './support/pwa';
import { serveBuild, type StaticServer } from './support/static-server';

/**
 * PWA behavior against the production build: manifest and icons, the service worker's
 * offline cache, the offline banner and voice note, and deferred updates. Chromium only:
 * Playwright's offline emulation and service-worker routing are reliable there.
 */
test.skip(
  ({ browserName, isMobile }) => browserName !== 'chromium' || isMobile,
  'PWA checks run once, in desktop Chromium',
);

const BANNER = 'No network — using cached content.';

function token(name: string): string {
  const css = readFileSync('src/ui/styles/tokens.css', 'utf8');
  const value = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`).exec(css)?.[1];
  if (value === undefined) throw new Error(`Token --${name} not found`);
  return value.toLowerCase();
}

/** Width and height from a PNG's IHDR chunk. */
function pngSize(bytes: Buffer): { width: number; height: number } {
  expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

interface Manifest {
  name?: string;
  short_name?: string;
  start_url?: string;
  scope?: string;
  id?: string;
  display?: string;
  theme_color?: string;
  background_color?: string;
  icons?: { src: string; sizes: string; type: string; purpose?: string }[];
}

test.describe('install', () => {
  test('the built manifest.webmanifest is valid and installable', async ({ page, request }) => {
    await page.goto('./');
    const href = await page.locator('link[rel="manifest"]').getAttribute('href');
    expect(href).toBe('./manifest.webmanifest');
    const url = new URL(href ?? '', page.url());
    const res = await request.get(url.toString());
    expect(res.ok()).toBe(true);
    const manifest = (await res.json()) as Manifest;

    expect(manifest.name).toBe('MindSightQuest');
    expect(manifest.short_name).toBe('MindSightQuest');
    expect(manifest.display).toBe('standalone');
    // Relative: no scheme, host or leading slash (SPEC: no hard-coded domain).
    for (const field of [manifest.start_url, manifest.scope, manifest.id]) {
      expect(field).toBe('./');
    }
    expect(manifest.theme_color?.toLowerCase()).toBe(token('color-forest'));
    expect(manifest.background_color?.toLowerCase()).toBe(token('color-ivory'));

    const icons = manifest.icons ?? [];
    const find = (sizes: string, purpose: string) =>
      icons.find((i) => i.sizes === sizes && (i.purpose ?? 'any').split(' ').includes(purpose));
    const required = [find('192x192', 'any'), find('512x512', 'any'), find('512x512', 'maskable')];
    for (const icon of required) {
      expect(icon, 'required icon').toBeDefined();
    }
    for (const icon of icons) {
      expect(icon.src).not.toMatch(/^(\/|[a-z]+:)/i);
      expect(icon.type).toBe('image/png');
      const img = await request.get(new URL(icon.src, url).toString());
      expect(img.ok(), icon.src).toBe(true);
      const [w, h] = icon.sizes.split('x').map(Number);
      expect(pngSize(await img.body())).toEqual({ width: w, height: h });
    }
  });

  test('index.html has an apple-touch-icon, viewport-fit=cover and the theme color', async ({
    page,
    request,
  }) => {
    await page.goto('./');
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
      'content',
      /(^|,\s*)viewport-fit=cover(,|$)/,
    );
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      'content',
      token('color-forest'),
    );
    const touch = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
    expect(touch).toBe('./apple-touch-icon-180x180.png');
    const img = await request.get(new URL(touch ?? '', page.url()).toString());
    expect(img.ok()).toBe(true);
    expect(pngSize(await img.body())).toEqual({ width: 180, height: 180 });

    // Full bleed: iOS applies its own mask, so the icon must be an opaque forest-green square
    // with no transparency and no rounded corners of its own.
    const corners = await page.evaluate(async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (ctx === null) throw new Error('No 2D canvas');
      ctx.drawImage(image, 0, 0);
      const last = canvas.width - 1;
      return [
        [0, 0],
        [last, 0],
        [0, last],
        [last, last],
      ].map(([x = 0, y = 0]) => Array.from(ctx.getImageData(x, y, 1, 1).data));
    }, touch ?? '');
    const forest = token('color-forest');
    const rgb = [1, 3, 5].map((i) => parseInt(forest.slice(i, i + 2), 16));
    for (const pixel of corners) {
      expect(pixel).toEqual([...rgb, 255]);
    }
  });

  test('Home shows short install help', async ({ page }) => {
    await page.goto('./');
    const help = page.getByRole('region', { name: 'Install' });
    await expect(help).toContainText('iPhone or iPad (Safari): Share → , then Add to Home Screen');
    await expect(help).toContainText('Android: browser menu → , then Install');
  });
});

test.describe('offline', () => {
  test('the service worker precaches the app shell and every local asset', async ({ page }) => {
    await page.goto('./');
    await waitForServiceWorker(page);
    const cached = await page.evaluate(async () => {
      const urls: string[] = [];
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        for (const req of await cache.keys()) urls.push(new URL(req.url).pathname);
      }
      return urls;
    });
    for (const path of [
      '/index.html',
      '/manifest.webmanifest',
      '/icon-source.svg',
      '/favicon.ico',
      '/apple-touch-icon-180x180.png',
      '/pwa-192x192.png',
      '/pwa-512x512.png',
      '/maskable-icon-512x512.png',
    ]) {
      expect(cached, path).toContain(path);
    }
    expect(cached.some((p) => /^\/assets\/index-.+\.js$/.test(p))).toBe(true);
    expect(cached.some((p) => /^\/assets\/index-.+\.css$/.test(p))).toBe(true);
  });

  test('after one load: reload offline and complete Colors, Zener and Numbers sessions', async ({
    page,
    context,
  }) => {
    await page.goto('./');
    await waitForServiceWorker(page);
    await expect(page.getByText(BANNER)).toHaveCount(0);

    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'MindSightQuest' })).toBeVisible();
    await expect(page.getByText(BANNER, { exact: true })).toBeVisible();

    for (const [mode, label] of [
      ['Colors', 'Red'],
      ['Zener', 'Circle'],
      ['Numbers', '7'],
    ] as const) {
      await startSession(page, { mode, protocol: 'Practice' });
      await expect(page.getByText(BANNER, { exact: true })).toBeVisible();
      // The prompt is always on screen as text (headless Chromium has no speech voice).
      await expect(page.getByText('What is your impression of the hidden target?')).toBeVisible();
      for (let i = 0; i < 10; i += 1) {
        await answer(page, i % 3 === 2 ? 'Pass' : label);
        await lock(page);
        await page.getByRole('button', { name: i === 9 ? 'See results' : 'Next trial' }).click();
      }
      await expect(page.getByRole('heading', { level: 1, name: 'Results' })).toBeVisible();
      await expect(page.getByTestId('answered')).toHaveText('7');
    }

    await page.getByRole('banner').getByRole('link', { name: 'Progress' }).click();
    await expect(page.locator('.history-item')).toHaveCount(3);
    await expect(page.getByText(BANNER, { exact: true })).toBeVisible();

    await context.setOffline(false);
    await expect(page.getByText(BANNER)).toHaveCount(0);
  });

  test('voice answering says it needs a connection; manual answers still work', async ({
    page,
    context,
  }) => {
    await installSpeechFakes(page, { recognition: true });
    await page.goto('./');
    await waitForServiceWorker(page);
    await context.setOffline(true);
    await page.reload();

    await page
      .getByRole('navigation', { name: 'Modes' })
      .getByRole('link', { name: /Zener/ })
      .click();
    await expect(
      page.getByRole('checkbox', { name: /Answer by voice/ }),
    ).toHaveAccessibleDescription(/Needs a connection/);
    await page.getByRole('radio', { name: '10', exact: true }).check();
    await page.getByRole('button', { name: 'Start session' }).click();
    const toggle = page.getByRole('button', { name: /^Voice answering:/ });
    await expect(toggle).toHaveAccessibleDescription(/Needs a connection/);
    await expect(
      page.getByText('Needs a connection — you can still answer with the buttons.'),
    ).toBeVisible();

    await answer(page, 'Star');
    await lock(page);
    await expect(page.getByRole('heading', { name: /^Target:/ })).toBeVisible();

    await context.setOffline(false);
    await expect(page.getByText(/Needs a connection/)).toHaveCount(0);
  });
});

/** A new build: same precache, but a byte-different sw.js, so the browser installs it. */
async function deployNewWorker(server: StaticServer, page: Page): Promise<void> {
  server.redeploy('sw.js', (original) => `${original}\n// next build\n`);
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    await reg?.update();
  });
}

async function hasWaitingWorker(page: Page): Promise<boolean> {
  return page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    return reg?.waiting != null;
  });
}

test.describe('updates', () => {
  // Created inside the test (not in hooks), so projects that skip this file never start one.
  let server: StaticServer | undefined;
  test.afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  test('an update waits during a session, is offered after it, and applies on tap', async ({
    page,
  }) => {
    const build = await serveBuild();
    server = build;
    await page.goto(build.url);
    await waitForServiceWorker(page);

    await startSession(page, { mode: 'Colors', protocol: 'Practice' }, build.url);
    await deployNewWorker(build, page);
    await expect.poll(() => hasWaitingWorker(page)).toBe(true);

    // Mid-trial and after a lock: no notice, no reload, the old worker stays in control.
    await expect(page.getByRole('button', { name: 'Update now' })).toHaveCount(0);
    await answer(page, 'Red');
    await lock(page);
    await expect(page.getByRole('button', { name: 'Update now' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Next trial' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Trial 2 of 10' })).toBeVisible();
    expect(await hasWaitingWorker(page)).toBe(true);

    // End the block: Results offers the update.
    await page.getByRole('button', { name: 'End session' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'End session' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Results' })).toBeVisible();
    await expect(page.getByText('Update ready.')).toBeVisible();

    const reloaded = page.waitForEvent('load');
    await page.getByRole('button', { name: 'Update now' }).click();
    await reloaded;
    await expect(page.getByRole('heading', { level: 1, name: 'Results' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Update now' })).toHaveCount(0);
    const state = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      return {
        waiting: reg?.waiting != null,
        controlled: navigator.serviceWorker.controller !== null,
      };
    });
    expect(state).toEqual({ waiting: false, controlled: true });
  });
});
