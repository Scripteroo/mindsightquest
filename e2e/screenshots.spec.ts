import { copyFileSync, mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { answer, forceTargets, hear, installSpeechFakes, lock, startSession } from './support/app';
import { waitForServiceWorker } from './support/pwa';
import { serveBuild } from './support/static-server';

/**
 * Review screenshots at 375 px width. Opt-in (`npm run screenshots`), so regular e2e runs
 * skip it. Output: test-results/screenshots/*.png (git-ignored; Playwright clears
 * test-results/ at the start of every run).
 */
test.skip(process.env['SCREENSHOTS'] !== '1', 'Set SCREENSHOTS=1 to capture review screenshots');
test.use({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });

const shot = (name: string) => `test-results/screenshots/${name}.png`;

test('capture Home, Setup, Session and Results at 375px', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'Captured once, in Chromium');
  await forceTargets(page, [0, 1, 2, 0, 2, 1, 0, 0, 2, 1]);
  // Speech fakes stand in for a device with a voice and speech recognition, so the audio and
  // voice options appear as they would on a phone.
  await installSpeechFakes(page, { recognition: true });

  await page.goto('./');
  await expect(page.getByRole('heading', { level: 1, name: 'MindSightQuest' })).toBeVisible();
  await page.screenshot({ path: shot('01-home'), fullPage: true });

  await page
    .getByRole('navigation', { name: 'Modes' })
    .getByRole('link', { name: /Colors/ })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Set up a session' })).toBeVisible();
  await page.screenshot({ path: shot('02-setup'), fullPage: true });

  await startSession(page, { mode: 'Colors', level: 'Level 1', protocol: 'Practice' });
  await answer(page, 'Yellow');
  await page.getByRole('button', { name: 'Confidence 3' }).click();
  await page.locator('body').click({ position: { x: 1, y: 1 } }); // drop focus ring
  await page.screenshot({ path: shot('03-session-before-lock'), fullPage: true });

  await lock(page);
  await expect(page.getByRole('heading', { name: /^Target:/ })).toBeVisible();
  await page.screenshot({ path: shot('04-session-practice-reveal'), fullPage: true });

  const plan = ['Red', 'Blue', 'Pass', 'Red', 'Yellow', 'Red', 'Blue', 'Pass', 'Yellow'];
  for (const label of plan) {
    await page.getByRole('button', { name: 'Next trial' }).click();
    await answer(page, label);
    if (label === 'Pass') {
      await lock(page); // a Pass carries no confidence
      continue;
    }
    await page
      .getByRole('button', { name: `Confidence ${String((label.length % 5) + 1)}` })
      .click();
    await lock(page);
  }
  await page.getByRole('button', { name: 'See results' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Results' })).toBeVisible();
  await page.screenshot({ path: shot('05-results'), fullPage: true });
});

test('capture the audio and voice options at 375px', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'Captured once, in Chromium');
  await forceTargets(page, [1]);
  await installSpeechFakes(page, { recognition: true });

  await page.goto('./#/setup/colors');
  await expect(page.getByRole('heading', { level: 1, name: 'Set up a session' })).toBeVisible();
  await page.getByRole('checkbox', { name: /Answer by voice/ }).check();
  await page.locator('body').click({ position: { x: 1, y: 1 } });
  await page.screenshot({ path: shot('06-setup-audio-voice'), fullPage: true });

  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Trial 1 of/ })).toBeFocused();
  await hear(page, 'yellow');
  await expect(page.getByRole('status')).toContainText('Selected: Yellow');
  await expect(page.getByRole('button', { name: 'Lock answer' })).toBeEnabled();
  await page.locator('body').click({ position: { x: 1, y: 1 } });
  // Lock just became enabled; finish its color transition before capturing.
  await page.screenshot({
    path: shot('07-session-voice-answering'),
    fullPage: true,
    animations: 'disabled',
  });
});

test('capture Colors Level 3 and Numbers sessions at 375 × 812 (no scrolling)', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'Captured once, in Chromium');
  await forceTargets(page, [0]);
  await installSpeechFakes(page, { recognition: true });

  for (const [file, options] of [
    ['08-session-colors-l3', { mode: 'Colors', level: 'Level 3', protocol: 'Practice' }],
    ['09-session-numbers', { mode: 'Numbers', protocol: 'Practice' }],
  ] as const) {
    await startSession(page, options);
    // Viewport-only capture: exactly what is visible before any scrolling.
    await expect(page.getByRole('button', { name: 'Lock answer' })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: shot(file), animations: 'disabled' });
  }
});

