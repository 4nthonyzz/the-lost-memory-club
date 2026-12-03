/**
 * DEAD FREQUENCY configuration and shared types.
 * Pure module: types, one frozen default config, `validateConfig`, `sanitizeTarget`.
 * No React, DOM, randomness, clocks, or storage.
 *
 * Source of every default (design.md "Data Models > Dead Frequency" and
 * requirements.md "Proposed Defaults For Review", Dead_Frequency rows):
 *   - frequency range 0..100, integers      Req 27.3
 *   - defaultTuningTarget 62                Req 27.15 [PROVISIONAL]
 *   - toleranceSteps 3 (schedule safe range), clarityFalloffSteps 30, lockThreshold 0.9
 *     (1 - 3/30, the old window), lockHoldMs 1500 (replaces holdMs)   Req 27.8, 27.32 [PROVISIONAL]
 *   - tuningStep 1, tuningLargeStep 10      Req 27.5, 27.15 [PROVISIONAL]
 *   - roundLengths 1, 2, 3, 5, 6            Req 28.4 [APPROVED]
 *   - roundPoints 10, 15, 20, 25, 30        Req 33.1 / Confirmed decisions (sum exactly 100)
 *   - maxErrors 3                           Req 30 (third error ends the run)
 *   - cueOnMs 450, cueGapMs 250             table "Cue on duration / gap" [PROVISIONAL]
 *   - manifestationLeadMs 800               table "Round 4 and 5 manifestation window" [PROVISIONAL]
 *   - preRollMs 400                         Req 29.14 to 29.17 [PROVISIONAL], inactive interval before
 *                                           every valid playback; must be at least every feedback
 *                                           recipe duration (enforced by a cross-module test)
 *   - messages                              table "Error messages" [APPROVED PROVISIONAL]
 *   - INCOMPLETE_HINT 'ENTER ALL TONES'     Req 29.9 [PROVISIONAL]
 *   - preTransmissionSilenceMs 3000, minSubtitleMs 4000, ghostGuardMs 500,
 *     ghostMinIntervalMs 4000, corruptionByCompletedRounds [0,10,25,45,70,100]
 *                                           design.md DeadFrequencyConfig (used by later tasks)
 *
 * Batch 06 (Req 27.20 to 27.28, 30.13 to 30.16), all [PROVISIONAL] and centralized here:
 *   - display     narrativeMHz 89.4, baseTarget 62, mhzPerUnit 0.1 (one decimal)
 *   - stability   initial 100, recoverPerSec 20, minDisplacementIntervalMs 2500,
 *                 warningLeadMs 1000, graceMs 1000, unstableBelow 30 (view flag),
 *                 firstDisplacementMs 4000 and intervalJitterMs 1500 (schedule timing, added
 *                 because the requirements fix only the minimum interval)
 *   - difficulty  per round: R1 none; R2 exactly 1 displacement of 8-12, drain 5/s;
 *                 R3 1-2 of 6-10, drain 7/s; R4 1-3 of 8-12, drain 9/s; R5 1-3 of 10-15, drain 12/s
 *   - dialogueMinMs 2500, messages.connectionLost 'CONNECTION LOST'
 */

import type { SessionState } from '../../shared/session';

// ---------------------------------------------------------------------------
// Types (names and shapes from design.md "Data Models > Dead Frequency")
// ---------------------------------------------------------------------------

/** The four sound buttons. `SoundButton` is the design name; `SignalId` is the same type. */
export type SoundButton = 'heartbeat' | 'bell' | 'beep' | 'melody';
export type SignalId = SoundButton;

/** Display labels (Req 28.1). */
export const SIGNAL_LABELS: Readonly<Record<SignalId, string>> = Object.freeze({
  heartbeat: 'Heartbeat',
  bell: 'Bell',
  beep: 'Beep',
  melody: 'Melody',
});

/** Keyboard keys 1 to 4 (Req 28.1, 28.2). */
export const SIGNAL_KEYS: Readonly<Record<SignalId, string>> = Object.freeze({
  heartbeat: '1',
  bell: '2',
  beep: '3',
  melody: '4',
});

