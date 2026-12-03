/**
 * DEAD FREQUENCY keyboard input tests (arcade-input-and-frame-pacing, task 4.6; Requirements 4.1 to 4.13, 5.1, 5.3).
 *
 * Controller tests drive `createDeadFrequencyController` with fake targets and a fake clock (no React, no DOM, no
 * node:* modules). Focused-knob tests use the pure `knobKeyDelta` and `containerHandlesKey` plus a source-text check of
 * `TuningKnob.handleKeyDown`. The tuning-phase rule was verified by reading `engine.ts` (`tune` returns the state
 * unchanged unless `phase === 'tuning'`, and `step` ignores every input except `start` while the session is `ready`)
 * and is also tested directly here.
 *
 * Known limit: the controller routes by `KeyboardEvent.code` only (`createInputCapture`), so a typed character
 * (`key`) never changes what a physical key does. The tests dispatch each key with several `key` values to prove that.
 */
import { describe, expect, it } from 'vitest';
import { createFakeClock } from '../../shared/clock';
import type { KeyEventLike, KeyTargetLike, SignalTargetLike } from '../../shared/input';
import { DEFAULT_DEAD_FREQUENCY_CONFIG as CFG, INCOMPLETE_HINT, type DeadFrequencyState } from './config';
import {
  DF_KEY_BINDINGS,
  createDeadFrequencyController,
  type DeadFrequencyController,
} from './deadFrequencyController';
import { DF_UI_TEXT } from './dfText';
import viewSource from './DeadFrequencyView.tsx?raw';
import { init, step } from './engine';
import { containerHandlesKey, KNOB_OWNED_KEYS } from './keyRouting';
import { knobKeyDelta } from './knobModel';
import { DF_PRESENTATION_CONFIG } from './presentationConfig';
import knobSource from './TuningKnob.tsx?raw';

// ---------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------

interface TestKeyEvent extends KeyEventLike {
  readonly key: string;
  prevented: number;
}

interface KeyOptions {
  key?: string;
  repeat?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
}

function keyEvent(code: string, options: KeyOptions = {}): TestKeyEvent {
  const event: TestKeyEvent = {
    code,
    key: options.key ?? '',
    repeat: options.repeat ?? false,
    ctrlKey: options.ctrlKey ?? false,
    altKey: options.altKey ?? false,
    metaKey: options.metaKey ?? false,
    prevented: 0,
    preventDefault() {
      event.prevented += 1;
    },
  };
  return event;
}

function createKeyTarget() {
  const listeners = { keydown: new Set<(e: KeyEventLike) => void>(), keyup: new Set<(e: KeyEventLike) => void>() };
  const target: KeyTargetLike & { fire(type: 'keydown' | 'keyup', event: KeyEventLike): void } = {
    addEventListener(type, listener) {
      listeners[type].add(listener);
    },
    removeEventListener(type, listener) {
      listeners[type].delete(listener);
    },
    fire(type, event) {
      for (const listener of [...listeners[type]]) listener(event);
    },
  };
  return target;
}

function createSignalTarget() {
  const listeners = new Map<string, Set<() => void>>();
  const target: SignalTargetLike & { visibilityState: string; fire(type: string): void } = {
    visibilityState: 'visible',
    addEventListener(type, listener) {
      let set = listeners.get(type);
      if (set === undefined) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(listener);
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
    },
    fire(type) {
      for (const listener of [...(listeners.get(type) ?? [])]) listener();
    },
  };
  return target;
}

/** The legacy immediate flow: no incoming gate, so keys reach the engine right after `start()`. */
const INSTANT = {
  ...DF_PRESENTATION_CONFIG,
  narrative: { ...DF_PRESENTATION_CONFIG.narrative, incomingMs: 0, prepareMs: 0, reactionMs: 0 },
};

function playing(overrides: Partial<DeadFrequencyState> = {}): DeadFrequencyState {
  return { ...init(1), session: 'playing', tuner: 50, ...overrides };
}

