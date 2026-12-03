import { describe, expect, it } from 'vitest';
import { DF_PRESENTATION_CONFIG as CFG } from './presentationConfig';
import { wavePoints } from './waveModel';

const W = 400;
const H = 200;
const peak = (clarity: number, t = 1234, corruption = 0.3): number =>
  Math.max(...wavePoints(clarity, t, corruption, W, H).map((p) => Math.abs(p.y - H / 2)));

describe('waveModel', () => {
  it('peak deviation decreases monotonically as clarity increases', () => {
    let prev = Infinity;
    for (let c = 0; c <= 1.0001; c += 0.1) {
      const p = peak(Math.min(1, c));
      expect(p).toBeLessThanOrEqual(prev + 1e-9);
      prev = p;
    }
  });

  it('is nearly flat at clarity 1, bounded by flatVibration', () => {
    for (const t of [0, 100, 777, 5000]) {
      expect(peak(1, t, 0.8)).toBeLessThanOrEqual(CFG.wave.flatVibration * (H / 2) + 1e-9);
    }
    expect(peak(0)).toBeGreaterThan(peak(1) * 10);
  });

  it('is deterministic and covers the full width', () => {
    const a = wavePoints(0.4, 999, 0.2, W, H);
    const b = wavePoints(0.4, 999, 0.2, W, H);
    expect(a).toEqual(b);
    expect(a).toHaveLength(CFG.wave.samples);
    expect(a[0].x).toBe(0);
    expect(a[a.length - 1].x).toBeCloseTo(W, 9);
  });

  it('freezes time with reduced motion', () => {
    const a = wavePoints(0.3, 100, 0.5, W, H, CFG, true);
    const b = wavePoints(0.3, 9000, 0.5, W, H, CFG, true);
    expect(a).toEqual(b);
    expect(wavePoints(0.3, 100, 0.5, W, H)).not.toEqual(wavePoints(0.3, 9000, 0.5, W, H));
  });

  it('the noise flag defaults to effects.waveNoise and removes only the noise term', () => {
    const noisy = wavePoints(0.2, 500, 0.4, W, H, CFG, false, true);
    expect(wavePoints(0.2, 500, 0.4, W, H)).toEqual(CFG.effects.waveNoise ? noisy : wavePoints(0.2, 500, 0.4, W, H, CFG, false, false));
    const clean = wavePoints(0.2, 500, 0.4, W, H, CFG, false, false);
    const clean2 = wavePoints(0.2, 999, 0.4, W, H, CFG, false, false);
    expect(clean).not.toEqual(noisy);
    // Without noise the wave changes only with phase: same time gives the same points.
    expect(wavePoints(0.2, 500, 0.4, W, H, CFG, false, false)).toEqual(clean);
    expect(clean2).not.toEqual(clean);
  });

  it('handles out-of-range inputs without NaN', () => {
    for (const p of wavePoints(-5, Number.NaN, 7, W, H)) {
      expect(Number.isFinite(p.y)).toBe(true);
    }
  });
});
