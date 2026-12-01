// Input mode state machine (prop absent and supplied inputEnabled).
// Pure reducer: effects are returned as data and performed by the controller.
// No timers, no React/three/DOM imports.
import type { FriendId, PropInteractableId } from '../worldTypes';
import type { KeyRole } from './inputState';

export type InputMode = 'capturePending' | 'active' | 'inspecting';

export interface ModeState {
  mode: InputMode;
  pointerLocked: boolean;
  /** True after a lock denial or an unsupported pointer lock API. */
  keyboardLookHint: boolean;
  /** undefined = prop absent; otherwise the supplied value. */
  inputEnabled: boolean | undefined;
  /** True while E is physically held after a press that was consumed. */
  eRepeatGuard: boolean;
  /**
   * True while F is physically held after a press that was consumed. Entirely independent of
   * eRepeatGuard: F is a dedicated pickup key (task 40.2) that never shares state with E, a card or a
   * Station, so the two keys can never interfere with each other.
   */
  fRepeatGuard: boolean;
}

export type ModeEvent =
  | { type: 'CANVAS_CLICK' }
  | { type: 'LOCK_ACQUIRED' }
  | { type: 'LOCK_LOST' }
  | { type: 'LOCK_DENIED' }
  | { type: 'LOCK_UNSUPPORTED' }
  | {
      type: 'KEY_DOWN';
      role: KeyRole | null;
      code: string;
      repeat: boolean;
      accepted: boolean;
      hasTarget: boolean;
      /** Kind of the current target. Omitted behaves as 'station' when hasTarget is true. */
      targetKind?: 'station' | 'prop' | 'friend' | null;
      /** Id of the targeted prop when 	argetKind is 'prop'. */
      targetPropId?: PropInteractableId | null;
      /** Id of the targeted friend when targetKind is 'friend'. E on a friend without an id does nothing. */
      targetFriendId?: FriendId | null;
      /** True while an Archive Document Card is open. E with no target then closes it; 1 and 2 switch its page (or select tracks 1 and 2 on the turntable card); 3, 4 and 5 select tracks. Omitted means false. */
      cardOpen?: boolean;
      /**
       * True when the current target is a collectible prop (a tape, a token or the FOR J. box). F only
       * ever acts when this is true for a prop target; every other prop (a lamp, a manual, nothing) leaves
       * F inert. E, conversely, is inert on a collectible prop: it never picks one up (task 43).
       */
      targetIsCollectible?: boolean;
      /**
       * True when the current target is the VHS Station (the CRT television / VCR shelf). F opens it, the
       * same as E opens every other Station. E also opens it (premerge-polish 5.6); the two keys use
       * independent repeat guards. Collecting tapes, tokens and the FOR J. box stays F-only.
       */
      targetIsVhsStation?: boolean;
    }
  | { type: 'KEY_UP'; role: KeyRole | null }
  | { type: 'EXTERNAL_ENABLED'; value: boolean }
  | { type: 'WINDOW_BLUR_OR_HIDDEN' };

export type ModeEffect =
  | { type: 'CALL_ON_INSPECT' }
  | { type: 'PROP_INTERACT'; id: PropInteractableId }
  | { type: 'FRIEND_INTERACT'; id: FriendId }
  | { type: 'COLLECT_NEARBY'; id: PropInteractableId }
  | { type: 'CLOSE_CARD' }
  | { type: 'CARD_PAGE'; page: 1 | 2 }
  | { type: 'CARD_TRACK'; index: 2 | 3 | 4 }
  | { type: 'RELEASE_POINTER_LOCK' }
  | { type: 'REQUEST_POINTER_LOCK' }
  | { type: 'CLEAR_INPUT' }
  | { type: 'FOCUS_CANVAS' };

export interface ModeResult {
  state: ModeState;
  effects: ModeEffect[];
}

/** Mount state: capturePending (inspecting when the supplied prop is false), no effects. */
export function initialModeState(inputEnabled?: boolean): ModeState {
  return {
    mode: inputEnabled === false ? 'inspecting' : 'capturePending',
    pointerLocked: false,
    keyboardLookHint: false,
    inputEnabled,
    eRepeatGuard: false,
    fRepeatGuard: false,
  };
}

const none = (state: ModeState): ModeResult => ({ state, effects: [] });