function harness(initialState: DeadFrequencyState) {
  const keys = createKeyTarget();
  const win = createSignalTarget();
  const doc = createSignalTarget();
  const controller: DeadFrequencyController = createDeadFrequencyController({
    keyTarget: keys,
    windowTarget: win,
    documentTarget: doc,
    clock: createFakeClock(0),
    requestFrame: () => 1,
    cancelFrame: () => undefined,
    presentation: INSTANT,
    seed: 1,
    initialState,
    onStart: () => undefined,
    onWin: () => undefined,
  });
  controller.start();
  const h = {
    controller,
    keys,
    win,
    doc,
    down(code: string, options: KeyOptions = {}): TestKeyEvent {
      const event = keyEvent(code, options);
      keys.fire('keydown', event);
      return event;
    },
    up(code: string): void {
      keys.fire('keyup', keyEvent(code));
    },
    /** keydown then keyup. */
    press(code: string, options: KeyOptions = {}): TestKeyEvent {
      const event = h.down(code, options);
      h.up(code);
      return event;
    },
    tuner(): number {
      return controller.getState().tuner;
    },
  };
  return h;
}

// ---------------------------------------------------------------------------
// Controller
// ---------------------------------------------------------------------------

/** [code, expected tuner delta without Shift]. */
const TUNING_KEYS: readonly (readonly [string, number])[] = [
  ['ArrowLeft', -1],
  ['KeyA', -1],
  ['ArrowRight', 1],
  ['KeyD', 1],
  ['ArrowUp', 1],
  ['KeyW', 1],
  ['ArrowDown', -1],
  ['KeyS', -1],
];
const FINE_CODES = ['ArrowUp', 'KeyW', 'ArrowDown', 'KeyS'];
const TYPED_KEYS = ['', 'a', 'A', 'w', 'W', 's', 'S', 'd', 'D', 'Unidentified'];

