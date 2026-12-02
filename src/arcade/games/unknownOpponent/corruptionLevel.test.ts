/** Unknown Opponent Corruption_Level: level = enemy health lost (Req 12.3, 12.5 to 12.7). */

import { describe, expect, it } from 'vitest';
import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import { next } from '../../shared/rng';
import { unknownOpponentCorruptionLevel as level } from './corruptionLevel';
import type { HeldKeys } from './config';
import { init, step } from './engine';

describe('unknownOpponentCorruptionLevel', () => {
  it('maps enemy health to health lost', () => {
    expect(level(100)).toBe(0);
    expect(level(75)).toBe(25);
    expect(level(10)).toBe(90);
    expect(level(0)).toBe(100);
  });

  it('clamps out-of-range numbers to 0..100', () => {
    expect(level(150)).toBe(0);
    expect(level(-20)).toBe(100);
  });

  it('accepts a number or any object with enemy.health, and is 0 right after init', () => {
    expect(level({ enemy: { health: 40 } })).toBe(60);
    expect(level(init(1))).toBe(0);
    expect(level(init(99))).toBe(level(100));
  });

  it('never decreases and equals 100 - enemy health over seeded engine runs', () => {
    for (let seed = 1; seed <= DEFAULT_SHARED_LIMITS.propertyIterations / 10; seed += 1) {
      let rng = seed;
      let s = step(init(seed), { kind: 'start' });
      let prev = level(s);
      for (let t = 0; t < 1500 && s.session === 'playing'; t += 1) {
        const r = next(rng);
        rng = r.seed;
        const keys: HeldKeys = {
          left: false,
          jump: false,
          right: t < 40 || r.value > 0.7,
          quick: t % 2 === 0,
          heavy: false,
          block: r.value < 0.1,
        };
        s = step(s, { kind: 'tick', keys });
        const cur = level(s);
        expect(cur).toBeGreaterThanOrEqual(prev);
        expect(cur).toBe(100 - s.enemy.health);
        prev = cur;
      }
    }
  });
});
