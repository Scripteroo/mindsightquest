import { expect, test } from '@playwright/test';
import { answer, forceTargets, lock, startSession } from './support/app';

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
