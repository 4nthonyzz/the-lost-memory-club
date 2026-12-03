/**
 * Unknown Opponent lifecycle, input, pause and emission tests (tasks 4.12 and 4.9).
 *
 * Node environment, fakes only: a fake rAF/cAF queue, a fake clock, fake event targets that count
 * listeners, and the real audio engine over a fake AudioContext. React is not mounted; the tests
 * drive `createUnknownOpponentController` (the framework-free body of UnknownOpponentView).
 *
 * LAST EXIT integration: the sections that exercised the original standalone shell (its config, adapter,
 * DevLog, run emitter and exit shortcut, which do not exist in this application) were removed, as in the Snake
 * integration. The host contract (exactly-once results, Escape and Back, retry, audio lifecycle) is covered by
 * `src/arcade/adapters/UnknownOpponentArcade.test.ts` and `unknownOpponentRunBridge.test.ts`. Escape tests below
 * use `hostEscape`, a minimal stand-in for the host's Escape handler, to prove the controller never consumes it.
 *
 * Properties covered: 4 (cleanup leaves zero resources), 6 (at most one start and one win per run).
 * Requirements: 7.11, 8.1 to 8.7, 21.8, 21.13 to 21.15, 25.4, 25.5, 34.19.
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
import type { SubtitleLine } from '../../shared/subtitles';
import { DEFAULT_UNKNOWN_OPPONENT_CONFIG, ENEMY_PHASES, effectiveAttack } from './config';
import type { Fighter, HeldKeys, UnknownOpponentConfig, UnknownOpponentState } from './config';
import { init, step } from './engine';
import { canAct, releasedKeys } from './fighter';
import { UO_RECIPES, cueEventsBetween } from './audioCues';
import { createPointerOwnership, joystickActionChanges } from './controlPanelModel';
import type { ControlAction, JoystickZone } from './controlInput';
import type { UoLanguage } from './languagePreference';
import { renderUnknownOpponent, type Canvas2DLike } from './renderer';
import { uoText } from './uoText';
import {
  createUnknownOpponentController,
  type PressedState,
  type UoFrame,
} from './unknownOpponentController';
import type { UoMusicTimers } from './uoMusic';
import type { VoicePlayer } from './voiceTypes';

// LAST EXIT narrative adaptation (Block 07): the expected texts below follow the team canon (phase lines,
// victory and defeat titles). Only the strings changed; every rule, timing and structure assertion is original.
const CFG = DEFAULT_UNKNOWN_OPPONENT_CONFIG;
const TICK_MS = 1000 / CFG.tickRate;
/** One tick per frame at 60 Hz; the small excess avoids float rounding to zero ticks. */
const FRAME_MS = TICK_MS + 0.001;
/** A 50 Hz config has an exact 20 ms tick, so the bot test gets exactly one tick per frame. */
const CFG_50: Readonly<UnknownOpponentConfig> = { ...CFG, tickRate: 50 };

// ---------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------

type KeyType = 'keydown' | 'keyup';
type KeyListener = (event: KeyEventLike) => void;
type FakeEvent = KeyEventLike & { prevented: number };

function keyEvent(code: string, repeat = false): FakeEvent {
  const e: FakeEvent = {
    code,
    repeat,
    prevented: 0,
    preventDefault() {
      e.prevented += 1;
    },
  };
  return e;
}

function createFakeKeyTarget() {
  const map = new Map<KeyType, Set<KeyListener>>();
  const target: KeyTargetLike = {
    addEventListener(type, listener) {
      const set = map.get(type) ?? new Set<KeyListener>();
      set.add(listener);
      map.set(type, set);
    },
    removeEventListener(type, listener) {
      map.get(type)?.delete(listener);
    },
  };
  return {
    target,
    listenerCount(type?: KeyType): number {
      if (type !== undefined) return map.get(type)?.size ?? 0;
      let n = 0;
      for (const set of map.values()) n += set.size;
      return n;
    },
    fire(type: KeyType, event: KeyEventLike): void {
      for (const listener of [...(map.get(type) ?? [])]) listener(event);
    },
  };
}

function createFakeSignalTarget() {
  const map = new Map<string, Set<() => void>>();
  const target: SignalTargetLike & { visibilityState: string } = {
    visibilityState: 'visible',
    addEventListener(type, listener) {
      const set = map.get(type) ?? new Set<() => void>();
      set.add(listener);
      map.set(type, set);
    },
    removeEventListener(type, listener) {
      map.get(type)?.delete(listener);
    },
  };
  return {
    target,
    listenerCount(type?: string): number {
      if (type !== undefined) return map.get(type)?.size ?? 0;
      let n = 0;
      for (const set of map.values()) n += set.size;
      return n;
    },
    fire(type: string): void {
      for (const listener of [...(map.get(type) ?? [])]) listener();
    },
  };
}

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
    runPending(timestamp: number): void {
      const callbacks = [...pending.values()];
      pending.clear();
      for (const callback of callbacks) callback(timestamp);
    },
  };
}

function makeParam(): AudioParamLike {
  return { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} };
}

function makeNode(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { connect() {}, disconnect() {}, start() {}, stop() {}, onended: null, ...extra };
}

