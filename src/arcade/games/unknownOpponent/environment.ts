/**
 * UNKNOWN OPPONENT environment: the Midnight Rentals video store and arcade (Batch 08-B, task 4.27).
 *
 * Pure module: no React, DOM, Math.random, Date.now, or storage. Time is passed in. The layer description
 * (`environmentModel`) is a pure function of its inputs. `drawEnvironment` only uses basic Canvas 2D calls
 * (`fillRect`, `fillText`, `globalAlpha`, `fillStyle`, `save`, `restore`).
 *
 * Coordinates: the model is resolution independent. `u` and `w` are fractions of the canvas width. `v` and `h`
 * are fractions of the ARENA height (the canvas below the HUD band). Nothing is ever drawn above `HUD_BAND`.
 *
 * Fighter contrast (documented rule): the wall decoration is busy and colorful, so a "contrast veil" (black,
 * constant alpha) covers the lane behind the fighters (`veil`), and the floor band is darkened and drawn with
 * low-saturation tiles (black and gray overlays only, no extra hues). Fighters therefore always read against
 * a darker, calmer band than the wall above.
 *
 * Neon rule: the "MIDNIGHT RENTALS" sign is steady. In anomaly and entity it may dim slowly (period 6 s,
 * at most 30% of its alpha, so far below 3 Hz). With reducedMotion it never changes. With reducedDistortion it
 * also stays steady.
 *
 * Spectators are presentation only. They expose no hit box, collision, or damage field, they never take part in
 * the simulation, and they stay in the background band (above the floor line, below the HUD band).
 *
 * Reduced motion: the whole model is independent of `timeMs`.
 */

import { mixSeed } from '../../shared/rng';
import type { EnemyPhase } from './config';
import { UO_PRESENTATION_CONFIG } from './presentationConfig';
import type { PhasePalette, UoPresentationConfig } from './presentationConfig';

/** Height in px of the HUD band. Must equal `HUD_BAND_PX` of renderer.ts (checked by a test). */
export const ENV_HUD_BAND_PX = 76;
/** Floor line as a fraction of the arena height. Must equal `FLOOR_FRACTION` of renderer.ts (checked by a test). */
export const ENV_FLOOR_FRACTION = 0.86;

export const NEON_TEXT = 'MIDNIGHT RENTALS';
/** Original, fictional poster titles. */
export const POSTER_TITLES: readonly string[] = Object.freeze([
  'NIGHT SHIFT AT THE PIER',
  'THE QUIET TAPE',
  'REWIND: LAST CALL',
]);

/** Slow period of the neon dimming in anomaly and entity, in ms. */
export const NEON_DIM_PERIOD_MS = 6000;
/** Largest fraction of the neon alpha that the slow dimming may remove. */
export const NEON_MAX_DIM = 0.3;
/** Period of the spectator sway in stranger, in ms. */
export const SPECTATOR_SWAY_PERIOD_MS = 2600;

export interface EnvironmentFlags {
  readonly reducedMotion: boolean;
  readonly reducedDistortion: boolean;
}

/** Normalized rectangle: u, w of the width; v, h of the arena height. */
export interface EnvRect {
  readonly u: number;
  readonly v: number;
  readonly w: number;
  readonly h: number;
}

export interface EnvTape extends EnvRect {
  readonly color: string;
  /** A missing tape leaves a gap. Missing tapes only grow with the corruption level. */
  readonly missing: boolean;
}

export interface EnvPoster extends EnvRect {
  readonly title: string;
  readonly color: string;
  /** Signed tilt in degrees. The magnitude only grows with the corruption level. */
  readonly tiltDeg: number;
}

export interface EnvScreenItem extends EnvRect {
  /** Screen glow color (the phase neon color). */
  readonly glow: string;
}

export interface EnvStain extends EnvRect {
  readonly alpha: number;
}

export interface EnvTile extends EnvRect {
  /** Black overlay alpha of this tile (0 to 0.25). */
  readonly shade: number;
}

export type SpectatorKind = 'animated' | 'frozen' | 'shadow' | 'faded';

/** One spectator. Presentation only: there is no hit box, collision, or damage field. */
export interface Spectator {
  readonly index: number;
  /** Horizontal center, fraction of the width. */
  readonly u: number;
  /** Feet line, fraction of the arena height. */
  readonly v: number;
  readonly w: number;
  readonly h: number;
  /** Horizontal pose offset (fraction of the width). 0 at frame zero. */
  readonly offsetU: number;
  /** Vertical pose offset (fraction of the arena height). 0 at frame zero. */
  readonly bobV: number;
  readonly opacity: number;
  readonly kind: SpectatorKind;
  readonly color: string;
}

