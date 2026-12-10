import { describe, expect, it } from 'vitest';
import { RandomSourceError, uniformIndex } from '../../../src/rng/random-source';
import { scriptedRandomSource } from '../../support/seeded-rng';

const MAX = 0xffff_ffff;
const TWO_32 = 2 ** 32;
const limitFor = (n: number) => TWO_32 - (TWO_32 % n);

describe('uniformIndex — rejection sampling (no modulo bias)', () => {
  it.each([3, 5, 6, 10])(
    'n=%i: accepts limit-1, rejects limit and 2^32-1, then uses the next draw',
    (n) => {
      const limit = limitFor(n);
      expect(limit % n).toBe(0);

      const accept = scriptedRandomSource([limit - 1]);
      expect(uniformIndex(accept, n)).toBe((limit - 1) % n);
      expect(accept.consumed).toBe(1);

      const rejectAtLimit = scriptedRandomSource([limit, 2]);
      expect(uniformIndex(rejectAtLimit, n)).toBe(2);
      expect(rejectAtLimit.consumed).toBe(2);

      const rejectMax = scriptedRandomSource([MAX, MAX, 1]);
      expect(uniformIndex(rejectMax, n)).toBe(1);
      expect(rejectMax.consumed).toBe(3);
    },
  );

  it('computes the expected limits for the SPEC pool sizes', () => {
    expect(limitFor(3)).toBe(4294967295);
    expect(limitFor(5)).toBe(4294967295);
    expect(limitFor(6)).toBe(4294967292);
    expect(limitFor(10)).toBe(4294967290);
  });

  it('never rejects when n divides 2^32 (n = 8)', () => {
    const src = scriptedRandomSource([MAX]);
    expect(uniformIndex(src, 8)).toBe(7);
    expect(src.consumed).toBe(1);
  });

  it('returns 0 for n = 1', () => {
    expect(uniformIndex(scriptedRandomSource([MAX]), 1)).toBe(0);
  });

  it('returns raw values below n unchanged (used to force targets in tests)', () => {
    for (let k = 0; k < 10; k++) {
      expect(uniformIndex(scriptedRandomSource([k]), 10)).toBe(k);
    }
  });

  it.each([0, -1, 2.5, Number.NaN, Number.POSITIVE_INFINITY, TWO_32 + 1])('rejects n = %s', (n) => {
    expect(() => uniformIndex(scriptedRandomSource([0]), n)).toThrow(RangeError);
  });

  it.each([-1, TWO_32, 1.5, Number.NaN])('rejects a source value of %s', (v) => {
    expect(() => uniformIndex(scriptedRandomSource([v]), 3)).toThrow(RandomSourceError);
  });

  it('gives up on a source that is always out of range', () => {
    const stuck = { nextUint32: () => MAX };
    expect(() => uniformIndex(stuck, 10)).toThrow(RandomSourceError);
  });
});