describe('Dead Frequency controller tuning keys (4.1 to 4.3, 4.6 to 4.10)', () => {
  it('uses the documented steps from the config', () => {
    expect([CFG.tuningStep, CFG.tuningLargeStep]).toEqual([1, 10]);
  });

  it('moves the tuner by one step for A/D/W/S and the arrows, whatever the typed key is', () => {
    for (const [code, delta] of TUNING_KEYS) {
      for (const key of TYPED_KEYS) {
        const h = harness(playing());
        h.press(code, { key });
        expect(h.tuner(), `${code} with key "${key}"`).toBe(50 + delta);
        h.controller.dispose();
      }
    }
  });

  it('A/D and Left/Right use tuningLargeStep while either Shift is held', () => {
    for (const shift of ['ShiftLeft', 'ShiftRight']) {
      for (const [code, delta] of [
        ['KeyA', -10],
        ['ArrowLeft', -10],
        ['KeyD', 10],
        ['ArrowRight', 10],
      ] as const) {
        const h = harness(playing());
        h.down(shift);
        h.press(code);
        expect(h.tuner(), `${shift}+${code}`).toBe(50 + delta);
        h.up(shift);
        h.press(code);
        expect(h.tuner(), `${code} after Shift released`).toBe(50 + delta + delta / 10);
        h.controller.dispose();
      }
    }
  });

  it('W/S and Up/Down move exactly one unit and ignore Shift', () => {
    for (const code of FINE_CODES) {
      const sign = code === 'KeyW' || code === 'ArrowUp' ? 1 : -1;
      const h = harness(playing());
      h.down('ShiftLeft');
      h.press(code);
      expect(h.tuner(), `Shift+${code}`).toBe(50 + sign);
      h.up('ShiftLeft');
      h.controller.dispose();
    }
  });

  it('clamps the tuner to 0..100', () => {
    const low = harness(playing({ tuner: 0 }));
    for (const code of ['KeyA', 'ArrowLeft', 'KeyS', 'ArrowDown']) low.press(code);
    expect(low.tuner()).toBe(0);
    low.down('ShiftLeft');
    low.press('KeyA');
    expect(low.tuner()).toBe(0);

    const high = harness(playing({ tuner: 100 }));
    for (const code of ['KeyD', 'ArrowRight', 'KeyW', 'ArrowUp']) high.press(code);
    expect(high.tuner()).toBe(100);

    const nearTop = harness(playing({ tuner: 95 }));
    nearTop.down('ShiftLeft');
    nearTop.press('KeyD');
    expect(nearTop.tuner()).toBe(100);
    const nearBottom = harness(playing({ tuner: 3 }));
    nearBottom.down('ShiftLeft');
    nearBottom.press('ArrowLeft');
    expect(nearBottom.tuner()).toBe(0);
  });

  it('applies a further step for every auto-repeat keydown of a tuning key', () => {
    for (const [code, delta] of TUNING_KEYS) {
      const h = harness(playing());
      h.down(code);
      h.down(code, { repeat: true });
      h.down(code, { repeat: true });
      expect(h.tuner(), code).toBe(50 + 3 * delta);
      // A second keydown without a keyup counts as a repeat too.
      h.down(code);
      expect(h.tuner(), `${code} held`).toBe(50 + 4 * delta);
      h.up(code);
    }
  });

  it('ignores tuning keys outside the tuning phase and before the run starts', () => {
    const states: DeadFrequencyState[] = [
      init(1),
      playing({ phase: 'answering' }),
      playing({ phase: 'listening' }),
      playing({ phase: 'roundComplete', dialogue: { round: 1, elapsedMs: 0 } }),
    ];
    for (const state of states) {
      const h = harness(state);
      const before = h.tuner();
      for (const [code] of TUNING_KEYS) h.press(code);
      h.down('ShiftLeft');
      h.press('KeyD');
      expect(h.tuner(), `${state.session}/${state.phase}`).toBe(before);
      h.controller.dispose();
    }
  });

  it('ignores tuning keys while paused and works again after the resume', () => {
    const blurred = harness(playing());
    blurred.win.fire('blur');
    for (const [code] of TUNING_KEYS) blurred.press(code);
    expect(blurred.tuner()).toBe(50);
    blurred.win.fire('focus');
    blurred.press('KeyD');
    expect(blurred.tuner()).toBe(51);

    const hidden = harness(playing());
    hidden.doc.visibilityState = 'hidden';
    hidden.doc.fire('visibilitychange');
    hidden.press('KeyW');
    expect(hidden.tuner()).toBe(50);
    hidden.doc.visibilityState = 'visible';
    hidden.doc.fire('visibilitychange');
    hidden.press('KeyW');
    expect(hidden.tuner()).toBe(51);

    const focusOut = harness(playing());
    focusOut.controller.setFocusOut(true);
    focusOut.press('KeyS');
    expect(focusOut.tuner()).toBe(50);
  });

  it('drops a Shift held before a pause, so the first step after the resume is small', () => {
    const h = harness(playing());
    h.down('ShiftLeft');
    h.win.fire('blur');
    h.win.fire('focus');
    h.press('KeyD');
    expect(h.tuner()).toBe(51);
  });

  it('calls preventDefault for handled Nav_Keys, and not with Ctrl, Alt or Meta', () => {
    for (const [code] of TUNING_KEYS) {
      const h = harness(playing());
      expect(h.press(code).prevented, code).toBeGreaterThan(0);
      h.controller.dispose();
    }
    for (const modifier of ['ctrlKey', 'altKey', 'metaKey'] as const) {
      const h = harness(playing());
      const event = h.press('KeyD', { [modifier]: true });
      expect(event.prevented, modifier).toBe(0);
      expect(h.tuner(), modifier).toBe(50);
      h.controller.dispose();
    }
  });

  it('does not consume Escape and does not bind it', () => {
    const h = harness(playing());
    const event = h.press('Escape', { key: 'Escape' });
    expect(event.prevented).toBe(0);
    expect(Object.prototype.hasOwnProperty.call(DF_KEY_BINDINGS, 'Escape')).toBe(false);
    expect(h.controller.getState()).toEqual(playing());
  });
});

describe('Dead Frequency engine tuning-phase rule (4.7)', () => {
  it('applies tune only in the tuning phase of a playing session', () => {
    const tuned = step(playing(), { kind: 'tune', delta: 1 });
    expect(tuned.tuner).toBe(51);
    for (const phase of ['stabilized', 'listening', 'answering', 'interference', 'roundComplete'] as const) {
      const state = playing({ phase });
      expect(step(state, { kind: 'tune', delta: 1 }), phase).toBe(state);
    }
    const ready = init(1);
    expect(step(ready, { kind: 'tune', delta: 1 })).toBe(ready);
  });
});

