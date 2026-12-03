import { describe, expect, it } from 'vitest';
import { next, nextInt } from '../../shared/rng';
import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import { DEFAULT_DEAD_FREQUENCY_CONFIG } from './config';
import {
  adjustFrequency,
  clampFrequency,
  displayMHz,
  formatMHz,
  inTolerance,
  signalClarity,
  signalStrength,
  type ClarityMods,
} from './signal';

const ITERATIONS = DEFAULT_SHARED_LIMITS.propertyIterations;

describe('clampFrequency', () => {
  it('clamps to integers in 0..100', () => {
    expect(clampFrequency(-5)).toBe(0);
    expect(clampFrequency(150)).toBe(100);
    expect(clampFrequency(42)).toBe(42);
    expect(clampFrequency(41.6)).toBe(42);
    expect(clampFrequency(Number.NaN)).toBe(0);
    expect(clampFrequency(Number.POSITIVE_INFINITY)).toBe(100);
    expect(clampFrequency(Number.NEGATIVE_INFINITY)).toBe(0);
  });
});

describe('adjustFrequency', () => {
  it('moves by step 1 and step 10', () => {
    expect(adjustFrequency(50, 1)).toBe(51);
    expect(adjustFrequency(50, -1)).toBe(49);
    expect(adjustFrequency(50, 10)).toBe(60);
    expect(adjustFrequency(50, -10)).toBe(40);
  });

  it('clamps at both ends with steps 1 and 10', () => {
    expect(adjustFrequency(0, -1)).toBe(0);
    expect(adjustFrequency(0, -10)).toBe(0);
    expect(adjustFrequency(100, 1)).toBe(100);
    expect(adjustFrequency(100, 10)).toBe(100);
    expect(adjustFrequency(95, 10)).toBe(100);
    expect(adjustFrequency(4, -10)).toBe(0);
  });

  it('always stays an integer within 0..100 (seeded)', () => {
    let seed = 7;
    for (let i = 0; i < ITERATIONS; i += 1) {
      const a = nextInt(seed, 101);
      const b = nextInt(a.seed, 4);
      seed = b.seed;
      const delta = [-10, -1, 1, 10][b.value];
      const result = adjustFrequency(a.value, delta);
      expect(Number.isInteger(result)).toBe(true);
      expect(result).toBeGreaterThanOrEqual(0);
      expect(result).toBeLessThanOrEqual(100);
    }
  });
});

describe('signalStrength', () => {
  it('equals 100 - |current - target| at many seeded points', () => {
    let seed = 12345;
    for (let i = 0; i < ITERATIONS; i += 1) {
      const a = nextInt(seed, 101);
      const b = nextInt(a.seed, 101);
      seed = b.seed;
      expect(signalStrength(a.value, b.value)).toBe(100 - Math.abs(a.value - b.value));
    }
  });

  it('is 100 at the target', () => {
    for (let t = 0; t <= 100; t += 1) {
      expect(signalStrength(t, t)).toBe(100);
    }
  });

  it('strictly decreases with distance over the whole range for targets 0, 62, 100', () => {
    for (const target of [0, 62, 100]) {
      for (let c = target; c < 100; c += 1) {
        expect(signalStrength(c + 1, target)).toBeLessThan(signalStrength(c, target));
      }
      for (let c = target; c > 0; c -= 1) {
        expect(signalStrength(c - 1, target)).toBeLessThan(signalStrength(c, target));
      }
    }
  });

  it('stays within 0..100 for every in-range pair', () => {
    for (const target of [0, 1, 50, 62, 99, 100]) {
      for (let c = 0; c <= 100; c += 1) {
        const s = signalStrength(c, target);
        expect(s).toBeGreaterThanOrEqual(0);
        expect(s).toBeLessThanOrEqual(100);
      }
    }
  });

  it('is symmetric in distance and has no flat zone far from the target', () => {
    expect(signalStrength(0, 100)).toBe(0);
    expect(signalStrength(100, 0)).toBe(0);
    expect(signalStrength(10, 62)).toBe(48);
    expect(signalStrength(11, 62)).toBe(49);
  });

  it('is higher inside the tolerance window than outside it', () => {
    const target = 62;
    for (let c = 0; c <= 100; c += 1) {
      const inside = inTolerance(c, target, 3);
      if (inside) expect(signalStrength(c, target)).toBeGreaterThanOrEqual(97);
      else expect(signalStrength(c, target)).toBeLessThan(97);
    }
  });
});

describe('inTolerance', () => {
  it('is inclusive at the window edge', () => {
    expect(inTolerance(59, 62, 3)).toBe(true);
    expect(inTolerance(65, 62, 3)).toBe(true);
    expect(inTolerance(58, 62, 3)).toBe(false);
    expect(inTolerance(66, 62, 3)).toBe(false);
  });

  it('works at the range ends and with tolerance 0', () => {
    expect(inTolerance(0, 0, 0)).toBe(true);
    expect(inTolerance(1, 0, 0)).toBe(false);
    expect(inTolerance(97, 100, 3)).toBe(true);
    expect(inTolerance(96, 100, 3)).toBe(false);
  });

  it('matches the distance rule for seeded pairs', () => {
    let seed = 99;
    for (let i = 0; i < ITERATIONS; i += 1) {
      const a = nextInt(seed, 101);
      const b = nextInt(a.seed, 101);
      const r = next(b.seed);
      seed = r.seed;
      expect(inTolerance(a.value, b.value, 3)).toBe(Math.abs(a.value - b.value) <= 3);
    }
  });
});

