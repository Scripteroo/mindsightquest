import type { TargetDef } from '../modes/types';

/**
 * Optional voice answering over the browser's SpeechRecognition. Nothing here starts the
 * microphone on its own: a listener only starts when the presentation layer calls `start()`
 * after the user turns voice answering on.
 */

export type VoiceCommand =
  | { readonly kind: 'select'; readonly targetId: string }
  | { readonly kind: 'pass' }
  | { readonly kind: 'lock' }
  | { readonly kind: 'none' };

const DIGIT_WORDS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
] as const;

const normalize = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Spoken forms of a target: its label, plus the word for a single-digit label ("7" → "seven"). */
function phrasesFor(target: TargetDef): string[] {
  const phrases = [normalize(target.label)];
  const digit = /^\d$/.test(target.label) ? DIGIT_WORDS[Number(target.label)] : undefined;
  if (digit !== undefined) phrases.push(digit);
  return phrases.filter((p) => p !== '');
}

/**
 * Interprets one recognized utterance against the active pool. Only the pool's labels, "pass"
 * and "lock" are recognized, as whole words; anything else is ignored.
 *
 * - Exactly one answer (or "pass") → select it, even if "lock" is also heard: one utterance
 *   never both selects and locks.
 * - "lock" alone → lock (the caller checks that a selection exists).
 * - Two different answers, or nothing recognized → none.
 */
export function parseVoiceCommand(transcript: string, targets: readonly TargetDef[]): VoiceCommand {
  const text = ` ${normalize(transcript)} `;
  const has = (phrase: string) => text.includes(` ${phrase} `);

  const selections: VoiceCommand[] = [];
  for (const target of targets) {
    if (phrasesFor(target).some(has)) selections.push({ kind: 'select', targetId: target.id });
  }
  if (has('pass')) selections.push({ kind: 'pass' });

  const [only] = selections;
  if (selections.length === 1 && only !== undefined) return only;
  if (selections.length === 0 && has('lock')) return { kind: 'lock' };
  return { kind: 'none' };
}

/* ---------- SpeechRecognition wrapper ---------- */

export interface RecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: { readonly transcript: string } | undefined;
}

export interface RecognitionEventLike {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    readonly [index: number]: RecognitionResultLike | undefined;
  };
}

export interface RecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  onresult: ((event: RecognitionEventLike) => void) | null;
  onerror: ((event: { readonly error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}

export type RecognitionCtor = new () => RecognitionLike;

/** Accepts `window.SpeechRecognition ?? window.webkitSpeechRecognition` (or a fake). */
export function asRecognitionCtor(value: unknown): RecognitionCtor | null {
  return typeof value === 'function' ? (value as RecognitionCtor) : null;
}

const QUICK_END_MS = 1000;
const MAX_QUICK_ENDS = 3;

/** Errors that end voice answering (the user must turn it on again). */
export type VoiceErrorCode = 'not-allowed' | 'network' | 'unavailable';

export interface VoiceListener {
  readonly start: () => void;
  readonly stop: () => void;
}

interface Handlers {
  readonly onTranscript: (transcript: string) => void;
  readonly onFatalError: (code: VoiceErrorCode) => void;
}

/**
 * Continuous recognition that restarts itself when the browser ends a recognition run
 * (browsers stop after silence), until `stop()` or a fatal error.
 */
export function createVoiceListener(
  Recognition: RecognitionCtor,
  handlers: Handlers,
  now: () => number = Date.now,
): VoiceListener {
  let wanted = false;
  let current: RecognitionLike | null = null;
  let quickEnds = 0;

  const run = () => {
    const startedAt = now();
    const rec = new Recognition();
    rec.continuous = true;
    rec.interimResults = false;
    rec.lang = 'en-US';
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const transcript = result?.isFinal === true ? result[0]?.transcript : undefined;
        if (transcript !== undefined && transcript.trim() !== '') handlers.onTranscript(transcript);
      }
    };
    rec.onerror = (event) => {
      if (event.error === 'no-speech' || event.error === 'aborted') return;
      wanted = false;
      handlers.onFatalError(
        event.error === 'not-allowed' || event.error === 'service-not-allowed'
          ? 'not-allowed'
          : event.error === 'network'
            ? 'network'
            : 'unavailable',
      );
    };
    rec.onend = () => {
      if (current === rec) current = null;
      if (!wanted) return;
      // A browser that ends every run immediately would otherwise restart in a tight loop.
      quickEnds = now() - startedAt < QUICK_END_MS ? quickEnds + 1 : 0;
      if (quickEnds >= MAX_QUICK_ENDS) {
        wanted = false;
        handlers.onFatalError('unavailable');
        return;
      }
      run();
    };
    current = rec;
    try {
      rec.start();
    } catch {
      wanted = false;
      current = null;
      handlers.onFatalError('unavailable');
    }
  };

  return {
    start: () => {
      if (wanted) return;
      wanted = true;
      quickEnds = 0;
      run();
    },
    stop: () => {
      wanted = false;
      const rec = current;
      current = null;
      rec?.abort();
    },
  };
}
