// @vitest-environment jsdom
// arcade-loop-fixes 3.1 (Requirements 4.3, 4.4): closing any App modal (CabinetMenu, ArcadeCabinets, VhsPlayer, EndingScreen) must leave
// no movement, look or jump key held, whether the key was released while the modal was open or not. The App reports every one of those
// modals through the single `inputEnabled` prop (panelOpen), so each case drives that prop exactly as App.tsx does.
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { COLLIDERS, ROOM } from './layout/roomLayout';
import { stepPlayer } from './logic/playerStep';
import { WALK_SPEED } from './logic/constants';
import type { HeldKeys } from './logic/inputState';

const h = vi.hoisted(() => ({
  heldKeysRef: null as { current: { roles: ReadonlySet<string> } } | null,
  clearEpochRef: null as { current: number } | null,
}));

vi.mock('./scene/WorldCanvas', () => ({
  WorldCanvas: ({ children }: { children?: ReactNode }) => createElement('div', { 'data-testid': 'canvas' }, children),
}));
vi.mock('./controller/useFrameSampler', () => ({ FrameSamplerHost: () => null }));
vi.mock('./scene/Lighting', () => ({ Lighting: () => null }));
vi.mock('./scene/Effects', () => ({ Effects: () => null }));
vi.mock('./scene/Props', () => ({ Props: () => null }));
vi.mock('./scene/Room', () => ({ Room: () => null }));
vi.mock('./scene/Stations', () => ({ Stations: () => null }));
vi.mock('@react-three/fiber', () => {
  const gl = { domElement: document.createElement('canvas') };
  return { useThree: (sel: (s: unknown) => unknown) => sel({ gl }), useFrame: () => undefined };
});
vi.mock('./controller/usePlayerRig', () => ({
  usePlayerRig: (opts: { heldKeysRef: { current: { roles: ReadonlySet<string> } }; clearEpochRef?: { current: number } }) => {
    h.heldKeysRef = opts.heldKeysRef;
    h.clearEpochRef = opts.clearEpochRef ?? null;
    return { getTarget: () => null };
  },
}));

import { WorldScene } from './WorldScene';

const originalGetContext = HTMLCanvasElement.prototype.getContext;
const MODALS = ['CabinetMenu', 'ArcadeCabinets', 'VhsPlayer', 'EndingScreen'] as const;
const HELD_CODES = ['KeyW', 'KeyA', 'KeyJ', 'KeyI', 'Space'] as const;

beforeEach(() => {
  h.heldKeysRef = null;
  h.clearEpochRef = null;
  HTMLElement.prototype.requestPointerLock = vi.fn() as never;
  HTMLCanvasElement.prototype.getContext = (() => ({})) as never;
});

afterEach(() => {
  cleanup();
  HTMLCanvasElement.prototype.getContext = originalGetContext;
  vi.restoreAllMocks();
});

function setup() {
  const make = (inputEnabled: boolean) => createElement(WorldScene, { onInspect: vi.fn(), memoryShifted: false, inputEnabled } as never);
  const utils = render(make(true));
  const wrapper = document.querySelector('.world-wrapper') as HTMLElement;
  return {
    wrapper,
    openModal: () => utils.rerender(make(false)),
    closeModal: () => utils.rerender(make(true)),
  };
}

const held = () => [...(h.heldKeysRef?.current.roles ?? [])].sort();
const down = (el: HTMLElement, code: string, repeat = false) => fireEvent.keyDown(el, { code, key: code, repeat });
const up = (el: HTMLElement, code: string) => fireEvent.keyUp(el, { code, key: code });

/** One rig frame with the current held keys. `snap` follows the clear epoch exactly as usePlayerRig does. */
function frame(state: { pos: { x: number; z: number }; velocity: { x: number; z: number }; epoch: number }) {
  const epoch = h.clearEpochRef?.current ?? 0;
  const r = stepPlayer({
    pos: state.pos,
    look: { yaw: 0, pitch: 0 },
    velocity: state.velocity,
    snap: epoch !== state.epoch,
    keys: h.heldKeysRef!.current as HeldKeys,
    mouseDelta: { x: 0, y: 0 },
    dt: 1 / 60,
    mode: 'active',
    colliders: COLLIDERS,
    bounds: ROOM.bounds,
  });
  return { pos: r.pos, velocity: r.velocity, epoch };
}