export interface EnvironmentModel {
  readonly phase: EnemyPhase;
  readonly palette: PhasePalette;
  /** Degradation amount 0..1 (corruption level / 100). */
  readonly degradation: number;
  readonly missingTapeCount: number;
  readonly stainCount: number;
  /** Sum of the absolute poster tilts in degrees. */
  readonly totalPosterTilt: number;
  readonly shelfBoards: readonly EnvRect[];
  readonly tapes: readonly EnvTape[];
  readonly cabinets: readonly EnvScreenItem[];
  readonly tvs: readonly EnvScreenItem[];
  readonly posters: readonly EnvPoster[];
  readonly neon: { readonly text: string; readonly rect: EnvRect; readonly color: string; readonly alpha: number };
  readonly floor: { readonly color: string; readonly v: number; readonly tiles: readonly EnvTile[] };
  readonly stains: readonly EnvStain[];
  readonly spectators: readonly Spectator[];
  /** Constant black veil over the lane behind the fighters (contrast rule). */
  readonly veil: { readonly v0: number; readonly v1: number; readonly alpha: number };
  /** Constant phase tint over the wall. Reflection desaturates with a gray tint. */
  readonly tint: { readonly color: string; readonly alpha: number };
}

export interface EnvironmentSize {
  readonly widthPx: number;
  readonly heightPx: number;
}

/** Minimal drawing surface (a subset of the renderer's Canvas2DLike). */
export interface EnvironmentCanvasLike {
  fillStyle: string | object;
  globalAlpha: number;
  font: string;
  textAlign: string;
  textBaseline: string;
  fillRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number, maxWidth?: number): void;
  save(): void;
  restore(): void;
}

const SPINE_COLORS: readonly string[] = Object.freeze([
  '#6b2b2b',
  '#2b4a6b',
  '#6b5a2b',
  '#2b6b4f',
  '#4f2b6b',
  '#5c5c5c',
  '#8a4a1f',
  '#1f5a8a',
]);

const SPECTATOR_COLOR: Readonly<Record<EnemyPhase, string>> = Object.freeze({
  stranger: '#5a4034',
  anomaly: '#3a2a5a',
  entity: '#050102',
  reflection: '#2c4a50',
});

const SHELF_ROWS = 4;
const TAPES_PER_ROW = 10;
const STAIN_CANDIDATES = 10;
const MAX_POSTER_TILT_DEG = 12;
const MAX_SPECTATORS = 32;

function h01(seed: number, n: number): number {
  return (mixSeed(seed, n) >>> 0) / 4294967296;
}

function clamp01(n: number): number {
  if (typeof n !== 'number' || Number.isNaN(n)) return 0;
  return n <= 0 ? 0 : n >= 1 ? 1 : n;
}

function safeTime(n: number): number {
  return typeof n === 'number' && Number.isFinite(n) ? n : 0;
}

function spectatorsFor(
  phase: EnemyPhase,
  count: number,
  timeMs: number,
  flags: EnvironmentFlags,
  reveal: number,
): Spectator[] {
  const n = Math.max(0, Math.min(MAX_SPECTATORS, Math.floor(Number.isFinite(count) ? count : 0)));
  const list: Spectator[] = [];
  for (let i = 0; i < n; i += 1) {
    const jitter = (h01(101, i) - 0.5) * (0.3 / Math.max(1, n));
    const u = 0.06 + (0.88 * (i + 0.5)) / n + jitter;
    const h = 0.2 + h01(102, i) * 0.05;
    const v = 0.7 + h01(103, i) * 0.06;
    const phaseOffset = h01(104, i);
    const frozenOffset = (h01(105, i) - 0.5) * 0.006;
    let kind: SpectatorKind = 'frozen';
    let offsetU = frozenOffset;
    let bobV = 0;
    let opacity = 0.85;
    if (phase === 'stranger') {
      kind = 'animated';
      if (flags.reducedMotion) {
        offsetU = 0;
      } else {
        const a = 2 * Math.PI * (timeMs / SPECTATOR_SWAY_PERIOD_MS + phaseOffset);
        offsetU = Math.sin(a) * 0.004;
        bobV = Math.abs(Math.sin(a / 2)) * 0.004;
      }
    } else if (phase === 'entity') {
      kind = 'shadow';
      opacity = 0.9;
    } else if (phase === 'reflection') {
      kind = 'faded';
      opacity = 0.85 * (1 - reveal);
    }
    list.push({
      index: i,
      u,
      v,
      w: 0.045,
      h,
      offsetU,
      bobV,
      opacity,
      kind,
      color: SPECTATOR_COLOR[phase],
    });
  }
  return list;
}

