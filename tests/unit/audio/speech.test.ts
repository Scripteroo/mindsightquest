import { describe, expect, it } from 'vitest';
import {
  BLOCK_COMPLETE_TEXT,
  LOCKED_TEXT,
  PROMPT_TEXT,
  revealText,
  selectedText,
} from '../../../src/audio/prompts';
import {
  createSpeechOutput,
  type SynthesisLike,
  type UtteranceLike,
} from '../../../src/audio/speech';

class FakeUtterance implements UtteranceLike {
  lang = '';
  onend: ((event: never) => void) | null = null;
  onerror: ((event: never) => void) | null = null;
  constructor(readonly text: string) {}
}

function fakeSynth(voices: unknown[] = [{}]) {
  const calls: string[] = [];
  const queue: FakeUtterance[] = [];
  const listeners = new Set<() => void>();
  const synth: SynthesisLike<FakeUtterance> & { voices: unknown[] } = {
    voices,
    speak: (u) => {
      calls.push(`speak:${u.text}`);
      queue.push(u);
    },
    cancel: () => {
      calls.push('cancel');
    },
    getVoices: () => synth.voices,
    addEventListener: (_t, l) => {
      listeners.add(l);
    },
    removeEventListener: (_t, l) => {
      listeners.delete(l);
    },
  };
  return { synth, calls, queue, listeners };
}

describe('spoken strings', () => {
  it('uses the fixed neutral prompt', () => {
    expect(PROMPT_TEXT).toBe('What is your impression of the hidden target?');
  });

  it('formats reveals, blind locks and the voice echo', () => {
    expect(revealText('Red', 'match')).toBe('Target: Red. Match.');
    expect(revealText('Wavy lines', 'non-match')).toBe('Target: Wavy lines. No match.');
    expect(revealText('7', 'pass')).toBe('Target: 7. Passed.');
    expect(LOCKED_TEXT).toBe('Answer locked.');
    expect(BLOCK_COMPLETE_TEXT).toBe('Answer locked. Block complete.');
    expect(selectedText('Blue')).toBe('Selected: Blue.');
  });
});

describe('createSpeechOutput', () => {
  it('returns null without speech synthesis', () => {
    expect(createSpeechOutput(null, FakeUtterance)).toBeNull();
    expect(createSpeechOutput(undefined, FakeUtterance)).toBeNull();
    expect(createSpeechOutput(fakeSynth().synth, null)).toBeNull();
  });

  it('cancels anything queued before speaking, in English', () => {
    const { synth, calls, queue } = fakeSynth();
    const out = createSpeechOutput(synth, FakeUtterance);
    out?.speak(PROMPT_TEXT);
    expect(calls).toEqual(['cancel', `speak:${PROMPT_TEXT}`]);
    expect(queue[0]?.lang).toBe('en');
  });

  it('calls onDone exactly once, on end or on error', () => {
    const { synth, queue } = fakeSynth();
    const out = createSpeechOutput(synth, FakeUtterance);
    let done = 0;
    out?.speak('a', () => (done += 1));
    queue[0]?.onend?.(undefined as never);
    queue[0]?.onerror?.(undefined as never);
    expect(done).toBe(1);
    out?.speak('b', () => (done += 1));
    queue[1]?.onerror?.(undefined as never);
    expect(done).toBe(2);
  });

  it('treats a throwing speak() as finished', () => {
    const { synth } = fakeSynth();
    synth.speak = () => {
      throw new Error('blocked');
    };
    let done = false;
    createSpeechOutput(synth, FakeUtterance)?.speak('x', () => (done = true));
    expect(done).toBe(true);
  });

  it('reports voices and voice-list changes', () => {
    const { synth, listeners } = fakeSynth([]);
    const out = createSpeechOutput(synth, FakeUtterance);
    expect(out?.hasVoice()).toBe(false);
    let changes = 0;
    const off = out?.onVoicesChanged(() => (changes += 1));
    synth.voices = [{}];
    for (const l of listeners) l();
    expect(out?.hasVoice()).toBe(true);
    expect(changes).toBe(1);
    off?.();
    expect(listeners.size).toBe(0);
  });

  it('cancel() stops speech', () => {
    const { synth, calls } = fakeSynth();
    createSpeechOutput(synth, FakeUtterance)?.cancel();
    expect(calls).toEqual(['cancel']);
  });
});