describe('displayMHz (Batch 06, Req 27.20)', () => {
  const CFG = DEFAULT_DEAD_FREQUENCY_CONFIG;

  it('maps the base target to the narrative frequency and the ends to 83.2 and 93.2', () => {
    expect(displayMHz(62, CFG)).toBe(89.4);
    expect(displayMHz(0, CFG)).toBe(83.2);
    expect(displayMHz(100, CFG)).toBe(93.2);
    expect(formatMHz(62, CFG)).toBe('89.4');
    expect(formatMHz(0, CFG)).toBe('83.2');
    expect(formatMHz(100, CFG)).toBe('93.2');
  });

  it('is strictly increasing over the whole range, one decimal, with no accumulated floating-point error', () => {
    let previous = displayMHz(0, CFG);
    for (let n = 1; n <= 100; n += 1) {
      const value = displayMHz(n, CFG);
      expect(value).toBeGreaterThan(previous);
      expect(Math.round(value * 10) / 10).toBe(value);
      expect(formatMHz(n, CFG)).toMatch(/^\d+\.\d$/);
      expect(Number(formatMHz(n, CFG))).toBe(value);
      previous = value;
    }
  });

  it('steps by exactly mhzPerUnit per normalized unit and clamps out-of-range input', () => {
    for (let n = 0; n < 100; n += 1) {
      expect(Math.round((displayMHz(n + 1, CFG) - displayMHz(n, CFG)) * 10)).toBe(1);
    }
    expect(displayMHz(-5, CFG)).toBe(displayMHz(0, CFG));
    expect(displayMHz(500, CFG)).toBe(displayMHz(100, CFG));
  });

  it('follows the effective base target and a custom mapping', () => {
    expect(displayMHz(40, CFG, 40)).toBe(89.4);
    expect(displayMHz(41, CFG, 40)).toBe(89.5);
    expect(formatMHz(41, CFG, 40)).toBe('89.5');
    const custom = { display: { narrativeMHz: 88.5, baseTarget: 50, mhzPerUnit: 0.2 } };
    expect(displayMHz(50, custom)).toBe(88.5);
    expect(displayMHz(60, custom)).toBe(90.5);
  });
});

describe('signalClarity (DF Lost Signal)', () => {
  it('is 1 on target, 0.9 at the old window edge, and 0 at or beyond the falloff', () => {
    expect(signalClarity(62, 62)).toBe(1);
    expect(signalClarity(65, 62)).toBeCloseTo(0.9, 10);
    expect(signalClarity(59, 62)).toBeCloseTo(0.9, 10);
    expect(signalClarity(92, 62)).toBe(0);
    expect(signalClarity(0, 100)).toBe(0);
  });

  it('narrows the falloff with drift, stability loss and interference, never changing distance 0', () => {
    const mods: ClarityMods = { drift: 1, stabilityLoss: 1, interference: 1 };
    expect(signalClarity(50, 50, mods)).toBe(1);
    expect(signalClarity(55, 50, mods)).toBeLessThan(signalClarity(55, 50));
    // Out-of-range modifiers are clamped and non-finite ones ignored.
    expect(signalClarity(55, 50, { drift: 5 })).toBe(signalClarity(55, 50, { drift: 1 }));
    expect(signalClarity(55, 50, { drift: Number.NaN })).toBe(signalClarity(55, 50));
  });

  // Property 72: Clarity is monotonic in distance.
  // **Validates: Requirements 27.31, 27.29**
  it('Property 72: in 0..1, 1 at distance 0, and non-increasing in |tuned - target|', () => {
    let seed = 7272;
    const draw = (n: number): number => {
      const r = nextInt(seed, n);
      seed = r.seed;
      return r.value;
    };
    for (let i = 0; i < ITERATIONS * 5; i += 1) {
      const target = draw(101);
      const mods: ClarityMods = {
        falloffSteps: 1 + draw(60),
        drift: draw(101) / 100,
        stabilityLoss: draw(101) / 100,
        interference: draw(101) / 100,
      };
      const a = draw(101);
      const b = draw(101);
      const ca = signalClarity(a, target, mods);
      const cb = signalClarity(b, target, mods);
      for (const c of [ca, cb]) {
        expect(c).toBeGreaterThanOrEqual(0);
        expect(c).toBeLessThanOrEqual(1);
      }
      expect(signalClarity(target, target, mods)).toBe(1);
      const da = Math.abs(a - target);
      const db = Math.abs(b - target);
      if (da <= db) expect(ca, `target ${target} a ${a} b ${b}`).toBeGreaterThanOrEqual(cb);
      else expect(cb, `target ${target} a ${a} b ${b}`).toBeGreaterThanOrEqual(ca);
    }
  });
});
