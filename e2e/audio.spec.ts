import { expect, test, type Page } from '@playwright/test';
import {
  answer,
  forceTargets,
  hear,
  installSpeechFakes,
  isListening,
  lock,
  spokenLog,
  voiceStarts,
} from './support/app';

/**
 * Audio prompt and voice answering in real browsers, with recording fakes standing in for
 * speechSynthesis and SpeechRecognition (headless browsers have no usable voices or mic).
 */

const PROMPT = 'What is your impression of the hidden target?';

async function openSetup(page: Page, mode: 'Colors' | 'Zener' | 'Numbers'): Promise<void> {
  await page.goto('./');
  await page
    .getByRole('navigation', { name: 'Modes' })
    .getByRole('link', { name: new RegExp(mode) })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Set up a session' })).toBeVisible();
}

async function start(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Trial 1 of/ })).toBeFocused();
}

const answerButton = (page: Page, label: string) =>
  page
    .getByRole('group', { name: /^Your answer/ })
    .getByRole('button', { name: label, exact: true });

test('voice answering: opt-in starts the mic; select → speak back → lock → spoken reveal', async ({
  page,
}) => {
  await forceTargets(page, [2]); // Blue
  await installSpeechFakes(page, { recognition: true });
  await openSetup(page, 'Colors');
  await page.getByRole('radio', { name: /^Level 1/ }).check();

  const voice = page.getByRole('checkbox', { name: /Answer by voice/ });
  await expect(voice).not.toBeChecked();
  await expect(page.getByText(/may send your voice to a remote service/)).toBeVisible();
  await voice.check();
  expect(await voiceStarts(page)).toBe(0); // ticking the option requests nothing
  await start(page);
  await expect.poll(() => voiceStarts(page)).toBe(1);

  await hear(page, 'lock'); // nothing selected: ignored
  await expect(page.getByRole('status')).toContainText('Nothing is selected yet');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Trial 1 of /);

  await hear(page, 'blue');
  await expect(answerButton(page, 'Blue')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await spokenLog(page)).at(-1)?.text).toBe('Selected: Blue.');

  await hear(page, 'lock');
  await expect(page.getByRole('heading', { name: 'Target: Blue' })).toBeVisible();
  await expect.poll(async () => (await spokenLog(page)).at(-1)?.text).toBe('Target: Blue. Match.');
  const reveal = (await spokenLog(page)).at(-1);
  expect(reveal?.screen).toContain('Target: Blue'); // on screen before it was spoken
  expect((await spokenLog(page)).map((e) => e.text)).toEqual([
    PROMPT,
    'Choose an answer or pass before locking.',
    'Selected: Blue.',
    'Target: Blue. Match.',
  ]);

  await page.getByRole('button', { name: 'End session' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'End session' }).click();
  await expect.poll(() => isListening(page)).toBe(false);
});

test('Blind with voice: what is spoken is identical whichever targets are drawn', async ({
  context,
}) => {
  const runs: unknown[] = [];
  for (const target of [0, 2, 4]) {
    const page = await context.newPage();
    await forceTargets(page, [target]);
    await installSpeechFakes(page, { recognition: true });
    await openSetup(page, 'Zener');
    await page.getByRole('radio', { name: /^Blind evaluation/ }).check();
    await page.getByRole('checkbox', { name: /Answer by voice/ }).check();
    await start(page);
    await hear(page, 'wavy lines');
    await expect(answerButton(page, 'Wavy lines')).toHaveAttribute('aria-pressed', 'true');
    await hear(page, 'lock');
    await expect(page.getByRole('heading', { name: 'Answer locked' })).toBeVisible();
    await page.getByRole('button', { name: 'Next trial' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Trial 2 of /);
    await expect.poll(async () => (await spokenLog(page)).length).toBe(4);
    runs.push({
      spoken: await spokenLog(page),
      aria: await page.locator('body').ariaSnapshot(),
    });
    await page.close();
  }
  expect((runs[0] as { spoken: { text: string }[] }).spoken.map((e) => e.text)).toEqual([
    PROMPT,
    'Selected: Wavy lines.',
    'Answer locked.',
    PROMPT,
  ]);
  for (const run of runs.slice(1)) expect(run).toEqual(runs[0]);
});

test('without SpeechRecognition the voice option is hidden; audio can be switched off', async ({
  page,
}) => {
  await forceTargets(page, [0]);
  await installSpeechFakes(page, { recognition: false });
  await openSetup(page, 'Numbers');
  await expect(page.getByRole('checkbox', { name: /Answer by voice/ })).toHaveCount(0);
  await page.getByRole('checkbox', { name: /Read the prompt aloud/ }).uncheck();
  await start(page);

  await expect(page.getByRole('button', { name: /^Voice answering/ })).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Audio prompt: Off', exact: true }),
  ).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText(PROMPT)).toBeVisible();
  await answer(page, '0');
  await lock(page);
  await expect(page.getByRole('heading', { name: 'Target: 0' })).toBeVisible();
  expect(await spokenLog(page)).toEqual([]);

  await page.getByRole('button', { name: 'Replay' }).click(); // explicit request still speaks
  await expect
    .poll(async () => (await spokenLog(page)).map((e) => e.text))
    .toEqual(['Target: 0. Match.']);
});

test('toggles are named by their text and state, without the decorative dot', async ({ page }) => {
  await forceTargets(page, [0]);
  await installSpeechFakes(page, { recognition: true });
  await openSetup(page, 'Colors');
  await start(page);
  const audio = page.getByRole('button', { name: /^Audio prompt:/ });
  const voice = page.getByRole('button', { name: /^Voice answering:/ });
  await expect(audio).toHaveAccessibleName('Audio prompt: On');
  await expect(audio).toHaveAttribute('aria-pressed', 'true');
  await expect(voice).toHaveAccessibleName('Voice answering: Off');
  await expect(voice).toHaveAccessibleDescription(
    "Uses your browser's speech service; may need internet.",
  );
  await audio.click();
  await voice.click();
  await expect(audio).toHaveAccessibleName('Audio prompt: Off');
  await expect(audio).toHaveAttribute('aria-pressed', 'false');
  await expect(voice).toHaveAccessibleName('Voice answering: On');
  await expect(voice).toHaveAttribute('aria-pressed', 'true');
});

test('the full voice disclosure is one tap away under Details', async ({ page }) => {
  await forceTargets(page, [0]);
  await installSpeechFakes(page, { recognition: true });
  await openSetup(page, 'Colors');
  await start(page);
  const full = page.getByText(/may send your voice to a remote service/);
  await expect(full).toBeHidden(); // collapsed by default
  await page.getByText('Details', { exact: true }).click();
  await expect(full).toBeVisible();
});

test.describe('small screen (375 × 812)', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  for (const c of [
    { mode: 'Colors', level: 'Level 3', first: 'Red' },
    { mode: 'Numbers', level: undefined, first: '7' },
  ] as const) {
    test(`"Lock answer" is visible without scrolling — ${c.mode}${c.level === undefined ? '' : ` ${c.level}`}`, async ({
      page,
    }) => {
      await forceTargets(page, [0]);
      await installSpeechFakes(page, { recognition: true });
      await openSetup(page, c.mode);
      if (c.level !== undefined) await page.getByRole('radio', { name: /^Level 3/ }).check();
      await start(page);
      const lockButton = page.getByRole('button', { name: 'Lock answer' });
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      await expect(lockButton).toBeInViewport({ ratio: 1 });
      await answer(page, c.first); // selecting must not push it off screen
      await expect(lockButton).toBeEnabled();
      await expect(lockButton).toBeInViewport({ ratio: 1 });
    });
  }
});
