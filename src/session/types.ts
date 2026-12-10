import type { PoolSnapshot, TargetDef } from '../modes/types';

export type Protocol = 'practice' | 'blind';

export type Confidence = 1 | 2 | 3 | 4 | 5;

/** What the user locked in: an answer from the pool, or an explicit Pass. */
export type Choice =
  { readonly kind: 'answer'; readonly targetId: string } | { readonly kind: 'pass' };

export type Outcome = 'match' | 'non-match' | 'pass';

/** A trial whose response has been locked. Only locked trials are ever recorded or stored. */
export interface LockedTrial {
  /** Zero-based trial number within the block. */
  readonly index: number;
  readonly targetId: string;
  readonly choice: Choice;
  readonly confidence: Confidence | null;
  /** ISO-8601 timestamp of the lock. */
  readonly lockedAt: string;
}

export interface SessionConfig {
  readonly pool: PoolSnapshot;
  readonly protocol: Protocol;
  readonly plannedTrials: number;
}

export type SessionStatus = 'in-progress' | 'complete' | 'incomplete';

/**
 * Serializable session snapshot. While a session is in progress (`checkpoint()`), it contains
 * locked trials only, so the current unlocked trial's target is never part of it.
 */
export interface SessionRecord {
  readonly id: string;
  readonly pool: PoolSnapshot;
  /** Chance baseline for this pool: 1 / pool size. */
  readonly baseline: number;
  readonly protocol: Protocol;
  readonly plannedTrials: number;
  readonly status: SessionStatus;
  readonly startedAt: string;
  readonly endedAt: string | null;
  readonly trials: readonly LockedTrial[];
}

/** A locked trial whose target may be shown (practice after lock, or any trial once a block has ended). */
export interface RevealedTrial {
  readonly index: number;
  readonly target: TargetDef;
  readonly choice: Choice;
  readonly confidence: Confidence | null;
  readonly outcome: Outcome;
}

/**
 * The current trial as the UI may see it. Before lock (`responding`) there is no target field
 * at all; in blind evaluation a locked trial stays `locked-hidden` until the block ends.
 */
export type TrialView =
  | {
      readonly phase: 'responding';
      readonly index: number;
      readonly selection: Choice | null;
      readonly confidence: Confidence | null;
    }
  | {
      readonly phase: 'locked-hidden';
      readonly index: number;
      readonly choice: Choice;
      readonly confidence: Confidence | null;
    }
  | ({ readonly phase: 'revealed' } & RevealedTrial);

/** Everything the presentation layer is allowed to know about a session. */
export interface SessionView {
  readonly status: SessionStatus;
  readonly protocol: Protocol;
  readonly pool: PoolSnapshot;
  readonly baseline: number;
  readonly plannedTrials: number;
  readonly lockedCount: number;
  /** The trial on screen; null once a session has ended early. */
  readonly current: TrialView | null;
  /** Locked trials whose targets may be shown (empty in blind evaluation until the block ends). */
  readonly revealed: readonly RevealedTrial[];
}
