import { expect, test, type Page } from '@playwright/test';
import {
  answer,
  forceTargets,
  installSpeechFakes,
  spokenLog,
  startSession,
  type SessionOptions,
} from './support/app';

/**
 * In a real browser: before lock, the serialized DOM, the accessibility tree, the title, the
 * URL and everything spoken are identical whichever target is forced, for every mode ×
 * protocol. Speech APIs are recording fakes, so the audio and voice controls are present.
 */

const CASES: readonly (Omit<SessionOptions, 'protocol'> & { labels: readonly string[] })[] = [
  { mode: 'Colors', level: 'Level 1', labels: ['Red', 'Yellow', 'Blue'] },
  {
    mode: 'Colors',
    level: 'Level 2',
    labels: ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple'],
  },
  {
    mode: 'Colors',
    level: 'Level 3',
    labels: ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Cyan', 'Magenta'],
  },
  { mode: 'Zener', labels: ['Circle', 'Cross', 'Wavy lines', 'Square', 'Star'] },
  { mode: 'Numbers', labels: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] },
];

async function observe(page: Page): Promise<string[]> {
  return [
    await page.content(),
    await page.locator('body').ariaSnapshot(),
    await page.title(),
    page.url(),
    JSON.stringify(await spokenLog(page)),
  ];
}

for (const protocol of ['Practice', 'Blind evaluation'] as const) {
  for (const c of CASES) {
    const name = `${c.mode}${c.level === undefined ? '' : ` ${c.level}`} · ${protocol}`;
    test(`pre-lock DOM and accessibility tree are target-independent — ${name}`, async ({
      context,
    }) => {
      const forced = [0, Math.floor(c.labels.length / 2), c.labels.length - 1];
      const observations: string[][][] = [];
      for (const target of forced) {
        // A fresh page in the project's configured context (device, viewport) per target.
        const page = await context.newPage();
        await forceTargets(page, [target]);
        await installSpeechFakes(page, { recognition: true });
        const options: SessionOptions =
          c.level === undefined
            ? { mode: c.mode, protocol }
            : { mode: c.mode, level: c.level, protocol };
        await startSession(page, options);
        // Preact renders asynchronously: wait for each state to settle before observing.
        await expect(page).toHaveTitle('Session — MindSightQuest');
        await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
        await expect.poll(async () => (await spokenLog(page)).length).toBe(1);
        const trace = [await observe(page)];
        await answer(page, c.labels[1] ?? '');
        const confidence = page.getByRole('button', { name: 'Confidence 3' });
        await confidence.click();
        await expect(confidence).toHaveAttribute('aria-pressed', 'true');
        await expect(page.getByRole('button', { name: 'Lock answer' })).toBeEnabled();
        trace.push(await observe(page));
        observations.push(trace);
        await page.close();
      }
      // The pre-lock screen shows every answer label (sanity check that we captured it).
      for (const label of c.labels) expect(observations[0]?.[0]?.[1]).toContain(label);
      for (const o of observations.slice(1)) expect(o).toEqual(observations[0]);
    });
  }
}
