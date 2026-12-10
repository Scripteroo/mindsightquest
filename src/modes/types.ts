/**
 * Mode-definition types. Modes are pure data: the session engine depends only on
 * `PoolSnapshot`, so it stays mode-agnostic.
 */

/** One possible target / answer in a pool. Every target has a text label (never color alone). */
export interface TargetDef {
  /** Stable identifier, unique within its pool (e.g. "red", "star", "7"). */
  readonly id: string;
  /** Human-readable label shown on answer controls and at reveal. */
  readonly label: string;
  /** Display color for color targets; presentation only, never the sole cue. */
  readonly hex?: string;
}

/**
 * The exact pool a session draws from, snapshotted into the session record so later changes
 * to a palette or mode definition never rewrite old results.
 */
export interface PoolSnapshot {
  readonly modeId: string;
  /** Level within the mode (e.g. Colors "primary"), or null for single-level modes. */
  readonly levelId: string | null;
  readonly targets: readonly TargetDef[];
}

/** How the presentation layer draws a target face. Labels are always shown as well. */
export type TargetDisplay = 'swatch' | 'symbol' | 'numeral';

export interface LevelDefinition {
  /** Stable level id stored in session snapshots, or null for single-level modes. */
  readonly id: string | null;
  /** Short name, e.g. "Level 1". Empty for single-level modes. */
  readonly name: string;
  /** Descriptive name, e.g. "Primary colors". */
  readonly description: string;
  readonly targets: readonly TargetDef[];
}

export interface ModeDefinition {
  readonly id: string;
  readonly name: string;
  /** One-line description for the home screen. */
  readonly summary: string;
  readonly display: TargetDisplay;
  /** At least one level. Every level is selectable; none is gated on score. */
  readonly levels: readonly LevelDefinition[];
}
