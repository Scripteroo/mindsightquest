import { expect, test, type Locator, type Page } from '@playwright/test';
import { forceTargets, installSpeechFakes, startSession } from './support/app';

/**
 * Keyboard only: every session is driven with Tab, Shift+Tab, arrows, Space, Enter and
 * Escape. Every element that receives focus from Tab must show a visible focus ring, and the
 * Tab order must follow the visual order.
 *
 * WebKit, like Safari's default setting, moves Tab between form controls only and reaches
 * links with Option+Tab, so the WebKit projects press Alt+Tab.
 */

let TAB = 'Tab';
test.beforeEach(({ browserName }) => {
  TAB = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
});

/**
 * Puts the sequential focus starting point at the very top of the page: a temporary,
 * unfocusable-by-Tab sentinel at the start of <body> takes focus, so the next Tab goes to the
 * page's first stop. (Blurring alone keeps the old starting point in Chromium.)
 */
async function fromTop(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    const sentinel = document.createElement('div');
    sentinel.tabIndex = -1;
    sentinel.dataset['testStart'] = '';
    document.body.prepend(sentinel);
    sentinel.focus();
    sentinel.addEventListener('blur', () => {
      sentinel.remove();
    });
  });
}

interface Focused {
  readonly name: string;
  readonly top: number;
  readonly left: number;
  readonly ring: boolean;
  readonly skipLink: boolean;
}

/** The focused element, its position and whether a focus ring is drawn for it. */
async function focused(page: Page): Promise<Focused | null> {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!(el instanceof HTMLElement) || el === document.body) return null;
    const hasRing = (e: Element) => {
      const s = getComputedStyle(e);
      return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2;
    };
    // A radio or checkbox shows its ring on the whole choice label as well as the input.
    const label = el instanceof HTMLInputElement ? el.closest('label') : null;
    const r = (label ?? el).getBoundingClientRect();
    const name = (el.getAttribute('aria-label') ?? el.textContent).trim().slice(0, 40);
    return {
      name: `<${el.tagName.toLowerCase()}> ${name}`,
      top: r.top + window.scrollY,
      left: r.left + window.scrollX,
      ring: hasRing(el) || (label !== null && hasRing(label)),
      skipLink: el.classList.contains('skip-link'),
    };
  });
}

/** Presses Tab until `target` has focus, checking the focus ring on every stop. */
async function tabTo(page: Page, target: Locator, max = 60): Promise<void> {
  for (let i = 0; i < max; i += 1) {
    await page.keyboard.press(TAB);
    const f = await focused(page);
    if (f !== null) expect(f.ring, `visible focus ring on ${f.name}`).toBe(true);
    if (await target.evaluate((el) => el === document.activeElement)) return;
  }
  throw new Error(`Tab never reached ${target.toString()}`);
}

/** One full Tab cycle through the page, from the top, as a list of focus stops. */
async function tabCycle(page: Page, max = 80): Promise<Focused[]> {
  await fromTop(page);
  const stops: Focused[] = [];
  for (let i = 0; i < max; i += 1) {
    await page.keyboard.press(TAB);
    const f = await focused(page);
    if (f === null) break; // focus left the page
    if (stops.some((s) => s.name === f.name && s.top === f.top && s.left === f.left)) break;
    stops.push(f);
  }
  return stops;
}

/** Each stop is below the previous one, or on the same row to its right. */
function expectVisualOrder(stops: readonly Focused[], where: string): void {
  const flow = stops.filter((s) => !s.skipLink); // the skip link floats over the header
  for (let i = 1; i < flow.length; i += 1) {
    const [a, b] = [flow[i - 1], flow[i]];
    if (a === undefined || b === undefined) continue;
    const ok = b.top > a.top + 2 || (Math.abs(b.top - a.top) <= 2 && b.left > a.left);
    expect(ok, `${where}: ${a.name} → ${b.name}`).toBe(true);
  }
  for (const s of stops) expect(s.ring, `${where}: focus ring on ${s.name}`).toBe(true);
}

const press = (page: Page, key: string) => page.keyboard.press(key);
const heading = (page: Page, level: 1 | 2) => page.getByRole('heading', { level });

