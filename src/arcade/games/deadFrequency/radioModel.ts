/**
 * Dead Frequency radio presentation model (Batch 06, pure). Derives everything the radio view
 * needs from an engine state, the config, the language and the accessibility settings: dial
 * angle, MHz text, meters, instruction, messages, dialogue, control flags, waveform descriptor
 * and corruption level. It only reads state; it contains no gameplay rule and nothing it returns
 * is ever an engine input. No React, DOM, randomness, clocks, or storage.
 *
 * [PROVISIONAL] values: the dial sweep (-135 to +135 degrees, 0 at 12 o'clock, clockwise
 * positive), the stability levels (critical below `stability.unstableBelow`, unstable below 70).
 */

import { staticLevel } from './audioCues';
import { DF_PRESENTATION_CONFIG, type DfButtonState, type DfRound } from './presentationConfig';
import { DEFAULT_DEAD_FREQUENCY_CONFIG, MAX_FREQUENCY, MIN_FREQUENCY } from './config';
import type { DeadFrequencyConfig, DeadFrequencyState, DfPhase } from './config';
import { deadFrequencyCorruptionLevel } from './corruptionLevel';
import { dialogueFor, failureDialogueFor, type Language } from './dialogue';
import { clarityOf } from './engine';
import { roundModifiers, type RoundModifierSettings } from './roundModifiers';
import { formatMHz, signalStrength } from './signal';
import { tuningIndicators } from './stabilization';

// ---------------------------------------------------------------------------
// Dial mapping
// ---------------------------------------------------------------------------

/** Dial angle at normalized 0 and 100 (degrees, 0 = 12 o'clock, clockwise positive). */
export const DIAL_MIN_DEG = -135;
export const DIAL_MAX_DEG = 135;

function clampNormalized(value: number): number {
  if (!Number.isFinite(value)) return MIN_FREQUENCY;
  return Math.min(MAX_FREQUENCY, Math.max(MIN_FREQUENCY, value));
}

/** Dial angle for a normalized tuner value (clamped to 0..100): linear from -135 to +135 degrees. */
export function dialAngleDeg(normalized: number): number {
  const t = (clampNormalized(normalized) - MIN_FREQUENCY) / (MAX_FREQUENCY - MIN_FREQUENCY);
  return DIAL_MIN_DEG + t * (DIAL_MAX_DEG - DIAL_MIN_DEG);
}

/** Wraps an angle into [-180, 180). */
function wrapDeg(angleDeg: number): number {
  return ((((angleDeg + 180) % 360) + 360) % 360) - 180;
}

/**
 * Inverse of `dialAngleDeg`: the integer normalized value (0..100) for a pointer angle. The angle
 * is wrapped first, so 360 degrees of rotation never jumps. Inside the sweep the mapping is
 * linear; in the dead zone at the bottom (beyond +-135 degrees) the value clamps to an end: with
 * a `previous` value (a drag in progress) the end nearest to it, so crossing the bottom never
 * flips the dial across its range; without it the angular nearest end (past +135 gives 100, past
 * -135 gives 0, exactly +-180 gives 0). Non-finite angles give `previous` (or 0).
 */
export function normalizedFromAngle(angleDeg: number, previous?: number): number {
  if (!Number.isFinite(angleDeg)) return previous === undefined ? MIN_FREQUENCY : Math.round(clampNormalized(previous));
  const a = wrapDeg(angleDeg);
  if (a > DIAL_MAX_DEG || a < DIAL_MIN_DEG) {
    // Dead zone. A drag that has a previous value stays on the end it came from, so crossing the
    // bottom never flips the dial across its whole range.
    if (previous !== undefined) return clampNormalized(previous) >= 50 ? MAX_FREQUENCY : MIN_FREQUENCY;
    return a > DIAL_MAX_DEG ? MAX_FREQUENCY : MIN_FREQUENCY;
  }
  const t = (a - DIAL_MIN_DEG) / (DIAL_MAX_DEG - DIAL_MIN_DEG);
  return Math.round(MIN_FREQUENCY + t * (MAX_FREQUENCY - MIN_FREQUENCY));
}

/** Pointer angle in degrees (0 = up, clockwise positive) for an offset from the dial center, y down. */
export function pointerAngleDeg(dx: number, dy: number): number {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || (dx === 0 && dy === 0)) return 0;
  return (Math.atan2(dx, -dy) * 180) / Math.PI;
}

// ---------------------------------------------------------------------------
// Instruction
// ---------------------------------------------------------------------------

export const INSTRUCTION_WARNING = 'WARNING — SIGNAL DRIFT.';
export const INSTRUCTION_UNSTABLE = 'CONNECTION UNSTABLE.';
export const INSTRUCTION_HOLD = 'HOLD THE FREQUENCY.';
export const INSTRUCTION_FIND = 'FIND THE STRONGEST SIGNAL.';
export const INSTRUCTION_LISTEN = 'LISTEN TO THE TRANSMISSION.';
export const INSTRUCTION_REPEAT = 'REPEAT THE SEQUENCE.';
export const INSTRUCTION_RECOVERED = 'MESSAGE RECOVERED.';

