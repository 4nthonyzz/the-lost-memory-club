/**
 * Corruption drawing. Applies `EffectParameters` (see corruption.ts) to a rectangular region of
 * a 2D canvas: scanlines, glitch bands and a brief low-alpha flash.
 *
 * Rules of this module:
 *   - It reads only the parameters, the region and a presentation time. It holds no game rules,
 *     no state, no randomness other than the seeded RNG, and no DOM globals.
 *   - The caller passes the GRID region only. The HUD band is never part of the region, so no
 *     effect can reach it (Req 13.3). The module also never draws outside the region.
 *   - Every layer is a translucent overlay drawn with `fillRect`. Nothing is read back or moved,
 *     so no game content is displaced; the glitch bands are tinted slices whose horizontal offset
 *     is at most `params.displacementPx`.
 *   - Call it BEFORE drawing ghost, body, fragment and head so those stay fully readable.
 *   - Reduced modes arrive as zeroed parameters: no bands, no displacement, no flashes. Only
 *     static scanlines remain (a steady equivalent).
 */

import { mixSeed, nextInt } from '../rng';
import { FLASH_HORIZON_MS, type EffectParameters } from './corruption';

/** The members of a 2D canvas context that this module uses. */
export interface CorruptionCanvas {
  fillStyle: string | object;
  globalAlpha: number;
  fillRect(x: number, y: number, w: number, h: number): void;
}

export interface CorruptionRegion {
  x: number;
  y: number;
  w: number;
  h: number;
}

const SCANLINE_STEP_PX = 4;
/** Scanline alpha at intensity 0.6 (level 100) is 0.12. */
const SCANLINE_ALPHA_PER_INTENSITY = 0.2;
const SCANLINE_COLOR = '#000000';
/** Animated scanlines move one pixel per second, a slow drift. */
const SCANLINE_DRIFT_MS = 1000;

const BAND_SLOT_MS = 1500;
const BAND_MIN_PX = 2;
const BAND_EXTRA_PX = 4;
const BAND_ALPHA = 0.1;
const BAND_COLOR = '#33ff66';

/** A flash lasts this long. It is shorter than the minimum flash spacing (about 334 ms). */
export const FLASH_DURATION_MS = 80;
/** Low alpha tint, never a full-white or full-screen blast. */
export const FLASH_ALPHA = 0.08;
const FLASH_COLOR = '#33ff66';

/**
 * True while a scheduled flash is on. The schedule repeats every FLASH_HORIZON_MS; the first
 * flash of each repeat is skipped so the spacing across the wrap never beats the per-second cap.
 */
export function flashActive(params: Pick<EffectParameters, 'flashScheduleMs'>, timeMs: number): boolean {
  const schedule = params.flashScheduleMs;
  if (schedule.length === 0) return false;
  const t = typeof timeMs === 'number' && timeMs > 0 && Number.isFinite(timeMs) ? timeMs : 0;
  const cycle = Math.floor(t / FLASH_HORIZON_MS);
  const local = t - cycle * FLASH_HORIZON_MS;
  for (let i = cycle > 0 ? 1 : 0; i < schedule.length; i += 1) {
    if (local >= schedule[i] && local < schedule[i] + FLASH_DURATION_MS) return true;
  }
  return false;
}

export interface GlitchBand {
  /** Top edge, inside the region. */
  y: number;
  height: number;
  /** Signed integer horizontal shift, |dx| <= floor(displacementPx). */
  dx: number;
}

/** Deterministic bands for a time slot. Depends only on params, region height and the slot. */
export function glitchBandsFor(
  params: Pick<EffectParameters, 'glitchBands' | 'glitchSeed' | 'displacementPx'>,
  regionHeight: number,
  timeMs: number,
): GlitchBand[] {
  const maxShift = Math.floor(Math.max(0, params.displacementPx));
  if (params.glitchBands <= 0 || maxShift <= 0 || !(regionHeight > BAND_MIN_PX)) return [];
  const slot = Math.floor(Math.max(0, timeMs) / BAND_SLOT_MS);
  const bands: GlitchBand[] = [];
  for (let i = 0; i < params.glitchBands; i += 1) {
    let seed = mixSeed(params.glitchSeed, slot * 64 + i);
    const h = nextInt(seed, BAND_EXTRA_PX + 1);
    seed = h.seed;
    const height = Math.min(Math.floor(regionHeight), BAND_MIN_PX + h.value);
    const y = nextInt(seed, regionHeight - height + 1);
    seed = y.seed;
    const shift = nextInt(seed, maxShift * 2 + 1);
    bands.push({ y: y.value, height, dx: shift.value - maxShift });
  }
  return bands;
}

export function drawCorruption(
  ctx: CorruptionCanvas,
  params: EffectParameters,
  region: CorruptionRegion,
  timeMs: number,
): void {
  if (!(region.w > 0) || !(region.h > 0)) return;
  const right = region.x + region.w;
  const bottom = region.y + region.h;
  const prevAlpha = ctx.globalAlpha;
  const prevStyle = ctx.fillStyle;

  // 1. Scanlines (static in reduced motion; a slow one-pixel drift otherwise).
  const lineAlpha = Math.max(0, params.scanlineIntensity) * SCANLINE_ALPHA_PER_INTENSITY;
  if (lineAlpha > 0) {
    const drift = params.scanlinesAnimated
      ? Math.floor(Math.max(0, timeMs) / SCANLINE_DRIFT_MS) % SCANLINE_STEP_PX
      : 0;
    ctx.fillStyle = SCANLINE_COLOR;
    ctx.globalAlpha = lineAlpha;
    for (let y = region.y + drift; y < bottom; y += SCANLINE_STEP_PX) {
      ctx.fillRect(region.x, y, region.w, 1);
    }
  }

  // 2. Glitch bands: tinted slices shifted horizontally, clipped to the region.
  const bands = glitchBandsFor(params, region.h, timeMs);
  if (bands.length > 0) {
    ctx.fillStyle = BAND_COLOR;
    ctx.globalAlpha = BAND_ALPHA;
    for (const band of bands) {
      const left = Math.max(region.x, region.x + band.dx);
      const edge = Math.min(right, right + band.dx);
      const top = region.y + band.y;
      const height = Math.min(band.height, bottom - top);
      if (edge > left && height > 0) ctx.fillRect(left, top, edge - left, height);
    }
  }

  // 3. Brief low-alpha flash, only at scheduled times.
  if (flashActive(params, timeMs)) {
    ctx.fillStyle = FLASH_COLOR;
    ctx.globalAlpha = FLASH_ALPHA;
    ctx.fillRect(region.x, region.y, region.w, region.h);
  }

  ctx.globalAlpha = prevAlpha;
  ctx.fillStyle = prevStyle;
}