/** All signals in key order. */
export const SIGNAL_IDS: readonly SignalId[] = Object.freeze([
  'heartbeat',
  'bell',
  'beep',
  'melody',
] as SignalId[]);

export type DfPhase =
  | 'tuning'
  /** DF Lost Signal: locked (the `connected` event); waits for the `narrativeDone` input. */
  | 'stabilized'
  | 'listening'
  | 'answering'
  | 'evaluating'
  | 'interference'
  | 'roundComplete'
  | 'finalTransmission'
  | 'ended';

export interface DeadFrequencyMessages {
  mismatch: string;
  unstable: string;
  terminated: string;
  /** Shown when the Connection_Stability reaches 0 below the third error (Req 30.13). */
  connectionLost: string;
}

/** Narrative_Frequency display mapping (Req 27.20). */
export interface DisplayConfig {
  narrativeMHz: number;
  /** The Tuning_Target the narrative frequency belongs to (62 by default). */
  baseTarget: number;
  mhzPerUnit: number;
}

/** Connection_Stability and stabilization timing (Req 27.21 to 27.24). */
export interface StabilityConfig {
  initial: number;
  recoverPerSec: number;
  minDisplacementIntervalMs: number;
  warningLeadMs: number;
  graceMs: number;
  /** View flag: the connection counts as unstable below this stability value. */
  unstableBelow: number;
  /** Stabilization-clock time of the first Displacement (at least `warningLeadMs`). */
  firstDisplacementMs: number;
  /** Extra seeded delay (in 100 ms steps, up to this value) added to every interval. */
  intervalJitterMs: number;
}

/** Per-round difficulty (Req 27.27). */
export interface RoundDifficulty {
  minDisplacements: number;
  maxDisplacements: number;
  minDelta: number;
  maxDelta: number;
  drainPerSec: number;
}

export type RoundNumber = 1 | 2 | 3 | 4 | 5;

/** Inclusive dial-unit bounds (0..100) of one target zone. */
export interface TargetZone {
  min: number;
  max: number;
}

/** [Task 3.22] The three zones the per-round seeded targets are drawn from. */
export interface TargetZonesConfig {
  low: TargetZone;
  center: TargetZone;
  high: TargetZone;
}

export interface DeadFrequencyConfig {
  defaultTuningTarget: number;
  toleranceSteps: number;
  /** Clarity falloff: the distance (in tuner steps) at which `signalClarity` reaches 0. */
  clarityFalloffSteps: number;
  /** Lock threshold, in (0, 1]: clarity at or above it counts toward the lock hold. */
  lockThreshold: number;
  /** Continuous hold (ms) at or above `lockThreshold` before `connected` (replaces `holdMs`). */
  lockHoldMs: number;
  tuningStep: number;
  tuningLargeStep: number;
  /** Five round lengths, rounds 1 to 5 (default 1, 2, 3, 5, 6). */
  roundLengths: readonly [number, number, number, number, number];
  cueOnMs: number;
  cueGapMs: number;
  manifestationLeadMs: number;
  /** Inactive interval before every valid playback (default 400 ms), advanced by ticks only. */
  preRollMs: number;
  /** [3.22] Zones of the five seeded round targets (dial units 0..100). */
  targetZones: TargetZonesConfig;
  /** [3.22] Minimum dial distance between the starting dial and the round target (never starts locked). */
  minInitialDistance: number;
  /** [Batch 06] Narrative_Frequency display mapping (the MHz scale; independent of the round targets). */
  display: DisplayConfig;
  /** [Batch 06] Connection_Stability and stabilization timing. */
  stability: StabilityConfig;
  /** [Batch 06] Per-round difficulty (centralized, Req 27.27). */
  difficulty: Readonly<Record<RoundNumber, RoundDifficulty>>;
  /** [Batch 06] Minimum readable interval of the dialogue pause (`roundComplete`), Req 30.16. */
  dialogueMinMs: number;
  messages: DeadFrequencyMessages;
  /** Five round rewards; the sum must be exactly 100. */
  roundPoints: readonly [number, number, number, number, number];
  maxErrors: number;
  preTransmissionSilenceMs: number;
  minSubtitleMs: number;
  ghostGuardMs: number;
  ghostMinIntervalMs: number;
  corruptionByCompletedRounds: readonly [number, number, number, number, number, number];
}

