/**
 * LAST EXIT (UNKNOWN OPPONENT) victory and defeat presentation (Batch 08-B, task 4.30). All values PROVISIONAL.
 *
 * Pure module: no DOM, React, storage, clocks, or randomness. Time is passed in by the caller.
 * PRESENTATION ONLY: nothing here reads or writes engine state, and nothing here can revoke a win that
 * the engine and controller already registered. Skipping, dismissing, or never finishing the timeline
 * leaves the registered result unchanged. No function here produces unlock data (no tape, no radio).
 */

import { VICTORY_TITLE } from './narrative';
import { UO_PRESENTATION_CONFIG, type UoPresentationConfig } from './presentationConfig';

export type VictoryStage = 'distort' | 'photo' | 'hold';

export type VictoryAction = 'return';
export type DefeatAction = 'retry' | 'exit';

export interface PresentationFlags {
  /** The player skipped the sequence: jump to the final hold. */
  readonly skipped: boolean;
  /** No fades; the photograph appears fully after one minimal step. */
  readonly reducedMotion: boolean;
  /** No CRT distortion or corruption. */
  readonly reducedDistortion: boolean;
}

/** Maximum CRT distortion of the victory sequence (0..1), brief and bounded. */
export const MAX_VICTORY_DISTORT = 0.6;
/** Maximum darkening of the victory sequence (0..1). */
export const MAX_VICTORY_DARKEN = 0.7;
/** Darkening that remains during the photo and hold stages. */
export const HOLD_DARKEN = 0.35;
/** Maximum defeat corruption (0..1), brief and bounded. */
export const MAX_DEFEAT_CORRUPTION = 0.6;
/** Length of the minimal step used under reduced motion. */
export const REDUCED_MOTION_STEP_MS = 120;

export interface VictoryTimeline {
  readonly stage: VictoryStage;
  /** 0 under reduced distortion; otherwise 0..MAX_VICTORY_DISTORT and 0 again after the distort stage. */
  readonly distortAmount: number;
  readonly darken: number;
  /** Non-decreasing in elapsed time. */
  readonly photoAlpha: number;
  readonly text: string;
  readonly textVisible: boolean;
  /** True from the first frame on, so a skip is always offered after the sequence has started. */
  readonly skipAvailable: boolean;
  /** True while the sequence is still running and a skip would change something. */
  readonly canSkip: boolean;
  /** Dismissal is allowed once the final hold has stayed at least `minHoldMs`. */
  readonly canDismiss: boolean;
  /** Always available, in every stage. */
  readonly actions: readonly VictoryAction[];
}

const VICTORY_ACTIONS: readonly VictoryAction[] = Object.freeze(['return'] as VictoryAction[]);
const DEFEAT_ACTIONS: readonly DefeatAction[] = Object.freeze(['retry', 'exit'] as DefeatAction[]);

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function safeMs(v: number): number {
  return Number.isFinite(v) && v > 0 ? v : 0;
}

/** Duration of the full sequence before the hold begins (distort plus photograph fade). */
export function victorySequenceMs(cfg: UoPresentationConfig['victory'] = UO_PRESENTATION_CONFIG.victory): number {
  return cfg.distortMs + cfg.photoFadeMs;
}

/** Smooth 0..1..0 bell used for brief effects. */
function bell(t: number): number {
  return Math.sin(Math.PI * clamp01(t));
}

export function victoryTimeline(
  elapsedMs: number,
  flags: PresentationFlags,
  cfg: UoPresentationConfig['victory'] = UO_PRESENTATION_CONFIG.victory,
): VictoryTimeline {
  const t = safeMs(elapsedMs);
  const total = victorySequenceMs(cfg);
  const started = t > 0;

  let stage: VictoryStage;
  let photoAlpha: number;
  let distortAmount = 0;
  let darken: number;

  if (flags.skipped) {
    stage = 'hold';
    photoAlpha = 1;
    darken = HOLD_DARKEN;
  } else if (flags.reducedMotion) {
    if (t < REDUCED_MOTION_STEP_MS) {
      stage = 'distort';
      photoAlpha = 0;
      darken = MAX_VICTORY_DARKEN;
    } else {
      stage = 'hold';
      photoAlpha = 1;
      darken = HOLD_DARKEN;
    }
  } else if (t < cfg.distortMs) {
    const p = t / cfg.distortMs;
    stage = 'distort';
    photoAlpha = 0;
    distortAmount = MAX_VICTORY_DISTORT * bell(p);
    darken = MAX_VICTORY_DARKEN * clamp01(p);
  } else if (t < total) {
    const p = (t - cfg.distortMs) / cfg.photoFadeMs;
    stage = 'photo';
    photoAlpha = clamp01(p);
    darken = MAX_VICTORY_DARKEN + (HOLD_DARKEN - MAX_VICTORY_DARKEN) * clamp01(p);
  } else {
    stage = 'hold';
    photoAlpha = 1;
    darken = HOLD_DARKEN;
  }

  if (flags.reducedDistortion) distortAmount = 0;

  const holdElapsed = flags.skipped ? Number.POSITIVE_INFINITY : flags.reducedMotion ? t - REDUCED_MOTION_STEP_MS : t - total;

  return Object.freeze({
    stage,
    distortAmount: Math.min(MAX_VICTORY_DISTORT, Math.max(0, distortAmount)),
    darken: clamp01(darken),
    photoAlpha: clamp01(photoAlpha),
    text: VICTORY_TITLE,
    textVisible: stage !== 'distort',
    skipAvailable: started,
    canSkip: started && stage !== 'hold',
    canDismiss: stage === 'hold' && holdElapsed >= cfg.minHoldMs,
    actions: VICTORY_ACTIONS,
  });
}