/**
 * Pure description of the Midnight Rentals layers for one frame.
 * `corruptionLevel` is 0..100 (clamped). `revealProgress` is 0..1 (clamped) and only fades the reflection spectators.
 */
export function environmentModel(
  phase: EnemyPhase,
  corruptionLevel: number,
  timeMs: number,
  flags: EnvironmentFlags,
  revealProgress: number,
  config: Readonly<UoPresentationConfig> = UO_PRESENTATION_CONFIG,
): EnvironmentModel {
  const palette = config.palette[phase];
  const d = clamp01((typeof corruptionLevel === 'number' ? corruptionLevel : 0) / 100);
  const t = safeTime(timeMs);
  const reveal = clamp01(revealProgress);

  // Shelves and tapes. A tape is missing once the degradation reaches its own threshold (monotonic by construction).
  const shelfBoards: EnvRect[] = [];
  const tapes: EnvTape[] = [];
  let missingTapeCount = 0;
  for (let r = 0; r < SHELF_ROWS; r += 1) {
    const rowTop = 0.12 + r * 0.115;
    shelfBoards.push({ u: 0.03, v: rowTop + 0.095, w: 0.35, h: 0.012 });
    for (let c = 0; c < TAPES_PER_ROW; c += 1) {
      const idx = r * TAPES_PER_ROW + c;
      const threshold = 0.1 + h01(201, idx) * 0.9;
      const missing = d >= threshold;
      if (missing) missingTapeCount += 1;
      tapes.push({
        u: 0.035 + c * 0.0335,
        v: rowTop + 0.005 + h01(202, idx) * 0.01,
        w: 0.029,
        h: 0.085,
        color: SPINE_COLORS[Math.floor(h01(203, idx) * SPINE_COLORS.length) % SPINE_COLORS.length],
        missing,
      });
    }
  }

  // Posters: tilt magnitude grows with the degradation.
  const posterColors = ['#7a2f2f', '#2f4a7a', '#5a4a1f'];
  let totalPosterTilt = 0;
  const posters: EnvPoster[] = POSTER_TITLES.map((title, i) => {
    const sign = h01(301, i) < 0.5 ? -1 : 1;
    const tiltDeg = sign * d * MAX_POSTER_TILT_DEG * (0.5 + 0.5 * h01(302, i));
    totalPosterTilt += Math.abs(tiltDeg);
    return { u: 0.41 + i * 0.08, v: 0.12, w: 0.07, h: 0.2, title, color: posterColors[i % posterColors.length], tiltDeg };
  });

  const tvs: EnvScreenItem[] = [0, 1].map((i) => ({ u: 0.67 + i * 0.09, v: 0.14, w: 0.08, h: 0.12, glow: palette.neon }));
  const cabinets: EnvScreenItem[] = [0, 1].map((i) => ({ u: 0.85 + i * 0.075, v: 0.3, w: 0.07, h: 0.46, glow: palette.neon }));

  // Neon sign: steady, with a slow bounded dimming in anomaly and entity only.
  let neonAlpha = 0.9;
  if ((phase === 'anomaly' || phase === 'entity') && !flags.reducedMotion && !flags.reducedDistortion) {
    const slow = 0.5 + 0.5 * Math.sin((2 * Math.PI * t) / NEON_DIM_PERIOD_MS);
    neonAlpha = 0.9 * (1 - NEON_MAX_DIM * d * slow);
  }

  // Floor tiles (low saturation: black overlays only) and stains.
  const tiles: EnvTile[] = [];
  const cols = 12;
  const rows = 3;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const idx = r * cols + c;
      const checker = (r + c) % 2 === 0 ? 0.08 : 0.18;
      tiles.push({
        u: c / cols,
        v: ENV_FLOOR_FRACTION + (r * (1 - ENV_FLOOR_FRACTION)) / rows,
        w: 1 / cols,
        h: (1 - ENV_FLOOR_FRACTION) / rows,
        shade: Math.min(0.25, checker + h01(401, idx) * 0.05),
      });
    }
  }
  const stains: EnvStain[] = [];
  for (let i = 0; i < STAIN_CANDIDATES; i += 1) {
    const threshold = 0.05 + h01(501, i) * 0.9;
    if (d >= threshold) {
      stains.push({
        u: h01(502, i) * 0.9,
        v: 0.55 + h01(503, i) * 0.4,
        w: 0.03 + h01(504, i) * 0.05,
        h: 0.02 + h01(505, i) * 0.04,
        alpha: 0.15 + 0.2 * d,
      });
    }
  }

  const tint =
    phase === 'reflection'
      ? { color: '#7f8c8d', alpha: 0.35 }
      : { color: palette.neon, alpha: phase === 'stranger' ? 0.05 : 0.08 };

  return {
    phase,
    palette,
    degradation: d,
    missingTapeCount,
    stainCount: stains.length,
    totalPosterTilt,
    shelfBoards,
    tapes,
    cabinets,
    tvs,
    posters,
    neon: { text: NEON_TEXT, rect: { u: 0.3, v: 0.015, w: 0.4, h: 0.06 }, color: palette.neon, alpha: neonAlpha },
    floor: { color: palette.floor, v: ENV_FLOOR_FRACTION, tiles },
    stains,
    spectators: spectatorsFor(phase, config.spectators.count, t, flags, reveal),
    veil: { v0: 0.42, v1: ENV_FLOOR_FRACTION, alpha: 0.32 },
    tint,
  };
}

