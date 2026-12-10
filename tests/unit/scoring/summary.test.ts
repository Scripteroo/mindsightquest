import { describe, expect, it } from 'vitest';
import type { PoolSnapshot } from '../../../src/modes/types';
import type { Choice, LockedTrial, SessionStatus } from '../../../src/session/types';
import { summarize } from '../../../src/scoring/summary';
import { wilsonInterval } from '../../../src/scoring/wilson';
import { COLORS_EIGHT, COLORS_PRIMARY, COLORS_SIX, NUMBERS, ZENER } from '../../support/pools';

const A = (targetId: string): Choice => ({ kind: 'answer', targetId });
const PASS: Choice = { kind: 'pass' };

function trials(spec: readonly (readonly [target: string, choice: Choice])[]): LockedTrial[] {
  return spec.map(([targetId, choice], index) => ({
    index,
    targetId,
    choice,
    confidence: null,
    lockedAt: '2026-01-01T00:00:00.000Z',
  }));
}

const record = (
  t: LockedTrial[],
  opts: { pool?: PoolSnapshot; planned?: number; status?: SessionStatus } = {},
) => ({
  pool: opts.pool ?? COLORS_PRIMARY,
  plannedTrials: opts.planned ?? t.length,
  status: opts.status ?? ('complete' as const),
  trials: t,
});

describe('summarize', () => {
  it('counts matches, non-matches and passes; hit rate uses answered trials only', () => {
    const s = summarize(
      record(
        trials([
          ['red', A('red')],
          ['red', A('blue')],
          ['blue', PASS],
          ['yellow', A('yellow')],
          ['yellow', PASS],
          ['blue', A('red')],
        ]),
      ),
    );
    expect(s).toMatchObject({
      plannedTrials: 6,
      lockedTrials: 6,
      answered: 4,
      matches: 2,
      nonMatches: 2,
      passes: 2,
      hitRate: 0.5,
    });
    expect(s.interval).toEqual(wilsonInterval(2, 4));
  });

  it('never counts a pass as a non-match', () => {
    const s = summarize(
      record(
        trials([
          ['red', PASS],
          ['red', PASS],
          ['red', A('red')],
        ]),
      ),
    );
    expect(s).toMatchObject({ matches: 1, nonMatches: 0, passes: 2, answered: 1, hitRate: 1 });
  });

  it('reports the hit rate as unavailable (null), not zero, when every trial is passed', () => {
    const s = summarize(
      record(
        trials([
          ['red', PASS],
          ['blue', PASS],
          ['yellow', PASS],
        ]),
      ),
    );
    expect(s.hitRate).toBeNull();
    expect(s.interval).toBeNull();
    expect(s.passes).toBe(3);
    expect(s.answered).toBe(0);
  });

  it('reports the hit rate as unavailable for an empty incomplete session', () => {
    const s = summarize(record([], { planned: 20, status: 'incomplete' }));
    expect(s).toMatchObject({
      status: 'incomplete',
      plannedTrials: 20,
      lockedTrials: 0,
      hitRate: null,
      interval: null,
    });
  });

  it('keeps planned and locked counts separate for incomplete sessions', () => {
    const t = trials(Array.from({ length: 7 }, () => ['red', A('red')] as const));
    const s = summarize(record(t, { planned: 20, status: 'incomplete' }));
    expect(s).toMatchObject({
      status: 'incomplete',
      plannedTrials: 20,
      lockedTrials: 7,
      answered: 7,
    });
  });

  it.each([
    ['Colors L1', COLORS_PRIMARY, 1 / 3],
    ['Colors L2', COLORS_SIX, 1 / 6],
    ['Colors L3', COLORS_EIGHT, 1 / 8],
    ['Zener', ZENER, 1 / 5],
    ['Numbers', NUMBERS, 1 / 10],
  ])('%s baseline is %f', (_name, pool, baseline) => {
    const s = summarize(record([], { pool, planned: 10, status: 'incomplete' }));
    expect(s.baseline).toBe(baseline);
    expect(s.poolSize).toBe(pool.targets.length);
  });
});
