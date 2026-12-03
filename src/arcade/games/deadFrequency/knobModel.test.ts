import { describe, expect, it } from 'vitest';
import { DF_PRESENTATION_CONFIG as CFG } from './presentationConfig';
import {
  angleOf,
  applyKnobDelta,
  beginKnobDrag,
  dragAngleToDelta,
  keyboardStep,
  knobKeyDelta,
  knobRotationFor,
  moveKnobDrag,
  wrapDelta,
} from './knobModel';

describe('knobModel', () => {
  it('computes pointer angles with atan2', () => {
    expect(angleOf(0, 0, 1, 0)).toBeCloseTo(0, 10);
    expect(angleOf(0, 0, 0, 1)).toBeCloseTo(Math.PI / 2, 10);
    expect(angleOf(10, 10, 9, 10)).toBeCloseTo(Math.PI, 10);
  });

  it('wraps the delta to the shortest signed rotation in (-PI, PI]', () => {
    expect(wrapDelta(3.0, -3.0)).toBeCloseTo(2 * Math.PI - 6.0, 10);
    expect(wrapDelta(-3.0, 3.0)).toBeCloseTo(6.0 - 2 * Math.PI, 10);
    expect(wrapDelta(0, Math.PI)).toBeCloseTo(Math.PI, 10);
    expect(wrapDelta(0, -Math.PI)).toBeCloseTo(Math.PI, 10);
    for (let a = -3.1; a <= 3.1; a += 0.37) {
      for (let b = -3.1; b <= 3.1; b += 0.41) {
        const d = wrapDelta(a, b);
        expect(d).toBeGreaterThan(-Math.PI);
        expect(d).toBeLessThanOrEqual(Math.PI);
      }
    }
  });

  it('does not jump at pointer down: the first sample is only a reference', () => {
    const drag = beginKnobDrag(2.1);
    const same = moveKnobDrag(drag, 2.1, 42, CFG.knob.sensitivity);
    expect(same.tuned).toBe(42);
  });

  it('turning across the +-PI seam stays continuous', () => {
    const delta = dragAngleToDelta(3.1, -3.1, 10);
    expect(Math.abs(delta)).toBeLessThan(Math.PI * 10);
    expect(delta).toBeGreaterThan(0);
  });

  it('clamps to 0..100', () => {
    expect(applyKnobDelta(95, 50)).toBe(100);
    expect(applyKnobDelta(5, -50)).toBe(0);
    expect(applyKnobDelta(50, Number.NaN)).toBe(50);
  });

  it('keyboard steps use fine and coarse sizes and clamp', () => {
    expect(keyboardStep(50, 1, false)).toBe(50 + CFG.knob.fineStep);
    expect(keyboardStep(50, -1, true)).toBe(50 - CFG.knob.coarseStep);
    expect(keyboardStep(100, 1, true)).toBe(100);
  });

  it('rotation is strictly increasing in the tuned value and stays under one turn', () => {
    let prev = -Infinity;
    for (let t = 0; t <= 100; t += 5) {
      const r = knobRotationFor(t);
      expect(r).toBeGreaterThan(prev);
      prev = r;
    }
    expect(knobRotationFor(100) - knobRotationFor(0)).toBeLessThan(2 * Math.PI);
    expect(knobRotationFor(-10)).toBe(knobRotationFor(0));
  });
});

describe('knobKeyDelta (focused knob keys)', () => {
  const fine = CFG.knob.fineStep;
  const coarse = CFG.knob.coarseStep;

  it('A/D and Left/Right step one unit, or the coarse step with Shift', () => {
    for (const code of ['KeyD', 'ArrowRight']) {
      expect(knobKeyDelta(50, { code })).toBe(fine);
      expect(knobKeyDelta(50, { code, shiftKey: true })).toBe(coarse);
    }
    for (const code of ['KeyA', 'ArrowLeft']) {
      expect(knobKeyDelta(50, { code })).toBe(-fine);
      expect(knobKeyDelta(50, { code, shiftKey: true })).toBe(-coarse);
    }
  });

  // CHANGED (task 4.2): Shift+ArrowUp / Shift+ArrowDown used to be a coarse step. They are now always fine (Assumption A6).
  it('W/S and Up/Down always step exactly one fine unit, Shift never enlarges them', () => {
    for (const code of ['KeyW', 'ArrowUp']) {
      expect(knobKeyDelta(50, { code })).toBe(fine);
      expect(knobKeyDelta(50, { code, shiftKey: true })).toBe(fine);
    }
    for (const code of ['KeyS', 'ArrowDown']) {
      expect(knobKeyDelta(50, { code })).toBe(-fine);
      expect(knobKeyDelta(50, { code, shiftKey: true })).toBe(-fine);
    }
  });

  it('falls back to event.key, keeps Page keys coarse, ignores other keys and clamps at the ends', () => {
    expect(knobKeyDelta(50, { key: 'ArrowUp', shiftKey: true })).toBe(fine);
    expect(knobKeyDelta(50, { code: '', key: 'ArrowRight' })).toBe(fine);
    expect(knobKeyDelta(50, { code: 'PageUp' })).toBe(coarse);
    expect(knobKeyDelta(50, { code: 'PageDown' })).toBe(-coarse);
    expect(knobKeyDelta(50, { code: 'Digit1', key: '1' })).toBeNull();
    expect(knobKeyDelta(100, { code: 'KeyW' })).toBe(0);
    expect(knobKeyDelta(0, { code: 'KeyS' })).toBe(0);
  });
});
