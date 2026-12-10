import { describe, expect, it } from 'vitest';
import { chanceBaseline } from '../../../src/modes/baseline';

describe('chanceBaseline', () => {
  it.each([
    [3, 1 / 3],
    [5, 0.2],
    [6, 1 / 6],
    [8, 0.125],
    [10, 0.1],
  ])('pool of %i → %f', (size, expected) => {
    expect(chanceBaseline(size)).toBe(expected);
  });

  it.each([0, -3, 2.5, Number.NaN])('rejects pool size %s', (size) => {
    expect(() => chanceBaseline(size)).toThrow(RangeError);
  });
});
