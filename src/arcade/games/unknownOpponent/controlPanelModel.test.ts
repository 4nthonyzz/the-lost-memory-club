/**
 * Control panel model tests (task 4.31): joystick zone math, zone to action changes, the zone shown for a pressed
 * state, button descriptions and pointer ownership. Pure functions only, no DOM.
 * Requirements: 21.30, 21.32, 21.34, 21.37.
 */
import { describe, expect, it } from 'vitest';
import { JOYSTICK_ZONES, joystickZoneToActions } from './controlInput';
import type { ControlAction, JoystickZone } from './controlInput';
import {
  JOYSTICK_DEAD_ZONE,
  PANEL_BUTTONS,
  createPointerOwnership,
  joystickActionChanges,
  joystickZoneFromOffset,
  joystickZoneFromPoint,
  zoneFromPressed,
} from './controlPanelModel';

const R = 50;

/** Offset of a tilt at `deg` degrees (0 right, 90 up) and `fraction` of the radius. */
function tilt(deg: number, fraction = 1): JoystickZone {
  const rad = (deg * Math.PI) / 180;
  return joystickZoneFromOffset(Math.cos(rad) * R * fraction, -Math.sin(rad) * R * fraction, R);
}

describe('joystickZoneFromOffset', () => {
  it('is neutral at the center and inside the dead zone', () => {
    expect(joystickZoneFromOffset(0, 0, R)).toBe('neutral');
    expect(joystickZoneFromOffset(R * JOYSTICK_DEAD_ZONE * 0.9, 0, R)).toBe('neutral');
    expect(tilt(0, 0.2)).toBe('neutral');
  });

  it('maps the eight compass directions to the five zones', () => {
    expect(tilt(0)).toBe('right');
    expect(tilt(90)).toBe('up');
    expect(tilt(180)).toBe('left');
    expect(tilt(45)).toBe('up-right');
    expect(tilt(135)).toBe('up-left');
    // Down has no action; down-left and down-right count as plain left and right.
    expect(tilt(270)).toBe('neutral');
    expect(tilt(225)).toBe('left');
    expect(tilt(315)).toBe('right');
  });

  it('keeps a wide up sector and a wide horizontal sector', () => {
    expect(tilt(75)).toBe('up');
    expect(tilt(105)).toBe('up');
    expect(tilt(10)).toBe('right');
    expect(tilt(170)).toBe('left');
    expect(tilt(30)).toBe('up-right');
    expect(tilt(150)).toBe('up-left');
  });

  it('gives the same zone for a tilt beyond the radius (a captured drag)', () => {
    expect(joystickZoneFromOffset(500, 0, R)).toBe('right');
    expect(joystickZoneFromOffset(-300, -300, R)).toBe('up-left');
  });

  it('treats invalid input as neutral', () => {
    expect(joystickZoneFromOffset(Number.NaN, 0, R)).toBe('neutral');
    expect(joystickZoneFromOffset(10, Number.POSITIVE_INFINITY, R)).toBe('neutral');
    expect(joystickZoneFromOffset(40, 0, 0)).toBe('neutral');
    expect(joystickZoneFromOffset(40, 0, -5)).toBe('neutral');
  });

  it('computes the zone of a client point over a rectangle', () => {
    const rect = { left: 100, top: 200, width: 100, height: 100 };
    expect(joystickZoneFromPoint(150, 250, rect)).toBe('neutral');
    expect(joystickZoneFromPoint(195, 250, rect)).toBe('right');
    expect(joystickZoneFromPoint(105, 250, rect)).toBe('left');
    expect(joystickZoneFromPoint(150, 205, rect)).toBe('up');
    expect(joystickZoneFromPoint(190, 210, rect)).toBe('up-right');
    expect(joystickZoneFromPoint(150, 295, rect)).toBe('neutral');
  });
});

