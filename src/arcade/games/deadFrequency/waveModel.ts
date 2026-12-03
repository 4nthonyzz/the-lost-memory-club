/**
 * Pure model of the single Dead Frequency CRT wave.
 * Presentation only. Deterministic: no Math.random, no Date.now.
 */

import { DF_PRESENTATION_CONFIG, type DfPresentationConfig } from './presentationConfig';

export interface WavePoint {
  readonly x: number;
  readonly y: number;
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

/** Deterministic hash of two integers to [-1, 1]. */
export function hashNoise(a: number, b: number): number {
  let h = (Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return (h / 0xffffffff) * 2 - 1;
}

/**
 * Peak amplitude (fraction of half height) for a clarity: linear between
 * `baseAmplitude` at clarity 0 and `flatVibration` at clarity 1.
 */
export function waveEnvelope(clarity: number, cfg: DfPresentationConfig = DF_PRESENTATION_CONFIG): number {
  const u = 1 - clarity01(clarity);
  return cfg.wave.flatVibration + (cfg.wave.baseAmplitude - cfg.wave.flatVibration) * u;
}

function clarity01(c: number): number {
  return clamp01(c);
}

/**
 * Points of one wave inside a `width` by `height` box, centered vertically.
 * Irregularity, harmonics, and noise grow with (1 - clarity) and with
 * `corruption` (0..1). The wave is normalized so its peak equals the
 * envelope, which makes the peak monotonic in clarity. With `reducedMotion`
 * time is frozen at 0. `noise` (default `effects.waveNoise`) adds or removes the hash-noise term;
 * the function stays pure and deterministic either way.
 */
export function wavePoints(
  clarity: number,
  timeMs: number,
  corruption: number,
  width: number,
  height: number,
  cfg: DfPresentationConfig = DF_PRESENTATION_CONFIG,
  reducedMotion = false,
  noise: boolean = cfg.effects.waveNoise,
): WavePoint[] {
  const w = cfg.wave;
  const u = 1 - clarity01(clarity);
  const k = clamp01(corruption);
  const chaos = clamp01(u * w.irregularity + k * 0.5);
  const t = reducedMotion || !Number.isFinite(timeMs) ? 0 : timeMs;
  const phase = (t / 1000) * w.speed;
  const step = Math.floor(t / w.noiseStepMs);
  const n = Math.max(2, Math.floor(w.samples));
  const raw: number[] = [];

  for (let i = 0; i < n; i++) {
    const f = i / (n - 1);
    const theta = f * w.cycles * 2 * Math.PI + phase;
    let s = Math.sin(theta);
    for (let h = 2; h <= 1 + w.harmonics; h++) {
      s += chaos * (Math.sin(h * theta + phase * (h - 1) * 0.7) / h) * 1.5;
    }
    if (noise && (u > 0 || k > 0)) {
      s += chaos * w.noiseAmplitude * hashNoise(i, step);
    }
    raw.push(s);
  }

  let peak = 0;
  for (const s of raw) peak = Math.max(peak, Math.abs(s));
  const env = waveEnvelope(clarity, cfg);
  const half = height / 2;
  const scale = peak > 0 ? env / peak : 0;

  return raw.map((s, i) => ({ x: (i / (n - 1)) * width, y: half + s * scale * half }));
}
