/**
 * Snake lifecycle and emission tests (task 2.14), migrated for the integrated project.
 *
 * Integration changes (documented in src/arcade/README.md): the sections that tested the original
 * integration layer (production emission through the legacy adapter, run guard and DevLog, and
 * Standalone_Mode isolation) were removed with that layer, which is not part of this project; their
 * guarantees (exactly-once terminal reporting) are covered by adapters/snakeRunBridge.test.ts. The reveal
 * text and settings sections were adapted, and a finale completion section was added.
 *
 * Everything runs in the node environment with fakes only: a fake rAF/cAF queue, a fake clock,
 * fake event targets that count listeners, a fake AudioContext behind the real audio engine
 * (node counting) and a fake draw sink. React components cannot be mounted here, so the tests
 * drive `createSnakeController` (the framework-free body of SnakeView) and, for the shell
 * wiring, the real `resolveConfig`, `createArcadeAdapter`, `createRunGuard`, `createDevLog` and
 * the `createRunEmitter` helper that ArcadePanel uses.
 *
 * Properties covered: 4 (cleanup leaves zero resources), 6 (at most one start and one win per
 * run), 21 (loss isolation). Requirements: 7.3, 7.4, 7.6, 7.7, 7.11, 8.1 to 8.7, 19.9, 34.19.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createAudioEngine,
  type AudioContextLike,
  type AudioEngine,
  type AudioParamLike,
  type AudioScope,
} from '../../shared/audio/audioEngine';
import { createFakeClock } from '../../shared/clock';
import type { KeyEventLike, KeyTargetLike, SignalTargetLike } from '../../shared/input';
import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import { DEFAULT_SETTINGS, type ArcadeSettings } from '../../shared/settings';
import type { SubtitleLine } from '../../shared/subtitles';
import { DEFAULT_SNAKE_CONFIG, type Cell, type SnakeState } from './config';
import { init, phaseOf, refreshGhostSnapshot, step } from './engine';
import { FINALE_TEXT, SNAKE_PLACEHOLDER_CODE, narrativeRevealText } from './finale';
import type { SnakeRenderView } from './renderer';
import { createSnakeController } from './snakeController';
import type { SnakeLanguage } from './snakeText';

const CFG = DEFAULT_SNAKE_CONFIG;

// ---------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------

type KeyType = 'keydown' | 'keyup';
type KeyListener = (event: KeyEventLike) => void;

type FakeKeyTarget = KeyTargetLike & {
  /** Listeners registered for `type`, or for every type when omitted. */
  listenerCount(type?: KeyType): number;
  fire(type: KeyType, event: KeyEventLike): void;
};

function createFakeKeyTarget(): FakeKeyTarget {
  const map = new Map<KeyType, Set<KeyListener>>();
  return {
    addEventListener(type, listener) {
      let set = map.get(type);
      if (set === undefined) {
        set = new Set();
        map.set(type, set);
      }
      set.add(listener);
    },
    removeEventListener(type, listener) {
      map.get(type)?.delete(listener);
    },
    listenerCount(type) {
      if (type !== undefined) return map.get(type)?.size ?? 0;
      let n = 0;
      for (const set of map.values()) n += set.size;
      return n;
    },
    fire(type, event) {
      for (const listener of [...(map.get(type) ?? [])]) listener(event);
    },
  };
}

type FakeSignalTarget = SignalTargetLike & {
  /** Listeners registered for `type`, or for every type when omitted. */
  listenerCount(type?: string): number;
  fire(type: string): void;
};

function createFakeSignalTarget(): FakeSignalTarget {
  const map = new Map<string, Set<() => void>>();
  return {
    addEventListener(type, listener) {
      let set = map.get(type);
      if (set === undefined) {
        set = new Set();
        map.set(type, set);
      }
      set.add(listener);
    },
    removeEventListener(type, listener) {
      map.get(type)?.delete(listener);
    },
    listenerCount(type) {
      if (type !== undefined) return map.get(type)?.size ?? 0;
      let n = 0;
      for (const set of map.values()) n += set.size;
      return n;
    },
    fire(type) {
      for (const listener of [...(map.get(type) ?? [])]) listener();
    },
  };
}

/** A key event with the same fields the tests used before (repeat only when given). */
function keyEvent(code: string, repeat?: boolean): KeyEventLike {
  return repeat === undefined ? { code, preventDefault() {} } : { code, repeat, preventDefault() {} };
}

/** A fake requestAnimationFrame / cancelAnimationFrame queue. */
function createFakeFrames() {
  let nextId = 1;
  const pending = new Map<number, (timestamp: number) => void>();
  return {
    request(callback: (timestamp: number) => void): number {
      const id = nextId;
      nextId += 1;
      pending.set(id, callback);
      return id;
    },
    cancel(handle: number): void {
      pending.delete(handle);
    },
    pendingCount: (): number => pending.size,
    /** Runs the frame callbacks that are pending now. Callbacks scheduled meanwhile wait. */
    runPending(timestamp: number): void {
      const callbacks = [...pending.values()];
      pending.clear();
      for (const callback of callbacks) callback(timestamp);
    },
  };
}

