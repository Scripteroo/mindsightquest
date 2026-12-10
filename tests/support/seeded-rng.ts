/**
 * TEST-ONLY deterministic random sources. Production code must never import this file
 * (enforced by ESLint `no-restricted-imports` and tests/arch/boundaries.test.ts).
 */
import type { RandomSource } from '../../src/rng/random-source';

/** splitmix32: expands a 32-bit seed into well-mixed state words. */
function splitmix32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x9e3779b9) >>> 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    return (z ^ (z >>> 16)) >>> 0;
  };
}

const rotl = (x: number, k: number) => ((x << k) | (x >>> (32 - k))) >>> 0;

/** xoshiro128** seeded via splitmix32. Deterministic for a given seed. */
export function seededRandomSource(seed: number): RandomSource {
  const init = splitmix32(seed);
  let s0 = init();
  let s1 = init();
  let s2 = init();
  let s3 = init();
  return {
    nextUint32(): number {
      const result = Math.imul(rotl(Math.imul(s1, 5) >>> 0, 7), 9) >>> 0;
      const t = (s1 << 9) >>> 0;
      s2 = (s2 ^ s0) >>> 0;
      s3 = (s3 ^ s1) >>> 0;
      s1 = (s1 ^ s2) >>> 0;
      s0 = (s0 ^ s3) >>> 0;
      s2 = (s2 ^ t) >>> 0;
      s3 = rotl(s3, 11);
      return result;
    },
  };
}

export interface ScriptedRandomSource extends RandomSource {
  /** Number of scripted values consumed so far. */
  readonly consumed: number;
}

/**
 * Returns the given raw values in order, then throws. Any value below the pool size is
 * accepted unchanged by `uniformIndex`, so `scriptedRandomSource([2, 0])` forces target
 * indices 2 then 0.
 */
export function scriptedRandomSource(values: readonly number[]): ScriptedRandomSource {
  let i = 0;
  return {
    get consumed() {
      return i;
    },
    nextUint32(): number {
      const v = values[i];
      if (v === undefined) {
        throw new Error(`scriptedRandomSource exhausted after ${String(values.length)} values`);
      }
      i += 1;
      return v;
    },
  };
}
