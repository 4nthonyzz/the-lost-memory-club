import { describe, expect, it } from 'vitest';
import { mixSeed, nextInt } from '../../shared/rng';
import type { HeldKeys } from './config';
import { releasedKeys } from './fighter';
import {
  CONTROL_ACTIONS,
  CONTROL_SOURCES,
  JOYSTICK_ZONES,
  createControlInput,
  joystickZoneToActions,
} from './controlInput';
import type { ControlAction, ControlSource } from './controlInput';

/** Counts false to true transitions of one action across consecutive snapshots (the engine edge rule). */
function countEdges(snapshots: readonly HeldKeys[], action: ControlAction): number {
  let prev = false;
  let edges = 0;
  for (const s of snapshots) {
    if (s[action] && !prev) edges += 1;
    prev = s[action];
  }
  return edges;
}

describe('createControlInput', () => {
  it('starts with every action false, in the engine HeldKeys shape', () => {
    const input = createControlInput();
    expect(input.snapshot()).toEqual(releasedKeys());
    expect(Object.values(input.pressed()).every((v) => v === false)).toBe(true);
    expect(Object.keys(input.snapshot()).sort()).toEqual([...CONTROL_ACTIONS].sort());
  });

  it('merges the sources by logical OR', () => {
    const input = createControlInput();
    input.setAction('keyboard', 'left', true);
    input.setAction('pointer', 'jump', true);
    expect(input.snapshot()).toEqual({ ...releasedKeys(), left: true, jump: true });
    input.setAction('pointer', 'left', true);
    expect(input.snapshot().left).toBe(true);
    expect(input.sourcesOf('left')).toEqual(['keyboard', 'pointer']);
    expect(input.sourcesOf('right')).toEqual([]);
  });

  it('keeps an action held while another source still holds it', () => {
    const input = createControlInput();
    input.setAction('keyboard', 'block', true);
    input.setAction('pointer', 'block', true);
    input.setAction('keyboard', 'block', false);
    expect(input.snapshot().block).toBe(true);
    expect(input.sourcesOf('block')).toEqual(['pointer']);
    input.setAction('pointer', 'block', false);
    expect(input.snapshot().block).toBe(false);
  });

  it('releaseSource clears one source only', () => {
    const input = createControlInput();
    input.setAction('keyboard', 'left', true);
    input.setAction('keyboard', 'quick', true);
    input.setAction('pointer', 'quick', true);
    input.setAction('pointer', 'right', true);
    input.releaseSource('pointer');
    expect(input.snapshot()).toEqual({ ...releasedKeys(), left: true, quick: true });
    input.releaseSource('keyboard');
    expect(input.snapshot()).toEqual(releasedKeys());
  });

  it('releaseAll leaves every action false', () => {
    const input = createControlInput();
    for (const source of CONTROL_SOURCES) for (const action of CONTROL_ACTIONS) input.setAction(source, action, true);
    expect(Object.values(input.snapshot()).every(Boolean)).toBe(true);
    input.releaseAll();
    expect(input.snapshot()).toEqual(releasedKeys());
    expect(Object.values(input.pressed()).every((v) => v === false)).toBe(true);
  });

  it('gives one engine edge when both sources press quick (no double edge)', () => {
    const input = createControlInput();
    const frames: HeldKeys[] = [input.snapshot()];
    input.setAction('keyboard', 'quick', true);
    frames.push(input.snapshot());
    input.setAction('pointer', 'quick', true);
    frames.push(input.snapshot());
    input.setAction('keyboard', 'quick', false);
    frames.push(input.snapshot());
    input.setAction('pointer', 'quick', false);
    frames.push(input.snapshot());
    expect(countEdges(frames, 'quick')).toBe(1);
  });

  it('gives a new edge only after the merged action was released', () => {
    const input = createControlInput();
    const frames: HeldKeys[] = [];
    input.setAction('pointer', 'heavy', true);
    frames.push(input.snapshot());
    input.setAction('pointer', 'heavy', false);
    frames.push(input.snapshot());
    input.setAction('keyboard', 'heavy', true);
    frames.push(input.snapshot());
    expect(countEdges(frames, 'heavy')).toBe(2);
  });

  it('supports hold-to-block from a pointer for as long as it is held', () => {
    const input = createControlInput();
    input.setAction('pointer', 'block', true);
    for (let i = 0; i < 5; i += 1) expect(input.snapshot().block).toBe(true);
    input.releaseSource('pointer');
    expect(input.snapshot().block).toBe(false);
  });

  it('returns a fresh snapshot object each call', () => {
    const input = createControlInput();
    const a = input.snapshot();
    a.left = true;
    expect(input.snapshot().left).toBe(false);
  });

  it('keeps the design aliases in step with the main methods', () => {
    const input = createControlInput();
    input.setSource('keyboard', 'right', true);
    expect(input.pressedState()).toEqual(input.pressed());
    expect(input.pressed().right).toBe(true);
  });

  it('ignores unknown sources and actions', () => {
    const input = createControlInput();
    input.setAction('gamepad' as ControlSource, 'left', true);
    input.setAction('keyboard', 'crouch' as ControlAction, true);
    input.releaseSource('gamepad' as ControlSource);
    expect(input.snapshot()).toEqual(releasedKeys());
  });
});

