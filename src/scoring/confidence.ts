import { outcomeOf } from '../session/engine';
import type { Confidence, LockedTrial } from '../session/types';

/** Minimum answered trials carrying a confidence rating before the summary is shown. */
export const MIN_RATED_ANSWERS = 10;
/** Minimum number of distinct ratings used before a comparison is meaningful. */
export const MIN_DISTINCT_RATINGS = 2;

export interface ConfidenceBucket {
  readonly rating: Confidence;
  readonly answered: number;
  readonly matches: number;
  readonly hitRate: number;
}

export type ConfidenceSummary =
  | {
      readonly available: false;
      readonly reason: 'too-few-rated-answers' | 'too-few-distinct-ratings';
      readonly ratedAnswers: number;
    }
  | {
      readonly available: true;
      readonly ratedAnswers: number;
      /** One bucket per rating actually used, ascending by rating. */
      readonly buckets: readonly ConfidenceBucket[];
    };

/**
 * Optional confidence-versus-accuracy summary. Uses answered trials with a rating only
 * (passes and unrated trials are excluded). Confidence never affects scoring.
 */
export function confidenceSummary(trials: readonly LockedTrial[]): ConfidenceSummary {
  const counts = new Map<Confidence, { answered: number; matches: number }>();
  let ratedAnswers = 0;
  for (const trial of trials) {
    if (trial.confidence === null) continue;
    const outcome = outcomeOf(trial.choice, trial.targetId);
    if (outcome === 'pass') continue;
    ratedAnswers += 1;
    const bucket = counts.get(trial.confidence) ?? { answered: 0, matches: 0 };
    bucket.answered += 1;
    if (outcome === 'match') bucket.matches += 1;
    counts.set(trial.confidence, bucket);
  }
  if (ratedAnswers < MIN_RATED_ANSWERS) {
    return { available: false, reason: 'too-few-rated-answers', ratedAnswers };
  }
  if (counts.size < MIN_DISTINCT_RATINGS) {
    return { available: false, reason: 'too-few-distinct-ratings', ratedAnswers };
  }
  const buckets = [...counts.entries()]
    .sort(([a], [b]) => a - b)
    .map(([rating, { answered, matches }]) => ({
      rating,
      answered,
      matches,
      hitRate: matches / answered,
    }));
  return { available: true, ratedAnswers, buckets };
}
