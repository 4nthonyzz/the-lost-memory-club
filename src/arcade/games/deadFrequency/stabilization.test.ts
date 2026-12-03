/**
 * Stabilization schedule and tuning-indicator helpers (Batch 06; Req 27.22, 27.23, 27.27, 27.28;
 * Property 48). The schedule is pure, so every property runs over seeds, rounds and base targets.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import { nextInt } from '../../shared/rng';
import { DEFAULT_DEAD_FREQUENCY_CONFIG } from './config';
import type { RoundNumber } from './config';
import { init, step as engineStep } from './engine';

/** DF Lost Signal (Task 3.14): the lock enters `stabilized`; this local `step` plays the controller role and forwards `narrativeDone` at once, so these post-lock tests are unchanged. */
const step: typeof engineStep = (state, input, config) => {
  const next = engineStep(state, input, config);
  return next.phase === 'stabilized' ? engineStep(next, { kind: 'narrativeDone' }, config) : next;
};
import { SCHEDULE_STEP_MS, buildSchedule, tuningIndicators, warningFor } from './stabilization';

const ITERATIONS = DEFAULT_SHARED_LIMITS.propertyIterations;
const CFG = DEFAULT_DEAD_FREQUENCY_CONFIG;
const ROUNDS: readonly RoundNumber[] = [1, 2, 3, 4, 5];
const LOW = CFG.toleranceSteps;
const HIGH = 100 - CFG.toleranceSteps;

function seeds(): number[] {
  const out: number[] = [];
  let seed = 9001;
  for (let i = 0; i < ITERATIONS; i += 1) {
    const r = nextInt(seed, 2147483647);
    out.push(r.value);
    seed = r.seed;
  }
  return out;
}

describe('buildSchedule', () => {
  it('is deterministic per seed, round and base target', () => {
    for (const seed of seeds()) {
      for (const round of ROUNDS) {
        const a = buildSchedule(seed, round, 62, CFG);
        const b = buildSchedule(seed, round, 62, CFG);
        expect(a).toEqual(b);
      }
    }
  });

  it('depends on the seed and the round', () => {
    const keys = new Set<string>();
    for (const seed of seeds()) keys.add(JSON.stringify(buildSchedule(seed, 4, 62, CFG)));
    expect(keys.size).toBeGreaterThan(20);
    const rounds = new Set(ROUNDS.map((round) => JSON.stringify(buildSchedule(77, round, 62, CFG))));
    expect(rounds.size).toBeGreaterThan(2);
  });

  it('has no displacements in round 1 and exactly one in round 2', () => {
    for (const seed of seeds()) {
      expect(buildSchedule(seed, 1, 62, CFG)).toEqual([]);
      expect(buildSchedule(seed, 2, 62, CFG)).toHaveLength(1);
    }
  });

  it('draws the count within the round bound and reaches every allowed count', () => {
    const seen: Record<number, Set<number>> = { 3: new Set(), 4: new Set(), 5: new Set() };
    for (const seed of seeds()) {
      for (const round of [3, 4, 5] as const) {
        const count = buildSchedule(seed, round, 62, CFG).length;
        expect(count).toBeGreaterThanOrEqual(CFG.difficulty[round].minDisplacements);
        expect(count).toBeLessThanOrEqual(CFG.difficulty[round].maxDisplacements);
        seen[round].add(count);
      }
    }
    expect([...seen[3]].sort()).toEqual([1, 2]);
    expect([...seen[4]].sort()).toEqual([1, 2, 3]);
    expect([...seen[5]].sort()).toEqual([1, 2, 3]);
  });

  it('keeps magnitudes in the round range and times at the minimum interval (base target 62)', () => {
    for (const seed of seeds()) {
      for (const round of [2, 3, 4, 5] as const) {
        const schedule = buildSchedule(seed, round, 62, CFG);
        let previousAt: number | null = null;
        let previousTarget = 62;
        for (const entry of schedule) {
          expect(Math.abs(entry.delta)).toBeGreaterThanOrEqual(CFG.difficulty[round].minDelta);
          expect(Math.abs(entry.delta)).toBeLessThanOrEqual(CFG.difficulty[round].maxDelta);
          expect(entry.target).toBe(previousTarget + entry.delta);
          if (previousAt === null) {
            expect(entry.atMs).toBeGreaterThanOrEqual(CFG.stability.firstDisplacementMs);
            expect(entry.atMs).toBeGreaterThanOrEqual(CFG.stability.warningLeadMs);
          } else {
            expect(entry.atMs - previousAt).toBeGreaterThanOrEqual(CFG.stability.minDisplacementIntervalMs);
          }
          expect(entry.atMs % SCHEDULE_STEP_MS).toBe(0);
          previousAt = entry.atMs;
          previousTarget = entry.target;
        }
      }
    }
  });

  it('keeps every Active_Target inside [tolerance, 100 - tolerance] and reachable for every base target', () => {
    for (const seed of seeds().slice(0, 30)) {
      for (let base = 0; base <= 100; base += 1) {
        for (const round of [2, 3, 4, 5] as const) {
          const schedule = buildSchedule(seed, round, base, CFG);
          expect(schedule.length).toBeGreaterThanOrEqual(1);
          for (const entry of schedule) {
            expect(entry.target).toBeGreaterThanOrEqual(LOW);
            expect(entry.target).toBeLessThanOrEqual(HIGH);
            expect(Number.isInteger(entry.target)).toBe(true);
            expect(entry.delta).not.toBe(0);
          }
        }
      }
    }
    // Bounded workload (seeds x targets x rounds); local timeout only.
  }, 30000);

  it('reflects the direction at the edges (base 97 moves down, base 3 moves up)', () => {
    for (const seed of seeds()) {
      for (const round of [2, 3, 4, 5] as const) {
        expect(buildSchedule(seed, round, 97, CFG)[0].delta).toBeLessThan(0);
        expect(buildSchedule(seed, round, 3, CFG)[0].delta).toBeGreaterThan(0);
      }
    }
  });
});

