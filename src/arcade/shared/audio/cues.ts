/**
 * Original procedural cue recipes (pure data) and a builder that turns a recipe into Web Audio
 * nodes through the minimal AudioContextLike interface. No samples, no third-party audio.
 * Noise is generated from the seeded RNG (no Math.random), so a recipe always sounds the same.
 * Every envelope starts and ends at 0 and never exceeds 1 relative to the scope.
 */

import { next } from '../rng';
import type {
  AudioContextLike,
  AudioNodeLike,
  GainNodeLike,
  SourceNodeLike,
} from './audioEngine';

export type ToneWave = 'sine' | 'triangle' | 'square' | 'sawtooth';

interface LayerBase {
  /** Start offset inside the cue, in ms. */
  readonly startMs: number;
  readonly durationMs: number;
  /** Envelope peak, 0..1 relative to the scope. */
  readonly peak: number;
  readonly attackMs: number;
  readonly releaseMs: number;
}

export interface ToneLayer extends LayerBase {
  readonly kind: 'tone';
  readonly wave: ToneWave;
  readonly startHz: number;
  readonly endHz: number;
  readonly detuneCents?: number;
}

export interface NoiseLayer extends LayerBase {
  readonly kind: 'noise';
  readonly seed: number;
  readonly filter: 'lowpass' | 'bandpass' | 'highpass';
  readonly filterHz: number;
  readonly q: number;
}

export type CueLayer = ToneLayer | NoiseLayer;

export interface CueRecipe {
  readonly id: string;
  /** Total length; every layer ends at or before this. */
  readonly durationMs: number;
  readonly layers: readonly CueLayer[];
}

export interface EnvelopePoint {
  readonly timeMs: number;
  readonly value: number;
}

/** Envelope as absolute-in-cue points: 0 -> peak -> peak -> 0. */
export function envelopePoints(layer: LayerBase): EnvelopePoint[] {
  const dur = Math.max(1, layer.durationMs);
  const attack = Math.min(Math.max(0, layer.attackMs), dur / 2);
  const release = Math.min(Math.max(0, layer.releaseMs), dur / 2);
  const peak = Math.min(1, Math.max(0, layer.peak));
  const t0 = layer.startMs;
  return [
    { timeMs: t0, value: 0 },
    { timeMs: t0 + attack, value: peak },
    { timeMs: t0 + dur - release, value: peak },
    { timeMs: t0 + dur, value: 0 },
  ];
}

/* ---------- Recipes ---------- */

/** Short soft blip. */
export const CUE_COLLECT: CueRecipe = {
  id: 'collect',
  durationMs: 100,
  layers: [
    { kind: 'tone', wave: 'sine', startHz: 660, endHz: 990, startMs: 0, durationMs: 100, peak: 0.35, attackMs: 50, releaseMs: 50 },
  ],
};

/** Low pulsing tone, about 1 s, no harsh highs. */
export const CUE_WARNING: CueRecipe = {
  id: 'warning',
  durationMs: 1000,
  layers: [0, 340, 680].map(
    (startMs): ToneLayer => ({
      kind: 'tone',
      wave: 'triangle',
      startHz: 110,
      endHz: 98,
      startMs,
      durationMs: 300,
      peak: 0.4,
      attackMs: 60,
      releaseMs: 140,
    }),
  ),
};

/** Two soft low thumps. */
export const CUE_HEARTBEAT: CueRecipe = {
  id: 'heartbeat',
  durationMs: 400,
  layers: [0, 220].map(
    (startMs): ToneLayer => ({
      kind: 'tone',
      wave: 'sine',
      startHz: 62,
      endHz: 44,
      startMs,
      durationMs: 160,
      peak: startMs === 0 ? 0.7 : 0.5,
      attackMs: 50,
      releaseMs: 100,
    }),
  ),
};

/** Short filtered noise. */
export const CUE_STATIC: CueRecipe = {
  id: 'static',
  durationMs: 220,
  layers: [
    { kind: 'noise', seed: 1701, filter: 'lowpass', filterHz: 2000, q: 0.7, startMs: 0, durationMs: 220, peak: 0.25, attackMs: 50, releaseMs: 100 },
  ],
};

/** Short detuned tone. */
export const CUE_DISTORTION: CueRecipe = {
  id: 'distortion',
  durationMs: 300,
  layers: [
    { kind: 'tone', wave: 'triangle', startHz: 140, endHz: 95, detuneCents: 0, startMs: 0, durationMs: 300, peak: 0.3, attackMs: 50, releaseMs: 150 },
    { kind: 'tone', wave: 'triangle', startHz: 147, endHz: 100, detuneCents: 37, startMs: 0, durationMs: 300, peak: 0.25, attackMs: 50, releaseMs: 150 },
  ],
};

