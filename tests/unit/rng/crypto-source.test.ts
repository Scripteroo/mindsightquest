import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CryptoUnavailableError,
  createCryptoRandomSource,
  isCryptoRandomAvailable,
  type CryptoLike,
} from '../../../src/rng/crypto-source';

function fakeCrypto(start = 0): CryptoLike & { calls: number } {
  let counter = start;
  const fake = {
    calls: 0,
    getRandomValues<T extends ArrayBufferView | null>(array: T): T {
      fake.calls += 1;
      if (array instanceof Uint32Array) {
        for (let i = 0; i < array.length; i++) array[i] = counter++;
      }
      return array;
    },
  };
  return fake;
}

describe('createCryptoRandomSource', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('draws from crypto.getRandomValues, buffered 64 words at a time', () => {
    const fake = fakeCrypto();
    const rng = createCryptoRandomSource(fake);
    expect(fake.calls).toBe(0);
    const first = Array.from({ length: 64 }, () => rng.nextUint32());
    expect(fake.calls).toBe(1);
    expect(first).toEqual(Array.from({ length: 64 }, (_, i) => i));
    expect(rng.nextUint32()).toBe(64);
    expect(fake.calls).toBe(2);
  });

  it('uses the platform crypto.getRandomValues by default', () => {
    const spy = vi.spyOn(globalThis.crypto, 'getRandomValues');
    const rng = createCryptoRandomSource();
    rng.nextUint32();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]?.[0]).toBeInstanceOf(Uint32Array);
  });

  it('returns uint32 values from the real platform source', () => {
    const rng = createCryptoRandomSource();
    for (let i = 0; i < 1000; i++) {
      const v = rng.nextUint32();
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(0xffff_ffff);
    }
  });

  it('fails closed when no crypto source is available (no Math.random fallback)', () => {
    expect(isCryptoRandomAvailable(null)).toBe(false);
    expect(() => createCryptoRandomSource(null)).toThrow(CryptoUnavailableError);
  });

  it('detects a missing platform crypto', () => {
    vi.stubGlobal('crypto', undefined);
    expect(isCryptoRandomAvailable()).toBe(false);
    expect(() => createCryptoRandomSource()).toThrow(CryptoUnavailableError);
  });

  it('reports availability when the platform has crypto', () => {
    expect(isCryptoRandomAvailable()).toBe(true);
  });
});
