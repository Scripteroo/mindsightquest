import { expect, type Page } from '@playwright/test';

/**
 * Forces target draws by replacing `crypto.getRandomValues` before the app loads. Each word
 * returned is the next value of `script` (cycling), so with values below the pool size,
 * trial i's target index is script[i % script.length]. This touches only the platform API;
 * the app's own code and imports are unchanged. Session ids use crypto.randomUUID, which is
 * not affected.
 */
export async function forceTargets(page: Page, script: readonly number[]): Promise<void> {
  await page.addInitScript(
    (values: number[]) => {
      let i = 0;
      const fill = <T extends ArrayBufferView | null>(array: T): T => {
        if (array instanceof Uint32Array) {
          for (let k = 0; k < array.length; k += 1) {
            array[k] = values[i % values.length] ?? 0;
            i += 1;
          }
        }
        return array;
      };
      Object.defineProperty(crypto, 'getRandomValues', { value: fill, configurable: true });
    },
    [...script],
  );
}

export interface SessionOptions {
  readonly mode: 'Colors' | 'Zener' | 'Numbers';
  readonly level?: 'Level 1' | 'Level 2' | 'Level 3';
  readonly protocol: 'Practice' | 'Blind evaluation';
  readonly trials?: 10 | 20 | 50;
}

/** From the home screen: choose a mode, configure setup and start. */
export async function startSession(page: Page, options: SessionOptions): Promise<void> {
  await page.goto('./');
  await page
    .getByRole('navigation', { name: 'Modes' })
    .getByRole('link', { name: new RegExp(options.mode) })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Set up a session' })).toBeVisible();
  if (options.level !== undefined) {
    await page.getByRole('radio', { name: new RegExp(`^${options.level}`) }).check();
  }
  await page.getByRole('radio', { name: new RegExp(`^${options.protocol}`) }).check();
  await page.getByRole('radio', { name: String(options.trials ?? 10), exact: true }).check();
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Trial 1 of/ })).toBeVisible();
}

export async function answer(page: Page, label: string): Promise<void> {
  await page
    .getByRole('group', { name: /^Your answer/ })
    .getByRole('button', { name: label, exact: true })
    .click();
}

export async function lock(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Lock answer' }).click();
}
