import { render, screen, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { poolFor } from '../../src/modes/registry';
import type { PoolSnapshot } from '../../src/modes/types';
import type { StoredSession } from '../../src/persistence/schema';
import { wilsonInterval } from '../../src/scoring/wilson';
import type { Choice, Confidence, LockedTrial } from '../../src/session/types';
import { Results } from '../../src/ui/screens/Results';

const POOL = poolFor('colors', 'primary');

function trial(
  index: number,
  targetId: string,
  choice: string,
  confidence: Confidence | null = null,
): LockedTrial {
  const c: Choice = choice === 'pass' ? { kind: 'pass' } : { kind: 'answer', targetId: choice };
  return { index, targetId, choice: c, confidence, lockedAt: '2026-01-01T00:00:00.000Z' };
}

function record(trials: LockedTrial[], overrides: Partial<StoredSession> = {}): StoredSession {
  const pool: PoolSnapshot = overrides.pool ?? POOL;
  return {
    id: 'r1',
    pool,
    baseline: 1 / pool.targets.length,
    protocol: 'practice',
    plannedTrials: trials.length,
    status: 'complete',
    startedAt: '2026-01-01T00:00:00.000Z',
    endedAt: '2026-01-01T00:10:00.000Z',
    trials,
    schemaVersion: 1,
    appVersion: 'test',
    notes: '',
    ...overrides,
  };
}

const noop = () => undefined;
const show = (r: StoredSession) =>
  render(
    <Results
      record={r}
      storage={{ saved: true }}
      writable
      flash={null}
      navigate={noop}
      onNewSession={noop}
      onSaveNotes={() => ({ ok: true })}
      onDelete={noop}
    />,
  );
const value = (id: string) => screen.getByTestId(id).textContent;

/** A cell's text as shown on screen (without the words added for screen readers). */
const shown = (cell: Element) => {
  const copy = cell.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll('.visually-hidden')) hidden.remove();
  return copy.textContent;
};

