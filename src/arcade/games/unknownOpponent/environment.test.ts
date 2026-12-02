import { describe, expect, it } from 'vitest';
import { ENEMY_PHASES } from './config';
import type { EnemyPhase } from './config';
import {
  ENV_FLOOR_FRACTION,
  ENV_HUD_BAND_PX,
  NEON_MAX_DIM,
  NEON_TEXT,
  POSTER_TITLES,
  drawEnvironment,
  environmentModel,
  spectatorRectPx,
} from './environment';
import type { EnvironmentCanvasLike, EnvironmentFlags, EnvironmentModel } from './environment';
import { UO_PRESENTATION_CONFIG } from './presentationConfig';
import { FLOOR_FRACTION, HUD_BAND_PX } from './renderer';

const NORMAL: EnvironmentFlags = { reducedMotion: false, reducedDistortion: false };
const RM: EnvironmentFlags = { reducedMotion: true, reducedDistortion: false };
const SIZE = { widthPx: 640, heightPx: 400 };

interface FillCall {
  x: number;
  y: number;
  w: number;
  h: number;
  alpha: number;
  style: string | object;
}

function fakeCanvas(): EnvironmentCanvasLike & { fills: FillCall[]; texts: { text: string; y: number }[] } {
  const fills: FillCall[] = [];
  const texts: { text: string; y: number }[] = [];
  return {
    fillStyle: '#000000',
    globalAlpha: 1,
    font: '',
    textAlign: 'center',
    textBaseline: 'middle',
    fills,
    texts,
    fillRect(x, y, w, h) {
      fills.push({ x, y, w, h, alpha: this.globalAlpha, style: this.fillStyle });
    },
    fillText(text, _x, y) {
      texts.push({ text, y });
    },
    save() {},
    restore() {},
  };
}

function levels(step = 5): number[] {
  const out: number[] = [];
  for (let l = 0; l <= 100; l += step) out.push(l);
  return out;
}

describe('environment constants', () => {
  it('match the renderer layout constants', () => {
    expect(ENV_HUD_BAND_PX).toBe(HUD_BAND_PX);
    expect(ENV_FLOOR_FRACTION).toBe(FLOOR_FRACTION);
  });
});

describe('degradation from corruption', () => {
  it('is zero at level 0 and grows at level 100', () => {
    const a = environmentModel('stranger', 0, 0, NORMAL, 0);
    const b = environmentModel('stranger', 100, 0, NORMAL, 0);
    expect(a.missingTapeCount).toBe(0);
    expect(a.stainCount).toBe(0);
    expect(a.totalPosterTilt).toBe(0);
    expect(b.missingTapeCount).toBeGreaterThan(0);
    expect(b.stainCount).toBeGreaterThan(0);
    expect(b.totalPosterTilt).toBeGreaterThan(0);
  });

  it('is monotonic in the corruption level, and missing tapes only accumulate', () => {
    let prev: EnvironmentModel | null = null;
    for (const level of levels(1)) {
      const m = environmentModel('anomaly', level, 0, NORMAL, 0);
      if (prev !== null) {
        expect(m.missingTapeCount).toBeGreaterThanOrEqual(prev.missingTapeCount);
        expect(m.stainCount).toBeGreaterThanOrEqual(prev.stainCount);
        expect(m.totalPosterTilt).toBeGreaterThanOrEqual(prev.totalPosterTilt);
        expect(m.degradation).toBeGreaterThanOrEqual(prev.degradation);
        prev.tapes.forEach((tape, i) => {
          if (tape.missing) expect(m.tapes[i].missing).toBe(true);
        });
      }
      prev = m;
    }
  });

  it('clamps out-of-range and invalid levels', () => {
    expect(environmentModel('stranger', -50, 0, NORMAL, 0).degradation).toBe(0);
    expect(environmentModel('stranger', 500, 0, NORMAL, 0).degradation).toBe(1);
    expect(environmentModel('stranger', Number.NaN, 0, NORMAL, 0).degradation).toBe(0);
  });
});

