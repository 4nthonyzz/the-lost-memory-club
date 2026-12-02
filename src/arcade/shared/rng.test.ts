import { describe, expect, it } from 'vitest';
import { mixSeed, next, nextInt } from './rng';

const ITERATIONS = 100;

function seedFor(i: number): number {
  return Math.imul(i + 1, 2654435761) | 0;
}

function sequence(seed: number, length: number): number[] {
  const out: number[] = [];
  let s = seed;
  for (let i = 0; i < length; i++) {
    const r = next(s);
    out.push(r.value);
    s = r.seed;
  }
  return out;
}

describe('next', () => {
  it('is deterministic and within [0, 1) for the same seed', () => {
    for (let i = 0; i < ITERATIONS; i++) {
      const seed = seedFor(i);
      const a = sequence(seed, 20);
      expect(sequence(seed, 20)).toEqual(a);
      for (const v of a) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(1);
      }
    }
  });

  it('gives different sequences for different seeds', () => {
    for (let i = 0; i < ITERATIONS; i++) {
      expect(sequence(seedFor(i), 8)).not.toEqual(sequence(seedFor(i + 1000), 8));
    }
  });

  it('returns an integer seed and does not mutate its input', () => {
    const r = next(7);
    expect(Number.isInteger(r.seed)).toBe(true);
    expect(next(7)).toEqual(r);
  });
});

describe('nextInt', () => {
  it('stays within [0, max) and is deterministic', () => {
    for (let i = 0; i < ITERATIONS; i++) {
      const seed = seedFor(i);
      const max = (i % 17) + 1;
      const a = nextInt(seed, max);
      expect(nextInt(seed, max)).toEqual(a);
      expect(Number.isInteger(a.value)).toBe(true);
      expect(a.value).toBeGreaterThanOrEqual(0);
      expect(a.value).toBeLessThan(max);
    }
  });

  it('returns 0 for invalid bounds', () => {
    expect(nextInt(5, 0).value).toBe(0);
    expect(nextInt(5, -3).value).toBe(0);
    expect(nextInt(5, Number.NaN).value).toBe(0);
    expect(nextInt(5, 1).value).toBe(0);
  });
});

describe('mixSeed', () => {
  it('is deterministic and returns an integer', () => {
    for (let i = 0; i < ITERATIONS; i++) {
      const seed = seedFor(i);
      expect(mixSeed(seed, 3)).toBe(mixSeed(seed, 3));
      expect(Number.isInteger(mixSeed(seed, 3))).toBe(true);
    }
  });

  it('differs per n for a fixed seed', () => {
    for (let i = 0; i < ITERATIONS; i++) {
      const seed = seedFor(i);
      const mixed = new Set([1, 2, 3, 4, 5].map((n) => mixSeed(seed, n)));
      expect(mixed.size).toBe(5);
    }
  });
});
