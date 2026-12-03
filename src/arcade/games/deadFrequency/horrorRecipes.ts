/**
 * Procedural fallback of the DEAD FREQUENCY horror and finale sound effects (Block 08-B).
 *
 * The original V3 played these events (breathing, knocking, footsteps, whispers, door creak, distant laugh,
 * disconnect, final tone) ONLY through recorded WAV samples. In the integrated build every recording is
 * optional and disabled by default (`audioManifest.ts`), so `samples.play(id)` returns null and those events
 * were silent. These recipes are synthesized by the shared audio engine and are used only when the recording
 * cannot play. The WHEN (scheduler, scenes, finale timeline) is unchanged: these recipes only give each
 * event a sound, its length and its level.
 *
 * Levels follow the original absolute sample gains (`presentationConfig.audio.gains` or the event gain, which
 * already carries the round progression and the narrative ducking), converted to the shared scope scale.
 *
 * Pure module: no DOM, no timers, no randomness (noise layers use fixed seeds).
 */

import type { CueLayer, CueRecipe } from '../../shared/audio/cues';
import type { DfHorrorId } from './presentationConfig';

/** Every id that can get a procedural sound: the optional horror ids plus the scene whisper. */
export type DfProceduralId = DfHorrorId;

/** Default length of an event that has no requested segment length, in ms. */
export const PROCEDURAL_DEFAULT_MS: Readonly<Record<DfProceduralId, number>> = Object.freeze({
  breathing: 3200,
  'heavy-breathing': 3000,
  'entity-breathing': 4000,
  knocking: 1600,
  'urgent-knocking': 1800,
  footsteps: 2400,
  whisper: 1800,
  'ambient-whisper': 2000,
  'distant-laugh': 1800,
  'door-creak': 1500,
  disconnect: 1200,
  'final-tone': 2500,
});

/**
 * Loudness compensation of the synthesized sounds against the recorded clips they replace. Filtered noise has
 * a much lower RMS than a normalized recording at the same peak. EDIT HERE to make the fallback louder or softer.
 */
export const PROCEDURAL_LOUDNESS: Readonly<Record<DfProceduralId, number>> = Object.freeze({
  breathing: 2.2,
  'heavy-breathing': 2,
  'entity-breathing': 2.4,
  knocking: 1.6,
  'urgent-knocking': 1.5,
  footsteps: 1.8,
  whisper: 2,
  'ambient-whisper': 2.2,
  'distant-laugh': 1.6,
  'door-creak': 1.6,
  disconnect: 1.4,
  'final-tone': 1.2,
});

const MIN_MS = 200;
const MAX_MS = 12000;

function noise(seed: number, filter: 'lowpass' | 'bandpass' | 'highpass', filterHz: number, q: number, startMs: number, durationMs: number, peak: number, attackMs: number, releaseMs: number): CueLayer {
  return { kind: 'noise', seed, filter, filterHz, q, startMs, durationMs, peak, attackMs, releaseMs };
}

function tone(wave: 'sine' | 'triangle' | 'sawtooth' | 'square', startHz: number, endHz: number, startMs: number, durationMs: number, peak: number, attackMs: number, releaseMs: number, detuneCents?: number): CueLayer {
  return { kind: 'tone', wave, startHz, endHz, startMs, durationMs, peak, attackMs, releaseMs, ...(detuneCents !== undefined ? { detuneCents } : {}) };
}

/** Repeats `unit(startMs, index)` every `periodMs` while it fits in `totalMs`. Always at least once. */
function repeat(totalMs: number, periodMs: number, unitMs: number, unit: (startMs: number, index: number) => CueLayer[]): CueLayer[] {
  const layers: CueLayer[] = [];
  for (let t = 0, i = 0; i === 0 || t + unitMs <= totalMs; t += periodMs, i += 1) {
    layers.push(...unit(t, i));
    if (layers.length > 60) break;
  }
  return layers;
}

function breathCycle(totalMs: number, periodMs: number, seed: number, inHz: number, outHz: number, peak: number, extra: (t: number) => CueLayer[] = () => []): CueLayer[] {
  const inhale = Math.round(periodMs * 0.42);
  const exhale = Math.round(periodMs * 0.48);
  return repeat(totalMs, periodMs, Math.min(periodMs, totalMs), (t, i) => [
    noise(seed + i, 'lowpass', inHz, 0.8, t, inhale, peak * 0.85, inhale * 0.45, inhale * 0.45),
    noise(seed + 50 + i, 'lowpass', outHz, 0.8, t + inhale + Math.round(periodMs * 0.05), exhale, peak, exhale * 0.3, exhale * 0.6),
    ...extra(t),
  ]);
}

function knock(t: number, seed: number, peak: number): CueLayer[] {
  return [
    noise(seed, 'lowpass', 220, 1.2, t, 90, peak, 4, 75),
    tone('sine', 95, 58, t, 120, peak * 0.7, 4, 100),
  ];
}

