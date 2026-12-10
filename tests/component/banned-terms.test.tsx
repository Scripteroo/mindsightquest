import { cleanup, fireEvent, screen } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import {
  answer,
  clickButton,
  endEarly,
  lock,
  openProgress,
  renderApp,
  setConfidence,
  startSession,
  type StartOptions,
} from '../support/app';
import { poolFor } from '../../src/modes/registry';
import { bannedTermsIn, userFacingText } from '../support/banned-terms';
import { FakeSpeech, fakeRecognition } from '../support/audio';

describe('banned-terms matcher (self-test)', () => {
  it.each(['psychic', 'PSYCHIC ability', 'this is proof', 'Proof.', 'ESP', 'esp ability', '(ESP)'])(
    'flags %j',
    (text) => {
      expect(bannedTermsIn(text)).not.toEqual([]);
    },
  );

  it.each(['response', 'responses', 'waterproof', 'proofread', 'espresso', 'despite', 'crisp'])(
    'does not flag %j',
    (text) => {
      expect(bannedTermsIn(text)).toEqual([]);
    },
  );
});

const grabInto = (texts: string[]) => () => texts.push(userFacingText());

/** Screens outside a session: home, empty progress, setup without a secure RNG, not found. */
function collectGeneralScreens(): string[] {
  const texts: string[] = [];
  const grab = grabInto(texts);
  renderApp();
  grab(); // home
  openProgress();
  grab(); // empty progress
  cleanup();

  renderApp({ rng: null, hash: '#/setup/colors' });
  grab();
  cleanup();

  renderApp({ hash: '#/results/missing' });
  grab();
  cleanup();
  return texts;
}

/** Setup, every session state, results and progress for one mode/level/protocol. */
function collectSessionScreens(opts: StartOptions, levelId: string | null): string[] {
  const texts: string[] = [];
  const grab = grabInto(texts);
  const firstLabel = poolFor(opts.modeId, levelId).targets[0]?.label ?? '';

  renderApp({ hash: `#/setup/${opts.modeId}` });
  if (opts.level !== undefined) {
    fireEvent.click(screen.getByRole('radio', { name: new RegExp(`^${opts.level}`) }));
  }
  grab(); // setup
  cleanup();

  startSession(
    Array.from({ length: 10 }, (_, i) => i % 3),
    opts,
  );
  grab(); // pre-lock
  answer(firstLabel);
  setConfidence(2);
  grab(); // answer + confidence
  answer('Pass');
  grab(); // Pass selected, confidence disabled
  lock();
  grab(); // revealed / locked
  clickButton('Next trial');
  clickButton('End session');
  grab(); // confirmation dialog
  cleanup();

  // A full all-pass block (hit rate unavailable), an empty incomplete block, then progress.
  startSession(
    Array.from({ length: 20 }, () => 0),
    opts,
  );
  for (let i = 0; i < 10; i += 1) {
    answer('Pass');
    lock();
    clickButton(i === 9 ? 'See results' : 'Next trial');
  }
  grab(); // results: all passes
  clickButton('New session');
  clickButton('Start session');
  endEarly();
  grab(); // results: incomplete, nothing locked
  openProgress();
  grab(); // progress with history
  cleanup();
  return texts;
}

const CONFIGS: readonly (readonly [string, StartOptions, string | null])[] = (
  [
    ['colors', 'Level 1', 'primary'],
    ['colors', 'Level 2', 'six'],
    ['colors', 'Level 3', 'eight'],
    ['zener', undefined, null],
    ['numbers', undefined, null],
  ] as const
).flatMap(([modeId, level, levelId]) =>
  (['practice', 'blind'] as const).map((protocol) => {
    const opts: StartOptions =
      level === undefined ? { modeId, protocol } : { modeId, level, protocol };
    return [
      `${modeId}${level === undefined ? '' : ` ${level}`} · ${protocol}`,
      opts,
      levelId,
    ] as const;
  }),
);

describe('no banned terms anywhere in the UI', () => {
  it('home, progress, setup without RNG and not-found screens are clean', () => {
    const texts = collectGeneralScreens();
    expect(texts).toHaveLength(4);
    expect(texts.flatMap((t) => bannedTermsIn(t))).toEqual([]);
  });

  it.each(CONFIGS)(
    'every screen and state for %s is clean',
    { timeout: 30_000 },
    (_name, opts, levelId) => {
      const texts = collectSessionScreens(opts, levelId);
      expect(texts).toHaveLength(9);
      expect(texts.flatMap((t) => bannedTermsIn(t))).toEqual([]);
    },
  );

  it('audio and voice controls, statuses and everything spoken are clean', () => {
    const texts: string[] = [];
    const grab = grabInto(texts);
    const svc = () => ({ speech: new FakeSpeech({ voices: false }), rec: fakeRecognition() });

    const a = svc();
    renderApp({ hash: '#/setup/colors', speech: a.speech, recognition: a.rec.Ctor });
    grab(); // setup with audio + voice options and the disclosure
    cleanup();
    renderApp({ hash: '#/setup/colors', speech: null, recognition: null });
    grab(); // setup without speech
    cleanup();

    for (const protocol of ['practice', 'blind'] as const) {
      const b = svc();
      startSession(
        Array.from({ length: 10 }, () => 0),
        { modeId: 'colors', level: 'Level 1', protocol, voice: true },
        { speech: b.speech, recognition: b.rec.Ctor },
      );
      grab(); // controls, no-voice hint, voice status
      b.rec.hear('lock');
      grab();
      b.rec.hear('hello');
      grab();
      b.rec.hear('red');
      grab();
      b.rec.hear('lock');
      grab();
      clickButton('Next trial');
      b.rec.fail('network');
      grab(); // voice error status
      texts.push(...b.speech.spoken);
      cleanup();
    }
    expect(texts.flatMap((t) => bannedTermsIn(t))).toEqual([]);
  });
});