/** Pixel rectangle of a spectator (body and head), for layout checks. */
export function spectatorRectPx(
  s: Spectator,
  size: EnvironmentSize,
): { x: number; y: number; w: number; h: number } {
  const arenaH = Math.max(0, size.heightPx - ENV_HUD_BAND_PX);
  const bottom = ENV_HUD_BAND_PX + (s.v + s.bobV) * arenaH;
  const hPx = s.h * arenaH;
  const wPx = s.w * size.widthPx;
  return { x: (s.u + s.offsetU) * size.widthPx - wPx / 2, y: bottom - hPx, w: wPx, h: hPx };
}

interface Px {
  x: number;
  y: number;
  w: number;
  h: number;
}

function toPx(r: EnvRect, size: EnvironmentSize): Px {
  const arenaH = Math.max(0, size.heightPx - ENV_HUD_BAND_PX);
  return { x: r.u * size.widthPx, y: ENV_HUD_BAND_PX + r.v * arenaH, w: r.w * size.widthPx, h: r.h * arenaH };
}

function fill(ctx: EnvironmentCanvasLike, p: Px, color: string, alpha: number): void {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.fillRect(p.x, p.y, p.w, p.h);
}

function drawPoster(ctx: EnvironmentCanvasLike, poster: EnvPoster, size: EnvironmentSize): void {
  const p = toPx(poster, size);
  const slope = Math.tan((poster.tiltDeg * Math.PI) / 180);
  const slice = 2;
  // A tilt is drawn as horizontal slices shifted by the slope (fillRect only).
  for (let y = 0; y < p.h; y += slice) {
    const shift = (y - p.h / 2) * slope;
    fill(ctx, { x: p.x + shift, y: p.y + y, w: p.w, h: Math.min(slice, p.h - y) }, poster.color, 0.9);
  }
  fill(ctx, { x: p.x + 3, y: p.y + 3, w: Math.max(0, p.w - 6), h: p.h * 0.55 }, '#000000', 0.35);
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = '#e8e0d0';
  ctx.font = '8px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(poster.title, p.x + p.w / 2 + (p.h * 0.4 * slope), p.y + p.h * 0.85, Math.max(1, p.w - 4));
}

function drawSpectator(ctx: EnvironmentCanvasLike, s: Spectator, size: EnvironmentSize): void {
  if (!(s.opacity > 0)) return;
  const r = spectatorRectPx(s, size);
  const headSide = r.w * 0.6;
  ctx.globalAlpha = s.opacity;
  ctx.fillStyle = s.color;
  ctx.fillRect(r.x, r.y + headSide * 1.1, r.w, r.h - headSide * 1.1);
  ctx.fillRect(r.x + (r.w - headSide) / 2, r.y, headSide, headSide);
}

