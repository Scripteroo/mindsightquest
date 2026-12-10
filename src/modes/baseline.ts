/**
 * Forced-choice chance baseline for a pool of equally likely targets: 1 / pool size.
 * Colors L1 = 1/3, L2 = 1/6, L3 = 1/8; Zener = 1/5; Numbers = 1/10.
 */
export function chanceBaseline(poolSize: number): number {
  if (!Number.isSafeInteger(poolSize) || poolSize < 1) {
    throw new RangeError(
      `chanceBaseline: pool size must be a positive integer, got ${String(poolSize)}`,
    );
  }
  return 1 / poolSize;
}
