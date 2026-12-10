import { fireEvent, render, screen, within } from '@testing-library/preact';
import type { SpeechOutput } from '../../src/audio/speech';
import type { RecognitionCtor } from '../../src/audio/voice';
import type { StorageBackend } from '../../src/persistence/backend';
import type { StorageManagerLike } from '../../src/persistence/durability';
import type { PwaServices } from '../../src/pwa/register';
import type { RandomSource } from '../../src/rng/random-source';
import type { Protocol } from '../../src/session/types';
import { App } from '../../src/ui/app/App';
import type { ExportFn } from '../../src/ui/export-file';
import { FIXED_NOW } from './pools';
import { scriptedRandomSource } from './seeded-rng';
import { MemoryBackend } from './storage';

/**
 * Renders the whole app with an injected RNG. `targets` are forced target indices, one per
 * trial (see scriptedRandomSource). Session ids come from a counter, never from the RNG.
 */
export interface AppServices {
  readonly speech?: SpeechOutput | null;
  readonly recognition?: RecognitionCtor | null;
  /** Device storage; a fresh, empty MemoryBackend when omitted. Pass null for "no storage". */
  readonly storage?: StorageBackend | null;
  readonly storageManager?: StorageManagerLike | null;
  readonly exportFile?: ExportFn;
  /** Service worker updates, connectivity and display mode; omitted = none (always online). */
  readonly pwa?: PwaServices | null;
}

export function renderApp(
  options: {
    targets?: readonly number[];
    rng?: RandomSource | null;
    hash?: string;
  } & AppServices = {},
) {
  window.history.replaceState(null, '', `/${options.hash ?? ''}`);
  const rng =
    options.rng !== undefined ? options.rng : scriptedRandomSource([...(options.targets ?? [])]);
  let n = 0;
  const newId = () => {
    n += 1;
    return `session-${String(n)}`;
  };
  return render(
    <App
      rng={rng}
      newId={newId}
      now={FIXED_NOW}
      speech={options.speech ?? null}
      recognition={options.recognition ?? null}
      storage={options.storage === undefined ? new MemoryBackend() : options.storage}
      storageManager={options.storageManager ?? null}
      appVersion="test"
      {...(options.exportFile === undefined ? {} : { exportFile: options.exportFile })}
      echoGuardMs={0}
      pwa={options.pwa ?? null}
    />,
  );
}

export interface StartOptions {
  readonly modeId: string;
  /** Level radio label prefix, e.g. "Level 2"; omitted for single-level modes. */
  readonly level?: string;
  readonly protocol: Protocol;
  readonly trials?: 10 | 20 | 50;
  /** Set the "Read the prompt aloud" checkbox (only shown when speech is available). */
  readonly audio?: boolean;
  /** Set the "Answer by voice" checkbox (only shown when recognition is available). */
  readonly voice?: boolean;
}

function setCheckbox(name: RegExp, checked: boolean) {
  const box = screen.getByRole('checkbox', { name });
  if ((box as HTMLInputElement).checked !== checked) fireEvent.click(box);
}

/** From a fresh app: open setup for the mode, choose options, and start the session. */
export function startSession(
  targets: readonly number[],
  { modeId, level, protocol, trials = 10, audio, voice }: StartOptions,
  services: AppServices = {},
) {
  const result = renderApp({ targets, hash: `#/setup/${modeId}`, ...services });
  if (level !== undefined) {
    fireEvent.click(screen.getByRole('radio', { name: new RegExp(`^${level}\\b`) }));
  }
  fireEvent.click(
    screen.getByRole('radio', {
      name: new RegExp(`^${protocol === 'practice' ? 'Practice' : 'Blind evaluation'}`),
    }),
  );
  fireEvent.click(screen.getByRole('radio', { name: String(trials) }));
  if (audio !== undefined) setCheckbox(/^Read the prompt aloud/, audio);
  if (voice !== undefined) setCheckbox(/^Answer by voice/, voice);
  fireEvent.click(screen.getByRole('button', { name: 'Start session' }));
  return result;
}

export function clickButton(name: string | RegExp) {
  fireEvent.click(screen.getByRole('button', { name }));
}

/** Selects an answer by its visible label (exact), or Pass. */
export function answer(label: string) {
  const group = screen.getByRole('group', { name: /^Your answer/ });
  fireEvent.click(within(group).getByRole('button', { name: new RegExp(`^${escapeRe(label)}$`) }));
}

export function setConfidence(c: 1 | 2 | 3 | 4 | 5) {
  clickButton(`Confidence ${String(c)}`);
}

/** Clicks a button inside the open confirmation dialog. */
export function inDialog(name: string) {
  const dialog = screen.getByRole('alertdialog');
  fireEvent.click(within(dialog).getByRole('button', { name }));
}

/** End session → confirm. */
export function endEarly() {
  clickButton('End session');
  inDialog('End session');
}

export function lock() {
  clickButton('Lock answer');
}

/** Element at `index`, failing the test clearly if it is missing. */
export function nth<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`No element at index ${String(index)}`);
  return item;
}

/** Opens Progress via the header link. */
export function openProgress() {
  fireEvent.click(nth(screen.getAllByRole('link', { name: 'Progress' }), 0));
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Everything a person or assistive technology could observe: full DOM (text, attributes,
 * ARIA, classes, inline styles), the document title and the URL.
 */
export function observable(): string {
  return [document.documentElement.outerHTML, document.title, window.location.href].join('\n');
}
