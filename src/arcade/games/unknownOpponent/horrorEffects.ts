/**
 * UNKNOWN OPPONENT horror effects (Batch 08-B, task 4.27).
 *
 * Pure parameter selection (`horrorEffectsModel`) plus drawing on a minimal canvas (`drawHorrorEffects`).
 * No React, DOM, Math.random, Date.now, or storage. Time is passed in. Everything is seeded and deterministic.
 *
 * Caps: every value is clamped to `UO_PRESENTATION_CONFIG.effects` and to the shared limits
 * (`maxDisplacementPx` bounds the color separation).
 *
 * NO RAPID FLASHING (documented rule): no effect alternates its alpha. Scanline alpha and the disruption pixel
 * count depend only on the corruption level and phase (not on time). Moving parts change position, never
 * alpha: disruption pixels relocate at most every 500 ms (2 Hz), the color separation wobbles with a 4 s period
 * (0.25 Hz), and the cracks only fade out once. All of them stay below `maxFlashesPerSecond` (3 Hz). The test
 * suite samples the model every 10 ms to check this.
 *
 * Reduced distortion: zero color separation, zero transform distortion, no disruption pixels, minimal scanlines
 * (alpha at most 0.02), and static cracks with a lower alpha.
 * Reduced motion: no time-varying offsets, so the values do not depend on `timeMs`. The only time dependence that
 * remains is the crack expiry (a crack is alive or not), and its alpha is constant while alive.
 *
 * Drawing never paints inside a protected rectangle (HUD band, health bars, telegraph label and band, indicator
 * areas, fighter core rectangles). Pixels that would intersect a protected rectangle are cut away. Everything is
 * also clipped to the arena rectangle, so nothing is drawn in the HUD band when the arena starts below it.
 */

import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import type { SharedLimits } from '../../shared/limits';
import { mixSeed } from '../../shared/rng';
import type { EnemyPhase } from './config';
import { UO_PRESENTATION_CONFIG } from './presentationConfig';
import type { UoPresentationConfig } from './presentationConfig';

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface HorrorFlags {
  readonly reducedMotion: boolean;
  readonly reducedDistortion: boolean;
}

export interface HorrorEvents {
  /** Presentation time (ms) of the latest heavy impact, if any. */
  readonly heavyImpactAtMs?: number;
  /** Phase transition progress 0..1 (0 or 1 means no transition in progress). */
  readonly transitionProgress: number;
  readonly revealActive: boolean;
  /**
   * Reveal progress 0..1. Transform distortion happens only in the first part of the reveal.
   * When omitted, the reveal is treated as past its first part (no distortion).
   */
  readonly revealProgress?: number;
}

export interface DisruptionPixel {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly alpha: number;
  readonly color: string;
}

/** A crack as short segments, normalized to the arena rectangle (0..1 on both axes). */
export interface Crack {
  readonly segments: readonly { readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number }[];
  readonly alpha: number;
}

export interface HorrorEffectsModel {
  readonly scanlineAlpha: number;
  readonly colorSeparationPx: number;
  readonly disruptionPixels: readonly DisruptionPixel[];
  readonly cracks: readonly Crack[];
  /** 0..1. Only during transitions and the first part of the reveal. */
  readonly transformDistortion: number;
  readonly enemyRect: Rect | null;
  readonly seed: number;
}

/** Minimal drawing surface (a subset of the renderer's Canvas2DLike). */
export interface EffectsCanvasLike {
  fillStyle: string | object;
  globalAlpha: number;
  fillRect(x: number, y: number, w: number, h: number): void;
  save(): void;
  restore(): void;
}

/** Slowest relocation interval of the disruption pixels, in ms (2 Hz). */
export const DISRUPTION_STEP_MS = 500;
/** Period of the color separation wobble, in ms (0.25 Hz). */
export const SEPARATION_PERIOD_MS = 4000;
/** Largest transform distortion value. */
export const MAX_TRANSFORM_DISTORTION = 0.6;
/** Minimal scanline alpha used with reduced distortion. */
export const REDUCED_SCANLINE_ALPHA = 0.02;
/** Scanline spacing in px. */
export const SCANLINE_SPACING_PX = 4;