export function reduceMode(s: ModeState, e: ModeEvent): ModeResult {
  switch (e.type) {
    case 'CANVAS_CLICK':
      if (s.mode === 'inspecting' && s.inputEnabled === false) return none(s);
      if (s.mode === 'inspecting') return resume(s, false);
      if (s.mode === 'capturePending') {
        return {
          state: s,
          effects: [{ type: 'FOCUS_CANVAS' }, { type: 'REQUEST_POINTER_LOCK' }],
        };
      }
      return none(s);

    case 'LOCK_ACQUIRED':
      if (s.mode !== 'capturePending') return none(s);
      return none({ ...s, mode: 'active', pointerLocked: true, keyboardLookHint: false });

    case 'LOCK_LOST':
      if (s.mode === 'inspecting') return none(s);
      // The matching KEY_UP for E or F can be lost along with the lock (e.g. the browser's own Esc).
      // Releasing both repeat guards here keeps a fast prop interaction from leaving a key "stuck down".
      return none({ ...s, mode: 'capturePending', pointerLocked: false, eRepeatGuard: false, fRepeatGuard: false });

    case 'LOCK_DENIED':
    case 'LOCK_UNSUPPORTED':
      if (s.mode === 'inspecting') return none(s);
      return none({ ...s, keyboardLookHint: true });

    case 'KEY_UP':
      if (e.role === 'interact' && s.eRepeatGuard) {
        return none({ ...s, eRepeatGuard: false });
      }
      if (e.role === 'collect' && s.fRepeatGuard) {
        return none({ ...s, fRepeatGuard: false });
      }
      return none(s);

    case 'EXTERNAL_ENABLED':
      return externalEnabled(s, e.value);

    case 'WINDOW_BLUR_OR_HIDDEN':
      // A blur or a hidden tab can swallow the matching KEY_UP for E or F (focus moved to an overlay
      // button, or the pointer lock was lost mid-interaction). Clearing both repeat guards here too means
      // a chained pickup -> drawer -> tape -> VCR sequence never leaves a key "stuck down" after an interruption.
      return { state: { ...s, eRepeatGuard: false, fRepeatGuard: false }, effects: [{ type: 'CLEAR_INPUT' }] };

    case 'KEY_DOWN':
      return keyDown(s, e);
  }
}

function externalEnabled(s: ModeState, value: boolean): ModeResult {
  if (s.inputEnabled === value) return none(s);
  const first = s.inputEnabled === undefined;
  if (!value) {
    // The App opened a modal (tape shelf, VCR, arcade cabinets...) right after a prop interaction. The
    // guard is released here too, so a chained pickup -> open panel -> close panel sequence never leaves
    // a stale eRepeatGuard from the interaction that opened the panel.
    return {
      state: { ...s, inputEnabled: false, mode: 'inspecting', pointerLocked: false, eRepeatGuard: false, fRepeatGuard: false },
      effects: [{ type: 'RELEASE_POINTER_LOCK' }, { type: 'CLEAR_INPUT' }],
    };
  }
  // value true: first supplied value changes nothing else; false -> true needs a later gesture.
  if (first) return none({ ...s, inputEnabled: true });
  // The App just closed its modal: WASD, look, E and F must respond immediately, never still guarded by
  // the key press that opened it.
  return {
    state: { ...s, inputEnabled: true, mode: 'capturePending', pointerLocked: false, eRepeatGuard: false, fRepeatGuard: false },
    effects: [{ type: 'CLEAR_INPUT' }, { type: 'FOCUS_CANVAS' }],
  };
}

function resume(s: ModeState, byE: boolean): ModeResult {
  return {
    state: { ...s, mode: 'capturePending', pointerLocked: false, eRepeatGuard: byE },
    effects: [{ type: 'CLEAR_INPUT' }, { type: 'FOCUS_CANVAS' }],
  };
}