export interface DeadFrequencyState {
  session: SessionState;
  phase: DfPhase;
  rngSeed: number;
  /** Five arrays, sequences[N - 1].length === roundLengths[N - 1], fixed at init. */
  sequences: SoundButton[][];
  round: 1 | 2 | 3 | 4 | 5;
  tuner: number;
  target: number;
  holdMs: number;
  buffer: SoundButton[];
  errors: number;
  score: number;
  /** Index = round - 1. */
  pointsAwarded: boolean[];
  playback: { index: number; elapsedMs: number; cue: SoundButton | null } | null;
  hint: string | null;
  message: string | null;
  manifestation: { round: 4 | 5; remainingMs: number } | null;
  /**
   * Inactive pre-playback interval (first part of `listening` or `interference`): the time left
   * before the first cue, or null outside it. Advanced by ticks only.
   */
  preRollRemainingMs: number | null;
  // --- Batch 06: stabilization, connection stability, dialogue gate. `target` above is the
  // --- Active_Target (`baseTarget` plus the applied Displacements).
  /**
   * Narrative base frequency in dial units (configured or narrative override). Since 3.22 it is
   * ONLY the base of the MHz conversion (`displayMHz`); it is not the round target.
   */
  baseTarget: number;
  /** [3.22] The five seeded round targets, index = round - 1, fixed at init. Never shown to the view. */
  roundTargets: number[];
  /** Connection_Stability, 0..100, initial 100, separate from the signal strength. */
  stability: number;
  /** Stabilization clock of the current round (ms), advanced only by ticks in `tuning`. */
  stabilizationMs: number;
  /** Seeded schedule of the current round: `atMs` on the stabilization clock, signed `delta`, resulting `target`. */
  schedule: Displacement[];
  /** Number of schedule entries already applied (the next one is `schedule[displacementsApplied]`). */
  displacementsApplied: number;
  /** Non-null during the warning lead before a Displacement. */
  driftWarning: { remainingMs: number } | null;
  /** Time left of the grace interval after the latest Displacement (no drain while > 0). */
  graceRemainingMs: number;
  /** Dialogue gate of `roundComplete` (rounds 1 to 4): the completed round and the time elapsed. */
  dialogue: { round: 1 | 2 | 3 | 4; elapsedMs: number } | null;
  /** Index = round - 1; set once when the round's dialogue gate is entered (round 5 stays false). */
  deliveredDialogue: boolean[];
  /**
   * The error count at the latest connection failure (1, 2 or 3), or null. Doubles as the
   * failure-narrative index for the view. Cleared by the next tuning lock.
   */
  connectionFailure: number | null;
}

/** One scheduled Displacement of the Active_Target. */
export interface Displacement {
  atMs: number;
  delta: number;
  target: number;
}

export type DeadFrequencyInput =
  | { kind: 'start' }
  | { kind: 'tune'; delta: number }
  | { kind: 'tick'; dtMs: number }
  | { kind: 'press'; button: SoundButton }
  | { kind: 'undo' }
  | { kind: 'clear' }
  | { kind: 'replay' }
  | { kind: 'confirm' }
  /** Accepted only in `roundComplete` after `dialogueMinMs` of ticks; starts the next round's tuning. */
  | { kind: 'advance' }
  /** Accepted only in `stabilized`: the round line finished (or its fallback time passed); starts the prepare phase. */
  | { kind: 'narrativeDone' };

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Frequency range, inclusive (Req 27.3). */
export const MIN_FREQUENCY = 0;
export const MAX_FREQUENCY = 100;

/** Hint shown for an incomplete confirm (Req 29.9, PROVISIONAL). */
export const INCOMPLETE_HINT = 'ENTER ALL TONES';

