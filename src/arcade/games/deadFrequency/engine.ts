/**
 * DEAD FREQUENCY engine. Pure and deterministic: no React, DOM, Math.random, clocks, or storage.
 * Time only enters through `tick` inputs. Req 27 to 30, 31.11, 33.1.
 *
 * Phase machine (observable phases; `evaluating` is resolved inside the `confirm` step and is
 * never held across inputs):
 *   ready/tuning --start--> playing/tuning (round 1 stabilization)
 *   tuning --stability 0, errors 1 or 2--> tuning (same round restarts, same sequence)
 *   tuning --stability 0, error 3--> lost/ended
 *   tuning --lock: clarity >= lockThreshold held for lockHoldMs (1500 ms) after the last
 *           Displacement (the `connected` event)--> stabilized
 *   stabilized --narrativeDone--> listening (prepare: manifestation and pre-roll, then playback)
 *   listening --sequence finished--> answering (empty buffer)
 *   answering --replay--> listening (same sequence, empty buffer)
 *   answering --confirm, complete buffer, correct, rounds 1-4--> roundComplete (dialogue gate)
 *   roundComplete --advance, after dialogueMinMs of ticks--> tuning (next round)
 *   answering --confirm, complete buffer, correct, round 5--> won/finalTransmission (score 100)
 *   answering --confirm, wrong, errors 1 or 2--> interference (same sequence) --finished--> answering
 *   answering --confirm, wrong, error 3--> lost/ended (no replay)
 *
 * Stabilization (Batch 06, inside `tuning` only):
 *   - Every round starts in `tuning` with the dial where it is, the Active_Target reset to the
 *     base Tuning_Target, stability reset to its initial value, and the round's seeded schedule
 *     (`stabilization.ts`) started on the stabilization clock. Round 1 has no Displacements and
 *     no drain.
 *   - The stabilization clock, warning, grace, drain, recovery, and hold advance only on ticks
 *     while `tuning` (a pause sends no ticks). They are frozen in every other phase.
 *   - Stability drains only after the first Displacement and once the grace interval after the
 *     latest one has passed, while the dial is outside the tolerance window of the Active_Target,
 *     and recovers inside it. Reaching 0 is a connection failure (exactly one error).
 *   - The lock needs the hold duration inside the window AFTER the last scheduled Displacement
 *     (the hold timer does not run before that), and every Displacement resets it.
 *
 * Timing semantics of playback:
 *   - Before EVERY valid playback (after the tuning lock, after an incorrect confirm that replays
 *     the same sequence, after a manual replay, and after the manifestation window of rounds 4
 *     and 5) an inactive pre-playback interval of `preRollMs` runs (Req 29.14 to 29.16). It is
 *     the first part of `listening` or `interference`, tracked by `preRollRemainingMs` (not a new
 *     phase). No cue is lit, answer input is ignored, and it advances only through ticks.
 *     Leftover time at its end is discarded, so the first cue always starts at elapsed 0. Rounds
 *     4 and 5 run the manifestation window first (after the lock), then the pre-roll, then playback.
 *   - Playback entry i occupies `cueOnMs + cueGapMs`: lit for the first `cueOnMs`, then dark for
 *     `cueGapMs`. The trailing gap of the last entry is also played before `answering` begins.
 *   - A tick that crosses a boundary carries the remainder into the next segment; leftover time
 *     at the end of a manifestation window or at the end of playback is discarded.
 *   - Each tick is capped at `maxTickMs(config)` (defense in depth for pause/resume, Req 27.14).
 */

import { clampScore, isTerminal } from '../../shared/session';
import { mixSeed, nextInt } from '../../shared/rng';
import {
  DEFAULT_DEAD_FREQUENCY_CONFIG,
  INCOMPLETE_HINT,
  MAX_FREQUENCY,
  MIN_FREQUENCY,
  SIGNAL_IDS,
  sanitizeTarget,
  validateConfig,
} from './config';
import type {
  DeadFrequencyConfig,
  DeadFrequencyInput,
  DeadFrequencyState,
  SoundButton,
} from './config';
import { generateSequences } from './sequence';
import { adjustFrequency, signalClarity } from './signal';
import {
  buildSchedule,
  generateRoundTargets,
  guardedDisplacementTarget,
  placeDial,
  warningFor,
} from './stabilization';

/** Largest dt (ms) one tick may carry. The effective cap is `maxTickMs(config)`. */
export const MAX_TICK_MS = 100;

