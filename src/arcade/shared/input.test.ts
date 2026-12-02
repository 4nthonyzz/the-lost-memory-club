import { describe, expect, it } from 'vitest';
import {
  EMPTY_HELD,
  applyKeyDown,
  applyKeyUp,
  clearHeld,
  createInputCapture,
  routeKey,
  type GameActionInfo,
  type InputBindings,
  type KeyEventLike,
} from './input';

type GameAction = 'up' | 'down' | 'left' | 'right' | 'start' | 'a' | 'b' | 'c';
type ShellAction = 'exit' | 'mute';

const bindings: InputBindings<GameAction, ShellAction> = {
  shell: { Escape: 'exit', KeyM: 'mute' },
  game: {
    ArrowUp: 'up',
    ArrowDown: 'down',
    ArrowLeft: 'left',
    ArrowRight: 'right',
    Enter: 'start',
    KeyA: 'left',
    KeyD: 'right',
    KeyJ: 'a',
    KeyK: 'b',
    KeyL: 'c',
    // Same code also bound in the shell table: the shell must win.
    KeyM: 'a',
  },
};

/** Fake event target that records every registration. */
function createFakeTarget() {
  const registry = new Map<string, Set<(e: never) => void>>();
  let adds = 0;
  let removes = 0;
  return {
    addEventListener(type: string, l: (e: never) => void): void {
      adds += 1;
      if (!registry.has(type)) registry.set(type, new Set());
      registry.get(type)!.add(l);
    },
    removeEventListener(type: string, l: (e: never) => void): void {
      removes += 1;
      registry.get(type)?.delete(l);
    },
    emit(type: string, event?: unknown): void {
      for (const l of [...(registry.get(type) ?? [])]) {
        (l as (e: unknown) => void)(event);
      }
    },
    listenerCount(): number {
      let n = 0;
      for (const s of registry.values()) n += s.size;
      return n;
    },
    counts: () => ({ adds, removes }),
  };
}

function key(code: string, extra: Partial<KeyEventLike> = {}) {
  const state = { prevented: 0 };
  const event: KeyEventLike = {
    code,
    preventDefault() {
      state.prevented += 1;
    },
    ...extra,
  };
  return { event, state };
}

function setup() {
  const target = createFakeTarget();
  const win = createFakeTarget();
  const doc = createFakeTarget();
  const actions: Array<[GameAction, GameActionInfo]> = [];
  const shells: ShellAction[] = [];
  const capture = createInputCapture<GameAction, ShellAction>({
    target,
    windowTarget: win,
    documentTarget: doc,
    bindings,
    onAction: (a, i) => actions.push([a, i]),
    onShell: (a) => shells.push(a),
  });
  return { target, win, doc, actions, shells, capture };
}

describe('held-key set (pure)', () => {
  it('adds on down, dedupes repeats, removes on up', () => {
    const s1 = applyKeyDown(EMPTY_HELD, 'KeyJ');
    expect(s1.keys).toEqual(['KeyJ']);
    expect(applyKeyDown(s1, 'KeyJ')).toBe(s1);
    expect(applyKeyUp(s1, 'KeyJ').keys).toEqual([]);
  });

  it('ignores keyup for a key never seen down and does not mutate input', () => {
    expect(applyKeyUp(EMPTY_HELD, 'KeyX')).toBe(EMPTY_HELD);
    const s1 = applyKeyDown(EMPTY_HELD, 'KeyJ');
    applyKeyDown(s1, 'KeyK');
    expect(s1.keys).toEqual(['KeyJ']);
    expect(EMPTY_HELD.keys).toEqual([]);
  });

  it('clearHeld empties the set', () => {
    const s = applyKeyDown(applyKeyDown(EMPTY_HELD, 'KeyJ'), 'KeyK');
    expect(clearHeld(s).keys).toEqual([]);
  });
});

describe('routeKey', () => {
  it('maps arrows and letter bindings from the injected table', () => {
    expect(routeKey(bindings, 'ArrowUp')).toEqual({ kind: 'game', action: 'up' });
    expect(routeKey(bindings, 'KeyA')).toEqual({ kind: 'game', action: 'left' });
    expect(routeKey(bindings, 'KeyL')).toEqual({ kind: 'game', action: 'c' });
    expect(routeKey(bindings, 'Enter')).toEqual({ kind: 'game', action: 'start' });
  });

  it('routes shell shortcuts before gameplay when both bind the same code', () => {
    expect(routeKey(bindings, 'KeyM')).toEqual({ kind: 'shell', action: 'mute' });
    expect(routeKey(bindings, 'Escape')).toEqual({ kind: 'shell', action: 'exit' });
  });

  it('leaves unknown and prototype-named keys unhandled', () => {
    expect(routeKey(bindings, 'KeyZ')).toEqual({ kind: 'unhandled' });
    expect(routeKey(bindings, 'constructor')).toEqual({ kind: 'unhandled' });
  });
});

