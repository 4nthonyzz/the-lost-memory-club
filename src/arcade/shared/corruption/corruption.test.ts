import { describe, expect, it } from 'vitest';
import {
  clampLevel,
  effectParameters,
  maxFlashesInAnyWindow,
  type EffectMode,
} from './corruption';
import { DEFAULT_SHARED_LIMITS } from '../limits';
import { mixSeed } from '../rng';

const LIMITS = DEFAULT_SHARED_LIMITS;
const ITERATIONS = LIMITS.propertyIterations;

const MODES: EffectMode[] = [];
for (const reducedMotion of [false, true]) {
  for (const reducedDistortion of [false, true]) {
    for (const inPresentationSequence of [false, true]) {
      MODES.push({ reducedMotion, reducedDistortion, inPresentationSequence });
    }
  }
}

describe('clampLevel', () => {
  it('handles edge cases', () => {
    expect(clampLevel(Number.NaN)).toBe(0);
    expect(clampLevel(-5)).toBe(0);
    expect(clampLevel(-Infinity)).toBe(0);
    expect(clampLevel(Infinity)).toBe(100);
    expect(clampLevel(250)).toBe(100);
    expect(clampLevel(42.4)).toBe(42);
    expect(clampLevel(42.6)).toBe(43);
    expect(clampLevel(0)).toBe(0);
    expect(clampLevel(100)).toBe(100);
  });
});

describe('maxFlashesInAnyWindow', () => {
  it('counts flashes in a half-open window', () => {
    expect(maxFlashesInAnyWindow([], 1000)).toBe(0);
    expect(maxFlashesInAnyWindow([0, 500, 999, 1000], 1000)).toBe(3);
    expect(maxFlashesInAnyWindow([0, 1000, 2000], 1000)).toBe(1);
    expect(maxFlashesInAnyWindow([900, 0, 100], 1000)).toBe(3);
    expect(maxFlashesInAnyWindow([1, 2, 3], 0)).toBe(0);
  });
});

describe('effectParameters (Property 11)', () => {
  // **Validates: Requirements 13.1, 13.4, 13.6, 13.8, 13.9, 13.12**
  // Bounded workload: 100 seeds x 101 levels x 8 modes (80,800 cases); local timeout only.
  it('is deterministic and respects limits and reduced modes for levels 0..100', () => {
    for (let i = 0; i < ITERATIONS; i += 1) {
      const seed = mixSeed(12345, i);
      for (let level = 0; level <= 100; level += 1) {
        for (const mode of MODES) {
          const a = effectParameters(level, seed, mode, LIMITS);
          const b = effectParameters(level, seed, { ...mode }, LIMITS);
          expect(b).toEqual(a);

          expect(a.hudExcluded).toBe(true);
          expect(a.displacementPx).toBeGreaterThanOrEqual(0);
          expect(a.displacementPx).toBeLessThanOrEqual(LIMITS.maxDisplacementPx);
          expect(a.flashesPerSecond).toBeLessThanOrEqual(LIMITS.maxFlashesPerSecond);
          expect(maxFlashesInAnyWindow(a.flashScheduleMs, 1000)).toBeLessThanOrEqual(
            LIMITS.maxFlashesPerSecond,
          );
          expect(a.shutdownMs).toBeLessThanOrEqual(LIMITS.maxShutdownMs);

          if (!mode.inPresentationSequence) {
            expect(a.shutdown).toBe(false);
            expect(a.shutdownMs).toBe(0);
          }
          if (mode.reducedMotion) {
            expect(a.displacementPx).toBe(0);
            expect(a.scanlinesAnimated).toBe(false);
            expect(a.flashScheduleMs).toEqual([]);
          }
          if (mode.reducedDistortion) {
            expect(a.glitchBands).toBe(0);
            expect(a.shutdown).toBe(false);
            expect(a.shutdownMs).toBe(0);
            expect(a.audioDistortion).toBe(0);
            expect(a.displacementPx).toBe(0);
            expect(a.flashScheduleMs).toEqual([]);
          }
        }
      }
    }
  }, 30000);

  it('scales monotonically with level in the normal mode', () => {
    const mode: EffectMode = { reducedMotion: false, reducedDistortion: false, inPresentationSequence: true };
    let prev = effectParameters(0, 7, mode);
    for (let level = 1; level <= 100; level += 1) {
      const cur = effectParameters(level, 7, mode);
      expect(cur.displacementPx).toBeGreaterThanOrEqual(prev.displacementPx);
      expect(cur.glitchBands).toBeGreaterThanOrEqual(prev.glitchBands);
      expect(cur.scanlineIntensity).toBeGreaterThanOrEqual(prev.scanlineIntensity);
      expect(cur.flashesPerSecond).toBeGreaterThanOrEqual(prev.flashesPerSecond);
      expect(cur.audioDistortion).toBeGreaterThanOrEqual(prev.audioDistortion);
      prev = cur;
    }
    const top = effectParameters(100, 7, mode);
    expect(top.displacementPx).toBe(LIMITS.maxDisplacementPx);
    expect(top.shutdownMs).toBe(LIMITS.maxShutdownMs);
    expect(effectParameters(0, 7, mode).flashScheduleMs).toEqual([]);
  });

  it('clamps out-of-range levels and keeps caps under custom limits', () => {
    const mode: EffectMode = { reducedMotion: false, reducedDistortion: false, inPresentationSequence: true };
    expect(effectParameters(Number.NaN, 1, mode).level).toBe(0);
    expect(effectParameters(999, 1, mode)).toEqual(effectParameters(100, 1, mode));
    const tight = { ...LIMITS, maxFlashesPerSecond: 1, maxDisplacementPx: 2, maxShutdownMs: 100 };
    const p = effectParameters(100, 5, mode, tight);
    expect(p.displacementPx).toBeLessThanOrEqual(2);
    expect(maxFlashesInAnyWindow(p.flashScheduleMs, 1000)).toBeLessThanOrEqual(1);
    expect(p.shutdownMs).toBeLessThanOrEqual(100);
  });
});