/** Upper bound of the Connection_Stability meter. */
const MAX_STABILITY = 100;

type Round = DeadFrequencyState['round'];
type Playback = NonNullable<DeadFrequencyState['playback']>;

/** Effective per-tick dt cap: at most 100 ms and never above one cue or one gap. */
export function maxTickMs(config: Readonly<DeadFrequencyConfig> = DEFAULT_DEAD_FREQUENCY_CONFIG): number {
  return Math.min(MAX_TICK_MS, config.cueOnMs, config.cueGapMs);
}

function resolveConfig(config: Readonly<DeadFrequencyConfig>): Readonly<DeadFrequencyConfig> {
  return config === DEFAULT_DEAD_FREQUENCY_CONFIG ? config : validateConfig(config);
}

/**
 * The lock predicate: clarity with neutral modifiers is at or above `lockThreshold`. Round
 * modifiers are presentation shaping and never move the lock window (the default config keeps the
 * old +-3 window: clarity 0.9 at distance 3).
 */
export function isLocked(tuned: number, target: number, cfg: Readonly<DeadFrequencyConfig>): boolean {
  return signalClarity(tuned, target, { falloffSteps: cfg.clarityFalloffSteps }) >= cfg.lockThreshold;
}

/**
 * View-facing clarity (0..1) of a state: the only signal quality the engine exposes (the target
 * stays hidden in state selectors). Round modifiers narrow the falloff: an active drift warning,
 * lost stability, and interference growing with the round (0 in round 1, up to 1 in round 5).
 */
export function clarityOf(
  state: Readonly<DeadFrequencyState>,
  config: Readonly<DeadFrequencyConfig> = DEFAULT_DEAD_FREQUENCY_CONFIG,
): number {
  return signalClarity(state.tuner, state.target, {
    falloffSteps: config.clarityFalloffSteps,
    drift: state.driftWarning !== null ? 1 : 0,
    stabilityLoss: 1 - Math.min(1, Math.max(0, state.stability / MAX_STABILITY)),
    interference: (state.round - 1) / 4,
  });
}

/** True for the transition that emits the `connected` event (the tuning lock was reached). */
export function connectedEvent(prev: Readonly<DeadFrequencyState>, next: Readonly<DeadFrequencyState>): boolean {
  return prev.phase === 'tuning' && next.phase === 'stabilized';
}

/**
 * The eight round phases of the DF Lost Signal redesign, derived from the state. `incoming` is
 * owned by the controller (the engine never holds it) and `reaction` is `roundComplete`.
 */
export type RoundPhaseName =
  | 'tuning'
  | 'stabilized'
  | 'prepare'
  | 'playback'
  | 'input'
  | 'evaluate'
  | 'reaction'
  | 'finished';

export function roundPhaseOf(state: Readonly<DeadFrequencyState>): RoundPhaseName {
  switch (state.phase) {
    case 'tuning':
      return 'tuning';
    case 'stabilized':
      return 'stabilized';
    case 'listening':
    case 'interference':
      return state.manifestation !== null || state.preRollRemainingMs !== null ? 'prepare' : 'playback';
    case 'answering':
      return 'input';
    case 'evaluating':
      return 'evaluate';
    case 'roundComplete':
      return 'reaction';
    default:
      return 'finished';
  }
}

