import { expect, type BrowserContext, type Page } from '@playwright/test';
import { answer, forceTargets, hear, installSpeechFakes, lock, startSession } from './app';
import { waitForServiceWorker } from './pwa';
import { serveBuild } from './static-server';

/** Called at every screen and state worth checking; `state` names it in failures. */
export type Check = (state: string) => Promise<void>;

export interface Segment {
  readonly name: string;
  /** Needs a service worker or offline emulation: desktop Chromium only (as e2e/pwa.spec.ts). */
  readonly chromiumOnly?: boolean;
  readonly run: (page: Page, check: Check, context: BrowserContext) => Promise<void>;
}

const h1 = (page: Page, name: string | RegExp) => page.getByRole('heading', { level: 1, name });

async function next(page: Page, last: boolean): Promise<void> {
  await page.getByRole('button', { name: last ? 'See results' : 'Next trial' }).click();
}

async function rate(page: Page, c: number): Promise<void> {
  const button = page.getByRole('button', { name: `Confidence ${String(c)}` });
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
}

/**
 * Every screen and state of the app, in a few independent segments (so they run in
 * parallel). Speech APIs are recording fakes unless a segment says otherwise, so the audio
 * and voice controls are present as on a phone that has them.
 */
export const SEGMENTS: readonly Segment[] = [
  {
    name: 'Home and Setup',
    run: async (page, check) => {
      await installSpeechFakes(page, { recognition: true });
      await page.goto('./');
      await expect(h1(page, 'MindSightQuest')).toBeVisible();
      await check('Home');
      for (const mode of ['Colors', 'Zener', 'Numbers']) {
        await page.goto('./');
        await page
          .getByRole('navigation', { name: 'Modes' })
          .getByRole('link', { name: new RegExp(mode) })
          .click();
        await expect(h1(page, 'Set up a session')).toBeVisible();
        await check(`Setup — ${mode}`);
      }
      await page.goto('./#/setup/colors');
      await page.getByRole('radio', { name: /^Level 3/ }).check();
      await page.getByRole('radio', { name: /^Blind evaluation/ }).check();
      await page.getByRole('checkbox', { name: /Answer by voice/ }).check();
      await check('Setup — Colors Level 3, Blind, voice answering ticked');
    },
  },
  {
    name: 'Practice session',
    run: async (page, check) => {
      // Level 3 order: Red, Orange, Yellow, Green, Blue, Purple, Cyan, Magenta.
      await forceTargets(page, [0, 3, 7, 1, 2, 4, 5, 6, 0, 1]);
      await installSpeechFakes(page, { recognition: true });
      await startSession(page, { mode: 'Colors', level: 'Level 3', protocol: 'Practice' });
      await check('Session Practice — before lock');
      await answer(page, 'Red');
      await rate(page, 3);
      await check('Session Practice — answer and confidence selected');
      await answer(page, 'Pass');
      await check('Session Practice — Pass selected (confidence unavailable)');
      await answer(page, 'Red');
      await rate(page, 4);
      await lock(page);
      await expect(page.getByRole('heading', { name: /^Target: Red/ })).toBeVisible();
      await check('Session Practice — revealed, match');
      await next(page, false);

      await answer(page, 'Blue');
      await rate(page, 2);
      await lock(page);
      await expect(page.getByRole('heading', { name: /^Target: Green/ })).toBeVisible();
      await check('Session Practice — revealed, no match');
      await next(page, false);

      await page.getByRole('button', { name: 'End session' }).click();
      await expect(page.getByRole('alertdialog', { name: 'End this session?' })).toBeVisible();
      await check('Dialog — End this session?');
      await page.getByRole('button', { name: 'Keep going' }).click();

      const plan = ['Magenta', 'Orange', 'Yellow', 'Purple', 'Cyan', 'Magenta', 'Red', 'Cyan'];
      for (const [i, label] of plan.entries()) {
        await answer(page, label);
        await rate(page, (i % 5) + 1);
        await lock(page);
        await next(page, i === plan.length - 1);
      }
      await expect(h1(page, 'Results')).toBeVisible();
      await expect(page.getByRole('table', { name: /Confidence/ })).toBeVisible();
      await check('Results — Practice complete, with confidence table');
    },
  },
  {
    name: 'Blind session',
    run: async (page, check) => {
      await forceTargets(page, [0, 1, 2, 3, 4]);
      await installSpeechFakes(page, { recognition: true });
      await startSession(page, { mode: 'Zener', protocol: 'Blind evaluation' });
      await check('Session Blind — before lock');
      await answer(page, 'Star');
      await rate(page, 5);
      await check('Session Blind — answer selected');
      await lock(page);
      await expect(page.getByRole('heading', { name: /^Answer locked/ })).toBeVisible();
      await check('Session Blind — answer locked');
      for (let i = 1; i < 10; i += 1) {
        await next(page, false);
        await answer(page, i % 3 === 0 ? 'Pass' : 'Wavy lines');
        await lock(page);
      }
      await expect(page.getByRole('heading', { name: /^Block complete/ })).toBeVisible();
      await check('Session Blind — block complete');
      await next(page, true);
      await expect(h1(page, 'Results')).toBeVisible();
      await check('Results — Blind complete');
    },
  },
  {
    name: 'Results variants, Progress and dialogs',
    run: async (page, check) => {
      await forceTargets(page, [7]);
      await installSpeechFakes(page, { recognition: true });
      await startSession(page, { mode: 'Numbers', protocol: 'Practice' });
      for (let i = 0; i < 10; i += 1) {
        await answer(page, 'Pass');
        await lock(page);
        if (i === 0) {
          await expect(page.getByRole('heading', { name: /^Target: 7/ })).toBeVisible();
          await check('Session Practice — revealed, pass');
        }
        await next(page, i === 9);
      }
      await expect(page.getByTestId('hit-rate')).toHaveText('Unavailable');
      await check('Results — all passes');

      await startSession(page, { mode: 'Colors', level: 'Level 1', protocol: 'Blind evaluation' });
      await answer(page, 'Red');
      await lock(page);
      await next(page, false);
      await page.getByRole('button', { name: 'End session' }).click();
      await page.getByRole('alertdialog').getByRole('button', { name: 'End session' }).click();
      await expect(page.getByText(/^Incomplete/)).toBeVisible();
      await check('Results — Incomplete');

      await page.getByRole('banner').getByRole('link', { name: 'Progress' }).click();
      await expect(h1(page, 'Progress')).toBeVisible();
      await check('Progress');

      await page.locator('.history-item').first().click();
      await expect(h1(page, 'Results')).toBeVisible();
      await page.getByRole('textbox', { name: /Your notes/ }).fill('Quiet room, evening.');
      await page.getByRole('button', { name: 'Save notes' }).click();
      await expect(page.getByText('Notes saved on this device.')).toBeVisible();
      await check('Results — opened from Progress, notes saved');

      await page.getByRole('button', { name: 'Delete session' }).click();
      await expect(page.getByRole('alertdialog', { name: 'Delete this session?' })).toBeVisible();
      await check('Dialog — Delete this session?');
      await page.getByRole('button', { name: 'Keep it' }).click();

      await page.getByRole('banner').getByRole('link', { name: 'Progress' }).click();
      await page.getByRole('button', { name: 'Delete all history' }).click();
      await expect(page.getByRole('alertdialog', { name: 'Delete all history?' })).toBeVisible();
      await check('Dialog — Delete all history?');
      await page
        .getByRole('alertdialog')
        .getByRole('button', { name: /^Delete/ })
        .click();
      await expect(page.getByText('No sessions yet.', { exact: false })).toBeVisible();
      await check('Progress — empty, after deleting all');

      await page.goto('./#/session');
      await expect(h1(page, 'Nothing here')).toBeVisible();
      await check('Not found');
    },
  },
  {
    name: 'Voice answering',
    run: async (page, check) => {
      await forceTargets(page, [1]);
      await installSpeechFakes(page, { recognition: true });
      await page.goto('./#/setup/colors');
      await page.getByRole('checkbox', { name: /Answer by voice/ }).check();
      await page.getByRole('radio', { name: '10', exact: true }).check();
      await page.getByRole('button', { name: 'Start session' }).click();
      await expect(h1(page, /^Trial 1 of/)).toBeFocused();
      await hear(page, 'yellow');
      await expect(page.getByText('Selected: Yellow. Say "lock"')).toBeVisible();
      await check('Session — voice answering on, answer selected by voice');
      await page.getByRole('button', { name: /^Voice answering:/ }).click();
      await page.getByText('Details').click();
      await check('Session — voice answering off, details open');
    },
  },
  {
    name: 'Without speech fakes',
    run: async (page, check) => {
      // Whatever the browser really offers (headless: usually no voices).
      await forceTargets(page, [0]);
      await page.goto('./#/setup/zener');
      await expect(h1(page, 'Set up a session')).toBeVisible();
      await check('Setup — browser speech support as is');
      await page.getByRole('button', { name: 'Start session' }).click();
      await expect(h1(page, /^Trial 1 of/)).toBeVisible();
      await check('Session — browser speech support as is');
    },
  },
  {
    name: 'Offline',
    chromiumOnly: true,
    run: async (page, check, context) => {
      await forceTargets(page, [0]);
      await installSpeechFakes(page, { recognition: true });
      await page.goto('./');
      await waitForServiceWorker(page);
      await context.setOffline(true);
      try {
        await page.reload();
        await expect(page.getByText('No network — using cached content.')).toBeVisible();
        await check('Home — offline banner');
        await page
          .getByRole('navigation', { name: 'Modes' })
          .getByRole('link', { name: /Zener/ })
          .click();
        await expect(h1(page, 'Set up a session')).toBeVisible();
        await check('Setup — offline (voice needs a connection)');
        await page.getByRole('button', { name: 'Start session' }).click();
        await answer(page, 'Star');
        await check('Session — offline (voice needs a connection)');
      } finally {
        await context.setOffline(false);
      }
    },
  },
  {
    name: 'Update notice',
    chromiumOnly: true,
    run: async (page, check) => {
      const server = await serveBuild();
      try {
        await page.goto(server.url);
        await waitForServiceWorker(page);
        server.redeploy('sw.js', (original) => `${original}\n// next build\n`);
        await page.evaluate(async () => {
          const reg = await navigator.serviceWorker.getRegistration();
          await reg?.update();
        });
        await expect(page.getByText('Update ready.')).toBeVisible();
        await check('Home — update notice');
      } finally {
        await server.close();
      }
    },
  },
];