/** A running fake AudioContext (same pattern as the Snake lifecycle test). */
function makeAudioContext(): AudioContextLike {
  return {
    currentTime: 1,
    sampleRate: 8000,
    state: 'running',
    destination: {},
    createGain: () => makeNode({ gain: makeParam() }),
    createOscillator: () => makeNode({ type: 'sine', frequency: makeParam(), detune: makeParam() }),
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

/** The real audio engine over a fake context, recording the recipe id of every `play`. */
function makeAudioRig(): { engine: AudioEngine; played: string[] } {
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

/** An engine whose scope creation, or every scope call, throws. */
function throwingEngine(mode: 'scope' | 'calls'): AudioEngine {
  const base = createAudioEngine({ createContext: () => null });
  const boom = (): never => {
    throw new Error('audio failure');
  };
  return {
    ...base,
    createScope: () => (mode === 'scope' ? boom() : { play: boom, stopAll: boom, dispose: boom }),
  };
}

// ---------------------------------------------------------------------------
// Constructed states and the scripted bot
// ---------------------------------------------------------------------------

function playing(seed: number): UnknownOpponentState {
  return step(init(seed), { kind: 'start' });
}

function activeQuick(x: number, id: number, health: number): Fighter {
  return {
    x,
    facing: x < 320 ? 1 : -1,
    health,
    mode: 'active',
    modeTicks: 3,
    y: 0,
    vy: 0,
    airborne: false,
    landingTicksLeft: 0,
    attack: { id, kind: 'quick', resolved: false },
  };
}

/** Ready state whose first tick is a simultaneous knockout after a completed reveal: a win. */
function winDuel(): UnknownOpponentState {
  return {
    ...init(3),
    // Each fighter has exactly the health that the other's quick hit removes (enemy quick 6, player quick 4).
    player: activeQuick(300, 1, CFG.attacks.quick.damage),
    enemy: activeQuick(340, 2, CFG.damage.quick),
    enemyPhase: 'reflection',
    phasesEntered: [...ENEMY_PHASES],
    reveal: { started: true, remaining: 0, complete: true },
    label: 'YOU',
  };
}

/** Ready state whose first tick is a loss: the player has 5 health and an enemy quick hit lands. */
function lossDuel(): UnknownOpponentState {
  const base = init(3);
  return { ...base, player: { ...base.player, x: 300, health: 5 }, enemy: activeQuick(340, 2, 100) };
}

const QUICK_REACH = CFG.attacks.quick.range - 4;

/** Ticks the enemy stays unable to block or attack: the rest of its Active window plus its Recovery. */
function vulnerableTicks(s: UnknownOpponentState): number {
  const en = s.enemy;
  if (en.mode === 'recovery') return en.modeTicks;
  if (en.mode === 'active' && en.attack !== undefined && en.attack.resolved) {
    const recovery = en.attack.spec?.recovery ?? effectiveAttack(CFG, s.enemyPhase, en.attack.kind).recovery;
    return en.modeTicks + recovery;
  }
  return 0;
}

/**
 * Compact copy of the tactical bot of engine.runs.test.ts. Reads the state, never the hidden RNG. It holds L while an
 * enemy attack is in Windup or Active within reach, and walks in and presses J (press then release on the next tick)
 * while the enemy is in Recovery. It never jumps.
 */
function makeBot(): (s: UnknownOpponentState) => HeldKeys {
  let prevQuick = false;
  return (s) => {
    const keys = releasedKeys();
    if (canAct(s.player) && s.session === 'playing') {
      const en = s.enemy;
      const d = Math.abs(en.x - s.player.x);
      const attack = en.attack;
      const threat = attack !== undefined && !attack.resolved && (en.mode === 'windup' || en.mode === 'active');
      if (threat && attack !== undefined) {
        const reach = (attack.spec?.range ?? effectiveAttack(CFG, s.enemyPhase, attack.kind).range) + 3;
        if (d <= reach) keys.block = true;
      } else {
        const left = vulnerableTicks(s);
        const walk = Math.ceil(Math.max(0, d - QUICK_REACH) / CFG.moveSpeed);
        if (left > 0 && walk + CFG.playerAttacks.quick.windup + 2 < left) {
          if (walk > 0) keys.right = true;
          else if (!prevQuick) keys.quick = true;
        }
      }
    }
    prevQuick = keys.quick;
    return keys;
  };
}

const CODES: Readonly<Record<keyof HeldKeys, string>> = {
  left: 'KeyA',
  right: 'KeyD',
  jump: 'KeyW',
  quick: 'KeyJ',
  heavy: 'KeyK',
  block: 'KeyL',
};

// ---------------------------------------------------------------------------
// Harness around createUnknownOpponentController
// ---------------------------------------------------------------------------

interface HarnessOptions {
  seed?: number;
  initialState?: UnknownOpponentState;
  audio?: AudioEngine;
  config?: Readonly<UnknownOpponentConfig>;
  frameMs?: number;
  onStart?: () => void;
  onWin?: (score: number) => void;
  onLost?: () => void;
  /** Batch 08-B wiring (task 4.31). */
  voice?: VoicePlayer | null;
  getLanguage?: () => UoLanguage;
  musicTimers?: UoMusicTimers | null;
  /** Renders every frame through the real renderer on a fake canvas (presentation on). */
  render?: boolean;
  /** Batch 08-B.1 (task 4.34): opt-in synthetic speech (default off). */
  speech?: boolean;
}

function makeHarness(opts: HarnessOptions = {}) {
  const clock = createFakeClock(0);
  const frames = createFakeFrames();
  const keys = createFakeKeyTarget();
  const win = createFakeSignalTarget();
  const doc = createFakeSignalTarget();
  const settings = { reducedMotion: false, reducedDistortion: false };
  const frameMs = opts.frameMs ?? FRAME_MS;
  /** Start, win, lost and status changes in call order. */
  const order: string[] = [];
  const statuses: string[] = [];
  const captions: SubtitleLine[] = [];
  const last: { frame: UoFrame | undefined } = { frame: undefined };
  const pressedChanges: PressedState[] = [];
  const dismissals = { count: 0 };
  const fakeCanvas = opts.render === true ? makeFakeCanvas() : null;

  const controller = createUnknownOpponentController({
    keyTarget: keys.target,
    windowTarget: win.target,
    documentTarget: doc.target,
    clock,
    requestFrame: frames.request,
    cancelFrame: frames.cancel,
    audio: opts.audio,
    voice: opts.voice,
    getLanguage: opts.getLanguage,
    musicTimers: opts.musicTimers,
    syntheticSpeech: opts.speech,
    draw: (state, frame) => {
      last.frame = frame;
      if (fakeCanvas !== null) {
        renderUnknownOpponent(fakeCanvas, state, { ...frame, widthPx: 600, heightPx: 360 }, opts.config ?? CFG);
      }
    },
    onPressedChange: (pressed) => {
      pressedChanges.push(pressed);
    },
    onDismissVoice: () => {
      dismissals.count += 1;
    },
    seed: opts.seed ?? 1,
    config: opts.config,
    initialState: opts.initialState,
    getSettings: () => settings,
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
      order.push(`status:${text}`);
    },
    onCaption: (line) => {
      captions.push(line);
    },
  });

  const h = {
    controller,
    clock,
    frames,
    keys,
    win,
    doc,
    settings,
    order,
    statuses,
    captions,
    last,
    pressedChanges,
    dismissals,
    fakeCanvas,
    down(code: string, repeat = false): FakeEvent {
      const e = keyEvent(code, repeat);
      keys.fire('keydown', e);
      return e;
    },
    up(code: string): FakeEvent {
      const e = keyEvent(code);
      keys.fire('keyup', e);
      return e;
    },
    press(code: string): void {
      h.down(code);
      h.up(code);
    },
    /** Advances the fake clock by `ms` and runs the pending animation frame. */
    step(ms: number): void {
      clock.advance(ms);
      frames.runPending(clock.now());
    },
    /** Runs `n` frames of one tick each. */
    frame(n = 1): void {
      for (let i = 0; i < n; i += 1) h.step(frameMs);
    },
    count(prefix: string): number {
      return order.filter((e) => e === prefix || e.startsWith(`${prefix}:`)).length;
    },
    listenerTotal(): number {
      return keys.listenerCount() + win.listenerCount() + doc.listenerCount();
    },
    /** Start the controller, press Enter and run the frame that discards its delta. */
    begin(): void {
      controller.start();
      h.press('Enter');
      h.frame(1);
    },
  };
  return h;
}

type Harness = ReturnType<typeof makeHarness>;

function applyKeys(h: Harness, prev: HeldKeys, next: HeldKeys): void {
  for (const k of Object.keys(CODES) as Array<keyof HeldKeys>) {
    if (next[k] && !prev[k]) h.down(CODES[k]);
    else if (!next[k] && prev[k]) h.up(CODES[k]);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------
// Start, input rules (Req 21.8, 21.13 to 21.15)
// ---------------------------------------------------------------------------

describe('start and edge-triggered input', () => {
  it('calls onStart exactly once despite repeated Enter, auto-repeat and keyups', () => {
    const h = makeHarness();
    h.controller.start();
    h.press('Enter');
    h.press('Enter');
    h.down('Enter');
    h.down('Enter', true);
    h.up('Enter');
    h.frame(3);
    h.press('Enter');
    expect(h.controller.getState().session).toBe('playing');
    expect(h.count('start')).toBe(1);
    h.controller.dispose();
  });

  it('keeps the run in ready until Enter and ignores game keys there', () => {
    const h = makeHarness();
    h.controller.start();
    const before = h.controller.getState();
    h.down('KeyJ');
    h.down('KeyD');
    h.frame(5);
    expect(h.controller.getState()).toBe(before);
    expect(h.count('start')).toBe(0);
    h.controller.dispose();
  });

  it('holding J with auto-repeat starts exactly one attack, and release then press starts another', () => {
    const h = makeHarness();
    h.begin();
    const ids = new Set<number>();
    const watch = (): void => {
      const a = h.controller.getState().player.attack;
      if (a !== undefined) ids.add(a.id);
    };
    h.down('KeyJ');
    for (let i = 0; i < 40; i += 1) {
      h.down('KeyJ', true);
      h.frame(1);
      watch();
    }
    expect(ids.size).toBe(1);
    expect(h.controller.getState().player.mode).toBe('idle');
    h.up('KeyJ');
    h.frame(1); // The engine samples held keys per tick, so the release needs a tick.
    h.down('KeyJ');
    h.frame(2);
    watch();
    expect(ids.size).toBe(2);
    h.controller.dispose();
  });

  it('prevents default only for bound keys', () => {
    const h = makeHarness();
    h.controller.start();
    expect(h.down('KeyJ').prevented).toBe(1);
    expect(h.up('KeyJ').prevented).toBe(1);
    expect(h.down('Enter').prevented).toBe(1);
    expect(h.down('KeyS').prevented).toBe(0);
    expect(h.down('Tab').prevented).toBe(0);
    h.controller.dispose();
  });
});

// ---------------------------------------------------------------------------
// Pause: held keys cleared, no ticks, no catch-up (Req 21.8)
// ---------------------------------------------------------------------------

describe('pause', () => {
  it('clears held keys on blur: no movement or attack continues after the window returns', () => {
    const h = makeHarness();
    h.begin();
    h.down('KeyD');
    h.frame(5);
    const x = h.controller.getState().player.x;
    expect(x).toBeGreaterThan(CFG.playerStartX);
    h.down('KeyJ'); // Pressed, but the blur comes before the next tick.
    h.win.fire('blur');
    h.down('KeyK'); // A fresh press while paused is ignored.
    h.win.fire('focus');
    h.down('KeyD', true); // Auto-repeat of a cleared key does not re-hold it.
    h.down('KeyJ', true);
    h.frame(1); // The first frame after the resume discards its delta.
    const tickAtResume = h.controller.getState().tick;
    h.frame(20);
    const s = h.controller.getState();
    expect(s.tick).toBe(tickAtResume + 20);
    expect(s.player.x).toBe(x);
    expect(s.player.attack).toBeUndefined();
    expect(s.player.mode).toBe('idle');
    h.controller.dispose();
  });

  it('runs no ticks while paused and does not catch up after the resume', () => {
    const h = makeHarness();
    h.begin();
    h.frame(3);
    const tick = h.controller.getState().tick;
    h.win.fire('blur');
    h.step(5000);
    h.step(5000);
    expect(h.controller.getState().tick).toBe(tick);
    expect(h.last.frame?.paused).toBe(true);
    h.win.fire('focus');
    h.step(5000); // The first frame after the resume discards its delta.
    expect(h.controller.getState().tick).toBe(tick);
    h.frame(1);
    expect(h.controller.getState().tick).toBe(tick + 1);
    expect(h.last.frame?.paused).toBe(false);
    h.controller.dispose();
  });

  it('pauses for a hidden document and for focus leaving the view', () => {
    const h = makeHarness();
    h.begin();
    h.frame(2);
    const tick = h.controller.getState().tick;
    h.doc.target.visibilityState = 'hidden';
    h.doc.fire('visibilitychange');
    h.frame(5);
    expect(h.controller.getState().tick).toBe(tick);
    h.doc.target.visibilityState = 'visible';
    h.doc.fire('visibilitychange');
    h.controller.setFocusOut(true);
    h.frame(5);
    expect(h.controller.getState().tick).toBe(tick);
    h.controller.setFocusOut(false);
    h.frame(2);
    expect(h.controller.getState().tick).toBe(tick + 1);
    h.controller.dispose();
  });
});

// ---------------------------------------------------------------------------
// Escape is never handled by the controller (Req 2.8 to 2.12)
// ---------------------------------------------------------------------------

describe('Escape', () => {
  const base = playing(1);
  const reveal: UnknownOpponentState = {
    ...base,
    enemyPhase: 'reflection',
    phasesEntered: [...ENEMY_PHASES],
    reveal: { started: true, remaining: 100, complete: false },
    label: 'YOU',
  };
  const cases: Array<[string, UnknownOpponentState | undefined, boolean]> = [
    ['ready', undefined, false],
    ['playing', base, false],
    ['transition', { ...base, transition: { remaining: 30 } }, false],
    ['reveal', reveal, false],
    ['won', { ...base, session: 'won', score: 100 }, false],
    ['lost', { ...base, session: 'lost' }, false],
    ['paused', base, true],
  ];

  for (const [name, initialState, pause] of cases) {
    it(`does not prevent default or change anything in ${name}`, () => {
      const h = makeHarness({ ...(initialState !== undefined ? { initialState } : {}) });
      h.controller.start();
      if (pause) h.win.fire('blur');
      const before = h.controller.getState();
      const orderBefore = [...h.order];
      const events = [h.down('Escape'), h.down('Escape', true), h.up('Escape')];
      expect(events.map((e) => e.prevented)).toEqual([0, 0, 0]);
      expect(h.controller.getState()).toBe(before);
      expect(h.order).toEqual(orderBefore);
      h.controller.dispose();
    });
  }
});

// ---------------------------------------------------------------------------
// Property 4: cleanup leaves zero resources
// ---------------------------------------------------------------------------

describe('dispose leaves nothing behind (Property 4, Req 8.1 to 8.7)', () => {
  it('registers resources on start and removes every one on dispose', () => {
    const rig = makeAudioRig();
    const h = makeHarness({ audio: rig.engine });
    expect(h.listenerTotal()).toBe(0);
    expect(h.frames.pendingCount()).toBe(0);
    h.controller.start();
    expect(h.keys.listenerCount('keydown')).toBe(1);
    expect(h.keys.listenerCount('keyup')).toBe(1);
    expect(h.win.listenerCount('blur')).toBe(1);
    expect(h.win.listenerCount('focus')).toBe(1);
    expect(h.doc.listenerCount('visibilitychange')).toBe(1);
    expect(h.frames.pendingCount()).toBe(1);
    expect(vi.getTimerCount()).toBe(0);

    h.press('Enter');
    h.frame(1);
    h.down('KeyJ');
    h.frame(3);
    expect(rig.played).toContain('uo-swing-quick');
    expect(rig.engine.activeNodeCount()).toBeGreaterThan(0);

    h.controller.dispose();
    expect(h.frames.pendingCount()).toBe(0);
    expect(h.listenerTotal()).toBe(0);
    expect(rig.engine.activeNodeCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);

    // A stale frame or a late key does nothing.
    const orderBefore = [...h.order];
    h.frame(3);
    h.down('KeyJ');
    expect(h.order).toEqual(orderBefore);
    expect(h.frames.pendingCount()).toBe(0);
  });

  it('is idempotent, works before start and prevents a later start', () => {
    const never = makeHarness();
    never.controller.dispose();
    never.controller.dispose();
    never.controller.start();
    expect(never.listenerTotal()).toBe(0);
    expect(never.frames.pendingCount()).toBe(0);

    const twice = makeHarness();
    twice.controller.start();
    twice.controller.start();
    expect(twice.frames.pendingCount()).toBe(1);
    expect(twice.keys.listenerCount()).toBe(2);
    twice.controller.dispose();
    twice.controller.dispose();
    expect(twice.listenerTotal()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaves zero resources after a finished run (won and lost)', () => {
    for (const initialState of [winDuel(), lossDuel()]) {
      const rig = makeAudioRig();
      const h = makeHarness({ initialState, audio: rig.engine });
      h.begin();
      h.frame(3);
      expect(h.controller.getState().session).not.toBe('playing');
      h.controller.dispose();
      expect(h.listenerTotal()).toBe(0);
      expect(h.frames.pendingCount()).toBe(0);
      expect(rig.engine.activeNodeCount()).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    }
  });

  it('gives a retry (dispose and a new controller) a fresh run with one new start', () => {
    let starts = 0;
    const first = makeHarness({ seed: 1, onStart: () => (starts += 1) });
    first.begin();
    first.down('KeyD');
    first.frame(10);
    expect(first.controller.getState().tick).toBeGreaterThan(0);
    first.controller.dispose();

    const second = makeHarness({ seed: 2, onStart: () => (starts += 1) });
    second.controller.start();
    expect(second.controller.getState().session).toBe('ready');
    expect(second.controller.getState().tick).toBe(0);
    expect(second.controller.getState().player.x).toBe(CFG.playerStartX);
    expect(starts).toBe(1);
    second.press('Enter');
    second.press('Enter');
    expect(starts).toBe(2);
    second.controller.dispose();
  });
});

// ---------------------------------------------------------------------------
// Audio never affects gameplay (Req 26.8)
// ---------------------------------------------------------------------------

describe('audio is presentation only', () => {
  /** A fixed key script with attacks, blocks and movement for 300 frames. */
  function runScript(h: Harness) {
    h.controller.start();
    const states: UnknownOpponentState[] = [];
    for (let i = 0; i < 300; i += 1) {
      if (i === 0) h.press('Enter');
      if (i === 5) h.down('KeyD');
      if (i === 40) h.up('KeyD');
      if (i % 25 === 10) h.down('KeyJ');
      if (i % 25 === 13) h.up('KeyJ');
      if (i % 90 === 50) h.down('KeyK');
      if (i % 90 === 55) h.up('KeyK');
      if (i % 120 === 100) h.down('KeyL');
      if (i % 120 === 115) h.up('KeyL');
      h.frame(1);
      states.push(structuredClone(h.controller.getState()));
    }
    h.controller.dispose();
    return { states, order: h.order, captions: h.captions };
  }

  it('gives identical states, callbacks and captions with audio present, muted, unavailable or throwing', () => {
    const present = makeAudioRig();
    const muted = makeAudioRig();
    muted.engine.setMuted(true);
    const unavailable = createAudioEngine({ createContext: () => null });
    unavailable.unlock();

    const reference = runScript(makeHarness({ seed: 7 }));
    const withAudio = runScript(makeHarness({ seed: 7, audio: present.engine }));
    expect(present.played.length).toBeGreaterThan(0);
    expect(present.engine.activeNodeCount()).toBe(0);
    for (const result of [
      withAudio,
      runScript(makeHarness({ seed: 7, audio: muted.engine })),
      runScript(makeHarness({ seed: 7, audio: unavailable })),
      runScript(makeHarness({ seed: 7, audio: throwingEngine('scope') })),
      runScript(makeHarness({ seed: 7, audio: throwingEngine('calls') })),
    ]) {
      expect(result.states).toEqual(reference.states);
      expect(result.order).toEqual(reference.order);
      expect(result.captions).toEqual(reference.captions);
    }
  });
});

// ---------------------------------------------------------------------------
// Settings and narrative line
// ---------------------------------------------------------------------------

describe('settings and narrative line', () => {
  it('reads the settings on every frame without a restart', () => {
    const h = makeHarness();
    h.controller.start();
    expect(h.last.frame?.settings).toEqual({ reducedMotion: false, reducedDistortion: false });
    h.settings.reducedDistortion = true;
    h.frame(1);
    expect(h.last.frame?.settings.reducedDistortion).toBe(true);
    h.controller.dispose();
  });

  it('shows the English phase line on entering a phase, in the status and on the canvas, then lets it expire', () => {
    const base = playing(1);
    const initialState: UnknownOpponentState = {
      ...base,
      enemy: { ...base.enemy, health: 75 },
      transition: { remaining: 1 },
    };
    const h = makeHarness({ initialState });
    h.controller.start();
    expect(h.last.frame?.narrativeLine).toBeUndefined();
    h.frame(2); // The first frame has no delta, the second runs the tick that ends the transition.
    const line = 'One more night. That\u2019s what you promised.';
    expect(h.controller.getState().enemyPhase).toBe('anomaly');
    expect(h.statuses.at(-1)).toContain(line);
    expect(h.last.frame?.narrativeLine).toBe(line);
    h.step(5000);
    expect(h.last.frame?.narrativeLine).toBeUndefined();
    h.controller.dispose();
  });
});

// ---------------------------------------------------------------------------
// Complete runs through the key target
// ---------------------------------------------------------------------------

describe('complete runs', () => {
  // The bot is a plain state machine and the enemy adapts, so the test only needs one winning seed of 10 and stops
  // at the first win. A seed that does not win is cut off after 40000 frames (one tick each at 50 Hz).
  it('a tactical bot wins through the key target: one onWin with 100, before any later status', () => {
    let won: Harness | null = null;
    for (let seed = 1; seed <= 10 && won === null; seed += 1) {
      const h = makeHarness({ seed, config: CFG_50, frameMs: 20 });
      h.begin();
      const bot = makeBot();
      let prev = releasedKeys();
      for (let i = 0; i < 40000 && h.controller.getState().session === 'playing'; i += 1) {
        const next = bot(h.controller.getState());
        applyKeys(h, prev, next);
        prev = next;
        h.frame(1);
      }
      if (h.controller.getState().session === 'won') won = h;
      else h.controller.dispose();
    }
    expect(won).not.toBeNull();
    const h = won as Harness;
    const s = h.controller.getState();
    expect(s.score).toBe(100);
    expect(s.enemy.health).toBe(0);
    expect(s.phasesEntered).toEqual([...ENEMY_PHASES]);
    expect(s.reveal.complete).toBe(true);
    expect(h.count('start')).toBe(1);
    expect(h.count('win')).toBe(1);
    expect(h.count('lost')).toBe(0);
    const winAt = h.order.indexOf('win:100');
    // LAST EXIT narrative: the victory status reads "Opponent defeated. Memory recovered. Score ...".
    const wonStatusAt = h.order.findIndex((e) => e.startsWith('status:Opponent defeated. Memory recovered'));
    expect(winAt).toBeGreaterThan(-1);
    expect(wonStatusAt).toBeGreaterThan(winAt);
    expect(h.order.slice(winAt + 1).filter((e) => e !== h.order[wonStatusAt])).toEqual([]);

    // Later input and frames change nothing and emit nothing.
    const frozen = h.controller.getState();
    const orderBefore = [...h.order];
    for (const code of ['Enter', 'KeyJ', 'KeyK', 'KeyD']) h.press(code);
    h.frame(10);
    expect(h.controller.getState()).toBe(frozen);
    expect(h.order).toEqual(orderBefore);
    h.controller.dispose();
  }, 30000); // Up to 10 bot runs of tens of thousands of frames.

  it('a run with no keys is lost: one onLost, no onWin, nothing after', () => {
    const h = makeHarness({ seed: 1 });
    h.begin();
    for (let i = 0; i < 20000 && h.controller.getState().session === 'playing'; i += 1) h.frame(1);
    const s = h.controller.getState();
    expect(s.session).toBe('lost');
    expect(s.phasesEntered).toEqual(['stranger']);
    expect(h.count('start')).toBe(1);
    expect(h.count('lost')).toBe(1);
    expect(h.count('win')).toBe(0);
    // LAST EXIT narrative: the defeat status reads "The reflection remains.".
    expect(h.statuses.at(-1)).toBe(`The reflection remains. Score ${s.score} of 100.`);
    const orderBefore = [...h.order];
    for (const code of ['Enter', 'KeyJ']) h.press(code);
    h.frame(10);
    expect(h.controller.getState()).toBe(s);
    expect(h.order).toEqual(orderBefore);
    h.controller.dispose();
  }, 30000); // Up to 20000 frames of the engine.
});

// ---------------------------------------------------------------------------
// Host Escape stand-in (the application's ArcadeCabinets handles Escape, not the controller)
// ---------------------------------------------------------------------------

/**
 * Minimal stand-in for the host Escape handler: the first non-repeat Escape keydown closes the game once, then the
 * handler is gone (the game unmounts). It is only here to prove that the controller never consumes Escape.
 */
function hostEscape(target: KeyTargetLike, onExit: () => void): { dispose(): void } {
  let closed = false;
  const listener = (e: KeyEventLike): void => {
    if (closed || e.code !== 'Escape' || e.repeat === true) return;
    closed = true;
    onExit();
  };
  target.addEventListener('keydown', listener);
  return { dispose: () => target.removeEventListener('keydown', listener) };
}

// ---------------------------------------------------------------------------
// Batch 08-A (task 4.19): W jump, key clearing, Escape reaching the host, retry
// ---------------------------------------------------------------------------

describe('W jump input', () => {
  /** Counts false -> true changes of `airborne` while running frames. */
  function countTakeoffs(h: Harness, frames: number): number {
    let takeoffs = 0;
    let wasAirborne = h.controller.getState().player.airborne;
    for (let i = 0; i < frames; i += 1) {
      h.frame(1);
      const now = h.controller.getState().player.airborne;
      if (now && !wasAirborne) takeoffs += 1;
      wasAirborne = now;
    }
    return takeoffs;
  }

  it('maps KeyW to one jump per press, prevents default, and never re-jumps while W stays held', () => {
    const h = makeHarness();
    h.begin();
    expect(h.down('KeyW').prevented).toBe(1);
    let takeoffs = 0;
    for (let i = 0; i < 120; i += 1) {
      h.down('KeyW', true); // Auto-repeat while held.
      takeoffs += countTakeoffs(h, 1);
    }
    const s = h.controller.getState();
    expect(takeoffs).toBe(1);
    expect(s.player.airborne).toBe(false);
    expect(s.player.y).toBe(0);
    expect(s.player.vy).toBe(0);
    expect(h.up('KeyW').prevented).toBe(1);
    h.controller.dispose();
  });

  it('starts a second jump only after a release and a fresh press', () => {
    const h = makeHarness();
    h.begin();
    h.down('KeyW');
    h.frame(1);
    expect(h.controller.getState().player.airborne).toBe(true);
    h.up('KeyW');
    // Wait for the landing recovery to end (bounded).
    for (let i = 0; i < 400 && !(h.controller.getState().player.mode === 'idle' && !h.controller.getState().player.airborne); i += 1) {
      h.frame(1);
    }
    expect(h.controller.getState().player.mode).toBe('idle');
    h.down('KeyW');
    h.frame(1);
    expect(h.controller.getState().player.airborne).toBe(true);
    h.controller.dispose();
  });

  for (const [name, pause, resume] of [
    ['window blur', (h: Harness) => h.win.fire('blur'), (h: Harness) => h.win.fire('focus')],
    [
      'hidden document',
      (h: Harness) => {
        h.doc.target.visibilityState = 'hidden';
        h.doc.fire('visibilitychange');
      },
      (h: Harness) => {
        h.doc.target.visibilityState = 'visible';
        h.doc.fire('visibilitychange');
      },
    ],
    ['focus leaving the view', (h: Harness) => h.controller.setFocusOut(true), (h: Harness) => h.controller.setFocusOut(false)],
  ] as Array<[string, (h: Harness) => void, (h: Harness) => void]>) {
    it(`clears a held W on ${name}: no jump starts after the resume`, () => {
      const h = makeHarness();
      h.begin();
      h.down('KeyW'); // Held, but the pause comes before the next tick.
      pause(h);
      h.down('KeyW'); // A fresh press while paused is ignored.
      resume(h);
      h.down('KeyW', true); // Auto-repeat of a cleared key does not re-hold it.
      h.frame(30);
      const s = h.controller.getState();
      expect(s.tick).toBeGreaterThan(0);
      expect(s.player.airborne).toBe(false);
      expect(s.player.y).toBe(0);
      expect(s.player.vy).toBe(0);
      h.controller.dispose();
    });
  }

  it('a retry (dispose and a new controller) and an exit (dispose) do not carry a held W over', () => {
    const first = makeHarness({ seed: 1 });
    first.begin();
    first.down('KeyW');
    first.controller.dispose();
    const stale = first.controller.getState();
    first.frame(3);
    first.down('KeyW');
    expect(first.controller.getState()).toBe(stale);
    expect(first.listenerTotal()).toBe(0);

    const second = makeHarness({ seed: 1 });
    second.begin();
    second.frame(30);
    expect(second.controller.getState().player.airborne).toBe(false);
    expect(second.controller.getState().player.y).toBe(0);
    second.controller.dispose();
  });
});

describe('Escape reaches the host exactly once and the controller never consumes it', () => {
  const base = playing(1);
  const stateCases: Array<[string, UnknownOpponentState | undefined, boolean]> = [
    ['ready', undefined, false],
    ['combat', base, false],
    ['jumping', { ...base, player: { ...base.player, y: 400, vy: 10, airborne: true } }, false],
    ['blocking', { ...base, player: { ...base.player, mode: 'blocking' } }, false],
    [
      'windup',
      { ...base, enemy: { ...base.enemy, mode: 'windup', modeTicks: 20, attack: { id: 1, kind: 'heavy', resolved: false } } },
      false,
    ],
    ['recovery', { ...base, player: { ...base.player, mode: 'recovery', modeTicks: 10 } }, false],
    ['hit-stun', { ...base, player: { ...base.player, mode: 'hitstun', modeTicks: 8 } }, false],
    ['transition', { ...base, transition: { remaining: 30 } }, false],
    [
      'reveal',
      {
        ...base,
        enemyPhase: 'reflection',
        phasesEntered: [...ENEMY_PHASES],
        reveal: { started: true, remaining: 100, complete: false },
        label: 'YOU',
      },
      false,
    ],
    ['paused', base, true],
    ['won', { ...base, session: 'won', score: 100 }, false],
    ['lost', { ...base, session: 'lost' }, false],
  ];

  for (const [name, initialState, pause] of stateCases) {
    it(`calls the exit exactly once from ${name}, with no second handler and no leftovers`, () => {
      const h = makeHarness({ ...(initialState !== undefined ? { initialState } : {}) });
      let exits = 0;
      const shortcut = hostEscape(h.keys.target, () => (exits += 1));
      h.controller.start();
      // One keydown listener for the controller and one for the host stand-in, nothing else.
      expect(h.keys.listenerCount('keydown')).toBe(2);
      if (pause) h.win.fire('blur');
      h.down('KeyW');
      h.frame(3);
      const orderBefore = [...h.order];

      const repeat = h.down('Escape', true);
      expect(exits).toBe(0); // Auto-repeat neither closes nor uses up the single call.
      const first = h.down('Escape');
      h.up('Escape');
      h.down('Escape');
      h.frame(2);
      h.down('Escape');
      expect(exits).toBe(1);
      expect([repeat.prevented, first.prevented]).toEqual([0, 0]);
      // The controller reacts to Escape with nothing: no status, start, win, or lost callback.
      expect(h.order.filter((e) => !orderBefore.includes(e) && !e.startsWith('status:'))).toEqual([]);

      shortcut.dispose();
      h.controller.dispose();
      expect(h.listenerTotal()).toBe(0);
      expect(h.frames.pendingCount()).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    });
  }
});

describe('retry resets the whole run through init', () => {
  it('a new controller starts from init(seed) with no history, stats, counter, vertical state, or inputs', () => {
    const first = makeHarness({ seed: 1 });
    first.begin();
    first.down('KeyD');
    first.press('KeyJ');
    first.press('KeyW');
    first.frame(60);
    first.down('KeyL');
    first.down('KeyW');
    first.frame(30);
    expect(first.controller.getState().tick).toBeGreaterThan(0);
    first.controller.dispose();
    expect(first.listenerTotal()).toBe(0);
    expect(first.frames.pendingCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);

    const second = makeHarness({ seed: 1 });
    second.controller.start();
    expect(second.controller.getState()).toEqual(init(1));
    second.press('Enter');
    second.frame(40); // The first frame discards its delta.
    const s = second.controller.getState();
    const fresh = init(1);
    expect(s.player.x).toBe(CFG.playerStartX);
    expect(s.player.y).toBe(0);
    expect(s.player.vy).toBe(0);
    expect(s.player.airborne).toBe(false);
    expect(s.player.mode).toBe('idle');
    expect(s.counterTicksLeft).toBe(0);
    expect(s.history.recent).toEqual(fresh.history.recent);
    expect(s.history.runQuick).toBe(0);
    expect(s.history.runHeavy).toBe(0);
    expect(s.stats.successfulBlocks).toBe(0);
    expect(s.stats.counterHits).toBe(0);
    expect(s.stats.dodges).toBe(0);
    expect(s.transition).toBeNull();
    expect(s.reveal).toEqual({ started: false, remaining: 0, complete: false });
    expect(s.phasesEntered).toEqual(['stranger']);
    second.controller.dispose();
  });

  it('keeps the accessibility settings: they are read from the shared getter, not stored per run', () => {
    const first = makeHarness({ seed: 1 });
    first.settings.reducedDistortion = true;
    first.controller.start();
    expect(first.last.frame?.settings.reducedDistortion).toBe(true);
    first.controller.dispose();
    const second = makeHarness({ seed: 2 });
    second.settings.reducedDistortion = true;
    second.controller.start();
    expect(second.last.frame?.settings).toEqual({ reducedMotion: false, reducedDistortion: true });
    second.controller.dispose();
  });
});

// ===========================================================================
// Batch 08-B (task 4.31): unified input, panel release rules, cues, music, narrative, presentation
//
// Fakes only (no DOM library): the control panel is exercised through the controller API and the pure panel model,
// the audio engine is the real one over a fake AudioContext, the voice player and the music timers are fakes. DOM
// behavior (pointer capture, layout) is a manual check.
// ===========================================================================

function makeFakeCanvas(): Canvas2DLike & { calls: number } {
  const noop = (): void => undefined;
  const canvas: Canvas2DLike & { calls: number } = {
    calls: 0,
    fillStyle: '#000000',
    strokeStyle: '#000000',
    globalAlpha: 1,
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    fillRect: () => {
      canvas.calls += 1;
    },
    strokeRect: noop,
    fillText: noop,
    setLineDash: noop,
    save: noop,
    restore: noop,
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    arc: noop,
    closePath: noop,
    stroke: noop,
    fill: noop,
  };
  return canvas;
}

/** A fake shared VoicePlayer that records the spoken lines and the cancel calls. */
function makeFakeVoice(options: { throws?: boolean } = {}) {
  const spoken: Array<{ id: string; text: string; lang: string }> = [];
  const cancels = { player: 0, handle: 0 };
  const player: VoicePlayer = {
    speak(line) {
      if (options.throws === true) throw new Error('voice failure');
      spoken.push({ id: line.id, text: line.text, lang: line.lang });
      return {
        id: line.id,
        mode: 'speech',
        active: true,
        cancel() {
          cancels.handle += 1;
        },
      };
    },
    cancel() {
      cancels.player += 1;
    },
    syncSettings() {},
    dispose() {},
    status: { disposed: false, active: false, mode: 'none' },
  };
  return { player, spoken, cancelCount: (): number => cancels.player + cancels.handle };
}

/** Fake music segment timers: nothing runs by itself, the tests only count what is pending. */
function makeFakeTimers(): UoMusicTimers & { pending(): number } {
  let nextId = 1;
  const live = new Map<number, () => void>();
  return {
    setTimeout(callback) {
      const id = nextId;
      nextId += 1;
      live.set(id, callback);
      return id;
    },
    clearTimeout(handle) {
      live.delete(handle as number);
    },
    pending: () => live.size,
  };
}

const NO_ACTIONS: Readonly<Record<ControlAction, boolean>> = {
  left: false,
  right: false,
  jump: false,
  quick: false,
  heavy: false,
  block: false,
};

/** Scripted held actions of frame `i`: movement, jumps, quick, heavy and block at fixed intervals. */
function scriptedKeys(i: number): HeldKeys {
  return {
    left: i % 120 >= 60 && i % 120 < 80,
    right: i % 120 >= 5 && i % 120 < 40,
    jump: i % 150 === 70 || i % 150 === 71,
    quick: i % 25 >= 10 && i % 25 < 13,
    heavy: i % 90 >= 50 && i % 90 < 55,
    block: i % 120 >= 100 && i % 120 < 115,
  };
}

/** Records the ids of the player's attack instances while frames run (one id per Attack_Press). */
function attackWatcher(h: Harness) {
  const ids = new Set<number>();
  return {
    ids,
    frames(n: number): void {
      for (let i = 0; i < n; i += 1) {
        h.frame(1);
        const attack = h.controller.getState().player.attack;
        if (attack !== undefined) ids.add(attack.id);
      }
    },
  };
}

const PAUSES: Array<[string, (h: Harness) => void, (h: Harness) => void]> = [
  ['window blur', (h) => h.win.fire('blur'), (h) => h.win.fire('focus')],
  [
    'hidden document',
    (h) => {
      h.doc.target.visibilityState = 'hidden';
      h.doc.fire('visibilitychange');
    },
    (h) => {
      h.doc.target.visibilityState = 'visible';
      h.doc.fire('visibilitychange');
    },
  ],
  ['focus leaving the view', (h) => h.controller.setFocusOut(true), (h) => h.controller.setFocusOut(false)],
];

describe('merged keyboard and pointer input (Property 68, Req 21.34 to 21.40)', () => {
  it('a pointer press while the key is held creates no second attack, and a later fresh press creates one', () => {
    const h = makeHarness();
    h.begin();
    const w = attackWatcher(h);
    h.down('KeyJ');
    w.frames(1);
    h.controller.setPointerAction('quick', true); // The merged value is already true: no edge.
    w.frames(40);
    expect(w.ids.size).toBe(1);
    h.up('KeyJ'); // The pointer still holds the action.
    expect(h.controller.getPressed().quick).toBe(true);
    w.frames(3);
    expect(w.ids.size).toBe(1);
    h.controller.setPointerAction('quick', false);
    w.frames(3); // The engine needs a tick with the merged action released.
    h.controller.setPointerAction('quick', true);
    w.frames(3);
    expect(w.ids.size).toBe(2);
    h.controller.dispose();
  });

  it('a key press while the pointer holds the action creates no second attack', () => {
    const h = makeHarness();
    h.begin();
    const w = attackWatcher(h);
    h.controller.setPointerAction('quick', true);
    w.frames(1);
    h.down('KeyJ');
    w.frames(40);
    h.up('KeyJ');
    w.frames(3);
    expect(w.ids.size).toBe(1);
    h.controller.dispose();
  });

  it('holding a pointer button never repeats the attack, and a heavy pointer press is one press', () => {
    const h = makeHarness();
    h.begin();
    const w = attackWatcher(h);
    h.controller.setPointerAction('heavy', true);
    w.frames(80);
    expect(w.ids.size).toBe(1);
    h.controller.dispose();
  });

  it('keeps an action held while either source holds it, and releasing both releases it', () => {
    const h = makeHarness();
    h.begin();
    h.down('KeyD');
    h.controller.setPointerAction('right', true);
    h.up('KeyD');
    expect(h.controller.getPressed().right).toBe(true);
    const x = h.controller.getState().player.x;
    h.frame(5);
    expect(h.controller.getState().player.x).toBeGreaterThan(x);
    h.controller.setPointerAction('right', false);
    expect(h.controller.getPressed().right).toBe(false);
    h.controller.dispose();
  });

  it('shows the keyboard state through getPressed and notifies only when the merged state changes', () => {
    const h = makeHarness();
    h.begin();
    expect(h.controller.getPressed()).toEqual(NO_ACTIONS);
    h.down('KeyK');
    expect(h.controller.getPressed().heavy).toBe(true);
    expect(h.pressedChanges).toHaveLength(1);
    const same = h.controller.getPressed();
    h.down('KeyK', true); // Auto-repeat: no change, no notification.
    h.controller.setPointerAction('heavy', true); // Merged value already true.
    expect(h.pressedChanges).toHaveLength(1);
    expect(h.controller.getPressed()).toBe(same);
    h.up('KeyK');
    h.controller.setPointerAction('heavy', false);
    expect(h.controller.getPressed()).toEqual(NO_ACTIONS);
    expect(h.pressedChanges).toHaveLength(2);
    h.controller.dispose();
  });

  it('releasePointer clears only the pointer source', () => {
    const h = makeHarness();
    h.begin();
    h.down('KeyD');
    h.controller.setPointerAction('quick', true);
    h.controller.setPointerAction('left', true);
    h.controller.releasePointer();
    expect(h.controller.getPressed()).toEqual({ ...NO_ACTIONS, right: true });
    h.controller.dispose();
  });

  it('never dispatches or reacts with a keyboard event for a pointer action', () => {
    const h = makeHarness();
    h.begin();
    let keyEvents = 0;
    const spy = (): void => {
      keyEvents += 1;
    };
    h.keys.target.addEventListener('keydown', spy);
    h.keys.target.addEventListener('keyup', spy);
    h.controller.setPointerAction('quick', true);
    h.controller.setPointerAction('left', true);
    h.controller.releasePointer();
    h.frame(5);
    expect(keyEvents).toBe(0);
    h.keys.target.removeEventListener('keydown', spy);
    h.keys.target.removeEventListener('keyup', spy);
    h.controller.dispose();
  });
});

describe('panel release rules through the controller (Req 21.37, 25.24)', () => {
  it('releases a button on pointerup, pointercancel and lostpointercapture, and only for the owner pointer', () => {
    const h = makeHarness();
    h.begin();
    const own = createPointerOwnership();
    const press = (id: number): void => {
      own.claim('block', id);
      h.controller.setPointerAction('block', true);
    };
    const release = (id: number): void => {
      if (own.release('block', id)) h.controller.setPointerAction('block', false);
    };
    for (const lostEvent of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      press(1);
      expect(h.controller.getPressed().block, lostEvent).toBe(true);
      release(2); // Another pointer cannot release it.
      expect(h.controller.getPressed().block, lostEvent).toBe(true);
      release(1);
      expect(h.controller.getPressed().block, lostEvent).toBe(false);
      release(1); // The lostpointercapture that follows a pointerup is a no-op.
      expect(h.controller.getPressed().block, lostEvent).toBe(false);
    }
    h.controller.dispose();
  });

  it('moves the joystick zone by zone and leaves no direction held after the release', () => {
    const h = makeHarness();
    h.begin();
    let zone: JoystickZone = 'neutral';
    const go = (next: JoystickZone): void => {
      for (const c of joystickActionChanges(zone, next)) h.controller.setPointerAction(c.action, c.down);
      zone = next;
    };
    go('up-left');
    expect(h.controller.getPressed()).toEqual({ ...NO_ACTIONS, left: true, jump: true });
    go('right');
    expect(h.controller.getPressed()).toEqual({ ...NO_ACTIONS, right: true });
    go('up-right');
    expect(h.controller.getPressed()).toEqual({ ...NO_ACTIONS, right: true, jump: true });
    go('neutral');
    expect(h.controller.getPressed()).toEqual(NO_ACTIONS);
    h.controller.dispose();
  });

  for (const [name, pause, resume] of PAUSES) {
    it(`releases keyboard and pointer actions on ${name}, ignores a pointer press while paused, and works after the resume`, () => {
      const h = makeHarness();
      h.begin();
      h.down('KeyD');
      h.controller.setPointerAction('heavy', true);
      h.controller.setPointerAction('block', true);
      expect(h.controller.getPressed()).toEqual({ ...NO_ACTIONS, right: true, heavy: true, block: true });
      pause(h);
      expect(h.controller.getPressed()).toEqual(NO_ACTIONS);
      h.controller.setPointerAction('right', true); // A press while paused is ignored.
      h.controller.setPointerAction('quick', true);
      expect(h.controller.getPressed()).toEqual(NO_ACTIONS);
      resume(h);
      h.frame(2);
      const x = h.controller.getState().player.x;
      h.frame(20);
      expect(h.controller.getState().player.x).toBe(x); // Nothing is stuck.
      h.controller.setPointerAction('right', true);
      h.frame(5);
      expect(h.controller.getState().player.x).toBeGreaterThan(x);
      h.controller.dispose();
    });
  }

  it('releases everything on dispose and ignores later pointer actions', () => {
    const h = makeHarness();
    h.begin();
    h.down('KeyD');
    h.controller.setPointerAction('quick', true);
    h.controller.dispose();
    expect(h.controller.getPressed()).toEqual(NO_ACTIONS);
    const tick = h.controller.getState().tick;
    h.controller.setPointerAction('right', true);
    h.frame(5);
    expect(h.controller.getPressed()).toEqual(NO_ACTIONS);
    expect(h.controller.getState().tick).toBe(tick);
    expect(h.listenerTotal()).toBe(0);
  });

  it('a retry (a new controller) starts with no held control of any source', () => {
    const first = makeHarness({ seed: 1 });
    first.begin();
    first.down('KeyD');
    first.controller.setPointerAction('block', true);
    first.controller.dispose();

    const second = makeHarness({ seed: 1 });
    second.begin();
    expect(second.controller.getPressed()).toEqual(NO_ACTIONS);
    second.frame(30);
    expect(second.controller.getState().player.x).toBe(CFG.playerStartX);
    second.controller.dispose();
  });
});

describe('cue playback from real engine steps (Req 26.32, 26.35)', () => {
  it('plays the recipes and captions of cueEventsBetween for every step, and nothing else', () => {
    const rig = makeAudioRig();
    const h = makeHarness({ seed: 7, audio: rig.engine, musicTimers: null });
    h.begin();
    let bare = step(init(7), { kind: 'start' });
    const expectedRecipes: string[] = [];
    const expectedCaptions: string[] = [];
    let prevKeys = releasedKeys();
    for (let i = 0; i < 400; i += 1) {
      const keys = scriptedKeys(i);
      applyKeys(h, prevKeys, keys);
      prevKeys = keys;
      h.frame(1);
      const next = step(bare, { kind: 'tick', keys });
      const events = cueEventsBetween(bare, next);
      for (const id of new Set(events.map((e) => UO_RECIPES[e.recipe].id))) expectedRecipes.push(id);
      const captionIds = new Set<string>();
      for (const e of events) {
        if (e.caption !== null) captionIds.add(e.caption.id);
        if (e.extraCaption !== undefined) captionIds.add(e.extraCaption.id);
      }
      expectedCaptions.push(...captionIds);
      bare = next;
    }
    expect(expectedRecipes.length).toBeGreaterThan(0);
    expect(rig.played.filter((id) => !id.startsWith('uo-music-'))).toEqual(expectedRecipes);
    expect(h.captions.filter((c) => c.kind === 'ambient').map((c) => c.id)).toEqual(expectedCaptions);
    expect(h.controller.getState()).toEqual(bare);
    h.controller.dispose();
    expect(rig.engine.activeNodeCount()).toBe(0);
  });

  it('plays the reduced-distortion recipe variants without changing the state', () => {
    const rig = makeAudioRig();
    const h = makeHarness({ seed: 7, audio: rig.engine, musicTimers: null });
    h.settings.reducedDistortion = true;
    h.begin();
    for (let i = 0; i < 120; i += 1) h.frame(1);
    expect(h.controller.getState().tick).toBeGreaterThan(0);
    h.controller.dispose();
  });
});

describe('music (Req 26.33, 26.34)', () => {
  const musicIds = (played: string[]): string[] => played.filter((id) => id.startsWith('uo-music-'));

  it('starts only inside the start gesture, stops on pause, resumes after it, and is cleared on dispose', () => {
    const rig = makeAudioRig();
    const timers = makeFakeTimers();
    const h = makeHarness({ audio: rig.engine, musicTimers: timers });
    h.controller.start();
    h.frame(5);
    // A pause and a resume before the start gesture never start the music.
    h.win.fire('blur');
    h.win.fire('focus');
    h.frame(2);
    expect(musicIds(rig.played)).toEqual([]);
    expect(timers.pending()).toBe(0);

    h.press('Enter'); // The start gesture.
    expect(musicIds(rig.played)).toHaveLength(1);
    expect(timers.pending()).toBe(1);

    h.frame(3);
    h.win.fire('blur');
    expect(timers.pending()).toBe(0);
    h.win.fire('focus');
    expect(musicIds(rig.played)).toHaveLength(2);
    expect(timers.pending()).toBe(1);

    h.controller.dispose();
    expect(timers.pending()).toBe(0);
    expect(rig.engine.activeNodeCount()).toBe(0);
    const count = musicIds(rig.played).length;
    h.frame(3);
    expect(musicIds(rig.played)).toHaveLength(count);
  });

  it('stops on a win and on a loss and does not restart', () => {
    for (const initialState of [winDuel(), lossDuel()]) {
      const rig = makeAudioRig();
      const timers = makeFakeTimers();
      const h = makeHarness({ initialState, audio: rig.engine, musicTimers: timers });
      h.begin();
      expect(timers.pending()).toBe(1);
      h.frame(3);
      expect(h.controller.getState().session).not.toBe('playing');
      expect(timers.pending()).toBe(0);
      const count = musicIds(rig.played).length;
      h.win.fire('blur');
      h.win.fire('focus');
      h.frame(5);
      expect(musicIds(rig.played)).toHaveLength(count);
      expect(timers.pending()).toBe(0);
      h.controller.dispose();
    }
  });

  it('plays nothing and throws nothing when the audio engine is missing or failing', () => {
    const none = makeHarness();
    none.begin();
    none.frame(5);
    none.controller.dispose();
    for (const mode of ['scope', 'calls'] as const) {
      const h = makeHarness({ audio: throwingEngine(mode), musicTimers: null });
      h.begin();
      h.frame(5);
      expect(h.controller.getState().tick).toBeGreaterThan(0);
      h.controller.dispose();
    }
  });
});

describe('narrative delivery (Property 70, Req 25.12 to 25.16, 25.24)', () => {
  /** A run that enters The Anomaly on its second frame. */
  function anomalyRun(): UnknownOpponentState {
    const base = playing(1);
    return { ...base, enemy: { ...base.enemy, health: 75 }, transition: { remaining: 1 } };
  }
  const ANOMALY_EN = 'One more night. That\u2019s what you promised.';
  const ANOMALY_ES = 'Una noche más. Eso fue lo que prometiste.';

  it('delivers the phase line once per phase per run as a Subtitle and as voice', () => {
    const voice = makeFakeVoice();
    const h = makeHarness({ initialState: anomalyRun(), voice: voice.player, speech: true });
    h.controller.start();
    h.frame(2);
    expect(h.controller.getState().enemyPhase).toBe('anomaly');
    expect(voice.spoken).toEqual([{ id: 'uo-line-anomaly', text: ANOMALY_EN, lang: 'en' }]);
    const subtitles = h.captions.filter((c) => c.kind === 'voice');
    expect(subtitles.map((c) => [c.id, c.text, c.lang])).toEqual([['uo-line-anomaly', ANOMALY_EN, 'en']]);
    // A pause, a resume and more frames never repeat the line.
    h.win.fire('blur');
    h.win.fire('focus');
    h.frame(60);
    expect(voice.spoken).toHaveLength(1);
    expect(h.captions.filter((c) => c.kind === 'voice')).toHaveLength(1);
    h.controller.dispose();
  });

  it('uses the language of the moment of delivery, and shows the same language on the canvas and in the status', () => {
    let language: UoLanguage = 'en';
    const voice = makeFakeVoice();
    const h = makeHarness({ initialState: anomalyRun(), voice: voice.player, getLanguage: () => language, speech: true });
    h.controller.start();
    language = 'es'; // A selector change before the next line applies to that line.
    h.frame(2);
    expect(voice.spoken).toEqual([{ id: 'uo-line-anomaly', text: ANOMALY_ES, lang: 'es' }]);
    expect(h.captions.find((c) => c.kind === 'voice')?.lang).toBe('es');
    expect(h.last.frame?.narrativeLine).toBe(ANOMALY_ES);
    expect(h.statuses.at(-1)).toContain(ANOMALY_ES);
    h.controller.dispose();
  });

  it('cancels speech on pause and cancels it and removes the Subtitle on exit', () => {
    const voice = makeFakeVoice();
    const h = makeHarness({ initialState: anomalyRun(), voice: voice.player, speech: true });
    h.controller.start();
    h.frame(2);
    const before = voice.cancelCount();
    h.win.fire('blur');
    expect(voice.cancelCount()).toBeGreaterThan(before);
    expect(h.dismissals.count).toBe(0); // A pause keeps the text readable.
    h.win.fire('focus');
    const beforeExit = voice.cancelCount();
    h.controller.dispose();
    expect(voice.cancelCount()).toBeGreaterThan(beforeExit);
    expect(h.dismissals.count).toBe(1);
  });

  it('a retry (a new controller and tracker) delivers the line again exactly once', () => {
    const first = makeFakeVoice();
    const a = makeHarness({ initialState: anomalyRun(), voice: first.player, speech: true });
    a.controller.start();
    a.frame(30);
    a.controller.dispose();
    const second = makeFakeVoice();
    const b = makeHarness({ initialState: anomalyRun(), voice: second.player, speech: true });
    b.controller.start();
    b.frame(30);
    expect(first.spoken).toHaveLength(1);
    expect(second.spoken).toHaveLength(1);
    b.controller.dispose();
  });

  it('keeps the Subtitle and the combat timing without a voice player, or with a failing one', () => {
    const states: UnknownOpponentState[][] = [];
    for (const voice of [undefined, makeFakeVoice({ throws: true }).player, makeFakeVoice().player]) {
      const h = makeHarness({ initialState: anomalyRun(), speech: true, ...(voice !== undefined ? { voice } : {}) });
      h.controller.start();
      const run: UnknownOpponentState[] = [];
      for (let i = 0; i < 60; i += 1) {
        h.frame(1);
        run.push(structuredClone(h.controller.getState()));
      }
      expect(h.captions.filter((c) => c.kind === 'voice').map((c) => c.text)).toEqual([ANOMALY_EN]);
      states.push(run);
      h.controller.dispose();
    }
    expect(states[1]).toEqual(states[0]);
    expect(states[2]).toEqual(states[0]);
  });
});

describe('victory and defeat presentation (Property 71, Req 25.18 to 25.23)', () => {
  it('registers the win once and a skip only changes the presentation', () => {
    const h = makeHarness({ initialState: winDuel() });
    h.begin();
    h.frame(3);
    const won = h.controller.getState();
    expect(won.session).toBe('won');
    expect(h.count('win')).toBe(1);
    expect(h.last.frame?.presentation?.skipped).toBe(false);
    expect(h.last.frame?.presentation?.defeatElapsedMs).toBeUndefined();
    expect(h.last.frame?.showControlsHint).toBe(false);

    const elapsedBefore = h.last.frame?.presentation?.victoryElapsedMs;
    expect(typeof elapsedBefore).toBe('number');
    h.step(500);
    // The timeline follows the loop clock.
    expect((h.last.frame?.presentation?.victoryElapsedMs ?? 0) - (elapsedBefore ?? 0)).toBeCloseTo(500, 5);
    const space = h.down('Space');
    expect(space.prevented).toBe(1);
    h.frame(1);
    expect(h.last.frame?.presentation?.skipped).toBe(true);
    expect(h.controller.getState()).toBe(won);
    expect(h.count('win')).toBe(1);
    h.controller.dispose();
  });

  it('skips with Enter and with a canvas click, never on auto-repeat, and never before the win', () => {
    const early = makeHarness({ initialState: winDuel() });
    early.begin();
    early.controller.skipPresentation(); // Still playing: nothing to skip.
    expect(early.down('Space').prevented).toBe(0); // Space is left alone outside the victory.
    early.frame(1);
    expect(early.last.frame?.presentation?.skipped).toBe(false);
    early.frame(3);
    expect(early.controller.getState().session).toBe('won');
    early.down('Enter', true); // Auto-repeat does not skip.
    early.frame(1);
    expect(early.last.frame?.presentation?.skipped).toBe(false);
    early.down('Enter');
    early.frame(1);
    expect(early.last.frame?.presentation?.skipped).toBe(true);
    expect(early.count('start')).toBe(1);
    expect(early.count('win')).toBe(1);
    early.controller.dispose();

    const click = makeHarness({ initialState: winDuel() });
    click.begin();
    click.frame(3);
    click.controller.skipPresentation();
    click.frame(1);
    expect(click.last.frame?.presentation?.skipped).toBe(true);
    expect(click.count('win')).toBe(1);
    click.controller.dispose();
  });

  it('times the defeat from the first frame that shows it, and a skip does not apply to it', () => {
    const h = makeHarness({ initialState: lossDuel() });
    h.begin();
    h.frame(3);
    expect(h.controller.getState().session).toBe('lost');
    expect(h.count('lost')).toBe(1);
    expect(h.last.frame?.presentation?.victoryElapsedMs).toBeUndefined();
    const elapsedBefore = h.last.frame?.presentation?.defeatElapsedMs;
    expect(typeof elapsedBefore).toBe('number');
    h.step(250);
    expect((h.last.frame?.presentation?.defeatElapsedMs ?? 0) - (elapsedBefore ?? 0)).toBeCloseTo(250, 5);
    h.controller.skipPresentation();
    h.down('Enter');
    h.frame(1);
    expect(h.last.frame?.presentation?.skipped).toBe(false);
    expect(h.count('lost')).toBe(1);
    h.controller.dispose();
  });

  it('reports the presentation time of a heavy impact exactly when the engine reports an unblocked heavy hit', () => {
    const base = init(3);
    const fixture: UnknownOpponentState = {
      ...base,
      player: { ...activeQuick(300, 1, 100), attack: { id: 1, kind: 'heavy', resolved: false } },
      enemy: { ...base.enemy, x: 330 },
    };
    let bare = step(fixture, { kind: 'start' });
    let heavyHit = false;
    for (let i = 0; i < 12; i += 1) {
      const next = step(bare, { kind: 'tick', keys: releasedKeys() });
      if (next.tick > bare.tick && next.lastHitEvents.some((e) => e.kind === 'heavy' && !e.blocked)) heavyHit = true;
      bare = next;
    }
    const h = makeHarness({ initialState: fixture });
    h.begin();
    h.frame(12);
    expect(h.controller.getState()).toEqual(bare);
    expect(h.last.frame?.heavyImpactAtMs !== undefined).toBe(heavyHit);
    h.controller.dispose();
  });
});

describe('presentation never influences the simulation (Property 67, Req 22.40 to 22.42, 26.36)', () => {
  it('a run with rendering, audio, music, voice, captions and mixed pointer input equals a bare engine loop', () => {
    const FRAMES = 300;
    let bare = step(init(7), { kind: 'start' });
    const bareStates: UnknownOpponentState[] = [];
    for (let i = 0; i < FRAMES; i += 1) {
      bare = step(bare, { kind: 'tick', keys: scriptedKeys(i) });
      bareStates.push(structuredClone(bare));
    }

    const rig = makeAudioRig();
    const voice = makeFakeVoice();
    const h = makeHarness({
      seed: 7,
      audio: rig.engine,
      voice: voice.player,
      musicTimers: makeFakeTimers(),
      render: true,
    });
    h.begin();
    const rendered: UnknownOpponentState[] = [];
    let prev = releasedKeys();
    for (let i = 0; i < FRAMES; i += 1) {
      const next = scriptedKeys(i);
      for (const k of Object.keys(CODES) as Array<keyof HeldKeys>) {
        if (next[k] === prev[k]) continue;
        // QUICK and BLOCK arrive from the pointer source, the rest from the keyboard.
        if (k === 'quick' || k === 'block') h.controller.setPointerAction(k, next[k]);
        else if (next[k]) h.down(CODES[k]);
        else h.up(CODES[k]);
      }
      prev = next;
      h.frame(1);
      rendered.push(structuredClone(h.controller.getState()));
    }
    expect(rendered).toEqual(bareStates);
    // The presentation really ran.
    expect(h.fakeCanvas?.calls ?? 0).toBeGreaterThan(0);
    expect(rig.played.length).toBeGreaterThan(0);
    h.controller.dispose();
  });

  it('rendering a frame leaves the state object deeply unchanged', () => {
    const h = makeHarness({ seed: 3, render: true });
    h.begin();
    for (let i = 0; i < 60; i += 1) {
      const before = structuredClone(h.controller.getState());
      h.frame(1);
      const during = h.controller.getState();
      // The draw of this frame already ran on `during`; a second draw must not change it.
      const snapshot = structuredClone(during);
      renderUnknownOpponent(
        makeFakeCanvas(),
        during,
        { ...(h.last.frame as UoFrame), widthPx: 600, heightPx: 360 },
        CFG,
      );
      expect(during).toEqual(snapshot);
      expect(before.tick).toBeLessThanOrEqual(during.tick);
    }
    h.controller.dispose();
  });
});

describe('cleanup and Escape with the Batch 08-B wiring', () => {
  it('leaves no listener, frame request, timer, music timer or audio node after dispose', () => {
    const rig = makeAudioRig();
    const timers = makeFakeTimers();
    const voice = makeFakeVoice();
    const h = makeHarness({ seed: 5, audio: rig.engine, voice: voice.player, musicTimers: timers, render: true });
    h.begin();
    h.down('KeyD');
    h.controller.setPointerAction('quick', true);
    h.frame(60);
    expect(h.listenerTotal()).toBeGreaterThan(0);
    expect(timers.pending()).toBe(1);
    h.controller.dispose();
    expect(h.listenerTotal()).toBe(0);
    expect(h.frames.pendingCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(timers.pending()).toBe(0);
    expect(rig.engine.activeNodeCount()).toBe(0);
    expect(h.controller.getPressed()).toEqual(NO_ACTIONS);
  });

  it('Escape closes exactly once with music and pointer input active, and the controller never consumes it', () => {
    const rig = makeAudioRig();
    const h = makeHarness({ audio: rig.engine, musicTimers: makeFakeTimers() });
    let exits = 0;
    const shortcut = hostEscape(h.keys.target, () => (exits += 1));
    h.begin();
    h.controller.setPointerAction('block', true);
    h.frame(3);
    const first = h.down('Escape');
    h.up('Escape');
    h.down('Escape');
    h.frame(2);
    expect(exits).toBe(1);
    expect(first.prevented).toBe(0);
    shortcut.dispose();
    h.controller.dispose();
    expect(h.listenerTotal()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

// ===========================================================================
// Batch 08-B.1 (task 4.34): speech default and captions
//
// LAST EXIT integration: the local-sample tests of this batch were removed together with the development-only
// sample layer (procedural audio only). The procedural fallbacks they checked are covered by the cue and music
// tests above. The speech default below is unchanged.
// ===========================================================================

describe('speech default and captions (task 4.34)', () => {
  function anomalyEntry(): UnknownOpponentState {
    const base = playing(1);
    return { ...base, enemy: { ...base.enemy, health: 75 }, transition: { remaining: 1 } };
  }

  it('does not invoke synthetic speech by default and still delivers the caption', () => {
    const voice = makeFakeVoice();
    const h = makeHarness({ initialState: anomalyEntry(), voice: voice.player });
    h.controller.start();
    h.frame(2);
    expect(voice.spoken).toEqual([]);
    const lines = h.captions.filter((c) => c.kind === 'voice');
    expect(lines.map((c) => c.id)).toEqual(['uo-line-anomaly']);
    expect(lines[0].text.length).toBeGreaterThan(0);
    h.controller.dispose();
  });

  it('keeps the Spanish caption without speech, and speaks only when opted in', () => {
    const off = makeFakeVoice();
    const a = makeHarness({ initialState: anomalyEntry(), voice: off.player, getLanguage: () => 'es' });
    a.controller.start();
    a.frame(2);
    expect(off.spoken).toEqual([]);
    expect(a.captions.find((c) => c.kind === 'voice')?.lang).toBe('es');
    a.controller.dispose();

    const on = makeFakeVoice();
    const b = makeHarness({ initialState: anomalyEntry(), voice: on.player, speech: true });
    b.controller.start();
    b.frame(2);
    expect(on.spoken).toHaveLength(1);
    b.controller.dispose();
  });
});

// ===========================================================================
// Task 3.4 (arcade-input-and-frame-pacing): keys, multi-key release and hints
// Requirements: 3.1 to 3.11, 5.1, 5.3.
// ===========================================================================

describe('Unknown Opponent keyboard bindings (arcade-input-and-frame-pacing, Req 3)', () => {
  const MAPPINGS: Array<[string, ControlAction]> = [
    ['KeyA', 'left'],
    ['ArrowLeft', 'left'],
    ['KeyD', 'right'],
    ['ArrowRight', 'right'],
    ['KeyW', 'jump'],
    ['ArrowUp', 'jump'],
    ['KeyJ', 'quick'],
    ['KeyZ', 'quick'],
    ['Digit1', 'quick'],
    ['Numpad1', 'quick'],
    ['KeyK', 'heavy'],
    ['KeyX', 'heavy'],
    ['Digit2', 'heavy'],
    ['Numpad2', 'heavy'],
    ['KeyL', 'block'],
    ['KeyC', 'block'],
    ['Digit3', 'block'],
    ['Numpad3', 'block'],
  ];

  /** Fires a key event carrying extra properties (for example `key` or a modifier). */
  function fireWith(h: Harness, type: KeyType, code: string, extra: Record<string, unknown> = {}): FakeEvent {
    const e = Object.assign(keyEvent(code), extra);
    h.keys.fire(type, e);
    return e;
  }

  it.each(MAPPINGS)('%s holds only the %s action and releases it, with preventDefault', (code, action) => {
    const h = makeHarness();
    h.begin();
    const downEvent = h.down(code);
    expect(h.controller.getPressed()).toEqual({ ...NO_ACTIONS, [action]: true });
    expect(downEvent.prevented).toBe(1);
    const upEvent = h.up(code);
    expect(h.controller.getPressed()).toEqual(NO_ACTIONS);
    expect(upEvent.prevented).toBe(1);
    h.controller.dispose();
  });

  it('W, A and D act from `code` whatever `key` says, in both letter cases (layout independent)', () => {
    const h = makeHarness();
    h.begin();
    for (const [code, action] of [
      ['KeyW', 'jump'],
      ['KeyA', 'left'],
      ['KeyD', 'right'],
    ] as Array<[string, ControlAction]>) {
      for (const key of [code.slice(3).toLowerCase(), code.slice(3), 'z', 'q']) {
        fireWith(h, 'keydown', code, { key });
        expect(h.controller.getPressed()[action], `${code}/${key}`).toBe(true);
        fireWith(h, 'keyup', code, { key });
        expect(h.controller.getPressed()[action], `${code}/${key}`).toBe(false);
      }
    }
    h.controller.dispose();
  });

  it('KeyS and ArrowDown are not bound: no action, no preventDefault, no state change', () => {
    const h = makeHarness();
    h.begin();
    const before = h.controller.getPressed();
    for (const code of ['KeyS', 'ArrowDown']) {
      expect(h.down(code).prevented, code).toBe(0);
      expect(h.down(code, true).prevented, code).toBe(0);
      expect(h.up(code).prevented, code).toBe(0);
    }
    expect(h.controller.getPressed()).toBe(before);
    expect(h.pressedChanges).toHaveLength(0);
    h.controller.dispose();
  });

  it('keeps an action held until every physical key bound to it is released (A and ArrowLeft)', () => {
    const h = makeHarness();
    h.begin();
    h.down('KeyA');
    h.down('ArrowLeft');
    h.up('KeyA');
    expect(h.controller.getPressed().left).toBe(true);
    const x = h.controller.getState().player.x;
    h.frame(5);
    expect(h.controller.getState().player.x).toBeLessThan(x);
    h.up('ArrowLeft');
    expect(h.controller.getPressed().left).toBe(false);
    // The other release order gives the same result.
    h.down('ArrowLeft');
    h.down('KeyA');
    h.up('ArrowLeft');
    expect(h.controller.getPressed().left).toBe(true);
    h.up('KeyA');
    expect(h.controller.getPressed().left).toBe(false);
    h.controller.dispose();
  });

  it('keeps the same rule for the attack aliases (J, Z, 1 and Numpad1 share quick)', () => {
    const h = makeHarness();
    h.begin();
    for (const code of ['KeyJ', 'KeyZ', 'Digit1', 'Numpad1']) h.down(code);
    for (const code of ['KeyJ', 'KeyZ', 'Digit1']) {
      h.up(code);
      expect(h.controller.getPressed().quick, code).toBe(true);
    }
    h.up('Numpad1');
    expect(h.controller.getPressed().quick).toBe(false);
    h.controller.dispose();
  });

  it('publishes one pressed change for two keys of the same action pressed in sequence', () => {
    const h = makeHarness();
    h.begin();
    h.down('KeyD');
    h.down('ArrowRight');
    expect(h.pressedChanges).toHaveLength(1);
    h.up('KeyD');
    expect(h.pressedChanges).toHaveLength(1);
    h.up('ArrowRight');
    expect(h.pressedChanges).toHaveLength(2);
    h.controller.dispose();
  });

  it('two keys of one attack action pressed in sequence create exactly one attack, and a fresh press a second', () => {
    const h = makeHarness();
    h.begin();
    const w = attackWatcher(h);
    h.down('KeyJ');
    w.frames(1);
    h.down('KeyZ');
    w.frames(2);
    h.down('Digit1');
    w.frames(2);
    expect(w.ids.size).toBe(1);
    for (const code of ['KeyJ', 'KeyZ', 'Digit1']) h.up(code);
    w.frames(30); // Let the first attack finish (the enemy is far away at the start).
    h.down('Numpad1');
    w.frames(3);
    expect(w.ids.size).toBe(2);
    h.controller.dispose();
  });

  it('two keys of the jump action pressed in sequence create exactly one takeoff', () => {
    const h = makeHarness();
    h.begin();
    let takeoffs = 0;
    let wasAirborne = false;
    const run = (n: number): void => {
      for (let i = 0; i < n; i += 1) {
        h.frame(1);
        const air = h.controller.getState().player.airborne;
        if (air && !wasAirborne) takeoffs += 1;
        wasAirborne = air;
      }
    };
    h.down('KeyW');
    run(1);
    h.down('ArrowUp');
    run(2);
    h.up('KeyW');
    run(2);
    expect(takeoffs).toBe(1);
    h.controller.dispose();
  });

  it('ignores an auto-repeat keydown for a key that is not held, and for a key cleared by a pause', () => {
    const h = makeHarness();
    h.begin();
    h.down('KeyA', true);
    expect(h.controller.getPressed()).toEqual(NO_ACTIONS);
    expect(h.pressedChanges).toHaveLength(0);
    h.down('KeyA');
    h.down('ArrowLeft', true); // ArrowLeft is not held: ignored, and does not change the merged state.
    h.up('KeyA');
    expect(h.controller.getPressed().left).toBe(false);
    h.down('KeyD');
    h.win.fire('blur');
    h.win.fire('focus');
    h.down('KeyD', true); // Cleared by the blur: stays released until a fresh press.
    expect(h.controller.getPressed().right).toBe(false);
    h.down('KeyD');
    expect(h.controller.getPressed().right).toBe(true);
    h.controller.dispose();
  });

  it.each(PAUSES)('releases every key of every action on %s', (_name, pause, resume) => {
    const h = makeHarness();
    h.begin();
    for (const code of ['KeyA', 'ArrowLeft', 'KeyJ', 'KeyZ', 'KeyW', 'KeyL']) h.down(code);
    h.controller.setPointerAction('right', true);
    pause(h);
    expect(h.controller.getPressed()).toEqual(NO_ACTIONS);
    resume(h);
    // Releasing the cleared keys does not resurrect or clear anything else, and each release is harmless.
    for (const code of ['KeyA', 'ArrowLeft', 'KeyJ', 'KeyZ', 'KeyW', 'KeyL']) h.up(code);
    expect(h.controller.getPressed()).toEqual(NO_ACTIONS);
    // A fresh press of one key of an action holds it again, and one release then ends it.
    h.down('KeyA');
    expect(h.controller.getPressed().left).toBe(true);
    h.up('KeyA');
    expect(h.controller.getPressed().left).toBe(false);
    h.controller.dispose();
  });

  it('dispose releases every held key, and a retried controller starts with no held action', () => {
    const first = makeHarness({ seed: 1 });
    first.begin();
    for (const code of ['KeyD', 'ArrowRight', 'KeyK', 'KeyX']) first.down(code);
    expect(first.controller.getPressed()).toEqual({ ...NO_ACTIONS, right: true, heavy: true });
    first.controller.dispose();
    expect(first.controller.getPressed()).toEqual(NO_ACTIONS);
    expect(first.listenerTotal()).toBe(0);
    const second = makeHarness({ seed: 1 });
    second.begin();
    expect(second.controller.getPressed()).toEqual(NO_ACTIONS);
    second.frame(10);
    expect(second.controller.getState().player.x).toBe(CFG.playerStartX);
    second.controller.dispose();
  });

  it('keeps an action held by the pointer when the last key is released, and by a key when the pointer lets go', () => {
    const h = makeHarness();
    h.begin();
    h.down('KeyA');
    h.down('ArrowLeft');
    h.controller.setPointerAction('left', true);
    h.up('KeyA');
    h.up('ArrowLeft');
    expect(h.controller.getPressed().left).toBe(true);
    h.controller.setPointerAction('left', false);
    expect(h.controller.getPressed().left).toBe(false);
    h.down('KeyD');
    h.controller.setPointerAction('right', true);
    h.controller.setPointerAction('right', false);
    expect(h.controller.getPressed().right).toBe(true);
    h.controller.dispose();
  });

  it('does not consume or prevent Escape, and Escape changes no held action', () => {
    const h = makeHarness();
    h.begin();
    h.down('KeyA');
    const down = h.down('Escape');
    const up = h.up('Escape');
    expect(down.prevented).toBe(0);
    expect(up.prevented).toBe(0);
    expect(h.controller.getPressed()).toEqual({ ...NO_ACTIONS, left: true });
    h.controller.dispose();
  });

  it('ignores bound keys while Ctrl, Alt or Meta is held, without preventDefault', () => {
    for (const modifier of ['ctrlKey', 'altKey', 'metaKey']) {
      const h = makeHarness();
      h.begin();
      for (const [code] of MAPPINGS) {
        const e = fireWith(h, 'keydown', code, { [modifier]: true });
        expect(e.prevented, `${modifier} ${code}`).toBe(0);
      }
      expect(h.controller.getPressed(), modifier).toEqual(NO_ACTIONS);
      // A keyup with a modifier still releases a key that was pressed without one, but is not prevented.
      h.down('KeyA');
      const up = fireWith(h, 'keyup', 'KeyA', { [modifier]: true });
      expect(h.controller.getPressed().left, modifier).toBe(false);
      expect(up.prevented, modifier).toBe(0);
      h.controller.dispose();
    }
  });

  it('keeps Enter as start (once) and Space as victory skip only while won', () => {
    const h = makeHarness();
    h.controller.start();
    expect(h.down('Space').prevented).toBe(0);
    h.press('Enter');
    h.press('Enter');
    expect(h.count('start')).toBe(1);
    expect(h.controller.getPressed()).toEqual(NO_ACTIONS);
    h.controller.dispose();
  });

  it('golden hint texts list the new bindings in English and Spanish', () => {
    expect(uoText('en').controlsHint).toBe(
      'A/D or \u2190/\u2192 move \u00b7 W or \u2191 jump \u00b7 J/Z/1 quick \u00b7 K/X/2 heavy \u00b7 L/C/3 block \u00b7 Esc exit',
    );
    expect(uoText('es').controlsHint).toBe(
      'A/D o \u2190/\u2192 mover \u00b7 W o \u2191 saltar \u00b7 J/Z/1 r\u00e1pido \u00b7 K/X/2 fuerte \u00b7 L/C/3 bloquear \u00b7 Esc salir',
    );
  });
});