describe('closing a modal clears every held movement, look and jump key', () => {
  describe.each(MODALS)('%s', (_modal) => {
    it.each([
      ['key still held when the modal closes', false],
      ['key released while the modal was open (keyup reaches the world)', true],
    ])('%s: nothing is held and the player stays still after it closes', (_name, releasedWhileOpen) => {
      const s = setup();
      s.wrapper.focus();
      for (const code of HELD_CODES) down(s.wrapper, code);
      expect(held()).toEqual(['forward', 'jump', 'left', 'pitchUp', 'yawLeft']);

      // The player is walking at full speed when the modal opens.
      let st = { pos: { x: 0, z: 0.5 }, velocity: { x: 0, z: -WALK_SPEED }, epoch: h.clearEpochRef?.current ?? 0 };
      st = frame(st);

      s.openModal();
      expect(held()).toEqual([]);
      // Keys pressed or released while the modal is open reach no held state.
      down(s.wrapper, 'KeyW');
      if (releasedWhileOpen) for (const code of HELD_CODES) up(s.wrapper, code);
      expect(held()).toEqual([]);

      s.closeModal();
      expect(held()).toEqual([]);
      st = frame(st);
      expect(st.velocity).toEqual({ x: 0, z: 0 });

      // A still-pressed key keeps firing auto-repeat keydowns after the modal closes. They must not restart movement.
      if (!releasedWhileOpen) {
        for (const code of HELD_CODES) down(s.wrapper, code, true);
        expect(held()).toEqual([]);
      }
      const before = st.pos;
      for (let i = 0; i < 30; i++) st = frame(st);
      expect(held()).toEqual([]);
      expect(st.velocity).toEqual({ x: 0, z: 0 });
      expect(st.pos).toEqual(before);
    });

    it('a key pressed fresh after the modal closes works normally, and releases normally', () => {
      const s = setup();
      s.wrapper.focus();
      down(s.wrapper, 'KeyW');
      s.openModal();
      s.closeModal();
      expect(held()).toEqual([]);

      up(s.wrapper, 'KeyW'); // the physical release arrives late
      down(s.wrapper, 'KeyW'); // a genuinely new press
      expect(held()).toEqual(['forward']);
      down(s.wrapper, 'KeyW', true); // and its auto-repeat is a continuation of that press
      expect(held()).toEqual(['forward']);

      let st = { pos: { x: 0, z: 0.5 }, velocity: { x: 0, z: 0 }, epoch: h.clearEpochRef?.current ?? 0 };
      for (let i = 0; i < 10; i++) st = frame(st);
      expect(st.pos.z).toBeLessThan(0.5);
      expect(st.velocity.z).toBeLessThan(0);

      up(s.wrapper, 'KeyW');
      expect(held()).toEqual([]);
    });
  });

  it('window blur and pointer-lock loss also clear held keys, and repeats of the still-pressed key do not bring them back', () => {
    const s = setup();
    s.wrapper.focus();
    down(s.wrapper, 'KeyW');
    expect(held()).toEqual(['forward']);
    fireEvent(window, new Event('blur'));
    expect(held()).toEqual([]);
    down(s.wrapper, 'KeyW', true);
    expect(held()).toEqual([]);

    down(s.wrapper, 'KeyD');
    expect(held()).toEqual(['right']);
    fireEvent(document, new Event('pointerlockchange'));
    expect(held()).toEqual([]);
    down(s.wrapper, 'KeyD', true);
    expect(held()).toEqual([]);

    up(s.wrapper, 'KeyD');
    down(s.wrapper, 'KeyD');
    expect(held()).toEqual(['right']);
  });
});
