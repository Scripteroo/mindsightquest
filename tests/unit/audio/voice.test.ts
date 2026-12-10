import { describe, expect, it } from 'vitest';
import { poolFor } from '../../../src/modes/registry';
import {
  asRecognitionCtor,
  createVoiceListener,
  parseVoiceCommand,
  type VoiceErrorCode,
} from '../../../src/audio/voice';
import { fakeRecognition } from '../../support/audio';

const COLORS = poolFor('colors', 'six').targets;
const ZENER = poolFor('zener', null).targets;
const NUMBERS = poolFor('numbers', null).targets;

describe('parseVoiceCommand', () => {
  it.each([
    ['red', 'red'],
    ['Red.', 'red'],
    ['  BLUE ', 'blue'],
    ['I think orange', 'orange'],
    ['purple please', 'purple'],
  ])('selects a color from %j', (heard, id) => {
    expect(parseVoiceCommand(heard, COLORS)).toEqual({ kind: 'select', targetId: id });
  });

  it.each([
    ['wavy lines', 'wavy-lines'],
    ['Wavy-lines', 'wavy-lines'],
    ['star', 'star'],
    ['a cross', 'cross'],
  ])('selects a Zener symbol from %j', (heard, id) => {
    expect(parseVoiceCommand(heard, ZENER)).toEqual({ kind: 'select', targetId: id });
  });

  it.each([
    ['7', '7'],
    ['seven', '7'],
    ['Zero', '0'],
    ['number nine', '9'],
  ])('selects a digit from %j', (heard, id) => {
    expect(parseVoiceCommand(heard, NUMBERS)).toEqual({ kind: 'select', targetId: id });
  });

  it('recognizes pass and lock', () => {
    expect(parseVoiceCommand('pass', COLORS)).toEqual({ kind: 'pass' });
    expect(parseVoiceCommand('Lock.', COLORS)).toEqual({ kind: 'lock' });
    expect(parseVoiceCommand('lock it', COLORS)).toEqual({ kind: 'lock' });
  });

  it('never selects and locks in one utterance', () => {
    expect(parseVoiceCommand('red lock', COLORS)).toEqual({ kind: 'select', targetId: 'red' });
    expect(parseVoiceCommand('lock red', COLORS)).toEqual({ kind: 'select', targetId: 'red' });
    expect(parseVoiceCommand('pass and lock', COLORS)).toEqual({ kind: 'pass' });
  });

  it.each([
    'bread',
    'reddish',
    'hello',
    'blocked',
    'passing',
    'unlock',
    '',
    'red blue',
    'red pass',
  ])('ignores %j (not exactly one recognized answer or a bare "lock")', (heard) => {
    expect(parseVoiceCommand(heard, COLORS)).toEqual({ kind: 'none' });
  });

  it('only recognizes the active pool', () => {
    expect(parseVoiceCommand('cyan', poolFor('colors', 'primary').targets)).toEqual({
      kind: 'none',
    });
    expect(parseVoiceCommand('cyan', poolFor('colors', 'eight').targets)).toEqual({
      kind: 'select',
      targetId: 'cyan',
    });
    expect(parseVoiceCommand('star', COLORS)).toEqual({ kind: 'none' });
    expect(parseVoiceCommand('seven', COLORS)).toEqual({ kind: 'none' });
  });
});

describe('createVoiceListener', () => {
  function setup(now: () => number = () => 0) {
    const fake = fakeRecognition();
    const heard: string[] = [];
    const errors: VoiceErrorCode[] = [];
    const listener = createVoiceListener(
      fake.Ctor,
      {
        onTranscript: (t) => heard.push(t),
        onFatalError: (e) => errors.push(e),
      },
      now,
    );
    return { fake, heard, errors, listener };
  }

  it('does nothing (no microphone) until start()', () => {
    const { fake } = setup();
    expect(fake.instances).toHaveLength(0);
    expect(fake.starts).toBe(0);
  });

  it('starts one continuous, final-results-only recognizer and forwards transcripts', () => {
    const { fake, heard, listener } = setup();
    listener.start();
    listener.start(); // idempotent
    expect(fake.starts).toBe(1);
    const rec = fake.instances[0];
    expect(rec).toMatchObject({ continuous: true, interimResults: false, maxAlternatives: 1 });
    fake.hear('red');
    fake.hear('   ');
    expect(heard).toEqual(['red']);
  });

  it('ignores interim results', () => {
    const { fake, heard, listener } = setup();
    listener.start();
    fake.instances[0]?.onresult?.({
      resultIndex: 0,
      results: { length: 1, 0: { isFinal: false, length: 1, 0: { transcript: 'red' } } },
    });
    expect(heard).toEqual([]);
  });

  it('restarts when the browser ends a run, and stops for good on stop()', () => {
    let t = 0;
    const { fake, listener } = setup(() => t);
    listener.start();
    t = 5000;
    fake.end();
    expect(fake.starts).toBe(2);
    listener.stop();
    expect(fake.listening).toBe(false);
    expect(fake.starts).toBe(2);
  });

  it('treats no-speech as harmless', () => {
    const { fake, errors, listener } = setup();
    listener.start();
    fake.instances[0]?.onerror?.({ error: 'no-speech' });
    expect(errors).toEqual([]);
  });

  it.each([
    ['not-allowed', 'not-allowed'],
    ['service-not-allowed', 'not-allowed'],
    ['network', 'network'],
    ['audio-capture', 'unavailable'],
  ] as const)('a %s error stops listening and reports %s', (error, code) => {
    const { fake, errors, listener } = setup();
    listener.start();
    fake.fail(error);
    expect(errors).toEqual([code]);
    expect(fake.starts).toBe(1);
  });

  it('gives up instead of looping when every run ends immediately', () => {
    const { fake, errors, listener } = setup(() => 0);
    listener.start();
    for (let i = 0; i < 3; i += 1) fake.end();
    expect(fake.listening).toBe(false);
    expect(errors).toEqual(['unavailable']);
    expect(fake.starts).toBe(3);
  });

  it('reports unavailable if start() throws', () => {
    const errors: VoiceErrorCode[] = [];
    class Broken {
      continuous = false;
      interimResults = false;
      lang = '';
      maxAlternatives = 0;
      onresult = null;
      onerror = null;
      onend = null;
      start(): void {
        throw new Error('InvalidStateError');
      }
      abort(): void {
        /* nothing running */
      }
    }
    createVoiceListener(Broken, {
      onTranscript: () => undefined,
      onFatalError: (e) => errors.push(e),
    }).start();
    expect(errors).toEqual(['unavailable']);
  });

  it('asRecognitionCtor accepts only constructors', () => {
    expect(asRecognitionCtor(undefined)).toBeNull();
    expect(asRecognitionCtor({})).toBeNull();
    expect(asRecognitionCtor(fakeRecognition().Ctor)).not.toBeNull();
  });
});
