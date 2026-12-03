/**
 * Snake keyboard input tests (arcade-input-and-frame-pacing task 2.3).
 *
 * They drive the real `createSnakeController` (the framework-free body of SnakeView) with fake event targets,
 * a fake clock and a fake frame queue, and observe the engine state.
 *
 * Known gap (documented in the design notes): Snake's input capture routes by `event.code` only and never reads
 * `event.key`. So the lower- and upper-case `key` fallback is tested at the `navDirectionFor` level, and the Snake
 * level test below pins the current behavior (a code-less event is not routed) instead of claiming support.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeClock } from '../../shared/clock';
import type { KeyEventLike, KeyTargetLike, SignalTargetLike } from '../../shared/input';
import { navDirectionFor } from '../../shared/navKeys';
import { DEFAULT_SNAKE_CONFIG, type Dir, type SnakeState } from './config';
import { init, step } from './engine';
import { createSnakeController } from './snakeController';
import { SNAKE_KEY_BINDINGS } from './snakeSession';

const CFG = DEFAULT_SNAKE_CONFIG;

type KeyType = 'keydown' | 'keyup';

function createKeyTarget(): KeyTargetLike & { fire(type: KeyType, event: KeyEventLike): void } {
  const map = new Map<KeyType, Set<(event: KeyEventLike) => void>>();
  return {
    addEventListener(type, listener) {
      const set = map.get(type) ?? new Set();
      set.add(listener);
      map.set(type, set);
    },
    removeEventListener(type, listener) {
      map.get(type)?.delete(listener);
    },
    fire(type, event) {
      for (const listener of [...(map.get(type) ?? [])]) listener(event);
    },
  };
}

function createSignalTarget(): SignalTargetLike & { fire(type: string): void } {
  const map = new Map<string, Set<() => void>>();
  return {
    addEventListener(type, listener) {
      const set = map.get(type) ?? new Set();
      set.add(listener);
      map.set(type, set);
    },
    removeEventListener(type, listener) {
      map.get(type)?.delete(listener);
    },
    fire(type) {
      for (const listener of [...(map.get(type) ?? [])]) listener();
    },
  };
}

function makeRig(initial: SnakeState = init(1)) {
  const clock = createFakeClock(0);
  let frame: ((timestamp: number) => void) | null = null;
  const keys = createKeyTarget();
  const win = createSignalTarget();
  const doc = Object.assign(createSignalTarget(), { visibilityState: 'visible' });
  const controller = createSnakeController({
    keyTarget: keys,
    windowTarget: win,
    documentTarget: doc,
    inputWindowTarget: win,
    inputDocumentTarget: doc,
    clock,
    requestFrame: (callback) => {
      frame = callback;
      return 1;
    },
    cancelFrame: () => {
      frame = null;
    },
    draw: () => undefined,
    cellPx: 20,
    seed: 1,
    config: CFG,
    initialState: initial,
    getSettings: () => ({ reducedMotion: false, reducedDistortion: false }),
    getHiddenCode: () => undefined,
    getStandalone: () => undefined,
    onStart: () => undefined,
    onWin: () => undefined,
  });
  controller.start();

  /** Dispatches one key event and returns whether preventDefault was called. */
  function send(type: KeyType, code: string, extra: { repeat?: boolean; key?: string } = {}): boolean {
    let prevented = false;
    const event: KeyEventLike & { key?: string } = {
      code,
      ...(extra.repeat !== undefined ? { repeat: extra.repeat } : {}),
      ...(extra.key !== undefined ? { key: extra.key } : {}),
      preventDefault() {
        prevented = true;
      },
    };
    keys.fire(type, event);
    return prevented;
  }
  return {
    controller,
    keys,
    win,
    doc,
    send,
    down: (code: string) => send('keydown', code, { repeat: false }),
    up: (code: string) => send('keyup', code),
    /** Advances the clock and runs the pending frame. */
    advance(ms: number): void {
      clock.advance(ms);
      const run = frame;
      frame = null;
      run?.(clock.now());
    },
  };
}

/** A playing state: the engine's start input applied to a fresh run (heading right). */
function playing(): SnakeState {
  return step(init(1), { kind: 'start' }, CFG);
}

