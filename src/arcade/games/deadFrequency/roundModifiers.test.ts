import { describe, expect, it } from 'vitest';
import { roundModifiers } from './roundModifiers';
import type { RoundModifierSettings } from './roundModifiers';

const NORMAL: RoundModifierSettings = { reducedMotion: false, reducedDistortion: false };
const REDUCED_DISTORTION: RoundModifierSettings = { reducedMotion: false, reducedDistortion: true };
const REDUCED_MOTION: RoundModifierSettings = { reducedMotion: true, reducedDistortion: false };
const ROUNDS = [1, 2, 3, 4, 5] as const;

describe('roundModifiers (normal mode)', () => {
  it('matches the per-round table', () => {
    const table = ROUNDS.map((r) => {
      const m = roundModifiers(r, NORMAL);
      return [m.static, m.breathing, m.whispers, m.ghostButtons, m.unknownVoice, m.directCommunication, m.waveformShapes];
    });
    expect(table).toEqual([
      [false, false, false, false, false, false, false],
      [true, false, false, false, false, false, false],
      [true, true, true, false, false, false, true],
      [true, true, true, true, true, false, true],
      [true, true, true, true, true, true, true],
    ]);
  });

  it('lists captions for the active layers', () => {
    expect(roundModifiers(1, NORMAL).captions).toEqual([]);
    expect(roundModifiers(2, NORMAL).captions).toEqual(['[static]']);
    expect(roundModifiers(3, NORMAL).captions).toEqual(['[static]', '[breathing]', '[whispers]']);
    expect(roundModifiers(4, NORMAL).captions).toEqual([
      '[static]',
      '[breathing]',
      '[whispers]',
      '[unknown voice]',
      '[ghost signal]',
    ]);
  });

  it('allows signal loss and distorts the waveform shapes from round 3', () => {
    for (const r of ROUNDS) {
      const m = roundModifiers(r, NORMAL);
      expect(m.signalLossAllowed).toBe(true);
      expect(m.waveformDistortion).toBe(r >= 3);
      expect(m.waveformAnimated).toBe(true);
    }
  });

  it('has a manifestation only in rounds 4 and 5, shown visually', () => {
    expect(ROUNDS.map((r) => roundModifiers(r, NORMAL).manifestation)).toEqual([false, false, false, true, true]);
    expect(ROUNDS.map((r) => roundModifiers(r, NORMAL).manifestationStyle)).toEqual([
      'none',
      'none',
      'none',
      'visual',
      'visual',
    ]);
  });
});

describe('roundModifiers (reduced modes)', () => {
  it('removes signal loss and wave distortion and replaces breathing and whispers with captions', () => {
    for (const r of ROUNDS) {
      const m = roundModifiers(r, REDUCED_DISTORTION);
      expect(m.signalLossAllowed).toBe(false);
      expect(m.waveformDistortion).toBe(false);
      expect(m.breathing).toBe(false);
      expect(m.whispers).toBe(false);
      if (r >= 3) {
        expect(m.captions).toContain('[breathing]');
        expect(m.captions).toContain('[whispers]');
        expect(m.waveformShapes).toBe(true);
      }
    }
  });

  it('shows the manifestation as a caption in reduced distortion', () => {
    expect(roundModifiers(3, REDUCED_DISTORTION).manifestationStyle).toBe('none');
    for (const r of [4, 5] as const) {
      const m = roundModifiers(r, REDUCED_DISTORTION);
      expect(m.manifestation).toBe(true);
      expect(m.manifestationStyle).toBe('caption');
      expect(m.captions).toContain('[manifestation]');
    }
  });

  it('keeps the other layers in reduced distortion', () => {
    const m = roundModifiers(5, REDUCED_DISTORTION);
    expect(m.static).toBe(true);
    expect(m.ghostButtons).toBe(true);
    expect(m.unknownVoice).toBe(true);
    expect(m.directCommunication).toBe(true);
  });

  it('stops animating the waveform in reduced motion only', () => {
    for (const r of ROUNDS) {
      expect(roundModifiers(r, REDUCED_MOTION).waveformAnimated).toBe(false);
      expect(roundModifiers(r, REDUCED_MOTION).signalLossAllowed).toBe(true);
      expect(roundModifiers(r, REDUCED_DISTORTION).waveformAnimated).toBe(true);
    }
  });
});

describe('roundModifiers (shape and purity)', () => {
  it('clamps out-of-range rounds to the nearest valid round', () => {
    expect(roundModifiers(0, NORMAL)).toEqual(roundModifiers(1, NORMAL));
    expect(roundModifiers(-4, NORMAL)).toEqual(roundModifiers(1, NORMAL));
    expect(roundModifiers(Number.NaN, NORMAL)).toEqual(roundModifiers(1, NORMAL));
    expect(roundModifiers(6, NORMAL)).toEqual(roundModifiers(5, NORMAL));
    expect(roundModifiers(99, NORMAL)).toEqual(roundModifiers(5, NORMAL));
    expect(roundModifiers(Number.POSITIVE_INFINITY, NORMAL)).toEqual(roundModifiers(5, NORMAL));
    expect(roundModifiers(3.9, NORMAL)).toEqual(roundModifiers(3, NORMAL));
  });

  it('is deterministic and frozen', () => {
    for (const r of ROUNDS) {
      for (const s of [NORMAL, REDUCED_DISTORTION, REDUCED_MOTION]) {
        const a = roundModifiers(r, s);
        expect(a).toEqual(roundModifiers(r, s));
        expect(Object.isFrozen(a)).toBe(true);
        expect(Object.isFrozen(a.captions)).toBe(true);
      }
    }
  });

  it('exposes no gameplay fields', () => {
    const gameplay = ['score', 'errors', 'buffer', 'sequences', 'tuner', 'target', 'phase', 'pointsAwarded', 'session'];
    for (const key of Object.keys(roundModifiers(5, NORMAL))) {
      expect(gameplay).not.toContain(key);
    }
  });
});