function keyDown(s: ModeState, e: Extract<ModeEvent, { type: 'KEY_DOWN' }>): ModeResult {
  if (!e.accepted || e.repeat) return none(s);

  // Keys 1 and 2 switch the page of an open card. No mode change, no pointer-lock release, no input clear.
  if (e.role === 'page1' || e.role === 'page2') {
    if (s.mode === 'inspecting' || !e.cardOpen) return none(s);
    return { state: s, effects: [{ type: 'CARD_PAGE', page: e.role === 'page1' ? 1 : 2 }] };
  }

  // Keys 3, 4 and 5 select turntable tracks 2..4 while a card is open. The world ignores them unless the open card is the turntable.
  if (e.role === 'track3' || e.role === 'track4' || e.role === 'track5') {
    if (s.mode === 'inspecting' || !e.cardOpen) return none(s);
    const index = e.role === 'track3' ? 2 : e.role === 'track4' ? 3 : 4;
    return { state: s, effects: [{ type: 'CARD_TRACK', index }] };
  }

  const isEnter = e.code === 'Enter';
  const isE = e.code === 'KeyE' || e.role === 'interact';
  const isF = e.code === 'KeyF' || e.role === 'collect';

  if (s.mode === 'inspecting') {
    if (s.inputEnabled === false) return none(s);
    if (isEnter || isE) return resume(s, isE);
    return none(s);
  }

  // F is a dedicated pickup / VHS key (task 40.2, extended by task 43): it only ever acts on a collectible
  // target (a tape, a token or the FOR J. box) or on the VHS Station, bypasses eRepeatGuard entirely (it
  // has its own fRepeatGuard), and is inert while any other Station or a non-collectible prop is targeted,
  // or while nothing is. It works in every mode except 'inspecting' (a modal, including an open Archive
  // Document Card, is "on top" and already handled above).
  if (isF) {
    if (s.fRepeatGuard) return none(s);
    if (e.hasTarget && e.targetKind === 'prop' && e.targetIsCollectible && e.targetPropId) {
      return {
        state: { ...s, fRepeatGuard: true },
        effects: [{ type: 'COLLECT_NEARBY', id: e.targetPropId }],
      };
    }
    if (e.hasTarget && e.targetIsVhsStation) {
      // Opening the VHS Station behaves exactly as E opening any other Station: never suspend, the
      // Station alone decides suspension.
      const mode = s.inputEnabled === undefined ? 'inspecting' : 'capturePending';
      return {
        state: { ...s, mode, pointerLocked: false, fRepeatGuard: true },
        effects: [
          { type: 'CALL_ON_INSPECT' },
          { type: 'RELEASE_POINTER_LOCK' },
          { type: 'CLEAR_INPUT' },
        ],
      };
    }
    return none(s);
  }

  if (isE) {
    if (s.eRepeatGuard) return none(s);
    // A rescued-friend figure (friend-dialogue 1.1): E posts the friend's line through the world message
    // channel. No inspect, no pointer-lock release, no input clear, no mode change, no hand gesture.
    // The repeat guard keeps it to one line per physical press; F stays inert (see above).
    if (e.hasTarget && e.targetKind === 'friend') {
      if (!e.targetFriendId) return none(s);
      return { state: { ...s, eRepeatGuard: true }, effects: [{ type: 'FRIEND_INTERACT', id: e.targetFriendId }] };
    }
    if (e.hasTarget && e.targetKind === 'prop') {
      // A collectible prop (a tape, a token or the FOR J. box) is F-only (task 43): E is inert on it,
      // consuming the press without an effect, never falling through to the capture-overlay gesture below.
      if (e.targetIsCollectible) return none(s);
      // Every other world-local prop: handled inside the world. No inspect, no pointer-lock release, no
      // input clear, no mode change. The repeat guard keeps it to one action per key press.
      if (!e.targetPropId) return none(s);
      return {
        state: { ...s, eRepeatGuard: true },
        effects: [{ type: 'PROP_INTERACT', id: e.targetPropId }],
      };
    }
    if (!e.hasTarget && e.cardOpen) {
      // E on nothing while a card is open closes it. One action per press (repeat guard).
      return { state: { ...s, eRepeatGuard: true }, effects: [{ type: 'CLOSE_CARD' }] };
    }
    if (e.hasTarget) {
      // Omitted targetKind behaves as 'station'. Every Station, including the VHS Station (E and F both
      // open it, premerge-polish 5.6): never suspend; the Station alone decides suspension.
      const mode = s.inputEnabled === undefined ? 'inspecting' : 'capturePending';
      return {
        state: { ...s, mode, pointerLocked: false, eRepeatGuard: true },
        effects: [
          { type: 'CALL_ON_INSPECT' },
          { type: 'RELEASE_POINTER_LOCK' },
          { type: 'CLEAR_INPUT' },
        ],
      };
    }
  }

  // Key activation of the capture overlay (valid user gesture).
  if ((isEnter || isE) && s.mode === 'capturePending') {
    return {
      state: s,
      effects: [{ type: 'FOCUS_CANVAS' }, { type: 'REQUEST_POINTER_LOCK' }],
    };
  }

  return none(s);
}
