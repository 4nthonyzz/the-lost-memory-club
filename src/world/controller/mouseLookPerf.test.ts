// @vitest-environment jsdom
// Gameplay polish task 6.2 (Canvas dpr cap) and 6.3 (mouse-look never re-renders React while active).
import { createElement, useRef, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';

const h = vi.hoisted(() => ({ canvasProps: null as Record<string, unknown> | null }));

vi.mock('@react-three/fiber', () => ({
  Canvas: (props: Record<string, unknown> & { children?: ReactNode }) => {
    h.canvasProps = props;
    return null;
  },
}));

import { WorldCanvas } from '../scene/WorldCanvas';
import { useWorldInput } from './useWorldInput';

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(document, 'pointerLockElement');
});

describe('WorldCanvas dpr cap (task 6.2)', () => {
  it('passes dpr={[1, 1.5]} to the R3F Canvas', () => {
    render(createElement(WorldCanvas));
    expect(h.canvasProps?.dpr).toEqual([1, 1.5]);
  });

  it('turns shadows off and asks for a high-performance antialiased context (premerge-final 1.1)', () => {
    render(createElement(WorldCanvas));
    expect(h.canvasProps?.shadows).toBe(false);
    expect(h.canvasProps?.gl).toEqual({ antialias: true, powerPreference: 'high-performance' });
  });
});

describe('mouse look causes no React re-render while active (task 6.3, Property 8)', () => {
  it('any sequence of locked mousemove events leaves the render count unchanged and only accumulates the ref delta', () => {
    let renders = 0;
    let api: ReturnType<typeof useWorldInput> | null = null;
    function Harness() {
      renders += 1;
      const wrapperRef = useRef<HTMLDivElement | null>(null);
      api = useWorldInput({ wrapperRef, onInspect: () => undefined, getTarget: () => null });
      return createElement('div', { ref: wrapperRef, tabIndex: 0 });
    }
    render(createElement(Harness));

    // Acquire the lock: this legitimately changes mode (capturePending -> active) and may render.
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => document.body });
    act(() => {
      document.dispatchEvent(new Event('pointerlockchange'));
    });
    expect(api!.getMode()).toBe('active');
    const before = renders;
    api!.consumeMouseDelta();

    // Deterministic pseudo-random movement sequences (LCG), including zero and large deltas.
    let seed = 12345;
    const next = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < 300; i += 1) {
      const dx = Math.round((next() - 0.5) * 400);
      const dy = Math.round((next() - 0.5) * 400);
      // The first event after lock acquisition is dropped; later ones are clamped per event.
      if (i > 0) {
        sx += Math.max(-120, Math.min(120, dx));
        sy += Math.max(-120, Math.min(120, dy));
      }
      const ev = new MouseEvent('mousemove', { bubbles: true });
      Object.defineProperty(ev, 'movementX', { value: dx });
      Object.defineProperty(ev, 'movementY', { value: dy });
      document.dispatchEvent(ev);
    }

    expect(renders).toBe(before);
    expect(api!.mouseDeltaRef.current).toEqual({ x: sx, y: sy });
  });

  it('a deterministic I/J/K/L keydown/keyup sequence leaves the render count unchanged and only updates the held-keys ref', () => {
    let renders = 0;
    let api: ReturnType<typeof useWorldInput> | null = null;
    function Harness() {
      renders += 1;
      const wrapperRef = useRef<HTMLDivElement | null>(null);
      api = useWorldInput({ wrapperRef, onInspect: () => undefined, getTarget: () => null });
      return createElement('div', { ref: wrapperRef, tabIndex: 0, 'data-testid': 'wrapper' });
    }
    const { getByTestId } = render(createElement(Harness));
    const wrapper = getByTestId('wrapper');

    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => document.body });
    act(() => {
      document.dispatchEvent(new Event('pointerlockchange'));
    });
    expect(api!.getMode()).toBe('active');
    const before = renders;

    const codes = ['KeyI', 'KeyJ', 'KeyK', 'KeyL'] as const;
    let sawHeld = false;
    for (let round = 0; round < 25; round += 1) {
      for (const code of codes) {
        wrapper.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true }));
        const roles = api!.heldKeysRef.current.roles;
        if (roles.has('yawLeft') || roles.has('yawRight') || roles.has('pitchUp') || roles.has('pitchDown')) sawHeld = true;
      }
      expect(api!.heldKeysRef.current.roles.size).toBe(4);
      for (const code of [...codes].reverse()) {
        wrapper.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true, cancelable: true }));
      }
      expect(api!.heldKeysRef.current.roles.size).toBe(0);
    }

    expect(sawHeld).toBe(true);
    expect(renders).toBe(before);
    expect(api!.getMode()).toBe('active');
  });
});