const PAIRS: ReadonlyArray<readonly [string, string, Dir]> = [
  ['KeyW', 'ArrowUp', 'up'],
  ['KeyA', 'ArrowLeft', 'left'],
  ['KeyS', 'ArrowDown', 'down'],
  ['KeyD', 'ArrowRight', 'right'],
];

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('WASD as event.code gives the same engine effect as the matching arrow', () => {
  it.each(PAIRS)('%s matches %s (queue and state)', (letter, arrow, dir) => {
    // Start heading right, so left is a reversal and up/down/right exercise the three outcomes.
    const wasd = makeRig(playing());
    const arrows = makeRig(playing());
    wasd.down(letter);
    arrows.down(arrow);
    expect(wasd.controller.getState()).toEqual(arrows.controller.getState());
    expect(SNAKE_KEY_BINDINGS[letter]).toBe(dir);
    wasd.controller.dispose();
    arrows.controller.dispose();
  });

  it('queues a perpendicular turn for W and S and consumes it on the next tick', () => {
    for (const [code, dir] of [
      ['KeyW', 'up'],
      ['KeyS', 'down'],
    ] as const) {
      const rig = makeRig(playing());
      rig.down(code);
      expect(rig.controller.getState().queue).toEqual([dir]);
      rig.advance(150); // The first frame discards its delta.
      rig.advance(150);
      expect(rig.controller.getState().dir).toBe(dir);
      rig.controller.dispose();
    }
  });

  it('shows WASD and the arrows are interchangeable inside one run', () => {
    const rig = makeRig(playing());
    rig.down('KeyW');
    rig.up('KeyW');
    rig.down('ArrowLeft');
    expect(rig.controller.getState().queue).toEqual(['up', 'left']);
    rig.controller.dispose();
  });
});

describe('the reversal rule through WASD', () => {
  it('ignores A while heading right and D while heading left', () => {
    const rig = makeRig(playing());
    const before = rig.controller.getState();
    rig.down('KeyA');
    expect(rig.controller.getState()).toBe(before);
    expect(rig.controller.getState().queue).toEqual([]);
    rig.controller.dispose();
  });

  it('ignores a reverse of the last queued direction (W then S)', () => {
    const rig = makeRig(playing());
    rig.down('KeyW');
    rig.down('KeyS');
    expect(rig.controller.getState().queue).toEqual(['up']);
    rig.controller.dispose();
  });

  it('ignores a repeat of the current direction (D while heading right)', () => {
    const rig = makeRig(playing());
    const before = rig.controller.getState();
    rig.down('KeyD');
    expect(rig.controller.getState()).toBe(before);
    rig.controller.dispose();
  });

  it('keeps the input queue limit for WASD', () => {
    const rig = makeRig(playing());
    rig.down('KeyW');
    rig.down('KeyA');
    rig.down('KeyS'); // Third entry: the queue holds at most CFG.queueLength.
    expect(rig.controller.getState().queue).toHaveLength(CFG.queueLength);
    rig.controller.dispose();
  });
});

describe('preventDefault and the shell keys', () => {
  it.each(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'])(
    'calls preventDefault for %s on keydown and keyup',
    (code) => {
      const rig = makeRig(playing());
      expect(rig.down(code)).toBe(true);
      expect(rig.up(code)).toBe(true);
      rig.controller.dispose();
    },
  );

  it('does not prevent browser shortcuts such as Ctrl+W', () => {
    const rig = makeRig(playing());
    let prevented = false;
    rig.keys.fire('keydown', {
      code: 'KeyW',
      ctrlKey: true,
      preventDefault() {
        prevented = true;
      },
    });
    expect(prevented).toBe(false);
    expect(rig.controller.getState().queue).toEqual([]);
    rig.controller.dispose();
  });

  it('does not prevent and does not forward Escape (it stays a shell key)', () => {
    const rig = makeRig(playing());
    const before = rig.controller.getState();
    expect(rig.down('Escape')).toBe(false);
    expect(rig.up('Escape')).toBe(false);
    expect(rig.controller.getState()).toBe(before);
    expect(Object.prototype.hasOwnProperty.call(SNAKE_KEY_BINDINGS, 'Escape')).toBe(false);
    rig.controller.dispose();
  });
});