describe('phase palettes and layers', () => {
  it('uses the presentation palette of each phase', () => {
    for (const phase of ENEMY_PHASES) {
      const m = environmentModel(phase, 10, 0, NORMAL, 0);
      expect(m.palette).toEqual(UO_PRESENTATION_CONFIG.palette[phase]);
      expect(m.tvs[0].glow).toBe(UO_PRESENTATION_CONFIG.palette[phase].neon);
      expect(m.neon.color).toBe(UO_PRESENTATION_CONFIG.palette[phase].neon);
    }
  });

  it('describes the Midnight Rentals layers with original poster titles', () => {
    const m = environmentModel('stranger', 0, 0, NORMAL, 0);
    expect(m.neon.text).toBe('MIDNIGHT RENTALS');
    expect(NEON_TEXT).toBe('MIDNIGHT RENTALS');
    expect(m.tapes.length).toBeGreaterThan(0);
    expect(m.cabinets.length).toBeGreaterThan(0);
    expect(m.tvs.length).toBeGreaterThan(0);
    expect(m.posters.map((p) => p.title)).toEqual([...POSTER_TITLES]);
    expect(m.floor.tiles.length).toBeGreaterThan(0);
  });

  it('desaturates the reflection with a gray tint', () => {
    expect(environmentModel('reflection', 0, 0, NORMAL, 0).tint.color).toBe('#7f8c8d');
  });

  it('draws the wall in the phase background color first', () => {
    for (const phase of ENEMY_PHASES) {
      const ctx = fakeCanvas();
      drawEnvironment(ctx, environmentModel(phase, 0, 0, NORMAL, 0), SIZE);
      expect(ctx.fills[0].style).toBe(UO_PRESENTATION_CONFIG.palette[phase].background);
    }
  });
});

describe('neon sign', () => {
  const series = (phase: EnemyPhase, flags: EnvironmentFlags): number[] => {
    const out: number[] = [];
    for (let t = 0; t <= 12000; t += 10) out.push(environmentModel(phase, 100, t, flags, 0).neon.alpha);
    return out;
  };

  it('is steady in stranger and reflection', () => {
    for (const phase of ['stranger', 'reflection'] as const) {
      expect(new Set(series(phase, NORMAL)).size).toBe(1);
    }
  });

  it('dims slowly and within bounds in anomaly and entity', () => {
    for (const phase of ['anomaly', 'entity'] as const) {
      const s = series(phase, NORMAL);
      expect(Math.min(...s)).toBeGreaterThanOrEqual(0.9 * (1 - NEON_MAX_DIM) - 1e-9);
      expect(Math.max(...s)).toBeLessThanOrEqual(0.9 + 1e-9);
      expect(Math.max(...s) - Math.min(...s)).toBeGreaterThan(0);
      let reversals = 0;
      let dir = 0;
      for (let i = 1; i < s.length; i += 1) {
        const d = Math.sign(s[i] - s[i - 1]);
        if (d !== 0 && dir !== 0 && d !== dir) reversals += 1;
        if (d !== 0) dir = d;
      }
      // 12 s of samples, slow period: at most 1 reversal per second.
      expect(reversals).toBeLessThanOrEqual(12);
    }
  });

  it('does not dim with reduced motion', () => {
    for (const phase of ['anomaly', 'entity'] as const) {
      expect(new Set(series(phase, RM)).size).toBe(1);
    }
  });
});

describe('spectators', () => {
  const sig = (phase: EnemyPhase, t: number, flags = NORMAL, reveal = 0): string =>
    JSON.stringify(environmentModel(phase, 30, t, flags, reveal).spectators);

  it('uses the configured count', () => {
    for (const phase of ENEMY_PHASES) {
      expect(environmentModel(phase, 0, 0, NORMAL, 0).spectators).toHaveLength(UO_PRESENTATION_CONFIG.spectators.count);
    }
  });

  it('sways in stranger as a deterministic function of time', () => {
    expect(sig('stranger', 0)).not.toBe(sig('stranger', 650));
    expect(sig('stranger', 650)).toBe(sig('stranger', 650));
    for (const s of environmentModel('stranger', 0, 650, NORMAL, 0).spectators) expect(s.kind).toBe('animated');
  });

  it('stays at frame zero in stranger with reduced motion', () => {
    expect(sig('stranger', 0, RM)).toBe(sig('stranger', 1234, RM));
    for (const s of environmentModel('stranger', 0, 99, RM, 0).spectators) {
      expect(s.offsetU).toBe(0);
      expect(s.bobV).toBe(0);
    }
  });

  it('is frozen in anomaly: the same output for any time', () => {
    const base = sig('anomaly', 0);
    for (const t of [1, 77, 650, 5000, 123456]) expect(sig('anomaly', t)).toBe(base);
    for (const s of environmentModel('anomaly', 0, 0, NORMAL, 0).spectators) expect(s.kind).toBe('frozen');
  });

  it('is shadow silhouettes in entity', () => {
    for (const s of environmentModel('entity', 0, 0, NORMAL, 0).spectators) {
      expect(s.kind).toBe('shadow');
      expect(s.color).toBe('#050102');
    }
  });

  it('fades to zero with the reveal progress in reflection', () => {
    let prev = Number.POSITIVE_INFINITY;
    for (let p = 0; p <= 1.0001; p += 0.05) {
      const op = environmentModel('reflection', 0, 0, NORMAL, p).spectators[0].opacity;
      expect(op).toBeLessThanOrEqual(prev + 1e-12);
      prev = op;
    }
    expect(environmentModel('reflection', 0, 0, NORMAL, 0).spectators[0].opacity).toBeGreaterThan(0);
    expect(environmentModel('reflection', 0, 0, NORMAL, 1).spectators[0].opacity).toBe(0);
    expect(environmentModel('reflection', 0, 0, NORMAL, 5).spectators[0].opacity).toBe(0);
  });

  it('stays in the background band, below the HUD band and above the floor line', () => {
    const arenaH = SIZE.heightPx - HUD_BAND_PX;
    const floorY = HUD_BAND_PX + arenaH * FLOOR_FRACTION;
    for (const phase of ENEMY_PHASES) {
      for (const t of [0, 400, 1300, 2600]) {
        for (const s of environmentModel(phase, 50, t, NORMAL, 0).spectators) {
          const r = spectatorRectPx(s, SIZE);
          expect(r.y).toBeGreaterThanOrEqual(HUD_BAND_PX);
          expect(r.y + r.h).toBeLessThan(floorY);
          expect(r.x).toBeGreaterThanOrEqual(0);
          expect(r.x + r.w).toBeLessThanOrEqual(SIZE.widthPx);
        }
      }
    }
  });

  it('exposes no hit box, collision, or damage fields', () => {
    for (const phase of ENEMY_PHASES) {
      for (const s of environmentModel(phase, 50, 100, NORMAL, 0).spectators) {
        for (const key of Object.keys(s)) expect(key).not.toMatch(/hit|box|collid|damage|health|attack/i);
      }
    }
  });
});