export interface DefeatTimeline {
  /** 0 under reduced distortion; otherwise 0..MAX_DEFEAT_CORRUPTION and 0 after the corruption window. */
  readonly corruptionAmount: number;
  readonly message: 'MEMORY LOST';
  readonly subMessage: 'GAME OVER';
  readonly showScore: true;
  readonly actions: readonly DefeatAction[];
}

export function defeatTimeline(
  elapsedMs: number,
  flags: PresentationFlags,
  cfg: UoPresentationConfig['defeat'] = UO_PRESENTATION_CONFIG.defeat,
): DefeatTimeline {
  const t = safeMs(elapsedMs);
  const inWindow = !flags.skipped && t < cfg.corruptionMs;
  const raw = inWindow ? MAX_DEFEAT_CORRUPTION * bell(t / cfg.corruptionMs) : 0;
  return Object.freeze({
    corruptionAmount: flags.reducedDistortion ? 0 : Math.min(MAX_DEFEAT_CORRUPTION, Math.max(0, raw)),
    message: 'MEMORY LOST',
    subMessage: 'GAME OVER',
    showScore: true,
    actions: DEFEAT_ACTIONS,
  });
}

export interface RewardViewInput {
  readonly standalone: boolean;
  /** A configured photograph source, or null/undefined/empty when none is configured. */
  readonly configuredPhotographSrc?: string | null;
  readonly devMode: boolean;
}

export interface RewardClue {
  readonly text: string;
  readonly provisional: true;
}

export interface RewardView {
  readonly kind: 'configured' | 'procedural-placeholder' | 'unavailable';
  readonly caption: string;
  /** Set only for the procedural placeholder. */
  readonly devOnlyLabel: 'DEVELOPMENT PLACEHOLDER' | null;
  /** Source of a configured photograph, otherwise null. */
  readonly src: string | null;
  /** Shown only in development or standalone, always labelled provisional. Never a production reward. */
  readonly clue: RewardClue | null;
}

export const PROVISIONAL_CLUE_SUFFIX = ' (provisional clue, pending approval)';
export const DEV_PLACEHOLDER_LABEL = 'DEVELOPMENT PLACEHOLDER';
export const PHOTOGRAPH_UNAVAILABLE_CAPTION = 'Photograph unavailable.';

/**
 * What the victory screen shows as the reward. A configured photograph wins. Without one, the procedural
 * placeholder appears only in development or standalone; otherwise the photograph is unavailable. The
 * result carries no unlock fields: no tape, no radio, no persistent change.
 */
export function rewardView(
  input: RewardViewInput,
  cfg: UoPresentationConfig['provisionalReward'] = UO_PRESENTATION_CONFIG.provisionalReward,
): RewardView {
  const devContext = input.devMode || input.standalone;
  const src = typeof input.configuredPhotographSrc === 'string' ? input.configuredPhotographSrc : '';
  const clue: RewardClue | null =
    devContext && cfg.clue.devOnly && cfg.clue.provisional
      ? Object.freeze({ text: `${cfg.clue.text}${PROVISIONAL_CLUE_SUFFIX}`, provisional: true as const })
      : null;

  if (src.length > 0) {
    return Object.freeze({ kind: 'configured', caption: cfg.caption, devOnlyLabel: null, src, clue });
  }
  if (devContext) {
    return Object.freeze({
      kind: 'procedural-placeholder',
      caption: cfg.caption,
      devOnlyLabel: DEV_PLACEHOLDER_LABEL,
      src: null,
      clue,
    });
  }
  return Object.freeze({
    kind: 'unavailable',
    caption: PHOTOGRAPH_UNAVAILABLE_CAPTION,
    devOnlyLabel: null,
    src: null,
    clue: null,
  });
}
