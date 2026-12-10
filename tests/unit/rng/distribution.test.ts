import { describe, expect, it } from 'vitest';
import { createCryptoRandomSource } from '../../../src/rng/crypto-source';
import { uniformIndex, type RandomSource } from '../../../src/rng/random-source';
import { seededRandomSource } from '../../support/seeded-rng';
import { chiSquareSurvival, tally, uniformityPValue } from '../../support/stats';

/**
 * Statistical checks. Seeded runs are deterministic (α = 0.001 can never flake).
 * Crypto runs use α = 1e-6 so a correct implementation fails ~once per million CI runs.
 */
const POOL_SIZES = [3, 5, 6, 8, 10] as const;
const SEEDED_ALPHA = 1e-3;
const CRYPTO_ALPHA = 1e-6;

const draws = (rng: RandomSource, n: number, count: number) =>
  Array.from({ length: count }, () => uniformIndex(rng, n));

function pairCounts(rng: RandomSource, n: number, pairs: number): number[] {
  const cells = new Array<number>(n * n).fill(0);
  for (let i = 0; i < pairs; i++) {
    const a = uniformIndex(rng, n);
    const b = uniformIndex(rng, n);
    const cell = a * n + b;
    cells[cell] = (cells[cell] ?? 0) + 1;
  }
  return cells;
}

function repeatRate(seq: readonly number[]): number {
  let repeats = 0;
  for (let i = 1; i < seq.length; i++) if (seq[i] === seq[i - 1]) repeats += 1;
  return repeats / (seq.length - 1);
}

describe('chi-square helper (self-test)', () => {
  it('matches closed form for df = 2 and known critical values', () => {
    for (const x of [0.5, 2, 10, 27.631021]) {
      expect(chiSquareSurvival(x, 2)).toBeCloseTo(Math.exp(-x / 2), 10);
    }
    expect(chiSquareSurvival(3.841458820694124, 1)).toBeCloseTo(0.05, 6);
    expect(chiSquareSurvival(18.307038053275146, 10)).toBeCloseTo(0.05, 6);
    expect(chiSquareSurvival(123.22522145336181, 99)).toBeCloseTo(0.05, 5);
  });

  it('detects a modulo-biased generator', () => {
    // Raw 4-bit values reduced mod 3: 0 appears 6/16, 1 and 2 appear 5/16 each.
    const rng = seededRandomSource(1);
    const biased = Array.from({ length: 60_000 }, () => (rng.nextUint32() & 0xf) % 3);
    expect(uniformityPValue(tally(biased, 3))).toBeLessThan(SEEDED_ALPHA);
  });
});

describe.each([
  { name: 'seeded source', make: () => seededRandomSource(20261209), alpha: SEEDED_ALPHA },
  { name: 'crypto source', make: () => createCryptoRandomSource(), alpha: CRYPTO_ALPHA },
])('uniformIndex distribution — $name', ({ make, alpha }) => {
  it.each(POOL_SIZES)('is uniform over a pool of %i (χ² goodness of fit)', (n) => {
    const counts = tally(draws(make(), n, 60_000), n);
    expect(uniformityPValue(counts)).toBeGreaterThan(alpha);
  });

  it.each([3, 5, 10])('successive draws are independent for a pool of %i (pair χ²)', (n) => {
    const cells = pairCounts(make(), n, 200 * n * n);
    expect(uniformityPValue(cells)).toBeGreaterThan(alpha);
  });

  it.each(POOL_SIZES)(
    'repeats occur at ≈ 1/%i (no forced balancing or repeat suppression)',
    (n) => {
      const count = 60_000;
      const rate = repeatRate(draws(make(), n, count));
      const p = 1 / n;
      const sigma = Math.sqrt((p * (1 - p)) / (count - 1));
      expect(Math.abs(rate - p)).toBeLessThan(5 * sigma);
    },
  );
});
