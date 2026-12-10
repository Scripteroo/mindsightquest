import { RandomSourceError, type RandomSource } from './random-source';

/** The subset of the Web Crypto API this module needs (injectable for tests). */
export type CryptoLike = Pick<Crypto, 'getRandomValues'>;

/** Thrown when no cryptographically secure random source exists. The app fails closed. */
export class CryptoUnavailableError extends RandomSourceError {
  override name = 'CryptoUnavailableError';
}

const BUFFER_SIZE = 64;

/** The platform's Web Crypto, or null when unavailable. */
function defaultCrypto(): CryptoLike | null {
  const c = (globalThis as { crypto?: Partial<CryptoLike> }).crypto;
  return typeof c?.getRandomValues === 'function' ? (c as CryptoLike) : null;
}

/** True when a cryptographically secure random source is available. */
export function isCryptoRandomAvailable(cryptoImpl: CryptoLike | null = defaultCrypto()): boolean {
  return cryptoImpl !== null;
}

/**
 * Production RandomSource backed by `crypto.getRandomValues`, buffered in blocks of 64 words.
 * There is deliberately no `Math.random` fallback: if Web Crypto is missing this throws
 * `CryptoUnavailableError` and sessions must refuse to start.
 */
export function createCryptoRandomSource(
  cryptoImpl: CryptoLike | null = defaultCrypto(),
): RandomSource {
  if (cryptoImpl === null) {
    throw new CryptoUnavailableError(
      'A cryptographically secure random source (crypto.getRandomValues) is not available.',
    );
  }
  const buffer = new Uint32Array(BUFFER_SIZE);
  let next = BUFFER_SIZE;
  return {
    nextUint32(): number {
      if (next >= BUFFER_SIZE) {
        cryptoImpl.getRandomValues(buffer);
        next = 0;
      }
      const value = buffer[next++];
      if (value === undefined) {
        throw new RandomSourceError('Crypto random buffer index out of range');
      }
      return value;
    },
  };
}