const CASES = [
  { mode: 'Colors', answers: ['Red', 'Blue', 'Pass'], level: true },
  { mode: 'Zener', answers: ['Star', 'Wavy lines', 'Pass'], level: false },
  { mode: 'Numbers', answers: ['7', '0', 'Pass'], level: false },
] as const;

for (const protocol of ['Practice', 'Blind evaluation'] as const) {
  for (const c of CASES) {
    test(`keyboard only: a full ${c.mode} ${protocol} session`, async ({ page }) => {
      await forceTargets(page, [0, 1, 2]);
      await installSpeechFakes(page, { recognition: true });
      await page.goto('./');

      // Home → Setup
      const modeLink = page
        .getByRole('navigation', { name: 'Modes' })
        .getByRole('link', { name: new RegExp(c.mode) });
      await tabTo(page, modeLink);
      await press(page, 'Enter');
      await expect(heading(page, 1)).toHaveText('Set up a session');
      await expect(heading(page, 1)).toBeFocused();

      // Setup with arrow keys: Level 2 (Colors), the protocol, and 10 trials.
      if (c.level) {
        await tabTo(page, page.getByRole('radio', { name: /^Level 1/ }));
        await press(page, 'ArrowDown');
        await expect(page.getByRole('radio', { name: /^Level 2/ })).toBeChecked();
      }
      await tabTo(page, page.getByRole('radio', { name: /^Practice/ }));
      if (protocol === 'Blind evaluation') await press(page, 'ArrowDown');
      await expect(page.getByRole('radio', { name: new RegExp(`^${protocol}`) })).toBeChecked();
      await tabTo(page, page.getByRole('radio', { name: '20', exact: true }));
      await press(page, 'ArrowLeft');
      await expect(page.getByRole('radio', { name: '10', exact: true })).toBeChecked();
      await tabTo(page, page.getByRole('button', { name: 'Start session' }));
      await press(page, 'Enter');

      // Ten trials: answer (Space), confidence (Enter), lock (Enter), continue (Enter).
      const group = page.getByRole('group', { name: /^Your answer/ });
      for (let i = 0; i < 10; i += 1) {
        await expect(heading(page, 1)).toHaveText(`Trial ${String(i + 1)} of 10`);
        await expect(heading(page, 1)).toBeFocused();
        const label = c.answers[i % c.answers.length] ?? 'Pass';
        const choice = group.getByRole('button', { name: label, exact: true });
        await tabTo(page, choice);
        await press(page, 'Space');
        await expect(choice).toHaveAttribute('aria-pressed', 'true');
        if (label !== 'Pass') {
          const rating = page.getByRole('button', { name: `Confidence ${String((i % 5) + 1)}` });
          await tabTo(page, rating);
          await press(page, 'Enter');
          await expect(rating).toHaveAttribute('aria-pressed', 'true');
        }
        await tabTo(page, page.getByRole('button', { name: 'Lock answer' }));
        await press(page, 'Enter');
        await expect(heading(page, 2)).toBeFocused();
        if (protocol === 'Practice') await expect(heading(page, 2)).toHaveText(/^Target:/);
        else await expect(heading(page, 2)).not.toHaveText(/Target/);
        const last = i === 9;
        await tabTo(page, page.getByRole('button', { name: last ? 'See results' : 'Next trial' }));
        await press(page, 'Enter');
      }
      await expect(heading(page, 1)).toHaveText('Results');
      await expect(heading(page, 1)).toBeFocused();
      await expect(page.getByTestId('planned')).toHaveText('10');
    });
  }
}

