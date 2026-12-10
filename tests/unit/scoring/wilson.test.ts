import { describe, expect, it } from 'vitest';
import { Z_95, wilsonInterval } from '../../../src/scoring/wilson';

describe('wilsonInterval (95% Wilson score interval)', () => {
  it('uses z = Φ⁻¹(0.975)', () => {
    expect(Z_95).toBeCloseTo(1.959963984540054, 15);
  });

  it.each([
    // [successes, n, lower, upper] — references computed independently by solving the Wilson
    // quadratic (1 + z²/n)p² − (2p̂ + z²/n)p + p̂² = 0 at 50-digit precision.
    [5, 20, 0.111862, 0.468701],
    [50, 100, 0.403832, 0.596168],
    [1, 3, 0.061492, 0.79234],
    [7, 20, 0.181192, 0.567146],
  ])('%i/%i → [%f, %f]', (s, n, lower, upper) => {
    const ci = wilsonInterval(s, n);
    expect(ci?.lower).toBeCloseTo(lower, 5);
    expect(ci?.upper).toBeCloseTo(upper, 5);
  });

  it('matches the closed forms at 0/n and n/n', () => {
    const z2 = Z_95 * Z_95;
    for (const n of [1, 3, 10, 50]) {
      expect(wilsonInterval(0, n)?.lower).toBe(0);
      expect(wilsonInterval(0, n)?.upper).toBeCloseTo(z2 / (n + z2), 12);
      expect(wilsonInterval(n, n)?.lower).toBeCloseTo(n / (n + z2), 12);
      expect(wilsonInterval(n, n)?.upper).toBe(1);
    }
  });

  it('returns null when nothing was answered (n = 0)', () => {
    expect(wilsonInterval(0, 0)).toBeNull();
  });

  it('is symmetric: CI(s, n) mirrors CI(n − s, n)', () => {
    for (const [s, n] of [
      [3, 10],
      [1, 7],
      [12, 50],
    ] as const) {
      const a = wilsonInterval(s, n);
      const b = wilsonInterval(n - s, n);
      expect(a?.lower).toBeCloseTo(1 - (b?.upper ?? 0), 12);
      expect(a?.upper).toBeCloseTo(1 - (b?.lower ?? 0), 12);
    }
  });

  it('stays within [0, 1], contains the observed rate, and narrows as n grows', () => {
    let previousWidth = Infinity;
    for (const n of [5, 10, 20, 50, 100, 1000]) {
      for (let s = 0; s <= n; s += Math.max(1, Math.floor(n / 7))) {
        const ci = wilsonInterval(s, n);
        expect(ci).not.toBeNull();
        if (!ci) continue;
        expect(ci.lower).toBeGreaterThanOrEqual(0);
        expect(ci.upper).toBeLessThanOrEqual(1);
        expect(ci.lower).toBeLessThanOrEqual(s / n);
        expect(ci.upper).toBeGreaterThanOrEqual(s / n);
      }
      const half = wilsonInterval(Math.round(n / 2), n);
      const width = (half?.upper ?? 0) - (half?.lower ?? 0);
      expect(width).toBeLessThan(previousWidth);
      previousWidth = width;
    }
  });

  it.each([
    [-1, 10],
    [11, 10],
    [1.5, 10],
    [0, -1],
    [0, 2.5],
    [Number.NaN, 10],
  ])('rejects successes=%s, n=%s', (s, n) => {
    expect(() => wilsonInterval(s, n)).toThrow(RangeError);
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])('rejects z = %s', (z) => {
    expect(() => wilsonInterval(1, 2, z)).toThrow(RangeError);
  });
});
