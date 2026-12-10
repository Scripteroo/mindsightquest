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
} from '../support/app';
import { bannedTermsIn, userFacingText } from '../support/banned-terms';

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

/** Visits every screen and state, collecting user-facing text along the way. */
function collectAllScreens(): string[] {
  const texts: string[] = [];
  const grab = () => texts.push(userFacingText());

  renderApp();
  grab(); // home
  openProgress();
  grab(); // empty progress
  cleanup();

  renderApp({ rng: null, hash: '#/setup/colors' });
  grab(); // setup without a secure RNG
  cleanup();

  renderApp({ hash: '#/results/missing' });
  grab(); // not found
  cleanup();

  for (const [modeId, levels] of [
    ['colors', ['Level 1', 'Level 2', 'Level 3']],
    ['zener', [undefined]],
    ['numbers', [undefined]],
  ] as const) {
    for (const level of levels) {
      for (const protocol of ['practice', 'blind'] as const) {
        const opts = level === undefined ? { modeId, protocol } : { modeId, level, protocol };
        // Setup screen for this configuration.
        renderApp({ hash: `#/setup/${modeId}` });
        if (level !== undefined)
          fireEvent.click(screen.getByRole('radio', { name: new RegExp(`^${level}`) }));
        grab();
        cleanup();

        startSession(
          Array.from({ length: 10 }, (_, i) => i % 3),
          opts,
        );
        grab(); // pre-lock
        answer('Pass');
        setConfidence(2);
        grab();
        lock();
        grab(); // revealed / locked
        clickButton('Next trial');
        clickButton('End session');
        grab(); // confirmation dialog
        cleanup();

        // A full block, all passes (hit rate unavailable), then results and progress.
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
      }
    }
  }
  return texts;
}

describe('no banned terms anywhere in the UI', () => {
  it('every screen and state is free of "psychic", "proof" and "ESP"', () => {
    const texts = collectAllScreens();
    expect(texts.length).toBeGreaterThan(50);
    const hits = texts.flatMap((t) => bannedTermsIn(t));
    expect(hits).toEqual([]);
  });
});
