/**
 * DEAD FREQUENCY ghost-button scheduler (Batch 06; Req 32.3 to 32.10). Pure and deterministic:
 * no React, DOM, clocks, or storage. It lives OUTSIDE the engine: it only reads the engine state
 * and never produces an engine input, so the engine cannot depend on it (Property 40).
 *
 * Eligibility (`isEligible`): a ghost may start only while the session is `playing`, in rounds 4
 * and 5, in the `tuning` or `answering` phase, with no valid playback, pre-roll, manifestation
 * or dialogue active. Everything else (listening, pre-roll, manifestation, interference replay,
 * roundComplete dialogue, finalTransmission, ended, ready, rounds 1 to 3) is suppressed.
 *
 * Time enters only through `ghostDue(..., dtMs)`, which the caller feeds with the same tick
 * deltas as the engine (a pause sends no ticks, so nothing is scheduled while paused).
 *  - The plan of a round is a seeded list of events on that round's "eligible clock", which only
 *    runs while eligible. Events are spaced by at least `ghostMinIntervalMs`.
 *  - A guard of `ghostGuardMs` is re-armed on every ineligible tick (so it counts from the end
 *    of any valid cue, pre-roll, dialogue, and from entering answering) and by a player press.
 *  - A ghost starts at most once per `ghostMinIntervalMs` (start to start).
 */

import { mixSeed, nextInt } from '../../shared/rng';
import { DEFAULT_DEAD_FREQUENCY_CONFIG, SIGNAL_IDS } from './config';
import type { DeadFrequencyConfig, DeadFrequencyState, SoundButton } from './config';
import { maxTickMs } from './engine';

/** Provisional ghost highlight duration. */
export const GHOST_DURATION_MS = 300;

/** Planned events per active round (more than a round can normally consume). */
const PLAN_LENGTH = 6;

/** Distinct salt so the ghost stream never correlates with sequences or the stabilization schedule. */
const GHOST_SALT = 0x67687374;

export interface GhostEvent {
  /** Position on the round's eligible clock (ms) at which the ghost was planned. */
  atMs: number;
  button: SoundButton;
  durationMs: number;
}

export interface GhostSchedulerState {
  seed: number;
  /** Round the plan belongs to, or 0 before the first call. */
  round: number;
  plan: readonly GhostEvent[];
  nextIndex: number;
  /** Time spent eligible in the current round. */
  clockMs: number;
  /** Remaining guard time; no ghost starts while > 0. */
  guardMs: number;
  /** Remaining minimum-interval time since the last ghost start. */
  cooldownMs: number;
}

export interface GhostDueResult {
  schedulerState: GhostSchedulerState;
  start?: GhostEvent;
}

/** Whether a ghost may be scheduled in this engine state (Req 32.4, 32.5). */
export function isEligible(state: Readonly<DeadFrequencyState>): boolean {
  if (state.session !== 'playing') return false;
  if (state.round !== 4 && state.round !== 5) return false;
  if (state.phase !== 'tuning' && state.phase !== 'answering') return false;
  return state.playback === null && state.manifestation === null && state.preRollRemainingMs === null && state.dialogue === null;
}

/** Deterministic plan for `round`: empty for rounds 1 to 3. */
export function buildGhostPlan(
  seed: number,
  round: number,
  config: Readonly<DeadFrequencyConfig> = DEFAULT_DEAD_FREQUENCY_CONFIG,
): GhostEvent[] {
  if (round !== 4 && round !== 5) return [];
  let s = mixSeed(mixSeed(seed, GHOST_SALT), round);
  const plan: GhostEvent[] = [];
  let at = 0;
  for (let i = 0; i < PLAN_LENGTH; i += 1) {
    const gap = nextInt(s, 3001);
    s = gap.seed;
    const pick = nextInt(s, SIGNAL_IDS.length);
    s = pick.seed;
    at += (i === 0 ? config.ghostGuardMs + 1000 : config.ghostMinIntervalMs) + gap.value;
    plan.push({ atMs: at, button: SIGNAL_IDS[pick.value], durationMs: GHOST_DURATION_MS });
  }
  return plan;
}

/** A fresh scheduler for a run. The guard starts armed. */
export function createGhostScheduler(
  seed: number,
  config: Readonly<DeadFrequencyConfig> = DEFAULT_DEAD_FREQUENCY_CONFIG,
): GhostSchedulerState {
  return { seed, round: 0, plan: [], nextIndex: 0, clockMs: 0, guardMs: config.ghostGuardMs, cooldownMs: 0 };
}

/**
 * Advances the scheduler by `dtMs` against the engine state. Returns the next scheduler state and
 * at most one ghost to start. Never reads or changes anything but the scheduler state.
 */
export function ghostDue(
  scheduler: GhostSchedulerState,
  engine: Readonly<DeadFrequencyState>,
  dtMs: number,
  config: Readonly<DeadFrequencyConfig> = DEFAULT_DEAD_FREQUENCY_CONFIG,
): GhostDueResult {
  let s = scheduler;
  if (engine.round !== s.round) {
    s = {
      ...s,
      round: engine.round,
      plan: buildGhostPlan(s.seed, engine.round, config),
      nextIndex: 0,
      clockMs: 0,
      guardMs: config.ghostGuardMs,
    };
  }
  if (!(dtMs > 0)) return { schedulerState: s };
  const dt = Math.min(dtMs, maxTickMs(config));
  const cooldownMs = Math.max(0, s.cooldownMs - dt);

  if (!isEligible(engine)) {
    return { schedulerState: { ...s, cooldownMs, guardMs: config.ghostGuardMs } };
  }

  const guardMs = Math.max(0, s.guardMs - dt);
  const clockMs = s.clockMs + dt;
  const next = s.plan[s.nextIndex];
  if (next !== undefined && guardMs === 0 && cooldownMs === 0 && clockMs >= next.atMs) {
    return {
      schedulerState: { ...s, guardMs, clockMs, cooldownMs: config.ghostMinIntervalMs, nextIndex: s.nextIndex + 1 },
      start: next,
    };
  }
  return { schedulerState: { ...s, guardMs, clockMs, cooldownMs } };
}

/**
 * Records a Sound_Button press: re-arms the guard and cancels every pending (already due) event
 * of the plan (Req 32.9, Property 41).
 */
export function ghostOnPlayerPress(
  scheduler: GhostSchedulerState,
  config: Readonly<DeadFrequencyConfig> = DEFAULT_DEAD_FREQUENCY_CONFIG,
): GhostSchedulerState {
  let nextIndex = scheduler.nextIndex;
  while (nextIndex < scheduler.plan.length && scheduler.plan[nextIndex].atMs <= scheduler.clockMs) nextIndex += 1;
  return { ...scheduler, nextIndex, guardMs: config.ghostGuardMs };
}
