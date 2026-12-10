import type { Page } from '@playwright/test';

/**
 * Waits until the service worker controls the page. The worker claims the first load
 * (clientsClaim) once it has installed, and it installs only after the whole precache is
 * stored, so the app is then fully available offline.
 */
export async function waitForServiceWorker(page: Page): Promise<void> {
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}
