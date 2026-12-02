import { describe, expect, it } from 'vitest';

import { effectParameters, FLASH_HORIZON_MS, type EffectMode } from './corruption';
import {
  FLASH_ALPHA,
  FLASH_DURATION_MS,
  drawCorruption,
  flashActive,
  glitchBandsFor,
  type CorruptionCanvas,
  type CorruptionRegion,
} from './corruptionDraw';
import { DEFAULT_SHARED_LIMITS } from '../limits';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
  alpha: number;
}

function fakeCanvas(): { ctx: CorruptionCanvas; rects: Rect[] } {
  const rects: Rect[] = [];
  const ctx: CorruptionCanvas = {
    fillStyle: '',
    globalAlpha: 1,
    fillRect: (x, y, w, h) => rects.push({ x, y, w, h, alpha: ctx.globalAlpha }),
  };
  return { ctx, rects };
}

// A grid region below a 48 px HUD band.
const REGION: CorruptionRegion = { x: 0, y: 48, w: 480, h: 480 };
const NORMAL: EffectMode = { reducedMotion: false, reducedDistortion: false };

function draw(level: number, seed: number, mode: EffectMode, timeMs: number) {
  const { ctx, rects } = fakeCanvas();
  const params = effectParameters(level, seed, mode);
  drawCorruption(ctx, params, REGION, timeMs);
  return { rects, params, ctx };
}

describe('drawCorruption', () => {
  it('never draws in the HUD band or outside the region', () => {
    for (const seed of [1, 7, 12345]) {
      for (let t = 0; t < 12000; t += 370) {
        const { rects } = draw(100, seed, NORMAL, t);
        expect(rects.length).toBeGreaterThan(0);
        for (const r of rects) {
          expect(r.y).toBeGreaterThanOrEqual(REGION.y);
          expect(r.y + r.h).toBeLessThanOrEqual(REGION.y + REGION.h);
          expect(r.x).toBeGreaterThanOrEqual(REGION.x);
          expect(r.x + r.w).toBeLessThanOrEqual(REGION.x + REGION.w);
        }
      }
    }
  });

  it('shifts glitch bands by at most displacementPx and is deterministic', () => {
    const params = effectParameters(100, 99, NORMAL);
    expect(params.displacementPx).toBeLessThanOrEqual(DEFAULT_SHARED_LIMITS.maxDisplacementPx);
    for (let t = 0; t < 20000; t += 700) {
      const bands = glitchBandsFor(params, REGION.h, t);
      expect(bands).toEqual(glitchBandsFor(params, REGION.h, t));
      expect(bands.length).toBe(params.glitchBands);
      for (const b of bands) {
        expect(Math.abs(b.dx)).toBeLessThanOrEqual(params.displacementPx);
        expect(b.y).toBeGreaterThanOrEqual(0);
        expect(b.y + b.height).toBeLessThanOrEqual(REGION.h);
      }
    }
  });

  it('draws the flash overlay only at scheduled times, at low alpha, never full white', () => {
    const params = effectParameters(100, 5, NORMAL);
    expect(params.flashScheduleMs.length).toBeGreaterThan(0);
    const start = params.flashScheduleMs[0];
    const isFlash = (r: Rect) => r.w === REGION.w && r.h === REGION.h && r.alpha === FLASH_ALPHA;

    const on = fakeCanvas();
    drawCorruption(on.ctx, params, REGION, start + 1);
    expect(on.rects.some(isFlash)).toBe(true);
    expect(FLASH_ALPHA).toBeLessThanOrEqual(0.15);

    const off = fakeCanvas();
    drawCorruption(off.ctx, params, REGION, start + FLASH_DURATION_MS + 1);
    expect(off.rects.some(isFlash)).toBe(false);
  });

  it('keeps flashes within the per-second cap over several schedule repeats', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const params = effectParameters(100, seed, NORMAL);
      let previous = false;
      const starts: number[] = [];
      for (let t = 0; t < FLASH_HORIZON_MS * 4; t += 10) {
        const active = flashActive(params, t);
        if (active && !previous) starts.push(t);
        previous = active;
      }
      for (let i = 0; i < starts.length; i += 1) {
        const inWindow = starts.filter((s) => s >= starts[i] && s < starts[i] + 1000).length;
        expect(inWindow).toBeLessThanOrEqual(DEFAULT_SHARED_LIMITS.maxFlashesPerSecond);
      }
    }
  });

  it('draws only static scanlines with reduced motion and distortion', () => {
    const mode: EffectMode = { reducedMotion: true, reducedDistortion: true };
    const a = draw(100, 5, mode, 0);
    const b = draw(100, 5, mode, 4321);
    expect(a.params.glitchBands).toBe(0);
    expect(a.params.displacementPx).toBe(0);
    expect(a.params.flashScheduleMs).toEqual([]);
    expect(a.rects.length).toBeGreaterThan(0);
    for (const r of a.rects) {
      expect(r.h).toBe(1);
      expect(r.w).toBe(REGION.w);
    }
    expect(a.rects).toEqual(b.rects);
  });

  it('draws nothing at level 0 and restores the context state', () => {
    const none = draw(0, 5, NORMAL, 100);
    expect(none.rects).toEqual([]);
    const { ctx } = fakeCanvas();
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = '#123456';
    drawCorruption(ctx, effectParameters(100, 5, NORMAL), REGION, 100);
    expect(ctx.globalAlpha).toBe(0.5);
    expect(ctx.fillStyle).toBe('#123456');
  });
});