/** Brief, subtle electronic interference (250-400 ms, low level). */
export const CUE_INTERFERENCE: CueRecipe = {
  id: 'interference',
  durationMs: 320,
  layers: [
    { kind: 'noise', seed: 4242, filter: 'bandpass', filterHz: 900, q: 4, startMs: 0, durationMs: 320, peak: 0.12, attackMs: 50, releaseMs: 160 },
    { kind: 'tone', wave: 'sine', startHz: 440, endHz: 470, startMs: 40, durationMs: 240, peak: 0.06, attackMs: 50, releaseMs: 120 },
  ],
};

export const CUE_RECIPES: Readonly<Record<string, CueRecipe>> = Object.freeze({
  collect: CUE_COLLECT,
  warning: CUE_WARNING,
  heartbeat: CUE_HEARTBEAT,
  static: CUE_STATIC,
  distortion: CUE_DISTORTION,
  interference: CUE_INTERFERENCE,
});

/* ---------- Music pattern data (used by Snake sound in task 2.11) ---------- */

export interface MusicStep {
  /** Frequency in Hz, or null for a rest. */
  readonly hz: number | null;
  /** Length in steps. */
  readonly steps: number;
}

export interface MusicPattern {
  readonly id: string;
  readonly bpm: number;
  readonly wave: ToneWave;
  readonly peak: number;
  readonly loop: readonly MusicStep[];
}

export type MusicPhase = 'calm' | 'tense';

export const MUSIC_PATTERNS: Readonly<Record<MusicPhase, MusicPattern>> = Object.freeze({
  calm: {
    id: 'music-calm',
    bpm: 72,
    wave: 'triangle',
    peak: 0.18,
    loop: [
      { hz: 220, steps: 2 },
      { hz: 261.63, steps: 2 },
      { hz: 329.63, steps: 2 },
      { hz: null, steps: 2 },
      { hz: 261.63, steps: 2 },
      { hz: 196, steps: 2 },
      { hz: null, steps: 4 },
    ],
  },
  tense: {
    id: 'music-tense',
    bpm: 96,
    wave: 'triangle',
    peak: 0.2,
    loop: [
      { hz: 110, steps: 1 },
      { hz: null, steps: 1 },
      { hz: 116.54, steps: 1 },
      { hz: null, steps: 1 },
      { hz: 110, steps: 1 },
      { hz: null, steps: 1 },
      { hz: 98, steps: 2 },
      { hz: null, steps: 2 },
    ],
  },
});

/* ---------- Builder ---------- */

export interface CueBuildOutput {
  nodes: AudioNodeLike[];
  sources: SourceNodeLike[];
}

/** Deterministic noise samples in [-1, 1]. */
export function fillNoise(target: Float32Array, seed: number): void {
  let s = seed;
  for (let i = 0; i < target.length; i += 1) {
    const r = next(s);
    s = r.seed;
    target[i] = r.value * 2 - 1;
  }
}

/**
 * Builds every layer of `recipe` into `destination`, scheduled from `when` (seconds). Sources
 * are started and stopped here. Created nodes are pushed to `out` as they are made, so the caller
 * can release them even if building throws part-way. Returns the cue end time in seconds.
 */
export function buildCue(
  ctx: AudioContextLike,
  recipe: CueRecipe,
  destination: GainNodeLike,
  when: number,
  out: CueBuildOutput,
): number {
  let end = when;
  for (const layer of recipe.layers) {
    const t0 = when + layer.startMs / 1000;
    const t1 = t0 + Math.max(1, layer.durationMs) / 1000;
    const env = ctx.createGain();
    out.nodes.push(env);
    const points = envelopePoints(layer);
    env.gain.setValueAtTime(0, when + points[0].timeMs / 1000);
    for (let i = 1; i < points.length; i += 1) {
      env.gain.linearRampToValueAtTime(points[i].value, when + points[i].timeMs / 1000);
    }
    env.connect(destination);

    let source: SourceNodeLike;
    if (layer.kind === 'tone') {
      const osc = ctx.createOscillator();
      out.nodes.push(osc);
      osc.type = layer.wave;
      osc.frequency.setValueAtTime(layer.startHz, t0);
      osc.frequency.linearRampToValueAtTime(layer.endHz, t1);
      if (layer.detuneCents !== undefined && osc.detune) {
        osc.detune.setValueAtTime(layer.detuneCents, t0);
      }
      osc.connect(env);
      source = osc;
    } else {
      const length = Math.max(1, Math.ceil((Math.max(1, layer.durationMs) / 1000) * ctx.sampleRate));
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      fillNoise(buffer.getChannelData(0), layer.seed);
      const src = ctx.createBufferSource();
      out.nodes.push(src);
      src.buffer = buffer;
      src.loop = false;
      const filter = ctx.createBiquadFilter();
      out.nodes.push(filter);
      filter.type = layer.filter;
      filter.frequency.setValueAtTime(layer.filterHz, t0);
      filter.Q.setValueAtTime(layer.q, t0);
      src.connect(filter);
      filter.connect(env);
      source = src;
    }
    out.sources.push(source);
    source.start(t0);
    source.stop(t1);
    if (t1 > end) end = t1;
  }
  return end;
}
