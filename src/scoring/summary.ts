import { chanceBaseline } from '../modes/baseline';
import { outcomeOf } from '../session/engine';
import type { SessionRecord, SessionStatus } from '../session/types';
import { wilsonInterval, type Interval } from './wilson';

export type SummaryInput = Pick<SessionRecord, 'pool' | 'plannedTrials' | 'status' | 'trials'>;

export interface SessionSummary {
  readonly status: SessionStatus;
  readonly plannedTrials: number;
  /** Locked trials (answers + passes). */
  readonly lockedTrials: number;
  /** Locked trials with an answer (passes excluded). The hit-rate denominator. */
  readonly answered: number;
  readonly matches: number;
  readonly nonMatches: number;
  readonly passes: number;
  /** matches / answered, or null ("unavailable") when nothing was answered. */
  readonly hitRate: number | null;
  /** 95% Wilson score interval for the hit rate, or null when nothing was answered. */
  readonly interval: Interval | null;
  /** Chance baseline for this session's pool (1 / pool size). */
  readonly baseline: number;
  readonly poolSize: number;
}

/**
 * Raw outcome summary for one session. Passes are counted separately and never treated as
 * non-matches. Unlocked trials are never part of a record, so they are never scored.
 */
export function summarize(record: SummaryInput): SessionSummary {
  let matches = 0;
  let nonMatches = 0;
  let passes = 0;
  for (const trial of record.trials) {
    switch (outcomeOf(trial.choice, trial.targetId)) {
      case 'match':
        matches += 1;
        break;
      case 'non-match':
        nonMatches += 1;
        break;
      case 'pass':
        passes += 1;
        break;
    }
  }
  const answered = matches + nonMatches;
  const poolSize = record.pool.targets.length;
  return {
    status: record.status,
    plannedTrials: record.plannedTrials,
    lockedTrials: record.trials.length,
    answered,
    matches,
    nonMatches,
    passes,
    hitRate: answered === 0 ? null : matches / answered,
    interval: wilsonInterval(matches, answered),
    baseline: chanceBaseline(poolSize),
    poolSize,
  };
}
