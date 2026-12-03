/**
 * DEAD FREQUENCY stabilization helpers (Batch 06). Pure: no React, DOM, randomness source other
 * than the seeded RNG, clocks, or storage. Req 27.22, 27.23, 27.27, 30.13.
 *
 *   - `buildSchedule`: the deterministic Displacement schedule of one round.
 *   - `warningFor`: the Drift_Warning exposed before the next Displacement.
 *   - `tuningIndicators`: the flags the view needs (aligned, warning, draining, unstable, lock progress).
 */

import { mixSeed, nextInt } from '../../shared/rng';
import type {
  DeadFrequencyConfig,
  DeadFrequencyState,
  Displacement,
  RoundNumber,
} from './config';
import { MAX_FREQUENCY, MIN_FREQUENCY } from './config';
import { signalClarity } from './signal';

/** Distinct salt so the schedule never shares a random stream with the sequences (`mixSeed(seed, N)`). */
export const SCHEDULE_SALT = 0x5ced;

/** Seeded schedule times are multiples of this step (ms) on top of the configured minimums. */
export const SCHEDULE_STEP_MS = 100;

/** Distinct salt of the round-target stream (never shared with sequences or schedules). */
export const TARGETS_SALT = 0x7a46;

type ScheduleConfig = Pick<DeadFrequencyConfig, 'toleranceSteps' | 'stability' | 'difficulty'>;

/**
 * The five seeded round targets (dial units). Zones come from `config.targetZones`:
 * R1 high or low by seed, R2 the opposite zone, R3 center, R4 high or low by seed (independent
 * of R1), R5 the opposite of R4. The value inside each zone is seeded. Pure and deterministic.
 */
export function generateRoundTargets(
  seed: number,
  config: Pick<DeadFrequencyConfig, 'targetZones'>,
): number[] {
  let rng = mixSeed(seed, TARGETS_SALT);
  const draw = (maxExclusive: number): number => {
    const result = nextInt(rng, maxExclusive);
    rng = result.seed;
    return result.value;
  };
  const { low, center, high } = config.targetZones;
  const firstHigh = draw(2) === 1;
  const fourthHigh = draw(2) === 1;
  const zones = [
    firstHigh ? high : low,
    firstHigh ? low : high,
    center,
    fourthHigh ? high : low,
    fourthHigh ? low : high,
  ];
  return zones.map((zone) => zone.min + draw(zone.max - zone.min + 1));
}

/**
 * Keeps `tuner` when it is at least `minDistance` from `target`; otherwise moves it to the
 * nearest position that is `minDistance` away, preferring the side it is already on (the
 * upper side when equal), and switching side only when that side does not fit the dial.
 * Result is clamped to the dial range. Pure and deterministic.
 */
export function placeDial(tuner: number, target: number, minDistance: number): number {
  if (Math.abs(tuner - target) >= minDistance) return tuner;
  const above = target + minDistance;
  const below = target - minDistance;
  const preferAbove = tuner >= target;
  if (preferAbove) return above <= MAX_FREQUENCY ? above : Math.max(MIN_FREQUENCY, below);
  return below >= MIN_FREQUENCY ? below : Math.min(MAX_FREQUENCY, above);
}

/**
 * Builds the Displacement schedule of `round` for a run seed and the round's starting
 * Active_Target (`baseTarget` here is the round's assigned target, not the MHz base). Pure and
 * deterministic in (seed, round, baseTarget, config). Drift is applied relative to that target and
 * always stays inside the safe range.
 *
 * - count: seeded in `minDisplacements..maxDisplacements` (round 1: none, round 2: exactly 1);
 * - time: the first at `firstDisplacementMs` plus seeded jitter, then every next one at least
 *   `minDisplacementIntervalMs` (plus seeded jitter) after the previous, in 100 ms steps;
 * - magnitude: seeded in `minDelta..maxDelta`;
 * - direction: seeded, reflected to the opposite direction when the preferred one would leave
 *   `[tolerance, 100 - tolerance]`, so every Active_Target stays reachable. If neither side fits
 *   (only possible with a configuration rejected by `validateConfig`) the target is clamped.
 */