/**
 * Draws the environment below the HUD band. Nothing is drawn at y < 76. Draw order: wall, shelves and tapes,
 * posters, televisions, cabinets, neon sign, floor and stains, spectators, tint, veil (contrast).
 */
export function drawEnvironment(ctx: EnvironmentCanvasLike, model: EnvironmentModel, size: EnvironmentSize): void {
  const W = size.widthPx;
  const arenaH = Math.max(0, size.heightPx - ENV_HUD_BAND_PX);
  if (!(W > 0) || !(arenaH > 0)) return;
  const pal = model.palette;
  ctx.save();

  // Back wall.
  fill(ctx, { x: 0, y: ENV_HUD_BAND_PX, w: W, h: arenaH }, pal.background, 1);
  fill(ctx, toPx({ u: 0, v: 0, w: 1, h: model.floor.v }, size), pal.accent, 0.06);

  // Shelves and tapes (missing tapes leave gaps).
  for (const b of model.shelfBoards) fill(ctx, toPx(b, size), '#120c09', 0.95);
  for (const tape of model.tapes) {
    if (tape.missing) continue;
    const p = toPx(tape, size);
    fill(ctx, p, tape.color, 0.95);
    fill(ctx, { x: p.x + p.w * 0.2, y: p.y + p.h * 0.3, w: p.w * 0.6, h: p.h * 0.25 }, '#d8d0c0', 0.45);
  }

  for (const poster of model.posters) drawPoster(ctx, poster, size);

  // CRT televisions with a phase-colored screen glow.
  for (const tv of model.tvs) {
    const p = toPx(tv, size);
    fill(ctx, p, '#0d0d10', 1);
    fill(ctx, { x: p.x + p.w * 0.1, y: p.y + p.h * 0.12, w: p.w * 0.8, h: p.h * 0.76 }, tv.glow, 0.55);
    fill(ctx, { x: p.x - p.w * 0.15, y: p.y - p.h * 0.15, w: p.w * 1.3, h: p.h * 1.3 }, tv.glow, 0.07);
  }

  // Retro arcade cabinets.
  for (const cab of model.cabinets) {
    const p = toPx(cab, size);
    fill(ctx, p, '#14101a', 1);
    fill(ctx, { x: p.x + p.w * 0.1, y: p.y + p.h * 0.04, w: p.w * 0.8, h: p.h * 0.08 }, cab.glow, 0.8);
    fill(ctx, { x: p.x + p.w * 0.12, y: p.y + p.h * 0.16, w: p.w * 0.76, h: p.h * 0.34 }, cab.glow, 0.4);
    fill(ctx, { x: p.x + p.w * 0.1, y: p.y + p.h * 0.58, w: p.w * 0.8, h: p.h * 0.1 }, '#2a2a34', 1);
  }

  // Neon sign: steady glow plus text.
  const neon = toPx(model.neon.rect, size);
  fill(ctx, { x: neon.x - 4, y: neon.y - 2, w: neon.w + 8, h: neon.h + 4 }, model.neon.color, 0.08 * model.neon.alpha);
  ctx.globalAlpha = model.neon.alpha;
  ctx.fillStyle = model.neon.color;
  ctx.font = `bold ${Math.max(10, Math.round(W * 0.035))}px monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(model.neon.text, neon.x + neon.w / 2, neon.y + neon.h / 2, neon.w);

  // Worn floor: low-saturation tiles and stains.
  fill(ctx, toPx({ u: 0, v: model.floor.v, w: 1, h: 1 - model.floor.v }, size), model.floor.color, 1);
  for (const tile of model.floor.tiles) fill(ctx, toPx(tile, size), '#000000', tile.shade);
  for (const stain of model.stains) fill(ctx, toPx(stain, size), '#000000', stain.alpha);

  // Spectators sit behind the fighters, in the background band.
  for (const s of model.spectators) drawSpectator(ctx, s, size);

  // Phase tint, then the contrast veil behind the fighters and a darker floor band.
  fill(ctx, toPx({ u: 0, v: 0, w: 1, h: model.floor.v }, size), model.tint.color, model.tint.alpha);
  fill(ctx, toPx({ u: 0, v: model.veil.v0, w: 1, h: model.veil.v1 - model.veil.v0 }, size), '#000000', model.veil.alpha);
  fill(ctx, toPx({ u: 0, v: model.floor.v, w: 1, h: 1 - model.floor.v }, size), '#000000', 0.2);

  ctx.globalAlpha = 1;
  ctx.restore();
}
