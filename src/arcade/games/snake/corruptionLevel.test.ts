import { describe, expect, it } from 'vitest';
import { snakeCorruptionLevel } from './corruptionLevel';
import { init, step } from './engine';
import type { Dir, SnakeInput, SnakeState } from './config';
import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import { mixSeed, nextInt } from '../../shared/rng';

const RUNS = DEFAULT_SHARED_LIMITS.propertyIterations;
const MAX_STEPS = 400;
const DIRS: Dir[] = ['up', 'down', 'left', 'right'];

describe('snakeCorruptionLevel', () => {
  it('maps fragments times ten, clamped', () => {
    expect(snakeCorruptionLevel(0)).toBe(0);
    expect(snakeCorruptionLevel(3)).toBe(30);
    expect(snakeCorruptionLevel(10)).toBe(100);
    expect(snakeCorruptionLevel(25)).toBe(100);
    expect(snakeCorruptionLevel(-2)).toBe(0);
    expect(snakeCorruptionLevel({ fragments: 7 })).toBe(70);
  });
});

/** Picks a legal input: mostly ticks, some turns (half of them toward the fragment). */
function pickInput(state: SnakeState, rng: number): { input: SnakeInput; rng: number } {
  if (state.session === 'ready') return { input: { kind: 'start' }, rng };
  const a = nextInt(rng, 10);
  if (a.value < 6) return { input: { kind: 'tick' }, rng: a.seed };
  const b = nextInt(a.seed, 2);
  const c = nextInt(b.seed, 4);
  if (b.value === 0 && state.fragment !== null) {
    const head = state.body[0];
    const dx = state.fragment.x - head.x;
    const dy = state.fragment.y - head.y;
    const dir: Dir = dx !== 0 ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
    return { input: { kind: 'turn', dir }, rng: c.seed };
  }
  return { input: { kind: 'turn', dir: DIRS[c.value] }, rng: c.seed };
}

describe('Snake corruption level (Property 10)', () => {
  // **Validates: Requirements 12.1, 12.5, 12.6, 12.7**
  it('equals fragments * 10, never decreases in a run, and resets on retry', () => {
    let maxFragments = 0;
    for (let run = 0; run < RUNS; run += 1) {
      const seed = mixSeed(2024, run);
      let rng = mixSeed(seed, 99);
      let state = init(seed);
      expect(snakeCorruptionLevel(state)).toBe(0);
      let prev = 0;
      for (let i = 0; i < MAX_STEPS; i += 1) {
        const picked = pickInput(state, rng);
        rng = picked.rng;
        state = step(state, picked.input);
        const level = snakeCorruptionLevel(state);
        expect(Number.isInteger(level)).toBe(true);
        expect(level).toBeGreaterThanOrEqual(0);
        expect(level).toBeLessThanOrEqual(100);
        expect(level).toBe(state.fragments * 10);
        expect(level).toBeGreaterThanOrEqual(prev);
        prev = level;
      }
      maxFragments = Math.max(maxFragments, state.fragments);
      // Retry: a fresh init starts at level 0.
      expect(snakeCorruptionLevel(init(mixSeed(seed, 1)))).toBe(0);
    }
    expect(maxFragments).toBeGreaterThan(0);
  });
});
