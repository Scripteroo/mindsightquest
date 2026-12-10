/**
 * Thin wrapper over the Web Speech synthesis API. The browser objects are injected (from the
 * composition root, or fakes in tests), so this module never reaches for globals.
 */

export interface UtteranceLike {
  lang: string;
  onend: ((event: never) => void) | null;
  onerror: ((event: never) => void) | null;
}

export type UtteranceCtor<U extends UtteranceLike = UtteranceLike> = new (text: string) => U;

export interface SynthesisLike<U extends UtteranceLike = UtteranceLike> {
  speak(utterance: U): void;
  cancel(): void;
  getVoices(): readonly unknown[];
  addEventListener?(type: 'voiceschanged', listener: () => void): void;
  removeEventListener?(type: 'voiceschanged', listener: () => void): void;
}

export interface SpeechOutput {
  /** True when at least one voice is installed. Some browsers load voices asynchronously. */
  readonly hasVoice: () => boolean;
  /** Subscribe to voice-list changes; returns an unsubscribe function. */
  readonly onVoicesChanged: (listener: () => void) => () => void;
  /** Cancels anything queued, then speaks `text`. `onDone` runs once when it ends or fails. */
  readonly speak: (text: string, onDone?: () => void) => void;
  readonly cancel: () => void;
}

/** Returns null when the browser has no speech synthesis (the prompt stays text-only). */
export function createSpeechOutput<U extends UtteranceLike>(
  synth: SynthesisLike<U> | null | undefined,
  Utterance: UtteranceCtor<U> | null | undefined,
): SpeechOutput | null {
  if (synth === null || synth === undefined || Utterance === null || Utterance === undefined) {
    return null;
  }
  // Keep a reference to the current utterance: some engines drop `onend` for collected ones.
  let current: U | null = null;
  return {
    hasVoice: () => synth.getVoices().length > 0,
    onVoicesChanged(listener) {
      synth.addEventListener?.('voiceschanged', listener);
      return () => {
        synth.removeEventListener?.('voiceschanged', listener);
      };
    },
    speak(text, onDone) {
      synth.cancel();
      const utterance = new Utterance(text);
      utterance.lang = 'en';
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        if (current === utterance) current = null;
        onDone?.();
      };
      utterance.onend = done;
      utterance.onerror = done;
      current = utterance;
      try {
        synth.speak(utterance);
      } catch {
        done();
      }
    },
    cancel() {
      current = null;
      synth.cancel();
    },
  };
}
