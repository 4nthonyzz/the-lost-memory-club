import { describe, expect, it } from 'vitest';
import {
  PHOTO_FIGURE_TAGS,
  PHOTO_GRID_HEIGHT,
  PHOTO_GRID_WIDTH,
  drawPhotograph,
  photographPixels,
  type PhotoContext,
} from './photograph';

describe('photographPixels', () => {
  it('is deterministic for the same seed and varies with the seed', () => {
    expect(photographPixels(7)).toEqual(photographPixels(7));
    expect(photographPixels()).toEqual(photographPixels(1998));
    expect(photographPixels(7)).not.toEqual(photographPixels(8));
  });

  it('contains four distinct figure groups with several parts each', () => {
    const pixels = photographPixels();
    for (const tag of PHOTO_FIGURE_TAGS) {
      expect(pixels.filter((p) => p.tag === tag).length).toBeGreaterThanOrEqual(8);
    }
    const figureTags = new Set(pixels.map((p) => p.tag).filter((t) => (PHOTO_FIGURE_TAGS as readonly string[]).includes(t)));
    expect(figureTags.size).toBe(4);
    // Distinct clothes colors per figure.
    const tops = PHOTO_FIGURE_TAGS.map((tag) => pixels.filter((p) => p.tag === tag)[3]?.color);
    expect(new Set(tops).size).toBe(4);
  });

  it('has a "1998" date stamp in the lower right corner', () => {
    const stamp = photographPixels().filter((p) => p.tag === 'stamp');
    expect(stamp.length).toBeGreaterThan(20);
    for (const p of stamp) {
      expect(p.x).toBeGreaterThanOrEqual(PHOTO_GRID_WIDTH / 2);
      expect(p.y).toBeGreaterThanOrEqual(PHOTO_GRID_HEIGHT / 2);
    }
  });

  it('has a storefront backdrop, shelves, sign and vignette', () => {
    const tags = new Set(photographPixels().map((p) => p.tag));
    for (const tag of ['wall', 'floor', 'sign', 'shelf', 'vignette'] as const) expect(tags.has(tag)).toBe(true);
  });

  it('uses valid colors, positive sizes and in-bounds integer cells for several seeds', () => {
    for (const seed of [0, 1, 1998, 123456, -5, Number.NaN]) {
      for (const p of photographPixels(seed)) {
        expect(p.color).toMatch(/^#[0-9a-f]{6}$/);
        expect(p.w).toBeGreaterThan(0);
        expect(p.h).toBeGreaterThan(0);
        for (const v of [p.x, p.y, p.w, p.h]) expect(Number.isInteger(v)).toBe(true);
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.x + p.w).toBeLessThanOrEqual(PHOTO_GRID_WIDTH);
        expect(p.y + p.h).toBeLessThanOrEqual(PHOTO_GRID_HEIGHT);
        if (p.alpha !== undefined) {
          expect(p.alpha).toBeGreaterThan(0);
          expect(p.alpha).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('never mentions the secret character', () => {
    expect(JSON.stringify(photographPixels())).not.toMatch(/archivist/i);
  });
});

function fakeCtx(): PhotoContext & { calls: Array<[number, number, number, number, number]> } {
  const calls: Array<[number, number, number, number, number]> = [];
  const ctx = {
    fillStyle: '#000000' as string,
    globalAlpha: 1,
    calls,
    fillRect(x: number, y: number, w: number, h: number) {
      calls.push([x, y, w, h, ctx.globalAlpha]);
    },
  };
  return ctx;
}

describe('drawPhotograph', () => {
  it('draws every rect scaled into the target rectangle and restores alpha', () => {
    const pixels = photographPixels();
    const ctx = fakeCtx();
    ctx.globalAlpha = 0.9;
    drawPhotograph(ctx, { x: 10, y: 20, w: 192, h: 128 }, pixels, 0.5);
    expect(ctx.calls).toHaveLength(pixels.length);
    expect(ctx.calls[0]?.[0]).toBe(10);
    expect(ctx.calls[0]?.[1]).toBe(20);
    expect(ctx.calls[0]?.[2]).toBe(192);
    expect(ctx.calls[0]?.[4]).toBeCloseTo(0.5);
    expect(ctx.globalAlpha).toBe(0.9);
  });

  it('draws nothing at zero or invalid alpha and clamps above one', () => {
    const pixels = photographPixels();
    const a = fakeCtx();
    drawPhotograph(a, { x: 0, y: 0, w: 96, h: 64 }, pixels, 0);
    drawPhotograph(a, { x: 0, y: 0, w: 96, h: 64 }, pixels, Number.NaN);
    expect(a.calls).toHaveLength(0);
    const b = fakeCtx();
    drawPhotograph(b, { x: 0, y: 0, w: 96, h: 64 }, pixels, 5);
    expect(b.calls[0]?.[4]).toBe(1);
  });
});
