/**
 * Mode-definition types. Mode data (Colors levels, Zener, Numbers) is added in Phase 3a.
 * The session engine depends only on these shapes, so it stays mode-agnostic.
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
