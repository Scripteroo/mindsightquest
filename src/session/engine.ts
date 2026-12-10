import { chanceBaseline } from '../modes/baseline';
import type { PoolSnapshot, TargetDef } from '../modes/types';
import { uniformIndex, type RandomSource } from '../rng/random-source';
import type {
  Choice,
  Confidence,
  LockedTrial,
  Outcome,
  RevealedTrial,
  SessionConfig,
  SessionRecord,
  SessionStatus,
  SessionView,
  TrialView,
} from './types';

export const MIN_POOL_SIZE = 2;
export const MAX_PLANNED_TRIALS = 500;

/** An action was attempted in a state that does not allow it (e.g. changing a locked answer). */
export class SessionStateError extends Error {
  override name = 'SessionStateError';
}

/** The session configuration or an argument is invalid. */
export class SessionConfigError extends Error {
  override name = 'SessionConfigError';
}

export interface SessionDeps {
  readonly rng: RandomSource;
  /** Session identifier, supplied by the caller (the engine has no other random source). */
  readonly id: string;
  /** Clock, injectable for deterministic tests. */
  readonly now?: () => Date;
}

export function outcomeOf(choice: Choice, targetId: string): Outcome {
  if (choice.kind === 'pass') return 'pass';
  return choice.targetId === targetId ? 'match' : 'non-match';
}

type Phase = 'responding' | 'locked' | 'ended';

/**
 * Mode-agnostic session engine.
 *
 * Concealment: the current trial's target lives only in the private `#currentTargetId` field.
 * It is drawn at the start of each trial (before any response), is never part of `view()`
 * while responding, and is never part of `checkpoint()` until locked. In blind evaluation,
 * locked targets also stay out of `view()` until the block ends.
 *
 * Targets are drawn independently, uniformly and with replacement. The engine takes no input
 * that depends on the user's score, so it cannot adapt target selection.
 */
export class SessionEngine {
  readonly #pool: PoolSnapshot;
  readonly #protocol: SessionConfig['protocol'];
  readonly #plannedTrials: number;
  readonly #baseline: number;
  readonly #rng: RandomSource;
  readonly #now: () => Date;
  readonly #id: string;
  readonly #startedAt: string;
  readonly #trials: LockedTrial[] = [];

  #status: SessionStatus = 'in-progress';
  #endedAt: string | null = null;
  #phase: Phase = 'responding';
  #currentIndex = 0;
  #currentTargetId: string | null = null;
  #selection: Choice | null = null;
  #confidence: Confidence | null = null;

  constructor(config: SessionConfig, deps: SessionDeps) {
    this.#pool = freezePool(config.pool);
    // Runtime guard: configs may later be built from stored settings.
    const protocol: string = config.protocol;
    if (protocol !== 'practice' && protocol !== 'blind') {
      throw new SessionConfigError(`Unknown protocol: ${protocol}`);
    }
    if (
      !Number.isSafeInteger(config.plannedTrials) ||
      config.plannedTrials < 1 ||
      config.plannedTrials > MAX_PLANNED_TRIALS
    ) {
      throw new SessionConfigError(
        `plannedTrials must be an integer in [1, ${String(MAX_PLANNED_TRIALS)}]`,
      );
    }
    if (deps.id.trim() === '') {
      throw new SessionConfigError('Session id must be non-empty');
    }
    this.#protocol = config.protocol;
    this.#plannedTrials = config.plannedTrials;
    this.#baseline = chanceBaseline(this.#pool.targets.length);
    this.#rng = deps.rng;
    this.#now = deps.now ?? (() => new Date());
    this.#id = deps.id;
    this.#startedAt = this.#now().toISOString();
    this.#drawTarget();
  }

  /**
   * Select (or clear) the answer for the current trial. Only allowed before lock.
   * Selecting Pass clears the confidence rating: a Pass carries no confidence.
   */
  select(choice: Choice | null): void {
    this.#assertResponding('select an answer');
    this.#selection = choice === null ? null : this.#validateChoice(choice);
    if (this.#selection?.kind === 'pass') this.#confidence = null;
  }

  /**
   * Set (or clear) the optional 1–5 confidence rating. Only allowed before lock, and not
   * while Pass is selected.
   */
  setConfidence(confidence: Confidence | null): void {
    this.#assertResponding('set confidence');
    if (confidence !== null && !isConfidence(confidence)) {
      throw new SessionConfigError(
        `Confidence must be an integer 1–5 or null, got ${String(confidence)}`,
      );
    }
    if (confidence !== null && this.#selection?.kind === 'pass') {
      throw new SessionStateError('Confidence is not recorded for a Pass');
    }
    this.#confidence = confidence;
  }

  /** Lock the current selection. A locked answer cannot be changed. */
  lock(): void {
    this.#assertResponding('lock');
    const selection = this.#selection;
    const targetId = this.#currentTargetId;
    if (selection === null) {
      throw new SessionStateError('Select an answer or Pass before locking');
    }
    if (targetId === null) {
      throw new SessionStateError('No target drawn for the current trial');
    }
    this.#trials.push(
      Object.freeze({
        index: this.#currentIndex,
        targetId,
        choice: selection,
        confidence: this.#confidence,
        lockedAt: this.#now().toISOString(),
      }),
    );
    this.#currentTargetId = null;
    this.#phase = 'locked';
    if (this.#trials.length === this.#plannedTrials) {
      this.#status = 'complete';
      this.#endedAt = this.#now().toISOString();
    }
  }

