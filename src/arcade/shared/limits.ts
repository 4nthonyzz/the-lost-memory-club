/**
 * Shared safety and test limits for the arcade modules.
 * Configuration only: no logic, no gameplay effect. Provisional defaults
 * come from the design's SharedLimits interface.
 */

export interface SharedLimits {
  /** Ceiling for the master gain node (0..1 scale). */
  readonly maxGain: number;
  /** Minimum ramp time for any gain change, in ms (avoids clicks). */
  readonly minRampMs: number;
  /** Upper bound of full-screen flashes in any one second. */
  readonly maxFlashesPerSecond: number;
  /** Upper bound of screen displacement from corruption effects, in px. */
  readonly maxDisplacementPx: number;
  /** Upper bound of a shutdown effect duration, in ms. */
  readonly maxShutdownMs: number;
  /** Seeded iterations per property test. */
  readonly propertyIterations: number;
}

export const DEFAULT_SHARED_LIMITS: SharedLimits = Object.freeze({
  maxGain: 0.3,
  minRampMs: 50,
  maxFlashesPerSecond: 3,
  maxDisplacementPx: 4,
  maxShutdownMs: 500,
  propertyIterations: 100,
});
