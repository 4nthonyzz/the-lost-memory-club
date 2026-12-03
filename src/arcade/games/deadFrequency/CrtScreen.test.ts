import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CrtScreen, drawCrt, noiseSpeckCount, type CrtDrawOptions } from './CrtScreen';
import { crtCssVars } from './cssVars';
import { DF_PRESENTATION_CONFIG as CFG, validatePresentationConfig } from './presentationConfig';
import { RadioCase } from './RadioCase';
import { corruptionVarsFor } from './radioModel';
import { wavePoints } from './waveModel';

interface Call {
  readonly name: string;
  readonly args: readonly unknown[];
  readonly fillStyle: unknown;
}

/** A recording stand-in for a 2D context: every method call is logged with the current fill style. */
function recorder(): { ctx: CanvasRenderingContext2D; calls: Call[] } {
  const calls: Call[] = [];
  const state: Record<string, unknown> = {};
  const ctx = new Proxy(state, {
    get(target, key) {
      if (typeof key === 'symbol') return undefined;
      if (key in target) return target[key];
      return (...args: unknown[]) => {
        calls.push({ name: key, args, fillStyle: target.fillStyle });
        return key.startsWith('create') ? { addColorStop: () => undefined } : undefined;
      };
    },
    set(target, key, value) {
      target[key as string] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

const W = 320;
const H = 180;
const base: CrtDrawOptions = {
  clarity: 0.4,
  tunedMHz: '103.8',
  corruption: 0.6,
  interference: 0.5,
  jitter: 2,
  timeMs: 1500,
  reducedMotion: false,
  reducedDistortion: false,
  label: 'RX SIGNAL',
};

function draw(o: Partial<CrtDrawOptions> = {}): Call[] {
  const { ctx, calls } = recorder();
  drawCrt(ctx, W, H, { ...base, ...o });
  return calls;
}

const log = (calls: readonly Call[]): string => JSON.stringify(calls);
const fillRects = (calls: readonly Call[]): number => calls.filter((c) => c.name === 'fillRect').length;

describe('CRT config (task 3.25)', () => {
  it('has the calibrated values and passes validation', () => {
    expect(CFG.crt.gridColumns).toBe(10);
    expect(CFG.crt.gridRows).toBe(6);
    expect(CFG.crt.scanlineAlpha).toBe(0.16);
    expect(CFG.crt.glow).toBe(0.42);
    expect(CFG.crt.curvature).toBe(0.15);
    expect(CFG.crt.noiseAlpha).toBe(0.08);
    expect(validatePresentationConfig()).toEqual([]);
  });

  it('keeps the approved wave parameters', () => {
    expect(CFG.wave).toEqual({
      samples: 160,
      baseAmplitude: 0.8,
      irregularity: 1,
      harmonics: 3,
      noiseAmplitude: 0.5,
      flatVibration: 0.03,
      lineWidth: 2,
      cycles: 3,
      speed: 2.2,
      noiseStepMs: 60,
    });
  });

  it('turns the curvature into a restrained corner radius', () => {
    expect(crtCssVars()['--df-crt-radius']).toBe('0.75cqw');
  });
});

describe('CRT drawing', () => {
  it('draws exactly one wave stroke besides the grid', () => {
    const strokes = draw().filter((c) => c.name === 'stroke').length;
    expect(strokes).toBe(2); // the grid, then the single wave
  });

  it('is deterministic for the same inputs', () => {
    expect(log(draw())).toBe(log(draw()));
  });

  it('reduced motion freezes the animation: the clock no longer changes the picture', () => {
    expect(log(draw({ reducedMotion: true, timeMs: 0 }))).toBe(log(draw({ reducedMotion: true, timeMs: 7000 })));
    expect(log(draw({ timeMs: 0 }))).not.toBe(log(draw({ timeMs: 7000 })));
  });

  it('reduced distortion removes noise, jitter, interference and corruption', () => {
    const calm = draw({ reducedDistortion: true });
    const normal = draw();
    expect(noiseSpeckCount(W, H, true)).toBe(0);
    expect(noiseSpeckCount(W, H, false)).toBeGreaterThan(0);
    expect(fillRects(calm)).toBeLessThan(fillRects(normal));
    // Corruption, interference and jitter have no effect on a calm picture.
    const calmClean = draw({ reducedDistortion: true, corruption: 0, interference: 0, jitter: 0 });
    expect(log(calm)).toBe(log(calmClean));
    // Without reduced distortion, corruption does change the wave.
    expect(log(draw({ corruption: 0 }))).not.toBe(log(draw({ corruption: 1 })));
  });

  it('draws one noise speck per counted pixel in the noise color, and none flash (constant alpha)', () => {
    const noise = `rgba(145, 230, 93, ${CFG.crt.noiseAlpha})`;
    const specks = draw({ interference: 0 }).filter((c) => c.name === 'fillRect' && c.fillStyle === noise).length;
    expect(specks).toBe(noiseSpeckCount(W, H, false));
  });

  it('keeps the wave nearly flat when stabilized, with a minimal vibration', () => {
    const spread = (clarity: number, corruption: number): number => {
      const ys = wavePoints(clarity, 900, corruption, W, H, CFG, false, true).map((p) => p.y);
      return Math.max(...ys) - Math.min(...ys);
    };
    const stable = spread(1, 0);
    expect(stable).toBeGreaterThan(0); // a minimal vibration remains
    expect(stable).toBeLessThan(H * 0.1);
    expect(spread(0, 0)).toBeGreaterThan(stable * 4);
    // Corruption never hides the stability: a clear signal stays much flatter than an unclear one.
    expect(spread(1, 1)).toBeLessThan(spread(0, 1));
  });
});

describe('reduced motion and distortion in the case', () => {
  it('turns glitches and jitter off with reduced motion', () => {
    const v = corruptionVarsFor(5, { reducedMotion: true, reducedDistortion: false });
    expect(v['--df-glitch']).toBe('0.000');
    expect(v['--df-jitter']).toBe('0.000');
    expect(v['--df-distortion']).toBe('0.500');
  });

  it('turns distortion off and keeps a faint interference with reduced distortion', () => {
    const v = corruptionVarsFor(5, { reducedMotion: false, reducedDistortion: true });
    expect(v['--df-distortion']).toBe('0.000');
    expect(v['--df-interference']).toBe((0.7 * 0.25).toFixed(3));
    expect(v['--df-glitch']).toBe('0.000');
  });

  it('corruption increases by round without disabling anything by default', () => {
    const off = { reducedMotion: false, reducedDistortion: false };
    const interference = [1, 2, 3, 4, 5].map((r) => Number(corruptionVarsFor(r, off)['--df-interference']));
    expect([...interference].sort((a, b) => a - b)).toEqual(interference);
    expect(interference[4]).toBeGreaterThan(interference[0] as number);
  });

  it('the case renders the flags, the grille area and the pixel variables', () => {
    const markup = renderToStaticMarkup(
      createElement(RadioCase, {
        round: 2,
        score: 10,
        reducedMotion: true,
        reducedDistortion: true,
        screen: createElement(CrtScreen, { clarity: 0.5, tunedMHz: '103.8', reducedMotion: true, reducedDistortion: true }),
        knobPanel: createElement('span', null, 'knob'),
        buttonRow: createElement('span', null, 'row'),
      }),
    );
    expect(markup).toContain('data-reduced-motion="true"');
    expect(markup).toContain('data-reduced-distortion="true"');
    expect(markup).toContain('ROUND 02 / 05');
    expect(markup).toContain('df-radio__grille');
    expect(markup).not.toContain('grille-scratch');
    expect(markup).toContain('--df-px:0.3125cqw');
    expect(markup).toContain('--df-jitter:0.000');
    expect(markup).toContain('--df-rows:minmax(5cqw, 12fr) minmax(26.5625cqw, 56fr) minmax(9.375cqw, 24fr)');
  });
});
