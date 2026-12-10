import type { RandomSource } from './random-source';

/**
 * 128-bit random identifier (32 lowercase hex digits) for session records.
 * Use a RandomSource separate from the one that draws targets.
 */
export function randomId(source: RandomSource): string {
  let id = '';
  for (let i = 0; i < 4; i += 1) {
    id += (source.nextUint32() >>> 0).toString(16).padStart(8, '0');
  }
  return id;
}