describe('Dead Frequency unchanged bindings (4.8)', () => {
  it('keeps the other key codes bound to the same actions', () => {
    expect({ ...DF_KEY_BINDINGS }).toEqual({
      ArrowLeft: 'tuneDown',
      ArrowRight: 'tuneUp',
      KeyA: 'tuneDown',
      KeyD: 'tuneUp',
      ArrowUp: 'tuneFineUp',
      KeyW: 'tuneFineUp',
      ArrowDown: 'tuneFineDown',
      KeyS: 'tuneFineDown',
      Digit1: 'heartbeat',
      Numpad1: 'heartbeat',
      Digit2: 'bell',
      Numpad2: 'bell',
      Digit3: 'beep',
      Numpad3: 'beep',
      Digit4: 'melody',
      Numpad4: 'melody',
      Backspace: 'undo',
      KeyC: 'clear',
      KeyR: 'replay',
      Enter: 'enter',
      NumpadEnter: 'enter',
      Space: 'space',
      ShiftLeft: 'shift',
      ShiftRight: 'shift',
    });
  });

  it('does not bind PageUp or PageDown in the controller (the focused knob owns them)', () => {
    const h = harness(playing());
    expect(h.press('PageUp').prevented).toBe(0);
    expect(h.press('PageDown').prevented).toBe(0);
    expect(h.tuner()).toBe(50);
  });

  it('enters tones from Digit and Numpad 1-4 and edits with Backspace and C', () => {
    // Round 5 accepts six tones, so four entries fit (round 1 accepts only one).
    const h = harness(playing({ phase: 'answering', round: 5, buffer: [] }));
    h.press('Digit1');
    h.press('Numpad2');
    h.press('Digit3');
    h.press('Numpad4');
    expect(h.controller.getState().buffer).toEqual(['heartbeat', 'bell', 'beep', 'melody']);
    h.press('Backspace');
    expect(h.controller.getState().buffer).toEqual(['heartbeat', 'bell', 'beep']);
    h.press('KeyC');
    expect(h.controller.getState().buffer).toEqual([]);
    // Auto-repeat of a tone key is still ignored.
    h.down('Digit1');
    h.down('Digit1', { repeat: true });
    h.up('Digit1');
    expect(h.controller.getState().buffer).toEqual(['heartbeat']);
  });

  it('keeps R as replay and Enter with an empty answer as a rejected confirm', () => {
    const h = harness(playing({ phase: 'answering', buffer: [] }));
    h.press('Enter');
    expect(h.controller.getState().hint).toBe(INCOMPLETE_HINT);
    h.press('KeyR');
    expect(h.controller.getState().phase).toBe('listening');
  });

  it('keeps Enter as start on the ready screen and Enter or Space as advance after the dialogue minimum', () => {
    const ready = harness(init(1));
    ready.press('Enter');
    expect(ready.controller.getState().session).toBe('playing');

    for (const code of ['Enter', 'NumpadEnter', 'Space']) {
      const h = harness(
        playing({ phase: 'roundComplete', dialogue: { round: 1, elapsedMs: CFG.dialogueMinMs }, round: 1 }),
      );
      h.press(code);
      expect(h.controller.getState().phase, code).toBe('tuning');
      expect(h.controller.getState().round, code).toBe(2);
      h.controller.dispose();
    }
  });
});

// ---------------------------------------------------------------------------
// Focused knob
// ---------------------------------------------------------------------------