describe('zone actions and changes', () => {
  it('maps every zone to the A, D and W actions', () => {
    const actions = (z: JoystickZone): string[] => [...joystickZoneToActions(z)].sort();
    expect(actions('neutral')).toEqual([]);
    expect(actions('left')).toEqual(['left']);
    expect(actions('right')).toEqual(['right']);
    expect(actions('up')).toEqual(['jump']);
    expect(actions('up-left')).toEqual(['jump', 'left']);
    expect(actions('up-right')).toEqual(['jump', 'right']);
  });

  it('gives no change between equal zones', () => {
    for (const z of JOYSTICK_ZONES) expect(joystickActionChanges(z, z)).toEqual([]);
  });

  it('releases before it presses, and keeps shared actions held', () => {
    expect(joystickActionChanges('left', 'right')).toEqual([
      { action: 'left', down: false },
      { action: 'right', down: true },
    ]);
    expect(joystickActionChanges('left', 'up-left')).toEqual([{ action: 'jump', down: true }]);
    expect(joystickActionChanges('up-right', 'neutral')).toEqual([
      { action: 'right', down: false },
      { action: 'jump', down: false },
    ]);
  });

  it('applying the changes of any zone path ends with exactly the actions of the last zone', () => {
    const held = new Set<ControlAction>();
    let prev: JoystickZone = 'neutral';
    const path: JoystickZone[] = ['left', 'up-left', 'up', 'up-right', 'right', 'neutral', 'up-right', 'left', 'neutral'];
    for (const next of path) {
      for (const c of joystickActionChanges(prev, next)) {
        if (c.down) held.add(c.action);
        else held.delete(c.action);
      }
      expect([...held].sort()).toEqual([...joystickZoneToActions(next)].sort());
      prev = next;
    }
    expect(held.size).toBe(0);
  });
});

describe('zoneFromPressed', () => {
  it('shows the joystick position that matches the held actions', () => {
    expect(zoneFromPressed({ left: false, right: false, jump: false })).toBe('neutral');
    expect(zoneFromPressed({ left: true, right: false, jump: false })).toBe('left');
    expect(zoneFromPressed({ left: false, right: true, jump: false })).toBe('right');
    expect(zoneFromPressed({ left: false, right: false, jump: true })).toBe('up');
    expect(zoneFromPressed({ left: true, right: false, jump: true })).toBe('up-left');
    expect(zoneFromPressed({ left: false, right: true, jump: true })).toBe('up-right');
  });

  it('cancels opposite horizontal directions', () => {
    expect(zoneFromPressed({ left: true, right: true, jump: false })).toBe('neutral');
    expect(zoneFromPressed({ left: true, right: true, jump: true })).toBe('up');
  });

  it('round-trips every zone through its actions', () => {
    for (const z of JOYSTICK_ZONES) {
      const a = new Set(joystickZoneToActions(z));
      expect(zoneFromPressed({ left: a.has('left'), right: a.has('right'), jump: a.has('jump') })).toBe(z);
    }
  });
});

describe('panel buttons', () => {
  it('describes QUICK J, HEAVY K and BLOCK L with distinct marker shapes and accessible names', () => {
    expect(PANEL_BUTTONS.map((b) => [b.action, b.key, b.name, b.marker])).toEqual([
      ['quick', 'J', 'QUICK', 'circle'],
      ['heavy', 'K', 'HEAVY', 'square'],
      ['block', 'L', 'BLOCK', 'shield'],
    ]);
    expect(PANEL_BUTTONS.map((b) => b.ariaLabel)).toEqual(['Quick attack (J, Z or 1)', 'Heavy attack (K, X or 2)', 'Block (L, C or 3)']);
    expect(new Set(PANEL_BUTTONS.map((b) => b.marker)).size).toBe(3);
  });
});

describe('pointer ownership', () => {
  it('lets only the owner release a control', () => {
    const own = createPointerOwnership();
    expect(own.claim('quick', 1)).toBe(true);
    expect(own.release('quick', 2)).toBe(false);
    expect(own.isOwner('quick', 1)).toBe(true);
    expect(own.release('quick', 1)).toBe(true);
    expect(own.held()).toEqual([]);
    expect(own.release('quick', 1)).toBe(false);
  });

  it('lets a new pointer take over a control whose release was lost', () => {
    const own = createPointerOwnership();
    own.claim('block', 7);
    expect(own.claim('block', 8)).toBe(false);
    expect(own.isOwner('block', 8)).toBe(true);
    expect(own.release('block', 7)).toBe(false);
    expect(own.release('block', 8)).toBe(true);
  });

  it('tracks controls independently and releases all of them', () => {
    const own = createPointerOwnership();
    own.claim('joystick', 1);
    own.claim('heavy', 2);
    own.claim('block', 3);
    expect([...own.held()].sort()).toEqual(['block', 'heavy', 'joystick']);
    expect([...own.releaseAll()].sort()).toEqual(['block', 'heavy', 'joystick']);
    expect(own.held()).toEqual([]);
  });
});
