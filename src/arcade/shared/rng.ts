/**
 * Pure seeded RNG (mulberry32 style). State is one 32-bit integer that the
 * caller threads through each call. No Math.random, no Date.
 */

export interface RngResult<T> {
  value: T;
  seed: number;
}

/** Normalizes any number to a signed 32-bit integer (NaN and Infinity become 0). */
function toInt32(n: number): number {
  return n | 0;
}

/** Returns a float in [0, 1) and the next seed. */
export function next(seed: number): RngResult<number> {
  const state = (toInt32(seed) + 0x6d2b79f5) | 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, seed: state };
}

/**
 * Returns an integer in [0, maxExclusive) and the next seed.
 * maxExclusive is floored; if it is below 1 or not a number, the value is 0
 * and the seed is returned unchanged (normalized to an int32).
 */
export function nextInt(seed: number, maxExclusive: number): RngResult<number> {
  const max = Math.floor(maxExclusive);
  if (!(max >= 1)) {
    return { value: 0, seed: toInt32(seed) };
  }
  const r = next(seed);
  return { value: Math.min(max - 1, Math.floor(r.value * max)), seed: r.seed };
}

/**
 * Derives an independent seed from (seed, n). Deterministic. For a fixed seed,
 * different n (as int32) always give different results: the multiply by an odd
 * constant and the murmur3 finalizer are both bijections on 32-bit integers.
 */
export function mixSeed(seed: number, n: number): number {
  let h = toInt32(seed) ^ Math.imul(toInt32(n), 0x9e3779b1);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h | 0;
}