const ROUND_COUNT = 5;
const REQUIRED_TOTAL_POINTS = 100;
const REQUIRED_MAX_ERRORS = 3;

// ---------------------------------------------------------------------------
// Default config
// ---------------------------------------------------------------------------

export const DEFAULT_DEAD_FREQUENCY_CONFIG: Readonly<DeadFrequencyConfig> = Object.freeze({
  defaultTuningTarget: 62,
  toleranceSteps: 3,
  clarityFalloffSteps: 30,
  lockThreshold: 0.9,
  lockHoldMs: 1500,
  tuningStep: 1,
  tuningLargeStep: 10,
  roundLengths: Object.freeze([1, 2, 3, 5, 6]) as unknown as DeadFrequencyConfig['roundLengths'],
  cueOnMs: 450,
  cueGapMs: 250,
  manifestationLeadMs: 800,
  preRollMs: 400,
  targetZones: Object.freeze({
    low: Object.freeze({ min: 15, max: 30 }),
    center: Object.freeze({ min: 40, max: 60 }),
    high: Object.freeze({ min: 70, max: 85 }),
  }),
  minInitialDistance: 12,
  display: Object.freeze({ narrativeMHz: 89.4, baseTarget: 62, mhzPerUnit: 0.1 }),
  stability: Object.freeze({
    initial: 100,
    recoverPerSec: 20,
    minDisplacementIntervalMs: 2500,
    warningLeadMs: 1000,
    graceMs: 1000,
    unstableBelow: 30,
    firstDisplacementMs: 4000,
    intervalJitterMs: 1500,
  }),
  difficulty: Object.freeze({
    1: Object.freeze({ minDisplacements: 0, maxDisplacements: 0, minDelta: 0, maxDelta: 0, drainPerSec: 0 }),
    2: Object.freeze({ minDisplacements: 1, maxDisplacements: 1, minDelta: 8, maxDelta: 12, drainPerSec: 5 }),
    3: Object.freeze({ minDisplacements: 1, maxDisplacements: 2, minDelta: 6, maxDelta: 10, drainPerSec: 7 }),
    4: Object.freeze({ minDisplacements: 1, maxDisplacements: 3, minDelta: 8, maxDelta: 12, drainPerSec: 9 }),
    5: Object.freeze({ minDisplacements: 1, maxDisplacements: 3, minDelta: 10, maxDelta: 15, drainPerSec: 12 }),
  }),
  dialogueMinMs: 2500,
  messages: Object.freeze({
    mismatch: 'SIGNAL MISMATCH',
    unstable: 'CONNECTION UNSTABLE — LAST CHANCE',
    terminated: 'CONNECTION TERMINATED',
    connectionLost: 'CONNECTION LOST',
  }),
  roundPoints: Object.freeze([10, 15, 20, 25, 30]) as unknown as DeadFrequencyConfig['roundPoints'],
  maxErrors: 3,
  preTransmissionSilenceMs: 3000,
  minSubtitleMs: 4000,
  ghostGuardMs: 500,
  ghostMinIntervalMs: 4000,
  corruptionByCompletedRounds: Object.freeze([
    0, 10, 25, 45, 70, 100,
  ]) as unknown as DeadFrequencyConfig['corruptionByCompletedRounds'],
});

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function fail(message: string): never {
  throw new RangeError(`Invalid Dead Frequency config: ${message}`);
}

function requireInt(name: string, value: unknown, min: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    fail(`${name} must be an integer, received ${String(value)}.`);
  }
  if (value < min) {
    fail(`${name} must be at least ${min}, received ${value}.`);
  }
  return value;
}

function requirePositiveFinite(name: string, value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    fail(`${name} must be a positive finite number, received ${String(value)}.`);
  }
  return value;
}

function requireNonNegativeFinite(name: string, value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    fail(`${name} must be a non-negative finite number, received ${String(value)}.`);
  }
  return value;
}

