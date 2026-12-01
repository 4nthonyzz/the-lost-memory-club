/**
 * Pure pulse maths for the tape and token pickups (gameplay-polish 7.1). Everything here only feeds scale x/z,
 * rotation about the vertical axis and a material parameter, so pickups never leave their support surface and
 * no mesh, light, texture or draw call is added.
 */

/** Pre-feature values, kept for regression tests. */
export const PRE_FEATURE_TOKEN_EMISSIVE = 0.2
export const PRE_FEATURE_TAPE_GLOW_OPACITY = 0.92

export const TOKEN_PULSE_AMPLITUDE = 0.05
export const TAPE_PULSE_AMPLITUDE = 0.04
/** Resting token emissive intensity (the design floor is 0.45). */
export const TOKEN_EMISSIVE_BASE = 0.7
export const TOKEN_EMISSIVE_SWING = 0.25
/** Static raised highlight held when reduced motion is on. */
export const TOKEN_EMISSIVE_REDUCED = TOKEN_EMISSIVE_BASE + TOKEN_EMISSIVE_SWING
export const TOKEN_SPIN_RATE = 0.8

/** Horizontal scale for a token. Reduced motion holds the raised static scale. */
export function tokenPulseScale(timeMs: number, reduced: boolean): number {
  return reduced ? 1 + TOKEN_PULSE_AMPLITUDE : 1 + Math.sin(timeMs / 360) * TOKEN_PULSE_AMPLITUDE
}

/** Token emissive intensity; never below the 0.45 floor. */
export function tokenEmissiveIntensity(timeMs: number, reduced: boolean): number {
  return reduced ? TOKEN_EMISSIVE_REDUCED : TOKEN_EMISSIVE_BASE + Math.sin(timeMs / 360) * TOKEN_EMISSIVE_SWING
}

/** Rotation increment (radians) for a token this frame; zero when reduced. */
export function tokenSpinDelta(deltaSec: number, reduced: boolean): number {
  return reduced ? 0 : deltaSec * TOKEN_SPIN_RATE
}

/** Horizontal scale for the active tape. Reduced motion holds the raised static scale. */
export function tapePulseScale(timeMs: number, reduced: boolean): number {
  return reduced ? 1 + TAPE_PULSE_AMPLITUDE : 1 + Math.sin(timeMs / 330) * TAPE_PULSE_AMPLITUDE
}
