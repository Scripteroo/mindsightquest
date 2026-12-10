import { describe, expect, it } from 'vitest';
import type { Choice, Confidence, LockedTrial } from '../../../src/session/types';
import {
  MIN_DISTINCT_RATINGS,
  MIN_RATED_ANSWERS,
  confidenceSummary,
} from '../../../src/scoring/confidence';

const A = (targetId: string): Choice => ({ kind: 'answer', targetId });
const PASS: Choice = { kind: 'pass' };

function trial(
  targetId: string,
  choice: Choice,
  confidence: Confidence | null,
  index = 0,
): LockedTrial {
  return { index, targetId, choice, confidence, lockedAt: '2026-01-01T00:00:00.000Z' };
}

const hit = (c: Confidence | null) => trial('red', A('red'), c);
const miss = (c: Confidence | null) => trial('red', A('blue'), c);

describe('confidenceSummary', () => {
  it('uses the documented thresholds', () => {
    expect(MIN_RATED_ANSWERS).toBe(10);
    expect(MIN_DISTINCT_RATINGS).toBe(2);
  });

  it('is unavailable with fewer than 10 rated answers', () => {
    const t = [
      ...Array.from({ length: 5 }, () => hit(5)),
      ...Array.from({ length: 4 }, () => miss(1)),
    ];
    expect(confidenceSummary(t)).toEqual({
      available: false,
      reason: 'too-few-rated-answers',
      ratedAnswers: 9,
    });
  });

  it('excludes passes and unrated answers from the count', () => {
    const t = [
      ...Array.from({ length: 9 }, () => hit(3)),
      trial('red', PASS, 5),
      hit(null),
      miss(null),
    ];
    const s = confidenceSummary(t);
    expect(s.available).toBe(false);
    expect(s.ratedAnswers).toBe(9);
  });

  it('is unavailable when only one rating is used', () => {
    const t = Array.from({ length: 12 }, () => hit(4));
    expect(confidenceSummary(t)).toEqual({
      available: false,
      reason: 'too-few-distinct-ratings',
      ratedAnswers: 12,
    });
  });

  it('reports per-rating hit rate with n, ascending by rating', () => {
    const t = [
      hit(5),
      hit(5),
      hit(5),
      miss(5),
      hit(1),
      miss(1),
      miss(1),
      miss(1),
      hit(3),
      miss(3),
      trial('red', PASS, 2),
    ];
    const s = confidenceSummary(t);
    expect(s).toEqual({
      available: true,
      ratedAnswers: 10,
      buckets: [
        { rating: 1, answered: 4, matches: 1, hitRate: 0.25 },
        { rating: 3, answered: 2, matches: 1, hitRate: 0.5 },
        { rating: 5, answered: 4, matches: 3, hitRate: 0.75 },
      ],
    });
  });
});
