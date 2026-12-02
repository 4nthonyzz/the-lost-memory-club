/**
 * UNKNOWN OPPONENT unified control input (Batch 08-B, task 4.25).
 *
 * Pure module: no DOM, no timers, no randomness, no storage. It merges the held actions of two sources
 * (keyboard and pointer) by logical OR and exposes the engine `HeldKeys` shape.
 *
 * EDGE RULE: the engine detects an Attack_Press (and the jump press) from the false to true transition of
 * consecutive `snapshot()` values (`prevQuick`, `prevHeavy`, `prevJump`). Because the snapshot is the OR of
 * both sources, a press from a second source while the first source already holds the same action does not
 * change the merged value, so it creates no new edge. Releasing one source while the other still holds the
 * action keeps it held. One merged press therefore gives exactly one engine edge.
 *
 * `releaseAll` clears both sources (pause, blur, hidden document, retry, exit).
 */

import type { HeldKeys } from './config';

export type ControlSource = 'keyboard' | 'pointer';
export type ControlAction = 'left' | 'right' | 'jump' | 'quick' | 'heavy' | 'block';

export const CONTROL_SOURCES: readonly ControlSource[] = Object.freeze(['keyboard', 'pointer'] as ControlSource[]);
export const CONTROL_ACTIONS: readonly ControlAction[] = Object.freeze([
  'left',
  'right',
  'jump',
  'quick',
  'heavy',
  'block',
] as ControlAction[]);

export interface ControlInput {
  /** Sets one action of one source. Unknown sources or actions are ignored. */
  setAction(source: ControlSource, action: ControlAction, down: boolean): void;
  /** Alias of `setAction` (name used in design.md). */
  setSource(source: ControlSource, action: ControlAction, down: boolean): void;
  /** Releases every action of one source. The other source is untouched. */
  releaseSource(source: ControlSource): void;
  /** Releases every action of every source. */
  releaseAll(): void;
  /** Merged held state in the engine `HeldKeys` shape (a new object on every call). */
  snapshot(): HeldKeys;
  /** Merged held state for the control panel (a new object on every call). */
  pressed(): Readonly<Record<ControlAction, boolean>>;
  /** Alias of `pressed` (name used in design.md). */
  pressedState(): Readonly<Record<ControlAction, boolean>>;
  /** The sources currently holding `action`, in `CONTROL_SOURCES` order. */
  sourcesOf(action: ControlAction): readonly ControlSource[];
}

function isSource(value: unknown): value is ControlSource {
  return value === 'keyboard' || value === 'pointer';
}

function isAction(value: unknown): value is ControlAction {
  return (
    value === 'left' ||
    value === 'right' ||
    value === 'jump' ||
    value === 'quick' ||
    value === 'heavy' ||
    value === 'block'
  );
}

export function createControlInput(): ControlInput {
  const held: Record<ControlSource, Set<ControlAction>> = {
    keyboard: new Set<ControlAction>(),
    pointer: new Set<ControlAction>(),
  };

  const isHeld = (action: ControlAction): boolean => held.keyboard.has(action) || held.pointer.has(action);

  function setAction(source: ControlSource, action: ControlAction, down: boolean): void {
    if (!isSource(source) || !isAction(action)) return;
    if (down) held[source].add(action);
    else held[source].delete(action);
  }

  function pressed(): Readonly<Record<ControlAction, boolean>> {
    return {
      left: isHeld('left'),
      right: isHeld('right'),
      jump: isHeld('jump'),
      quick: isHeld('quick'),
      heavy: isHeld('heavy'),
      block: isHeld('block'),
    };
  }

  return {
    setAction,
    setSource: setAction,
    releaseSource(source) {
      if (!isSource(source)) return;
      held[source].clear();
    },
    releaseAll() {
      held.keyboard.clear();
      held.pointer.clear();
    },
    snapshot(): HeldKeys {
      return {
        left: isHeld('left'),
        right: isHeld('right'),
        jump: isHeld('jump'),
        quick: isHeld('quick'),
        heavy: isHeld('heavy'),
        block: isHeld('block'),
      };
    },
    pressed,
    pressedState: pressed,
    sourcesOf(action) {
      if (!isAction(action)) return [];
      return CONTROL_SOURCES.filter((s) => held[s].has(action));
    },
  };
}

// ---------------------------------------------------------------------------
// Joystick zones (pointer panel model)
// ---------------------------------------------------------------------------

export type JoystickZone = 'neutral' | 'left' | 'right' | 'up' | 'up-left' | 'up-right';

export const JOYSTICK_ZONES: readonly JoystickZone[] = Object.freeze([
  'neutral',
  'left',
  'right',
  'up',
  'up-left',
  'up-right',
] as JoystickZone[]);

/** Movement and jump actions of a joystick zone ("up" means jump). Unknown zones give no action. */
export function joystickZoneToActions(zone: JoystickZone): readonly ControlAction[] {
  switch (zone) {
    case 'left':
      return ['left'];
    case 'right':
      return ['right'];
    case 'up':
      return ['jump'];
    case 'up-left':
      return ['left', 'jump'];
    case 'up-right':
      return ['right', 'jump'];
    default:
      return [];
  }
}