describe('Results', () => {
  it('shows raw counts, hit rate over answered trials, baseline and the Wilson interval', () => {
    // 7 matches, 13 non-matches, 5 passes → 7/20 answered.
    const trials = [
      ...Array.from({ length: 7 }, (_, i) => trial(i, 'red', 'red')),
      ...Array.from({ length: 13 }, (_, i) => trial(7 + i, 'red', 'blue')),
      ...Array.from({ length: 5 }, (_, i) => trial(20 + i, 'red', 'pass')),
    ];
    show(record(trials));
    expect(value('planned')).toBe('25');
    expect(value('answered')).toBe('20');
    expect(value('matches')).toBe('7');
    expect(value('non-matches')).toBe('13');
    expect(value('passes')).toBe('5');
    expect(value('hit-rate')).toBe('35%');
    expect(value('baseline')).toBe('33.3% (1 in 3)');
    // Reference: Wilson 95% for 7/20 = [0.181192, 0.567146].
    expect(wilsonInterval(7, 20)?.lower).toBeCloseTo(0.181192, 6);
    expect(value('interval')).toBe('18.1% – 56.7%');
    expect(screen.getByText('7 matches out of 20 answered')).toBeInTheDocument();
    expect(screen.getByText(/Short blocks vary a lot by chance/)).toBeInTheDocument();
  });

  it('shows the hit rate and interval as unavailable when every trial was passed', () => {
    show(record(Array.from({ length: 10 }, (_, i) => trial(i, 'blue', 'pass'))));
    expect(value('hit-rate')).toBe('Unavailable');
    expect(value('interval')).toBe('Unavailable');
    expect(value('answered')).toBe('0');
    expect(value('passes')).toBe('10');
    expect(value('non-matches')).toBe('0');
    expect(screen.queryByText('0%')).toBeNull();
    expect(screen.getByText(/Passes are not counted as misses/)).toBeInTheDocument();
  });

  it.each([
    ['colors', 'primary', '33.3% (1 in 3)'],
    ['colors', 'six', '16.7% (1 in 6)'],
    ['colors', 'eight', '12.5% (1 in 8)'],
    ['zener', null, '20% (1 in 5)'],
    ['numbers', null, '10% (1 in 10)'],
  ])('shows the %s/%s chance baseline from the stored pool', (modeId, levelId, expected) => {
    const pool = poolFor(modeId, levelId);
    const id = pool.targets[0]?.id ?? '';
    show(record([trial(0, id, id)], { pool }));
    expect(value('baseline')).toBe(expected);
  });

  it('uses the stored snapshot, so a legacy 4-color pool keeps its own 25% baseline', () => {
    const legacy: PoolSnapshot = {
      modeId: 'legacy-colors',
      levelId: null,
      targets: ['Red', 'Yellow', 'Green', 'Blue'].map((l) => ({ id: l.toLowerCase(), label: l })),
    };
    show(record([trial(0, 'green', 'green')], { pool: legacy }));
    expect(value('baseline')).toBe('25% (1 in 4)');
    expect(screen.getByRole('region', { name: 'Trial by trial' })).toHaveTextContent('Green');
  });

  it('labels an incomplete block and shows how far it got', () => {
    show(
      record([trial(0, 'red', 'red'), trial(1, 'red', 'pass')], {
        status: 'incomplete',
        plannedTrials: 20,
      }),
    );
    expect(screen.getByText(/^Incomplete/)).toHaveTextContent(
      'Incomplete — ended after 2 of 20 planned trials',
    );
    expect(value('planned')).toBe('20');
  });

  it('shows the trial-by-trial review with target, answer, confidence and outcome', () => {
    show(
      record([trial(0, 'red', 'red', 5), trial(1, 'yellow', 'blue'), trial(2, 'blue', 'pass', 2)]),
    );
    const rows = within(screen.getByRole('region', { name: 'Trial by trial' }))
      .getAllByRole('row')
      .slice(1)
      .map((r) => [...r.querySelectorAll('th,td')].map(shown));
    expect(rows).toEqual([
      ['1', 'Red', 'Red', '5', 'Match'],
      ['2', 'Yellow', 'Blue', '–', 'No match'],
      ['3', 'Blue', 'Pass', '2', 'Passed'],
    ]);
    // Screen readers hear words, not symbols: "Trial", "Confidence" and "None".
    const table = screen.getByRole('table', { name: 'Trial by trial' });
    const headers = within(table).getAllByRole('columnheader');
    expect(headers.map((h) => h.textContent)).toEqual([
      '#Trial',
      'Target',
      'Answer',
      'Conf.Confidence',
      'Outcome',
    ]);
    for (const h of headers) {
      for (const short of h.querySelectorAll('[aria-hidden="true"]')) {
        expect(short.nextElementSibling).toHaveClass('visually-hidden');
      }
    }
    expect(within(table).getByText('None')).toHaveClass('visually-hidden');
  });

  it('shows the confidence summary only with enough rated answers', () => {
    const few = Array.from({ length: 9 }, (_, i) => trial(i, 'red', 'red', i % 2 ? 1 : 5));
    const { unmount } = show(record(few));
    const section = screen.getByRole('region', { name: 'Confidence and matches' });
    expect(within(section).queryByRole('table')).toBeNull();
    expect(section).toHaveTextContent('at least 10 rated answers');
    unmount();

    const enough = [
      ...Array.from({ length: 6 }, (_, i) => trial(i, 'red', 'red', 5)),
      ...Array.from({ length: 4 }, (_, i) => trial(6 + i, 'red', 'blue', 1)),
      trial(10, 'red', 'pass', 3), // passes are excluded
    ];
    show(record(enough));
    const table = within(screen.getByRole('region', { name: 'Confidence and matches' })).getByRole(
      'table',
    );
    const rows = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((r) => [...r.querySelectorAll('th,td')].map((c) => c.textContent));
    expect(rows).toEqual([
      ['1', '4', '0', '0%'],
      ['5', '6', '6', '100%'],
    ]);
  });
});
