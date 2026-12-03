// @vitest-environment jsdom
// arcade-input-and-frame-pacing task 11.2 (R8.4, 8.5, 8.6): an open Archive Document Card keeps frameloop="always"
// (only a station panel, i.e. the inspecting mode, switches to demand), and resuming from a station panel clears the
// input (epoch bump) so the player rig snaps. The rig-level dt clamp and snap are covered in usePlayerRig.test.ts.
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';

const h = vi.hoisted(() => ({
  frameloop: undefined as string | undefined,
  epochRef: null as { current: number } | null,
  propId: 'manual-snake' as string,
}));

vi.mock('./scene/WorldCanvas', () => ({
  WorldCanvas: (props: { frameloop?: string; children?: ReactNode }) => {
    h.frameloop = props.frameloop;
    return createElement('div', { 'data-testid': 'canvas' }, props.children);
  },
}));
vi.mock('./controller/useFrameSampler', () => ({ FrameSamplerHost: () => null }));
vi.mock('./scene/Lighting', () => ({ Lighting: () => null }));
vi.mock('./scene/Effects', () => ({ Effects: () => null }));
vi.mock('./scene/Props', () => ({ Props: () => null }));
vi.mock('./scene/Room', () => ({ Room: () => null }));
vi.mock('./scene/Stations', () => ({ Stations: () => null }));
vi.mock('./scene/FirstPersonHand', () => ({ FirstPersonHand: () => null }));
vi.mock('@react-three/fiber', () => {
  const gl = { domElement: document.createElement('canvas') };
  return { useThree: (sel: (s: unknown) => unknown) => sel({ gl }), useFrame: () => undefined };
});
vi.mock('./controller/usePlayerRig', async () => {
  const { useEffect } = await import('react');
  const { INTERACTABLE_DEFS } = await import('./layout/roomLayout');
  return {
    usePlayerRig: (opts: { onTargetChange: (t: unknown) => void; clearEpochRef: { current: number } }) => {
      h.epochRef = opts.clearEpochRef;
      const target = { type: 'prop' as const, prop: INTERACTABLE_DEFS.find((d) => d.id === h.propId)! };
      useEffect(() => {
        opts.onTargetChange(target);
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return { getTarget: () => target };
    },
  };
});

import { WorldScene } from './WorldScene';

const originalGetContext = HTMLCanvasElement.prototype.getContext;

beforeEach(() => {
  h.frameloop = undefined;
  h.epochRef = null;
  HTMLElement.prototype.requestPointerLock = vi.fn() as never;
  HTMLCanvasElement.prototype.getContext = (() => ({})) as never;
});

afterEach(() => {
  cleanup();
  HTMLCanvasElement.prototype.getContext = originalGetContext;
  vi.restoreAllMocks();
});

const make = (inputEnabled: boolean) => createElement(WorldScene, { onInspect: () => undefined, memoryShifted: false, inputEnabled } as never);
const wrapper = () => document.querySelector('.world-wrapper') as HTMLElement;
const card = () => document.querySelector('[data-world-card]');

describe('Archive Document Card and resume (task 11.2)', () => {
  it('an open Archive Document Card keeps frameloop="always"', () => {
    render(make(true));
    expect(card()).toBeNull();
    expect(h.frameloop).toBe('always');
    fireEvent.keyDown(wrapper(), { code: 'KeyE', key: 'e' });
    expect(card()).not.toBeNull();
    expect(h.frameloop).toBe('always');
    // E again closes the card; the loop is still running.
    fireEvent.keyDown(wrapper(), { code: 'KeyE', key: 'e', repeat: false });
    expect(h.frameloop).toBe('always');
  });

  it('a station panel (inputEnabled false) switches to demand and closes the card; resuming restores always and bumps the clear epoch', () => {
    const view = render(make(true));
    fireEvent.keyDown(wrapper(), { code: 'KeyE', key: 'e' });
    expect(card()).not.toBeNull();
    const epochBeforePause = h.epochRef!.current;

    view.rerender(make(false));
    expect(h.frameloop).toBe('demand');
    expect(card()).toBeNull();
    const epochDuringPause = h.epochRef!.current;
    expect(epochDuringPause).toBeGreaterThan(epochBeforePause);

    act(() => {
      view.rerender(make(true));
    });
    expect(h.frameloop).toBe('always');
    // Resume clears input again, which makes the rig snap the look and zero the velocity on its first frame.
    expect(h.epochRef!.current).toBeGreaterThan(epochDuringPause);
  });
});