/** Stability at or above this value is 'ok' (provisional); below it the meter reads 'unstable'. */
export const STABILITY_OK_FROM = 70;

export type StabilityLevel = 'ok' | 'unstable' | 'critical';

// ---------------------------------------------------------------------------
// Model
// ---------------------------------------------------------------------------

export interface RadioControls {
  /** The rotary dial accepts input (tuning in a running session). */
  dialActive: boolean;
  /** The four signal buttons accept presses (answering). */
  answerButtonsActive: boolean;
  /** Replay, undo, clear and confirm are available (answering). */
  replayActive: boolean;
  /** The dialogue can be advanced (roundComplete after the minimum readable interval). */
  advanceActive: boolean;
}

export interface RadioDialogue {
  round: number;
  title: string;
  text: string;
  /** True once the engine accepts `advance` (after `dialogueMinMs`). */
  canAdvance: boolean;
  /** Elapsed share of `dialogueMinMs`, 0..1. */
  progress: number;
}

export interface RadioWaveform {
  /** 0..1, from the signal strength. */
  amplitude: number;
  /** 0..1, the tuning static level. */
  noise: number;
  /** Supernatural shapes shown (round 3 and later). */
  unnatural: boolean;
  /** Distortion applied to the shapes (false in reduced distortion). */
  distorted: boolean;
  /** The trace animates (false in reduced motion: a static waveform). */
  animated: boolean;
  /** A Valid_Cue is lit (the trace may pulse in its own style). */
  cueLit: boolean;
}

export interface RadioModel {
  /** Tuner value, 0..100. */
  normalized: number;
  dialAngleDeg: number;
  /** MHz with one decimal, for example '89.4'. */
  frequencyText: string;
  /** Signal clarity, 0..1, the only signal quality a wave or audio shaper needs (DF Lost Signal). */
  clarity: number;
  /** Signal_Strength, 0..100. Superseded by `clarity`; the view stops showing it in a later task. */
  strength: number;
  /** Connection_Stability, 0..100. */
  stability: number;
  stabilityLevel: StabilityLevel;
  /** Hold progress toward the lock, 0..1. */
  lockProgress: number;
  /** A Drift_Warning is active. */
  driftWarning: boolean;
  /** Phase instruction; empty in the terminal presentation states. */
  instruction: string;
  /** The engine's technical message (mismatch, unstable, terminated, connection lost) or null. */
  technicalMessage: string | null;
  /** The failure dialogue line for the current error count, shown with the technical message. */
  failureDialogue: string | null;
  /** The incomplete-confirm hint or null. */
  hint: string | null;
  dialogue: RadioDialogue | null;
  controls: RadioControls;
  waveform: RadioWaveform;
  /** Tuning static level, 0..1. */
  staticLevel: number;
  /** Dead Frequency Corruption_Level for the shared corruption system. */
  corruptionLevel: number;
  round: number;
  score: number;
  errors: number;
}

function stabilityLevelFor(stability: number, config: Pick<DeadFrequencyConfig, 'stability'>): StabilityLevel {
  if (stability < config.stability.unstableBelow) return 'critical';
  if (stability < STABILITY_OK_FROM) return 'unstable';
  return 'ok';
}

function instructionFor(state: Readonly<DeadFrequencyState>, config: Readonly<DeadFrequencyConfig>): string {
  switch (state.phase) {
    case 'tuning': {
      const ind = tuningIndicators(state, config);
      if (ind.driftWarning) return INSTRUCTION_WARNING;
      if (ind.draining || (ind.unstable && !ind.aligned)) return INSTRUCTION_UNSTABLE;
      if (ind.aligned) return INSTRUCTION_HOLD;
      return INSTRUCTION_FIND;
    }
    case 'listening':
    case 'interference':
      return INSTRUCTION_LISTEN;
    case 'answering':
    case 'evaluating':
      return INSTRUCTION_REPEAT;
    case 'roundComplete':
      return INSTRUCTION_RECOVERED;
    default:
      return '';
  }
}