  /** Advance to the next trial (after lock). Draws a fresh, independent target. */
  next(): void {
    if (this.#status !== 'in-progress') {
      throw new SessionStateError(`Cannot advance: session is ${this.#status}`);
    }
    if (this.#phase !== 'locked') {
      throw new SessionStateError('Lock the current trial before continuing');
    }
    this.#currentIndex += 1;
    this.#drawTarget();
  }

  /**
   * End the block before all planned trials are locked (also used for Pause: v1 has no
   * resume). The unlocked trial, if any, is discarded and never scored.
   */
  endEarly(): SessionRecord {
    if (this.#status !== 'in-progress') {
      throw new SessionStateError(`Cannot end early: session is ${this.#status}`);
    }
    this.#status = 'incomplete';
    this.#endedAt = this.#now().toISOString();
    this.#phase = 'ended';
    this.#currentTargetId = null;
    this.#selection = null;
    this.#confidence = null;
    return this.checkpoint();
  }

  /** Serializable snapshot containing locked trials only. Safe to persist at any time. */
  checkpoint(): SessionRecord {
    return {
      id: this.#id,
      pool: this.#pool,
      baseline: this.#baseline,
      protocol: this.#protocol,
      plannedTrials: this.#plannedTrials,
      status: this.#status,
      startedAt: this.#startedAt,
      endedAt: this.#endedAt,
      trials: [...this.#trials],
    };
  }

  /** The only session state the presentation layer may see. */
  view(): SessionView {
    const mayReveal = this.#protocol === 'practice' || this.#status !== 'in-progress';
    return {
      status: this.#status,
      protocol: this.#protocol,
      pool: this.#pool,
      baseline: this.#baseline,
      plannedTrials: this.#plannedTrials,
      lockedCount: this.#trials.length,
      current: this.#currentView(mayReveal),
      revealed: mayReveal ? this.#trials.map((t) => this.#reveal(t)) : [],
    };
  }

  #currentView(mayReveal: boolean): TrialView | null {
    switch (this.#phase) {
      case 'ended':
        return null;
      case 'responding':
        return {
          phase: 'responding',
          index: this.#currentIndex,
          selection: this.#selection,
          confidence: this.#confidence,
        };
      case 'locked': {
        const last = this.#trials.at(-1);
        if (last === undefined) {
          throw new SessionStateError('Locked phase without a locked trial');
        }
        return mayReveal
          ? { phase: 'revealed', ...this.#reveal(last) }
          : {
              phase: 'locked-hidden',
              index: last.index,
              choice: last.choice,
              confidence: last.confidence,
            };
      }
    }
  }

  #reveal(trial: LockedTrial): RevealedTrial {
    return {
      index: trial.index,
      target: this.#target(trial.targetId),
      choice: trial.choice,
      confidence: trial.confidence,
      outcome: outcomeOf(trial.choice, trial.targetId),
    };
  }

  #target(id: string): TargetDef {
    const target = this.#pool.targets.find((t) => t.id === id);
    if (target === undefined) {
      throw new SessionStateError(`Unknown target id: ${id}`);
    }
    return target;
  }

  #drawTarget(): void {
    const index = uniformIndex(this.#rng, this.#pool.targets.length);
    const target = this.#pool.targets[index];
    if (target === undefined) {
      throw new SessionStateError('Drawn target index out of range');
    }
    this.#currentTargetId = target.id;
    this.#phase = 'responding';
    this.#selection = null;
    this.#confidence = null;
  }

  #assertResponding(action: string): void {
    if (this.#status !== 'in-progress' || this.#phase !== 'responding') {
      throw new SessionStateError(
        this.#phase === 'locked'
          ? `Cannot ${action}: the answer is locked`
          : `Cannot ${action}: session is ${this.#status}`,
      );
    }
  }

  #validateChoice(choice: Choice): Choice {
    if (choice.kind === 'pass') {
      return Object.freeze({ kind: 'pass' });
    }
    if (!this.#pool.targets.some((t) => t.id === choice.targetId)) {
      throw new SessionConfigError(`"${choice.targetId}" is not in this session's pool`);
    }
    return Object.freeze({ kind: 'answer', targetId: choice.targetId });
  }
}

function isConfidence(value: number): value is Confidence {
  return Number.isInteger(value) && value >= 1 && value <= 5;
}

/** Deep-copies and freezes the pool so later edits to mode data never alter this session. */
function freezePool(pool: PoolSnapshot): PoolSnapshot {
  const targets = pool.targets;
  if (targets.length < MIN_POOL_SIZE) {
    throw new SessionConfigError(`A pool needs at least ${String(MIN_POOL_SIZE)} targets`);
  }
  const ids = new Set<string>();
  const copies = targets.map((t) => {
    if (t.id.trim() === '' || t.label.trim() === '') {
      throw new SessionConfigError('Every target needs a non-empty id and label');
    }
    if (ids.has(t.id)) {
      throw new SessionConfigError(`Duplicate target id in pool: ${t.id}`);
    }
    ids.add(t.id);
    return Object.freeze(
      t.hex === undefined ? { id: t.id, label: t.label } : { id: t.id, label: t.label, hex: t.hex },
    );
  });
  return Object.freeze({
    modeId: pool.modeId,
    levelId: pool.levelId,
    targets: Object.freeze(copies),
  });
}

/** Convenience factory. */
export function createSession(config: SessionConfig, deps: SessionDeps): SessionEngine {
  return new SessionEngine(config, deps);
}