test('Tab order follows the visual order, with a focus ring at every stop', async ({ page }) => {
  await forceTargets(page, [0, 1, 2]);
  await installSpeechFakes(page, { recognition: true });

  await page.goto('./');
  const home = await tabCycle(page);
  expect(home[0]?.skipLink, 'the skip link is the first stop').toBe(true);
  expectVisualOrder(home, 'Home');

  await page.goto('./#/setup/colors');
  await expect(heading(page, 1)).toBeFocused(); // a hash change is in-app navigation
  expectVisualOrder(await tabCycle(page), 'Setup');

  await startSession(page, { mode: 'Colors', level: 'Level 3', protocol: 'Practice' });
  const session = await tabCycle(page);
  expectVisualOrder(session, 'Session');
  // Lock is disabled (so not a stop) until something is selected.
  expect(session.map((s) => s.name)).toEqual(
    expect.arrayContaining([
      '<button> End session',
      '<button> Magenta',
      '<button> Pass',
      '<button> Confidence 5',
      '<summary> Details',
    ]),
  );
  expect(session.map((s) => s.name)).not.toContain('<button> Lock answer');

  for (let i = 0; i < 10; i += 1) {
    await page
      .getByRole('group', { name: /^Your answer/ })
      .getByRole('button')
      .first()
      .click();
    await page.getByRole('button', { name: `Confidence ${String((i % 2) + 1)}` }).click();
    await page.getByRole('button', { name: 'Lock answer' }).click();
    await page.getByRole('button', { name: i === 9 ? 'See results' : 'Next trial' }).click();
  }
  await expect(heading(page, 1)).toHaveText('Results');
  await expect(heading(page, 1)).toBeFocused();
  expectVisualOrder(await tabCycle(page), 'Results');

  await page.getByRole('banner').getByRole('link', { name: 'Progress' }).click();
  await expect(heading(page, 1)).toBeFocused();
  expectVisualOrder(await tabCycle(page), 'Progress');
});

test('dialogs: focus starts on the safe choice, Tab stays inside, Escape closes and focus returns', async ({
  page,
}) => {
  await forceTargets(page, [0]);
  await startSession(page, { mode: 'Zener', protocol: 'Practice' });

  async function checkDialog(trigger: Locator, name: string, safe: string): Promise<void> {
    await trigger.focus();
    await press(page, 'Enter');
    const dialog = page.getByRole('alertdialog', { name });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: safe })).toBeFocused();
    for (const key of [TAB, TAB, `Shift+${TAB}`, `Shift+${TAB}`, `Shift+${TAB}`]) {
      await press(page, key);
      expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
      expect((await focused(page))?.ring).toBe(true);
    }
    await press(page, 'Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  }

  await checkDialog(
    page.getByRole('button', { name: 'End session' }),
    'End this session?',
    'Keep going',
  );
  await expect(heading(page, 1)).toHaveText('Trial 1 of 10');

  // End early (by keyboard), then the Results and Progress dialogs.
  await page.getByRole('button', { name: 'End session' }).focus();
  await press(page, 'Enter');
  // The dialog first puts focus on its safe choice; then move to the confirm button.
  await expect(page.getByRole('button', { name: 'Keep going' })).toBeFocused();
  await press(page, TAB);
  await expect(
    page.getByRole('alertdialog').getByRole('button', { name: 'End session' }),
  ).toBeFocused();
  await press(page, 'Enter');
  await expect(heading(page, 1)).toHaveText('Results');
  await expect(heading(page, 1)).toBeFocused();
  await checkDialog(
    page.getByRole('button', { name: 'Delete session' }),
    'Delete this session?',
    'Keep it',
  );

  await page.getByRole('banner').getByRole('link', { name: 'Progress' }).focus();
  await press(page, 'Enter');
  await expect(heading(page, 1)).toBeFocused();
  await checkDialog(
    page.getByRole('button', { name: 'Delete all history' }),
    'Delete all history?',
    'Keep history',
  );
});

test('the skip link is the first stop, is visible when focused, and moves focus to the content', async ({
  page,
}) => {
  await forceTargets(page, [0]);
  await startSession(page, { mode: 'Colors', protocol: 'Practice' });
  const url = page.url();
  await fromTop(page);
  await press(page, TAB);
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport({ ratio: 1 });
  expect((await focused(page))?.ring).toBe(true);
  await press(page, 'Enter');
  await expect(page.getByRole('main')).toBeFocused();
  expect(page.url()).toBe(url);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(heading(page, 1)).toHaveText('Trial 1 of 10');
});