describe('warningFor', () => {
  const schedule = [
    { atMs: 4000, delta: 10, target: 72 },
    { atMs: 7000, delta: -8, target: 64 },
  ];

  it('is null before the lead, then counts down, and null once every displacement is applied', () => {
    expect(warningFor(schedule, 0, 0, 1000)).toBeNull();
    expect(warningFor(schedule, 0, 2999, 1000)).toBeNull();
    expect(warningFor(schedule, 0, 3000, 1000)).toEqual({ remainingMs: 1000 });
    expect(warningFor(schedule, 0, 3900, 1000)).toEqual({ remainingMs: 100 });
    expect(warningFor(schedule, 0, 4000, 1000)).toBeNull(); // due: the engine applies it, no warning remains
    expect(warningFor(schedule, 1, 4100, 1000)).toBeNull();
    expect(warningFor(schedule, 1, 6000, 1000)).toEqual({ remainingMs: 1000 });
    expect(warningFor(schedule, 2, 9000, 1000)).toBeNull();
  });
});

describe('tuningIndicators', () => {
  function tuning(seed = 3) {
    return step(init(seed), { kind: 'start' });
  }

  it('reports alignment, lock progress and the unstable threshold', () => {
    const s = tuning();
    const far = tuningIndicators(s, CFG);
    expect(far.aligned).toBe(false);
    expect(far.lockProgress).toBe(0);
    expect(far.driftWarning).toBe(false);
    expect(far.draining).toBe(false);
    expect(far.unstable).toBe(false);

    const aligned = tuningIndicators({ ...s, tuner: s.target, holdMs: 750 }, CFG);
    expect(aligned.aligned).toBe(true);
    expect(aligned.lockProgress).toBe(0.5);
    expect(tuningIndicators({ ...s, holdMs: 99999 }, CFG).lockProgress).toBe(1);

    expect(tuningIndicators({ ...s, stability: 30 }, CFG).unstable).toBe(false);
    expect(tuningIndicators({ ...s, stability: 29.9 }, CFG).unstable).toBe(true);
  });

  it('reports the warning and the drain only while tuning', () => {
    const s = tuning();
    const warned = { ...s, driftWarning: { remainingMs: 400 } };
    expect(tuningIndicators(warned, CFG).driftWarning).toBe(true);
    expect(tuningIndicators({ ...warned, phase: 'listening' }, CFG).driftWarning).toBe(false);

    const draining = { ...s, displacementsApplied: 1, graceRemainingMs: 0 };
    expect(tuningIndicators(draining, CFG).draining).toBe(true);
    expect(tuningIndicators({ ...draining, graceRemainingMs: 1 }, CFG).draining).toBe(false);
    expect(tuningIndicators({ ...draining, displacementsApplied: 0 }, CFG).draining).toBe(false);
    expect(tuningIndicators({ ...draining, tuner: s.target }, CFG).draining).toBe(false);
    expect(tuningIndicators({ ...draining, phase: 'answering' }, CFG).draining).toBe(false);
  });
});
