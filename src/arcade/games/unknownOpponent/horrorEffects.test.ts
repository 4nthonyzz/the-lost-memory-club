import { describe, expect, it } from 'vitest';
import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import { mixSeed, next } from '../../shared/rng';
import { ENEMY_PHASES } from './config';
import type { EnemyPhase } from './config';
import { drawHorrorEffects, horrorEffectsModel, rectsIntersect, subtractRects } from './horrorEffects';
import type { EffectsCanvasLike, HorrorEvents, HorrorFlags, Rect } from './horrorEffects';
import { UO_PRESENTATION_CONFIG } from './presentationConfig';

const CAPS = UO_PRESENTATION_CONFIG.effects;
const NORMAL: HorrorFlags = { reducedMotion: false, reducedDistortion: false };
const RM: HorrorFlags = { reducedMotion: true, reducedDistortion: false };
const RD: HorrorFlags = { reducedMotion: false, reducedDistortion: true };
const NO_EVENTS: HorrorEvents = { transitionProgress: 0, revealActive: false };
const ENEMY: Rect = { x: 400, y: 200, w: 40, h: 90 };
const ARENA: Rect = { x: 0, y: 76, w: 640, h: 324 };

function fakeCanvas(): EffectsCanvasLike & { fills: Rect[] } {
  const fills: Rect[] = [];
  return {
    fillStyle: '#000',
    globalAlpha: 1,
    fills,
    fillRect(x, y, w, h) {
      fills.push({ x, y, w, h });
    },
    save() {},
    restore() {},
  };
}

function rngFloats(seed: number): () => number {
  let s = seed;
  return () => {
    const r = next(s);
    s = mixSeed(s, 1);
    return r.value;
  };
}

describe('caps for random inputs (seeded loop)', () => {
  it('keeps every value within the config caps and shared limits', () => {
    const rnd = rngFloats(12345);
    for (let i = 0; i < DEFAULT_SHARED_LIMITS.propertyIterations * 3; i += 1) {
      const phase = ENEMY_PHASES[Math.floor(rnd() * 4)];
      const level = rnd() * 140 - 20;
      const time = rnd() * 60000;
      const flags: HorrorFlags = { reducedMotion: rnd() < 0.3, reducedDistortion: rnd() < 0.3 };
      const events: HorrorEvents = {
        heavyImpactAtMs: rnd() < 0.5 ? time - rnd() * 800 : undefined,
        transitionProgress: rnd(),
        revealActive: rnd() < 0.5,
        revealProgress: rnd(),
      };
      const m = horrorEffectsModel(phase, level, time, events, flags, ENEMY);
      expect(m.scanlineAlpha).toBeGreaterThanOrEqual(0);
      expect(m.scanlineAlpha).toBeLessThanOrEqual(CAPS.maxScanlineAlpha);
      expect(m.colorSeparationPx).toBeGreaterThanOrEqual(0);
      expect(m.colorSeparationPx).toBeLessThanOrEqual(CAPS.maxColorSeparationPx);
      expect(m.colorSeparationPx).toBeLessThanOrEqual(DEFAULT_SHARED_LIMITS.maxDisplacementPx);
      expect(m.disruptionPixels.length).toBeLessThanOrEqual(CAPS.maxDisruptionPixels);
      expect(m.transformDistortion).toBeGreaterThanOrEqual(0);
      expect(m.transformDistortion).toBeLessThanOrEqual(1);
      for (const c of m.cracks) {
        expect(c.alpha).toBeGreaterThan(0);
        expect(c.alpha).toBeLessThanOrEqual(1);
        for (const s of c.segments) for (const v of [s.x1, s.y1, s.x2, s.y2]) expect(v >= 0 && v <= 1).toBe(true);
      }
    }
  });

  it('handles NaN and infinite inputs', () => {
    const m = horrorEffectsModel('entity', Number.NaN, Number.POSITIVE_INFINITY, { ...NO_EVENTS, transitionProgress: Number.NaN }, NORMAL, ENEMY);
    expect(m.scanlineAlpha).toBe(0);
    const n = horrorEffectsModel('entity', Number.POSITIVE_INFINITY, 0, NO_EVENTS, NORMAL, ENEMY);
    expect(n.disruptionPixels.length).toBeLessThanOrEqual(CAPS.maxDisruptionPixels);
  });

  it('grows with the corruption level', () => {
    let prevScan = -1;
    let prevPx = -1;
    for (let level = 0; level <= 100; level += 5) {
      const m = horrorEffectsModel('anomaly', level, 0, NO_EVENTS, RM, ENEMY);
      expect(m.scanlineAlpha).toBeGreaterThanOrEqual(prevScan);
      expect(m.disruptionPixels.length).toBeGreaterThanOrEqual(prevPx);
      prevScan = m.scanlineAlpha;
      prevPx = m.disruptionPixels.length;
    }
    expect(prevPx).toBeGreaterThan(0);
  });
});