function makeParam(): AudioParamLike {
  return {
    value: 0,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    cancelScheduledValues() {},
  };
}

function makeNode(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    connect() {},
    disconnect() {},
    start() {},
    stop() {},
    onended: null,
    ...extra,
  };
}

/** A running fake AudioContext (same pattern as audioEngine.test.ts, without node bookkeeping). */
function makeAudioContext(): AudioContextLike {
  return {
    currentTime: 1,
    sampleRate: 8000,
    state: 'running',
    destination: {},
    createGain: () => makeNode({ gain: makeParam() }),
    createOscillator: () =>
      makeNode({ type: 'sine', frequency: makeParam(), detune: makeParam() }),
    createBufferSource: () => makeNode({ buffer: null, loop: false }),
    createBuffer: (_channels: number, length: number) => {
      const data = new Float32Array(length);
      return { getChannelData: () => data };
    },
    createBiquadFilter: () => makeNode({ type: '', frequency: makeParam(), Q: makeParam() }),
    createDynamicsCompressor: () =>
      makeNode({
        threshold: makeParam(),
        knee: makeParam(),
        ratio: makeParam(),
        attack: makeParam(),
        release: makeParam(),
      }),
    resume: () => Promise.resolve(),
    close: () => Promise.resolve(),
  } as unknown as AudioContextLike;
}

interface AudioRig {
  engine: AudioEngine;
  /** Recipe ids passed to `play`, in order, across every scope. */
  played: string[];
}

/**
 * The real audio engine over a fake context, wrapped to record the recipe id of every `play`.
 * `unlock()` is called here, as the panel does inside the Enter key gesture.
 */
function makeAudioRig(): AudioRig {
  const real = createAudioEngine({ createContext: () => makeAudioContext() });
  real.unlock();
  const played: string[] = [];
  const engine: AudioEngine = {
    status: () => real.status(),
    unlock: () => real.unlock(),
    setVolume: (v) => real.setVolume(v),
    setMuted: (m) => real.setMuted(m),
    activeNodeCount: () => real.activeNodeCount(),
    onStatusChange: (l) => real.onStatusChange(l),
    dispose: () => real.dispose(),
    createScope(): AudioScope {
      const scope = real.createScope();
      return {
        play(recipe, options) {
          played.push(recipe.id);
          return scope.play(recipe, options);
        },
        stopAll: () => scope.stopAll(),
        dispose: () => scope.dispose(),
      };
    },
  };
  return { engine, played };
}

// ---------------------------------------------------------------------------
// Constructed engine states
// ---------------------------------------------------------------------------

function cell(x: number, y: number): Cell {
  return { x, y };
}

/** Ready state with nine fragments and the tenth fragment straight ahead of the head. */
function winnable(): SnakeState {
  const base = init(1);
  return {
    ...base,
    fragments: 9,
    score: 90,
    phase: 4,
    fragment: cell(base.body[0].x + 1, base.body[0].y),
    ghost: { kind: 'harmless' },
  };
}

/** Ready state whose head is on the right wall heading right: the first tick is a wall loss. */
function wallBound(): SnakeState {
  const base = init(1);
  return {
    ...base,
    body: [cell(19, 10), cell(18, 10), cell(17, 10)],
    history: [cell(19, 10)],
    fragment: cell(5, 5),
  };
}

function playingBase(): SnakeState {
  return step(init(1), { kind: 'start' });
}

/**
 * Playing state with a PURSUING ghost that cannot move (task 2.17 fixture), and an honest stored
 * snapshot (`refreshGhostSnapshot`). The player runs up the right wall from (19, 3), the ghost
 * body is [(19,0), (19,1), (18,1), (18,2), (18,3), (18,4)] and the fragment sits on (18, 0), so
 * every ghost direction is excluded (grid edge, own body, fragment) and the ghost stays put.
 *   start    status 'lethal' (a free straight move (19, 2) exists)
 *   tick 1   the player moves to (19, 2): up (19,1) and left (18,2) are ghost cells and the
 *            right is the wall, so the NEXT status is 'dematerialized' (episode start event)
 *   tick 2   the player moves to (19, 1): up (19,0) and left (18,1) are ghost cells, 'dematerialized'
 *   tick 3   the player moves to (19, 0): left is the fragment cell (18, 0), status 'lethal' again
 */
function dematerializesTwice(): SnakeState {
  const fragments = 8;
  const body: Cell[] = Array.from({ length: CFG.startLength + fragments }, (_, i) => cell(19, 3 + i));
  return refreshGhostSnapshot(
    {
      ...playingBase(),
      body,
      dir: 'up',
      queue: [],
      fragment: cell(18, 0),
      fragments,
      score: fragments * CFG.pointsPerFragment,
      phase: phaseOf(fragments),
      ghost: { kind: 'lethal' },
      ghostBody: [cell(19, 0), cell(19, 1), cell(18, 1), cell(18, 2), cell(18, 3), cell(18, 4)],
      ghostDir: 'up',
      pursuitTick: 0,
      frozenGhostCells: null,
      placementTier: 'full',
      history: body.map((c) => cell(c.x, c.y)).reverse(),
      lastEvents: [],
    },
    CFG,
  );
}

