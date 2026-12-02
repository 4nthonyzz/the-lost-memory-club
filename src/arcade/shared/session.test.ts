import { describe, expect, it } from 'vitest';
import { canTransition, clampScore, isTerminal, type SessionState } from './session';

const ALL: SessionState[] = ['ready', 'playing', 'won', 'lost'];
const LEGAL = new Set(['ready>playing', 'playing>won', 'playing>lost', 'won>ready', 'lost>ready']);

describe('canTransition', () => {
  for (const from of ALL) {
    for (const to of ALL) {
      const legal = LEGAL.has(`${from}>${to}`);
      it(`${from} -> ${to} is ${legal ? 'legal' : 'illegal'}`, () => {
        expect(canTransition(from, to)).toBe(legal);
      });
    }
  }

  it('allows exactly five transitions', () => {
    const count = ALL.flatMap((f) => ALL.map((t) => canTransition(f, t))).filter(Boolean).length;
    expect(count).toBe(5);
  });
});

describe('isTerminal', () => {
  it('is true only for won and lost', () => {
    expect(isTerminal('ready')).toBe(false);
    expect(isTerminal('playing')).toBe(false);
    expect(isTerminal('won')).toBe(true);
    expect(isTerminal('lost')).toBe(true);
  });
});

describe('clampScore', () => {
  it('handles edge values deterministically', () => {
    expect(clampScore(Number.NaN)).toBe(0);
    expect(clampScore(Number.POSITIVE_INFINITY)).toBe(100);
    expect(clampScore(Number.NEGATIVE_INFINITY)).toBe(0);
    expect(clampScore(-5)).toBe(0);
    expect(clampScore(-0.5)).toBe(0);
    expect(clampScore(0)).toBe(0);
    expect(clampScore(99.9)).toBe(99);
    expect(clampScore(42.7)).toBe(42);
    expect(clampScore(100)).toBe(100);
    expect(clampScore(1000)).toBe(100);
  });

  it('always returns an integer in 0..100 for 100 seeded values', () => {
    let s = 12345;
    for (let i = 0; i < 100; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) | 0;
      const v = (s / 2 ** 31) * 250;
      const out = clampScore(v);
      expect(Number.isInteger(out)).toBe(true);
      expect(out).toBeGreaterThanOrEqual(0);
      expect(out).toBeLessThanOrEqual(100);
    }
  });
});