test('capture Progress, notes, export controls and the clear-all dialog at 375px', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'Captured once, in Chromium');
  await forceTargets(page, [0, 1, 2, 0, 2, 1, 0, 0, 2, 1]);
  const unfocus = () => page.locator('body').click({ position: { x: 1, y: 1 } });

  // A finished Colors block with notes.
  await startSession(page, { mode: 'Colors', level: 'Level 1', protocol: 'Practice' });
  for (let i = 0; i < 10; i += 1) {
    await answer(page, i % 2 === 0 ? 'Red' : 'Blue');
    await lock(page);
    await page.getByRole('button', { name: i === 9 ? 'See results' : 'Next trial' }).click();
  }
  await page
    .getByRole('textbox', { name: /Your notes on this session/ })
    .fill('Evening, quiet room. Felt more sure about red than blue.');
  await page.getByRole('button', { name: 'Save notes' }).click();
  await expect(page.getByText('Notes saved on this device.')).toBeVisible();
  await unfocus();
  await page.screenshot({ path: shot('11-results-notes'), fullPage: true });

  // A Zener Blind block ended early (Incomplete).
  await startSession(page, { mode: 'Zener', protocol: 'Blind evaluation' });
  for (const label of ['Star', 'Circle', 'Wavy lines']) {
    await answer(page, label);
    await lock(page);
    await page.getByRole('button', { name: 'Next trial' }).click();
  }
  await page.getByRole('button', { name: 'End session' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'End session' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Results' })).toBeVisible();

  await page.getByRole('banner').getByRole('link', { name: 'Progress' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Progress' })).toBeVisible();
  await unfocus();
  await page.screenshot({ path: shot('10-progress'), fullPage: true });

  const data = page.getByRole('region', { name: 'Your data' });
  await data.scrollIntoViewIfNeeded();
  await data.screenshot({ path: shot('12-export-controls') });

  await page.getByRole('button', { name: 'Delete all history' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Delete all history?' })).toBeVisible();
  await page.screenshot({ path: shot('13-clear-all-dialog'), animations: 'disabled' });
});

test('capture the offline banner, voice note offline, install help, update notice and icon', async ({
  page,
  context,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'Captured once, in Chromium');
  await forceTargets(page, [0]);
  await installSpeechFakes(page, { recognition: true });
  const unfocus = () => page.locator('body').click({ position: { x: 1, y: 1 } });

  // Install help (online, in a browser tab).
  await page.goto('./');
  await waitForServiceWorker(page);
  const help = page.getByRole('region', { name: 'Install' });
  await help.scrollIntoViewIfNeeded();
  await help.screenshot({ path: shot('15-install-help') });

  // Offline: banner on Home, then on a session with the voice note.
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('No network — using cached content.')).toBeVisible();
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  await page.screenshot({ path: shot('14-offline-home') });
  await page
    .getByRole('navigation', { name: 'Modes' })
    .getByRole('link', { name: /Zener/ })
    .click();
  await page.getByRole('button', { name: 'Start session' }).click();
  await answer(page, 'Star');
  await unfocus();
  await page.screenshot({
    path: shot('16-offline-session-voice'),
    fullPage: true,
    animations: 'disabled',
  });
  await context.setOffline(false);

  // Update notice: a private copy of the build "deploys" a new service worker.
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
    await page.screenshot({ path: shot('17-update-notice') });
  } finally {
    await server.close();
  }

  // The generated icons, at their real size.
  mkdirSync('test-results/screenshots', { recursive: true });
  copyFileSync('public/pwa-512x512.png', shot('18-icon-512'));
  copyFileSync('public/maskable-icon-512x512.png', shot('19-icon-maskable-512'));
});

test('capture 320 px Home and Session, 200% text Session and forced-colors Session', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'Captured once, in Chromium');
  await forceTargets(page, [0]);
  await installSpeechFakes(page, { recognition: true });
  const unfocus = () => page.locator('body').click({ position: { x: 1, y: 1 } });

  // 320 px wide: the narrowest phones.
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('./');
  await expect(page.getByRole('heading', { level: 1, name: 'MindSightQuest' })).toBeVisible();
  await page.screenshot({ path: shot('20-home-320'), fullPage: true });
  await startSession(page, { mode: 'Colors', level: 'Level 3', protocol: 'Practice' });
  await answer(page, 'Magenta');
  await page.getByRole('button', { name: 'Confidence 4' }).click();
  await unfocus();
  await page.screenshot({ path: shot('21-session-320'), fullPage: true, animations: 'disabled' });

  // 200% text at 375 px (root font size doubled, as a browser text-size setting does).
  await page.setViewportSize({ width: 375, height: 812 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  await unfocus();
  await page.screenshot({
    path: shot('22-session-200pct-text'),
    fullPage: true,
    animations: 'disabled',
  });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '';
  });

  // Forced colors (Windows high contrast), on a fresh page with the emulation on from the
  // start: a selected answer, a rating, Audio on and the keyboard focus ring on an answer.
  // Headless Chromium's emulation is only an approximation of the real mode (decision 77).
  const fc = await page.context().newPage();
  await fc.setViewportSize({ width: 375, height: 812 });
  await fc.emulateMedia({ forcedColors: 'active' });
  await forceTargets(fc, [0]);
  await installSpeechFakes(fc, { recognition: true });
  await startSession(fc, { mode: 'Colors', level: 'Level 3', protocol: 'Practice' });
  await answer(fc, 'Magenta');
  await fc.getByRole('button', { name: 'Confidence 4' }).click();
  await fc.getByRole('button', { name: 'Cyan', exact: true }).focus();
  await fc.keyboard.press('Tab');
  await fc.screenshot({
    path: shot('23-session-forced-colors'),
    fullPage: true,
    animations: 'disabled',
  });
  await fc.close();
});