describe('Dead Frequency focused knob keys (4.4, 4.5)', () => {
  const event = (code: string, shiftKey: boolean, key = '') => ({ code, key, shiftKey });

  it('returns exactly one fine step for W, S, ArrowUp and ArrowDown, with or without Shift', () => {
    for (const [code, delta] of [
      ['KeyW', 1],
      ['ArrowUp', 1],
      ['KeyS', -1],
      ['ArrowDown', -1],
    ] as const) {
      for (const shift of [false, true]) {
        expect(knobKeyDelta(50, event(code, shift)), `${code} shift=${shift}`).toBe(delta);
      }
    }
  });

  it('returns one step for A, D, Left and Right, and the coarse step with Shift', () => {
    for (const [code, sign] of [
      ['KeyA', -1],
      ['ArrowLeft', -1],
      ['KeyD', 1],
      ['ArrowRight', 1],
    ] as const) {
      expect(knobKeyDelta(50, event(code, false))).toBe(sign * DF_PRESENTATION_CONFIG.knob.fineStep);
      expect(knobKeyDelta(50, event(code, true))).toBe(sign * DF_PRESENTATION_CONFIG.knob.coarseStep);
    }
  });

  it('keeps PageUp and PageDown as coarse steps, and clamps at the ends', () => {
    expect(knobKeyDelta(50, event('PageUp', false))).toBe(10);
    expect(knobKeyDelta(50, event('PageDown', false))).toBe(-10);
    expect(knobKeyDelta(95, event('PageUp', false))).toBe(5);
    expect(knobKeyDelta(100, event('KeyD', false))).toBe(0);
    expect(knobKeyDelta(0, event('KeyS', false))).toBe(0);
  });

  it('lets the physical code win over the typed key and returns null for keys the knob does not own', () => {
    expect(knobKeyDelta(50, event('KeyA', false, 'z'))).toBe(-1);
    expect(knobKeyDelta(50, event('', false, 'ArrowRight'))).toBe(1);
    for (const code of ['Digit1', 'Enter', 'Space', 'Backspace', 'KeyC', 'KeyR', 'Escape']) {
      expect(knobKeyDelta(50, event(code, false)), code).toBeNull();
    }
  });

  it('applies exactly one onTune call per keydown in TuningKnob.handleKeyDown', () => {
    const start = knobSource.indexOf('const handleKeyDown');
    const end = knobSource.indexOf('// Indicator', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const body = knobSource.slice(start, end);
    expect(body.match(/onTune\(/g)).toHaveLength(1);
    expect(body).toContain('knobKeyDelta(tuned, event, cfg)');
    expect(body).toContain('event.altKey || event.ctrlKey || event.metaKey');
    expect(body).toContain('if (disabled');
  });

  it('keeps the knob and container from handling the same key twice', () => {
    for (const code of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS', 'PageUp', 'PageDown']) {
      expect(KNOB_OWNED_KEYS.has(code), code).toBe(true);
      expect(containerHandlesKey(true, code), `${code} from the knob`).toBe(false);
      expect(containerHandlesKey(false, code), `${code} from elsewhere`).toBe(true);
    }
    for (const code of ['Digit1', 'Enter', 'Space', 'Backspace', 'KeyC', 'KeyR', 'ShiftLeft']) {
      expect(containerHandlesKey(true, code), code).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// Golden texts
// ---------------------------------------------------------------------------

describe('Dead Frequency control texts (4.11 to 4.13)', () => {
  it('has the exact English controls hint', () => {
    expect(DF_UI_TEXT.en.controls).toBe(
      'Knob: drag, A/D, or ← → (Shift = big steps) · W/S or ↑ ↓ = fine 0.1 MHz · Tones: 1-4 or pads · Backspace undo · C clear · R repeat · Enter transmit',
    );
    expect(
      DF_UI_TEXT.en.controls.startsWith('Knob: drag, A/D, or ← → (Shift = big steps) · W/S or ↑ ↓ = fine 0.1 MHz'),
    ).toBe(true);
  });

  it('has the exact Spanish controls hint', () => {
    expect(DF_UI_TEXT.es.controls).toBe(
      'Perilla: arrastra, A/D o ← → (Mayús = pasos grandes) · W/S o ↑ ↓ = ajuste fino 0,1 MHz · Tonos: 1-4 o botones · Retroceso deshace · C borra · R repite · Intro transmite',
    );
  });

  it('has the exact English and Spanish ready-screen how-to lines', () => {
    expect(viewSource).toContain(
      'Turn the knob: drag it, or use A/D or the Left and Right arrow keys (hold Shift for big steps). W/S or the Up and Down arrow keys make a fine 0.1 MHz step.',
    );
    expect(viewSource).toContain(
      'Gira el dial: arrástralo o usa A/D o las flechas izquierda y derecha (Mayús para pasos grandes). W/S o las flechas arriba y abajo hacen un ajuste fino de 0,1 MHz.',
    );
  });
});