const PHASE_FACTOR: Readonly<Record<EnemyPhase, number>> = Object.freeze({
  stranger: 0.25,
  anomaly: 1,
  entity: 1,
  reflection: 0.5,
});

const TRANSITION_PART = 0.35;
const REVEAL_PART = 0.25;
const CRACK_MARGIN = 0.04;

function finite(n: unknown, fallback = 0): number {
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback;
}

function clamp01(n: number): number {
  return n <= 0 ? 0 : n >= 1 ? 1 : n;
}

function h01(seed: number, n: number): number {
  return (mixSeed(seed, n) >>> 0) / 4294967296;
}

function makeCracks(impactAtMs: number, count: number, alpha: number): Crack[] {
  const seed = mixSeed(0x0c4ac, Math.floor(impactAtMs));
  const cracks: Crack[] = [];
  for (let i = 0; i < count; i += 1) {
    let x = 0.1 + h01(seed, i * 10 + 1) * 0.8;
    let y = 0.15 + h01(seed, i * 10 + 2) * 0.6;
    let angle = h01(seed, i * 10 + 3) * Math.PI * 2;
    const segments: { x1: number; y1: number; x2: number; y2: number }[] = [];
    for (let s = 0; s < 4; s += 1) {
      const len = 0.04 + h01(seed, i * 10 + 4 + s) * 0.05;
      angle += (h01(seed, i * 100 + 50 + s) - 0.5) * 1.2;
      const nx = Math.min(1 - CRACK_MARGIN, Math.max(CRACK_MARGIN, x + Math.cos(angle) * len));
      const ny = Math.min(1 - CRACK_MARGIN, Math.max(CRACK_MARGIN, y + Math.sin(angle) * len));
      segments.push({ x1: x, y1: y, x2: nx, y2: ny });
      x = nx;
      y = ny;
    }
    cracks.push({ segments, alpha });
  }
  return cracks;
}

/**
 * Pure effect parameters for one frame. `enemyRect` (px) places the disruption pixels near the enemy and the color
 * separation fringes beside it. Without it there are no disruption pixels and no fringes.
 */
