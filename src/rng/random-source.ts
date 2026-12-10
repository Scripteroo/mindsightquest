/**
 * Injectable source of uniformly distributed 32-bit unsigned integers.
 *
 * Production code gets one from `createCryptoRandomSource()` at the composition root.
 * Tests may inject a deterministic source from `tests/support/`, which production code
 * cannot import (enforced by ESLint and tests/arch/boundaries.test.ts).
 */
export interface RandomSource {
  /** Returns an integer uniformly distributed on [0, 2^32). */
  nextUint32(): number;
}

const TWO_POW_32 = 0x1_0000_0000;
const MAX_UINT32 = 0xffff_ffff;

/**
 * Upper bound on rejected draws before giving up. Each draw is rejected with
 * probability < 1/2, so a healthy source exceeds this with probability < 2^-128.
 */
const MAX_ATTEMPTS = 128;

export class RandomSourceError extends Error {
  override name = 'RandomSourceError';
}

/**
 * Returns an index uniformly distributed on [0, n) using rejection sampling, so there is no
 * modulo bias: draws at or above the largest multiple of n that fits in 2^32 are discarded
 * and redrawn. This is the only place a raw draw may be reduced with `%`.
 */
export function uniformIndex(rng: RandomSource, n: number): number {
  if (!Number.isSafeInteger(n) || n < 1 || n > TWO_POW_32) {
    throw new RangeError(`uniformIndex: n must be an integer in [1, 2^32], got ${String(n)}`);
  }
  const limit = TWO_POW_32 - (TWO_POW_32 % n);
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const x = rng.nextUint32();
    if (!Number.isInteger(x) || x < 0 || x > MAX_UINT32) {
      throw new RandomSourceError(`RandomSource returned a non-uint32 value: ${String(x)}`);
    }
    if (x < limit) {
      return x % n;
    }
  }
  throw new RandomSourceError(
    `RandomSource produced ${String(MAX_ATTEMPTS)} consecutive out-of-range draws`,
  );
}
