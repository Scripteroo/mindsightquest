import { cleanup, fireEvent, screen, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import {
  BLOCK_COMPLETE_TEXT,
  LOCKED_TEXT,
  NEED_SELECTION_TEXT,
  PROMPT_TEXT,
} from '../../src/audio/prompts';
import { poolFor } from '../../src/modes/registry';
import type { Protocol } from '../../src/session/types';
import { VOICE_DISCLOSURE, VOICE_SHORT_NOTE } from '../../src/ui/session-audio';
import {
  answer,
  clickButton,
  inDialog,
  lock,
  observable,
  renderApp,
  setConfidence,
  startSession,
  type AppServices,
  type StartOptions,
} from '../support/app';
import { FakeSpeech, fakeRecognition } from '../support/audio';

/**
 * Phase 3b: the spoken prompt, spoken reveals and optional voice answering. Speech and
 * recognition are fakes injected at <App>; FakeSpeech records what was on screen at the moment
 * each utterance started, so "never heard before it is seen" is checkable.
 */

const PLANNED = 10;
const SLOW = { timeout: 30_000 };

const CASES: readonly (Omit<StartOptions, 'protocol'> & {
  name: string;
  levelId: string | null;
})[] = [
  { name: 'Colors L1', modeId: 'colors', level: 'Level 1', levelId: 'primary' },
  { name: 'Colors L2', modeId: 'colors', level: 'Level 2', levelId: 'six' },
  { name: 'Colors L3', modeId: 'colors', level: 'Level 3', levelId: 'eight' },
  { name: 'Zener', modeId: 'zener', levelId: null },
  { name: 'Numbers', modeId: 'numbers', levelId: null },
];
const PROTOCOLS: readonly Protocol[] = ['practice', 'blind'];

const labelsOf = (modeId: string, levelId: string | null) =>
  poolFor(modeId, levelId).targets.map((t) => t.label);

const filler = (n: number) => Array.from({ length: n }, () => 0);

function services(opts: { voices?: boolean; autoEnd?: boolean; recognition?: boolean } = {}) {
  const speech = new FakeSpeech(opts);
  const rec = fakeRecognition();
  const svc: AppServices = {
    speech,
    recognition: opts.recognition === false ? null : rec.Ctor,
  };
  return { speech, rec, svc };
}

const AUDIO = /^Audio prompt: (On|Off)$/;
const VOICE = /^Voice answering: (On|Off)$/;

/** The toggle's state is in its text ("…: On"/"…: Off") and in aria-pressed. */
function expectToggle(label: 'Audio prompt' | 'Voice answering', on: boolean) {
  expect(screen.getByRole('button', { name: `${label}: ${on ? 'On' : 'Off'}` })).toHaveAttribute(
    'aria-pressed',
    String(on),
  );
}

const answerButton = (label: string) =>
  within(screen.getByRole('group', { name: /^Your answer/ })).getByRole('button', {
    name: label,
  });

const heading = () => screen.getByRole('heading', { level: 1 }).textContent;

/* ---------- Concealment: the spoken prompt and every pre-lock utterance ---------- */

describe.each(PROTOCOLS)('spoken concealment (%s)', (protocol) => {
  describe.each(CASES.map((c) => [c.name, { ...c, protocol }] as const))('%s', (_name, c) => {
    const labels = labelsOf(c.modeId, c.levelId);
    const first = labels[0] ?? '';
    const last = labels[labels.length - 1] ?? '';

    /**
     * Everything heard and seen on trial 1 before lock, with audio and voice answering on:
     * the prompt, Replay, a premature "lock", voice echoes, touch changes and the audio toggle.
     */
    function untilLock(targets: readonly number[]) {
      const { speech, rec, svc } = services();
      startSession(targets, { ...c, audio: true, voice: true }, svc);
      const dom = [observable()];
      clickButton('Replay');
      rec.hear('lock'); // nothing selected yet: ignored, hint spoken
      dom.push(observable());
      rec.hear(first);
      dom.push(observable());
      answer(last);
      setConfidence(3);
      rec.hear('pass');
      dom.push(observable());
      clickButton(AUDIO);
      clickButton(AUDIO);
      dom.push(observable());
      return { dom, log: speech.log.map((e) => ({ ...e })) };
    }

    it('speaks the same prompt, echoes and hints whichever target is drawn (trial 1)', SLOW, () => {
      const runs = labels.map((_, k) => {
        const run = untilLock([k, ...filler(PLANNED - 1)]);
        cleanup();
        return run;
      });
      expect(runs[0]?.log.map((e) => e.text)).toEqual([
        PROMPT_TEXT,
        PROMPT_TEXT, // Replay
        NEED_SELECTION_TEXT, // "lock" with nothing selected
        `Selected: ${first}.`, // voice echo of the user's own choice
        'Selected: Pass.',
      ]);
      for (const run of runs.slice(1)) expect(run).toEqual(runs[0]);
    });

    it('speaks the same prompt on trial 2 whichever target is drawn next', SLOW, () => {
      const logs = labels.map((_, k) => {
        const { speech, rec, svc } = services();
        startSession([0, k, ...filler(PLANNED - 2)], { ...c, audio: true, voice: true }, svc);
        rec.hear(first);
        rec.hear('lock');
        clickButton('Next trial');
        clickButton('Replay');
        rec.hear(last);
        const log = speech.log.map((e) => `${e.text}\n${e.screen}`);
        const dom = observable();
        cleanup();
        return { log, dom };
      });
      const spoken = logs[0]?.log.map((l) => l.split('\n')[0]);
      expect(spoken?.filter((t) => t === PROMPT_TEXT)).toHaveLength(3);
      expect(spoken?.at(-1)).toBe(`Selected: ${last}.`);
      for (const l of logs.slice(1)) expect(l).toEqual(logs[0]);
    });
  });
});

/* ---------- Reveal timing ---------- */

describe('spoken reveal', () => {
  it('Practice: speaks the reveal only after it is on screen, every trial', SLOW, () => {
    const targets = [0, 2, 1, 2, 0, 1, 1, 2, 0, 0];
    const choices = [
      'Red',
      'Red',
      'Pass',
      'Blue',
      'Yellow',
      'Blue',
      'Yellow',
      'Pass',
      'Red',
      'Blue',
    ];
    const labels = labelsOf('colors', 'primary');
    const { speech, svc } = services({ recognition: false });
    startSession(targets, { modeId: 'colors', level: 'Level 1', protocol: 'practice' }, svc);

    choices.forEach((choice, i) => {
      const before = speech.log.length;
      answer(choice);
      expect(speech.log.length).toBe(before); // selecting by touch says nothing
      lock();
      const target = labels[targets[i] ?? -1] ?? '';
      const outcome = choice === 'Pass' ? 'Passed' : choice === target ? 'Match' : 'No match';
      const reveal = speech.log.at(-1);
      expect(reveal?.text).toBe(`Target: ${target}. ${outcome}.`);
      // Seen before heard: the reveal heading was already rendered when speech started.
      expect(reveal?.screen).toContain(`Target: ${target}`);
      if (i < choices.length - 1) clickButton('Next trial');
    });

    // Each trial: prompt, then the reveal — nothing else, and no target before its reveal.
    const spoken = speech.spoken;
    expect(spoken).toHaveLength(20);
    spoken.forEach((t, i) => {
      if (i % 2 === 0) expect(t).toBe(PROMPT_TEXT);
      else expect(t).toMatch(/^Target: /);
    });
  });

  it(
    'Blind: speaks only "Answer locked." until the block ends, identically for any targets',
    SLOW,
    () => {
      const choices = [
        'Red',
        'Blue',
        'Pass',
        'Yellow',
        'Red',
        'Red',
        'Blue',
        'Pass',
        'Yellow',
        'Red',
      ];
      const run = (targets: readonly number[]) => {
        const { speech, rec, svc } = services();
        startSession(
          targets,
          { modeId: 'colors', level: 'Level 1', protocol: 'blind', voice: true },
          svc,
        );
        choices.forEach((choice, i) => {
          // Alternate touch and voice answering.
          if (i % 2 === 0) {
            answer(choice);
            lock();
          } else {
            rec.hear(choice);
            rec.hear('lock');
          }
          if (i < choices.length - 1) clickButton('Next trial');
        });
        const log = speech.log.map((e) => ({ ...e }));
        const dom = observable();
        clickButton('See results');
        const after = speech.spoken.length;
        cleanup();
        return { log, dom, after };
      };
      const a = run([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      const b = run([2, 1, 0, 2, 1, 1, 2, 0, 0, 2]);
      expect(b.log).toEqual(a.log);
      expect(b.dom).toEqual(a.dom);
      const spoken = a.log.map((e) => e.text);
      expect(spoken.at(-1)).toBe(BLOCK_COMPLETE_TEXT);
      expect(spoken.filter((t) => t === LOCKED_TEXT)).toHaveLength(9);
      expect(spoken.filter((t) => t === PROMPT_TEXT)).toHaveLength(10);
      for (const t of spoken) expect(t).not.toMatch(/Target|match|Match/);
      // The results screen reveals visually; nothing more is spoken.
      expect(a.after).toBe(a.log.length);
    },
  );
});

/* ---------- Replay and the audio toggle ---------- */

describe('replay and audio toggle', () => {
  const opts = { modeId: 'colors', level: 'Level 1', protocol: 'practice' } as const;

  it('Replay repeats the latest announcement: the prompt, then the reveal', () => {
    const { speech, svc } = services({ recognition: false });
    startSession([1, ...filler(9)], opts, svc);
    clickButton('Replay');
    expect(speech.spoken).toEqual([PROMPT_TEXT, PROMPT_TEXT]);
    answer('Blue');
    lock();
    clickButton('Replay');
    expect(speech.spoken.slice(2)).toEqual([
      'Target: Yellow. No match.',
      'Target: Yellow. No match.',
    ]);
  });

  it('turning audio off stops speech and silences prompts; the text prompt stays', () => {
    const { speech, svc } = services({ recognition: false });
    startSession(filler(10), opts, svc);
    expectToggle('Audio prompt', true);
    const cancels = speech.cancels;
    clickButton(AUDIO);
    expectToggle('Audio prompt', false);
    expect(speech.cancels).toBeGreaterThan(cancels);

    answer('Red');
    lock();
    clickButton('Next trial');
    expect(speech.spoken).toEqual([PROMPT_TEXT]); // no reveal, no trial-2 prompt
    expect(screen.getByText(PROMPT_TEXT)).toBeVisible();

    // Replay is an explicit request, so it still speaks.
    clickButton('Replay');
    expect(speech.spoken).toEqual([PROMPT_TEXT, PROMPT_TEXT]);

    clickButton(AUDIO);
    answer('Red');
    lock();
    expect(speech.spoken.at(-1)).toBe('Target: Red. Match.');
  });

  it('toggles state their status in text; the dot is decorative', () => {
    const { svc } = services();
    startSession(filler(10), opts, svc);
    expectToggle('Audio prompt', true);
    expectToggle('Voice answering', false);
    clickButton(AUDIO);
    clickButton(VOICE);
    expectToggle('Audio prompt', false);
    expectToggle('Voice answering', true);
    for (const name of ['Audio prompt: Off', 'Voice answering: On']) {
      const button = screen.getByRole('button', { name });
      expect(button.querySelector('.chip__dot')).toHaveAttribute('aria-hidden', 'true');
    }
  });

  it('starts silent when "Read the prompt aloud" is unchecked in Setup', () => {
    const { speech, svc } = services({ recognition: false });
    startSession(filler(10), { ...opts, audio: false }, svc);
    expect(speech.spoken).toEqual([]);
    expectToggle('Audio prompt', false);
    expect(screen.getByText(PROMPT_TEXT)).toBeVisible();
    answer('Red');
    lock();
    expect(speech.spoken).toEqual([]);
  });

  it('stops speech when the session screen is left', () => {
    const { speech, svc } = services({ recognition: false });
    startSession(filler(10), opts, svc);
    const cancels = speech.cancels;
    clickButton('End session');
    inDialog('End session');
    expect(speech.cancels).toBeGreaterThan(cancels);
  });
});

/* ---------- Degraded paths ---------- */

describe('without a voice or without support', () => {
  const opts = { modeId: 'zener', protocol: 'practice' } as const;

  it('no speech voice: Replay is disabled, a hint explains, the session still works', () => {
    const { speech, svc } = services({ voices: false, recognition: false });
    startSession(filler(10), opts, svc);
    expect(screen.getByRole('button', { name: 'Replay' })).toBeDisabled();
    expect(screen.getByText(/No speech voice is available/)).toBeVisible();
    expect(screen.getByText(PROMPT_TEXT)).toBeVisible();
    answer('Circle');
    lock();
    expect(screen.getByRole('heading', { name: /^Target: Circle\./ })).toBeVisible();

    // Voices often load late; the controls catch up.
    speech.setVoices(true);
    expect(screen.getByRole('button', { name: 'Replay' })).toBeEnabled();
    expect(screen.queryByText(/No speech voice is available/)).toBeNull();
  });

  it('no speechSynthesis: no audio option or controls; prompt shown as text', () => {
    renderApp({ hash: '#/setup/zener', targets: filler(10) });
    expect(screen.queryByRole('checkbox', { name: /Read the prompt aloud/ })).toBeNull();
    expect(screen.getByText(/can't read text aloud/)).toBeVisible();
    cleanup();

    startSession(filler(10), opts, { speech: null, recognition: null });
    expect(screen.queryByRole('group', { name: 'Audio' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Replay' })).toBeNull();
    expect(screen.getByText(PROMPT_TEXT)).toBeVisible();
    answer('Star');
    lock();
    expect(screen.getByRole('heading', { name: /^Target: Circle\./ })).toBeVisible();
  });

  it('no SpeechRecognition: the voice option is hidden everywhere', () => {
    const { svc } = services({ recognition: false });
    renderApp({ hash: '#/setup/zener', targets: filler(10), ...svc });
    expect(screen.queryByRole('checkbox', { name: /Answer by voice/ })).toBeNull();
    expect(document.body.textContent).not.toContain('speech recognition');
    cleanup();

    startSession(filler(10), opts, svc);
    expect(screen.queryByRole('button', { name: VOICE })).toBeNull();
    expect(document.body.textContent).not.toContain('speech recognition');
  });
});

/* ---------- Microphone opt-in and disclosure ---------- */

describe('voice answering opt-in', () => {
  const opts = { modeId: 'colors', level: 'Level 2', protocol: 'practice' } as const;

  it('never starts recognition (the microphone) unless the user turns it on', () => {
    const { rec, svc } = services();
    startSession(filler(10), { ...opts, voice: false }, svc);
    answer('Red');
    lock();
    clickButton('Next trial');
    expect(rec.instances).toHaveLength(0);
    expect(rec.starts).toBe(0);
  });

  it('ticking the Setup option alone requests nothing; starting the session does', () => {
    const { rec, svc } = services();
    renderApp({ hash: '#/setup/colors', targets: filler(10), ...svc });
    const box = screen.getByRole('checkbox', { name: /Answer by voice/ });
    expect(box).not.toBeChecked(); // off by default
    fireEvent.click(box);
    expect(box).toBeChecked();
    expect(rec.starts).toBe(0);
    clickButton('Start session');
    expect(rec.starts).toBe(1);
    expect(rec.listening).toBe(true);
  });

  it('the in-session toggle starts and stops listening; ending the session stops it', () => {
    const { rec, svc } = services();
    startSession(filler(10), opts, svc);
    expect(rec.starts).toBe(0);
    clickButton(VOICE);
    expectToggle('Voice answering', true);
    expect(rec.listening).toBe(true);
    clickButton(VOICE);
    expect(rec.listening).toBe(false);
    clickButton(VOICE);
    expect(rec.listening).toBe(true);
    clickButton('End session');
    inDialog('End session');
    expect(rec.listening).toBe(false);
  });

  it('discloses remote processing and offline limits next to each voice control', () => {
    const { svc } = services();
    renderApp({ hash: '#/setup/colors', targets: filler(10), ...svc });
    const box = screen.getByRole('checkbox', { name: /Answer by voice/ });
    const describedBy = box.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(describedBy)?.textContent).toContain(VOICE_DISCLOSURE);
    for (const phrase of ['remote service', 'internet connection', 'offline', 'screen is locked']) {
      expect(VOICE_DISCLOSURE).toContain(phrase);
    }
    cleanup();

    // In the session: one short line describes the toggle; the full text is under "Details".
    startSession(filler(10), opts, svc);
    const toggle = screen.getByRole('button', { name: 'Voice answering: Off' });
    expect(toggle).toHaveAccessibleDescription(VOICE_SHORT_NOTE);
    expect(VOICE_SHORT_NOTE).toBe("Uses your browser's speech service; may need internet.");
    const details = screen.getByText('Details').closest('details');
    expect(details).not.toBeNull();
    expect(details?.open).toBe(false);
    expect(details?.textContent).toContain(VOICE_DISCLOSURE);
    // The full disclosure appears only inside Details on the session screen.
    expect(screen.getByText(VOICE_DISCLOSURE).closest('details')).toBe(details);
  });

  it('a blocked microphone turns voice answering off with a message; buttons still work', () => {
    const { rec, svc } = services();
    startSession(filler(10), { ...opts, voice: true }, svc);
    rec.fail('not-allowed');
    expectToggle('Voice answering', false);
    expect(screen.getByText(/Microphone access was blocked/)).toBeVisible();
    answer('Green');
    lock();
    expect(screen.getByRole('heading', { name: /^Target: Red\./ })).toBeVisible();
  });
});

/* ---------- Voice answering flow ---------- */

describe('voice answering', () => {
  const opts = { modeId: 'colors', level: 'Level 2', protocol: 'practice', voice: true } as const;

  function start(targets = filler(10), extra: { autoEnd?: boolean } = {}) {
    const s = services(extra);
    startSession(targets, opts, s.svc);
    return s;
  }

  it('select → speak back → lock reveals', () => {
    const { speech, rec } = start([4, ...filler(9)]);
    rec.hear('Blue');
    expect(answerButton('Blue')).toHaveAttribute('aria-pressed', 'true');
    expect(speech.spoken.at(-1)).toBe('Selected: Blue.');
    expect(screen.getByRole('status')).toHaveTextContent('Selected: Blue. Say "lock" to lock it.');
    expect(heading()).toBe('Trial 1 of 10');

    rec.hear('lock');
    expect(screen.getByRole('heading', { name: /^Target: Blue\./ })).toBeVisible();
    expect(speech.spoken.at(-1)).toBe('Target: Blue. Match.');
  });

  it('changing your mind by voice replaces the selection', () => {
    const { rec } = start();
    rec.hear('red');
    rec.hear('green');
    expect(answerButton('Red')).toHaveAttribute('aria-pressed', 'false');
    expect(answerButton('Green')).toHaveAttribute('aria-pressed', 'true');
    rec.hear('green'); // repeating an answer keeps it selected (not a toggle)
    expect(answerButton('Green')).toHaveAttribute('aria-pressed', 'true');
  });

  it('"lock" with no selection is ignored and says why', () => {
    const { speech, rec } = start();
    rec.hear('lock');
    expect(heading()).toBe('Trial 1 of 10');
    expect(screen.getByRole('button', { name: 'Lock answer' })).toBeDisabled();
    expect(speech.spoken.at(-1)).toBe(NEED_SELECTION_TEXT);
    expect(screen.getByRole('status')).toHaveTextContent(/Nothing is selected yet/);
  });

  it('one utterance never selects and locks', () => {
    const { rec } = start();
    rec.hear('red lock');
    expect(answerButton('Red')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('heading', { name: /^Target:/ })).toBeNull();
    expect(heading()).toBe('Trial 1 of 10');
  });

  it('ignores misrecognized words', () => {
    const { speech, rec } = start();
    const spokenBefore = speech.spoken.length;
    for (const heard of ['bread', 'hello', 'reddish', 'red blue', 'star']) rec.hear(heard);
    for (const label of labelsOf('colors', 'six')) {
      expect(answerButton(label)).toHaveAttribute('aria-pressed', 'false');
    }
    expect(screen.getByRole('button', { name: 'Lock answer' })).toBeDisabled();
    expect(speech.spoken.length).toBe(spokenBefore);
    expect(screen.getByRole('status')).toHaveTextContent(/Didn't recognize an answer/);
  });

  it('"pass" selects Pass, and locking reveals with "Passed."', () => {
    const { speech, rec } = start([2, ...filler(9)]);
    rec.hear('pass');
    expect(answerButton('Pass')).toHaveAttribute('aria-pressed', 'true');
    expect(speech.spoken.at(-1)).toBe('Selected: Pass.');
    rec.hear('lock');
    expect(speech.spoken.at(-1)).toBe('Target: Yellow. Passed.');
  });

  it('recognizes number words in Numbers', () => {
    const s = services();
    startSession(filler(10), { modeId: 'numbers', protocol: 'blind', voice: true }, s.svc);
    s.rec.hear('seven');
    expect(answerButton('7')).toHaveAttribute('aria-pressed', 'true');
    expect(s.speech.spoken.at(-1)).toBe('Selected: 7.');
    s.rec.hear('lock');
    expect(s.speech.spoken.at(-1)).toBe(LOCKED_TEXT);
    expect(screen.getByText('Your answer: 7')).toBeVisible();
  });

  it('ignores speech after lock, while a dialog is open, and while the app is speaking', () => {
    const { speech, rec } = start(filler(10), { autoEnd: false });
    // The prompt is still playing: the app must not act on (or hear) itself.
    rec.hear('red');
    expect(answerButton('Red')).toHaveAttribute('aria-pressed', 'false');
    speech.finishSpeaking();

    clickButton('End session');
    rec.hear('red');
    inDialog('Keep going');
    expect(answerButton('Red')).toHaveAttribute('aria-pressed', 'false');

    rec.hear('red');
    expect(answerButton('Red')).toHaveAttribute('aria-pressed', 'true');
    speech.finishSpeaking();
    rec.hear('lock');
    speech.finishSpeaking();
    const spoken = speech.spoken.length;
    rec.hear('blue');
    rec.hear('lock');
    expect(screen.getByRole('heading', { name: /^Target: Red\./ })).toBeVisible();
    expect(speech.spoken.length).toBe(spoken);
  });

  it('touch controls stay available while voice answering is on', () => {
    const { rec } = start();
    expect(rec.listening).toBe(true);
    answer('Orange');
    setConfidence(2);
    lock();
    expect(screen.getByRole('heading', { name: /^Target: Red\./ })).toBeVisible();
  });
});
