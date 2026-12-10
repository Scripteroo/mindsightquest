import { cleanup, fireEvent, screen, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { FakeSpeech, fakeRecognition } from '../support/audio';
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
import { FullBackend } from '../support/storage';

/**
 * Phase 6 review of decision 27 (focus moves instead of live announcements): every state
 * change is perceivable with a screen reader, from the element that receives focus or from a
 * live region that exists before its text changes.
 */

const COLORS_L1 = { modeId: 'colors', level: 'Level 1', protocol: 'practice' } as const;
const ZENER_BLIND = { modeId: 'zener', protocol: 'blind' } as const;
const filler = (n: number, first = 0) => [first, ...Array.from({ length: n - 1 }, () => 0)];

const resultHeading = () => screen.getByRole('heading', { level: 2 });

describe('session state changes', () => {
  it('Lock answer is described by the hint, which follows the selection', () => {
    startSession(filler(10), COLORS_L1);
    const lockButton = screen.getByRole('button', { name: 'Lock answer' });
    expect(lockButton).toBeDisabled();
    expect(lockButton).toHaveAccessibleDescription('Choose an answer or Pass, then lock it.');
    answer('Blue');
    expect(lockButton).toBeEnabled();
    expect(lockButton).toHaveAccessibleDescription(
      "Selected: Blue. A locked answer can't be changed.",
    );
  });

  it('Practice: the focused result heading carries the target, the answer and the outcome', () => {
    startSession([0, 1, 2, ...filler(7)], COLORS_L1);
    answer('Blue');
    setConfidence(2);
    lock();
    expect(resultHeading()).toHaveFocus();
    expect(resultHeading()).toHaveAccessibleName('Target: Red. Your answer: Blue. No match.');

    clickButton('Next trial');
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    answer('Yellow');
    lock();
    expect(resultHeading()).toHaveAccessibleName('Target: Yellow. Your answer: Yellow. Match.');

    clickButton('Next trial');
    answer('Pass');
    lock();
    expect(resultHeading()).toHaveAccessibleName('Target: Blue. Your answer: Pass. Passed.');
  });

  it('Blind: the focused heading confirms the lock and the user’s own answer, never a target', () => {
    startSession([4, 0, 0, 0, 0, 0, 0, 0, 0, 3], { ...ZENER_BLIND });
    for (let i = 0; i < 10; i += 1) {
      answer(i === 9 ? 'Pass' : 'Star');
      lock();
      expect(resultHeading()).toHaveFocus();
      if (i < 9) {
        expect(resultHeading()).toHaveAccessibleName('Answer locked. Your answer: Star.');
        clickButton('Next trial');
      }
    }
    expect(resultHeading()).toHaveAccessibleName('Block complete. Your answer: Pass.');
  });

  it('a voice error that turns voice off is read from a live region that was already there', () => {
    const rec = fakeRecognition();
    startSession(
      filler(10),
      { ...COLORS_L1, voice: true },
      { speech: new FakeSpeech(), recognition: rec.Ctor },
    );
    const region = screen.getByRole('status');
    expect(region).toHaveTextContent('Say an answer or "pass", then say "lock".');
    rec.fail('not-allowed');
    // Same element: the region stayed in place and only its text changed.
    expect(screen.getByRole('status')).toBe(region);
    expect(region).toHaveTextContent('Microphone access was blocked, so voice answering is off.');
    expect(screen.getByRole('button', { name: 'Voice answering: Off' })).toBeInTheDocument();
  });

  it('with voice off and nothing to report, the voice live region is present but empty', () => {
    const rec = fakeRecognition();
    startSession(filler(10), COLORS_L1, { speech: new FakeSpeech(), recognition: rec.Ctor });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(
      screen.getByRole('button', { name: 'Voice answering: Off' }),
    ).toHaveAccessibleDescription("Uses your browser's speech service; may need internet.");
  });
});

describe('saved and not saved', () => {
  it('a block that could not be saved says so in an alert', () => {
    const backend = new FullBackend();
    backend.full = false;
    startSession(filler(10), COLORS_L1, { storage: backend });
    backend.full = true;
    answer('Red');
    lock();
    endEarly();
    expect(screen.getByRole('alert')).toHaveTextContent(/^Not saved on this device\./);
  });

  it('a saved block says so as plain text (no alert)', () => {
    startSession(filler(10), COLORS_L1);
    answer('Red');
    lock();
    endEarly();
    expect(screen.getByText('Saved on this device.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('notes and Progress messages appear inside live regions that exist beforehand', () => {
    startSession(filler(10), COLORS_L1);
    answer('Red');
    lock();
    endEarly();
    const notesForm = screen.getByRole('textbox', { name: /Your notes/ }).closest('form');
    if (notesForm === null) throw new Error('notes form missing');
    const notesStatus = within(notesForm).getByRole('status');
    expect(notesStatus).toBeEmptyDOMElement();
    fireEvent.input(screen.getByRole('textbox', { name: /Your notes/ }), {
      target: { value: 'Calm.' },
    });
    clickButton('Save notes');
    expect(notesStatus).toHaveTextContent('Notes saved on this device.');

    openProgress();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });
});

describe('pages', () => {
  it('in-app navigation focuses the new page heading; the first load does not', () => {
    renderApp();
    const home = screen.getByRole('heading', { level: 1, name: 'MindSightQuest' });
    expect(home).not.toHaveFocus();
    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'Modes' })).getByRole('link', {
        name: /Zener/,
      }),
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Set up a session' })).toHaveFocus();
    openProgress();
    expect(screen.getByRole('heading', { level: 1, name: 'Progress' })).toHaveFocus();
  });

  it('the skip link focuses main without changing the route, even mid-session', () => {
    startSession(filler(10), COLORS_L1);
    const hash = window.location.hash;
    fireEvent.click(screen.getByRole('link', { name: 'Skip to content' }));
    expect(screen.getByRole('main')).toHaveFocus();
    expect(window.location.hash).toBe(hash);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Trial 1 of 10');
  });

  it('titles name the page, and a page that cannot be shown says so', () => {
    const cases = [
      ['#/setup/zener', 'Set up — MindSightQuest'],
      ['#/progress', 'Progress — MindSightQuest'],
      ['#/session', 'Nothing here — MindSightQuest'],
      ['#/results/nope', 'Nothing here — MindSightQuest'],
      ['#/setup/shapes', 'Nothing here — MindSightQuest'],
    ] as const;
    for (const [hash, title] of cases) {
      renderApp({ hash });
      expect(document.title, hash).toBe(title);
      cleanup();
    }
  });

  it('result tables are named by their headings', () => {
    startSession(filler(10), COLORS_L1);
    answer('Red');
    lock();
    endEarly();
    expect(screen.getByRole('table', { name: 'Trial by trial' })).toBeInTheDocument();
  });
});
