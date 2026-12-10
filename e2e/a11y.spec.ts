import { expect, test, type Page } from '@playwright/test';
import { answer, forceTargets, installSpeechFakes, startSession } from './support/app';
import {
  axeFindings,
  describeFinding,
  expectLockReachable,
  horizontalOverflow,
  innerSidewaysScroll,
  isSerious,
  settle,
  smallTapTargets,
  textProblems,
} from './support/a11y';
import { SEGMENTS, type Segment } from './support/tour';

/**
 * Accessibility checks over every screen and state (e2e/support/tour.ts):
 * - axe (WCAG 2.0–2.2 A/AA + best practice): no serious or critical violations;
 * - 320 px wide: no sideways scrolling, every tap target at least 44 × 44 CSS px, no clipped
 *   or overlapping text;
 * - 200% text (root font size doubled, as a browser text-size setting does) at 375 px: no
 *   sideways scrolling, no clipped or overlapping text, and "Lock answer" reachable.
 * Then forced colors (Windows high contrast) and reduced motion.
 */

const desktopChromium = (browserName: string, isMobile: boolean) =>
  browserName === 'chromium' && !isMobile;

function skipUnsupported(segment: Segment, browserName: string, isMobile: boolean): void {
  test.skip(
    segment.chromiumOnly === true && !desktopChromium(browserName, isMobile),
    'Needs the service worker / offline emulation: desktop Chromium only',
  );
}

/** Doubles the root font size before the app renders (every rem-based size scales with it). */
async function doubleTextSize(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const apply = () => {
      document.documentElement.style.fontSize = '200%';
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply);
    else apply();
  });
}

for (const segment of SEGMENTS) {
  test.describe(segment.name, () => {
    test('axe: no serious or critical violations', async ({
      page,
      context,
      browserName,
      isMobile,
    }, testInfo) => {
      skipUnsupported(segment, browserName, isMobile);
      const lesser: string[] = [];
      await segment.run(
        page,
        async (state) => {
          await settle(page);
          const findings = await axeFindings(page);
          expect.soft(findings.filter(isSerious).map(describeFinding), state).toEqual([]);
          for (const f of findings.filter((x) => !isSerious(x))) {
            lesser.push(`${state}: ${describeFinding(f)}`);
          }
        },
        context,
      );
      if (lesser.length > 0) {
        await testInfo.attach('axe moderate and minor findings', {
          body: lesser.join('\n'),
          contentType: 'text/plain',
        });
      }
    });

    test('320 px: no sideways scroll, 44 px tap targets, no clipped text', async ({
      page,
      context,
      browserName,
      isMobile,
    }) => {
      test.skip(isMobile, 'Layout is checked in the desktop projects at an explicit width');
      skipUnsupported(segment, browserName, isMobile);
      await page.setViewportSize({ width: 320, height: 640 });
      await segment.run(
        page,
        async (state) => {
          await settle(page);
          expect.soft(await horizontalOverflow(page), `${state}: sideways scroll`).toBe(0);
          // At normal text size even the tables fit; they scroll only at large text sizes.
          expect
            .soft(await innerSidewaysScroll(page), `${state}: inner sideways scroll`)
            .toEqual([]);
          expect.soft(await smallTapTargets(page), `${state}: small tap targets`).toEqual([]);
          expect.soft(await textProblems(page), `${state}: text`).toEqual([]);
        },
        context,
      );
    });

    test('200% text at 375 px: no sideways scroll, no clipped text, Lock reachable', async ({
      page,
      context,
      browserName,
      isMobile,
    }) => {
      test.skip(isMobile, 'Layout is checked in the desktop projects at an explicit width');
      skipUnsupported(segment, browserName, isMobile);
      await page.setViewportSize({ width: 375, height: 812 });
      await doubleTextSize(page);
      await segment.run(
        page,
        async (state) => {
          await settle(page);
          expect(
            await page.evaluate(() => getComputedStyle(document.documentElement).fontSize),
          ).toBe('32px');
          expect.soft(await horizontalOverflow(page), `${state}: sideways scroll`).toBe(0);
          expect.soft(await textProblems(page), `${state}: text`).toEqual([]);
          await expectLockReachable(page);
        },
        context,
      );
    });
  });
}

/** Background, text color and border of an element, as rendered. */
async function paint(page: Page, name: string, within?: RegExp): Promise<string> {
  const scope = within === undefined ? page : page.getByRole('group', { name: within });
  return scope.getByRole('button', { name, exact: true }).evaluate((el) => {
    const s = getComputedStyle(el);
    return `${s.backgroundColor} | ${s.color} | ${s.borderTopStyle} ${s.borderTopColor}`;
  });
}

