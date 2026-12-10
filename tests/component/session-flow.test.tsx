import { act, fireEvent, screen, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import {
  answer,
  clickButton,
  endEarly,
  inDialog,
  lock,
  nth,
  openProgress,
  renderApp,
  setConfidence,
  startSession,
} from '../support/app';

const PLANNED = 10;
const fill = (k: number) => Array.from({ length: PLANNED }, () => k);
const COLORS_L1 = { modeId: 'colors', level: 'Level 1', protocol: 'practice' } as const;
const BLIND_L1 = { ...COLORS_L1, protocol: 'blind' } as const;

const heading1 = () => screen.getByRole('heading', { level: 1 });
const answerGroup = () => screen.queryByRole('group', { name: /^Your answer/ });

/** Waits for the async popstate that history.back() dispatches in jsdom. */
async function goBack() {
  await act(async () => {
    window.history.back();
    await new Promise((r) => setTimeout(r, 20));
  });
}

describe('practice reveal', () => {
  it('reveals nothing before lock, then the target and outcome after lock', () => {
    startSession([0, 2, ...fill(0)], COLORS_L1); // trial 1 target Red, trial 2 Blue
    expect(heading1()).toHaveTextContent('Trial 1 of 10');
    expect(screen.queryByText(/^Target:/)).toBeNull();
    expect(screen.queryByText(/^(Match|No match|Passed)$/)).toBeNull();

    answer('Red');
    expect(screen.queryByText(/^Target:/)).toBeNull();
    lock();

    expect(screen.getByRole('heading', { name: /^Target: Red\./ })).toBeInTheDocument();
    expect(screen.getByText('Match')).toBeInTheDocument();
    expect(screen.getByText('Your answer: Red')).toBeInTheDocument();
    // A locked answer cannot be changed: the answer controls are gone.
    expect(answerGroup()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Lock answer' })).toBeNull();

    clickButton('Next trial');
    expect(heading1()).toHaveTextContent('Trial 2 of 10');
    expect(screen.queryByText(/^Target:/)).toBeNull();
    answer('Red');
    lock();
    expect(screen.getByRole('heading', { name: /^Target: Blue\./ })).toBeInTheDocument();
    expect(screen.getByText('No match')).toBeInTheDocument();
  });

  it('a Pass reveals the target with outcome "Passed", not "No match"', () => {
    startSession(fill(1), COLORS_L1);
    answer('Pass');
    lock();
    expect(screen.getByRole('heading', { name: /^Target: Yellow\./ })).toBeInTheDocument();
    expect(screen.getByText('Passed')).toBeInTheDocument();
    expect(screen.queryByText('No match')).toBeNull();
  });

  it('Lock is disabled until an answer or Pass is selected', () => {
    startSession(fill(0), COLORS_L1);
    expect(screen.getByRole('button', { name: 'Lock answer' })).toBeDisabled();
    answer('Blue');
    expect(screen.getByRole('button', { name: 'Lock answer' })).toBeEnabled();
    answer('Blue'); // toggles off
    expect(screen.getByRole('button', { name: 'Lock answer' })).toBeDisabled();
  });

  it('shows the selection state with aria-pressed and keeps the optional confidence', () => {
    startSession(fill(0), COLORS_L1);
    answer('Yellow');
    const group = answerGroup();
    expect(group).not.toBeNull();
    if (group === null) return;
    expect(within(group).getByRole('button', { name: 'Yellow' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(group).getByRole('button', { name: 'Red' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    setConfidence(5);
    expect(screen.getByRole('button', { name: 'Confidence 5' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it.each([
    ['Colors L1', { modeId: 'colors', level: 'Level 1' }, ['Red', 'Yellow', 'Blue']],
    ['Zener', { modeId: 'zener' }, ['Circle', 'Cross', 'Wavy lines', 'Square', 'Star']],
    ['Numbers', { modeId: 'numbers' }, ['0', '7', '9']],
  ] as const)(
    'a selected answer in %s is named by its label alone (check mark hidden)',
    (_name, mode, labels) => {
      startSession(fill(0), { ...mode, protocol: 'practice' });
      for (const label of [...labels, 'Pass']) {
        answer(label);
        const group = answerGroup();
        if (group === null) throw new Error('No answer group');
        const pressed = within(group)
          .getAllByRole('button')
          .filter((b) => b.getAttribute('aria-pressed') === 'true');
        expect(pressed).toHaveLength(1);
        expect(pressed[0]).toHaveAccessibleName(label);
        // The mark is still shown, just not announced.
        expect(pressed[0]?.textContent).toContain('✓');
        const mark = pressed[0]?.querySelector('.answer__check');
        expect(mark?.textContent).toContain('✓');
        expect(mark).toHaveAttribute('aria-hidden', 'true');
      }
    },
  );

  it('completes a 10-trial block and shows results with the trial review', () => {
    startSession(fill(0), COLORS_L1);
    for (let i = 0; i < PLANNED; i += 1) {
      answer(i < 4 ? 'Red' : i < 8 ? 'Blue' : 'Pass');
      lock();
      clickButton(i === PLANNED - 1 ? 'See results' : 'Next trial');
    }
    expect(heading1()).toHaveTextContent('Results');
    expect(screen.getByTestId('matches')).toHaveTextContent('4');
    expect(screen.getByTestId('non-matches')).toHaveTextContent('4');
    expect(screen.getByTestId('passes')).toHaveTextContent('2');
    expect(screen.getByTestId('hit-rate')).toHaveTextContent('50%');
    expect(screen.getByText('Complete')).toBeInTheDocument();
    const review = screen.getByRole('region', { name: 'Trial by trial' });
    expect(within(review).getAllByRole('row')).toHaveLength(1 + PLANNED);
  });
});

describe('Pass and confidence', () => {
  const confidenceButtons = () =>
    [1, 2, 3, 4, 5].map((c) => screen.getByRole('button', { name: `Confidence ${String(c)}` }));

  it('selecting Pass disables the confidence picker and records no confidence', () => {
    startSession(fill(0), COLORS_L1);
    for (const b of confidenceButtons()) expect(b).toHaveAttribute('aria-disabled', 'false');

    answer('Red');
    setConfidence(4);
    answer('Pass');
    for (const b of confidenceButtons()) {
      expect(b).toHaveAttribute('aria-disabled', 'true');
      expect(b).toHaveAttribute('aria-pressed', 'false');
      expect(b).toBeVisible();
    }
    expect(screen.getByRole('group', { name: /^Confidence/ })).toHaveAccessibleDescription(
      "Confidence isn't recorded for a Pass.",
    );
    setConfidence(3); // ignored while Pass is selected
    for (const b of confidenceButtons()) expect(b).toHaveAttribute('aria-pressed', 'false');

    lock();
    endEarly();
    const row = within(screen.getByRole('region', { name: 'Trial by trial' }))
      .getAllByRole('row')
      .slice(1)
      .map((r) => [...r.querySelectorAll('th,td')].map((c) => c.textContent));
    // "–" on screen, "None" for screen readers.
    expect(row).toEqual([['1', 'Red', 'Pass', '–None', 'Passed']]);
  });

  it('switching from Pass back to an answer re-enables the picker', () => {
    startSession(fill(0), COLORS_L1);
    answer('Pass');
    answer('Blue');
    for (const b of confidenceButtons()) expect(b).toHaveAttribute('aria-disabled', 'false');
    expect(screen.queryByText("Confidence isn't recorded for a Pass.")).toBeNull();
    setConfidence(2);
    expect(screen.getByRole('button', { name: 'Confidence 2' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    lock();
    endEarly();
    const cells = within(screen.getByRole('region', { name: 'Trial by trial' }))
      .getAllByRole('row')
      .slice(1)
      .map((r) => [...r.querySelectorAll('th,td')].map((c) => c.textContent));
    expect(cells).toEqual([['1', 'Red', 'Blue', '2', 'No match']]);
  });
});

describe('blind evaluation reveal timing', () => {
  it('shows only "Answer locked" after each lock and reveals everything at the block end', () => {
    startSession([0, 1, 2, 0, 1, 2, 0, 1, 2, 0], BLIND_L1);
    for (let i = 0; i < PLANNED; i += 1) {
      answer('Red');
      lock();
      expect(screen.queryByText(/^Target:/)).toBeNull();
      expect(screen.queryByText(/^(Match|No match)$/)).toBeNull();
      if (i < PLANNED - 1) {
        expect(screen.getByRole('heading', { name: /^Answer locked\./ })).toBeInTheDocument();
        expect(screen.getByText('Your answer: Red')).toBeInTheDocument();
        clickButton('Next trial');
      }
    }
    expect(screen.getByRole('heading', { name: /^Block complete\./ })).toBeInTheDocument();
    clickButton('See results');

    expect(heading1()).toHaveTextContent('Results');
    expect(screen.getByTestId('matches')).toHaveTextContent('4');
    expect(screen.getByTestId('non-matches')).toHaveTextContent('6');
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows).toHaveLength(PLANNED);
    expect(rows[1]).toHaveTextContent('Yellow');
    expect(rows[2]).toHaveTextContent('Blue');
  });
});

describe('ending early and leaving', () => {
  it('End session asks for confirmation; Keep going returns to the same trial', () => {
    startSession(fill(0), COLORS_L1);
    answer('Red');
    clickButton('End session');
    const dialog = screen.getByRole('alertdialog', { name: 'End this session?' });
    expect(within(dialog).getByRole('button', { name: 'Keep going' })).toHaveFocus();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep going' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(heading1()).toHaveTextContent('Trial 1 of 10');
    expect(screen.getByRole('button', { name: 'Lock answer' })).toBeEnabled();
  });

  it('Escape cancels the confirmation', () => {
    startSession(fill(0), COLORS_L1);
    clickButton('End session');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('confirming keeps only locked trials as an Incomplete block', () => {
    startSession(fill(2), COLORS_L1);
    answer('Blue');
    lock();
    clickButton('Next trial');
    answer('Red');
    lock();
    clickButton('Next trial');
    answer('Yellow'); // selected but never locked: must not be scored
    clickButton('End session');
    expect(screen.getByRole('alertdialog')).toHaveTextContent('2 locked answers');
    inDialog('End session');

    expect(heading1()).toHaveTextContent('Results');
    expect(screen.getByText(/^Incomplete/)).toHaveTextContent('ended after 2 of 10 planned trials');
    expect(screen.getByTestId('planned')).toHaveTextContent('10');
    expect(screen.getByTestId('answered')).toHaveTextContent('2');
    expect(screen.getByTestId('matches')).toHaveTextContent('1');
    expect(screen.getAllByRole('row').slice(1)).toHaveLength(2);
  });

  it('an early-ended blind block reveals its locked trials', () => {
    startSession(fill(1), BLIND_L1);
    answer('Yellow');
    lock();
    clickButton('Next trial');
    endEarly();
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('Yellow');
    expect(rows[0]).toHaveTextContent('Match');
  });

  it('browser Back during a session asks before leaving', async () => {
    startSession(fill(0), COLORS_L1);
    answer('Red');
    lock();
    clickButton('Next trial');

    await goBack();
    expect(screen.getByRole('alertdialog', { name: 'End this session?' })).toBeInTheDocument();
    expect(heading1()).toHaveTextContent('Trial 2 of 10');
    inDialog('Keep going');
    expect(window.location.hash).toBe('#/session');

    await goBack();
    inDialog('End session');
    expect(heading1()).toHaveTextContent('Results');
    expect(screen.getByText(/^Incomplete/)).toBeInTheDocument();
  });

  it('does not ask before leaving once the block is complete', async () => {
    startSession(fill(0), { ...COLORS_L1 });
    for (let i = 0; i < PLANNED; i += 1) {
      answer('Pass');
      lock();
      if (i < PLANNED - 1) clickButton('Next trial');
    }
    await goBack();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('the header has no navigation links during an in-progress session', () => {
    startSession(fill(0), COLORS_L1);
    const banner = screen.getByRole('banner');
    expect(within(banner).queryAllByRole('link')).toHaveLength(0);
  });
});

describe('setup', () => {
  it('shows the target pool and baseline for every level, with no level gated', () => {
    renderApp({ hash: '#/setup/colors' });
    const expectations: [RegExp, string[], string][] = [
      [/^Level 1/, ['Red', 'Yellow', 'Blue'], '33.3% (1 in 3)'],
      [/^Level 2/, ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple'], '16.7% (1 in 6)'],
      [
        /^Level 3/,
        ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Cyan', 'Magenta'],
        '12.5% (1 in 8)',
      ],
    ];
    for (const [level, labels, baseline] of expectations) {
      const radio = screen.getByRole('radio', { name: level });
      expect(radio).toBeEnabled();
      fireEvent.click(radio);
      const pool = screen.getByRole('region', { name: 'Target pool' });
      const items = within(pool)
        .getAllByRole('listitem')
        .map((li) => li.textContent);
      expect(items).toEqual(labels);
      expect(pool).toHaveTextContent(baseline);
    }
  });

  it.each([
    ['zener', ['Circle', 'Cross', 'Wavy lines', 'Square', 'Star'], '20% (1 in 5)'],
    ['numbers', ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'], '10% (1 in 10)'],
  ])('%s shows its pool and baseline', (modeId, labels, baseline) => {
    renderApp({ hash: `#/setup/${modeId}` });
    expect(screen.queryByRole('group', { name: 'Level' })).toBeNull();
    const pool = screen.getByRole('region', { name: 'Target pool' });
    expect(
      within(pool)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(labels);
    expect(pool).toHaveTextContent(baseline);
  });

  it('defaults to 20 trials and Practice', () => {
    renderApp({ hash: '#/setup/colors' });
    expect(screen.getByRole('radio', { name: '20' })).toBeChecked();
    expect(screen.getByRole('radio', { name: /^Practice/ })).toBeChecked();
  });

  it('switching mode in setup changes the pool', () => {
    renderApp({ hash: '#/setup/colors' });
    fireEvent.click(screen.getByRole('radio', { name: 'Zener' }));
    expect(screen.getByRole('region', { name: 'Target pool' })).toHaveTextContent('Wavy lines');
  });

  it('remembers the last choices as defaults for the next setup', () => {
    startSession(fill(0), { modeId: 'colors', level: 'Level 3', protocol: 'blind', trials: 50 });
    endEarly();
    clickButton('New session');
    expect(screen.getByRole('radio', { name: /^Level 3/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /^Blind evaluation/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: '50' })).toBeChecked();
  });

  it('fails closed without a secure random source', () => {
    renderApp({ rng: null, hash: '#/setup/colors' });
    expect(screen.getByRole('alert')).toHaveTextContent('no secure random number source');
    expect(screen.getByRole('button', { name: 'Start session' })).toBeDisabled();
  });

  it('starts the chosen session with the chance baseline shown', () => {
    startSession(fill(0), { modeId: 'numbers', protocol: 'practice' });
    expect(screen.getByText(/Chance baseline 10% \(1 in 10\)/)).toBeInTheDocument();
    const group = answerGroup();
    expect(group).not.toBeNull();
    if (group === null) return;
    expect(within(group).getAllByRole('button')).toHaveLength(11); // 0–9 + Pass
  });
});

describe('home and progress', () => {
  it('home has the three modes as primary actions and a Progress entry', () => {
    renderApp();
    const nav = screen.getByRole('navigation', { name: 'Modes' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual([
      expect.stringContaining('Colors'),
      expect.stringContaining('Zener'),
      expect.stringContaining('Numbers'),
    ]);
    expect(within(nav).queryByText(/Shapes/)).toBeNull();
    fireEvent.click(nth(links, 1));
    expect(screen.getByRole('radio', { name: 'Zener' })).toBeChecked();
  });

  it('the Numbers card previews the full 0–9 range with an accessible label', () => {
    renderApp();
    const preview = screen.getByRole('img', { name: 'Digits 0 to 9' });
    expect(preview).toHaveTextContent(/^012…9$/);
    const numbers = screen.getByRole('link', { name: /Numbers/ });
    expect(numbers).toContainElement(preview);
  });

  it('progress lists sessions grouped by pool, never combining pools', () => {
    startSession(fill(0), COLORS_L1);
    endEarly();
    clickButton('New session');
    fireEvent.click(screen.getByRole('radio', { name: /^Level 2/ }));
    fireEvent.click(screen.getByRole('radio', { name: '10' }));
    clickButton('Start session');
    answer('Red');
    lock();
    clickButton('Next trial');
    endEarly();

    openProgress();
    expect(heading1()).toHaveTextContent('Progress');
    const groups = screen
      .getAllByRole('region')
      .filter((r) => r.classList.contains('history-group'));
    expect(groups.map((g) => within(g).getByRole('heading').textContent)).toEqual([
      'Colors · Level 1 — Primary colors',
      'Colors · Level 2 — Six colors',
    ]);
    expect(groups[1]).toHaveTextContent('1 match / 1 answered (100%)');
    expect(groups[0]).toHaveTextContent('Hit rate unavailable');

    fireEvent.click(within(nth(groups, 1)).getByRole('link'));
    expect(heading1()).toHaveTextContent('Results');
  });

  it('progress shows an empty state and says where data is kept', () => {
    renderApp({ hash: '#/progress' });
    expect(screen.getByText(/No sessions yet/)).toBeInTheDocument();
    expect(screen.getByText(/stored only in this browser on this device/)).toBeInTheDocument();
    expect(screen.queryByText(/isn't saved yet/)).toBeNull();
  });

  it('unknown session and missing active session show a safe message', () => {
    renderApp({ hash: '#/results/nope' });
    expect(screen.getByText(/That session isn't available/)).toBeInTheDocument();
  });

  it('sets a document title per screen without target information', () => {
    renderApp();
    expect(document.title).toBe('MindSightQuest');
    openProgress();
    expect(document.title).toBe('Progress — MindSightQuest');
  });
});
