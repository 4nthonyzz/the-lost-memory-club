/**
 * UNKNOWN OPPONENT control panel model (Batch 08-B, task 4.31).
 *
 * Pure module: no React, DOM, timers, randomness, or storage. It holds the math and the bookkeeping that the
 * `ControlPanel` view needs so that they can be tested without a DOM:
 * - joystick zone math (a pointer offset to one of neutral, left, right, up, up-left, up-right),
 * - the joystick zone shown for a pressed state (so keyboard presses move the joystick too),
 * - the action changes between two zones (releases first, then presses),
 * - the button descriptions (key label, name, marker shape and accessible name),
 * - pointer ownership per control (which pointer id currently holds a control).
 *
 * "Up" is the jump direction. Down has no action, so a pure downward tilt is neutral and a down-left or
 * down-right tilt counts as left or right. The panel only changes the pointer source of `controlInput.ts`.
 */

import type { ControlAction, JoystickZone } from './controlInput';
import { joystickZoneToActions } from './controlInput';

/** Fraction of the joystick radius inside which the stick counts as neutral. */
export const JOYSTICK_DEAD_ZONE = 0.3;

/** sin(22.5 degrees): an axis component above this share of the tilt counts as a direction. */
export const JOYSTICK_AXIS_THRESHOLD = Math.sin(Math.PI / 8);

/**
 * Zone for a pointer offset from the joystick center. `dx` grows to the right and `dy` grows downward
 * (screen coordinates). Non-finite values or a non-positive radius give neutral.
 */
export function joystickZoneFromOffset(
  dx: number,
  dy: number,
  radius: number,
  deadZone: number = JOYSTICK_DEAD_ZONE,
): JoystickZone {
  if (![dx, dy, radius, deadZone].every((v) => typeof v === 'number' && Number.isFinite(v))) return 'neutral';
  if (radius <= 0) return 'neutral';
  const dist = Math.hypot(dx, dy);
  if (dist === 0 || dist < Math.max(0, deadZone) * radius) return 'neutral';
  const nx = dx / dist;
  const up = -dy / dist;
  const horizontal = nx > JOYSTICK_AXIS_THRESHOLD ? 'right' : nx < -JOYSTICK_AXIS_THRESHOLD ? 'left' : null;
  const jump = up > JOYSTICK_AXIS_THRESHOLD;
  if (horizontal === null) return jump ? 'up' : 'neutral';
  if (!jump) return horizontal;
  return horizontal === 'left' ? 'up-left' : 'up-right';
}

export interface PanelRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Zone for a client point over the joystick base. The radius is half of the smaller side. */
export function joystickZoneFromPoint(clientX: number, clientY: number, rect: PanelRect): JoystickZone {
  const radius = Math.min(rect.width, rect.height) / 2;
  return joystickZoneFromOffset(clientX - (rect.left + rect.width / 2), clientY - (rect.top + rect.height / 2), radius);
}

/** Joystick zone that matches a pressed state. Left and right together cancel each other. */
export function zoneFromPressed(pressed: Readonly<Pick<Record<ControlAction, boolean>, 'left' | 'right' | 'jump'>>): JoystickZone {
  const horizontal = pressed.left && !pressed.right ? 'left' : pressed.right && !pressed.left ? 'right' : null;
  if (horizontal === null) return pressed.jump ? 'up' : 'neutral';
  if (!pressed.jump) return horizontal;
  return horizontal === 'left' ? 'up-left' : 'up-right';
}

export interface ActionChange {
  readonly action: ControlAction;
  readonly down: boolean;
}

/** Action changes from one zone to another: every release first, then every press. */
export function joystickActionChanges(prev: JoystickZone, next: JoystickZone): readonly ActionChange[] {
  const before = joystickZoneToActions(prev);
  const after = joystickZoneToActions(next);
  const changes: ActionChange[] = [];
  for (const action of before) if (!after.includes(action)) changes.push({ action, down: false });
  for (const action of after) if (!before.includes(action)) changes.push({ action, down: true });
  return changes;
}

/** Marker shapes. The shapes differ so the buttons do not rely on color alone. */
export type ButtonMarker = 'circle' | 'square' | 'shield';

export type PanelButtonAction = 'quick' | 'heavy' | 'block';

export interface PanelButton {
  readonly action: PanelButtonAction;
  /** Keyboard key shown on the button. */
  readonly key: 'J' | 'K' | 'L';
  readonly name: 'QUICK' | 'HEAVY' | 'BLOCK';
  readonly marker: ButtonMarker;
  readonly ariaLabel: string;
}

export const PANEL_BUTTONS: readonly PanelButton[] = Object.freeze([
  Object.freeze({ action: 'quick', key: 'J', name: 'QUICK', marker: 'circle', ariaLabel: 'Quick attack (J, Z or 1)' }),
  Object.freeze({ action: 'heavy', key: 'K', name: 'HEAVY', marker: 'square', ariaLabel: 'Heavy attack (K, X or 2)' }),
  Object.freeze({ action: 'block', key: 'L', name: 'BLOCK', marker: 'shield', ariaLabel: 'Block (L, C or 3)' }),
] as PanelButton[]);

/** Accessible name of the joystick. */
export const JOYSTICK_ARIA_LABEL = 'Joystick: A or left arrow left, D or right arrow right, W or up arrow jump';

/** Visible key labels around the joystick. */
export const JOYSTICK_KEY_LABELS: Readonly<Record<'up' | 'left' | 'right', string>> = Object.freeze({
  up: 'W',
  left: 'A',
  right: 'D',
});

export type PanelControlId = 'joystick' | PanelButtonAction;

/**
 * Which pointer currently holds each control. A new pointer taking a control replaces the old owner, so a
 * pointer whose release event was lost (for example after a window blur) can never keep a control locked.
 * Only the owner can release a control.
 */
export interface PointerOwnership {
  /** Gives the control to `pointerId` and returns true when it was free or held by the same pointer. */
  claim(control: PanelControlId, pointerId: number): boolean;
  /** Releases the control when `pointerId` is its owner. Returns true when it did. */
  release(control: PanelControlId, pointerId: number): boolean;
  isOwner(control: PanelControlId, pointerId: number): boolean;
  /** Releases every control and returns the ones that were held. */
  releaseAll(): readonly PanelControlId[];
  held(): readonly PanelControlId[];
}

export function createPointerOwnership(): PointerOwnership {
  const owners = new Map<PanelControlId, number>();
  return {
    claim(control, pointerId) {
      const previous = owners.get(control);
      owners.set(control, pointerId);
      return previous === undefined || previous === pointerId;
    },
    release(control, pointerId) {
      if (owners.get(control) !== pointerId) return false;
      owners.delete(control);
      return true;
    },
    isOwner: (control, pointerId) => owners.get(control) === pointerId,
    releaseAll() {
      const held = [...owners.keys()];
      owners.clear();
      return held;
    },
    held: () => [...owners.keys()],
  };
}