export function horrorEffectsModel(
  phase: EnemyPhase,
  corruptionLevel: number,
  timeMs: number,
  events: HorrorEvents,
  flags: HorrorFlags,
  enemyRect: Rect | null = null,
  config: Readonly<UoPresentationConfig> = UO_PRESENTATION_CONFIG,
  limits: Readonly<SharedLimits> = DEFAULT_SHARED_LIMITS,
): HorrorEffectsModel {
  const caps = config.effects;
  const t = clamp01(finite(corruptionLevel) / 100);
  const time = finite(timeMs);
  const factor = PHASE_FACTOR[phase];
  const reducedMotion = flags.reducedMotion === true;
  const reducedDistortion = flags.reducedDistortion === true;

  // Scanlines: depend on the level only, so they never change with time.
  const scanBase = Math.min(caps.maxScanlineAlpha, caps.maxScanlineAlpha * t);
  const scanlineAlpha = reducedDistortion ? Math.min(scanBase, REDUCED_SCANLINE_ALPHA, caps.maxScanlineAlpha) : scanBase;

  // Color separation: slow bounded wobble (0.25 Hz), constant under reduced motion, zero under reduced distortion.
  const sepCap = Math.min(caps.maxColorSeparationPx, limits.maxDisplacementPx);
  const sepBase = sepCap * t * factor;
  const wobble = reducedMotion ? 1 : 0.75 + 0.25 * Math.sin((2 * Math.PI * time) / SEPARATION_PERIOD_MS);
  const colorSeparationPx = reducedDistortion ? 0 : Math.max(0, Math.min(sepCap, sepBase * wobble));

  const seed = mixSeed(0x0e1f, Math.floor(t * 100));

  // Disruption pixels: the count depends on the level only. Positions relocate at 2 Hz at most.
  const disruptionPixels: DisruptionPixel[] = [];
  if (!reducedDistortion && enemyRect !== null) {
    const count = Math.max(
      0,
      Math.min(Math.floor(caps.maxDisruptionPixels), Math.round(caps.maxDisruptionPixels * t * factor)),
    );
    const step = reducedMotion ? 0 : Math.floor(Math.max(0, time) / DISRUPTION_STEP_MS);
    const margin = 12;
    const color = config.palette[phase].accent;
    for (let i = 0; i < count; i += 1) {
      const s = mixSeed(seed, step * 64 + i);
      disruptionPixels.push({
        x: enemyRect.x - margin + h01(s, 1) * (enemyRect.w + 2 * margin),
        y: enemyRect.y - margin + h01(s, 2) * (enemyRect.h + 2 * margin),
        size: 2 + Math.floor(h01(s, 3) * 3),
        alpha: 0.4,
        color,
      });
    }
  }

  // Cracks: short-lived, only after a heavy impact.
  let cracks: Crack[] = [];
  const impactAt = events.heavyImpactAtMs;
  if (typeof impactAt === 'number' && Number.isFinite(impactAt)) {
    const age = time - impactAt;
    if (age >= 0 && age < caps.crackLifetimeMs) {
      const fade = 1 - age / caps.crackLifetimeMs;
      const alpha = reducedDistortion ? 0.4 : reducedMotion ? 0.6 : 0.75 * fade;
      const count = reducedDistortion ? 2 : 3 + Math.floor(t * 3);
      cracks = makeCracks(impactAt, count, alpha);
    }
  }

  // Transform distortion: one brief smooth bump per transition, or in the first part of the reveal.
  let transformDistortion = 0;
  if (!reducedDistortion && !reducedMotion) {
    const tp = finite(events.transitionProgress);
    if (tp > 0 && tp < TRANSITION_PART) {
      transformDistortion = MAX_TRANSFORM_DISTORTION * Math.sin((Math.PI * tp) / TRANSITION_PART);
    } else if (events.revealActive === true) {
      const rp = finite(events.revealProgress, 1);
      if (rp >= 0 && rp < REVEAL_PART) {
        transformDistortion = Math.max(
          transformDistortion,
          MAX_TRANSFORM_DISTORTION * Math.sin((Math.PI * rp) / REVEAL_PART),
        );
      }
    }
    transformDistortion = Math.max(0, Math.min(MAX_TRANSFORM_DISTORTION, transformDistortion));
  }

  return {
    scanlineAlpha,
    colorSeparationPx,
    disruptionPixels,
    cracks,
    transformDistortion,
    enemyRect: enemyRect === null ? null : { x: enemyRect.x, y: enemyRect.y, w: enemyRect.w, h: enemyRect.h },
    seed,
  };
}

/** True when the two rectangles overlap with a positive area (touching edges do not count). */
export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** Splits `r` into rectangles that cover `r` minus every hole. */
export function subtractRects(r: Rect, holes: readonly Rect[]): Rect[] {
  let pieces: Rect[] = [r];
  for (const hole of holes) {
    const next: Rect[] = [];
    for (const p of pieces) {
      if (!rectsIntersect(p, hole)) {
        next.push(p);
        continue;
      }
      const y0 = Math.max(p.y, hole.y);
      const y1 = Math.min(p.y + p.h, hole.y + hole.h);
      if (hole.y > p.y) next.push({ x: p.x, y: p.y, w: p.w, h: hole.y - p.y });
      if (hole.y + hole.h < p.y + p.h) next.push({ x: p.x, y: hole.y + hole.h, w: p.w, h: p.y + p.h - (hole.y + hole.h) });
      if (hole.x > p.x) next.push({ x: p.x, y: y0, w: hole.x - p.x, h: y1 - y0 });
      if (hole.x + hole.w < p.x + p.w) {
        next.push({ x: hole.x + hole.w, y: y0, w: p.x + p.w - (hole.x + hole.w), h: y1 - y0 });
      }
    }
    pieces = next;
  }
  return pieces;
}