/** Builds the radio presentation model of a state. */
export function radioModelFor(
  state: Readonly<DeadFrequencyState>,
  language: Language,
  settings: RoundModifierSettings,
  config: Readonly<DeadFrequencyConfig> = DEFAULT_DEAD_FREQUENCY_CONFIG,
): RadioModel {
  const running = state.session === 'playing';
  const mods = roundModifiers(state.round, settings);
  const strength = signalStrength(state.tuner, state.target);
  const ind = tuningIndicators(state, config);
  const noise = staticLevel(state);

  let dialogue: RadioDialogue | null = null;
  if (state.phase === 'roundComplete' && state.dialogue !== null) {
    const fragment = dialogueFor(state.dialogue.round, language);
    if (fragment !== undefined) {
      const minMs = config.dialogueMinMs;
      dialogue = {
        round: fragment.round,
        title: fragment.title,
        text: fragment.text,
        canAdvance: state.dialogue.elapsedMs >= minMs,
        progress: minMs > 0 ? Math.min(1, Math.max(0, state.dialogue.elapsedMs / minMs)) : 1,
      };
    }
  }

  const failureDialogue =
    state.message !== null && state.errors >= 1
      ? (failureDialogueFor(Math.min(state.errors, config.maxErrors), language) ?? null)
      : null;

  return {
    normalized: state.tuner,
    dialAngleDeg: dialAngleDeg(state.tuner),
    frequencyText: formatMHz(state.tuner, config, state.baseTarget),
    clarity: clarityOf(state, config),
    strength,
    stability: state.stability,
    stabilityLevel: stabilityLevelFor(state.stability, config),
    lockProgress: ind.lockProgress,
    driftWarning: ind.driftWarning,
    instruction: instructionFor(state, config),
    technicalMessage: state.message,
    failureDialogue,
    hint: state.hint,
    dialogue,
    controls: {
      dialActive: running && state.phase === 'tuning',
      answerButtonsActive: running && state.phase === 'answering',
      replayActive: running && state.phase === 'answering',
      advanceActive: dialogue !== null && dialogue.canAdvance && running,
    },
    waveform: {
      amplitude: strength / 100,
      noise,
      unnatural: mods.waveformShapes,
      distorted: mods.waveformDistortion,
      animated: mods.waveformAnimated,
      cueLit: state.playback !== null && state.playback.cue !== null,
    },
    staticLevel: noise,
    corruptionLevel: deadFrequencyCorruptionLevel(state, config),
    round: state.round,
    score: state.score,
    errors: state.errors,
  };
}

// ---------------------------------------------------------------------------
// DF Lost Signal radio case view-model helpers (Task 3.18, pure, presentation only)
// ---------------------------------------------------------------------------

function pad(value: number, width: number): string {
  const n = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  return String(n).padStart(width, '0');
}

/** Header round counter, for example `ROUND 02 / 05`. */
export function formatRound(round: number, total: number): string {
  return `ROUND ${pad(round, 2)} / ${pad(total, 2)}`;
}

/** Header score, for example `SCORE 0010`. */
export function formatScore(score: number): string {
  return `SCORE ${pad(score, 4)}`;
}

export interface ButtonStateFlags {
  readonly lit?: boolean;
  readonly pressed?: boolean;
  readonly disabled?: boolean;
  readonly falseActivation?: boolean;
}

/**
 * Visual state of one pattern button. Priority: falseActivation, lit, disabled, pressed, normal.
 * `lit` beats `disabled` because the cues are lit during playback, when the buttons accept no input.
 * `index` is accepted so a caller can map per-button flags; the result depends only on the flags.
 */
export function buttonStateFor(_index: number, flags: ButtonStateFlags): DfButtonState {
  if (flags.falseActivation === true) return 'falseActivation';
  if (flags.lit === true) return 'lit';
  if (flags.disabled === true) return 'disabled';
  if (flags.pressed === true) return 'pressed';
  return 'normal';
}

export type LedState = 'idle' | 'connected' | 'danger';

/** Number of errors from which the LED warns (the engine ends the run at three). */
export const LED_DANGER_ERRORS = 2;

/** Status LED: danger from two errors or when the run has ended, connected while locked, else idle. */
export function ledStateFor(phase: DfPhase, connected: boolean, errors: number): LedState {
  if (errors >= LED_DANGER_ERRORS || (phase === 'ended' && errors > 0)) return 'danger';
  if (connected) return 'connected';
  return 'idle';
}

export interface CorruptionFlags {
  readonly reducedMotion: boolean;
  readonly reducedDistortion: boolean;
}

/**
 * CSS custom properties for the round's corruption (all unitless numbers as strings). Reduced
 * motion removes glitches and jitter; reduced distortion also removes distortion and keeps only a
 * faint interference. Out-of-range rounds clamp to 1..5.
 */
export function corruptionVarsFor(round: number, flags: CorruptionFlags): Record<string, string> {
  const r = (Number.isFinite(round) ? Math.min(5, Math.max(1, Math.round(round))) : 1) as DfRound;
  const c = DF_PRESENTATION_CONFIG.corruptionByRound[r];
  const calm = flags.reducedMotion || flags.reducedDistortion;
  const interference = flags.reducedDistortion ? c.interference * 0.25 : c.interference;
  const distortion = flags.reducedDistortion ? 0 : c.distortion;
  return {
    '--df-interference': interference.toFixed(3),
    '--df-distortion': distortion.toFixed(3),
    '--df-glitch': (calm ? 0 : c.glitchChance).toFixed(3),
    '--df-jitter': (calm ? 0 : c.scanlineJitter).toFixed(3),
  };
}