function requireNonEmptyString(name: string, value: unknown): string {
  if (typeof value !== 'string' || value.length === 0) {
    fail(`${name} must be a non-empty string.`);
  }
  return value;
}

function requireIntArray(name: string, value: unknown, length: number, min: number): number[] {
  if (!Array.isArray(value) || value.length !== length) {
    fail(`${name} must contain exactly ${length} entries.`);
  }
  return (value as unknown[]).map((entry, i) => requireInt(`${name}[${i}]`, entry, min));
}

function requireObject(name: string, value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object') fail(`${name} must be an object.`);
  return value as Record<string, unknown>;
}

function requireFinite(name: string, value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail(`${name} must be a finite number, received ${String(value)}.`);
  }
  return value;
}

function validateDisplay(value: unknown): DisplayConfig {
  const raw = requireObject('display', value);
  const narrativeMHz = requireFinite('display.narrativeMHz', raw.narrativeMHz);
  const baseTarget = requireInt('display.baseTarget', raw.baseTarget, MIN_FREQUENCY);
  if (baseTarget > MAX_FREQUENCY) fail(`display.baseTarget must be at most ${MAX_FREQUENCY}.`);
  const mhzPerUnit = requirePositiveFinite('display.mhzPerUnit', raw.mhzPerUnit);
  if (Math.round(mhzPerUnit * 10) < 1) {
    fail('display.mhzPerUnit must be at least 0.1 so the one-decimal display stays strictly increasing.');
  }
  return Object.freeze({ narrativeMHz, baseTarget, mhzPerUnit });
}

function validateZone(name: string, value: unknown, toleranceSteps: number): TargetZone {
  const raw = requireObject(name, value);
  const min = requireInt(`${name}.min`, raw.min, toleranceSteps);
  const max = requireInt(`${name}.max`, raw.max, min);
  if (max > MAX_FREQUENCY - toleranceSteps) {
    fail(`${name}.max must be at most ${MAX_FREQUENCY - toleranceSteps} (the safe target range).`);
  }
  return Object.freeze({ min, max });
}

function validateTargetZones(value: unknown, toleranceSteps: number): TargetZonesConfig {
  const raw = requireObject('targetZones', value);
  const low = validateZone('targetZones.low', raw.low, toleranceSteps);
  const center = validateZone('targetZones.center', raw.center, toleranceSteps);
  const high = validateZone('targetZones.high', raw.high, toleranceSteps);
  if (!(low.max < center.min && center.max < high.min)) {
    fail('targetZones must be ordered and disjoint: low.max < center.min and center.max < high.min.');
  }
  return Object.freeze({ low, center, high });
}

function validateStability(value: unknown): StabilityConfig {
  const raw = requireObject('stability', value);
  const initial = requirePositiveFinite('stability.initial', raw.initial);
  if (initial > 100) fail(`stability.initial must be at most 100, received ${initial}.`);
  const recoverPerSec = requirePositiveFinite('stability.recoverPerSec', raw.recoverPerSec);
  const minDisplacementIntervalMs = requirePositiveFinite(
    'stability.minDisplacementIntervalMs',
    raw.minDisplacementIntervalMs,
  );
  const warningLeadMs = requireNonNegativeFinite('stability.warningLeadMs', raw.warningLeadMs);
  const graceMs = requireNonNegativeFinite('stability.graceMs', raw.graceMs);
  const unstableBelow = requireNonNegativeFinite('stability.unstableBelow', raw.unstableBelow);
  if (unstableBelow > 100) fail(`stability.unstableBelow must be at most 100, received ${unstableBelow}.`);
  const firstDisplacementMs = requirePositiveFinite('stability.firstDisplacementMs', raw.firstDisplacementMs);
  if (firstDisplacementMs < warningLeadMs) {
    fail('stability.firstDisplacementMs must be at least stability.warningLeadMs.');
  }
  const intervalJitterMs = requireNonNegativeFinite('stability.intervalJitterMs', raw.intervalJitterMs);
  return Object.freeze({
    initial,
    recoverPerSec,
    minDisplacementIntervalMs,
    warningLeadMs,
    graceMs,
    unstableBelow,
    firstDisplacementMs,
    intervalJitterMs,
  });
}