export function buildSchedule(
  seed: number,
  round: RoundNumber,
  baseTarget: number,
  config: ScheduleConfig,
): Displacement[] {
  const difficulty = config.difficulty[round];
  const { stability } = config;
  const low = Math.max(MIN_FREQUENCY, config.toleranceSteps);
  const high = Math.min(MAX_FREQUENCY, MAX_FREQUENCY - config.toleranceSteps);
  let rng = mixSeed(mixSeed(seed, SCHEDULE_SALT), round);
  const draw = (maxExclusive: number): number => {
    const result = nextInt(rng, maxExclusive);
    rng = result.seed;
    return result.value;
  };
  const jitterSteps = Math.floor(stability.intervalJitterMs / SCHEDULE_STEP_MS) + 1;

  const countSpan = difficulty.maxDisplacements - difficulty.minDisplacements + 1;
  const count = difficulty.minDisplacements + draw(countSpan);
  const schedule: Displacement[] = [];
  let atMs = 0;
  let target = baseTarget;
  for (let i = 0; i < count; i += 1) {
    const base = i === 0 ? stability.firstDisplacementMs : stability.minDisplacementIntervalMs;
    atMs = (i === 0 ? 0 : atMs) + base + draw(jitterSteps) * SCHEDULE_STEP_MS;
    const magnitude = difficulty.minDelta + draw(difficulty.maxDelta - difficulty.minDelta + 1);
    const direction = draw(2) === 0 ? -1 : 1;
    let next = target + direction * magnitude;
    if (next < low || next > high) next = target - direction * magnitude;
    if (next < low || next > high) next = Math.min(high, Math.max(low, next));
    schedule.push({ atMs, delta: next - target, target: next });
    target = next;
  }
  return schedule;
}

/**
 * [3.22] The Active_Target a Displacement actually applies, given the live dial. The scheduled
 * target is used unless it would put the dial inside the lock window (a free, immediate lock).
 * Then the move is mirrored around the previous target (same magnitude, opposite direction) when
 * that stays in the safe range and is not locked either; otherwise the target is placed
 * `minInitialDistance` away from the dial (see `placeDial`), clamped to the safe range.
 * Pure and deterministic.
 */
export function guardedDisplacementTarget(
  tuner: number,
  previousTarget: number,
  scheduled: Displacement,
  config: Pick<DeadFrequencyConfig, 'toleranceSteps' | 'clarityFalloffSteps' | 'lockThreshold' | 'minInitialDistance'>,
): number {
  const locked = (target: number): boolean =>
    signalClarity(tuner, target, { falloffSteps: config.clarityFalloffSteps }) >= config.lockThreshold;
  if (!locked(scheduled.target)) return scheduled.target;
  const low = Math.max(MIN_FREQUENCY, config.toleranceSteps);
  const high = Math.min(MAX_FREQUENCY, MAX_FREQUENCY - config.toleranceSteps);
  const mirrored = previousTarget - scheduled.delta;
  if (mirrored >= low && mirrored <= high && !locked(mirrored)) return mirrored;
  const away = placeDial(scheduled.target, tuner, config.minInitialDistance);
  return Math.min(high, Math.max(low, away));
}

/**
 * The Drift_Warning for the next unapplied Displacement: `{ remainingMs }` once the stabilization
 * clock is within the warning lead of it, else null.
 */
export function warningFor(
  schedule: readonly Displacement[],
  applied: number,
  stabilizationMs: number,
  warningLeadMs: number,
): { remainingMs: number } | null {
  const next = schedule[applied];
  if (next === undefined) return null;
  const remainingMs = next.atMs - stabilizationMs;
  return remainingMs > 0 && remainingMs <= warningLeadMs ? { remainingMs } : null;
}

export interface TuningIndicators {
  /** The tuner is inside the tolerance window of the Active_Target. */
  aligned: boolean;
  /** A Drift_Warning is active. */
  driftWarning: boolean;
  /** The Connection_Stability is currently draining. */
  draining: boolean;
  /** The Connection_Stability is below `stability.unstableBelow`. */
  unstable: boolean;
  /** Lock progress 0..1 (hold timer over the hold duration). */
  lockProgress: number;
}

/** Pure view helper: the tuning flags of a state. Only meaningful while `phase === 'tuning'`. */
export function tuningIndicators(
  state: Pick<
    DeadFrequencyState,
    | 'phase'
    | 'tuner'
    | 'target'
    | 'holdMs'
    | 'stability'
    | 'driftWarning'
    | 'displacementsApplied'
    | 'graceRemainingMs'
  >,
  config: Pick<DeadFrequencyConfig, 'clarityFalloffSteps' | 'lockThreshold' | 'lockHoldMs' | 'stability'>,
): TuningIndicators {
  const tuning = state.phase === 'tuning';
  const aligned =
    signalClarity(state.tuner, state.target, { falloffSteps: config.clarityFalloffSteps }) >= config.lockThreshold;
  return {
    aligned,
    driftWarning: tuning && state.driftWarning !== null,
    draining: tuning && !aligned && state.displacementsApplied >= 1 && state.graceRemainingMs <= 0,
    unstable: tuning && state.stability < config.stability.unstableBelow,
    lockProgress: Math.min(1, Math.max(0, state.holdMs / config.lockHoldMs)),
  };
}