test.describe('forced colors (Windows high contrast)', () => {
  test('selected answer, toggles, disabled Lock and focus rings stay distinguishable', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Forced-colors emulation is Chromium only');
    await page.emulateMedia({ forcedColors: 'active' });
    await forceTargets(page, [0]);
    await installSpeechFakes(page, { recognition: true });
    await startSession(page, { mode: 'Zener', protocol: 'Practice' });

    // The emulation really applies the system palette (our ivory background is replaced).
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).not.toBe(
      'rgb(250, 246, 236)',
    );

    const answers = /^Your answer/;
    const lockDisabled = await paint(page, 'Lock answer');
    await answer(page, 'Star');
    expect(await paint(page, 'Star', answers)).not.toBe(await paint(page, 'Circle', answers));
    await answer(page, 'Pass');
    expect(await paint(page, 'Pass', answers)).not.toBe(await paint(page, 'Circle', answers));
    // Pass selected: the confidence picker is unavailable, unlike with an answer selected.
    const confidenceOff = await paint(page, 'Confidence 3');
    await answer(page, 'Star');
    expect(await paint(page, 'Confidence 3')).not.toBe(confidenceOff);
    expect(await paint(page, 'Lock answer')).not.toBe(lockDisabled);

    await page.getByRole('button', { name: 'Confidence 3' }).click();
    expect(await paint(page, 'Confidence 3')).not.toBe(await paint(page, 'Confidence 2'));

    const audioOn = await paint(page, 'Audio prompt: On');
    await page.getByRole('button', { name: 'Audio prompt: On' }).click();
    expect(await paint(page, 'Audio prompt: Off')).not.toBe(audioOn);

    // A keyboard focus ring is drawn, in a color other than the page background.
    await page.getByRole('button', { name: 'Circle', exact: true }).focus();
    await page.keyboard.press('Tab');
    const ring = await page.evaluate(() => {
      const el = document.activeElement;
      if (el === null) return null;
      const s = getComputedStyle(el);
      return {
        style: s.outlineStyle,
        width: parseFloat(s.outlineWidth),
        color: s.outlineColor,
        canvas: getComputedStyle(document.body).backgroundColor,
      };
    });
    expect(ring?.style).not.toBe('none');
    expect(ring?.width).toBeGreaterThanOrEqual(2);
    expect(ring?.color).not.toBe(ring?.canvas);
  });
});

/** Every element (and ::before/::after) with a transition or animation that would run. */
async function moving(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    for (const el of document.querySelectorAll('*')) {
      for (const pseudo of [null, '::before', '::after']) {
        const s = getComputedStyle(el, pseudo);
        const runs = (v: string) => v.split(',').some((d) => parseFloat(d) > 0);
        if (
          runs(s.transitionDuration) ||
          (s.animationName !== 'none' && runs(s.animationDuration))
        ) {
          found.push(
            `<${el.tagName.toLowerCase()} class="${el.getAttribute('class') ?? ''}">${pseudo ?? ''}`,
          );
        }
      }
    }
    return found;
  });
}

test.describe('reduced motion', () => {
  test('with prefers-reduced-motion, nothing transitions or animates', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await forceTargets(page, [0]);
    await installSpeechFakes(page, { recognition: true });
    for (const hash of ['', '#/setup/colors', '#/progress']) {
      await page.goto(`./${hash}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await moving(page), hash).toEqual([]);
    }
    await startSession(page, { mode: 'Colors', protocol: 'Practice' });
    await answer(page, 'Red');
    expect(await moving(page)).toEqual([]);
    await page.getByRole('button', { name: 'Lock answer' }).click();
    expect(await moving(page)).toEqual([]);
  });

  test('without the preference, buttons do fade (the check above is not vacuous)', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('./#/setup/colors');
    await expect(page.getByRole('button', { name: 'Start session' })).toBeVisible();
    expect(await moving(page)).not.toEqual([]);
  });
});

test('a results table scrolls in its own focusable region only when it is too wide', async ({
  page,
  browserName,
  isMobile,
}) => {
  test.skip(isMobile, 'Uses explicit viewport sizes');
  await forceTargets(page, [0, 1, 2]);
  await page.setViewportSize({ width: 375, height: 812 });
  await startSession(page, { mode: 'Zener', protocol: 'Practice' });
  for (const label of ['Wavy lines', 'Star']) {
    await answer(page, label);
    await page.getByRole('button', { name: 'Lock answer' }).click();
    await page.getByRole('button', { name: 'Next trial' }).click();
  }
  await page.getByRole('button', { name: 'End session' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'End session' }).click();
  const wrapper = page.locator('.table-scroll');
  await expect(wrapper).not.toHaveAttribute('tabindex');
  await expect(page.getByRole('group', { name: 'Trial by trial' })).toHaveCount(0);

  // Double the text size in place: the table outgrows the screen and its region takes over.
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  const region = page.getByRole('group', { name: 'Trial by trial' });
  await expect(region).toHaveAttribute('tabindex', '0');
  expect(await horizontalOverflow(page)).toBe(0);
  await region.focus();
  await expect(region).toBeFocused();
  // Arrow keys scroll a focused region in Chromium; headless WebKit doesn't scroll it here.
  if (browserName === 'chromium') {
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => region.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  }
});
