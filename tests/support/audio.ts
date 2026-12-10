import { act } from '@testing-library/preact';
import type { SpeechOutput } from '../../src/audio/speech';
import type { RecognitionEventLike, RecognitionLike } from '../../src/audio/voice';

export interface SpokenEntry {
  readonly text: string;
  /** document.body.textContent at the moment speech started (to check "seen before heard"). */
  readonly screen: string;
}

/** Records everything the app speaks. Speech ends immediately unless `autoEnd` is false. */
export class FakeSpeech implements SpeechOutput {
  readonly log: SpokenEntry[] = [];
  cancels = 0;
  autoEnd: boolean;
  #voices: boolean;
  readonly #listeners = new Set<() => void>();
  #pending: (() => void)[] = [];

  constructor(options: { voices?: boolean; autoEnd?: boolean } = {}) {
    this.#voices = options.voices ?? true;
    this.autoEnd = options.autoEnd ?? true;
  }

  get spoken(): string[] {
    return this.log.map((e) => e.text);
  }

  readonly hasVoice = () => this.#voices;

  readonly onVoicesChanged = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly speak = (text: string, onDone?: () => void) => {
    this.log.push({ text, screen: document.body.textContent });
    if (this.autoEnd) onDone?.();
    else if (onDone !== undefined) this.#pending.push(onDone);
  };

  readonly cancel = () => {
    this.cancels += 1;
  };

  /** Finish every utterance still "playing". */
  finishSpeaking(): void {
    const pending = this.#pending;
    this.#pending = [];
    void act(() => {
      for (const done of pending) done();
    });
  }

  setVoices(available: boolean): void {
    this.#voices = available;
    void act(() => {
      for (const l of this.#listeners) l();
    });
  }
}

export interface FakeRecognitionInstance extends RecognitionLike {
  started: boolean;
  aborted: boolean;
}

/**
 * A controllable SpeechRecognition constructor. `starts` counts start() calls, which is when a
 * real browser asks for the microphone.
 */
export function fakeRecognition() {
  const instances: FakeRecognitionInstance[] = [];
  let starts = 0;

  class FakeRecognition implements FakeRecognitionInstance {
    continuous = false;
    interimResults = true;
    lang = '';
    maxAlternatives = 0;
    onresult: ((event: RecognitionEventLike) => void) | null = null;
    onerror: ((event: { readonly error: string }) => void) | null = null;
    onend: (() => void) | null = null;
    started = false;
    aborted = false;

    constructor() {
      instances.push(this);
    }

    start(): void {
      starts += 1;
      this.started = true;
    }

    abort(): void {
      this.aborted = true;
      this.started = false;
      this.onend?.();
    }
  }

  const live = (): FakeRecognitionInstance => {
    const rec = instances.filter((r) => r.started && !r.aborted).at(-1);
    if (rec === undefined) throw new Error('No recognition is running');
    return rec;
  };

  return {
    Ctor: FakeRecognition,
    instances,
    get starts() {
      return starts;
    },
    get listening() {
      return instances.some((r) => r.started && !r.aborted);
    },
    /** Deliver one final transcript to the running recognizer. */
    hear(transcript: string) {
      const rec = live();
      void act(() => {
        rec.onresult?.({
          resultIndex: 0,
          results: { length: 1, 0: { isFinal: true, length: 1, 0: { transcript } } },
        });
      });
    },
    /** The browser ends the current run on its own (e.g. after silence). */
    end() {
      const rec = live();
      void act(() => {
        rec.started = false;
        rec.onend?.();
      });
    },
    fail(error: string) {
      const rec = live();
      void act(() => {
        rec.onerror?.({ error });
        rec.started = false;
        rec.onend?.();
      });
    },
  };
}

export type FakeRecognitionControl = ReturnType<typeof fakeRecognition>;
