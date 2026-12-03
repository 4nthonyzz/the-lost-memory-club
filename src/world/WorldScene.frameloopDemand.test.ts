// @vitest-environment jsdom
// arcade-input-and-frame-pacing task 11.1 (R8.1, 8.2, 8.3, 8.7, 8.8): while the world input is suspended
// (a station panel is open) the canvas runs frameloop="demand", no Frame_Callback runs without invalidate(),
// the real Effects never calls invalidate() while inactive, and onAudioTick behaves as before.
import { createElement, type ReactNode } from 'react';
import { Scene } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';

type FrameCb = (state: { clock: { elapsedTime: number } }, dt: number) => void;

const h = vi.hoisted(() => ({
  frameloop: 'always' as string | undefined,
  callbacks: new Set<{ current: unknown }>(),
  pending: false,
  invalidate: null as unknown as ReturnType<typeof vi.fn>,
  audioTick: null as unknown as ReturnType<typeof vi.fn>,
  counter: null as unknown as ReturnType<typeof vi.fn>,
  scene: null as unknown,
  elapsed: 0,
}));

vi.mock('@react-three/fiber', async () => {
  const { useEffect, useRef } = await import('react');
  return {
    // The mock canvas records the frameloop it receives and renders its children (Effects included).
    Canvas: (props: { frameloop?: string; children?: ReactNode }) => {
      h.frameloop = props.frameloop;
      return props.children ?? null;
    },
    useThree: (sel: (s: unknown) => unknown) =>
      sel({
        gl: { domElement: document.createElement('canvas') },
        get scene() {
          return h.scene;
        },
        get frameloop() {
          return h.frameloop;
        },
        invalidate: (...args: unknown[]) => h.invalidate(...args),
      }),
    useFrame: (cb: FrameCb) => {
      const ref = useRef<unknown>(cb);
      ref.current = cb;
      useEffect(() => {
        h.callbacks.add(ref);
        return () => {
          h.callbacks.delete(ref);
        };
      }, []);
    },
  };
});
vi.mock('./audio/engineFactory', () => ({
  createWorldAudio: () =>
    new Proxy(
      {},
      {
        get: (_t, name: string) => {
          if (name === 'tick') return (e: number) => h.audioTick(e);
          if (name === 'getTrack') return () => 0;
          if (name === 'isPlaying' || name === 'toggleMuted') return () => false;
          return () => undefined;
        },
      },
    ),
}));
vi.mock('./scene/Lighting', async () => {
  const { useFrame } = await import('@react-three/fiber');
  // Counting Frame_Callback: any invocation is recorded.
  return { Lighting: () => (useFrame(() => h.counter()), null) };
});
vi.mock('./controller/useFrameSampler', () => ({ FrameSamplerHost: () => null }));
vi.mock('./scene/Props', () => ({ Props: () => null }));
vi.mock('./scene/Room', () => ({ Room: () => null }));
vi.mock('./scene/Stations', () => ({ Stations: () => null }));
vi.mock('./scene/FirstPersonHand', () => ({ FirstPersonHand: () => null }));
vi.mock('./controller/usePlayerRig', () => ({
  usePlayerRig: () => ({ getTarget: () => null }),
}));
// WorldCanvas, Effects and WorldScene stay real.

import { WorldScene } from './WorldScene';

const originalGetContext = HTMLCanvasElement.prototype.getContext;

/** Mimics the R3F loop: callbacks run when frameloop is 'always', or once after an invalidate() in 'demand'. */
function tick(dt = 0.016): void {
  if (h.frameloop !== 'demand' || h.pending) {
    h.pending = false;
    forceFrame(dt);
  }
}
/** Runs every registered Frame_Callback once, as a rendered frame would. */
function forceFrame(dt = 0.016): void {
  h.elapsed += dt;
  for (const ref of [...h.callbacks]) (ref.current as FrameCb)({ clock: { elapsedTime: h.elapsed } }, dt);
}

beforeEach(() => {
  h.frameloop = undefined;
  h.callbacks.clear();
  h.pending = false;
  h.elapsed = 0;
  h.scene = new Scene();
  h.audioTick = vi.fn();
  h.counter = vi.fn();
  h.invalidate = vi.fn(() => {
    h.pending = true;
  });
  // The mock canvas renders Effects' three.js tags (mesh, primitive) into the DOM; React warns about them. Silence only that noise.
  const realError = console.error;
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    const msg = String(args[0]);
    if (/unrecognized in this browser|incorrect casing|renderOrder|does not recognize/.test(msg)) return;
    realError(...args);
  });
  // WebGL probe succeeds; the 2D probe fails so Effects' noise canvas is inert.
  HTMLCanvasElement.prototype.getContext = ((kind: string) => (kind === '2d' ? null : {})) as never;
});

afterEach(() => {
  cleanup();
  HTMLCanvasElement.prototype.getContext = originalGetContext;
  vi.restoreAllMocks();
});

const make = (inputEnabled?: boolean) =>
  createElement(WorldScene, { onInspect: () => undefined, memoryShifted: false, inputEnabled });

describe('WorldScene frameloop="demand" while the input is suspended (task 11.1)', () => {
  it('input enabled: canvas runs frameloop="always" and frame callbacks run every tick', () => {
    render(make(true));
    expect(h.frameloop).toBe('always');
    h.counter.mockClear();
    tick();
    tick();
    expect(h.counter).toHaveBeenCalledTimes(2);
  });

  it('inputEnabled false: canvas gets frameloop="demand" and no Frame_Callback runs without invalidate()', () => {
    render(make(false));
    expect(h.frameloop).toBe('demand');
    h.counter.mockClear();
    h.audioTick.mockClear();
    h.pending = false; // discard the mount-time invalidate()
    for (let i = 0; i < 10; i += 1) tick();
    expect(h.counter).not.toHaveBeenCalled();
    expect(h.audioTick).not.toHaveBeenCalled();
    // An explicit invalidate() renders exactly one frame.
    h.invalidate();
    tick();
    tick();
    expect(h.counter).toHaveBeenCalledTimes(1);
  });

  it('Effects never calls invalidate() from its frame callback while inactive, but onAudioTick still runs', () => {
    render(make(false));
    expect(h.frameloop).toBe('demand');
    h.invalidate.mockClear();
    h.audioTick.mockClear();
    for (let i = 0; i < 5; i += 1) forceFrame(0.05);
    expect(h.invalidate).not.toHaveBeenCalled();
    expect(h.audioTick).toHaveBeenCalledTimes(5);
    const last = h.audioTick.mock.calls[4]![0] as number;
    expect(last).toBeCloseTo(0.25, 6);
  });

  it('onAudioTick behaves the same while active: called once per frame with the clock time', () => {
    render(make(true));
    h.audioTick.mockClear();
    forceFrame(0.1);
    forceFrame(0.1);
    expect(h.audioTick.mock.calls.map((c) => c[0])).toEqual([0.1, 0.2]);
  });

  it('toggling inputEnabled false -> true restores frameloop="always"', () => {
    const view = render(make(false));
    expect(h.frameloop).toBe('demand');
    view.rerender(make(true));
    expect(h.frameloop).toBe('always');
    h.counter.mockClear();
    tick();
    expect(h.counter).toHaveBeenCalledTimes(1);
  });
});