function validateDifficulty(value: unknown, toleranceSteps: number): Readonly<Record<RoundNumber, RoundDifficulty>> {
  const raw = requireObject('difficulty', value);
  const out = {} as Record<RoundNumber, RoundDifficulty>;
  for (const round of [1, 2, 3, 4, 5] as const) {
    const name = `difficulty[${round}]`;
    const r = requireObject(name, raw[round]);
    const minDisplacements = requireInt(`${name}.minDisplacements`, r.minDisplacements, 0);
    const maxDisplacements = requireInt(`${name}.maxDisplacements`, r.maxDisplacements, minDisplacements);
    const minDelta = requireInt(`${name}.minDelta`, r.minDelta, 0);
    const maxDelta = requireInt(`${name}.maxDelta`, r.maxDelta, minDelta);
    const drainPerSec = requireNonNegativeFinite(`${name}.drainPerSec`, r.drainPerSec);
    if (maxDisplacements > 0) {
      if (minDelta < 1) fail(`${name}.minDelta must be at least 1 when displacements are scheduled.`);
      // Reflection needs one side of every target to fit: the safe range must hold two maximum moves.
      if (MAX_FREQUENCY - 2 * toleranceSteps < 2 * maxDelta) {
        fail(`${name}.maxDelta is too large for the safe target range [tolerance, 100 - tolerance].`);
      }
    }
    out[round] = Object.freeze({ minDisplacements, maxDisplacements, minDelta, maxDelta, drainPerSec });
  }
  return Object.freeze(out);
}

/**
 * Validates a config and returns a frozen copy (including frozen arrays and messages).
 * Throws a RangeError with an English message on the first violation.
 */