describe('reduced motion and determinism', () => {
  it('makes the whole model independent of time under reduced motion', () => {
    for (const phase of ENEMY_PHASES) {
      const a = JSON.stringify(environmentModel(phase, 80, 0, RM, 0.3));
      for (const t of [1, 250, 3000, 99999]) {
        expect(JSON.stringify(environmentModel(phase, 80, t, RM, 0.3))).toBe(a);
      }
    }
  });

  it('is deterministic for equal inputs', () => {
    for (const phase of ENEMY_PHASES) {
      expect(environmentModel(phase, 42, 777, NORMAL, 0.2)).toEqual(environmentModel(phase, 42, 777, NORMAL, 0.2));
    }
  });

  it('does not mutate the shared config', () => {
    const before = JSON.stringify(UO_PRESENTATION_CONFIG);
    environmentModel('entity', 100, 500, NORMAL, 0.5);
    expect(JSON.stringify(UO_PRESENTATION_CONFIG)).toBe(before);
  });
});

describe('drawEnvironment', () => {
  it('never draws in the HUD band, in any phase, level, or mode', () => {
    for (const phase of ENEMY_PHASES) {
      for (const level of [0, 50, 100]) {
        for (const flags of [NORMAL, RM]) {
          const ctx = fakeCanvas();
          drawEnvironment(ctx, environmentModel(phase, level, 900, flags, 0.4), SIZE);
          expect(ctx.fills.length).toBeGreaterThan(0);
          for (const f of ctx.fills) expect(f.y).toBeGreaterThanOrEqual(HUD_BAND_PX - 1e-9);
          for (const t of ctx.texts) expect(t.y).toBeGreaterThanOrEqual(HUD_BAND_PX);
          expect(ctx.texts.map((t) => t.text)).toContain('MIDNIGHT RENTALS');
        }
      }
    }
  });

  it('works on a deeply frozen model and leaves it unchanged', () => {
    const model = environmentModel('entity', 70, 1000, NORMAL, 0);
    const deepFreeze = (o: unknown): void => {
      if (o !== null && typeof o === 'object' && !Object.isFrozen(o)) {
        Object.freeze(o);
        for (const v of Object.values(o as object)) deepFreeze(v);
      }
    };
    deepFreeze(model);
    const before = JSON.stringify(model);
    drawEnvironment(fakeCanvas(), model, SIZE);
    expect(JSON.stringify(model)).toBe(before);
  });

  it('keeps the floor band darker than the wall (contrast veil)', () => {
    const m = environmentModel('stranger', 0, 0, NORMAL, 0);
    expect(m.veil.alpha).toBeGreaterThan(0);
    expect(m.veil.v1).toBe(m.floor.v);
    const ctx = fakeCanvas();
    drawEnvironment(ctx, m, SIZE);
    const last = ctx.fills[ctx.fills.length - 1];
    expect(last.style).toBe('#000000');
    expect(last.y).toBeCloseTo(HUD_BAND_PX + (SIZE.heightPx - HUD_BAND_PX) * FLOOR_FRACTION);
  });

  it('draws nothing for a degenerate size', () => {
    const ctx = fakeCanvas();
    drawEnvironment(ctx, environmentModel('stranger', 0, 0, NORMAL, 0), { widthPx: 0, heightPx: 0 });
    expect(ctx.fills).toHaveLength(0);
  });
});
