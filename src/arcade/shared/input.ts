/**
 * Input capture: key-to-action routing, held-key set, and a thin listener wrapper.
 *
 * Keys are identified by KeyboardEvent.code. Bindings are injected, so this module has no
 * game-specific key table. Shell shortcuts (Escape, mute, volume, accessibility) are classified
 * BEFORE gameplay keys and are never forwarded as gameplay actions, in every engine state.
 * The module only classifies and routes; the caller acts on the result.
 *
 * No globals are read at import time. Browser targets are injected into createInputCapture.
 */

// ---------------------------------------------------------------------------
// Pure part
// ---------------------------------------------------------------------------

/** Immutable held-key state. `keys` is in press order and contains no duplicates. */
export interface HeldKeys {
  readonly keys: readonly string[];
}

export const EMPTY_HELD: HeldKeys = Object.freeze({ keys: Object.freeze([]) as readonly string[] });

/** Adds a key. A key that is already held (auto-repeat) returns the same state object. */
export function applyKeyDown(state: HeldKeys, key: string): HeldKeys {
  if (state.keys.includes(key)) {
    return state;
  }
  return { keys: [...state.keys, key] };
}

/** Removes a key. A key that was never held returns the same state object. */
export function applyKeyUp(state: HeldKeys, key: string): HeldKeys {
  if (!state.keys.includes(key)) {
    return state;
  }
  return { keys: state.keys.filter((k) => k !== key) };
}

/** Releases every key (blur, visibility change, dispose). */
export function clearHeld(state: HeldKeys): HeldKeys {
  return state.keys.length === 0 ? state : EMPTY_HELD;
}

export function isHeld(state: HeldKeys, key: string): boolean {
  return state.keys.includes(key);
}

/** Maps KeyboardEvent.code to an action. Own properties only. */
export type KeyBindingTable<A extends string> = Readonly<Record<string, A>>;

export interface InputBindings<G extends string = string, S extends string = string> {
  /** Shell and accessibility shortcuts. Checked first. */
  readonly shell: KeyBindingTable<S>;
  /** Gameplay keys for the active game. Checked second. */
  readonly game: KeyBindingTable<G>;
}

export type RoutedKey<G extends string, S extends string> =
  | { readonly kind: 'shell'; readonly action: S }
  | { readonly kind: 'game'; readonly action: G }
  | { readonly kind: 'unhandled' };

function lookup<A extends string>(table: KeyBindingTable<A>, code: string): A | undefined {
  return Object.prototype.hasOwnProperty.call(table, code) ? table[code] : undefined;
}

/** Shell shortcuts win over gameplay bindings, even when the same code is bound in both. */
export function routeKey<G extends string, S extends string>(
  bindings: InputBindings<G, S>,
  code: string,
): RoutedKey<G, S> {
  const shell = lookup(bindings.shell, code);
  if (shell !== undefined) {
    return { kind: 'shell', action: shell };
  }
  const game = lookup(bindings.game, code);
  if (game !== undefined) {
    return { kind: 'game', action: game };
  }
  return { kind: 'unhandled' };
}

// ---------------------------------------------------------------------------
// Listener wrapper
// ---------------------------------------------------------------------------

/** The subset of KeyboardEvent this module reads. */
export interface KeyEventLike {
  readonly code: string;
  readonly repeat?: boolean;
  readonly ctrlKey?: boolean;
  readonly altKey?: boolean;
  readonly metaKey?: boolean;
  preventDefault(): void;
}

export interface KeyTargetLike {
  addEventListener(type: 'keydown' | 'keyup', listener: (event: KeyEventLike) => void): void;
  removeEventListener(type: 'keydown' | 'keyup', listener: (event: KeyEventLike) => void): void;
}

/** Window-like (blur) or document-like (visibilitychange) target. */
export interface SignalTargetLike {
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

export interface InputInfo {
  readonly code: string;
  /** True for auto-repeat events or a keydown for a key that is already held. */
  readonly repeat: boolean;
}

export interface GameActionInfo extends InputInfo {
  readonly phase: 'down' | 'up';
}

export interface InputCaptureOptions<G extends string, S extends string> {
  /** Receives keydown and keyup. */
  readonly target: KeyTargetLike;
  /** Optional window-like target. Held keys are cleared on `blur`. */
  readonly windowTarget?: SignalTargetLike;
  /** Optional document-like target. Held keys are cleared on `visibilitychange`. */
  readonly documentTarget?: SignalTargetLike;
  readonly bindings: InputBindings<G, S>;
  /** Called for gameplay keys, on keydown (including repeats) and keyup. */
  readonly onAction?: (action: G, info: GameActionInfo) => void;
  /** Called for shell shortcuts on keydown only. Never forwarded to onAction. */
  readonly onShell?: (action: S, info: InputInfo) => void;
}

export interface InputCapture {
  /** Currently held gameplay keys (KeyboardEvent.code), in press order. */
  getHeld(): readonly string[];
  /** Removes every listener this capture added and clears held keys. Idempotent. */
  dispose(): void;
}

function hasBrowserModifier(event: KeyEventLike): boolean {
  return event.ctrlKey === true || event.altKey === true || event.metaKey === true;
}

/**
 * preventDefault is called only for bound keys (shell or gameplay) and never while Ctrl, Alt,
 * or Meta is held, so browser shortcuts keep working. Modifier combos are not routed at all.
 * Unbound keys are never touched. Editable targets are not special-cased: while the arcade
 * is open, gameplay keys are captured.
 */
export function createInputCapture<G extends string, S extends string>(
  options: InputCaptureOptions<G, S>,
): InputCapture {
  let held: HeldKeys = EMPTY_HELD;
  let disposed = false;

  const handleKeyDown = (event: KeyEventLike): void => {
    if (disposed || hasBrowserModifier(event)) {
      return;
    }
    const routed = routeKey(options.bindings, event.code);
    if (routed.kind === 'unhandled') {
      return;
    }
    event.preventDefault();
    if (routed.kind === 'shell') {
      options.onShell?.(routed.action, { code: event.code, repeat: event.repeat === true });
      return;
    }
    const repeat = event.repeat === true || isHeld(held, event.code);
    held = applyKeyDown(held, event.code);
    options.onAction?.(routed.action, { code: event.code, repeat, phase: 'down' });
  };

  const handleKeyUp = (event: KeyEventLike): void => {
    if (disposed) {
      return;
    }
    // Always release, even if a modifier is down now, so a key can never stay stuck.
    held = applyKeyUp(held, event.code);
    if (hasBrowserModifier(event)) {
      return;
    }
    const routed = routeKey(options.bindings, event.code);
    if (routed.kind === 'unhandled') {
      return;
    }
    event.preventDefault();
    if (routed.kind === 'game') {
      options.onAction?.(routed.action, { code: event.code, repeat: false, phase: 'up' });
    }
  };

  const handleFocusLoss = (): void => {
    if (disposed) {
      return;
    }
    held = clearHeld(held);
  };

  options.target.addEventListener('keydown', handleKeyDown);
  options.target.addEventListener('keyup', handleKeyUp);
  options.windowTarget?.addEventListener('blur', handleFocusLoss);
  options.documentTarget?.addEventListener('visibilitychange', handleFocusLoss);

  return {
    getHeld: () => held.keys,
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      options.target.removeEventListener('keydown', handleKeyDown);
      options.target.removeEventListener('keyup', handleKeyUp);
      options.windowTarget?.removeEventListener('blur', handleFocusLoss);
      options.documentTarget?.removeEventListener('visibilitychange', handleFocusLoss);
      held = clearHeld(held);
    },
  };
}
