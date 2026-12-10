import { expect, test, type Page } from '@playwright/test';
import { answer, forceTargets, lock, startSession } from './support/app';

const results = (page: Page, id: string) => page.getByTestId(id);

test.describe('home', () => {
  test('offers Colors, Zener and Numbers as the primary actions', async ({ page }) => {
    await page.goto('./');
    const modes = page.getByRole('navigation', { name: 'Modes' }).getByRole('link');
    await expect(modes).toHaveCount(3);
    await expect(modes.nth(0)).toContainText('Colors');
    await expect(modes.nth(1)).toContainText('Zener');
    await expect(modes.nth(2)).toContainText('Numbers');
    await expect(page.getByRole('link', { name: 'Progress' }).first()).toBeVisible();
  });
});

test('full Practice run: reveal after each lock, then results', async ({ page }) => {
  // Targets cycle Red, Yellow, Blue.
  await forceTargets(page, [0, 1, 2]);
  await startSession(page, { mode: 'Colors', level: 'Level 1', protocol: 'Practice' });

  for (let i = 0; i < 10; i += 1) {
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      `Trial ${String(i + 1)} of 10`,
    );
    await expect(page.getByText(/^Target:/)).toHaveCount(0);
    await answer(page, 'Red');
    if (i === 0) await page.getByRole('button', { name: 'Confidence 4' }).click();
    await lock(page);
    const expected = ['Red', 'Yellow', 'Blue'][i % 3] ?? '';
    await expect(page.getByRole('heading', { name: `Target: ${expected}` })).toBeVisible();
    await expect(page.locator('.outcome')).toHaveText(expected === 'Red' ? 'Match' : 'No match');
    await page.getByRole('button', { name: i === 9 ? 'See results' : 'Next trial' }).click();
  }

  await expect(page.getByRole('heading', { level: 1, name: 'Results' })).toBeVisible();
  await expect(results(page, 'matches')).toHaveText('4');
  await expect(results(page, 'non-matches')).toHaveText('6');
  await expect(results(page, 'hit-rate')).toHaveText('40%');
  await expect(results(page, 'baseline')).toHaveText('33.3% (1 in 3)');
  await expect(page.getByRole('region', { name: 'Trial by trial' }).getByRole('row')).toHaveCount(
    11,
  );
});

test('full Blind run: nothing revealed until the block ends', async ({ page }) => {
  await forceTargets(page, [0, 1, 2, 3, 4]);
  await startSession(page, { mode: 'Zener', protocol: 'Blind evaluation' });

  for (let i = 0; i < 10; i += 1) {
    await answer(page, 'Star');
    await lock(page);
    await expect(page.getByText(/^Target:/)).toHaveCount(0);
    await expect(page.locator('.outcome')).toHaveCount(0);
    if (i < 9) {
      await expect(page.getByRole('heading', { name: 'Answer locked' })).toBeVisible();
      await page.getByRole('button', { name: 'Next trial' }).click();
    }
  }
  await expect(page.getByRole('heading', { name: 'Block complete' })).toBeVisible();
  await page.getByRole('button', { name: 'See results' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Results' })).toBeVisible();
  await expect(results(page, 'matches')).toHaveText('2'); // Star on trials 5 and 10
  await expect(results(page, 'baseline')).toHaveText('20% (1 in 5)');
  const rows = page.getByRole('region', { name: 'Trial by trial' }).getByRole('row');
  await expect(rows).toHaveCount(11);
  await expect(rows.nth(1)).toContainText('Circle');
  await expect(rows.nth(5)).toContainText('Star');
});

test('Pass flow: passes are shown separately and an all-pass block has no hit rate', async ({
  page,
}) => {
  await forceTargets(page, [7]);
  await startSession(page, { mode: 'Numbers', protocol: 'Practice' });
  for (let i = 0; i < 10; i += 1) {
    await page
      .getByRole('group', { name: /^Your answer/ })
      .getByRole('button', { name: 'Pass' })
      .click();
    await lock(page);
    await expect(page.locator('.outcome')).toHaveText('Passed');
    await page.getByRole('button', { name: i === 9 ? 'See results' : 'Next trial' }).click();
  }
  await expect(results(page, 'hit-rate')).toHaveText('Unavailable');
  await expect(results(page, 'interval')).toHaveText('Unavailable');
  await expect(results(page, 'passes')).toHaveText('10');
  await expect(results(page, 'non-matches')).toHaveText('0');
  await expect(results(page, 'baseline')).toHaveText('10% (1 in 10)');
});

test('leaving a session asks for confirmation (Back button and End session)', async ({ page }) => {
  await forceTargets(page, [0]);
  await startSession(page, { mode: 'Colors', level: 'Level 2', protocol: 'Practice' });
  await answer(page, 'Red');
  await lock(page);
  await page.getByRole('button', { name: 'Next trial' }).click();
  await answer(page, 'Green');

  // Browser Back: confirm dialog; "Keep going" stays on the same trial with the selection.
  await page.goBack();
  const dialog = page.getByRole('alertdialog', { name: 'End this session?' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Keep going' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Keep going' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Trial 2 of 10');
  await expect(page.getByRole('button', { name: 'Lock answer' })).toBeEnabled();

  // Escape also cancels.
  await page.getByRole('button', { name: 'End session' }).click();
  await expect(dialog.getByRole('button', { name: 'Keep going' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // Confirming ends early: Incomplete, only the locked trial is kept.
  await page.goBack();
  await expect(dialog).toContainText('1 locked answer');
  await dialog.getByRole('button', { name: 'End session' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Results' })).toBeVisible();
  await expect(page.getByText(/^Incomplete/)).toContainText('ended after 1 of 10 planned trials');
  await expect(results(page, 'answered')).toHaveText('1');
  await expect(page.getByRole('region', { name: 'Trial by trial' }).getByRole('row')).toHaveCount(
    2,
  );

  // The ended session is listed in Progress under its own pool.
  await page.getByRole('link', { name: 'Progress' }).first().click();
  await expect(page.getByRole('heading', { name: 'Colors · Level 2 — Six colors' })).toBeVisible();
});

test('a selected answer is announced by its label alone, without the check mark', async ({
  page,
}) => {
  await forceTargets(page, [0]);
  await startSession(page, { mode: 'Zener', protocol: 'Practice' });
  const group = page.getByRole('group', { name: /^Your answer/ });
  for (const label of ['Wavy lines', 'Pass']) {
    await answer(page, label);
    const pressed = group.locator('button[aria-pressed="true"]');
    await expect(pressed).toHaveCount(1);
    await expect(pressed).toHaveAccessibleName(label);
    await expect(pressed).toContainText('✓'); // still shown visually
  }
});