describe('createInputCapture', () => {
  it('reports simultaneous keys together and releases them on keyup', () => {
    const { target, capture } = setup();
    target.emit('keydown', key('KeyJ').event);
    target.emit('keydown', key('KeyK').event);
    expect(capture.getHeld()).toEqual(['KeyJ', 'KeyK']);
    target.emit('keyup', key('KeyJ').event);
    expect(capture.getHeld()).toEqual(['KeyK']);
  });

  it('flags repeats and keeps a single held entry', () => {
    const { target, actions, capture } = setup();
    target.emit('keydown', key('ArrowUp').event);
    target.emit('keydown', key('ArrowUp', { repeat: true }).event);
    target.emit('keydown', key('ArrowUp').event);
    expect(capture.getHeld()).toEqual(['ArrowUp']);
    expect(actions.map(([, i]) => i.repeat)).toEqual([false, true, true]);
  });

  it('handles keyup for a key never seen down without error', () => {
    const { target, actions, capture } = setup();
    target.emit('keyup', key('KeyJ').event);
    expect(capture.getHeld()).toEqual([]);
    expect(actions).toEqual([['a', { code: 'KeyJ', repeat: false, phase: 'up' }]]);
  });

  it('clears held keys on blur and on visibilitychange', () => {
    const { target, win, doc, capture } = setup();
    target.emit('keydown', key('KeyJ').event);
    win.emit('blur');
    expect(capture.getHeld()).toEqual([]);
    target.emit('keydown', key('KeyK').event);
    doc.emit('visibilitychange');
    expect(capture.getHeld()).toEqual([]);
  });

  it('routes Escape and shell keys to onShell only, never to gameplay', () => {
    const { target, actions, shells, capture } = setup();
    target.emit('keydown', key('Escape').event);
    target.emit('keydown', key('KeyM').event);
    expect(shells).toEqual(['exit', 'mute']);
    expect(actions).toEqual([]);
    expect(capture.getHeld()).toEqual([]);
  });

  it('calls preventDefault only for captured keys', () => {
    const { target } = setup();
    const arrow = key('ArrowDown');
    const esc = key('Escape');
    const unbound = key('KeyZ');
    const tab = key('Tab');
    for (const k of [arrow, esc, unbound, tab]) target.emit('keydown', k.event);
    expect(arrow.state.prevented).toBe(1);
    expect(esc.state.prevented).toBe(1);
    expect(unbound.state.prevented).toBe(0);
    expect(tab.state.prevented).toBe(0);
  });

  it('ignores Ctrl/Alt/Meta combos: no preventDefault, no action, not held', () => {
    const { target, actions, shells, capture } = setup();
    const combos = [
      key('KeyJ', { ctrlKey: true }),
      key('ArrowUp', { altKey: true }),
      key('Escape', { metaKey: true }),
    ];
    for (const c of combos) target.emit('keydown', c.event);
    expect(combos.map((c) => c.state.prevented)).toEqual([0, 0, 0]);
    expect(actions).toEqual([]);
    expect(shells).toEqual([]);
    expect(capture.getHeld()).toEqual([]);
  });

  it('releases a held key on keyup even if a modifier is down', () => {
    const { target, capture } = setup();
    target.emit('keydown', key('KeyJ').event);
    target.emit('keyup', key('KeyJ', { ctrlKey: true }).event);
    expect(capture.getHeld()).toEqual([]);
  });

  it('removes every listener on dispose (adds equal removes, registry empty)', () => {
    const { target, win, doc, capture } = setup();
    expect(target.listenerCount()).toBe(2);
    expect(win.listenerCount()).toBe(1);
    expect(doc.listenerCount()).toBe(1);
    capture.dispose();
    for (const t of [target, win, doc]) {
      expect(t.listenerCount()).toBe(0);
      expect(t.counts().removes).toBe(t.counts().adds);
    }
  });

  it('ignores events after dispose and allows double dispose', () => {
    const { target, win, actions, shells, capture } = setup();
    target.emit('keydown', key('KeyJ').event);
    capture.dispose();
    capture.dispose();
    const after = key('KeyK');
    target.emit('keydown', after.event);
    target.emit('keydown', key('Escape').event);
    win.emit('blur');
    expect(after.state.prevented).toBe(0);
    expect(actions).toHaveLength(1);
    expect(shells).toEqual([]);
    expect(capture.getHeld()).toEqual([]);
    expect(target.counts().removes).toBe(target.counts().adds);
  });
});