function clipRect(r: Rect, bounds: Rect): Rect | null {
  const x0 = Math.max(r.x, bounds.x);
  const y0 = Math.max(r.y, bounds.y);
  const x1 = Math.min(r.x + r.w, bounds.x + bounds.w);
  const y1 = Math.min(r.y + r.h, bounds.y + bounds.h);
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

function paint(
  ctx: EffectsCanvasLike,
  r: Rect,
  arena: Rect,
  protectedRects: readonly Rect[],
  color: string,
  alpha: number,
): void {
  const clipped = clipRect(r, arena);
  if (clipped === null) return;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  for (const piece of subtractRects(clipped, protectedRects)) {
    if (piece.w > 0 && piece.h > 0) ctx.fillRect(piece.x, piece.y, piece.w, piece.h);
  }
}

/**
 * Draws the effects inside `arenaRect` only, never inside a protected rectangle. Order: scanlines, color
 * separation fringes, transform bars, disruption pixels, cracks.
 */
export function drawHorrorEffects(
  ctx: EffectsCanvasLike,
  model: HorrorEffectsModel,
  arenaRect: Rect,
  protectedRects: readonly Rect[],
): void {
  ctx.save();

  if (model.scanlineAlpha > 0) {
    for (let y = arenaRect.y; y < arenaRect.y + arenaRect.h; y += SCANLINE_SPACING_PX) {
      paint(ctx, { x: arenaRect.x, y, w: arenaRect.w, h: 1 }, arenaRect, protectedRects, '#000000', model.scanlineAlpha);
    }
  }

  const e = model.enemyRect;
  if (e !== null && model.colorSeparationPx > 0) {
    const s = model.colorSeparationPx;
    paint(ctx, { x: e.x - s, y: e.y, w: s, h: e.h }, arenaRect, protectedRects, '#ff2a2a', 0.3);
    paint(ctx, { x: e.x + e.w, y: e.y, w: s, h: e.h }, arenaRect, protectedRects, '#2affff', 0.3);
  }

  if (model.transformDistortion > 0) {
    const bars = Math.round(4 * model.transformDistortion / MAX_TRANSFORM_DISTORTION);
    for (let i = 0; i < bars; i += 1) {
      const y = arenaRect.y + h01(model.seed, 700 + i) * Math.max(0, arenaRect.h - 3);
      paint(ctx, { x: arenaRect.x, y, w: arenaRect.w, h: 3 }, arenaRect, protectedRects, '#ffffff', 0.08);
    }
  }

  for (const p of model.disruptionPixels) {
    paint(ctx, { x: p.x, y: p.y, w: p.size, h: p.size }, arenaRect, protectedRects, p.color, p.alpha);
  }

  for (const crack of model.cracks) {
    for (const seg of crack.segments) {
      const x1 = arenaRect.x + seg.x1 * arenaRect.w;
      const y1 = arenaRect.y + seg.y1 * arenaRect.h;
      const x2 = arenaRect.x + seg.x2 * arenaRect.w;
      const y2 = arenaRect.y + seg.y2 * arenaRect.h;
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1)) / 2));
      for (let k = 0; k <= steps; k += 1) {
        const px = x1 + ((x2 - x1) * k) / steps;
        const py = y1 + ((y2 - y1) * k) / steps;
        paint(ctx, { x: px, y: py, w: 2, h: 2 }, arenaRect, protectedRects, '#e8e8f0', crack.alpha);
      }
    }
  }

  ctx.globalAlpha = 1;
  ctx.restore();
}