describe('joystickZoneToActions', () => {
  it('maps every zone, with up meaning jump', () => {
    expect(joystickZoneToActions('neutral')).toEqual([]);
    expect(joystickZoneToActions('left')).toEqual(['left']);
    expect(joystickZoneToActions('right')).toEqual(['right']);
    expect(joystickZoneToActions('up')).toEqual(['jump']);
    expect(joystickZoneToActions('up-left')).toEqual(['left', 'jump']);
    expect(joystickZoneToActions('up-right')).toEqual(['right', 'jump']);
  });

  it('holds left and jump together through the pointer source', () => {
    const input = createControlInput();
    for (const action of joystickZoneToActions('up-left')) input.setAction('pointer', action, true);
    expect(input.snapshot()).toEqual({ ...releasedKeys(), left: true, jump: true });
    input.releaseSource('pointer');
    expect(input.snapshot()).toEqual(releasedKeys());
  });

  it('never returns an action twice for a zone', () => {
    for (const zone of JOYSTICK_ZONES) {
      const actions = joystickZoneToActions(zone);
      expect(new Set(actions).size).toBe(actions.length);
    }
  });
});

describe('seeded properties', () => {
  const ITERATIONS = 100;
  const STEPS = 60;

  /** Property 68: edges seen by the engine equal false to true transitions of the OR of both sources. */
  it('Property 68: one engine edge per merged press of quick or heavy', () => {
    // **Validates: Requirements 21.35, 21.38, 21.39, 26.36**
    for (const action of ['quick', 'heavy'] as const) {
      for (let i = 0; i < ITERATIONS; i += 1) {
        let seed = mixSeed(0x68a1, i);
        const input = createControlInput();
        const model: Record<ControlSource, boolean> = { keyboard: false, pointer: false };
        const frames: HeldKeys[] = [];
        let expectedEdges = 0;
        let prevMerged = false;
        for (let t = 0; t < STEPS; t += 1) {
          const r = nextInt(seed, 2 * 2);
          seed = r.seed;
          const source: ControlSource = r.value < 2 ? 'keyboard' : 'pointer';
          const down = r.value % 2 === 0;
          model[source] = down;
          input.setAction(source, action, down);
          frames.push(input.snapshot());
          const merged = model.keyboard || model.pointer;
          if (merged && !prevMerged) expectedEdges += 1;
          prevMerged = merged;
          expect(frames[frames.length - 1]![action]).toBe(merged);
        }
        expect(countEdges(frames, action)).toBe(expectedEdges);
      }
    }
  });

  /** Property 69: after releaseAll, every action is false. */
  it('Property 69: releaseAll leaves no held action', () => {
    // **Validates: Requirements 21.37, 25.13**
    for (let i = 0; i < ITERATIONS; i += 1) {
      let seed = mixSeed(0x69b2, i);
      const input = createControlInput();
      for (let t = 0; t < STEPS; t += 1) {
        const a = nextInt(seed, CONTROL_ACTIONS.length);
        const s = nextInt(a.seed, 2);
        const d = nextInt(s.seed, 4);
        seed = d.seed;
        const source = CONTROL_SOURCES[s.value]!;
        const action = CONTROL_ACTIONS[a.value]!;
        if (d.value === 3) input.releaseSource(source);
        else input.setAction(source, action, d.value !== 0);
      }
      input.releaseAll();
      expect(input.snapshot()).toEqual(releasedKeys());
      expect(Object.values(input.pressed()).every((v) => v === false)).toBe(true);
    }
  });
});