/** The first tick of `dematerializesTwice` is the episode start (same fixture, see above). */
function dematerializesNow(): SnakeState {
  return dematerializesTwice();
}

// ---------------------------------------------------------------------------
// Harness around createSnakeController
// ---------------------------------------------------------------------------

interface HarnessOptions {
  initialState?: SnakeState;
  seed?: number;
  audio?: AudioEngine;
  getSettings?: () => Pick<ArcadeSettings, 'reducedMotion' | 'reducedDistortion'>;
  hiddenCode?: string | undefined;
  standalone?: boolean | undefined;
  /** Fixed language. Ignored when `getLanguage` is given. */
  language?: SnakeLanguage;
  getLanguage?: () => SnakeLanguage;
  /** Shared state and run flags, as SnakeView keeps them across a React StrictMode effect replay. */
  stateRef?: { current: SnakeState };
  runFlags?: { startNotified: boolean; endNotified: boolean };
  onStart?: () => void;
  onWin?: (score: number) => void;
  onLost?: () => void;
}

function makeHarness(opts: HarnessOptions = {}) {
  const clock = createFakeClock(0);
  const frames = createFakeFrames();
  const keys = createFakeKeyTarget();
  const win = createFakeSignalTarget();
  const doc: FakeSignalTarget & { visibilityState: string } = Object.assign(createFakeSignalTarget(), {
    visibilityState: 'visible',
  });
  /** Start, win, lost and finale changes in call order. */
  const order: string[] = [];
  const statuses: string[] = [];
  const captions: SubtitleLine[] = [];
  const views: SnakeRenderView[] = [];

  const controller = createSnakeController({
    keyTarget: keys,
    windowTarget: win,
    documentTarget: doc,
    inputWindowTarget: win,
    inputDocumentTarget: doc,
    clock,
    requestFrame: frames.request,
    cancelFrame: frames.cancel,
    audio: opts.audio,
    draw: (_state, view) => {
      views.push(view);
    },
    cellPx: 20,
    seed: opts.seed ?? 1,
    config: CFG,
    initialState: opts.initialState,
    stateRef: opts.stateRef,
    runFlags: opts.runFlags,
    getSettings: opts.getSettings ?? (() => DEFAULT_SETTINGS),
    getHiddenCode: () => opts.hiddenCode,
    getStandalone: () => opts.standalone,
    getLanguage: opts.getLanguage ?? (() => opts.language ?? 'en'),
    onFinaleComplete: () => {
      order.push('finaleComplete');
    },
    onStart: () => {
      order.push('start');
      opts.onStart?.();
    },
    onWin: (score) => {
      order.push(`win:${score}`);
      opts.onWin?.(score);
    },
    onLost: () => {
      order.push('lost');
      opts.onLost?.();
    },
    onStatusChange: (text) => {
      statuses.push(text);
    },
    onCaption: (line) => {
      captions.push(line);
    },
    onFinaleRunningChange: (running) => {
      order.push(`finale:${running}`);
    },
  });

  return {
    controller,
    clock,
    frames,
    keys,
    win,
    doc,
    order,
    statuses,
    captions,
    views,
    /** A full key press: keydown then keyup. */
    press(code: string): void {
      keys.fire('keydown', keyEvent(code, false));
      keys.fire('keyup', keyEvent(code));
    },
    /** Advances the fake clock and runs the pending animation frame. */
    step(ms: number): void {
      clock.advance(ms);
      frames.runPending(clock.now());
    },
    count(prefix: string): number {
      return order.filter((e) => e === prefix || e.startsWith(`${prefix}:`)).length;
    },
    listenerTotal(): number {
      return keys.listenerCount() + win.listenerCount() + doc.listenerCount();
    },
  };
}

type Harness = ReturnType<typeof makeHarness>;

/** Enter, one discarded frame, one tick frame. With `winnable()` this ends in 'won'. */
function playToFirstTick(h: Harness, tickMs: number): void {
  h.press('Enter');
  h.step(tickMs); // The first frame after the start input discards its delta.
  h.step(tickMs);
}

