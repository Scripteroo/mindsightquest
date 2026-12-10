/** Two-sided 95% standard-normal quantile, Φ⁻¹(0.975). */
export const Z_95 = 1.959963984540054;

export interface Interval {
  readonly lower: number;
  readonly upper: number;
}

/**
 * Wilson score interval for a binomial proportion (default 95%).
 * Returns null when n = 0, since no interval exists without data.
 */
export function wilsonInterval(successes: number, n: number, z: number = Z_95): Interval | null {
  if (!Number.isSafeInteger(n) || n < 0) {
    throw new RangeError(`wilsonInterval: n must be a non-negative integer, got ${String(n)}`);
  }
  if (!Number.isSafeInteger(successes) || successes < 0 || successes > n) {
    throw new RangeError(
      `wilsonInterval: successes must be an integer in [0, n], got ${String(successes)}`,
    );
  }
  if (!(z > 0) || !Number.isFinite(z)) {
    throw new RangeError(`wilsonInterval: z must be positive and finite, got ${String(z)}`);
  }
  if (n === 0) return null;

  const p = successes / n;
  const z2 = z * z;
  const denominator = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denominator;
  const halfWidth = (z / denominator) * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n));
  // At s = 0 the lower root is exactly 0 and at s = n the upper root is exactly 1;
  // pin them so floating-point error never excludes the observed rate.
  return {
    lower: successes === 0 ? 0 : Math.max(0, center - halfWidth),
    upper: successes === n ? 1 : Math.min(1, center + halfWidth),
  };
}