describe('blur and hidden-document clear held keys', () => {
  /**
   * While a key is held, a later keydown without a keyup is treated as a repeat and ignored. After the held
   * set is cleared, the same keydown counts as a fresh press. That difference is what these tests observe.
   * The snake heads right; W then D leaves it heading right again, with W still held.
   */
  function heldW(rig: ReturnType<typeof makeRig>): void {
    rig.down('KeyW');
    rig.advance(150); // Discarded first frame.
    rig.advance(150); // Tick: consumes up.
    rig.down('KeyD'); // Queue right.
    rig.up('KeyD');
    rig.advance(150); // Tick: heading right again. W is still held.
    expect(rig.controller.getState().dir).toBe('right');
    expect(rig.controller.getState().queue).toEqual([]);
    rig.down('KeyW'); // Still held: ignored as a repeat.
    expect(rig.controller.getState().queue).toEqual([]);
  }

  it('window blur followed by focus releases the held key', () => {
    const rig = makeRig(playing());
    heldW(rig);
    rig.win.fire('blur');
    rig.win.fire('focus');
    rig.down('KeyW');
    expect(rig.controller.getState().queue).toEqual(['up']);
    rig.controller.dispose();
  });

  it('a hidden document releases the held key', () => {
    const rig = makeRig(playing());
    heldW(rig);
    rig.doc.visibilityState = 'hidden';
    rig.doc.fire('visibilitychange');
    rig.doc.visibilityState = 'visible';
    rig.doc.fire('visibilitychange');
    rig.down('KeyW');
    expect(rig.controller.getState().queue).toEqual(['up']);
    rig.controller.dispose();
  });

  it('input while the window is blurred is ignored', () => {
    const rig = makeRig(playing());
    rig.win.fire('blur');
    rig.down('KeyW');
    expect(rig.controller.getState().queue).toEqual([]);
    rig.controller.dispose();
  });
});

describe('Enter, Space and the arrows keep their behavior', () => {
  it('Enter starts a ready run and WASD is ignored while ready', () => {
    const rig = makeRig(init(1));
    rig.down('KeyW');
    expect(rig.controller.getState().session).toBe('ready');
    expect(rig.controller.getState().queue).toEqual([]);
    rig.down('Enter');
    expect(rig.controller.getState().session).toBe('playing');
    rig.controller.dispose();
  });

  it('Space does nothing while playing and the arrows still queue turns', () => {
    const rig = makeRig(playing());
    const before = rig.controller.getState();
    rig.down('Space');
    expect(rig.controller.getState()).toBe(before);
    rig.down('ArrowUp');
    expect(rig.controller.getState().queue).toEqual(['up']);
    rig.controller.dispose();
  });

  it('binds exactly the arrows, WASD and Enter as game keys', () => {
    expect(Object.keys(SNAKE_KEY_BINDINGS).sort()).toEqual(
      ['ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'Enter', 'KeyA', 'KeyD', 'KeyS', 'KeyW'].sort(),
    );
  });
});

describe('event.key fallback (known gap at the Snake level)', () => {
  it.each([
    ['w', 'up'],
    ['W', 'up'],
    ['a', 'left'],
    ['A', 'left'],
    ['s', 'down'],
    ['S', 'down'],
    ['d', 'right'],
    ['D', 'right'],
  ])('navDirectionFor maps key %s with a non-nav code to %s', (key, direction) => {
    expect(navDirectionFor({ code: 'KeyQ', key })).toBe(direction);
  });

  it('Snake does not route by event.key: a letter with an unbound code has no engine effect', () => {
    const rig = makeRig(playing());
    const before = rig.controller.getState();
    expect(rig.send('keydown', 'KeyQ', { repeat: false, key: 'w' })).toBe(false);
    expect(rig.send('keydown', 'KeyQ', { repeat: false, key: 'W' })).toBe(false);
    expect(rig.controller.getState()).toBe(before);
    rig.controller.dispose();
  });
});
