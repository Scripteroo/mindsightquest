import { describe, expect, it } from 'vitest';
import { chanceBaseline } from '../../../src/modes/baseline';
import { COLORS, NUMBERS, ZENER } from '../../../src/modes/definitions';
import { MODES, defaultLevel, findLevel, findMode, poolFor } from '../../../src/modes/registry';
import { ALL_POOLS } from '../../support/pools';

const labels = (modeId: string, levelId: string | null) =>
  poolFor(modeId, levelId).targets.map((t) => t.label);

describe('launch modes', () => {
  it('has exactly Colors, Zener and Numbers, in that order, and no Shapes', () => {
    expect(MODES.map((m) => m.id)).toEqual(['colors', 'zener', 'numbers']);
    expect(findMode('shapes')).toBeUndefined();
  });

  it('Colors Level 1 is exactly Red, Yellow, Blue and is the default level', () => {
    expect(labels('colors', 'primary')).toEqual(['Red', 'Yellow', 'Blue']);
    expect(defaultLevel(COLORS).id).toBe('primary');
  });

  it('Colors Level 2 is the six-color set', () => {
    expect(labels('colors', 'six')).toEqual(['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple']);
  });

  it('Colors Level 3 is the six-color set plus Cyan and Magenta', () => {
    expect(labels('colors', 'eight')).toEqual([...labels('colors', 'six'), 'Cyan', 'Magenta']);
  });

  it('Zener is its own mode with exactly the five symbols, and is not a color level', () => {
    expect(labels('zener', null)).toEqual(['Circle', 'Cross', 'Wavy lines', 'Square', 'Star']);
    const colorLabels = COLORS.levels.flatMap((l) => l.targets.map((t) => t.label));
    for (const symbol of labels('zener', null)) expect(colorLabels).not.toContain(symbol);
    expect(COLORS.levels.map((l) => l.id)).toEqual(['primary', 'six', 'eight']);
  });

  it('Numbers has exactly the digits 0–9', () => {
    expect(labels('numbers', null)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
  });

  it.each([
    ['colors', 'primary', 1 / 3],
    ['colors', 'six', 1 / 6],
    ['colors', 'eight', 1 / 8],
    ['zener', null, 0.2],
    ['numbers', null, 0.1],
  ])('%s/%s has chance baseline %d', (modeId, levelId, baseline) => {
    expect(chanceBaseline(poolFor(modeId, levelId).targets.length)).toBeCloseTo(baseline, 12);
  });

  it('every target has a unique id and a non-empty text label; colors have valid hex', () => {
    for (const mode of [COLORS, ZENER, NUMBERS]) {
      for (const level of mode.levels) {
        const ids = level.targets.map((t) => t.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const t of level.targets) {
          expect(t.label.trim()).not.toBe('');
          if (mode.display === 'swatch') expect(t.hex).toMatch(/^#[0-9a-f]{6}$/i);
        }
      }
    }
  });

  it('a color keeps the same id, label and hex in every level', () => {
    const seen = new Map<string, string>();
    for (const level of COLORS.levels) {
      for (const t of level.targets) {
        const key = JSON.stringify(t);
        const prior = seen.get(t.id);
        if (prior !== undefined) expect(key).toBe(prior);
        seen.set(t.id, key);
      }
    }
  });

  it('poolFor returns a copy, so editing a snapshot never changes mode data', () => {
    const pool = poolFor('colors', 'primary');
    const first = pool.targets[0] as unknown as { label: string };
    first.label = 'Changed';
    expect(labels('colors', 'primary')).toEqual(['Red', 'Yellow', 'Blue']);
    expect(COLORS.levels[0]?.targets[0]?.label).toBe('Red');
  });

  it('rejects unknown modes and levels', () => {
    expect(() => poolFor('shapes', null)).toThrow(/Unknown mode/);
    expect(() => poolFor('colors', 'four')).toThrow(/Unknown level/);
    expect(findLevel(ZENER, 'primary')).toBeUndefined();
  });

  it.each(ALL_POOLS.map((p) => [`${p.modeId}/${String(p.levelId)}`, p] as const))(
    'test fixture %s matches the real pool ids and labels',
    (_name, fixture) => {
      const strip = (targets: readonly { id: string; label: string }[]) =>
        targets.map(({ id, label }) => ({ id, label }));
      expect(strip(fixture.targets)).toEqual(
        strip(poolFor(fixture.modeId, fixture.levelId).targets),
      );
    },
  );
});