describe('reduced modes', () => {
  it('reduced distortion removes separation, transform distortion, and disruption, and keeps scanlines minimal', () => {
    for (const phase of ENEMY_PHASES) {
      const m = horrorEffectsModel(
        phase,
        100,
        1234,
        { heavyImpactAtMs: 1200, transitionProgress: 0.1, revealActive: true, revealProgress: 0.1 },
        RD,
        ENEMY,
      );
      expect(m.colorSeparationPx).toBe(0);
      expect(m.transformDistortion).toBe(0);
      expect(m.disruptionPixels).toHaveLength(0);
      expect(m.scanlineAlpha).toBeLessThanOrEqual(0.02);
    }
  });

  it('reduced motion makes the values independent of time', () => {
    const events: HorrorEvents = { heavyImpactAtMs: 100, transitionProgress: 0.1, revealActive: false };
    for (const phase of ENEMY_PHASES) {
      const a = JSON.stringify(horrorEffectsModel(phase, 90, 150, events, RM, ENEMY));
      for (const t of [150, 200, 300, 450, 599]) {
        expect(JSON.stringify(horrorEffectsModel(phase, 90, t, events, RM, ENEMY))).toBe(a);
      }
    }
    const quiet = JSON.stringify(horrorEffectsModel('entity', 90, 0, NO_EVENTS, RM, ENEMY));
    for (const t of [10, 777, 40000]) {
      expect(JSON.stringify(horrorEffectsModel('entity', 90, t, NO_EVENTS, RM, ENEMY))).toBe(quiet);
    }
  });
});

describe('no rapid flashing', () => {
  it('has no alpha reversals above 3 per second in any phase (sampled every 10 ms)', () => {
    for (const phase of ENEMY_PHASES) {
      let prev: number | null = null;
      let dir = 0;
      const reversalTimes: number[] = [];
      let prevPositions = '';
      const moves: number[] = [];
      for (let t = 0; t <= 10000; t += 10) {
        const m = horrorEffectsModel(phase, 100, t, { heavyImpactAtMs: 3000, transitionProgress: 0, revealActive: false }, NORMAL, ENEMY);
        const total = m.scanlineAlpha + m.colorSeparationPx + m.disruptionPixels.length * 0.4 + m.cracks.reduce((a, c) => a + c.alpha, 0);
        if (prev !== null) {
          const d = Math.sign(total - prev);
          if (d !== 0 && dir !== 0 && d !== dir) reversalTimes.push(t);
          if (d !== 0) dir = d;
        }
        prev = total;
        const pos = JSON.stringify(m.disruptionPixels.map((p) => [p.x, p.y]));
        if (pos !== prevPositions) moves.push(t);
        prevPositions = pos;
      }
      // Reversals in any 1 s window.
      for (const start of reversalTimes) {
        expect(reversalTimes.filter((r) => r >= start && r < start + 1000).length).toBeLessThanOrEqual(DEFAULT_SHARED_LIMITS.maxFlashesPerSecond);
      }
      // Relocations in any 1 s window.
      for (const start of moves) {
        expect(moves.filter((r) => r >= start && r < start + 1000).length).toBeLessThanOrEqual(DEFAULT_SHARED_LIMITS.maxFlashesPerSecond);
      }
    }
  });

  it('keeps pixel count and scanline alpha constant over time', () => {
    const first = horrorEffectsModel('entity', 80, 0, NO_EVENTS, NORMAL, ENEMY);
    for (let t = 0; t < 5000; t += 37) {
      const m = horrorEffectsModel('entity', 80, t, NO_EVENTS, NORMAL, ENEMY);
      expect(m.scanlineAlpha).toBe(first.scanlineAlpha);
      expect(m.disruptionPixels.length).toBe(first.disruptionPixels.length);
    }
  });
});

