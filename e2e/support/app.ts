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
export async function startSession(
  page: Page,
  options: SessionOptions,
  /** Where the app is served; defaults to the Playwright baseURL. */
  home = './',
): Promise<void> {
  await page.goto(home);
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
  // The app moves focus to the trial heading once the session renders; wait for that, so a
  // test that moves focus itself (keyboard, dialogs) never races it.
  await expect(page.getByRole('heading', { level: 1, name: /^Trial 1 of/ })).toBeFocused();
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

export interface SpokenEntry {
  readonly text: string;
  /** document.body.innerText when the utterance started. */
  readonly screen: string;
}

/**
 * Replaces the browser's speech APIs before the app loads, so e2e runs are deterministic and
 * silent: speechSynthesis records each utterance (with what was on screen) and reports one
 * voice; SpeechRecognition is a controllable fake when `recognition` is true, or absent
 * (unsupported) when false. Like forceTargets, this touches only platform APIs.
 */
export async function installSpeechFakes(
  page: Page,
  options: { recognition: boolean },
): Promise<void> {
  await page.addInitScript(
    ({ recognition }: { recognition: boolean }) => {
      interface Utterance {
        text: string;
        lang: string;
        onend: (() => void) | null;
        onerror: (() => void) | null;
      }
      const log: { text: string; screen: string }[] = [];
      const state = { lastEnd: 0, speaking: 0 };
      class FakeUtterance implements Utterance {
        lang = '';
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        text: string;
        constructor(text: string) {
          this.text = text;
        }
      }
      const synthesis = {
        speak(u: Utterance) {
          log.push({ text: u.text, screen: document.body.innerText });
          state.speaking += 1;
          setTimeout(() => {
            state.speaking -= 1;
            state.lastEnd = performance.now();
            u.onend?.();
          }, 0);
        },
        cancel() {
          /* utterances end on their own */
        },
        getVoices: () => [{ name: 'Fake voice', lang: 'en-US' }],
        addEventListener() {
          /* the voice list never changes */
        },
        removeEventListener() {
          /* the voice list never changes */
        },
      };
      const define = (name: string, value: unknown) => {
        Object.defineProperty(window, name, { value, configurable: true, writable: true });
      };
      define('speechSynthesis', synthesis);
      define('SpeechSynthesisUtterance', FakeUtterance);

      interface Rec {
        onresult: ((e: unknown) => void) | null;
        onerror: ((e: { error: string }) => void) | null;
        onend: (() => void) | null;
      }
      const voice = { starts: 0, live: null as Rec | null };
      class FakeRecognition implements Rec {
        continuous = false;
        interimResults = false;
        lang = '';
        maxAlternatives = 1;
        onresult: ((e: unknown) => void) | null = null;
        onerror: ((e: { error: string }) => void) | null = null;
        onend: (() => void) | null = null;
        start() {
          voice.starts += 1;
          voice.live = this;
        }
        abort() {
          if (voice.live === this) voice.live = null;
          this.onend?.();
        }
      }
      define('SpeechRecognition', recognition ? FakeRecognition : undefined);
      define('webkitSpeechRecognition', recognition ? FakeRecognition : undefined);

      define('__speechFakes', {
        log,
        state,
        voice,
        hear(transcript: string) {
          const result = Object.assign([{ transcript }], { isFinal: true });
          voice.live?.onresult?.({ resultIndex: 0, results: [result] });
        },
      });
    },
    { recognition: options.recognition },
  );
}

interface SpeechFakes {
  log: SpokenEntry[];
  state: { lastEnd: number; speaking: number };
  voice: { starts: number; live: unknown };
  hear: (transcript: string) => void;
}

// Callbacks below run in the browser, so each reads the fakes from `window` itself.
type FakesWindow = Window & { __speechFakes: SpeechFakes };

/** Everything spoken so far (with the screen text at the moment each utterance started). */
export async function spokenLog(page: Page): Promise<SpokenEntry[]> {
  return page.evaluate(() =>
    (window as unknown as FakesWindow).__speechFakes.log.map((e) => ({ ...e })),
  );
}

/** How many times recognition (the microphone) has been started. */
export async function voiceStarts(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as FakesWindow).__speechFakes.voice.starts);
}

export async function isListening(page: Page): Promise<boolean> {
  return page.evaluate(() => (window as unknown as FakesWindow).__speechFakes.voice.live !== null);
}

/**
 * Delivers a recognized phrase once the app has stopped speaking and its echo guard (600 ms)
 * has passed, as a person answering after the prompt would.
 */
export async function hear(page: Page, transcript: string): Promise<void> {
  await page.waitForFunction(() => {
    const { state } = (window as unknown as FakesWindow).__speechFakes;
    return state.speaking === 0 && performance.now() - state.lastEnd > 700;
  });
  await page.evaluate((t) => {
    (window as unknown as FakesWindow).__speechFakes.hear(t);
  }, transcript);
}
