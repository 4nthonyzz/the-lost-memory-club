/**
 * DEAD FREQUENCY tuning math. Pure functions, no React, DOM, randomness, or clocks.
 * Req 27.5, 27.6, 27.8, 27.12.
 */

import { DEFAULT_DEAD_FREQUENCY_CONFIG, MAX_FREQUENCY, MIN_FREQUENCY } from './config';
import type { DeadFrequencyConfig } from './config';

/** Clamps a value to an integer frequency in 0..100. NaN becomes 0; fractions are rounded. */
export function clampFrequency(n: number): number {
  if (Number.isNaN(n)) return MIN_FREQUENCY;
  if (n >= MAX_FREQUENCY) return MAX_FREQUENCY;
  if (n <= MIN_FREQUENCY) return MIN_FREQUENCY;
  return Math.round(n);
}

/** Moves the tuner by `delta`, clamped to 0..100. */
export function adjustFrequency(current: number, delta: number): number {
  return clampFrequency(clampFrequency(current) + (Number.isNaN(delta) ? 0 : delta));
}

/**
 * Signal_Strength = 100 - |current - target| on clamped integer inputs.
 * 100 at the target, strictly decreasing with distance, no flat region, within 0..100.
 */
export function signalStrength(current: number, target: number): number {
  return MAX_FREQUENCY - Math.abs(clampFrequency(current) - clampFrequency(target));
}

/**
 * Round modifiers of the clarity falloff (DF Lost Signal, Req 27.29, 27.31). Every field is
 * optional and clamped to 0..1; they only narrow the falloff, so clarity at distance 0 stays 1
 * and the function stays non-increasing in the distance for any fixed modifiers.
 */
export interface ClarityMods {
  /** Falloff distance in tuner steps (default: the configured `clarityFalloffSteps`). */
  falloffSteps?: number;
  /** 0..1, a drift is active or imminent. */
  drift?: number;
  /** 0..1, the share of lost Connection_Stability. */
  stabilityLoss?: number;
  /** 0..1, round interference. */
  interference?: number;
}

function unit(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** Smallest share of the base falloff the modifiers can leave (keeps the function well defined). */
const MIN_FALLOFF_SHARE = 0.1;

/**
 * Clarity of the single wave, 0..1: `(F - d) / F` clamped at 0, with `d = |tuned - target|` on
 * clamped inputs and `F` the falloff narrowed by `mods`. 1 at distance 0, non-increasing in the
 * distance. The tuning band 0..100 does not wrap, so the distance is the plain absolute difference.
 */
export function signalClarity(tuned: number, target: number, mods: ClarityMods = {}): number {
  const base = mods.falloffSteps ?? DEFAULT_DEAD_FREQUENCY_CONFIG.clarityFalloffSteps;
  const share = Math.max(
    MIN_FALLOFF_SHARE,
    (1 - 0.3 * unit(mods.drift)) * (1 - 0.4 * unit(mods.stabilityLoss)) * (1 - 0.3 * unit(mods.interference)),
  );
  const falloff = base * share;
  const distance = Math.abs(clampFrequency(tuned) - clampFrequency(target));
  if (!(falloff > 0)) return distance === 0 ? 1 : 0;
  return Math.max(0, Math.min(1, (falloff - distance) / falloff));
}

/**
 * Narrative_Frequency in MHz for a normalized tuner value (Req 27.20):
 * `round1(narrativeMHz + (normalized - narrativeBase) * mhzPerUnit)`.
 *
 * Computed in integer tenths, so no floating-point error accumulates, and strictly increasing
 * in `normalized` (validated: mhzPerUnit is at least 0.1). `narrativeBase` is the dial position
 * the narrative frequency belongs to. It defaults to the configured `display.baseTarget`; pass
 * `state.baseTarget` when a narrative override is in effect. It is independent of the seeded
 * round targets (3.22), so the MHz scale never changes between rounds. The normalized input is
 * clamped to 0..100.
 */
export function displayMHz(
  normalized: number,
  config: Pick<DeadFrequencyConfig, 'display'> = DEFAULT_DEAD_FREQUENCY_CONFIG,
  narrativeBase: number = config.display.baseTarget,
): number {
  const narrativeTenths = Math.round(config.display.narrativeMHz * 10);
  const perUnitTenths = Math.round(config.display.mhzPerUnit * 10);
  const tenths = narrativeTenths + (clampFrequency(normalized) - narrativeBase) * perUnitTenths;
  return tenths / 10;
}

/** `displayMHz` formatted with exactly one decimal (for example "89.4"). */
export function formatMHz(
  normalized: number,
  config: Pick<DeadFrequencyConfig, 'display'> = DEFAULT_DEAD_FREQUENCY_CONFIG,
  narrativeBase: number = config.display.baseTarget,
): string {
  return displayMHz(normalized, config, narrativeBase).toFixed(1);
}

/** True when |current - target| <= tolerance (inclusive window, Req 27.8). */
export function inTolerance(current: number, target: number, tolerance: number): boolean {
  return Math.abs(clampFrequency(current) - clampFrequency(target)) <= tolerance;
}