function layersFor(id: DfProceduralId, total: number): CueLayer[] {
  switch (id) {
    case 'breathing':
      return breathCycle(total, 1700, 3101, 900, 600, 0.9);
    case 'heavy-breathing':
      return breathCycle(total, 1150, 3201, 700, 450, 1, (t) => [noise(3290 + t, 'bandpass', 1300, 2, t + 450, 500, 0.35, 120, 300)]);
    case 'entity-breathing':
      return breathCycle(total, 2000, 3301, 420, 280, 1, (t) => [tone('sine', 48, 44, t, Math.min(1900, total - t), 0.35, 400, 600)]);
    case 'knocking':
      // Groups of three knocks, then a pause.
      return repeat(total, 1100, 700, (t, i) => [...knock(t, 3401 + i * 3, 1), ...knock(t + 230, 3402 + i * 3, 0.9), ...knock(t + 460, 3403 + i * 3, 0.95)]);
    case 'urgent-knocking':
      return repeat(total, 170, 120, (t, i) => knock(t, 3501 + i, i % 2 === 0 ? 1 : 0.85));
    case 'footsteps':
      return repeat(total, 540, 140, (t, i) => [
        noise(3601 + i, 'lowpass', 340, 0.9, t, 130, i % 2 === 0 ? 1 : 0.85, 8, 110),
        tone('sine', 72, 50, t, 110, 0.45, 6, 90),
      ]);
    case 'whisper':
      return repeat(total, 420, 340, (t, i) => [noise(3701 + i, 'bandpass', i % 2 === 0 ? 2900 : 3400, 6, t, 340, 0.9, 110, 180)]);
    case 'ambient-whisper':
      return repeat(total, 560, 460, (t, i) => [noise(3801 + i, 'bandpass', i % 2 === 0 ? 2200 : 2600, 5, t, 460, 0.9, 160, 240)]);
    case 'distant-laugh':
      return repeat(Math.min(total, 1400), 230, 170, (t, i) => [
        tone('triangle', 300 - i * 12, 230 - i * 10, t, 170, 0.55 * Math.max(0.35, 1 - i * 0.12), 20, 110),
        noise(3901 + i, 'bandpass', 1100, 3, t, 170, 0.35, 20, 110),
      ]);
    case 'door-creak':
      return [
        tone('sawtooth', 170, 330, 0, Math.round(total * 0.55), 0.35, 120, 80, 12),
        tone('sawtooth', 330, 140, Math.round(total * 0.5), Math.round(total * 0.5), 0.3, 60, 200, -9),
        noise(4001, 'bandpass', 950, 6, 0, total, 0.45, 150, 250),
      ];
    case 'disconnect':
      return [
        noise(4101, 'highpass', 1800, 0.7, 0, 220, 0.9, 5, 120),
        tone('square', 420, 55, 120, Math.max(400, total - 120), 0.35, 10, 300),
      ];
    case 'final-tone':
      return [tone('sine', 880, 880, 0, total, 0.75, 40, Math.min(700, total / 2))];
    default:
      return [];
  }
}

/** The procedural recipe of a horror or finale id, `durationMs` long (default: its own length). */
export function proceduralHorrorRecipe(id: DfProceduralId, durationMs?: number): CueRecipe | null {
  const base = PROCEDURAL_DEFAULT_MS[id];
  if (base === undefined) return null;
  const requested = typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs > 0 ? durationMs : base;
  const total = Math.round(Math.min(MAX_MS, Math.max(MIN_MS, requested)));
  const layers = layersFor(id, total).filter((layer) => layer.startMs < total);
  if (layers.length === 0) return null;
  const end = Math.max(total, ...layers.map((layer) => layer.startMs + layer.durationMs));
  return { id: `df-proc-${id}`, durationMs: end, layers };
}

/** Highest layer peak of a recipe (the denominator of the level conversion). */
export function recipePeak(recipe: CueRecipe): number {
  return recipe.layers.reduce((max, layer) => Math.max(max, layer.peak), 0);
}

/**
 * Scope level (0..1) of a procedural event whose recorded clip would have played at `absoluteGain`
 * (the same absolute scale as the samples: output = recipe peak * level * scope ceiling), times its loudness
 * compensation. A gain of 0 stays silent.
 */
export function proceduralHorrorLevel(id: DfProceduralId, recipe: CueRecipe, absoluteGain: number, scopeMaxGain: number): number {
  if (!Number.isFinite(absoluteGain) || absoluteGain <= 0) return 0;
  const peak = recipePeak(recipe);
  if (peak <= 0 || scopeMaxGain <= 0) return 0;
  const level = (absoluteGain / (peak * scopeMaxGain)) * (PROCEDURAL_LOUDNESS[id] ?? 1);
  return Math.min(1, Math.max(0, level));
}