/** Runs the finale to its natural end with large frames. */
function finishFinale(h: Harness): void {
  for (let i = 0; i < 8; i += 1) h.step(1000);
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------
// Property 4: cleanup leaves zero resources
// ---------------------------------------------------------------------------

describe('dispose leaves nothing behind (Property 4, Req 8.1 to 8.7)', () => {
  it('registers resources on start and removes every one on dispose', () => {
    const rig = makeAudioRig();
    const h = makeHarness({ seed: 1, audio: rig.engine });
    expect(h.listenerTotal()).toBe(0);
    expect(h.frames.pendingCount()).toBe(0);

    h.controller.start();
    expect(h.keys.listenerCount('keydown')).toBe(1);
    expect(h.keys.listenerCount('keyup')).toBe(1);
    expect(h.win.listenerCount('blur')).toBeGreaterThan(0);
    expect(h.win.listenerCount('focus')).toBeGreaterThan(0);
    expect(h.doc.listenerCount('visibilitychange')).toBeGreaterThan(0);
    expect(h.frames.pendingCount()).toBe(1);
    expect(vi.getTimerCount()).toBe(0);

    // Play so music notes exist as audio nodes, then dispose in the middle of the run.
    h.press('Enter');
    h.step(150);
    h.step(150);
    h.step(150);
    expect(h.controller.getState().session).not.toBe('ready');
    expect(rig.engine.activeNodeCount()).toBeGreaterThan(0);

    h.controller.dispose();
    expect(h.frames.pendingCount()).toBe(0);
    expect(h.keys.listenerCount()).toBe(0);
    expect(h.win.listenerCount()).toBe(0);
    expect(h.doc.listenerCount()).toBe(0);
    expect(rig.engine.activeNodeCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaves no frame request after dispose even when a stale frame is fired', () => {
    const h = makeHarness({ initialState: winnable() });
    h.controller.start();
    h.step(110);
    h.controller.dispose();
    const orderBefore = [...h.order];
    h.step(110);
    h.step(110);
    expect(h.frames.pendingCount()).toBe(0);
    expect(h.order).toEqual(orderBefore);
  });

  it('disposes cleanly after a won run with the finale running and after it ended', () => {
    const rig = makeAudioRig();
    const h = makeHarness({ initialState: winnable(), audio: rig.engine });
    h.controller.start();
    playToFirstTick(h, 110);
    expect(h.controller.isFinaleRunning()).toBe(true);
    h.step(3000); // Into the collapse stage (starts at 2700 ms): its sound is played.
    h.controller.dispose();
    expect(h.controller.isFinaleRunning()).toBe(false);
    expect(h.listenerTotal()).toBe(0);
    expect(h.frames.pendingCount()).toBe(0);
    expect(rig.engine.activeNodeCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);

    const second = makeHarness({ initialState: winnable(), audio: rig.engine });
    second.controller.start();
    playToFirstTick(second, 110);
    finishFinale(second);
    expect(second.controller.isFinaleRunning()).toBe(false);
    second.controller.dispose();
    expect(second.listenerTotal()).toBe(0);
    expect(second.frames.pendingCount()).toBe(0);
    expect(rig.engine.activeNodeCount()).toBe(0);
  });

  it('dispose is idempotent, works before start and prevents a later start', () => {
    const never = makeHarness();
    never.controller.dispose();
    never.controller.dispose();
    never.controller.start();
    expect(never.listenerTotal()).toBe(0);
    expect(never.frames.pendingCount()).toBe(0);

    const twice = makeHarness();
    twice.controller.start();
    twice.controller.start(); // A second start does not add listeners or frames.
    expect(twice.frames.pendingCount()).toBe(1);
    expect(twice.keys.listenerCount()).toBe(2);
    twice.controller.dispose();
    twice.controller.dispose();
    expect(twice.listenerTotal()).toBe(0);
    expect(twice.frames.pendingCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('removes the pause listeners and ignores later window and document events', () => {
    const h = makeHarness({ initialState: winnable() });
    h.controller.start();
    h.press('Enter');
    h.win.fire('blur');
    h.controller.dispose();
    const before = h.statuses.length;
    h.win.fire('blur');
    h.win.fire('focus');
    h.doc.fire('visibilitychange');
    expect(h.statuses.length).toBe(before);
    expect(h.listenerTotal()).toBe(0);
  });

  it('leaves zero resources after random start, input, pause and dispose sequences', () => {
    const iterations = DEFAULT_SHARED_LIMITS.propertyIterations;
    for (let seed = 1; seed <= iterations; seed += 1) {
      const next = seededRandom(seed);
      const rig = makeAudioRig();
      const h = makeHarness({
        seed,
        initialState: seed % 2 === 0 ? winnable() : init(seed),
        audio: rig.engine,
      });
      h.controller.start();
      for (let i = 0; i < 80; i += 1) randomOp(h, next);
      h.controller.dispose();
      expect(h.listenerTotal()).toBe(0);
      expect(h.frames.pendingCount()).toBe(0);
      expect(rig.engine.activeNodeCount()).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    }
  });
});

// ---------------------------------------------------------------------------
// One start and one win per run (Property 6), loss isolation (Property 21)
// ---------------------------------------------------------------------------

describe('start emission (Property 6, Req 7.3, 7.4)', () => {
  it('calls onStart exactly once for repeated Enter in ready and during play', () => {
    const h = makeHarness({ seed: 3 });
    h.controller.start();
    h.press('Enter');
    h.press('Enter');
    // Held key and auto-repeat events.
    h.keys.fire('keydown', keyEvent('Enter', false));
    h.keys.fire('keydown', keyEvent('Enter', true));
    h.keys.fire('keyup', keyEvent('Enter'));
    h.step(150);
    h.step(150);
    h.press('Enter');
    h.press('Enter');
    expect(h.controller.getState().session).toBe('playing');
    expect(h.count('start')).toBe(1);
    h.controller.dispose();
  });

  it('gives a retry (dispose and a new controller with a new seed) exactly one new start', () => {
    let starts = 0;
    const first = makeHarness({ seed: 1, onStart: () => (starts += 1) });
    first.controller.start();
    first.press('Enter');
    first.press('Enter');
    expect(starts).toBe(1);
    first.controller.dispose();

    const second = makeHarness({ seed: 2, onStart: () => (starts += 1) });
    expect(second.controller.getState().rngSeed).not.toBe(first.controller.getState().rngSeed);
    second.controller.start();
    expect(starts).toBe(1); // Starting the controller alone is not a start input.
    second.press('Enter');
    second.press('Enter');
    second.step(150);
    second.press('Enter');
    expect(starts).toBe(2);
    second.controller.dispose();
  });
});

describe('win emission (Property 6, Req 7.6, 7.7, 19.9)', () => {
  it('reports one win with score 100 before the finale starts, then never again', () => {
    const h = makeHarness({ initialState: winnable() });
    h.controller.start();
    playToFirstTick(h, 110);

    expect(h.controller.getState().session).toBe('won');
    expect(h.controller.getState().score).toBe(100);
    expect(h.order).toEqual(['start', 'win:100', 'finale:true']);
    expect(h.controller.isFinaleRunning()).toBe(true);

    const atWin = h.controller.getState();
    const snapshot = structuredClone(atWin);
    // Ticks (frames) and keys while the finale runs do not change the engine or emit again.
    h.step(110);
    h.step(110);
    expect(h.controller.getState()).toBe(atWin);

    finishFinale(h);
    expect(h.controller.isFinaleRunning()).toBe(false);
    // Integration change: the new finale completion signal now follows the end of the finale.
    expect(h.order).toEqual(['start', 'win:100', 'finale:true', 'finale:false', 'finaleComplete']);

    for (const code of ['Enter', 'Space', 'ArrowUp', 'Enter', 'Space']) h.press(code);
    h.step(110);
    h.step(110);
    expect(h.count('win')).toBe(1);
    expect(h.count('start')).toBe(1);
    expect(h.controller.getState()).toBe(atWin);
    expect(h.controller.getState()).toEqual(snapshot);
    h.controller.dispose();
  });

  it('keeps the engine state identical after a skip by Space, Enter or skipFinale()', () => {
    for (const how of ['Space', 'Enter', 'method'] as const) {
      const h = makeHarness({ initialState: winnable() });
      h.controller.start();
      playToFirstTick(h, 110);
      const snapshot = structuredClone(h.controller.getState());
      expect(h.controller.isFinaleRunning()).toBe(true);

      if (how === 'method') h.controller.skipFinale();
      else h.press(how);
      expect(h.controller.isFinaleRunning()).toBe(false);
      // Integration change: a skip also raises the finale completion signal, exactly once.
      expect(h.order).toEqual(['start', 'win:100', 'finale:true', 'finale:false', 'finaleComplete']);

      // A second skip does nothing, and further input never emits a second win.
      h.controller.skipFinale();
      h.press('Space');
      h.press('Enter');
      h.step(110);
      h.step(110);
      expect(h.count('win')).toBe(1);
      expect(h.count('finale')).toBe(2);
      expect(h.controller.getState()).toEqual(snapshot);
      h.controller.dispose();
    }
  });
});

describe('loss isolation (Property 21, Req 7.7)', () => {
  it('reports one loss and never a win for a run that hits the wall', () => {
    const h = makeHarness({ initialState: wallBound() });
    h.controller.start();
    playToFirstTick(h, 150);
    expect(h.controller.getState().session).toBe('lost');
    expect(h.controller.getState().lossReason).toBe('wall');
    expect(h.order).toEqual(['start', 'lost']);

    for (const code of ['Enter', 'Space', 'ArrowLeft', 'Enter']) h.press(code);
    for (let i = 0; i < 6; i += 1) h.step(150);
    expect(h.count('win')).toBe(0);
    expect(h.count('lost')).toBe(1);
    expect(h.count('finale')).toBe(0);
    expect(h.controller.isFinaleRunning()).toBe(false);
    h.controller.dispose();
  });

  it('keeps at most one start, at most one end event and no win after a loss over seeded random play', () => {
    const iterations = DEFAULT_SHARED_LIMITS.propertyIterations;
    for (let seed = 1; seed <= iterations; seed += 1) {
      const next = seededRandom(seed * 7919);
      const h = makeHarness({
        seed,
        initialState: seed % 2 === 0 ? winnable() : init(seed),
      });
      h.controller.start();
      for (let i = 0; i < 200; i += 1) randomOp(h, next);
      const session = h.controller.getState().session;
      expect(h.count('start')).toBeLessThanOrEqual(1);
      expect(h.count('win')).toBeLessThanOrEqual(1);
      expect(h.count('lost')).toBeLessThanOrEqual(1);
      expect(h.count('win') + h.count('lost')).toBeLessThanOrEqual(1);
      if (session === 'won') expect(h.count('win')).toBe(1);
      if (session === 'lost') {
        expect(h.count('lost')).toBe(1);
        expect(h.count('win')).toBe(0);
      }
      if (session === 'ready') expect(h.count('start')).toBe(0);
      h.controller.dispose();
    }
  });
});

// ---------------------------------------------------------------------------
// Dematerialization cue and caption (Req 19.9, 34.19)
// ---------------------------------------------------------------------------

describe('dematerialization cue and caption', () => {
  const isInterference = (line: SubtitleLine): boolean => line.text === '[signal interference]';

  it('plays one interference cue and one caption on the episode start tick', () => {
    const rig = makeAudioRig();
    const h = makeHarness({ initialState: dematerializesNow(), audio: rig.engine });
    h.controller.start();
    h.step(110); // Discarded first frame.
    expect(rig.played).toEqual([]);
    h.step(110); // The dematerializing tick.

    expect(h.controller.getState().ghostStatus).toBe('dematerialized');
    expect(h.controller.getState().session).toBe('playing');
    expect(rig.played).toEqual(['interference']);
    expect(h.captions.filter(isInterference)).toHaveLength(1);
    expect(rig.engine.activeNodeCount()).toBeGreaterThan(0);

    h.controller.dispose();
    expect(rig.engine.activeNodeCount()).toBe(0);
    expect(h.frames.pendingCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('plays no second cue or caption on a consecutive dematerialized tick', () => {
    const rig = makeAudioRig();
    const h = makeHarness({ initialState: dematerializesTwice(), audio: rig.engine });
    h.controller.start();
    h.step(110);
    h.step(110);
    expect(h.controller.getState().ghostStatus).toBe('dematerialized');
    expect(rig.played).toEqual(['interference']);
    h.step(110);
    expect(h.controller.getState().ghostStatus).toBe('dematerialized');
    expect(h.controller.getState().lastEvents).toEqual([]);
    expect(rig.played).toEqual(['interference']);
    expect(h.captions.filter(isInterference)).toHaveLength(1);
    h.step(110);
    expect(h.controller.getState().ghostStatus).toBe('lethal');
    expect(rig.played).toEqual(['interference']);

    h.controller.dispose();
    expect(rig.engine.activeNodeCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps the caption when sound is absent and leaves the engine and callbacks unchanged', () => {
    const run = (withAudio: boolean) => {
      const rig = withAudio ? makeAudioRig() : null;
      const h = makeHarness({
        initialState: dematerializesTwice(),
        ...(rig !== null ? { audio: rig.engine } : {}),
      });
      h.controller.start();
      const states: SnakeState[] = [];
      for (let i = 0; i < 6; i += 1) {
        h.step(110);
        states.push(structuredClone(h.controller.getState()));
      }
      h.controller.dispose();
      return { order: h.order, statuses: h.statuses, captions: h.captions, states };
    };
    const withAudio = run(true);
    const withoutAudio = run(false);
    expect(withoutAudio.captions.filter(isInterference)).toHaveLength(1);
    expect(withAudio.states).toEqual(withoutAudio.states);
    expect(withAudio.order).toEqual(withoutAudio.order);
    expect(withAudio.statuses).toEqual(withoutAudio.statuses);
    expect(withAudio.captions).toEqual(withoutAudio.captions);
  });

  it('produces the same engine states as the pure engine, with or without audio', () => {
    const rig = makeAudioRig();
    const h = makeHarness({ initialState: dematerializesTwice(), audio: rig.engine });
    let expected = dematerializesTwice();
    h.controller.start();
    h.step(110); // Discarded frame: no tick.
    expect(h.controller.getState()).toEqual(expected);
    for (let i = 0; i < 3; i += 1) {
      h.step(110);
      expected = step(expected, { kind: 'tick' }, CFG);
      expect(h.controller.getState()).toEqual(expected);
    }
    h.controller.dispose();
  });
});

// ---------------------------------------------------------------------------
// Reveal text (integration): atmospheric narrative, never "Code unavailable" (Req 19.9)
// ---------------------------------------------------------------------------
//
// Integration change: the original tests asserted "Hidden file recovered. Code unavailable." for a win
// without a hidden code. The integrated game must never show that sentence, so the reveal is now the
// narrative pair (the impossible date and the Tape 01 secret sentence). A supplied code is still shown as
// given, and the labelled placeholder is still recognised only in standalone mode.

describe('reveal text and the production reward restriction', () => {
  function revealTexts(h: Harness): Set<string> {
    return new Set(h.views.flatMap((v) => (v.finale !== undefined ? [v.finale.revealText] : [])));
  }

  it('shows only the narrative reveal in English when no hidden code is supplied', () => {
    const h = makeHarness({ initialState: winnable() });
    h.controller.start();
    playToFirstTick(h, 110);
    finishFinale(h);
    expect([...revealTexts(h)]).toEqual([narrativeRevealText('en')]);
    expect(narrativeRevealText('en')).toBe('31-09-98\nNO ONE LEAVES CLEAN');
    expect([...revealTexts(h)].join(' ')).not.toMatch(/code unavailable/i);
    h.controller.dispose();
  });

  it('shows only the narrative reveal in Spanish when the language is Spanish', () => {
    const h = makeHarness({ initialState: winnable(), language: 'es' });
    h.controller.start();
    playToFirstTick(h, 110);
    finishFinale(h);
    expect([...revealTexts(h)]).toEqual(['31-09-98\nNADIE SALE SIN MANCHAS']);
    expect(h.views.every((v) => v.language === 'es')).toBe(true);
    h.controller.dispose();
  });

  it('shows only the labelled placeholder in standalone mode with the placeholder code', () => {
    const h = makeHarness({ initialState: winnable(), hiddenCode: SNAKE_PLACEHOLDER_CODE, standalone: true });
    h.controller.start();
    playToFirstTick(h, 110);
    finishFinale(h);
    expect([...revealTexts(h)]).toEqual([FINALE_TEXT.placeholderCode]);
    h.controller.dispose();
  });

  it('never invents a code when the hidden code is empty or whitespace', () => {
    for (const hiddenCode of [undefined, '', '   ']) {
      const h = makeHarness({ initialState: winnable(), hiddenCode, standalone: false });
      h.controller.start();
      playToFirstTick(h, 110);
      finishFinale(h);
      expect([...revealTexts(h)]).toEqual([narrativeRevealText('en')]);
      h.controller.dispose();
    }
  });
});

// ---------------------------------------------------------------------------
// Finale completion signal (integration): the host waits for it before leaving the game
// ---------------------------------------------------------------------------

describe('finale completion signal', () => {
  it('fires once, after the win callback and the finale start, when the finale timeline ends', () => {
    const h = makeHarness({ initialState: winnable() });
    h.controller.start();
    playToFirstTick(h, 110);
    expect(h.order).toEqual(['start', 'win:100', 'finale:true']);
    expect(h.count('finaleComplete')).toBe(0);
    finishFinale(h);
    expect(h.order).toEqual(['start', 'win:100', 'finale:true', 'finale:false', 'finaleComplete']);
    h.step(1000);
    expect(h.count('finaleComplete')).toBe(1);
    h.controller.dispose();
  });

  it('fires once when the finale is skipped by Enter, Space or the skip method', () => {
    for (const how of ['Enter', 'Space', 'method'] as const) {
      const h = makeHarness({ initialState: winnable() });
      h.controller.start();
      playToFirstTick(h, 110);
      expect(h.count('finaleComplete')).toBe(0);
      if (how === 'method') h.controller.skipFinale();
      else h.press(how);
      expect(h.count('finaleComplete')).toBe(1);
      h.controller.skipFinale();
      h.press('Enter');
      finishFinale(h);
      expect(h.count('finaleComplete')).toBe(1);
      h.controller.dispose();
    }
  });

  it('fires also with a reduced finale (reduced distortion)', () => {
    const h = makeHarness({
      initialState: winnable(),
      getSettings: () => ({ reducedMotion: false, reducedDistortion: true }),
    });
    h.controller.start();
    playToFirstTick(h, 110);
    finishFinale(h);
    expect(h.count('finaleComplete')).toBe(1);
    h.controller.dispose();
  });

  it('never fires for a loss and never fires on dispose', () => {
    const lost = makeHarness({ initialState: wallBound() });
    lost.controller.start();
    lost.press('Enter');
    for (let i = 0; i < 40; i += 1) lost.step(150);
    expect(lost.count('lost')).toBe(1);
    expect(lost.count('finaleComplete')).toBe(0);
    lost.controller.dispose();

    const won = makeHarness({ initialState: winnable() });
    won.controller.start();
    playToFirstTick(won, 110);
    won.controller.dispose();
    expect(won.count('finaleComplete')).toBe(0);
  });

  it('freezes the engine after the win: later keys and frames never change the state', () => {
    const h = makeHarness({ initialState: winnable() });
    h.controller.start();
    playToFirstTick(h, 110);
    const frozen = h.controller.getState();
    expect(frozen.session).toBe('won');
    h.press('ArrowUp');
    h.press('ArrowLeft');
    finishFinale(h);
    h.press('ArrowDown');
    expect(h.controller.getState()).toEqual(frozen);
    expect(h.count('win')).toBe(1);
    h.controller.dispose();
  });
});

// ---------------------------------------------------------------------------
// Music after a React StrictMode effect replay (integration audio fix)
// ---------------------------------------------------------------------------
//
// SnakeView keeps the engine state and the run flags in refs, so when React StrictMode replays the mount effect a
// second controller takes over a run that is already playing. It never saw the ready -> playing transition that
// starts the music, so before the fix the replayed run was silent apart from event cues.

describe('a controller that takes over a started run resumes the procedural music', () => {
  const isNote = (id: string): boolean => id.endsWith('-note');

  it('plays music notes after the replay, without a second start callback', () => {
    const stateRef = { current: init(5, CFG) };
    const runFlags = { startNotified: false, endNotified: false };
    let starts = 0;
    const first = makeHarness({ stateRef, runFlags, onStart: () => (starts += 1) });
    first.controller.start();
    first.press('Enter');
    expect(stateRef.current.session).toBe('playing');
    first.controller.dispose(); // StrictMode cleanup.

    const rig = makeAudioRig();
    const replay = makeHarness({ stateRef, runFlags, audio: rig.engine, onStart: () => (starts += 1) });
    replay.controller.start();
    replay.press('Enter'); // Already playing: no new start.
    for (let i = 0; i < 4; i += 1) replay.step(150); // Enough for a note after a possible opening rest.
    expect(starts).toBe(1);
    expect(rig.played.some(isNote)).toBe(true);
    replay.controller.dispose();
  });

  it('does not resume anything for a fresh run (the start transition still starts the music)', () => {
    const rig = makeAudioRig();
    const h = makeHarness({ initialState: dematerializesTwice(), audio: rig.engine });
    h.controller.start();
    h.step(110);
    expect(rig.played.some(isNote)).toBe(false);
    h.controller.dispose();
  });
});

// ---------------------------------------------------------------------------
// Settings are read on every use (Req 7.11)
// ---------------------------------------------------------------------------
//
// Integration change: the original tests used the original global settings store, which is not part of the
// integration (the host application owns the preferences). The same guarantees are checked with an injected
// settings reader: it is read on each frame, and disposing a controller leaves it untouched.

describe('settings are read on every frame and survive a controller dispose', () => {
  it('keeps the injected settings untouched and readable by the next controller', () => {
    const settings = { reducedMotion: true, reducedDistortion: true };
    const snapshot = { ...settings };

    const first = makeHarness({ seed: 1, getSettings: () => settings });
    first.controller.start();
    first.press('Enter');
    first.step(150);
    first.step(150);
    expect(first.views.at(-1)?.settings).toEqual({ reducedMotion: true, reducedDistortion: true });
    first.controller.dispose();
    expect(settings).toEqual(snapshot);

    const second = makeHarness({ seed: 2, getSettings: () => settings });
    second.controller.start();
    expect(second.views.at(-1)?.settings).toEqual({ reducedMotion: true, reducedDistortion: true });
    second.controller.dispose();
    expect(settings).toEqual(snapshot);
  });

  it('applies a settings change on the next frame without restarting the controller', () => {
    const settings = { reducedMotion: false, reducedDistortion: false };
    const h = makeHarness({ seed: 1, getSettings: () => settings });
    h.controller.start();
    expect(h.views.at(-1)?.settings.reducedMotion).toBe(false);
    settings.reducedMotion = true;
    h.step(150);
    expect(h.views.at(-1)?.settings.reducedMotion).toBe(true);
    h.controller.dispose();
  });

  it('applies a language change on the next frame without restarting the controller', () => {
    let language: SnakeLanguage = 'en';
    const h = makeHarness({ seed: 1, getLanguage: () => language });
    h.controller.start();
    expect(h.views.at(-1)?.language).toBe('en');
    language = 'es';
    h.step(150);
    expect(h.views.at(-1)?.language).toBe('es');
    h.controller.dispose();
  });
});
// ---------------------------------------------------------------------------
// Pause rules survive the extraction (Req 3.4)
// ---------------------------------------------------------------------------

describe('pause rules', () => {
  it('pauses on window blur, ignores keys while paused and resumes without catch-up', () => {
    const h = makeHarness({ initialState: wallBound() });
    h.controller.start();
    h.press('Enter');
    h.step(150);
    h.win.fire('blur');
    h.step(5000); // A long pause adds no ticks.
    expect(h.controller.getState().session).toBe('playing');
    h.press('ArrowUp');
    expect(h.controller.getState().queue).toEqual([]);
    h.win.fire('focus');
    h.step(5000); // The first frame after the resume discards its delta.
    expect(h.controller.getState().session).toBe('playing');
    h.step(150);
    expect(h.controller.getState().session).toBe('lost');
    h.controller.dispose();
  });

  it('pauses while the document is hidden and when focus leaves the view', () => {
    const h = makeHarness({ initialState: wallBound() });
    h.controller.start();
    h.press('Enter');
    h.step(150);
    h.doc.visibilityState = 'hidden';
    h.doc.fire('visibilitychange');
    h.step(150);
    h.step(150);
    expect(h.controller.getState().session).toBe('playing');
    h.doc.visibilityState = 'visible';
    h.doc.fire('visibilitychange');
    h.controller.setFocusOut(true);
    h.step(150);
    h.step(150);
    expect(h.controller.getState().session).toBe('playing');
    h.controller.setFocusOut(false);
    h.step(150);
    h.step(150);
    expect(h.controller.getState().session).toBe('lost');
    h.controller.dispose();
  });
});

// ---------------------------------------------------------------------------
// Random operation driver (seeded, no Math.random)
// ---------------------------------------------------------------------------

function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const RANDOM_KEYS = ['Enter', 'Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'];
const RANDOM_FRAME_MS = [16, 110, 150, 400, 1500];

/** One random operation: a key press, a frame, a pause toggle or a focus change. */
function randomOp(h: Harness, next: () => number): void {
  const roll = next();
  if (roll < 0.45) {
    h.press(RANDOM_KEYS[Math.floor(next() * RANDOM_KEYS.length)]);
  } else if (roll < 0.9) {
    h.step(RANDOM_FRAME_MS[Math.floor(next() * RANDOM_FRAME_MS.length)]);
  } else if (roll < 0.95) {
    h.win.fire(next() < 0.5 ? 'blur' : 'focus');
  } else {
    h.controller.setFocusOut(next() < 0.5);
  }
}
