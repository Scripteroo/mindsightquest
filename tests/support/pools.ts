import type { PoolSnapshot, TargetDef } from '../../src/modes/types';

/**
 * Fixture pools for engine and scoring tests, independent of the real mode data so those tests
 * only depend on pool shape. tests/unit/modes/registry.test.ts checks that their ids and labels
 * match src/modes.
 */
const t = (id: string, label: string, hex?: string): TargetDef =>
  hex === undefined ? { id, label } : { id, label, hex };

export const COLORS_PRIMARY: PoolSnapshot = {
  modeId: 'colors',
  levelId: 'primary',
  targets: [
    t('red', 'Red', '#d32f2f'),
    t('yellow', 'Yellow', '#fbc02d'),
    t('blue', 'Blue', '#1976d2'),
  ],
};

export const COLORS_SIX: PoolSnapshot = {
  modeId: 'colors',
  levelId: 'six',
  targets: ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple'].map((l) => t(l.toLowerCase(), l)),
};

export const COLORS_EIGHT: PoolSnapshot = {
  modeId: 'colors',
  levelId: 'eight',
  targets: ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Cyan', 'Magenta'].map((l) =>
    t(l.toLowerCase(), l),
  ),
};

export const ZENER: PoolSnapshot = {
  modeId: 'zener',
  levelId: null,
  targets: ['Circle', 'Cross', 'Wavy lines', 'Square', 'Star'].map((l) =>
    t(l.toLowerCase().replace(' ', '-'), l),
  ),
};

export const NUMBERS: PoolSnapshot = {
  modeId: 'numbers',
  levelId: null,
  targets: Array.from({ length: 10 }, (_, i) => t(String(i), String(i))),
};

export const ALL_POOLS = [COLORS_PRIMARY, COLORS_SIX, COLORS_EIGHT, ZENER, NUMBERS] as const;

export const FIXED_NOW = () => new Date('2026-01-01T00:00:00.000Z');
