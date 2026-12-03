/**
 * Dead Frequency per-round presentation modifiers (pure; Req 31, Req 13).
 *
 * A function of the round number and the two accessibility settings only. The descriptor is
 * presentation-only: it has no gameplay fields and the engine never receives it.
 * No React, DOM, randomness, clocks, or storage.
 *
 * Round table (normal mode):
 *   1 Calibration                normal signals only
 *   2 Interference               static
 *   3 Unknown Presence           static, breathing, whispers, waveform shapes
 *   4 Unauthorized Transmission  + ghost buttons, unknown voice, manifestation
 *   5 The Lost Signal            + direct communication, manifestation
 * Layers accumulate (a later round keeps the earlier layers). Signal loss is optional at any
 * round start (Req 31.7) and is allowed unless Reduced_Distortion_Mode is on.
 *
 * Reduced distortion (Req 31.10, 31.11): no signal loss, no waveform distortion, breathing and
 * whispers audio replaced by captions, manifestation shown as a caption.
 * Reduced motion: the waveform is not animated.
 *
 * Rounds outside 1..5 (and non-integers) are clamped to the nearest valid round
 * (floored; NaN gives 1).
 */

export interface RoundModifierSettings {
  reducedMotion: boolean;
  reducedDistortion: boolean;
}

export type ManifestationStyle = 'none' | 'visual' | 'caption';

export interface RoundModifiers {
  /** Round used after clamping. */
  round: 1 | 2 | 3 | 4 | 5;
  /** Radio static audio layer (round 2 and later). */
  static: boolean;
  /** Breathing audio layer (round 3 and later); false in reduced distortion (caption instead). */
  breathing: boolean;
  /** Whispers audio layer (round 3 and later); false in reduced distortion (caption instead). */
  whispers: boolean;
  /** Ghost buttons shown (round 4 and later). */
  ghostButtons: boolean;
  /** Unknown voice effect (round 4 and later). */
  unknownVoice: boolean;
  /** Direct communication style (round 5). */
  directCommunication: boolean;
  /** Supernatural shapes in the waveform display (round 3 and later). */
  waveformShapes: boolean;
  /** Waveform distortion applied to the shapes; false in reduced distortion. */
  waveformDistortion: boolean;
  /** The waveform may animate; false in reduced motion. */
  waveformAnimated: boolean;
  /** A brief simulated signal loss may be shown at round start; false in reduced distortion. */
  signalLossAllowed: boolean;
  /** One brief manifestation before the first Valid_Cue (rounds 4 and 5). */
  manifestation: boolean;
  /** How the manifestation is presented. */
  manifestationStyle: ManifestationStyle;
  /** Captions for the active horror layers, in a fixed order. */
  captions: readonly string[];
}

export const CAPTION_STATIC = '[static]';
export const CAPTION_BREATHING = '[breathing]';
export const CAPTION_WHISPERS = '[whispers]';
export const CAPTION_UNKNOWN_VOICE = '[unknown voice]';
export const CAPTION_GHOST_SIGNAL = '[ghost signal]';
export const CAPTION_MANIFESTATION = '[manifestation]';
/** Caption for a simulated signal loss (Req 31.7). Shown by the view, not part of `captions`. */
export const CAPTION_SIGNAL_LOST = '[signal lost]';

function clampRound(round: number): 1 | 2 | 3 | 4 | 5 {
  if (!Number.isFinite(round)) return round === Number.POSITIVE_INFINITY ? 5 : 1;
  return Math.min(5, Math.max(1, Math.floor(round))) as 1 | 2 | 3 | 4 | 5;
}

export function roundModifiers(round: number, settings: RoundModifierSettings): Readonly<RoundModifiers> {
  const r = clampRound(round);
  const reducedDistortion = settings.reducedDistortion === true;
  const reducedMotion = settings.reducedMotion === true;

  const hasStatic = r >= 2;
  const hasPresence = r >= 3;
  const hasGhost = r >= 4;
  const hasManifestation = r >= 4;

  const captions: string[] = [];
  if (hasStatic) captions.push(CAPTION_STATIC);
  if (hasPresence) captions.push(CAPTION_BREATHING, CAPTION_WHISPERS);
  if (hasGhost) captions.push(CAPTION_UNKNOWN_VOICE, CAPTION_GHOST_SIGNAL);
  if (hasManifestation && reducedDistortion) captions.push(CAPTION_MANIFESTATION);

  return Object.freeze({
    round: r,
    static: hasStatic,
    breathing: hasPresence && !reducedDistortion,
    whispers: hasPresence && !reducedDistortion,
    ghostButtons: hasGhost,
    unknownVoice: hasGhost,
    directCommunication: r === 5,
    waveformShapes: hasPresence,
    waveformDistortion: hasPresence && !reducedDistortion,
    waveformAnimated: !reducedMotion,
    signalLossAllowed: !reducedDistortion,
    manifestation: hasManifestation,
    manifestationStyle: !hasManifestation ? 'none' : reducedDistortion ? 'caption' : 'visual',
    captions: Object.freeze(captions),
  });
}
