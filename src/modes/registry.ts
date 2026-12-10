import { COLORS, NUMBERS, ZENER } from './definitions';
import type { LevelDefinition, ModeDefinition, PoolSnapshot } from './types';

/** Playable modes, in home-screen order. */
export const MODES: readonly ModeDefinition[] = [COLORS, ZENER, NUMBERS];

export function findMode(modeId: string): ModeDefinition | undefined {
  return MODES.find((m) => m.id === modeId);
}

export function findLevel(
  mode: ModeDefinition,
  levelId: string | null,
): LevelDefinition | undefined {
  return mode.levels.find((l) => l.id === levelId);
}

/** The default (first, simplest) level of a mode. */
export function defaultLevel(mode: ModeDefinition): LevelDefinition {
  const level = mode.levels[0];
  if (level === undefined) {
    throw new Error(`Mode ${mode.id} has no levels`);
  }
  return level;
}

/** Builds the pool snapshot a session draws from (copied so mode data is never shared). */
export function poolFor(modeId: string, levelId: string | null): PoolSnapshot {
  const mode = findMode(modeId);
  if (mode === undefined) {
    throw new Error(`Unknown mode: ${modeId}`);
  }
  const level = findLevel(mode, levelId);
  if (level === undefined) {
    throw new Error(`Unknown level for ${modeId}: ${String(levelId)}`);
  }
  return {
    modeId: mode.id,
    levelId: level.id,
    targets: level.targets.map((t) => ({ ...t })),
  };
}