export function validateConfig(config: DeadFrequencyConfig): Readonly<DeadFrequencyConfig> {
  if (config === null || typeof config !== 'object') {
    fail('config must be an object.');
  }

  const defaultTuningTarget = requireInt('defaultTuningTarget', config.defaultTuningTarget, MIN_FREQUENCY);
  if (defaultTuningTarget > MAX_FREQUENCY) {
    fail(
      `defaultTuningTarget must be within ${MIN_FREQUENCY} to ${MAX_FREQUENCY}, received ${defaultTuningTarget}.`,
    );
  }

  const toleranceSteps = requireInt('toleranceSteps', config.toleranceSteps, 0);
  if (toleranceSteps >= 50) {
    fail(`toleranceSteps must be below 50, received ${toleranceSteps}.`);
  }

  const clarityFalloffSteps = requirePositiveFinite('clarityFalloffSteps', config.clarityFalloffSteps);
  const lockThreshold = requirePositiveFinite('lockThreshold', config.lockThreshold);
  if (lockThreshold > 1) fail(`lockThreshold must be within (0, 1], received ${lockThreshold}.`);
  const lockHoldMs = requirePositiveFinite('lockHoldMs', config.lockHoldMs);
  const tuningStep = requireInt('tuningStep', config.tuningStep, 1);
  const tuningLargeStep = requireInt('tuningLargeStep', config.tuningLargeStep, 1);

  const roundLengths = requireIntArray('roundLengths', config.roundLengths, ROUND_COUNT, 1);
  const roundPoints = requireIntArray('roundPoints', config.roundPoints, ROUND_COUNT, 1);
  const total = roundPoints.reduce((sum, p) => sum + p, 0);
  if (total !== REQUIRED_TOTAL_POINTS) {
    fail(`roundPoints must sum to exactly ${REQUIRED_TOTAL_POINTS}, received ${total}.`);
  }

  if (config.maxErrors !== REQUIRED_MAX_ERRORS) {
    fail(`maxErrors must be exactly ${REQUIRED_MAX_ERRORS}, received ${String(config.maxErrors)}.`);
  }

  const cueOnMs = requirePositiveFinite('cueOnMs', config.cueOnMs);
  const cueGapMs = requirePositiveFinite('cueGapMs', config.cueGapMs);
  const manifestationLeadMs = requireNonNegativeFinite('manifestationLeadMs', config.manifestationLeadMs);
  const preRollMs = requirePositiveFinite('preRollMs', config.preRollMs);

  if (config.messages === null || typeof config.messages !== 'object') {
    fail('messages must be an object.');
  }
  const messages = Object.freeze({
    mismatch: requireNonEmptyString('messages.mismatch', config.messages.mismatch),
    unstable: requireNonEmptyString('messages.unstable', config.messages.unstable),
    terminated: requireNonEmptyString('messages.terminated', config.messages.terminated),
    connectionLost: requireNonEmptyString('messages.connectionLost', config.messages.connectionLost),
  });

  const targetZones = validateTargetZones(config.targetZones, toleranceSteps);
  const minInitialDistance = requireInt('minInitialDistance', config.minInitialDistance, 1);
  if (minInitialDistance > 50) {
    fail(`minInitialDistance must be at most 50 so one side of the dial always fits, received ${minInitialDistance}.`);
  }
  if (minInitialDistance <= clarityFalloffSteps * (1 - lockThreshold) + 1e-9) {
    fail('minInitialDistance must exceed the lock window (clarityFalloffSteps * (1 - lockThreshold)).');
  }
  const display = validateDisplay(config.display);
  const stability = validateStability(config.stability);
  const difficulty = validateDifficulty(config.difficulty, toleranceSteps);
  const dialogueMinMs = requireNonNegativeFinite('dialogueMinMs', config.dialogueMinMs);

  const preTransmissionSilenceMs = requireNonNegativeFinite(
    'preTransmissionSilenceMs',
    config.preTransmissionSilenceMs,
  );
  const minSubtitleMs = requireNonNegativeFinite('minSubtitleMs', config.minSubtitleMs);
  const ghostGuardMs = requireNonNegativeFinite('ghostGuardMs', config.ghostGuardMs);
  const ghostMinIntervalMs = requireNonNegativeFinite('ghostMinIntervalMs', config.ghostMinIntervalMs);

  const corruption = requireIntArray(
    'corruptionByCompletedRounds',
    config.corruptionByCompletedRounds,
    ROUND_COUNT + 1,
    0,
  );

  return Object.freeze({
    defaultTuningTarget,
    toleranceSteps,
    clarityFalloffSteps,
    lockThreshold,
    lockHoldMs,
    tuningStep,
    tuningLargeStep,
    roundLengths: Object.freeze(roundLengths) as unknown as DeadFrequencyConfig['roundLengths'],
    cueOnMs,
    cueGapMs,
    manifestationLeadMs,
    preRollMs,
    targetZones,
    minInitialDistance,
    display,
    stability,
    difficulty,
    dialogueMinMs,
    messages,
    roundPoints: Object.freeze(roundPoints) as unknown as DeadFrequencyConfig['roundPoints'],
    maxErrors: REQUIRED_MAX_ERRORS,
    preTransmissionSilenceMs,
    minSubtitleMs,
    ghostGuardMs,
    ghostMinIntervalMs,
    corruptionByCompletedRounds: Object.freeze(
      corruption,
    ) as unknown as DeadFrequencyConfig['corruptionByCompletedRounds'],
  });
}

// ---------------------------------------------------------------------------
// Target sanitizing
// ---------------------------------------------------------------------------

/**
 * Returns a usable Tuning_Target. A value that is not a number, not an integer, or outside
 * 0..100 falls back to the configured default (Req 27.4). Only the config default is used as
 * fallback, so the result is always an integer in 0..100 when the config is valid.
 */
export function sanitizeTarget(
  value: unknown,
  config: Pick<DeadFrequencyConfig, 'defaultTuningTarget'> = DEFAULT_DEAD_FREQUENCY_CONFIG,
): number {
  if (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_FREQUENCY &&
    value <= MAX_FREQUENCY
  ) {
    return value;
  }
  return config.defaultTuningTarget;
}
