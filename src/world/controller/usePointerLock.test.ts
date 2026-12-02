// @vitest-environment jsdom
// Visual-camera-polish task 1.1: pointer-lock look is hardened against snaps.
import { afterEach, describe, expect, it } from 'vitest';
import { attachPointerLockListeners, clampLookComponent, clampLookDelta } from './usePointerLock';
import { MAX_LOOK_DELTA_PX } from '../logic/constants';

let locked = false;
Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => (locked ? document.body : null) });

function setup() {
  const moves: Array<[number, number]> = [];
  const detach = attachPointerLockListeners(document, {
    onChange: () => undefined,
    onError: () => undefined,
    onMouseMove: (dx, dy) => moves.push([dx, dy]),
  });
  const setLocked = (v: boolean) => {
    locked = v;
    document.dispatchEvent(new Event('pointerlockchange'));
  };
  const move = (dx: number, dy: number) => {
    const ev = new MouseEvent('mousemove', { bubbles: true });
    Object.defineProperty(ev, 'movementX', { value: dx });
    Object.defineProperty(ev, 'movementY', { value: dy });
    document.dispatchEvent(ev);
  };
  return { moves, detach, setLocked, move };
}

afterEach(() => {
  locked = false;
});

describe('clampLookDelta', () => {
  it('clamps ±500 to ±120, keeps ±60, maps non-finite to 0', () => {
    expect(MAX_LOOK_DELTA_PX).toBe(120);
    expect(clampLookDelta(500, -500)).toEqual({ x: 120, y: -120 });
    expect(clampLookDelta(60, -60)).toEqual({ x: 60, y: -60 });
    expect(clampLookDelta(NaN, Infinity)).toEqual({ x: 0, y: 0 });
    expect(clampLookComponent(-Infinity)).toBe(0);
    expect(clampLookComponent(120)).toBe(120);
  });
});

describe('attachPointerLockListeners look hardening', () => {
  it('drops the first mousemove after lock is acquired; later ones count', () => {
    const s = setup();
    s.setLocked(true);
    s.move(300, 300);
    s.move(5, -6);
    s.move(7, 8);
    expect(s.moves).toEqual([[5, -6], [7, 8]]);
    s.detach();
  });

  it('drops the first event again after lock is lost and re-acquired', () => {
    const s = setup();
    s.setLocked(true);
    s.move(1, 1);
    s.move(2, 2);
    s.setLocked(false);
    s.move(9, 9);
    s.setLocked(true);
    s.move(400, 400);
    s.move(3, 4);
    expect(s.moves).toEqual([[2, 2], [3, 4]]);
    s.detach();
  });

  it('ignores events while not locked without consuming the skip', () => {
    const s = setup();
    s.move(50, 50);
    s.setLocked(true);
    s.move(50, 50);
    s.move(1, 2);
    expect(s.moves).toEqual([[1, 2]]);
    s.detach();
  });

  it('sums a seeded in-range sequence exactly 1:1', () => {
    const s = setup();
    s.setLocked(true);
    s.move(0, 0);
    let seed = 42;
    const next = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return Math.round((seed / 0xffffffff - 0.5) * 240);
    };
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < 200; i += 1) {
      const dx = next();
      const dy = next();
      sx += dx;
      sy += dy;
      s.move(dx, dy);
    }
    expect(s.moves.reduce((a, m) => a + m[0], 0)).toBe(sx);
    expect(s.moves.reduce((a, m) => a + m[1], 0)).toBe(sy);
    s.detach();
  });

  it('clamps a mid-sequence spike without affecting neighbours', () => {
    const s = setup();
    s.setLocked(true);
    s.move(0, 0);
    s.move(10, -10);
    s.move(900, -900);
    s.move(-20, 20);
    s.move(NaN, 5);
    expect(s.moves).toEqual([[10, -10], [120, -120], [-20, 20], [0, 5]]);
    s.detach();
  });
});