describe('cracks', () => {
  const events = (at: number): HorrorEvents => ({ heavyImpactAtMs: at, transitionProgress: 0, revealActive: false });

  it('appear after a heavy impact and expire after the lifetime', () => {
    const at = 1000;
    expect(horrorEffectsModel('stranger', 20, at - 1, events(at), NORMAL).cracks).toHaveLength(0);
    expect(horrorEffectsModel('stranger', 20, at, events(at), NORMAL).cracks.length).toBeGreaterThan(0);
    expect(horrorEffectsModel('stranger', 20, at + CAPS.crackLifetimeMs - 1, events(at), NORMAL).cracks.length).toBeGreaterThan(0);
    expect(horrorEffectsModel('stranger', 20, at + CAPS.crackLifetimeMs, events(at), NORMAL).cracks).toHaveLength(0);
    expect(horrorEffectsModel('stranger', 20, at + 10 * CAPS.crackLifetimeMs, events(at), NORMAL).cracks).toHaveLength(0);
  });

  it('fade out while alive and never appear without an impact', () => {
    const a = horrorEffectsModel('stranger', 20, 1000, events(1000), NORMAL).cracks[0].alpha;
    const b = horrorEffectsModel('stranger', 20, 1400, events(1000), NORMAL).cracks[0].alpha;
    expect(b).toBeLessThan(a);
    expect(horrorEffectsModel('entity', 100, 5000, NO_EVENTS, NORMAL).cracks).toHaveLength(0);
  });

  it('has more cracks at a higher level', () => {
    const lo = horrorEffectsModel('stranger', 0, 1000, events(1000), NORMAL).cracks.length;
    const hi = horrorEffectsModel('stranger', 100, 1000, events(1000), NORMAL).cracks.length;
    expect(hi).toBeGreaterThan(lo);
  });
});

describe('transform distortion', () => {
  it('appears only during a transition or the first part of the reveal', () => {
    const at = (tp: number, active: boolean, rp?: number) =>
      horrorEffectsModel('anomaly', 50, 0, { transitionProgress: tp, revealActive: active, revealProgress: rp }, NORMAL).transformDistortion;
    expect(at(0, false)).toBe(0);
    expect(at(1, false)).toBe(0);
    expect(at(0.15, false)).toBeGreaterThan(0);
    expect(at(0.9, false)).toBe(0);
    expect(at(0, true, 0.1)).toBeGreaterThan(0);
    expect(at(0, true, 0.8)).toBe(0);
    expect(at(0, true)).toBe(0);
  });
});

describe('determinism and purity', () => {
  it('is deterministic and does not mutate its inputs', () => {
    const events: HorrorEvents = { heavyImpactAtMs: 900, transitionProgress: 0.2, revealActive: false };
    const flags: HorrorFlags = { reducedMotion: false, reducedDistortion: false };
    const enemy: Rect = { ...ENEMY };
    const eventsBefore = JSON.stringify(events);
    const flagsBefore = JSON.stringify(flags);
    const configBefore = JSON.stringify(UO_PRESENTATION_CONFIG);
    const a = horrorEffectsModel('entity', 77, 1000, events, flags, enemy);
    const b = horrorEffectsModel('entity', 77, 1000, events, flags, enemy);
    expect(a).toEqual(b);
    expect(JSON.stringify(events)).toBe(eventsBefore);
    expect(JSON.stringify(flags)).toBe(flagsBefore);
    expect(JSON.stringify(UO_PRESENTATION_CONFIG)).toBe(configBefore);
    expect(enemy).toEqual(ENEMY);
  });

  it('places disruption pixels near the enemy rect only', () => {
    for (const phase of ['anomaly', 'entity'] as EnemyPhase[]) {
      const m = horrorEffectsModel(phase, 100, 3000, NO_EVENTS, NORMAL, ENEMY);
      expect(m.disruptionPixels.length).toBeGreaterThan(0);
      for (const p of m.disruptionPixels) {
        expect(p.x).toBeGreaterThanOrEqual(ENEMY.x - 12);
        expect(p.x).toBeLessThanOrEqual(ENEMY.x + ENEMY.w + 12);
        expect(p.y).toBeGreaterThanOrEqual(ENEMY.y - 12);
        expect(p.y).toBeLessThanOrEqual(ENEMY.y + ENEMY.h + 12);
      }
    }
    expect(horrorEffectsModel('entity', 100, 0, NO_EVENTS, NORMAL, null).disruptionPixels).toHaveLength(0);
  });
});