/** Removes floating-point dust from the stability meter (four decimals are far below any rule). */
function tidy(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/**
 * Deterministic starting tuner of round 1: a seeded value in 0..100 from `mixSeed(seed, 0)`,
 * then moved to at least `minInitialDistance` from the round target (see `placeDial`).
 */
function startingTuner(seed: number, target: number, cfg: Readonly<DeadFrequencyConfig>): number {
  const draw = nextInt(mixSeed(seed, 0), MAX_FREQUENCY - MIN_FREQUENCY + 1).value;
  return placeDial(draw, target, cfg.minInitialDistance);
}

type TuningFields = Pick<
  DeadFrequencyState,
  | 'target'
  | 'holdMs'
  | 'stability'
  | 'stabilizationMs'
  | 'schedule'
  | 'displacementsApplied'
  | 'driftWarning'
  | 'graceRemainingMs'
>;

/** The stabilization fields at the start of `round`'s tuning (also used to restart a round). */
function tuningFields(
  seed: number,
  round: Round,
  baseTarget: number,
  cfg: Readonly<DeadFrequencyConfig>,
): TuningFields {
  const schedule = buildSchedule(seed, round, baseTarget, cfg);
  return {
    target: baseTarget,
    holdMs: 0,
    stability: cfg.stability.initial,
    stabilizationMs: 0,
    schedule,
    displacementsApplied: 0,
    driftWarning: warningFor(schedule, 0, 0, cfg.stability.warningLeadMs),
    graceRemainingMs: 0,
  };
}

/**
 * Creates a `ready` state in the tuning phase. `tuningTarget` is the optional narrative
 * override; invalid values fall back to the configured default (Req 27.2, 27.4).
 */
export function init(
  seed: number,
  config: Readonly<DeadFrequencyConfig> = DEFAULT_DEAD_FREQUENCY_CONFIG,
  tuningTarget?: unknown,
): DeadFrequencyState {
  const cfg = resolveConfig(config);
  // The narrative base only feeds the MHz conversion; the round targets are seeded separately.
  const baseTarget = sanitizeTarget(tuningTarget, cfg);
  const roundTargets = generateRoundTargets(seed, cfg);
  return {
    session: 'ready',
    phase: 'tuning',
    rngSeed: seed,
    sequences: generateSequences(seed, cfg),
    round: 1,
    tuner: startingTuner(seed, roundTargets[0], cfg),
    ...tuningFields(seed, 1, roundTargets[0], cfg),
    baseTarget,
    roundTargets,
    buffer: [],
    errors: 0,
    score: 0,
    pointsAwarded: [false, false, false, false, false],
    playback: null,
    hint: null,
    message: null,
    manifestation: null,
    preRollRemainingMs: null,
    dialogue: null,
    deliveredDialogue: [false, false, false, false, false],
    connectionFailure: null,
  };
}

/** The sequence of the current round. */
export function currentSequence(state: DeadFrequencyState): readonly SoundButton[] {
  return state.sequences[state.round - 1];
}

/**
 * Enters the inactive pre-playback interval of `phase` (Req 29.14): no cue lit, empty buffer,
 * `preRollRemainingMs` set to the configured length.
 */
function enterPreRoll(
  state: DeadFrequencyState,
  phase: 'listening' | 'interference',
  cfg: Readonly<DeadFrequencyConfig>,
): DeadFrequencyState {
  return {
    ...state,
    phase,
    buffer: [],
    playback: null,
    manifestation: null,
    preRollRemainingMs: cfg.preRollMs,
  };
}

/** Ends the pre-playback interval: playback starts at index 0 with the first cue lit. */
function startPlayback(state: DeadFrequencyState): DeadFrequencyState {
  const playback: Playback = {
    index: 0,
    elapsedMs: 0,
    cue: state.sequences[state.round - 1][0] ?? null,
  };
  return { ...state, buffer: [], playback, manifestation: null, preRollRemainingMs: null };
}

/**
 * Starts `round` in the tuning phase: the dial stays where it is unless it is closer than
 * `minInitialDistance` to the round's seeded target (then it moves, keeping its side when it can),
 * the Active_Target returns to that round's assigned target (so a retune keeps it), stability returns to its initial value, and the round's schedule starts
 * from its beginning. Used for every round start and for the restart after a connection failure.
 */
function startTuning(
  state: DeadFrequencyState,
  round: Round,
  cfg: Readonly<DeadFrequencyConfig>,
): DeadFrequencyState {
  const roundTarget = state.roundTargets[round - 1];
  return {
    ...state,
    round,
    phase: 'tuning',
    buffer: [],
    playback: null,
    manifestation: null,
    preRollRemainingMs: null,
    dialogue: null,
    hint: null,
    // The dial keeps its position when it is far enough from the new target, else it moves.
    tuner: placeDial(state.tuner, roundTarget, cfg.minInitialDistance),
    ...tuningFields(state.rngSeed, round, roundTarget, cfg),
  };
}

/**
 * Ends tuning at the lock: the manifestation window first for rounds 4 and 5 (when configured),
 * else the pre-roll, then playback.
 */
function beginListening(state: DeadFrequencyState, cfg: Readonly<DeadFrequencyConfig>): DeadFrequencyState {
  const base: DeadFrequencyState = { ...state };
  const round = state.round;
  if ((round === 4 || round === 5) && cfg.manifestationLeadMs > 0) {
    return {
      ...base,
      phase: 'listening',
      buffer: [],
      playback: null,
      manifestation: { round, remainingMs: cfg.manifestationLeadMs },
      preRollRemainingMs: null,
    };
  }
  return enterPreRoll(base, 'listening', cfg);
}

/**
 * The lock was reached (the `connected` event): the state waits in `stabilized` for the
 * controller's `narrativeDone` input. No cue plays and no answer is accepted here, and knob
 * input is ignored, so tuning and memorization never overlap.
 */
function connect(state: DeadFrequencyState, cfg: Readonly<DeadFrequencyConfig>): DeadFrequencyState {
  return {
    ...state,
    phase: 'stabilized',
    holdMs: cfg.lockHoldMs,
    driftWarning: null,
    connectionFailure: null,
    message: state.message === cfg.messages.connectionLost ? null : state.message,
    buffer: [],
    playback: null,
    manifestation: null,
    preRollRemainingMs: null,
  };
}

/** Leaves `stabilized` (the round line is done): the prepare phase starts. Ignored elsewhere. */
function narrativeDone(state: DeadFrequencyState, cfg: Readonly<DeadFrequencyConfig>): DeadFrequencyState {
  if (state.phase !== 'stabilized') return state;
  return beginListening(state, cfg);
}

function totalScore(awarded: readonly boolean[], cfg: Readonly<DeadFrequencyConfig>): number {
  let sum = 0;
  awarded.forEach((done, i) => {
    if (done) sum += cfg.roundPoints[i];
  });
  return clampScore(sum);
}

/**
 * A connection failure (stability reached 0 while tuning): exactly one error, score and awarded
 * rounds kept. Below the maximum the same round restarts (same sequence, fresh schedule and
 * stability, no dialogue delivered again); at the maximum the run is lost.
 */
function failConnection(state: DeadFrequencyState, cfg: Readonly<DeadFrequencyConfig>): DeadFrequencyState {
  const errors = state.errors + 1;
  if (errors >= cfg.maxErrors) {
    return {
      ...state,
      session: 'lost',
      phase: 'ended',
      errors,
      stability: 0,
      driftWarning: null,
      hint: null,
      message: cfg.messages.terminated,
      connectionFailure: errors,
      playback: null,
      manifestation: null,
      preRollRemainingMs: null,
      dialogue: null,
    };
  }
  return {
    ...startTuning(state, state.round, cfg),
    errors,
    message: cfg.messages.connectionLost,
    connectionFailure: errors,
  };
}

/**
 * Advances the stabilization of the tuning phase by `seg` ms with a constant target and tuner:
 * clock, grace, stability (drain or recovery), and hold timer.
 */
function advanceSegment(
  state: DeadFrequencyState,
  seg: number,
  cfg: Readonly<DeadFrequencyConfig>,
): DeadFrequencyState {
  if (seg <= 0) return state;
  const aligned = isLocked(state.tuner, state.target, cfg);
  const graceUsed = Math.min(seg, state.graceRemainingMs);
  let stability = state.stability;
  if (aligned) {
    stability = Math.min(MAX_STABILITY, stability + (cfg.stability.recoverPerSec * seg) / 1000);
  } else if (state.displacementsApplied >= 1) {
    const drainMs = seg - graceUsed;
    if (drainMs > 0) {
      stability = Math.max(0, stability - (cfg.difficulty[state.round].drainPerSec * drainMs) / 1000);
    }
  }
  let holdMs = state.holdMs;
  if (!aligned) holdMs = 0;
  else if (state.displacementsApplied >= state.schedule.length) holdMs += seg;
  return {
    ...state,
    stabilizationMs: state.stabilizationMs + seg,
    graceRemainingMs: state.graceRemainingMs - graceUsed,
    stability: tidy(stability),
    holdMs,
  };
}

function tickTuning(state: DeadFrequencyState, dt: number, cfg: Readonly<DeadFrequencyConfig>): DeadFrequencyState {
  let s = state;
  let remaining = dt;
  while (remaining > 0) {
    const next = s.schedule[s.displacementsApplied];
    let seg = remaining;
    let displace = false;
    if (next !== undefined) {
      const until = Math.max(0, next.atMs - s.stabilizationMs);
      if (until <= seg) {
        seg = until;
        displace = true;
      }
    }
    s = advanceSegment(s, seg, cfg);
    if (s.stability <= 0) return failConnection(s, cfg);
    if (displace && next !== undefined) {
      // The Displacement moves the Active_Target (never onto the live dial: no free lock), starts
      // the grace interval, and resets the hold.
      s = {
        ...s,
        target: guardedDisplacementTarget(s.tuner, s.target, next, cfg),
        displacementsApplied: s.displacementsApplied + 1,
        graceRemainingMs: cfg.stability.graceMs,
        holdMs: 0,
      };
    }
    remaining -= seg;
  }
  const driftWarning = warningFor(s.schedule, s.displacementsApplied, s.stabilizationMs, cfg.stability.warningLeadMs);
  if (s.holdMs >= cfg.lockHoldMs) return connect({ ...s, driftWarning }, cfg);
  return { ...s, driftWarning };
}

function tickDialogue(state: DeadFrequencyState, dt: number, cfg: Readonly<DeadFrequencyConfig>): DeadFrequencyState {
  if (state.dialogue === null || state.dialogue.elapsedMs >= cfg.dialogueMinMs) return state;
  const elapsedMs = Math.min(cfg.dialogueMinMs, state.dialogue.elapsedMs + dt);
  return { ...state, dialogue: { round: state.dialogue.round, elapsedMs } };
}

function tickManifestation(
  state: DeadFrequencyState,
  manifestation: NonNullable<DeadFrequencyState['manifestation']>,
  dt: number,
  cfg: Readonly<DeadFrequencyConfig>,
): DeadFrequencyState {
  const remainingMs = manifestation.remainingMs - dt;
  if (remainingMs <= 0) return enterPreRoll(state, 'listening', cfg);
  return { ...state, manifestation: { round: manifestation.round, remainingMs } };
}

function tickPreRoll(state: DeadFrequencyState, preRollRemainingMs: number, dt: number): DeadFrequencyState {
  const remaining = preRollRemainingMs - dt;
  if (remaining <= 0) return startPlayback(state);
  return { ...state, preRollRemainingMs: remaining };
}

function tickPlayback(
  state: DeadFrequencyState,
  playback: Playback,
  dt: number,
  cfg: Readonly<DeadFrequencyConfig>,
): DeadFrequencyState {
  const sequence = state.sequences[state.round - 1];
  const slot = cfg.cueOnMs + cfg.cueGapMs;
  let index = playback.index;
  let elapsedMs = playback.elapsedMs + dt;
  while (elapsedMs >= slot) {
    elapsedMs -= slot;
    index += 1;
    if (index >= sequence.length) {
      return { ...state, phase: 'answering', buffer: [], playback: null };
    }
  }
  const cue = elapsedMs < cfg.cueOnMs ? sequence[index] : null;
  return { ...state, playback: { index, elapsedMs, cue } };
}

function tick(state: DeadFrequencyState, rawDt: number, cfg: Readonly<DeadFrequencyConfig>): DeadFrequencyState {
  if (!(rawDt > 0)) return state;
  const dt = Math.min(rawDt, maxTickMs(cfg));
  switch (state.phase) {
    case 'tuning':
      return tickTuning(state, dt, cfg);
    case 'roundComplete':
      return tickDialogue(state, dt, cfg);
    case 'listening':
    case 'interference':
      if (state.manifestation !== null) return tickManifestation(state, state.manifestation, dt, cfg);
      if (state.preRollRemainingMs !== null) return tickPreRoll(state, state.preRollRemainingMs, dt);
      if (state.playback !== null) return tickPlayback(state, state.playback, dt, cfg);
      return state;
    default:
      return state;
  }
}

/** Tunes by `delta` (clamped). Leaving the tolerance window resets the hold timer at once. */
function tune(state: DeadFrequencyState, delta: number, cfg: Readonly<DeadFrequencyConfig>): DeadFrequencyState {
  if (state.phase !== 'tuning' || !Number.isFinite(delta)) return state;
  const tuner = adjustFrequency(state.tuner, delta);
  if (tuner === state.tuner) return state;
  const holdMs = isLocked(tuner, state.target, cfg) ? state.holdMs : 0;
  return { ...state, tuner, holdMs };
}

/**
 * Leaves the dialogue gate once the minimum readable interval has elapsed (ticks only) and
 * starts the next round's tuning. Ignored in every other state or before the interval.
 */
function advance(state: DeadFrequencyState, cfg: Readonly<DeadFrequencyConfig>): DeadFrequencyState {
  if (state.phase !== 'roundComplete' || state.dialogue === null) return state;
  if (state.dialogue.elapsedMs < cfg.dialogueMinMs) return state;
  return startTuning(state, (state.dialogue.round + 1) as Round, cfg);
}

/** Buffer edits clear the incomplete-confirm hint. */
function withBuffer(state: DeadFrequencyState, buffer: SoundButton[]): DeadFrequencyState {
  return { ...state, buffer, hint: null };
}

function confirm(state: DeadFrequencyState, cfg: Readonly<DeadFrequencyConfig>): DeadFrequencyState {
  const sequence = state.sequences[state.round - 1];
  if (state.buffer.length !== sequence.length) {
    return state.hint === INCOMPLETE_HINT ? state : { ...state, hint: INCOMPLETE_HINT };
  }
  const correct = state.buffer.every((button, i) => button === sequence[i]);

  if (correct) {
    const pointsAwarded = state.pointsAwarded.slice();
    pointsAwarded[state.round - 1] = true; // idempotent: points are derived from this flag set
    const score = totalScore(pointsAwarded, cfg);
    const next: DeadFrequencyState = { ...state, pointsAwarded, score, hint: null, message: null };
    if (state.round === 5) {
      return {
        ...next,
        session: 'won',
        phase: 'finalTransmission',
        playback: null,
        manifestation: null,
        preRollRemainingMs: null,
        driftWarning: null,
      };
    }
    const completed = state.round as 1 | 2 | 3 | 4;
    if (state.deliveredDialogue[completed - 1]) {
      // Defensive: a fragment already delivered is never shown again; go straight to the next round.
      return startTuning(next, (completed + 1) as Round, cfg);
    }
    const deliveredDialogue = state.deliveredDialogue.slice();
    deliveredDialogue[completed - 1] = true;
    return {
      ...next,
      phase: 'roundComplete',
      buffer: [],
      playback: null,
      manifestation: null,
      preRollRemainingMs: null,
      driftWarning: null,
      dialogue: { round: completed, elapsedMs: 0 },
      deliveredDialogue,
    };
  }

  const errors = state.errors + 1;
  if (errors >= cfg.maxErrors) {
    return {
      ...state,
      session: 'lost',
      phase: 'ended',
      errors,
      hint: null,
      message: cfg.messages.terminated,
      playback: null,
      manifestation: null,
      preRollRemainingMs: null,
    };
  }
  const message = errors === 1 ? cfg.messages.mismatch : cfg.messages.unstable;
  return enterPreRoll({ ...state, errors, hint: null, message }, 'interference', cfg);
}

function answeringStep(
  state: DeadFrequencyState,
  input: DeadFrequencyInput,
  cfg: Readonly<DeadFrequencyConfig>,
): DeadFrequencyState {
  const sequence = state.sequences[state.round - 1];
  switch (input.kind) {
    case 'press':
      if (!SIGNAL_IDS.includes(input.button) || state.buffer.length >= sequence.length) return state;
      return withBuffer(state, [...state.buffer, input.button]);
    case 'undo':
      if (state.buffer.length === 0) return state;
      return withBuffer(state, state.buffer.slice(0, -1));
    case 'clear':
      if (state.buffer.length === 0 && state.hint === null) return state;
      return withBuffer(state, []);
    case 'replay':
      return enterPreRoll({ ...state, hint: null }, 'listening', cfg);
    case 'confirm':
      return confirm(state, cfg);
    default:
      return state;
  }
}

/**
 * Advances the engine by one input. Returns a new state; the input state is never mutated.
 * Ignored inputs return the identical state object. Terminal states (`won`, `lost`) return the
 * identical state for every input. Inputs while `ready` other than `start` are ignored.
 */
export function step(
  state: DeadFrequencyState,
  input: DeadFrequencyInput,
  config: Readonly<DeadFrequencyConfig> = DEFAULT_DEAD_FREQUENCY_CONFIG,
): DeadFrequencyState {
  if (isTerminal(state.session)) return state;
  if (state.session === 'ready') {
    return input.kind === 'start' ? { ...state, session: 'playing' } : state;
  }
  const cfg = resolveConfig(config);
  switch (input.kind) {
    case 'start':
      return state;
    case 'tick':
      return tick(state, input.dtMs, cfg);
    case 'tune':
      return tune(state, input.delta, cfg);
    case 'advance':
      return advance(state, cfg);
    case 'narrativeDone':
      return narrativeDone(state, cfg);
    default:
      return state.phase === 'answering' ? answeringStep(state, input, cfg) : state;
  }
}
