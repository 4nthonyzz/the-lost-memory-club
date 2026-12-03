import { describe, expect, it } from 'vitest';
import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import { nextInt } from '../../shared/rng';
import { DEFAULT_DEAD_FREQUENCY_CONFIG, SIGNAL_IDS } from './config';
import type { DeadFrequencyConfig } from './config';
import { generateSequences } from './sequence';

const ITERATIONS = DEFAULT_SHARED_LIMITS.propertyIterations;
const CONFIG = DEFAULT_DEAD_FREQUENCY_CONFIG;

function seeds(): number[] {
  const out: number[] = [];
  let seed = 2026;
  for (let i = 0; i < ITERATIONS; i += 1) {
    const r = nextInt(seed, 2147483647);
    out.push(r.value);
    seed = r.seed;
  }
  return out;
}

describe('generateSequences', () => {
  it('produces five rounds with lengths 1, 2, 3, 5, 6 and only valid signals', () => {
    for (const seed of seeds()) {
      const sequences = generateSequences(seed, CONFIG);
      expect(sequences.map((s) => s.length)).toEqual([1, 2, 3, 5, 6]);
      for (const sequence of sequences) {
        for (const signal of sequence) expect(SIGNAL_IDS).toContain(signal);
      }
    }
  });

  it('is deterministic for the same seed', () => {
    for (const seed of seeds()) {
      expect(generateSequences(seed, CONFIG)).toEqual(generateSequences(seed, CONFIG));
    }
  });

  it('gives different results for different seeds', () => {
    const all = new Set(seeds().map((seed) => JSON.stringify(generateSequences(seed, CONFIG))));
    expect(all.size).toBeGreaterThan(ITERATIONS / 2);
  });

  it('does not derive a round from a prefix of another round', () => {
    let sameFirst = 0;
    let prefixAlways = 0;
    for (const seed of seeds()) {
      const [r1, r2, r3, , r5] = generateSequences(seed, CONFIG);
      if (r1[0] === r2[0] && r2[0] === r3[0] && r3[0] === r5[0]) sameFirst += 1;
      // Round 3 would equal the first three entries of round 5 if sliced from one stream.
      if (r3.every((signal, i) => signal === r5[i])) prefixAlways += 1;
    }
    expect(sameFirst).toBeLessThan(ITERATIONS);
    expect(prefixAlways).toBeLessThan(ITERATIONS);
  });

  it('keeps other rounds unchanged when one round length changes', () => {
    const changed = {
      ...CONFIG,
      roundLengths: [1, 2, 4, 5, 6] as DeadFrequencyConfig['roundLengths'],
    };
    for (const seed of seeds()) {
      const base = generateSequences(seed, CONFIG);
      const other = generateSequences(seed, changed);
      expect(other[3]).toEqual(base[3]);
      expect(other[0]).toEqual(base[0]);
      expect(other[1]).toEqual(base[1]);
      expect(other[4]).toEqual(base[4]);
      expect(other[2].length).toBe(4);
      expect(other[2].slice(0, 3)).toEqual(base[2]);
    }
  });
});
