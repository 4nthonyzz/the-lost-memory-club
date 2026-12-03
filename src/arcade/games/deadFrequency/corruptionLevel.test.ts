import { describe, expect, it } from 'vitest';
import { completedRounds, deadFrequencyCorruptionLevel } from './corruptionLevel';
import { DEFAULT_DEAD_FREQUENCY_CONFIG } from './config';
import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import { mixSeed, nextInt } from '../../shared/rng';

const RUNS = DEFAULT_SHARED_LIMITS.propertyIterations;
const EXPECTED = [0, 10, 25, 45, 70, 100];

describe('deadFrequencyCorruptionLevel', () => {
  it('maps 0 to 5 completed rounds to 0, 10, 25, 45, 70, 100', () => {
    for (let n = 0; n <= 5; n += 1) {
      expect(deadFrequencyCorruptionLevel(n)).toBe(EXPECTED[n]);
    }
  });

  it('matches the default config table and cumulative round points', () => {
    expect([...DEFAULT_DEAD_FREQUENCY_CONFIG.corruptionByCompletedRounds]).toEqual(EXPECTED);
    let sum = 0;
    DEFAULT_DEAD_FREQUENCY_CONFIG.roundPoints.forEach((points, i) => {
      sum += points;
      expect(deadFrequencyCorruptionLevel(i + 1)).toBe(sum);
    });
  });

  it('clamps out-of-range and invalid counts', () => {
    expect(deadFrequencyCorruptionLevel(-1)).toBe(0);
    expect(deadFrequencyCorruptionLevel(6)).toBe(100);
    expect(deadFrequencyCorruptionLevel(1000)).toBe(100);
    expect(deadFrequencyCorruptionLevel(Number.NaN)).toBe(0);
    expect(deadFrequencyCorruptionLevel(Number.POSITIVE_INFINITY)).toBe(100);
    expect(deadFrequencyCorruptionLevel(Number.NEGATIVE_INFINITY)).toBe(0);
    expect(deadFrequencyCorruptionLevel(2.9)).toBe(25);
  });

  it('counts awarded rounds from a state-like object', () => {
    expect(completedRounds({ pointsAwarded: [false, false, false, false, false] })).toBe(0);
    expect(deadFrequencyCorruptionLevel({ pointsAwarded: [true, true, false, false, false] })).toBe(25);
    expect(deadFrequencyCorruptionLevel({ pointsAwarded: [true, true, true, true, true] })).toBe(100);
  });

  it('clamps a custom config value above 100', () => {
    const config = { corruptionByCompletedRounds: [0, 10, 25, 45, 70, 250] as const };
    expect(deadFrequencyCorruptionLevel(5, config)).toBe(100);
  });
});

describe('Dead Frequency corruption level (Property 10)', () => {
  // **Validates: Requirements 12.4, 12.5, 12.6, 12.7**
  it('stays an integer in 0..100, never decreases as rounds complete, and is 0 on a fresh run', () => {
    for (let run = 0; run < RUNS; run += 1) {
      let rng = mixSeed(3030, run);
      const pointsAwarded = [false, false, false, false, false];
      let prev = deadFrequencyCorruptionLevel({ pointsAwarded });
      expect(prev).toBe(0);
      for (let step = 0; step < 20; step += 1) {
        const pick = nextInt(rng, 5);
        rng = pick.seed;
        pointsAwarded[pick.value] = true; // awards are never revoked within a run
        const level = deadFrequencyCorruptionLevel({ pointsAwarded });
        expect(Number.isInteger(level)).toBe(true);
        expect(level).toBeGreaterThanOrEqual(0);
        expect(level).toBeLessThanOrEqual(100);
        expect(level).toBeGreaterThanOrEqual(prev);
        prev = level;
      }
      // Retry: a fresh state has no awarded rounds.
      expect(deadFrequencyCorruptionLevel({ pointsAwarded: [false, false, false, false, false] })).toBe(0);
    }
  });
});