describe('subtractRects', () => {
  it('covers exactly the rectangle minus the holes', () => {
    const r: Rect = { x: 0, y: 0, w: 10, h: 10 };
    const holes: Rect[] = [
      { x: 2, y: 2, w: 3, h: 3 },
      { x: 4, y: 4, w: 10, h: 2 },
    ];
    const pieces = subtractRects(r, holes);
    let area = 0;
    for (const p of pieces) {
      area += p.w * p.h;
      for (const h of holes) expect(rectsIntersect(p, h)).toBe(false);
    }
    // 100 - 9 (first hole) - 12 (second hole clipped to 6 x 2) + 1 (overlap of the holes) = 80
    expect(area).toBe(80);
  });
});

describe('drawHorrorEffects', () => {
  const PROTECTED: Rect[] = [
    { x: 0, y: 0, w: 640, h: 76 },
    { x: 12, y: 90, w: 220, h: 30 },
    { x: 380, y: 150, w: 100, h: 24 },
    { x: 400, y: 200, w: 40, h: 90 },
    { x: 100, y: 190, w: 40, h: 90 },
  ];

  it('never draws inside protected rects or outside the arena', () => {
    const rnd = rngFloats(777);
    for (let i = 0; i < 60; i += 1) {
      const phase = ENEMY_PHASES[Math.floor(rnd() * 4)];
      const time = 1000 + rnd() * 400;
      const m = horrorEffectsModel(
        phase,
        40 + rnd() * 60,
        time,
        { heavyImpactAtMs: 1000, transitionProgress: rnd() * 0.3, revealActive: false },
        NORMAL,
        ENEMY,
      );
      const ctx = fakeCanvas();
      drawHorrorEffects(ctx, m, ARENA, PROTECTED);
      expect(ctx.fills.length).toBeGreaterThan(0);
      for (const f of ctx.fills) {
        expect(f.y).toBeGreaterThanOrEqual(ARENA.y);
        expect(f.x).toBeGreaterThanOrEqual(ARENA.x);
        expect(f.x + f.w).toBeLessThanOrEqual(ARENA.x + ARENA.w + 1e-9);
        expect(f.y + f.h).toBeLessThanOrEqual(ARENA.y + ARENA.h + 1e-9);
        for (const p of PROTECTED) expect(rectsIntersect(f, p)).toBe(false);
      }
    }
  });

  it('does not draw cracks into the HUD band even when the arena rect starts higher', () => {
    const m = horrorEffectsModel('stranger', 100, 1000, { heavyImpactAtMs: 1000, transitionProgress: 0, revealActive: false }, NORMAL, ENEMY);
    const ctx = fakeCanvas();
    drawHorrorEffects(ctx, m, { x: 0, y: 0, w: 640, h: 400 }, [{ x: 0, y: 0, w: 640, h: 76 }]);
    for (const f of ctx.fills) expect(f.y).toBeGreaterThanOrEqual(76);
  });

  it('draws nothing visible without effects and leaves the model unchanged', () => {
    const m = horrorEffectsModel('stranger', 0, 0, NO_EVENTS, NORMAL, ENEMY);
    const ctx = fakeCanvas();
    drawHorrorEffects(ctx, m, ARENA, PROTECTED);
    expect(ctx.fills).toHaveLength(0);
    const busy = horrorEffectsModel('entity', 100, 1100, { heavyImpactAtMs: 1000, transitionProgress: 0.1, revealActive: false }, NORMAL, ENEMY);
    const before = JSON.stringify(busy);
    drawHorrorEffects(fakeCanvas(), Object.freeze(busy), ARENA, PROTECTED);
    expect(JSON.stringify(busy)).toBe(before);
  });
});
