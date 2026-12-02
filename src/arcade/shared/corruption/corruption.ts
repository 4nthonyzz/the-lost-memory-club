/**
 * Corruption_System (pure). Maps a Corruption_Level (0..100), a seed and the
 * accessibility mode to deterministic effect parameters. Output depends only
 * on its inputs. No React, DOM, Math.random, Date.now, window, or storage.
 *
 * The parameters are presentation data. They are never an engine input.
 */

import { DEFAULT_SHARED_LIMITS, type SharedLimits } from '../limits';
import { mixSeed, nextInt } from '../rng';

export const MIN_LEVEL = 0;
export const MAX_LEVEL = 100;

/** Length of the generated flash timeline, in ms. */
export const FLASH_HORIZON_MS = 10000;

/** Accessibility and presentation mode. `ArcadeSettings` is structurally assignable. */
export interface EffectMode {
  readonly reducedMotion: boolean;
  readonly reducedDistortion: boolean;
  /** Shutdown is allowed only when the caller is inside a presentation sequence. */
  readonly inPresentationSequence?: boolean;
}

export interface EffectParameters {
  /** The clamped level that produced these parameters. */
  readonly level: number;
  /** 0..1. Grows with level. */
  readonly scanlineIntensity: number;
  /** False in reduced motion (static scanlines). */
  readonly scanlinesAnimated: boolean;
  /** Integer number of glitch bands. 0 in reduced distortion. */
  readonly glitchBands: number;
  /** Seed for band placement by the drawing code. */
  readonly glitchSeed: number;
  /** 0..limits.maxDisplacementPx. 0 in reduced motion and reduced distortion. */
  readonly displacementPx: number;
  /** 0..limits.maxFlashesPerSecond. 0 in either reduced mode. */
  readonly flashesPerSecond: number;
  /** Flash start times in ms, ascending, within FLASH_HORIZON_MS. */
  readonly flashScheduleMs: readonly number[];
  /** True only in a presentation sequence, outside reduced distortion. */
  readonly shutdown: boolean;
  /** 0 unless `shutdown`; never above limits.maxShutdownMs. */
  readonly shutdownMs: number;
  /** 0..1. 0 in reduced distortion. */
  readonly audioDistortion: number;
  /** Always true: effects never draw over the HUD, text, or subtitles. */
  readonly hudExcluded: true;
}

/** Integer 0..100. NaN becomes 0, infinities clamp, fractions round. */
export function clampLevel(n: number): number {
  if (typeof n !== 'number' || Number.isNaN(n)) return MIN_LEVEL;
  if (n <= MIN_LEVEL) return MIN_LEVEL;
  if (n >= MAX_LEVEL) return MAX_LEVEL;
  return Math.round(n);
}

/** A usable non-negative finite limit; anything else counts as 0. */
function cap(value: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Largest number of flashes starting inside any half-open window
 * [t, t + windowMs). Input need not be sorted. A window of 0 or less, or an
 * empty schedule, gives 0.
 */
export function maxFlashesInAnyWindow(schedule: readonly number[], windowMs: number): number {
  if (!(windowMs > 0) || schedule.length === 0) return 0;
  const sorted = [...schedule].sort((a, b) => a - b);
  let best = 0;
  let lo = 0;
  for (let hi = 0; hi < sorted.length; hi += 1) {
    while (sorted[hi] - sorted[lo] >= windowMs) lo += 1;
    best = Math.max(best, hi - lo + 1);
  }
  return best;
}

function buildFlashSchedule(flashesPerSecond: number, seed: number, maxPerSecond: number): number[] {
  if (flashesPerSecond <= 0 || maxPerSecond <= 0) return [];
  // The interval is above 1000 / maxPerSecond, so at most maxPerSecond flashes
  // fit in any 1000 ms window.
  const interval = Math.max(
    Math.floor(1000 / maxPerSecond) + 1,
    Math.round(1000 / flashesPerSecond),
  );
  const start = nextInt(mixSeed(seed, 2), interval).value;
  const times: number[] = [];
  for (let t = start; t < FLASH_HORIZON_MS; t += interval) times.push(t);
  return times;
}

/**
 * Deterministic effect parameters. Every visual quantity grows monotonically
 * with level, then the limits and the reduced modes are applied.
 */
export function effectParameters(
  level: number,
  seed: number,
  mode: EffectMode,
  limits: Readonly<SharedLimits> = DEFAULT_SHARED_LIMITS,
): EffectParameters {
  const lv = clampLevel(level);
  const t = lv / MAX_LEVEL;
  const reducedMotion = mode.reducedMotion === true;
  const reducedDistortion = mode.reducedDistortion === true;

  const maxFlashes = Math.floor(cap(limits.maxFlashesPerSecond));
  const flashesPerSecond =
    reducedMotion || reducedDistortion ? 0 : Math.min(maxFlashes, Math.floor(t * (maxFlashes + 1)));

  const displacementPx =
    reducedMotion || reducedDistortion ? 0 : Math.min(cap(limits.maxDisplacementPx), t * cap(limits.maxDisplacementPx));

  const glitchBands = reducedDistortion ? 0 : Math.floor(t * 6);

  const shutdownAllowed = mode.inPresentationSequence === true && !reducedDistortion && lv >= 90;
  const shutdownMs = shutdownAllowed ? Math.min(cap(limits.maxShutdownMs), Math.round(t * cap(limits.maxShutdownMs))) : 0;

  return {
    level: lv,
    scanlineIntensity: t * 0.6,
    scanlinesAnimated: !reducedMotion,
    glitchBands,
    glitchSeed: mixSeed(seed, 1),
    displacementPx,
    flashesPerSecond,
    flashScheduleMs: buildFlashSchedule(flashesPerSecond, seed, maxFlashes),
    shutdown: shutdownMs > 0,
    shutdownMs,
    audioDistortion: reducedDistortion ? 0 : t * 0.5,
    hudExcluded: true,
  };
}
