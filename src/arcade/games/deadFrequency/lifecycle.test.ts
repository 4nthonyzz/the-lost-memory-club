/**
 * Dead Frequency controller tests (tasks 3.9 and 3.12, Batch 06): input mapping, tuning, pause,
 * the dialogue gate, full winning and losing runs (keys and dial pointer API), the archive-09
 * transmission, the dial pointer lifecycle, the ghost layer, continuous audio, the voice player,
 * the language selection, cleanup, retry and emission routing.
 *
 * Batch 06 changes to the Batch 05 assertions are marked with `CHANGED` comments.
 *
 * Everything runs in the node environment with fakes only: a fake rAF/cAF queue, a fake clock,
 * fake event targets that count listeners, a fake AudioContext behind the real audio engine
 * (node counting) and fake timers (to prove no timer is ever created). React cannot be mounted
 * here, so the tests drive `createDeadFrequencyController`, the framework-free body of
 * DeadFrequencyView. Requirements: 2.8 to 2.12 (Escape is not bound here), 3.4, 3.7, 6.13, 8.x,
 * 27.5, 27.8, 27.14, 28.1, 29.2 to 29.13, 30.x.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// Integration note: the original standalone shell (`src/arcade/integration/*`) was not migrated. Its emission
// routing cases were removed; host delivery is covered by `adapters/deadFrequencyRunBridge.test.ts` and
// `adapters/DeadFrequencyArcade.test.ts`. The speech-synthesis voice player was replaced by `./voiceTypes`.
import {
  createAudioEngine,
  type AudioContextLike,
  type AudioEngine,
  type AudioParamLike,
  type AudioScope,
} from '../../shared/audio/audioEngine';
import type { VoiceLine, VoicePlayer, VoicePlayerStatus } from './voiceTypes';
import { createFakeClock } from '../../shared/clock';
import type { KeyEventLike, KeyTargetLike, SignalTargetLike } from '../../shared/input';
import type { SubtitleLine } from '../../shared/subtitles';
import {
  DEFAULT_DEAD_FREQUENCY_CONFIG,
  INCOMPLETE_HINT,
  SIGNAL_IDS,
  type DeadFrequencyState,
  type SignalId,
} from './config';
import {
  AMBIENCE_LAYERS,
  AMBIENCE_LAYER_IDS,
  DF_KEY_BINDINGS,
  STATIC_SCOPE_MAX_GAIN,
  TUNING_STATIC_SOFT,
  ambienceLevels,
  answerControlsNote,
  createDeadFrequencyController,
  staticScopeLevel,
  phaseInstruction,
  phaseLabel,
  finaleStatusText,
  narrativeVisible,
  renderKey,
  statusText,
  tuningControlsNote,
  type DfFinaleView,
  type DfRenderSnapshot,
  type DfSettingsLike,
} from './deadFrequencyController';
import { dfAmbienceFor } from './audioCues';
import { dialogueFor, getLanguage, lineTextFor, resetLanguage, setLanguage } from './dialogue';
import { clarityOf, init, step as engineStep } from './engine';
import type { DfPlayOptions, DfSampleHandle, DfSamples } from './dfSamples';
import { voiceMix, voiceMixParamsFrom, type PreMessageScene } from './narrativeAudio';
import { DF_PRESENTATION_CONFIG, DF_VOICE_IDS, type DfPresentationConfig, type DfSampleId, type DfVoiceId } from './presentationConfig';
import { getSubtitlesEnabled, resetSubtitles, setSubtitlesEnabled } from './subtitlePreference';

/** DF Lost Signal (Task 3.14): the lock enters `stabilized`; this local `step` plays the controller role and forwards `narrativeDone` at once, so these post-lock tests are unchanged. */
const step: typeof engineStep = (state, input, config) => {
  const next = engineStep(state, input, config);
  return next.phase === 'stabilized' ? engineStep(next, { kind: 'narrativeDone' }, config) : next;
};
import { waveformPoints } from './RadioDial';
import {
  DIAL_MAX_DEG,
  INSTRUCTION_FIND,
  INSTRUCTION_HOLD,
  INSTRUCTION_LISTEN,
  INSTRUCTION_RECOVERED,
  INSTRUCTION_REPEAT,
  dialAngleDeg,
  radioModelFor,
} from './radioModel';
const CFG = DEFAULT_DEAD_FREQUENCY_CONFIG;

/**
 * Task 3.19: the legacy tests of this file exercise the engine through the controller and expect
 * the pre-3.19 immediate flow (no incoming phase, no held prepare, no reaction wait and the lock
 * followed at once by `narrativeDone`). They run with this presentation, which keeps every
 * gameplay and audio parameter and only zeroes the controller timings. The new Lost Signal tests
 * pass `presentation: DF_PRESENTATION_CONFIG` (the real timings) explicitly.
 */
const INSTANT: DfPresentationConfig = {
  ...DF_PRESENTATION_CONFIG,
  narrative: {
    ...DF_PRESENTATION_CONFIG.narrative,
    incomingMs: 0,
    prepareMs: 0,
    reactionMs: 0,
    fallbackMs: Object.fromEntries(DF_VOICE_IDS.map((id) => [id, 0])) as DfPresentationConfig['narrative']['fallbackMs'],
  },
};
const REAL = DF_PRESENTATION_CONFIG;
const MIX = voiceMixParamsFrom(DF_PRESENTATION_CONFIG.audio);
/** Envelope peak of the procedural tuning static recipes (the entry gain is relative to it). */
const STATIC_PEAK = AMBIENCE_LAYERS.tuning.recipe.layers[0]?.peak ?? 0;
const SOFT_PEAK = TUNING_STATIC_SOFT.recipe.layers[0]?.peak ?? 0;

// ---------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------

type KeyType = 'keydown' | 'keyup';
type KeyListener = (event: KeyEventLike) => void;

type FakeKeyTarget = KeyTargetLike & {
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

function keyEvent(code: string, repeat = false): KeyEventLike {
  return { code, repeat, preventDefault() {} };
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

interface AudioRig {
  engine: AudioEngine;
  /** Recipe ids passed to `play`, in order, across every scope. */
  played: string[];
  /** The `gain` option of each `play` call (parallel to `played`). */
  gains: Array<number | undefined>;
  /** Recipe ids whose handle was stopped (fade out), in order. */
  stopped: string[];
}

/** The real audio engine over a fake context, wrapped to record the recipe id of every `play`. */
function makeAudioRig(options: { muted?: boolean; unavailable?: boolean } = {}): AudioRig {
  const real = createAudioEngine({
    createContext: () => (options.unavailable === true ? null : makeAudioContext()),
  });
  real.unlock();
  if (options.muted === true) real.setMuted(true);
  const played: string[] = [];
  const gains: Array<number | undefined> = [];
  const stopped: string[] = [];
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
        play(recipe, playOptions) {
          played.push(recipe.id);
          gains.push(playOptions?.gain);
          const handle = scope.play(recipe, playOptions);
          if (handle === null) return null;
          return {
            stop: () => {
              stopped.push(recipe.id);
              handle.stop();
            },
          };
        },
        stopAll: () => scope.stopAll(),
        dispose: () => scope.dispose(),
      };
    },
  };
  return { engine, played, gains, stopped };
}

/** A fake voice player: records spoken lines and cancels; `endCurrent` simulates a natural end. */
interface FakeVoice extends VoicePlayer {
  spoken: VoiceLine[];
  cancels: number;
  disposed: boolean;
  endCurrent(): void;
}

function makeFakeVoice(options: { throwOnSpeak?: boolean } = {}): FakeVoice {
  let pendingEnd: (() => void) | null = null;
  const voice: FakeVoice = {
    spoken: [],
    cancels: 0,
    disposed: false,
    speak(line, onEnd) {
      if (options.throwOnSpeak === true) throw new Error('speech failed');
      voice.spoken.push(line);
      pendingEnd = onEnd ?? null;
      return { id: line.id, mode: 'speech', active: true, cancel: () => voice.cancel() };
    },
    cancel() {
      voice.cancels += 1;
      pendingEnd = null;
    },
    syncSettings() {},
    dispose() {
      voice.disposed = true;
      voice.cancel();
    },
    get status(): VoicePlayerStatus {
      return { disposed: voice.disposed, active: pendingEnd !== null, mode: pendingEnd !== null ? 'speech' : 'none' };
    },
    endCurrent() {
      const end = pendingEnd;
      pendingEnd = null;
      end?.();
    },
  };
  return voice;
}

/** A fake sample handle that records the clarity mix applied to it. */
interface FakeHandle extends DfSampleHandle {
  stops: number;
  /** Fade of each `stop` call (task 3.23). */
  stopFades: Array<number | undefined>;
  gains: number[];
  lowpasses: number[];
  /** Ramp (ms) of each `setGain` and `setLowpass` call (task 3.23). */
  gainRamps: number[];
  lowpassRamps: number[];
}

/**
 * A fake `DfSamples`: records every call, plays only the ids in `available` (all by default) and
 * lets a test end a playback naturally with `end(id)`. `stop` fires `onEnded` at once (the real
 * player fires it after the fade); an invalidating `stopAll` and `dispose` fire nothing.
 */
interface FakeSamples extends DfSamples {
  plays: Array<{ id: DfSampleId; options: DfPlayOptions | undefined }>;
  unlocks: number;
  preloads: DfSampleId[][];
  stopAlls: Array<{ fadeMs: number | undefined; invalidate: boolean | undefined }>;
  masters: Array<{ volume: number; muted: boolean }>;
  disposed: boolean;
  /** Ids that can be played; `null` means every id. Change it to simulate a late load. */
  available: Set<DfSampleId> | null;
  active(id: DfSampleId): FakeHandle | undefined;
  /** Natural end of the active playback of `id` (fires its `onEnded`). */
  end(id: DfSampleId): void;
  /** Ids of every currently active playback. */
  activeIds(): DfSampleId[];
  /** Ends every active playback whose length has passed at `nowMs` (needs the `now` option). */
  tick(nowMs: number): void;
}

function makeFakeSamples(
  options: {
    available?: readonly DfSampleId[];
    durationMs?: number;
    /** Per-id clip length overrides (ms). */
    durations?: Partial<Record<DfSampleId, number>>;
    /** Clock used by `tick` to end clips whose length has passed. */
    now?: () => number;
  } = {},
): FakeSamples {
  const durationOf = (id: DfSampleId): number => options.durations?.[id] ?? options.durationMs ?? 4000;
  const live = new Map<DfSampleId, { handle: FakeHandle; onEnded: (() => void) | undefined; startedAt: number }>();
  const fake: FakeSamples = {
    plays: [],
    unlocks: 0,
    preloads: [],
    stopAlls: [],
    masters: [],
    disposed: false,
    available: options.available === undefined ? null : new Set(options.available),
    unlock() {
      fake.unlocks += 1;
    },
    preload(ids) {
      fake.preloads.push([...ids]);
    },
    play(id, playOptions) {
      fake.plays.push({ id, options: playOptions });
      if (fake.disposed) return null;
      if (fake.available !== null && !fake.available.has(id)) return null;
      const existing = live.get(id);
      if (existing !== undefined) return existing.handle;
      // Task 3.23: the fake honours partial playback like the real player (effective segment length).
      const clipMs = durationOf(id);
      const reqOffset = playOptions?.offsetMs ?? 0;
      const reqLength = playOptions?.durationMs ?? 0;
      let effectiveMs = clipMs;
      if (reqOffset > 0 || reqLength > 0) {
        let offset = reqOffset;
        if (offset >= clipMs) {
          if (reqLength <= 0) return null;
          offset = Math.max(0, clipMs - Math.min(reqLength, clipMs));
        }
        effectiveMs = reqLength > 0 ? Math.min(reqLength, clipMs - offset) : clipMs - offset;
      }
      const handle: FakeHandle = {
        id,
        durationMs: effectiveMs,
        clipDurationMs: clipMs,
        stops: 0,
        stopFades: [],
        gains: [],
        lowpasses: [],
        gainRamps: [],
        lowpassRamps: [],
        stop(fadeMs) {
          handle.stops += 1;
          handle.stopFades.push(fadeMs);
          const entry = live.get(id);
          if (entry === undefined || entry.handle !== handle) return;
          live.delete(id);
          entry.onEnded?.();
        },
        setGain(gain, rampMs) {
          handle.gains.push(gain);
          handle.gainRamps.push(rampMs);
        },
        setLowpass(hz, rampMs) {
          handle.lowpasses.push(hz);
          handle.lowpassRamps.push(rampMs);
        },
      };
      live.set(id, { handle, onEnded: playOptions?.onEnded, startedAt: options.now?.() ?? 0 });
      return handle;
    },
    isPlaying: (id) => live.has(id),
    stop(id) {
      live.get(id)?.handle.stop();
    },
    stopAll(fadeMs, invalidate) {
      fake.stopAlls.push({ fadeMs, invalidate });
      for (const entry of [...live.values()]) {
        if (invalidate === true) {
          live.delete(entry.handle.id);
        } else {
          entry.handle.stop();
        }
      }
    },
    setMaster(volume, muted) {
      fake.masters.push({ volume, muted });
    },
    syncSettings() {},
    dispose() {
      fake.disposed = true;
      live.clear();
    },
    active: (id) => live.get(id)?.handle,
    end(id) {
      const entry = live.get(id);
      if (entry === undefined) return;
      live.delete(id);
      entry.onEnded?.();
    },
    activeIds: () => [...live.keys()],
    tick(nowMs) {
      for (const [id, entry] of [...live.entries()]) {
        if (nowMs - entry.startedAt >= entry.handle.durationMs) fake.end(id);
      }
    },
  };
  return fake;
}

// ---------------------------------------------------------------------------
// Constructed engine states
// ---------------------------------------------------------------------------

/**
 * Task 3.22: round targets are now seeded per round, so this fixture pins the round 1 target to
 * 62 (the value the tests below were written against). Round 1 has no Displacements, so the
 * pinned target needs no schedule change. Explicit overrides still win.
 */
function playingState(overrides: Partial<DeadFrequencyState> = {}, seed = 1): DeadFrequencyState {
  const base = init(seed);
  return {
    ...base,
    session: 'playing',
    target: 62,
    roundTargets: [62, ...base.roundTargets.slice(1)],
    ...overrides,
  };
}

function answeringState(
  round: 1 | 2 | 3 | 4 | 5,
  buffer: SignalId[] = [],
  seed = 1,
): DeadFrequencyState {
  const base = init(seed);
  return {
    ...base,
    session: 'playing',
    phase: 'answering',
    round,
    tuner: base.target,
    holdMs: CFG.lockHoldMs,
    buffer,
  };
}

function listeningState(round: 1 | 2 | 3 | 4 | 5, seed = 1): DeadFrequencyState {
  const base = answeringState(round, [], seed);
  return {
    ...base,
    phase: 'listening',
    playback: { index: 0, elapsedMs: 0, cue: base.sequences[round - 1][0] },
  };
}

/** The dialogue gate after a correct round 1 to 4 (Batch 06). */
function roundCompleteState(round: 1 | 2 | 3 | 4, elapsedMs = 0, seed = 1): DeadFrequencyState {
  const base = answeringState(round, [], seed);
  const pointsAwarded = [false, false, false, false, false].map((_, i) => i < round);
  return {
    ...base,
    phase: 'roundComplete',
    buffer: [],
    pointsAwarded,
    score: CFG.roundPoints.slice(0, round).reduce((a, b) => a + b, 0),
    dialogue: { round, elapsedMs },
    deliveredDialogue: [false, false, false, false, false].map((_, i) => i < round),
  };
}

/** A won state that makes the controller show the victory timeline as soon as it starts. */
function wonState(seed = 1): DeadFrequencyState {
  return { ...answeringState(5, [], seed), session: 'won', phase: 'finalTransmission', score: 100 };
}

const KEY_FOR: Readonly<Record<SignalId, string>> = {
  heartbeat: 'Digit1',
  bell: 'Digit2',
  beep: 'Digit3',
  melody: 'Digit4',
};

// ---------------------------------------------------------------------------
// Harness around createDeadFrequencyController
// ---------------------------------------------------------------------------

interface HarnessOptions {
  initialState?: DeadFrequencyState;
  seed?: number;
  audio?: AudioEngine;
  voice?: VoicePlayer;
  settings?: DfSettingsLike;
  /** Fake sample player (the recordings and horror). Absent: text only and procedural audio only. */
  samples?: DfSamples;
  /** Default: `INSTANT` (legacy immediate flow). Pass `REAL` for the Lost Signal timings. */
  presentation?: DfPresentationConfig;
  /** Pre-message scene data (task 3.23 hook). Default: the empty scene. */
  preMessageScene?: (round: number) => PreMessageScene;
  tuningTarget?: unknown;
  /** Block 08: per-language recording check (the integrated view passes the manifest). Default: Spanish only. */
  hasRecording?: (slot: DfVoiceId, lang: 'en' | 'es') => boolean;
  /** Block 08: Spanish live region in Spanish. */
  localizeStatus?: boolean;
  /** Block 08-B: synthesize horror, scene and finale effects that have no playable recording. */
  proceduralHorror?: boolean;
  /** Extra start, win and lost observers (for example the shell emitter). */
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
  /** Start, win and lost callbacks in call order. */
  const order: string[] = [];
  /** `order` plus the first published finale snapshot ('finale'). */
  const timeline: string[] = [];
  const statuses: string[] = [];
  const captions: SubtitleLine[] = [];
  const snapshots: DfRenderSnapshot[] = [];
  let finaleSeen = false;

  const controller = createDeadFrequencyController({
    keyTarget: keys,
    windowTarget: win,
    documentTarget: doc,
    clock,
    requestFrame: frames.request,
    cancelFrame: frames.cancel,
    audio: opts.audio,
    voice: opts.voice,
    getSettings: opts.settings === undefined ? undefined : () => opts.settings as DfSettingsLike,
    samples: opts.samples,
    presentation: opts.presentation ?? INSTANT,
    preMessageScene: opts.preMessageScene,
    seed: opts.seed ?? 1,
    initialState: opts.initialState,
    tuningTarget: opts.tuningTarget,
    ...(opts.hasRecording !== undefined ? { hasRecording: opts.hasRecording } : {}),
    ...(opts.localizeStatus !== undefined ? { localizeStatus: opts.localizeStatus } : {}),
    ...(opts.proceduralHorror !== undefined ? { proceduralHorror: opts.proceduralHorror } : {}),
    onStart: () => {
      order.push('start');
      timeline.push('start');
      opts.onStart?.();
    },
    onWin: (score) => {
      order.push(`win:${score}`);
      timeline.push(`win:${score}`);
      opts.onWin?.(score);
    },
    onLost: () => {
      order.push('lost');
      timeline.push('lost');
      opts.onLost?.();
    },
    onStatusChange: (text) => {
      statuses.push(text);
    },
    onCaption: (line) => {
      captions.push(line);
    },
    onRender: (snapshot) => {
      snapshots.push(snapshot);
      if (snapshot.finale !== null && !finaleSeen) {
        finaleSeen = true;
        timeline.push('finale');
      }
    },
  });

  const h = {
    controller,
    clock,
    frames,
    keys,
    win,
    doc,
    order,
    timeline,
    statuses,
    captions,
    snapshots,
    /** A full key press: keydown then keyup. */
    press(code: string): void {
      keys.fire('keydown', keyEvent(code, false));
      keys.fire('keyup', keyEvent(code));
    },
    /** A key press while Shift is held. */
    chord(code: string): void {
      keys.fire('keydown', keyEvent('ShiftLeft'));
      h.press(code);
      keys.fire('keyup', keyEvent('ShiftLeft'));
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
    state(): Readonly<DeadFrequencyState> {
      return controller.getState();
    },
  };
  return h;
}

type Harness = ReturnType<typeof makeHarness>;

/** Runs frames until `predicate` holds (frames of `frameMs`, at most `maxMs` in total). */
function runUntil(h: Harness, predicate: () => boolean, frameMs = 50, maxMs = 30000): void {
  let elapsed = 0;
  while (!predicate() && elapsed < maxMs) {
    h.step(frameMs);
    elapsed += frameMs;
  }
  expect(predicate()).toBe(true);
}

/** Moves the tuner onto `target` with Shift+arrow (10) and plain arrow (1) key presses. */
function tuneTo(h: Harness, target: number): void {
  for (let guard = 0; guard < 60 && h.state().tuner !== target; guard += 1) {
    const diff = target - h.state().tuner;
    const code = diff > 0 ? 'ArrowRight' : 'ArrowLeft';
    if (Math.abs(diff) >= CFG.tuningLargeStep) h.chord(code);
    else h.press(code);
  }
  expect(h.state().tuner).toBe(target);
}

/**
 * Batch 06: follows the live Active_Target every frame (Displacements move it) until the lock.
 * The tuning bot reads the target from `getState()` only; it never sees the schedule.
 */
function lockTuning(h: Harness, viaDial = false): void {
  runUntil(h, () => {
    const s = h.state();
    if (s.session === 'playing' && s.phase === 'tuning' && s.tuner !== s.target) {
      if (viaDial) dialTo(h, s.target);
      else tuneTo(h, s.target);
    }
    return h.state().phase !== 'tuning';
  });
}

/** Turns the dial through the pointer API (no keys): down, moves of at most 20 degrees, up. */
function dialTo(h: Harness, target: number): void {
  const c = h.controller;
  c.dialPointerDown(0);
  let angle = 0;
  for (let guard = 0; guard < 80 && h.state().tuner !== target; guard += 1) {
    const diff = target - h.state().tuner;
    angle += Math.sign(diff) * Math.min(Math.abs(diff) * 2.7, 20);
    c.dialPointerMove(angle);
  }
  c.dialPointerUp();
  expect(h.state().tuner).toBe(target);
}

/** Starts the controller, presses Enter, discards the first frame and locks the tuner. */
function startAndLock(h: Harness, viaDial = false): void {
  h.controller.start();
  h.press('Enter');
  h.step(50); // The first frame after the start input discards its delta.
  lockTuning(h, viaDial);
}

/**
 * Batch 06: waits for the dialogue gate after a correct round, lets the minimum readable interval
 * pass and sends 'advance' (Enter) so the next round's tuning starts.
 */
function passDialogue(h: Harness): void {
  runUntil(h, () => h.state().phase === 'roundComplete');
  // CHANGED (task 3.19): the controller now sends `advance` itself once the reaction line is done
  // and the engine minimum has passed. Before: the test waited for the minimum and pressed Enter.
  runUntil(h, () => h.state().phase !== 'roundComplete');
  expect(h.state().phase).toBe('tuning');
}

/** Waits for the answer phase of `round`, types its sequence, confirms and passes the dialogue. */
function answerRound(h: Harness, round: number): void {
  runUntil(h, () => h.state().phase === 'answering' && h.state().round === round);
  for (const signal of h.state().sequences[round - 1]) h.press(KEY_FOR[signal]);
  h.press('Enter');
  if (round < 5) passDialogue(h);
}

/** A full winning run from `init` through the keys only. */
function playToWin(h: Harness, viaDial = false): void {
  startAndLock(h, viaDial);
  for (let round = 1; round <= 5; round += 1) {
    if (round > 1) lockTuning(h, viaDial);
    answerRound(h, round);
  }
}

/** The first signal that is not `signal`. */
function otherThan(signal: SignalId): SignalId {
  return SIGNAL_IDS.find((id) => id !== signal) as SignalId;
}

/** A full losing run: round 1 answered wrongly three times. */
function playToLoss(h: Harness): void {
  startAndLock(h);
  for (let error = 1; error <= 3; error += 1) {
    runUntil(h, () => h.state().phase === 'answering' || h.state().session === 'lost');
    if (h.state().session === 'lost') break;
    h.press(KEY_FOR[otherThan(h.state().sequences[0][0])]);
    h.press('Enter');
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  // The session language holder is module-level: every test starts in the default language.
  // CHANGED (task 3.19): that default is Spanish now (it was English). Tests that need English
  // select it explicitly.
  resetLanguage();
  resetSubtitles();
});

afterEach(() => {
  vi.useRealTimers();
  resetLanguage();
  resetSubtitles();
});

// ---------------------------------------------------------------------------
// Start and key bindings
// ---------------------------------------------------------------------------

describe('start and key bindings', () => {
  it('calls onStart exactly once for repeated Enter, including auto-repeat', () => {
    const h = makeHarness({ seed: 3 });
    h.controller.start();
    expect(h.state().session).toBe('ready');
    expect(h.count('start')).toBe(0);

    h.press('Enter');
    h.press('Enter');
    h.keys.fire('keydown', keyEvent('Enter', false));
    h.keys.fire('keydown', keyEvent('Enter', true));
    h.keys.fire('keyup', keyEvent('Enter'));
    h.step(50);
    h.press('Enter');
    h.press('NumpadEnter');

    expect(h.state().session).toBe('playing');
    expect(h.state().phase).toBe('tuning');
    expect(h.state().errors).toBe(0);
    expect(h.count('start')).toBe(1);
    h.controller.dispose();
  });

  it('starts from the Start button action as well, once', () => {
    const h = makeHarness();
    h.controller.start();
    h.controller.startRun();
    h.controller.startRun();
    h.press('Enter');
    expect(h.count('start')).toBe(1);
    h.controller.dispose();
  });

  it('calls preventDefault only for bound keys and never binds Escape', () => {
    const h = makeHarness();
    h.controller.start();
    let prevented = 0;
    const event = (code: string): KeyEventLike => ({
      code,
      repeat: false,
      preventDefault() {
        prevented += 1;
      },
    });
    h.keys.fire('keydown', event('Escape'));
    h.keys.fire('keydown', event('KeyQ'));
    expect(prevented).toBe(0);
    expect(Object.keys(DF_KEY_BINDINGS)).not.toContain('Escape');
    // CHANGED (Batch 06): Space is bound now (skip the transmission, advance the dialogue), so it
    // is the one extra key that calls preventDefault. Before: 3 bound keys and Space unbound.
    h.keys.fire('keydown', event('Space'));
    expect(prevented).toBe(1);
    h.keys.fire('keydown', event('ArrowLeft'));
    h.keys.fire('keydown', event('Digit1'));
    h.keys.fire('keydown', event('Enter'));
    expect(prevented).toBe(4);
    h.controller.dispose();
  });
});

// ---------------------------------------------------------------------------
// Tuning
// ---------------------------------------------------------------------------

describe('tuning keys (Req 27.5)', () => {
  it('changes the tuner by 1 per arrow and by 10 with Shift', () => {
    const h = makeHarness({ initialState: playingState({ tuner: 50 }) });
    h.controller.start();
    h.press('ArrowRight');
    expect(h.state().tuner).toBe(51);
    h.chord('ArrowRight');
    expect(h.state().tuner).toBe(61);
    h.chord('ArrowLeft');
    expect(h.state().tuner).toBe(51);
    h.press('ArrowLeft');
    expect(h.state().tuner).toBe(50);
    // Shift released: the next arrow is a single step again.
    h.press('ArrowRight');
    expect(h.state().tuner).toBe(51);
    h.controller.dispose();
  });

  it('clamps to 0 and 100', () => {
    const high = makeHarness({ initialState: playingState({ tuner: 95 }) });
    high.controller.start();
    high.chord('ArrowRight');
    expect(high.state().tuner).toBe(100);
    high.press('ArrowRight');
    expect(high.state().tuner).toBe(100);
    high.controller.dispose();

    const low = makeHarness({ initialState: playingState({ tuner: 3 }) });
    low.controller.start();
    low.chord('ArrowLeft');
    expect(low.state().tuner).toBe(0);
    low.press('ArrowLeft');
    expect(low.state().tuner).toBe(0);
    low.controller.dispose();
  });

  it('lets a held arrow repeat the tuning step (documented decision)', () => {
    const h = makeHarness({ initialState: playingState({ tuner: 50 }) });
    h.controller.start();
    h.keys.fire('keydown', keyEvent('ArrowRight', false));
    h.keys.fire('keydown', keyEvent('ArrowRight', true));
    h.keys.fire('keydown', keyEvent('ArrowRight', true));
    h.keys.fire('keyup', keyEvent('ArrowRight'));
    expect(h.state().tuner).toBe(53);
    h.controller.dispose();
  });

  it('tunes by the mouse deltas and ignores them outside tuning', () => {
    const h = makeHarness({ initialState: playingState({ tuner: 50 }) });
    h.controller.start();
    h.controller.tune(-10);
    h.controller.tune(-1);
    h.controller.tune(1);
    h.controller.tune(10);
    expect(h.state().tuner).toBe(50);
    h.controller.tune(500);
    expect(h.state().tuner).toBe(100);
    h.controller.dispose();

    const answering = makeHarness({ initialState: answeringState(1) });
    answering.controller.start();
    const before = answering.state().tuner;
    answering.controller.tune(5);
    expect(answering.state().tuner).toBe(before);
    answering.controller.dispose();
  });

  it('locks after 1500 ms of ticks inside the tolerance window', () => {
    const h = makeHarness({ initialState: playingState({ tuner: 62 }) });
    h.controller.start();
    h.step(50); // Discarded first frame.
    for (let i = 0; i < 29; i += 1) h.step(50);
    expect(h.state().phase).toBe('tuning');
    expect(h.state().holdMs).toBe(1450);
    h.step(50);
    expect(h.state().phase).toBe('listening');
    expect(h.state().round).toBe(1);
    expect(h.state().score).toBe(0);
    expect(h.state().errors).toBe(0);
    h.controller.dispose();
  });

  it('resets the hold timer when the tuner leaves the window', () => {
    const h = makeHarness({ initialState: playingState({ tuner: 62 }) });
    h.controller.start();
    h.step(50);
    for (let i = 0; i < 10; i += 1) h.step(50);
    expect(h.state().holdMs).toBe(500);
    h.chord('ArrowLeft');
    expect(h.state().holdMs).toBe(0);
    h.controller.dispose();
  });

  it('uses a valid narrative tuning target and falls back for an invalid one', () => {
    // Changed in 3.22: the narrative override is only the MHz base (`baseTarget`); the round
    // target (`target`) comes from the seeded zones and is unaffected by it.
    const narrative = makeHarness({ tuningTarget: 15 });
    expect(narrative.state().baseTarget).toBe(15);
    const invalid = makeHarness({ tuningTarget: 250 });
    expect(invalid.state().baseTarget).toBe(CFG.defaultTuningTarget);
    expect(invalid.state().target).toBe(narrative.state().target);
  });
});

// ---------------------------------------------------------------------------
// Pause
// ---------------------------------------------------------------------------

describe('pause (Req 3.4, 3.7, 27.14)', () => {
  const methods = [
    {
      name: 'window blur',
      pause: (h: Harness) => h.win.fire('blur'),
      resume: (h: Harness) => h.win.fire('focus'),
    },
    {
      name: 'hidden document',
      pause: (h: Harness) => {
        h.doc.visibilityState = 'hidden';
        h.doc.fire('visibilitychange');
      },
      resume: (h: Harness) => {
        h.doc.visibilityState = 'visible';
        h.doc.fire('visibilitychange');
      },
    },
    {
      name: 'focus leaving the container',
      pause: (h: Harness) => h.controller.setFocusOut(true),
      resume: (h: Harness) => h.controller.setFocusOut(false),
    },
  ];

  it.each(methods)('$name stops ticks and the lock timer, with no catch-up after resume', (method) => {
    const h = makeHarness({ initialState: playingState({ tuner: 62 }) });
    h.controller.start();
    h.step(50);
    for (let i = 0; i < 10; i += 1) h.step(50);
    expect(h.state().holdMs).toBe(500);

    method.pause(h);
    expect(h.controller.isPaused()).toBe(true);
    expect(h.snapshots[h.snapshots.length - 1].paused).toBe(true);
    for (let i = 0; i < 100; i += 1) h.step(50); // Five seconds while paused.
    expect(h.state().holdMs).toBe(500);
    expect(h.state().phase).toBe('tuning');

    // Input is ignored while paused.
    h.press('ArrowRight');
    expect(h.state().tuner).toBe(62);

    method.resume(h);
    expect(h.controller.isPaused()).toBe(false);
    h.step(50); // First delta after resume is discarded.
    expect(h.state().holdMs).toBe(500);
    for (let i = 0; i < 19; i += 1) h.step(50);
    expect(h.state().holdMs).toBe(1450);
    expect(h.state().phase).toBe('tuning');
    h.step(50);
    expect(h.state().phase).toBe('listening');
    h.controller.dispose();
  });

  it('does not report a pause before the run has started', () => {
    const h = makeHarness();
    h.controller.start();
    h.win.fire('blur');
    expect(h.controller.isPaused()).toBe(false);
    h.win.fire('focus');
    h.controller.dispose();
  });

  it('stops the sound when pausing', () => {
    const rig = makeAudioRig();
    const h = makeHarness({ initialState: playingState({ tuner: 62 }), audio: rig.engine });
    h.controller.start();
    h.win.fire('blur');
    expect(h.controller.isPaused()).toBe(true);
    h.controller.dispose();
    expect(rig.engine.activeNodeCount()).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Answer input
// ---------------------------------------------------------------------------

describe('answer keys (Req 29.2, 29.4 to 29.9, 29.11)', () => {
  it('ignores answer keys while listening', () => {
    const h = makeHarness({ initialState: listeningState(3) });
    h.controller.start();
    const before = h.state();
    for (const code of ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Numpad1', 'Backspace', 'KeyC', 'KeyR', 'Enter']) {
      h.press(code);
    }
    expect(h.state()).toBe(before);
    h.controller.dispose();
  });

  it('maps Digit and Numpad keys 1 to 4 to the four signals', () => {
    const h = makeHarness({ initialState: answeringState(4) });
    h.controller.start();
    h.press('Digit1');
    h.press('Numpad2');
    h.press('Digit3');
    h.press('Numpad4');
    expect(h.state().buffer).toEqual(['heartbeat', 'bell', 'beep', 'melody']);
    h.controller.dispose();
  });

  it('ignores auto-repeat of the digit keys', () => {
    const h = makeHarness({ initialState: answeringState(4) });
    h.controller.start();
    h.keys.fire('keydown', keyEvent('Digit1', false));
    for (let i = 0; i < 4; i += 1) h.keys.fire('keydown', keyEvent('Digit1', true));
    h.keys.fire('keyup', keyEvent('Digit1'));
    expect(h.state().buffer).toEqual(['heartbeat']);
    h.press('Digit2');
    expect(h.state().buffer).toEqual(['heartbeat', 'bell']);
    h.controller.dispose();
  });

  it('ignores auto-repeat of Backspace', () => {
    const h = makeHarness({ initialState: answeringState(4, ['bell', 'beep', 'melody']) });
    h.controller.start();
    h.keys.fire('keydown', keyEvent('Backspace', false));
    h.keys.fire('keydown', keyEvent('Backspace', true));
    h.keys.fire('keydown', keyEvent('Backspace', true));
    h.keys.fire('keyup', keyEvent('Backspace'));
    expect(h.state().buffer).toEqual(['bell', 'beep']);
    h.controller.dispose();
  });

  it('maps Backspace, C, R and Enter to undo, clear, replay and confirm', () => {
    const h = makeHarness({ initialState: answeringState(3) });
    h.controller.start();
    const sequences = h.state().sequences.map((s) => [...s]);

    h.press('Digit1');
    h.press('Digit2');
    h.press('Backspace');
    expect(h.state().buffer).toEqual(['heartbeat']);
    h.press('KeyC');
    expect(h.state().buffer).toEqual([]);

    h.press('Digit3');
    h.press('Digit3');
    h.press('Enter'); // Incomplete: 2 of 3.
    expect(h.state().hint).toBe(INCOMPLETE_HINT);
    expect(h.state().errors).toBe(0);
    expect(h.state().phase).toBe('answering');

    h.press('KeyR');
    expect(h.state().phase).toBe('listening');
    expect(h.state().buffer).toEqual([]);
    expect(h.state().errors).toBe(0);
    expect(h.state().score).toBe(0);
    expect(h.state().sequences.map((s) => [...s])).toEqual(sequences);
    h.controller.dispose();
  });

  it('confirms a wrong complete answer as an error with the progressive message', () => {
    const h = makeHarness({ initialState: answeringState(1) });
    h.controller.start();
    h.press(KEY_FOR[otherThan(h.state().sequences[0][0])]);
    h.press('Enter');
    expect(h.state().errors).toBe(1);
    expect(h.state().phase).toBe('interference');
    expect(h.state().message).toBe(CFG.messages.mismatch);
    expect(phaseLabel(h.state())).toBe('SIGNAL MISMATCH');
    h.controller.dispose();
  });

  it('accepts mouse actions for the same inputs', () => {
    const h = makeHarness({ initialState: answeringState(3) });
    h.controller.start();
    h.controller.press('bell');
    h.controller.press('beep');
    h.controller.undo();
    expect(h.state().buffer).toEqual(['bell']);
    h.controller.clear();
    expect(h.state().buffer).toEqual([]);
    h.controller.confirm();
    expect(h.state().hint).toBe(INCOMPLETE_HINT);
    h.controller.replay();
    expect(h.state().phase).toBe('listening');
    h.controller.dispose();
  });
});

// ---------------------------------------------------------------------------
// Full runs
// ---------------------------------------------------------------------------

describe('a full winning run from init through the keys (Req 30.8, 30.10)', () => {
  it('reaches won with score 100, no errors and exactly one win callback', () => {
    const h = makeHarness({ seed: 7 });
    playToWin(h);
    expect(h.state().session).toBe('won');
    expect(h.state().score).toBe(100);
    expect(h.state().errors).toBe(0);
    expect(h.state().pointsAwarded).toEqual([true, true, true, true, true]);
    expect(h.order).toEqual(['start', 'win:100']);
    expect(phaseLabel(h.state())).toBe('SIGNAL STABILIZED');

    // Later input and frames change nothing and emit nothing.
    const final = h.state();
    for (const code of ['Enter', 'Digit1', 'KeyR', 'ArrowLeft']) h.press(code);
    for (let i = 0; i < 10; i += 1) h.step(50);
    expect(h.state()).toBe(final);
    expect(h.order).toEqual(['start', 'win:100']);
    expect(h.captions.length).toBeGreaterThan(0);
    // CHANGED (task 3.19): narrative lines are published in the render snapshot (the overlay), not as
    // 'voice' captions, so every caption is an ambient bracketed text. Before: the dialogue and
    // transmission lines were 'voice' captions with their own ids.
    expect(h.captions.length).toBeGreaterThan(0);
    expect(h.captions.every((c) => c.kind === 'ambient')).toBe(true);
    expect(h.captions.every((c) => /^\[.+\]$/.test(c.text))).toBe(true);
    h.controller.dispose();
  });

  it('shows a lit cue for every playback entry in the published snapshots', () => {
    const h = makeHarness({ seed: 7 });
    playToWin(h);
    const lit = new Set<string>();
    for (const snapshot of h.snapshots) {
      const cue = snapshot.state.playback?.cue;
      if (cue !== undefined && cue !== null) lit.add(cue);
    }
    // Round sequences are known from the final state; every distinct signal was shown lit.
    const expected = new Set(h.state().sequences.flat());
    expect([...lit].sort()).toEqual([...expected].sort());
    h.controller.dispose();
  });
});

describe('a full losing run through three wrong confirmations (Req 30.6, 30.11)', () => {
  it('ends lost at the third error with one lost callback and no win', () => {
    const h = makeHarness({ seed: 7 });
    playToLoss(h);
    expect(h.state().session).toBe('lost');
    expect(h.state().errors).toBe(3);
    expect(h.state().phase).toBe('ended');
    expect(h.state().message).toBe(CFG.messages.terminated);
    expect(h.state().score).toBe(0);
    expect(h.order).toEqual(['start', 'lost']);
    expect(h.count('win')).toBe(0);

    const final = h.state();
    for (const code of ['Enter', 'Digit1', 'KeyR']) h.press(code);
    for (let i = 0; i < 10; i += 1) h.step(50);
    expect(h.state()).toBe(final);
    expect(h.order).toEqual(['start', 'lost']);
    h.controller.dispose();
  });

  it('does not end before the third error', () => {
    const h = makeHarness({ seed: 7 });
    startAndLock(h);
    for (let error = 1; error <= 2; error += 1) {
      runUntil(h, () => h.state().phase === 'answering');
      h.press(KEY_FOR[otherThan(h.state().sequences[0][0])]);
      h.press('Enter');
      expect(h.state().session).toBe('playing');
      expect(h.state().errors).toBe(error);
    }
    expect(h.count('lost')).toBe(0);
    h.controller.dispose();
  });
});

// ---------------------------------------------------------------------------
// Audio never changes gameplay (Req 6.13, 28.10, 31.9)
// ---------------------------------------------------------------------------

describe('audio independence', () => {
  function summary(h: Harness) {
    return {
      order: [...h.order],
      statuses: [...h.statuses],
      captions: h.captions.map((c) => ({ ...c })),
      state: structuredClone(h.state()),
      snapshotKeys: h.snapshots.map((s) => renderKey(s.state, s.paused, CFG)),
    };
  }

  it('gives identical states, callbacks, statuses and captions with sound, muted, unavailable and absent', () => {
    const runs: Array<ReturnType<typeof summary>> = [];
    const rigs: AudioRig[] = [];
    for (const variant of ['none', 'sound', 'muted', 'unavailable'] as const) {
      const rig =
        variant === 'none'
          ? null
          : makeAudioRig({ muted: variant === 'muted', unavailable: variant === 'unavailable' });
      if (rig !== null) rigs.push(rig);
      const h = makeHarness({ seed: 11, ...(rig !== null ? { audio: rig.engine } : {}) });
      playToWin(h);
      runs.push(summary(h));
      h.controller.dispose();
    }
    for (const run of runs.slice(1)) expect(run).toEqual(runs[0]);
    expect(runs[0].state.session).toBe('won');
    // The cue mapping was exercised in every audio variant, whatever the engine did with it.
    for (const rig of rigs) {
      expect(rig.played).toContain('df-lock');
      expect(rig.played.length).toBeGreaterThan(1);
    }
  });

  it('plays a distinct recipe when each playback cue lights and when a button is pressed', () => {
    const rig = makeAudioRig();
    const h = makeHarness({ seed: 5, audio: rig.engine });
    playToWin(h);
    const recipes = new Set(rig.played);
    for (const signal of new Set(h.state().sequences.flat())) {
      expect(recipes.has(`df-${signal}`)).toBe(true);
    }
    expect(recipes.has('df-lock')).toBe(true);
    h.controller.dispose();
  });

  it('survives a failing audio scope without changing the run', () => {
    const real = makeAudioRig();
    const failing: AudioEngine = {
      ...real.engine,
      createScope: () => ({
        play() {
          throw new Error('audio failed');
        },
        stopAll() {
          throw new Error('audio failed');
        },
        dispose() {
          throw new Error('audio failed');
        },
      }),
    };
    const h = makeHarness({ seed: 11, audio: failing });
    playToWin(h);
    expect(h.state().session).toBe('won');
    expect(h.order).toEqual(['start', 'win:100']);
    h.controller.dispose();
  });
});

// ---------------------------------------------------------------------------
// Cleanup and retry (Property 4, Req 8.x)
// ---------------------------------------------------------------------------

describe('dispose leaves nothing behind', () => {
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

    // Dispose in the middle of a run with sound playing.
    h.press('Enter');
    h.step(50);
    h.step(50);
    h.press('ArrowRight');
    expect(h.state().session).toBe('playing');
    expect(rig.engine.activeNodeCount()).toBeGreaterThan(0);

    h.controller.dispose();
    expect(h.frames.pendingCount()).toBe(0);
    expect(h.keys.listenerCount()).toBe(0);
    expect(h.win.listenerCount()).toBe(0);
    expect(h.doc.listenerCount()).toBe(0);
    expect(rig.engine.activeNodeCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaves zero resources after a finished run and after a mid-playback dispose', () => {
    const rig = makeAudioRig();
    const finished = makeHarness({ seed: 2, audio: rig.engine });
    playToWin(finished);
    finished.controller.dispose();
    expect(finished.listenerTotal()).toBe(0);
    expect(finished.frames.pendingCount()).toBe(0);

    const mid = makeHarness({ seed: 2, audio: rig.engine });
    startAndLock(mid);
    runUntil(mid, () => mid.state().phase === 'answering');
    mid.press('KeyR'); // Back into playback.
    mid.step(50);
    mid.controller.dispose();
    expect(mid.listenerTotal()).toBe(0);
    expect(mid.frames.pendingCount()).toBe(0);
    expect(rig.engine.activeNodeCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ignores keys, frames and window events after dispose', () => {
    const h = makeHarness({ initialState: answeringState(4) });
    h.controller.start();
    h.press('Digit1');
    h.controller.dispose();
    const before = h.state();
    const statusCount = h.statuses.length;
    h.press('Digit2');
    h.press('Enter');
    h.controller.press('bell');
    h.controller.confirm();
    h.step(50);
    h.win.fire('blur');
    h.doc.fire('visibilitychange');
    h.controller.setFocusOut(true);
    expect(h.state()).toBe(before);
    expect(h.statuses.length).toBe(statusCount);
    expect(h.frames.pendingCount()).toBe(0);
    expect(h.listenerTotal()).toBe(0);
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
    expect(twice.frames.pendingCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('retry (dispose and a new controller with a new seed)', () => {
  it('gives a fresh run with one new start', () => {
    const first = makeHarness({ seed: 1 });
    first.controller.start();
    first.press('Enter');
    first.press('ArrowRight');
    expect(first.count('start')).toBe(1);
    const firstSeed = first.state().rngSeed;
    first.controller.dispose();

    const second = makeHarness({ seed: 2 });
    second.controller.start();
    expect(second.state().rngSeed).not.toBe(firstSeed);
    expect(second.state().session).toBe('ready');
    expect(second.state().score).toBe(0);
    expect(second.state().errors).toBe(0);
    expect(second.state().buffer).toEqual([]);
    expect(second.count('start')).toBe(0);
    second.press('Enter');
    second.press('Enter');
    expect(second.count('start')).toBe(1);
    second.controller.dispose();
  });
});

// ---------------------------------------------------------------------------
// View helpers
// ---------------------------------------------------------------------------

describe('phase labels, status text and render key', () => {
  it('labels each phase clearly', () => {
    expect(phaseLabel(init(1))).toBe('READY');
    expect(phaseLabel(playingState())).toBe('TUNING');
    expect(phaseLabel(listeningState(2))).toBe('LISTENING');
    expect(phaseLabel(answeringState(2))).toBe('YOUR TURN');
    expect(phaseLabel({ ...listeningState(4), playback: null, manifestation: { round: 4, remainingMs: 800 } })).toBe(
      'STAND BY',
    );
    expect(phaseLabel({ ...answeringState(1), session: 'won', phase: 'finalTransmission' })).toBe(
      'SIGNAL STABILIZED',
    );
    expect(phaseLabel({ ...answeringState(1), session: 'lost', phase: 'ended' })).toBe('CONNECTION TERMINATED');
  });

  it('announces score, round and errors, the pause, and the end results', () => {
    expect(statusText(init(1), false)).toBe('Ready. Press Enter to start.');
    expect(statusText(playingState(), false)).toContain('Tuning');
    expect(statusText(playingState(), true)).toContain('Paused');
    const state = { ...answeringState(2), score: 10, errors: 1 };
    // CHANGED (Batch 06): the instruction is the approved radio text. Before: '... REPEAT THE SEQUENCE AND CONFIRM.'
    expect(statusText(state, false)).toBe(
      'YOUR TURN. Round 2 of 5. Score 10. Errors 1 of 3. REPEAT THE SEQUENCE.',
    );
    expect(statusText({ ...state, hint: INCOMPLETE_HINT }, false)).toContain(INCOMPLETE_HINT);
    expect(statusText({ ...state, session: 'won', score: 100 }, false)).toBe('Signal stabilized. Score 100.');
    expect(statusText({ ...state, session: 'lost' }, false)).toBe('Connection terminated. Score 10.');
  });

  it('changes the render key only when something visible changes', () => {
    const base = playingState({ tuner: 62 });
    expect(renderKey({ ...base, holdMs: 10 }, false, CFG)).toBe(renderKey(base, false, CFG));
    expect(renderKey({ ...base, holdMs: 100 }, false, CFG)).not.toBe(renderKey(base, false, CFG));
    expect(renderKey({ ...base, tuner: 63 }, false, CFG)).not.toBe(renderKey(base, false, CFG));
    expect(renderKey(base, true, CFG)).not.toBe(renderKey(base, false, CFG));
  });

  it('does not publish a status or snapshot twice in a row for the same content', () => {
    const h = makeHarness({ seed: 4 });
    startAndLock(h);
    for (let i = 1; i < h.statuses.length; i += 1) expect(h.statuses[i]).not.toBe(h.statuses[i - 1]);
    const keys = h.snapshots.map((s) => renderKey(s.state, s.paused, CFG));
    for (let i = 1; i < keys.length; i += 1) expect(keys[i]).not.toBe(keys[i - 1]);
    expect(h.statuses[0]).toBe('Ready. Press Enter to start.');
    h.controller.dispose();
  });
});

// ---------------------------------------------------------------------------
// Phase instructions and inactive-control notes (Batch 05, Req 29.18, 29.19)
// ---------------------------------------------------------------------------

describe('phase instruction line', () => {
  // Changed in 3.22: was `init(1).target`; the round target is now seeded, so use the fixture's pinned target.
  const target = playingState().target;

  const preRollState: DeadFrequencyState = {
    ...listeningState(2),
    playback: null,
    preRollRemainingMs: CFG.preRollMs,
  };
  const manifestationState: DeadFrequencyState = {
    ...listeningState(4),
    playback: null,
    manifestation: { round: 4, remainingMs: 800 },
  };
  const interferenceState: DeadFrequencyState = {
    ...listeningState(1),
    phase: 'interference',
    errors: 1,
    message: CFG.messages.mismatch,
  };

  // CHANGED (Batch 06): the Batch 05 strings are replaced by the approved radio instructions.
  it('uses the exact English text of the Batch 06 instructions', () => {
    expect(INSTRUCTION_FIND).toBe('FIND THE STRONGEST SIGNAL.');
    expect(INSTRUCTION_HOLD).toBe('HOLD THE FREQUENCY.');
    expect(INSTRUCTION_LISTEN).toBe('LISTEN TO THE TRANSMISSION.');
    expect(INSTRUCTION_REPEAT).toBe('REPEAT THE SEQUENCE.');
    expect(INSTRUCTION_RECOVERED).toBe('MESSAGE RECOVERED.');
  });

  it('maps every phase to its instruction', () => {
    expect(phaseInstruction(init(1))).toBeNull(); // ready screen has its own text
    expect(phaseInstruction(playingState({ tuner: 10 }))).toBe(INSTRUCTION_FIND);
    // CHANGED: inside the window the instruction is HOLD (before: 'SIGNAL DETECTED — HOLD FREQUENCY.').
    expect(phaseInstruction(playingState({ tuner: target - 3 }))).toBe(INSTRUCTION_HOLD);
    expect(phaseInstruction(playingState({ tuner: target + 3 }))).toBe(INSTRUCTION_HOLD);
    expect(phaseInstruction(playingState({ tuner: target - 4 }))).toBe(INSTRUCTION_FIND);
    expect(phaseInstruction(listeningState(2))).toBe(INSTRUCTION_LISTEN);
    expect(phaseInstruction(preRollState)).toBe(INSTRUCTION_LISTEN);
    expect(phaseInstruction(manifestationState)).toBe(INSTRUCTION_LISTEN);
    expect(phaseInstruction(interferenceState)).toBe(INSTRUCTION_LISTEN);
    expect(phaseInstruction(answeringState(2))).toBe(INSTRUCTION_REPEAT);
    expect(phaseInstruction({ ...answeringState(5), session: 'won', phase: 'finalTransmission' })).toBeNull();
    expect(phaseInstruction({ ...answeringState(1), session: 'lost', phase: 'ended' })).toBeNull();
    // CHANGED: 'evaluating' now reads REPEAT (before: null); the engine never holds that phase.
    expect(phaseInstruction({ ...answeringState(1), phase: 'evaluating' })).toBe(INSTRUCTION_REPEAT);
    // CHANGED: roundComplete is the dialogue pause (before: null).
    expect(phaseInstruction({ ...answeringState(1), phase: 'roundComplete' })).toBe(INSTRUCTION_RECOVERED);
  });

  it('honors a custom lock window', () => {
    // CHANGED (DF Lost Signal): the lock window is now clarity >= lockThreshold, so a window of
    // 5 or 6 steps is configured as falloff 50 or 60 with threshold 0.9 (was toleranceSteps 5 or 6).
    const state = playingState({ tuner: target - 6 });
    expect(phaseInstruction(state, { clarityFalloffSteps: 50, lockThreshold: 0.9 })).toBe(INSTRUCTION_FIND);
    expect(phaseInstruction(state, { clarityFalloffSteps: 60, lockThreshold: 0.9 })).toBe(INSTRUCTION_HOLD);
  });

  it('appears in the live-region text, and interference keeps the engine message visible', () => {
    expect(statusText(playingState({ tuner: 10 }), false)).toBe(`Tuning. ${INSTRUCTION_FIND}`);
    expect(statusText(playingState({ tuner: target }), false)).toBe(`Tuning. ${INSTRUCTION_HOLD}`);
    expect(statusText(preRollState, false)).toContain(INSTRUCTION_LISTEN);
    expect(statusText(manifestationState, false)).toContain(INSTRUCTION_LISTEN);
    const interference = statusText(interferenceState, false);
    expect(interference).toContain(CFG.messages.mismatch);
    expect(interference).toContain(INSTRUCTION_LISTEN);
    expect(statusText(answeringState(2), false)).toContain(INSTRUCTION_REPEAT);
    expect(phaseLabel(interferenceState)).toBe(CFG.messages.mismatch);
  });

  it('labels inactive controls with a short note per phase and none while active', () => {
    expect(answerControlsNote(init(1), false)).toBeNull();
    expect(answerControlsNote(playingState({ tuner: 10 }), false)).toBe('Inactive while tuning');
    expect(answerControlsNote(listeningState(2), false)).toBe('Inactive while listening');
    expect(answerControlsNote(interferenceState, false)).toBe('Inactive while listening');
    expect(answerControlsNote(preRollState, false)).toBe('Inactive while listening');
    expect(answerControlsNote(answeringState(2), false)).toBeNull();
    expect(answerControlsNote(answeringState(2), true)).toBe('Inactive while paused');
    expect(answerControlsNote({ ...answeringState(1), session: 'won', phase: 'finalTransmission' }, false)).toBe(
      'Inactive: run finished',
    );
    expect(answerControlsNote({ ...answeringState(1), session: 'lost', phase: 'ended' }, false)).toBe(
      'Inactive: run finished',
    );

    expect(tuningControlsNote(init(1), false)).toBeNull();
    expect(tuningControlsNote(playingState({ tuner: 10 }), false)).toBeNull();
    expect(tuningControlsNote(playingState({ tuner: 10 }), true)).toBe('Inactive while paused');
    expect(tuningControlsNote(listeningState(1), false)).toBe('Inactive after tuning');
    expect(tuningControlsNote(answeringState(1), false)).toBe('Inactive after tuning');
    expect(tuningControlsNote({ ...answeringState(1), session: 'lost', phase: 'ended' }, false)).toBe(
      'Inactive: run finished',
    );
  });
});

// ---------------------------------------------------------------------------
// Pre-playback interval through the controller (Batch 05, Req 29.14 to 29.16)
// ---------------------------------------------------------------------------

describe('pre-playback interval through the controller', () => {
  it('shows no lit cue and ignores answer keys for preRollMs, then lights the first cue', () => {
    const h = makeHarness({ seed: 7 });
    startAndLock(h);
    expect(h.state().phase).toBe('listening');
    expect(h.state().preRollRemainingMs).toBe(CFG.preRollMs);
    const first = h.state().sequences[0][0];

    for (let i = 1; i <= CFG.preRollMs / 50 - 1; i += 1) {
      h.step(50);
      expect(h.state().playback).toBeNull();
      expect(h.state().preRollRemainingMs).toBe(CFG.preRollMs - 50 * i);
      const before = h.state();
      for (const code of ['Digit1', 'Digit2', 'Backspace', 'KeyC', 'KeyR', 'Enter', 'ArrowRight']) h.press(code);
      h.controller.press('bell');
      h.controller.replay();
      h.controller.confirm();
      h.controller.tune(5);
      expect(h.state()).toBe(before);
    }
    h.step(50);
    expect(h.state().preRollRemainingMs).toBeNull();
    expect(h.state().playback).toEqual({ index: 0, elapsedMs: 0, cue: first });
    h.controller.dispose();
  });

  it('is frozen while paused and continues without catch-up after the resume', () => {
    const h = makeHarness({ seed: 7 });
    startAndLock(h);
    h.step(50);
    h.step(50);
    expect(h.state().preRollRemainingMs).toBe(CFG.preRollMs - 100);
    h.win.fire('blur');
    expect(h.controller.isPaused()).toBe(true);
    for (let i = 0; i < 40; i += 1) h.step(50); // Two seconds while paused.
    expect(h.state().preRollRemainingMs).toBe(CFG.preRollMs - 100);
    expect(h.state().playback).toBeNull();
    h.win.fire('focus');
    h.step(50); // The first frame after the resume is discarded.
    expect(h.state().preRollRemainingMs).toBe(CFG.preRollMs - 100);
    for (let i = 0; i < 5; i += 1) h.step(50);
    expect(h.state().preRollRemainingMs).toBe(50);
    expect(h.state().playback).toBeNull();
    h.step(50);
    expect(h.state().preRollRemainingMs).toBeNull();
    expect(h.state().playback?.index).toBe(0);
    h.controller.dispose();
  });

  it('behaves identically with sound, muted, unavailable and absent audio, and plays no signal before the first cue', () => {
    const signalRecipes = new Set(['df-heartbeat', 'df-bell', 'df-beep', 'df-melody']);
    const timelines: string[][] = [];
    for (const variant of ['none', 'sound', 'muted', 'unavailable'] as const) {
      const rig =
        variant === 'none'
          ? null
          : makeAudioRig({ muted: variant === 'muted', unavailable: variant === 'unavailable' });
      const h = makeHarness({ seed: 9, ...(rig !== null ? { audio: rig.engine } : {}) });
      startAndLock(h);
      const playedAtLock = rig !== null ? rig.played.length : 0;
      const line: string[] = [];
      for (let i = 0; i < 24; i += 1) {
        h.step(50);
        const s = h.state();
        line.push(`${s.phase}|${s.preRollRemainingMs}|${s.playback?.cue ?? '-'}`);
        if (rig !== null && s.preRollRemainingMs !== null) {
          // Only feedback sounds (the lock chime) may have played so far, never a signal recipe.
          expect(rig.played.slice(playedAtLock).filter((id) => signalRecipes.has(id))).toEqual([]);
        }
      }
      if (rig !== null) {
        expect(rig.played).toContain('df-lock');
        expect(rig.played.slice(playedAtLock).some((id) => signalRecipes.has(id))).toBe(true);
      }
      timelines.push(line);
      h.controller.dispose();
    }
    for (const line of timelines.slice(1)) expect(line).toEqual(timelines[0]);
  });
});

// ---------------------------------------------------------------------------
// Escape is never handled by the controller (Batch 05, Req 29.20)
// ---------------------------------------------------------------------------

describe('Escape is left to the shell exit shortcut in every state', () => {
  function spyEvent(code: string, repeat = false) {
    const calls = { prevented: 0, stopped: 0 };
    const event = {
      code,
      repeat,
      preventDefault() {
        calls.prevented += 1;
      },
      stopPropagation() {
        calls.stopped += 1;
      },
    } as KeyEventLike;
    return { event, calls };
  }

  const target = init(1).target;
  const preRoll: DeadFrequencyState = {
    ...listeningState(2),
    playback: null,
    preRollRemainingMs: CFG.preRollMs,
  };
  const scenarios: Array<[string, () => Harness]> = [
    ['ready', () => makeHarness({ initialState: init(1) })],
    ['tuning', () => makeHarness({ initialState: playingState({ tuner: 10 }) })],
    ['tuning within tolerance', () => makeHarness({ initialState: playingState({ tuner: target }) })],
    ['pre-roll', () => makeHarness({ initialState: preRoll })],
    ['listening', () => makeHarness({ initialState: listeningState(2) })],
    ['answering', () => makeHarness({ initialState: answeringState(2) })],
    [
      'interference',
      () =>
        makeHarness({
          initialState: { ...listeningState(1), phase: 'interference', errors: 1, message: CFG.messages.mismatch },
        }),
    ],
    [
      'paused',
      () => {
        const h = makeHarness({ initialState: playingState({ tuner: 10 }) });
        h.controller.start();
        h.win.fire('blur');
        return h;
      },
    ],
    [
      'won',
      () =>
        makeHarness({
          initialState: { ...answeringState(5), session: 'won', phase: 'finalTransmission', score: 100 },
        }),
    ],
    [
      'lost',
      () =>
        makeHarness({ initialState: { ...answeringState(1), session: 'lost', phase: 'ended', errors: 3 } }),
    ],
    // Batch 06: the dialogue gate and the running transmission are covered as well.
    ['roundComplete (dialogue open)', () => makeHarness({ initialState: roundCompleteState(2, 0) })],
    ['roundComplete (advance allowed)', () => makeHarness({ initialState: roundCompleteState(2, CFG.dialogueMinMs) })],
    ['transmission', () => makeHarness({ initialState: wonState() })],
  ];

  it.each(scenarios)('%s: the controller does not handle Escape', (name, make) => {
    const h = make();
    h.controller.start(); // Idempotent for the paused scenario, which already started it.
    if (name === 'paused') expect(h.controller.isPaused()).toBe(true);
    const state = h.state();
    const orderBefore = [...h.order];
    const statusesBefore = h.statuses.length;
    const snapshotsBefore = h.snapshots.length;

    const down = spyEvent('Escape');
    const up = spyEvent('Escape');
    h.keys.fire('keydown', down.event);
    h.keys.fire('keyup', up.event);
    // Shift held and an auto-repeat Escape are not handled either.
    h.keys.fire('keydown', keyEvent('ShiftLeft'));
    const shifted = spyEvent('Escape');
    h.keys.fire('keydown', shifted.event);
    h.keys.fire('keyup', keyEvent('ShiftLeft'));
    const repeated = spyEvent('Escape', true);
    h.keys.fire('keydown', repeated.event);

    for (const spy of [down, up, shifted, repeated]) {
      expect(spy.calls.prevented).toBe(0);
      expect(spy.calls.stopped).toBe(0);
    }
    expect(h.state()).toBe(state);
    expect(h.order).toEqual(orderBefore);
    expect(h.statuses.length).toBe(statusesBefore);
    expect(h.snapshots.length).toBe(snapshotsBefore);
    expect(Object.keys(DF_KEY_BINDINGS)).not.toContain('Escape');
    h.controller.dispose();
    expect(h.listenerTotal()).toBe(0);
  });

  it('does not handle Escape while an arrow key auto-repeats during tuning, and keeps tuning working', () => {
    const h = makeHarness({ initialState: playingState({ tuner: 50 }) });
    h.controller.start();
    h.keys.fire('keydown', keyEvent('ArrowRight', false));
    h.keys.fire('keydown', keyEvent('ArrowRight', true));
    const escape = spyEvent('Escape');
    h.keys.fire('keydown', escape.event);
    h.keys.fire('keydown', keyEvent('ArrowRight', true));
    h.keys.fire('keyup', keyEvent('ArrowRight'));
    expect(escape.calls.prevented).toBe(0);
    expect(escape.calls.stopped).toBe(0);
    expect(h.state().tuner).toBe(53); // Three arrow events, none from Escape.
    h.controller.dispose();
  });

  it('registers only keydown and keyup listeners on its key target, none of which binds Escape', () => {
    const h = makeHarness();
    h.controller.start();
    expect(h.keys.listenerCount('keydown')).toBe(1);
    expect(h.keys.listenerCount('keyup')).toBe(1);
    expect(h.keys.listenerCount()).toBe(2);
    h.controller.dispose();
  });
});

// ===========================================================================
// Batch 06: dialogue gate, victory, transmission, loss, dial, ghosts, audio, voice, language,
// pause, cleanup and emission (tasks 3.7 renderer side, 3.8, 3.9).
// ===========================================================================

/** Everything observable about a finished run, for "identical with and without X" checks. */
function summarize(h: Harness) {
  return {
    order: [...h.order],
    statuses: [...h.statuses],
    captions: h.captions.map((c) => ({ ...c })),
    state: structuredClone(h.state()),
    snapshotKeys: h.snapshots.map((s) => renderKey(s.state, s.paused, CFG)),
  };
}

/** Frames until the victory or defeat presentation shows its final screen. */
function finishFinale(h: Harness): void {
  runUntil(h, () => h.controller.getFinale()?.complete === true, 100, 90000);
}

/** The finale step ids seen while it runs, and the clock time each was first seen. */
function recordSteps(h: Harness): { steps: string[]; at: Record<string, number> } {
  const steps: string[] = [];
  const at: Record<string, number> = {};
  const record = (): void => {
    const f = h.controller.getFinale();
    if (f !== null && steps[steps.length - 1] !== f.stepId) {
      steps.push(f.stepId);
      at[f.stepId] = h.clock.now();
    }
  };
  record();
  runUntil(
    h,
    () => {
      record();
      return h.controller.getFinale()?.complete === true;
    },
    50,
    90000,
  );
  return { steps, at };
}

describe('dialogue gate through the controller (Req 30.15, 30.16, 33.14)', () => {
  it('ignores Enter, Space and the Continue action until the minimum interval, then advances', () => {
    const voice = makeFakeVoice();
    const h = makeHarness({ initialState: roundCompleteState(1, 0), voice });
    h.controller.start();
    h.step(50); // Discarded first frame.
    const gate = h.state();
    h.press('Enter');
    h.press('Space');
    h.controller.advance();
    expect(h.state()).toBe(gate);
    for (let i = 0; i < 24; i += 1) h.step(100);
    expect(h.state().dialogue?.elapsedMs).toBe(2400);
    h.press('Enter');
    expect(h.state().phase).toBe('roundComplete');
    h.step(100);
    expect(h.state().dialogue?.elapsedMs).toBe(CFG.dialogueMinMs);
    h.press('Enter');
    expect(h.state().phase).toBe('tuning');
    expect(h.state().round).toBe(2);
    // CHANGED (task 3.19): the speech synthesis voice is no longer used for narrative lines, so
    // leaving the gate cancels no speech. Before: `expect(voice.cancels).toBeGreaterThan(0)`.
    expect(voice.spoken).toEqual([]);
    h.controller.dispose();
  });

  it('lets Space and the Continue action advance once allowed', () => {
    const bySpace = makeHarness({ initialState: roundCompleteState(2, CFG.dialogueMinMs) });
    bySpace.controller.start();
    bySpace.press('Space');
    expect(bySpace.state().phase).toBe('tuning');
    expect(bySpace.state().round).toBe(3);
    bySpace.controller.dispose();

    const byButton = makeHarness({ initialState: roundCompleteState(3, CFG.dialogueMinMs) });
    byButton.controller.start();
    byButton.controller.advance();
    expect(byButton.state().phase).toBe('tuning');
    expect(byButton.state().round).toBe(4);
    byButton.controller.dispose();
  });

  it('is frozen while paused: the interval does not elapse and nothing catches up after the resume', () => {
    const h = makeHarness({ initialState: roundCompleteState(1, 0) });
    h.controller.start();
    h.step(50);
    for (let i = 0; i < 10; i += 1) h.step(100);
    expect(h.state().dialogue?.elapsedMs).toBe(1000);
    h.win.fire('blur');
    for (let i = 0; i < 100; i += 1) h.step(100);
    expect(h.state().dialogue?.elapsedMs).toBe(1000);
    h.press('Enter');
    expect(h.state().phase).toBe('roundComplete');
    h.win.fire('focus');
    h.step(100); // First frame after the resume: discarded.
    expect(h.state().dialogue?.elapsedMs).toBe(1000);
    h.step(100);
    expect(h.state().dialogue?.elapsedMs).toBe(1100);
    h.controller.dispose();
  });

  it('keeps the radio model dialogue helper following the language (legacy catalog, not shown by the view)', () => {
    const state = roundCompleteState(1, 0);
    expect(radioModelFor(state, 'es', { reducedMotion: false, reducedDistortion: false }, CFG).dialogue?.text).toBe(
      dialogueFor(1, 'es')?.text,
    );
    expect(radioModelFor(state, 'en', { reducedMotion: false, reducedDistortion: false }, CFG).dialogue?.text).toBe(
      dialogueFor(1, 'en')?.text,
    );
  });
});

// CHANGED (task 3.19): the old three-line archive-09 transmission (roundFiveDialogue, silence,
// powerDown, line1 to line3, completion display) is superseded by the victory and defeat timelines
// (finaleTimeline.ts, run by finaleRunner.ts). Its stage tests are replaced by the Lost Signal
// finale tests at the end of this file, and the ones below that stay valid are adapted.
describe('victory presentation through the controller (Req 33.17 to 33.19)', () => {
  it('calls onWin(100) exactly once BEFORE the finale starts and keeps the engine state untouched', () => {
    const h = makeHarness({ seed: 7 });
    playToWin(h);
    const wonState = h.state();
    expect(wonState.session).toBe('won');
    expect(h.count('win')).toBe(1);
    expect(h.order).toEqual(['start', 'win:100']);
    const winAt = h.timeline.indexOf('win:100');
    expect(winAt).toBeGreaterThan(-1);
    expect(h.timeline.indexOf('finale')).toBeGreaterThan(winAt);

    const { steps, at } = recordSteps(h);
    // No Maya round 5 replay: the finale is silence, Julian, disconnect, whisper, tone, screen.
    expect(steps).toEqual(['silence', 'julian-final', 'disconnect', 'final-whisper', 'final-tone', 'completion']);
    const silenceMs = at['julian-final'] - at.silence;
    expect(silenceMs).toBeGreaterThanOrEqual(3000);
    expect(silenceMs).toBeLessThan(3100);

    const view = h.controller.getFinale() as DfFinaleView;
    expect(view.kind).toBe('victory');
    expect(view.title).toBe('TRANSMISIÓN FINALIZADA');
    expect(view.actions).toEqual(['continue']);
    expect(JSON.stringify(view)).not.toMatch(/unlock|desbloque/i);
    expect(finaleStatusText(view, 100)).toBe('Transmission ended. Score 100 of 100. Return to the arcade.');
    expect(finaleStatusText(view, 100)).not.toMatch(/unlock|archive/i);

    // The engine state object is never replaced by the presentation, and the win is not repeated.
    expect(h.state()).toBe(wonState);
    expect(h.count('win')).toBe(1);
    expect(h.order).toEqual(['start', 'win:100']);
    h.controller.dispose();
  }, 30000); // Seeded five-round run plus the simulated finale.

  it('English shows TRANSMISSION ENDED and the English clue text', () => {
    setLanguage('en');
    const h = makeHarness({ initialState: wonState() });
    h.controller.start();
    finishFinale(h);
    const view = h.controller.getFinale() as DfFinaleView;
    expect(view.title).toBe('TRANSMISSION ENDED');
    expect(view.clue).toBe(lineTextFor('victory', 'en'));
    h.controller.dispose();
  });

  it('Space and Enter do nothing during the finale, and the win callback is never repeated', () => {
    const h = makeHarness({ seed: 7 });
    playToWin(h);
    for (let i = 0; i < 10; i += 1) h.step(50);
    expect(h.controller.getFinale()?.complete).toBe(false);
    h.press('Space');
    h.press('Enter');
    expect(h.controller.getFinale()?.complete).toBe(false);
    finishFinale(h);
    h.press('Space');
    h.press('Enter');
    for (let i = 0; i < 20; i += 1) h.step(100);
    expect(h.controller.getFinale()?.stepId).toBe('completion');
    expect(h.count('win')).toBe(1);
    expect(h.order).toEqual(['start', 'win:100']);
    expect(h.state().session).toBe('won');
    expect(h.state().score).toBe(100);
    h.controller.dispose();
  }, 30000); // Seeded five-round run through the keys.

  it('is identical without a voice, with a failing voice and with a voice whose cancel throws', () => {
    const runs: Array<ReturnType<typeof summarize>> = [];
    const throwing: VoicePlayer = {
      ...makeFakeVoice({ throwOnSpeak: true }),
      cancel() {
        throw new Error('voice failed');
      },
    };
    const players: Array<VoicePlayer | undefined> = [
      undefined,
      makeFakeVoice({ throwOnSpeak: true }),
      makeFakeVoice(),
      throwing,
    ];
    for (const voice of players) {
      const h = makeHarness({ seed: 3, ...(voice !== undefined ? { voice } : {}) });
      playToWin(h);
      finishFinale(h);
      runs.push(summarize(h));
      h.controller.dispose();
    }
    for (const run of runs.slice(1)) expect(run).toEqual(runs[0]);
    expect(runs[0].state.session).toBe('won');
    expect(runs[0].order).toEqual(['start', 'win:100']);
  }, 30000); // Four seeded five-round runs plus their presentations.

  it('freezes the finale while paused and does not catch up after the resume', () => {
    const h = makeHarness({ initialState: wonState() });
    h.controller.start();
    h.step(50);
    for (let i = 0; i < 20; i += 1) h.step(100); // 2 s into the 3 s silence
    expect(h.controller.getFinale()?.stepId).toBe('silence');
    h.win.fire('blur');
    expect(h.controller.isPaused()).toBe(true);
    for (let i = 0; i < 200; i += 1) h.step(100); // 20 s while paused
    expect(h.controller.getFinale()?.stepId).toBe('silence');
    h.press('Space'); // Input is ignored while paused.
    expect(h.controller.getFinale()?.complete).toBe(false);
    h.win.fire('focus');
    h.step(100); // Discarded.
    expect(h.controller.getFinale()?.stepId).toBe('silence');
    for (let i = 0; i < 5; i += 1) h.step(100); // Pause cut nothing: the silence step restarts, 3 s from its beginning.
    expect(h.controller.getFinale()?.stepId).toBe('silence');
    for (let i = 0; i < 30; i += 1) h.step(100);
    expect(h.controller.getFinale()?.stepId).toBe('julian-final');
    h.controller.dispose();
  });
});

describe('losing runs (Req 30.6, 30.13, 30.14)', () => {
  it('ends lost after three connection failures by idling, once, and starts the defeat presentation', () => {
    const rig = makeAudioRig();
    const h = makeHarness({ seed: 7, audio: rig.engine });
    startAndLock(h);
    answerRound(h, 1);
    expect(h.state().score).toBe(10);
    // Idle in round 2: the Displacement moves the target and the stability drains to 0, three times.
    runUntil(h, () => h.state().session === 'lost', 100, 240000);
    expect(h.state().errors).toBe(3);
    expect(h.state().phase).toBe('ended');
    expect(h.state().connectionFailure).toBe(3);
    expect(h.state().score).toBe(10); // Earned progress is never reset.
    expect(h.state().pointsAwarded).toEqual([true, false, false, false, false]);
    expect(h.order).toEqual(['start', 'lost']);
    expect(h.count('win')).toBe(0);
    // CHANGED (task 3.19): the failure lines are the recordings maya-error-01, sam-error-02 and
    // maya-defeat now (tested with fake samples at the end of this file); the speech voice
    // and the 'df-failure-N' captions are gone. The defeat presentation starts at the loss.
    expect(h.controller.getFinale()?.kind).toBe('defeat');
    const radio = radioModelFor(h.state(), 'en', { reducedMotion: false, reducedDistortion: false }, CFG);
    expect(radio.failureDialogue).toBe('Julian... the signal is gone...');
    expect(radio.technicalMessage).toBe(CFG.messages.terminated);
    expect(
      radioModelFor(h.state(), 'es', { reducedMotion: false, reducedDistortion: false }, CFG).failureDialogue,
    ).toBe('Julian... la señal se ha ido...');

    // Lost connection cues for failures 1 and 2, the controlled static for the third.
    expect(rig.played.filter((id) => id === 'df-connection-lost')).toHaveLength(2);
    expect(rig.played.filter((id) => id === 'df-terminated')).toHaveLength(1);
    expect(h.captions.some((c) => c.text === '[signal lost]')).toBe(true);

    // Silence afterwards: no ambience grain starts, and the run stays terminal.
    const playedAtLoss = rig.played.length;
    const final = h.state();
    for (let i = 0; i < 40; i += 1) h.step(100);
    expect(rig.played.slice(playedAtLoss).filter((id) => id.startsWith('df-amb-'))).toEqual([]);
    expect(h.state()).toBe(final);
    expect(h.order).toEqual(['start', 'lost']);
    h.controller.dispose();
    expect(rig.engine.activeNodeCount()).toBe(0);
  }, 30000); // About 100 simulated seconds of idling in 100 ms frames.

  it('ends lost at the third wrong confirmation with the controlled static instead of the buzz', () => {
    const rig = makeAudioRig();
    const h = makeHarness({ seed: 7, audio: rig.engine });
    playToLoss(h);
    expect(h.state().session).toBe('lost');
    expect(h.order).toEqual(['start', 'lost']);
    // CHANGED (task 3.19): no speech lines (see the previous test); the buzz and static cues stay.
    expect(rig.played.filter((id) => id === 'df-error')).toHaveLength(2);
    expect(rig.played.filter((id) => id === 'df-terminated')).toHaveLength(1);
    expect(h.controller.getFinale()?.kind).toBe('defeat');
    h.controller.dispose();
  });

  it('keeps the score and the retry flow: a new controller starts a fresh run with one new start', () => {
    const first = makeHarness({ seed: 7 });
    playToLoss(first);
    first.controller.dispose();
    const second = makeHarness({ seed: 8 });
    second.controller.start();
    expect(second.state().session).toBe('ready');
    expect(second.state().errors).toBe(0);
    expect(second.state().connectionFailure).toBeNull();
    second.press('Enter');
    expect(second.count('start')).toBe(1);
    second.controller.dispose();
  });
});

describe('dial pointer lifecycle (Req 27.16 to 27.18)', () => {
  it('does not jump at pointer down, tunes by the pointer movement, and ends on up', () => {
    const h = makeHarness({ initialState: playingState({ tuner: 50 }) });
    h.controller.start();
    h.controller.dialPointerDown(100); // Any angle: the drag is relative to the dial position.
    expect(h.controller.isDragging()).toBe(true);
    expect(h.state().tuner).toBe(50);
    h.controller.dialPointerMove(127); // +27 degrees is +10 units
    expect(h.state().tuner).toBe(60);
    h.controller.dialPointerMove(100);
    expect(h.state().tuner).toBe(50);
    expect(h.snapshots[h.snapshots.length - 1].dragging).toBe(true);
    h.controller.dialPointerUp();
    expect(h.controller.isDragging()).toBe(false);
    expect(h.snapshots[h.snapshots.length - 1].dragging).toBe(false);
    h.controller.dialPointerMove(160);
    expect(h.state().tuner).toBe(50);
    h.controller.dispose();
  });

  it('sends the existing tune input: leaving the window resets the hold timer', () => {
    const h = makeHarness({ initialState: playingState({ tuner: 62 }) });
    h.controller.start();
    h.step(50);
    for (let i = 0; i < 10; i += 1) h.step(50);
    expect(h.state().holdMs).toBe(500);
    h.controller.dialPointerDown(0);
    h.controller.dialPointerMove(-27);
    expect(h.state().tuner).toBe(52);
    expect(h.state().holdMs).toBe(0);
    h.controller.dialPointerUp();
    h.controller.dispose();
  });

  it('ends the drag on cancel, on pause, on dispose and when the phase leaves tuning', () => {
    const cancel = makeHarness({ initialState: playingState({ tuner: 50 }) });
    cancel.controller.start();
    cancel.controller.dialPointerDown(0);
    cancel.controller.dialPointerCancel();
    expect(cancel.controller.isDragging()).toBe(false);
    cancel.controller.dialPointerMove(30);
    expect(cancel.state().tuner).toBe(50);
    cancel.controller.dispose();

    const paused = makeHarness({ initialState: playingState({ tuner: 50 }) });
    paused.controller.start();
    paused.controller.dialPointerDown(0);
    paused.win.fire('blur');
    expect(paused.controller.isDragging()).toBe(false);
    expect(paused.snapshots[paused.snapshots.length - 1].dragging).toBe(false);
    paused.controller.dialPointerMove(30); // Ignored while paused and after the drag ended.
    paused.controller.dialPointerDown(0); // A new drag cannot start while paused.
    expect(paused.controller.isDragging()).toBe(false);
    expect(paused.state().tuner).toBe(50);
    paused.win.fire('focus');
    paused.controller.dialPointerMove(30); // The old drag is gone: still no movement.
    expect(paused.state().tuner).toBe(50);
    paused.controller.dispose();

    const disposed = makeHarness({ initialState: playingState({ tuner: 50 }) });
    disposed.controller.start();
    disposed.controller.dialPointerDown(0);
    disposed.controller.dispose();
    expect(disposed.controller.isDragging()).toBe(false);
    disposed.controller.dialPointerMove(30);
    expect(disposed.state().tuner).toBe(50);

    const locked = makeHarness({ initialState: playingState({ tuner: 62 }) });
    locked.controller.start();
    locked.step(50);
    locked.controller.dialPointerDown(0);
    for (let i = 0; i < 30; i += 1) locked.step(50);
    expect(locked.state().phase).toBe('listening');
    expect(locked.controller.isDragging()).toBe(false);
    locked.controller.dialPointerMove(40);
    expect(locked.state().tuner).toBe(62);
    locked.controller.dispose();
  });

  it('accepts no drag outside tuning, before the start, on the ready screen or with a bad angle', () => {
    const answering = makeHarness({ initialState: answeringState(1) });
    answering.controller.start();
    const before = answering.state();
    answering.controller.dialPointerDown(0);
    expect(answering.controller.isDragging()).toBe(false);
    answering.controller.dialPointerMove(50);
    expect(answering.state()).toBe(before);
    answering.controller.dispose();

    const ready = makeHarness({ seed: 2 });
    ready.controller.start();
    ready.controller.dialPointerDown(0);
    expect(ready.controller.isDragging()).toBe(false);
    ready.controller.dispose();

    const bad = makeHarness({ initialState: playingState({ tuner: 50 }) });
    bad.controller.start();
    bad.controller.dialPointerDown(Number.NaN);
    expect(bad.controller.isDragging()).toBe(false);
    bad.controller.dialPointerDown(0);
    bad.controller.dialPointerMove(Number.NaN);
    bad.controller.dialPointerMove(Number.POSITIVE_INFINITY);
    expect(bad.state().tuner).toBe(50);
    bad.controller.dispose();

    const notStarted = makeHarness({ initialState: playingState({ tuner: 50 }) });
    notStarted.controller.dialPointerDown(0);
    expect(notStarted.controller.isDragging()).toBe(false);
    notStarted.controller.dispose();
  });

  it('never jumps across the dead zone at the bottom of the dial', () => {
    const high = makeHarness({ initialState: playingState({ tuner: 95 }) });
    high.controller.start();
    const start = dialAngleDeg(95);
    high.controller.dialPointerDown(start);
    const seen: number[] = [];
    for (const angle of [125, 150, 180, -150, -120, -90]) {
      high.controller.dialPointerMove(angle);
      seen.push(high.state().tuner);
    }
    expect(Math.min(...seen)).toBeGreaterThanOrEqual(95);
    expect(seen[seen.length - 1]).toBe(100);
    // Reversing responds at once (the knob pivots at its end) and stays smooth.
    high.controller.dialPointerMove(-120);
    const back = high.state().tuner;
    expect(back).toBeLessThan(100);
    expect(back).toBeGreaterThan(80);
    high.controller.dispose();

    const low = makeHarness({ initialState: playingState({ tuner: 5 }) });
    low.controller.start();
    low.controller.dialPointerDown(dialAngleDeg(5));
    const seenLow: number[] = [];
    for (const angle of [-125, -150, -180, 150, 120, 90]) {
      low.controller.dialPointerMove(angle);
      seenLow.push(low.state().tuner);
    }
    expect(Math.max(...seenLow)).toBeLessThanOrEqual(5);
    expect(seenLow[seenLow.length - 1]).toBe(0);
    expect(DIAL_MAX_DEG).toBe(135);
    low.controller.dispose();
  });

  it('keeps the keyboard alternatives: arrows, Shift and repeat all work with and without a drag', () => {
    const h = makeHarness({ initialState: playingState({ tuner: 50 }) });
    h.controller.start();
    h.controller.dialPointerDown(0);
    h.press('ArrowRight');
    expect(h.state().tuner).toBe(51);
    h.chord('ArrowRight');
    expect(h.state().tuner).toBe(61);
    h.controller.dialPointerUp();
    h.chord('ArrowLeft');
    expect(h.state().tuner).toBe(51);
    h.controller.dispose();
  });

  it('wins a full run through the keys and the dial pointer API (Req 30.8)', () => {
    const h = makeHarness({ seed: 5 });
    playToWin(h, true);
    expect(h.state().session).toBe('won');
    expect(h.state().score).toBe(100);
    expect(h.state().errors).toBe(0);
    expect(h.order).toEqual(['start', 'win:100']);
    expect(h.controller.isDragging()).toBe(false);
    h.controller.dispose();
  }, 30000); // Seeded five-round run with many dial gestures.
});

// CHANGED (task 3.24): the "ghost layer" tests asserted false button activations (a ghost highlight, the
// `[ghost signal]` caption and `df-ghost-*` sounds in rounds 4 and 5). Those activations were removed, so the
// block is replaced by tests that assert none is ever scheduled, shown, sounded or announced.
describe('no false button activations (task 3.24)', () => {
  it('never publishes, sounds or announces a ghost over a full seeded run, and never feeds the engine', () => {
    const rig = makeAudioRig();
    const h = makeHarness({ seed: 7, audio: rig.engine });
    playToWin(h);
    for (const s of h.snapshots) {
      expect('ghost' in s).toBe(false);
      expect('ghostCaption' in s).toBe(false);
      expect(s.flash === null || (SIGNAL_IDS as readonly string[]).includes(s.flash)).toBe(true);
    }
    expect(rig.played.some((id) => id.startsWith('df-ghost-'))).toBe(false);
    expect(h.captions.some((c) => c.text === '[ghost signal]')).toBe(false);
    expect(h.statuses.some((t) => t.includes('ghost'))).toBe(false);
    expect(h.state().session).toBe('won');
    h.controller.dispose();
  }, 30000); // Seeded five-round run.

  it('keeps the state equal to a pure tick replay in round 4 (no ghost input reaches the engine)', () => {
    const start = playingState({ round: 4 });
    const h = makeHarness({ initialState: start });
    h.controller.start();
    h.step(50); // Discarded first frame.
    let local: DeadFrequencyState = start;
    for (let i = 0; i < 400; i += 1) {
      h.step(50);
      local = step(local, { kind: 'tick', dtMs: 50 });
      expect(h.state()).toEqual(local);
      expect('ghost' in h.snapshots[h.snapshots.length - 1]).toBe(false);
    }
    h.controller.dispose();
  }, 30000); // 400 deep state comparisons.

  it('lights a button only for the playback cue or an accepted press', () => {
    const h = makeHarness({ initialState: answeringState(4) });
    h.controller.start();
    h.step(50);
    for (let i = 0; i < 200; i += 1) h.step(50);
    expect(h.snapshots.every((s) => s.flash === null)).toBe(true);
    h.press('Digit1');
    expect(h.snapshots[h.snapshots.length - 1].flash).toBe('heartbeat');
    h.controller.dispose();
  });
});

describe('audio layers and cues (Req 6.13, 28.10, 31.9, 31.12)', () => {
  const NORMAL = { reducedMotion: false, reducedDistortion: false };
  const REDUCED = { reducedMotion: false, reducedDistortion: true };
  const FEEDBACK_IDS = new Set([
    'df-lock',
    'df-error',
    'static',
    'df-recovered',
    'df-drift',
    'df-displace',
    'df-displace-soft',
    'df-connection-lost',
    'df-terminated',
  ]);
  const SIGNAL_RECIPES = new Set(['df-heartbeat', 'df-bell', 'df-beep', 'df-melody']);

  it('never plays a Valid_Cue and a feedback cue in the same frame', () => {
    const rig = makeAudioRig();
    const h = makeHarness({ seed: 7, audio: rig.engine });
    const original = h.step;
    let cueFrames = 0;
    h.step = (ms: number): void => {
      const before = rig.played.length;
      original(ms);
      const frame = rig.played.slice(before);
      const hasSignal = frame.some((id) => SIGNAL_RECIPES.has(id));
      const hasFeedback = frame.some((id) => FEEDBACK_IDS.has(id));
      if (hasSignal) cueFrames += 1;
      expect(hasSignal && hasFeedback).toBe(false);
    };
    playToWin(h);
    expect(cueFrames).toBeGreaterThan(0);
    h.controller.dispose();
  }, 30000); // Seeded five-round run with per-frame checks.

  it('starts no ambience grain while ducked and fades the layers when ducking begins', () => {
    const rig = makeAudioRig();
    const h = makeHarness({ seed: 7, audio: rig.engine });
    const original = h.step;
    const violations: string[] = [];
    h.step = (ms: number): void => {
      const before = rig.played.length;
      original(ms);
      const ducked = dfAmbienceFor(h.state(), NORMAL).ducked;
      // CHANGED (task 3.24): the 1000 ms unsettling transition after round 4 is one deliberate `presence` hum in
      // roundComplete (ducked ambience). It is the only grain allowed while ducked, and only after round 4.
      const isR4Transition = (id: string): boolean =>
        id === 'df-amb-presence' && h.state().phase === 'roundComplete' && h.state().round === 4;
      const grains = rig.played
        .slice(before)
        .filter((id) => id.startsWith('df-amb-') && !isR4Transition(id));
      if (ducked && grains.length > 0) violations.push(`${h.state().phase}:${grains.join(',')}`);
    };
    playToWin(h);
    expect(violations).toEqual([]);
    expect(rig.played.some((id) => id.startsWith('df-amb-'))).toBe(true);
    expect(rig.stopped.some((id) => id.startsWith('df-amb-'))).toBe(true);
    h.controller.dispose();
    expect(rig.engine.activeNodeCount()).toBe(0);
  }, 30000); // Seeded five-round run with per-frame checks.

  it('maps ducked states to zero and keeps every level inside its ceiling', () => {
    const ducked: DeadFrequencyState[] = [
      init(1),
      roundCompleteState(3),
      wonState(),
      { ...listeningState(4), playback: { index: 0, elapsedMs: 0, cue: 'bell' } },
      { ...listeningState(4), playback: null, preRollRemainingMs: CFG.preRollMs },
    ];
    for (const state of ducked) {
      const levels = ambienceLevels(dfAmbienceFor(state, NORMAL), false);
      for (const id of AMBIENCE_LAYER_IDS) expect(levels[id], `${state.phase} ${id}`).toBe(0);
    }
    // CHANGED (task 3.23): the tuning level is an input (`staticScopeLevel` of the calibrated static curve),
    // no longer derived from the legacy strength curve and the 0.35 ceiling.
    const tuningInput = staticScopeLevel(voiceMix(0, MIX).staticGain, STATIC_PEAK);
    const open = ambienceLevels(dfAmbienceFor(playingState({ round: 5, tuner: 10 }), NORMAL), false, tuningInput);
    expect(open.tuning).toBeGreaterThan(0);
    expect(open.tuning).toBeLessThanOrEqual(1);
    expect(ambienceLevels(dfAmbienceFor(playingState({ round: 5, tuner: 10 }), NORMAL), false).tuning).toBe(0);
    expect(open.breathing).toBeGreaterThan(0);
    expect(open.direct).toBeGreaterThan(0);
    for (const id of AMBIENCE_LAYER_IDS) {
      expect(open[id]).toBeGreaterThanOrEqual(0);
      expect(open[id]).toBeLessThanOrEqual(1);
    }
  });

  it('lowers the tuning static as the signal improves, and substitutes a soft static in reduced distortion', () => {
    // CHANGED (task 3.23): the level follows the clarity through the calibrated curve. On the target it is the
    // quiet floor (0.005 at the output), not 0.
    let previous = Number.POSITIVE_INFINITY;
    for (let c = 0; c <= 1.0001; c += 0.05) {
      const input = staticScopeLevel(voiceMix(c, MIX).staticGain, STATIC_PEAK);
      const level = ambienceLevels(dfAmbienceFor(playingState({ tuner: 10 }), NORMAL), false, input).tuning;
      expect(level).toBeLessThanOrEqual(previous);
      previous = level;
    }
    expect(previous).toBeCloseTo(0.005 / (STATIC_PEAK * 0.3), 6);

    const input = staticScopeLevel(voiceMix(0, MIX).staticGain, STATIC_PEAK);
    const reduced = ambienceLevels(dfAmbienceFor(playingState({ round: 5, tuner: 10 }), REDUCED), true, input);
    const normal = ambienceLevels(dfAmbienceFor(playingState({ round: 5, tuner: 10 }), NORMAL), false, input);
    expect(reduced.breathing).toBe(0);
    expect(reduced.whispers).toBe(0);
    expect(reduced.storm).toBe(0);
    expect(reduced.tuning).toBeGreaterThan(0);
    expect(reduced.tuning).toBeLessThan(normal.tuning);
  });

  it('plays the static grains with a lower gain near the target, and the soft recipe in reduced distortion', () => {
    const firstGrain = (tuner: number, settings?: DfSettingsLike) => {
      const rig = makeAudioRig();
      const h = makeHarness({
        initialState: playingState({ tuner }),
        audio: rig.engine,
        ...(settings !== undefined ? { settings } : {}),
      });
      h.controller.start();
      h.step(50);
      h.step(50);
      h.controller.dispose();
      const index = rig.played.findIndex((id) => id.startsWith('df-amb-tuning'));
      return { id: index === -1 ? null : rig.played[index], gain: index === -1 ? null : rig.gains[index], rig };
    };
    // CHANGED (task 3.23): the grain gain is the calibrated static curve once (no legacy strength curve, no 0.35
    // ceiling, no second scaling), and the static on the target is the quiet floor instead of silence.
    const expectedGain = (tuner: number, peak = STATIC_PEAK, factor = 1): number =>
      staticScopeLevel(voiceMix(clarityOf(playingState({ tuner }), CFG), MIX).staticGain, peak) * factor;
    const far = firstGrain(0);
    const near = firstGrain(40);
    const onTarget = firstGrain(62);
    expect(far.id).toBe('df-amb-tuning');
    expect(far.gain as number).toBeCloseTo(expectedGain(0), 9);
    expect(near.gain as number).toBeCloseTo(expectedGain(40), 9);
    expect(far.gain as number).toBeGreaterThan(near.gain as number);
    expect(near.gain as number).toBeGreaterThan(onTarget.gain as number);
    // The output level (entry gain * recipe peak * scope ceiling) is exactly staticGain: audible once, not twice.
    expect((far.gain as number) * STATIC_PEAK * STATIC_SCOPE_MAX_GAIN).toBeCloseTo(0.12, 9);
    expect(onTarget.id).toBe('df-amb-tuning');
    expect((onTarget.gain as number) * STATIC_PEAK * STATIC_SCOPE_MAX_GAIN).toBeCloseTo(0.005, 9);

    const soft = firstGrain(0, REDUCED);
    expect(soft.id).toBe('df-amb-tuning-soft');
    expect(soft.rig.played.filter((id) => id === 'df-amb-tuning')).toEqual([]);
    expect(soft.gain as number).toBeLessThan(far.gain as number);
    expect(soft.gain as number).toBeCloseTo(expectedGain(0, SOFT_PEAK, 0.6), 9);
  });

  it('stops the static once stabilized', () => {
    const rig = makeAudioRig();
    const { h } = makeRealRig({ initialState: playingState({ tuner: 62 }), audio: rig.engine });
    h.controller.start();
    h.step(50);
    runUntil(h, () => h.state().phase === 'stabilized');
    const count = rig.played.length;
    for (let i = 0; i < 20; i += 1) h.step(50);
    expect(h.state().phase).toBe('stabilized');
    expect(rig.played.slice(count).filter((id) => id.startsWith('df-amb-tuning'))).toEqual([]);
    h.controller.dispose();
  });

  it('mutes the ambience while paused, then resumes it', () => {
    const rig = makeAudioRig();
    const h = makeHarness({ initialState: playingState({ tuner: 0 }), audio: rig.engine });
    h.controller.start();
    for (let i = 0; i < 10; i += 1) h.step(100);
    expect(rig.played.some((id) => id === 'df-amb-tuning')).toBe(true);
    h.win.fire('blur');
    const atPause = rig.played.length;
    for (let i = 0; i < 40; i += 1) h.step(100);
    expect(rig.played.length).toBe(atPause);
    h.win.fire('focus');
    h.step(100);
    for (let i = 0; i < 10; i += 1) h.step(100);
    expect(rig.played.length).toBeGreaterThan(atPause);
    h.controller.dispose();
  });

  it('gives identical states and callbacks with a throwing scope or a throwing engine', () => {
    const baseline = makeHarness({ seed: 11 });
    playToWin(baseline);
    finishFinale(baseline);
    const expected = summarize(baseline);
    baseline.controller.dispose();

    const real = makeAudioRig();
    const throwingScope: AudioEngine = {
      ...real.engine,
      createScope: () => ({
        play() {
          throw new Error('audio failed');
        },
        stopAll() {
          throw new Error('audio failed');
        },
        dispose() {
          throw new Error('audio failed');
        },
      }),
    };
    const throwingEngine: AudioEngine = {
      ...real.engine,
      createScope() {
        throw new Error('audio failed');
      },
    };
    for (const audio of [throwingScope, throwingEngine]) {
      const h = makeHarness({ seed: 11, audio });
      playToWin(h);
      finishFinale(h);
      expect(summarize(h)).toEqual(expected);
      h.controller.dispose();
    }
  }, 30000); // Three seeded five-round runs plus their presentations.
});

// CHANGED (task 3.19): the speech synthesis voice no longer speaks narrative lines (the recordings
// and the overlay text replaced it), so its old tests (spoken ids, subtitles as 'voice' captions,
// cancel on skip) asserted superseded behavior. The host voice player is still cancelled on pause
// and on exit, which is what remains here.
describe('host voice player (Req 33.15)', () => {
  it('is cancelled on pause and on exit (dispose), never speaks, and drops late end callbacks', () => {
    const voice = makeFakeVoice();
    const h = makeHarness({ seed: 7, voice });
    startAndLock(h);
    expect(voice.spoken).toEqual([]);
    const before = voice.cancels;
    h.win.fire('blur');
    expect(voice.cancels).toBeGreaterThan(before);
    h.win.fire('focus');
    const beforeDispose = voice.cancels;
    h.controller.dispose();
    expect(voice.cancels).toBeGreaterThan(beforeDispose);
    const statuses = h.statuses.length;
    voice.endCurrent(); // Nothing may run after the exit.
    expect(h.statuses.length).toBe(statuses);
  });

  it('a retry (a new controller) starts with no captions', () => {
    const first = makeHarness({ seed: 7 });
    startAndLock(first);
    first.controller.dispose();
    const retry = makeHarness({ seed: 8 });
    retry.controller.start();
    expect(retry.state().session).toBe('ready');
    expect(retry.captions).toEqual([]);
    retry.controller.dispose();
  });
});

describe('language selection (Req 33.14, 33.19)', () => {
  // CHANGED (task 3.19): the default language is Spanish. Before: 'en'.
  it('defaults to Spanish and publishes the language with every snapshot', () => {
    const h = makeHarness({ seed: 1 });
    h.controller.start();
    expect(getLanguage()).toBe('es');
    expect(h.snapshots[0].language).toBe('es');
    h.controller.dispose();
  });

  it('writes the session holder, republishes, and ignores invalid values', () => {
    const h = makeHarness({ seed: 1 });
    h.controller.start();
    const before = h.snapshots.length;
    // CHANGED (task 3.19): the default is 'es', so the test selects 'en'. Before: it selected 'es'.
    h.controller.setLanguage('en');
    expect(getLanguage()).toBe('en');
    expect(h.snapshots.length).toBe(before + 1);
    expect(h.snapshots[h.snapshots.length - 1].language).toBe('en');
    h.controller.setLanguage('fr' as never);
    expect(getLanguage()).toBe('en');
    expect(h.snapshots.length).toBe(before + 1);
    h.controller.dispose();
  });

  it('persists across a modeled retry (a new controller)', () => {
    const first = makeHarness({ seed: 1 });
    first.controller.start();
    first.controller.setLanguage('en');
    first.controller.dispose();

    const second = makeHarness({ seed: 7 });
    second.controller.start();
    expect(second.snapshots[0].language).toBe('en');
    second.controller.dispose();
  });
});

describe('pause freezes the Batch 06 timers with no catch-up (Req 3.4, 27.14, 30.16)', () => {
  it('freezes the stabilization clock, the drain, the hold timer and the grace interval', () => {
    const h = makeHarness({ initialState: roundCompleteState(1, CFG.dialogueMinMs) });
    h.controller.start();
    h.press('Enter'); // Advance into round 2 tuning, whose schedule has one Displacement.
    expect(h.state().round).toBe(2);
    h.step(100); // Discarded first frame.
    runUntil(h, () => h.state().displacementsApplied === 1, 100, 30000);
    runUntil(h, () => h.state().stability < 90, 100, 30000);
    const frozen = (s: Readonly<DeadFrequencyState>) => ({
      stabilizationMs: s.stabilizationMs,
      stability: s.stability,
      holdMs: s.holdMs,
      graceRemainingMs: s.graceRemainingMs,
      displacementsApplied: s.displacementsApplied,
      driftWarning: s.driftWarning,
      target: s.target,
    });
    const at = frozen(h.state());
    h.win.fire('blur');
    for (let i = 0; i < 200; i += 1) h.step(100);
    expect(frozen(h.state())).toEqual(at);
    h.win.fire('focus');
    h.step(100); // Discarded: no catch-up.
    expect(frozen(h.state())).toEqual(at);
    h.step(100);
    expect(h.state().stabilizationMs).toBe(at.stabilizationMs + 100);
    expect(h.state().stability).toBeLessThan(at.stability);
    h.controller.dispose();
  }, 30000); // About 10 simulated seconds in 100 ms frames plus 20 paused seconds.
});

describe('cleanup (Property 4, Req 8.x, 33.9)', () => {
  it('leaves no frame, listener, audio node, timer or drag after a finished run with voice', () => {
    const rig = makeAudioRig();
    const voice = makeFakeVoice();
    const h = makeHarness({ seed: 7, audio: rig.engine, voice });
    playToWin(h);
    finishFinale(h);
    h.controller.dispose();
    expect(h.frames.pendingCount()).toBe(0);
    expect(h.listenerTotal()).toBe(0);
    expect(rig.engine.activeNodeCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(h.controller.isDragging()).toBe(false);
    expect(voice.cancels).toBeGreaterThan(0);
  }, 30000); // Seeded five-round run plus the full presentation.

  it('leaves nothing behind when disposed in the middle of a drag, a dialogue or a finale', () => {
    const rig = makeAudioRig();
    const voice = makeFakeVoice();

    const drag = makeHarness({ initialState: playingState({ tuner: 0 }), audio: rig.engine, voice });
    drag.controller.start();
    drag.step(100);
    drag.controller.dialPointerDown(0);
    drag.controller.dispose();
    expect(drag.controller.isDragging()).toBe(false);
    expect(drag.listenerTotal()).toBe(0);
    expect(drag.frames.pendingCount()).toBe(0);

    const dialogue = makeHarness({ initialState: roundCompleteState(2, 0), audio: rig.engine, voice });
    dialogue.controller.start();
    dialogue.step(100);
    dialogue.controller.dispose();
    expect(dialogue.listenerTotal()).toBe(0);
    expect(dialogue.frames.pendingCount()).toBe(0);

    const transmission = makeHarness({ initialState: wonState(), audio: rig.engine, voice });
    transmission.controller.start();
    for (let i = 0; i < 5; i += 1) transmission.step(100);
    transmission.controller.dispose();
    const statuses = transmission.statuses.length;
    voice.endCurrent();
    transmission.step(100);
    expect(transmission.statuses.length).toBe(statuses);
    expect(transmission.listenerTotal()).toBe(0);
    expect(transmission.frames.pendingCount()).toBe(0);
    expect(rig.engine.activeNodeCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('starts a fresh run after a retry: new state, new flags, one new start', () => {
    const first = makeHarness({ seed: 7 });
    playToWin(first);
    first.controller.dispose();
    const second = makeHarness({ seed: 9 });
    second.controller.start();
    expect(second.state().session).toBe('ready');
    expect(second.state().score).toBe(0);
    expect(second.controller.getFinale()).toBeNull();
    second.press('Enter');
    second.press('Enter');
    expect(second.count('start')).toBe(1);
    expect(second.count('win')).toBe(0);
    second.controller.dispose();
  }, 30000); // Seeded five-round run.
});

describe('pure radio helpers used by the view', () => {
  const NORMAL = { reducedMotion: false, reducedDistortion: false };

  it('exposes the slider semantics from the radio model', () => {
    const state = playingState({ tuner: 62 });
    const model = radioModelFor(state, 'en', NORMAL, CFG);
    expect(model.normalized).toBe(62);
    expect(model.frequencyText).toBe('89.4');
    expect(model.dialAngleDeg).toBe(dialAngleDeg(62));
    expect(model.controls.dialActive).toBe(true);
    expect(radioModelFor(answeringState(1), 'en', NORMAL, CFG).controls.dialActive).toBe(false);
    expect(radioModelFor(state, 'en', NORMAL, CFG).controls.answerButtonsActive).toBe(false);
    expect(radioModelFor(answeringState(1), 'en', NORMAL, CFG).controls.answerButtonsActive).toBe(true);
    expect(radioModelFor(roundCompleteState(1, CFG.dialogueMinMs), 'en', NORMAL, CFG).controls.advanceActive).toBe(true);
    expect(radioModelFor(roundCompleteState(1, 0), 'en', NORMAL, CFG).controls.advanceActive).toBe(false);
  });

  it('draws a deterministic oscilloscope trace that is static in reduced motion and clean in reduced distortion', () => {
    const model = (round: 1 | 2 | 3 | 4 | 5, settings: { reducedMotion: boolean; reducedDistortion: boolean }) =>
      radioModelFor(playingState({ round, tuner: 40 }), 'en', settings, CFG).waveform;
    const natural = model(1, NORMAL);
    const eerie = model(3, NORMAL);
    const reduced = model(3, { reducedMotion: true, reducedDistortion: true });
    expect(natural.unnatural).toBe(false);
    expect(eerie.unnatural).toBe(true);
    expect(eerie.distorted).toBe(true);
    expect(reduced.unnatural).toBe(true);
    expect(reduced.distorted).toBe(false);
    expect(reduced.animated).toBe(false);
    expect(eerie.animated).toBe(true);

    expect(waveformPoints(natural)).toBe(waveformPoints(natural));
    expect(waveformPoints(eerie)).not.toBe(waveformPoints(natural));
    expect(waveformPoints(eerie)).not.toBe(waveformPoints(reduced)); // Distortion removed.
    expect(waveformPoints({ ...eerie, animated: false })).toBe(waveformPoints(eerie)); // Motion never changes the trace.
    const points = waveformPoints(eerie).split(' ');
    expect(points).toHaveLength(96);
    for (const point of points) {
      const [x, y] = point.split(',').map(Number);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(240);
      expect(y).toBeGreaterThanOrEqual(2);
      expect(y).toBeLessThanOrEqual(78);
    }
  });

  it('announces the dialogue, the connection failure and the advance availability', () => {
    expect(phaseLabel(roundCompleteState(1, 0))).toBe('MESSAGE RECOVERED');
    expect(answerControlsNote(roundCompleteState(1, 0), false)).toBe('Inactive during the message');
    // CHANGED (task 3.19): the live region no longer reads the legacy dialogue fragment (the
    // narrative line is shown in the overlay), so it is the same in both languages. Before: it
    // contained `dialogueFor(1, lang).text`.
    const closed = statusText(roundCompleteState(1, 0), false, CFG, 'en');
    expect(closed).toBe('Message recovered. Round 1 of 5. Score 10.');
    expect(closed).not.toContain('Press Enter');
    const open = statusText(roundCompleteState(1, CFG.dialogueMinMs), false, CFG, 'es');
    expect(open).toBe('Message recovered. Round 1 of 5. Score 10. Press Enter to continue.');
    expect(open).not.toContain(dialogueFor(1, 'es')?.text ?? '');
    const lost = { ...playingState({ tuner: 10 }), message: CFG.messages.connectionLost, errors: 1 };
    expect(statusText(lost, false, CFG)).toBe(`Tuning. ${CFG.messages.connectionLost}. ${INSTRUCTION_FIND}`);
  });
});

describe('Space and Escape bindings (Req 2.8 to 2.12)', () => {
  it('Space does nothing while answering and Escape stays unbound after Batch 06', () => {
    const h = makeHarness({ initialState: answeringState(2) });
    h.controller.start();
    const before = h.state();
    h.press('Space');
    expect(h.state()).toBe(before);
    expect(Object.keys(DF_KEY_BINDINGS)).toContain('Space');
    expect(Object.keys(DF_KEY_BINDINGS)).not.toContain('Escape');
    h.controller.dispose();
  });
});

// ===========================================================================
// Task 3.19: DF Lost Signal flow with the real timings and fake samples
// (Req 27.39 to 27.41, 29.25, 30.18 to 30.22, 31.16 to 31.21, 33.17 to 33.26)
// ===========================================================================

type RigOptions = Omit<HarnessOptions, 'samples' | 'presentation'> & {
  /** Options of the fake sample player (available ids, clip lengths). */
  samples?: Parameters<typeof makeFakeSamples>[0];
  presentation?: DfPresentationConfig;
  /** Run without any sample player (text only). */
  noSamples?: boolean;
};

/** A harness with the real presentation timings and a fake sample player whose clips end by the fake clock. */
function makeRealRig(opts: RigOptions = {}) {
  const clockRef = { now: (): number => 0 };
  const { samples: sampleOptions, presentation, noSamples, ...rest } = opts;
  const samples = makeFakeSamples({ ...(sampleOptions ?? {}), now: () => clockRef.now() });
  const h = makeHarness({
    ...rest,
    ...(noSamples === true ? {} : { samples }),
    presentation: presentation ?? REAL,
  });
  clockRef.now = () => h.clock.now();
  const original = h.step;
  h.step = (ms: number): void => {
    original(ms);
    samples.tick(h.clock.now());
  };
  return { h, samples };
}

const ROUND_RECORDINGS: readonly DfSampleId[] = [
  'maya-round-01',
  'maya-round-02',
  'julian-round-03',
  'sam-round-04',
  'maya-round-05',
];
// CHANGED (task 3.24): the horror catalog is read from `presentationConfig` (single source of truth). Before: it came
// from `DEFAULT_HORROR_PARAMS.effects`, which no longer exists.
const HORROR_IDS: ReadonlySet<string> = new Set([
  ...Object.values(DF_PRESENTATION_CONFIG.horror.byRound).flatMap((entry) => entry.allowed),
  'ambient-whisper',
]);
const HORROR_SAMPLES: readonly DfSampleId[] = [...HORROR_IDS] as DfSampleId[];
const HORROR_ROUTING: Readonly<Record<string, string>> = Object.fromEntries(
  [...HORROR_IDS].map((id) => [id, DF_PRESENTATION_CONFIG.audio.routing[id as DfSampleId]]),
);

const playsOf = (samples: FakeSamples, id: DfSampleId) => samples.plays.filter((p) => p.id === id);

/** A play call with the clock time at which it was made (task 3.23). */
interface TimedPlay {
  id: DfSampleId;
  options: DfPlayOptions | undefined;
  t: number;
}

/** Records every play call of the fake with the fake clock time of the frame that made it. Wraps `h.step`. */
function trackPlays(h: Harness, samples: FakeSamples): TimedPlay[] {
  const seen: TimedPlay[] = [];
  let counted = 0;
  const original = h.step;
  h.step = (ms: number): void => {
    original(ms);
    for (const p of samples.plays.slice(counted)) seen.push({ id: p.id, options: p.options, t: h.clock.now() });
    counted = samples.plays.length;
  };
  return seen;
}

/** Partial plays (a fragment has a segment length) and full plays (the message) of one id. */
const fragmentsOf = (seen: TimedPlay[], id: DfSampleId) => seen.filter((p) => p.id === id && (p.options?.durationMs ?? 0) > 0);
const messagesOf = (seen: TimedPlay[], id: DfSampleId) => seen.filter((p) => p.id === id && (p.options?.durationMs ?? 0) === 0);

/** Starts a run through Enter and discards the first frame. The flow is `incoming` afterwards. */
function startReal(h: Harness): void {
  h.controller.start();
  h.press('Enter');
  h.step(50);
}

/** Tunes onto the live target (never while a gate holds the knob) until the lock. */
function lockReal(h: Harness): void {
  runUntil(h, () => {
    const s = h.state();
    if (s.session === 'playing' && s.phase === 'tuning' && h.controller.getFlow() === 'tuning' && s.tuner !== s.target) {
      tuneTo(h, s.target);
    }
    return h.state().phase !== 'tuning';
  });
}

/** A full winning run through the real flow. */
function playToWinReal(h: Harness): void {
  startReal(h);
  for (let round = 1; round <= 5; round += 1) {
    lockReal(h);
    answerRound(h, round);
  }
}

/** Records the flow phases and checks that tuning and memorization never overlap, after every frame. */
function watchFlow(h: Harness, samples: FakeSamples) {
  const flows: string[] = [];
  const violations: string[] = [];
  const check = (): void => {
    const flow = h.controller.getFlow();
    const s = h.state();
    if (flows[flows.length - 1] !== flow) flows.push(flow);
    const active = samples.activeIds();
    const roundLine = active.some((id) => ROUND_RECORDINGS.includes(id));
    const horror = active.some((id) => HORROR_IDS.has(id));
    if (['prepare', 'playback', 'input', 'evaluate'].includes(flow)) {
      if (roundLine) violations.push(`round line during ${flow}`);
      if (horror) violations.push(`horror during ${flow}`);
    }
    if (['incoming', 'tuning', 'stabilized'].includes(flow)) {
      if (s.playback !== null || s.buffer.length > 0) violations.push(`memorization state during ${flow}`);
      if (s.phase !== 'tuning' && s.phase !== 'stabilized') violations.push(`phase ${s.phase} during ${flow}`);
    }
    if (['stabilized'].includes(flow) && s.phase !== 'stabilized') violations.push('stabilized flow outside the phase');
  };
  const original = h.step;
  h.step = (ms: number): void => {
    original(ms);
    check();
  };
  check();
  return { flows, violations };
}

describe('round flow: incoming, tuning and the round line (Req 27.39, 31.16, 31.17)', () => {
  it('holds ticks and knob input during incoming, unlocks inside the Start gesture, then starts the round line on the radio routing', () => {
    const { h, samples } = makeRealRig({ seed: 7 });
    h.controller.start();
    expect(h.controller.getFlow()).toBe('ready');
    h.press('Enter');
    expect(samples.unlocks).toBe(1); // Inside the key event, before any frame.
    expect(samples.preloads.flat()).toContain('maya-round-01');
    expect(h.controller.getFlow()).toBe('incoming');
    h.step(50);
    const tuner = h.state().tuner;
    for (let i = 0; i < 10; i += 1) h.step(50);
    h.press('ArrowRight');
    expect(h.state().tuner).toBe(tuner); // The knob is disabled during incoming.
    expect(h.state().stabilizationMs).toBe(0); // No tick reaches the engine.
    expect(playsOf(samples, 'maya-round-01')).toHaveLength(0);

    runUntil(h, () => h.controller.getFlow() === 'tuning');
    expect(h.clock.now()).toBeGreaterThanOrEqual(1200);
    expect(h.clock.now()).toBeLessThan(1400);
    const plays = playsOf(samples, 'maya-round-01');
    expect(plays).toHaveLength(1);
    expect(plays[0].options?.routing).toBe('radio');
    expect(h.controller.getNarrative()).toMatchObject({ id: 'round1', forced: false, lang: 'es' });
    h.press('ArrowRight');
    expect(h.state().tuner).toBe(tuner + 1);
    h.controller.dispose();
  });

  /*
   * Task 3.23. The tests that used to follow here (a looping line, a finish-then-replay after the lock, and one
   * clear replay after a restarted play) are replaced by the intermittent fragments and the single full message:
   *  - 'does not restart the line on knob movement and loops it only at the end of the clip'
   *      -> 'plays intermittent fragments with 2000 to 4000 ms pauses, and knob movement never restarts one'
   *  - 'follows the clarity: the voice gain and the low-pass rise as the knob nears the target'
   *      -> same name; the first level is `initialGain`/`initialLowpassHz` (not `gain`), and the ramps are 120 ms
   *  - 'finishes the current play after the lock, replays it once fully clear, then sends narrativeDone'
   *      -> 'on the connection the active fragment fades out, ... then prepare'
   *  - 'a lock during a restarted play still gets exactly one finish and one clear replay'
   *      -> removed: there is no restart or replay any more (covered by the "exactly once" assertions below)
   */
  it('plays intermittent fragments with 2000 to 4000 ms pauses, and knob movement never restarts one', () => {
    const { h, samples } = makeRealRig({ initialState: playingState({ tuner: 10 }) });
    const seen = trackPlays(h, samples);
    h.controller.start();
    h.step(50);
    h.step(50);
    expect(fragmentsOf(seen, 'maya-round-01')).toHaveLength(1);
    for (let i = 0; i < 1200 && fragmentsOf(seen, 'maya-round-01').length < 4; i += 1) {
      if (i % 2 === 0) h.press(i % 4 === 0 ? 'ArrowRight' : 'ArrowLeft'); // The knob moves all the time.
      h.step(50);
      const live = fragmentsOf(seen, 'maya-round-01');
      // At most one fragment sounds at a time and a fragment never starts while the previous one still sounds.
      expect(samples.activeIds().filter((id) => id === 'maya-round-01').length).toBeLessThanOrEqual(1);
      expect(live.length).toBeLessThanOrEqual(4);
    }
    const frags = fragmentsOf(seen, 'maya-round-01');
    expect(frags.length).toBe(4);
    for (let i = 0; i < frags.length; i += 1) {
      const o = frags[i]?.options as DfPlayOptions;
      expect(o.durationMs).toBeGreaterThanOrEqual(500);
      expect(o.durationMs).toBeLessThanOrEqual(1200);
      expect(o.durationMs as number).toBeLessThanOrEqual(Math.floor(5000 * 0.55)); // 55% of the configured clip estimate
      if (i > 0) {
        const prev = frags[i - 1] as { t: number; options?: DfPlayOptions };
        const gap = (frags[i] as { t: number }).t - prev.t;
        expect(gap).toBeGreaterThanOrEqual((prev.options?.durationMs as number) + 2000); // fragment, then a pause
        expect(gap).toBeLessThan((prev.options?.durationMs as number) + 4000 + 150);
        const p = prev.options as DfPlayOptions;
        expect(p.offsetMs === o.offsetMs && p.durationMs === o.durationMs).toBe(false); // never the same segment twice
      }
    }
    expect(h.state().phase).toBe('tuning');
    h.controller.dispose();
  });

  it('starts every fragment with the clarity gain and low-pass of that instant, on the radio routing', () => {
    for (const tuner of [10, 40, 62]) {
      const { h, samples } = makeRealRig({ initialState: playingState({ tuner }) });
      h.controller.start();
      h.step(50);
      h.step(50);
      const frags = playsOf(samples, 'maya-round-01');
      expect(frags).toHaveLength(1);
      const o = frags[0]?.options as DfPlayOptions;
      const mix = voiceMix(clarityOf(playingState({ tuner }), CFG), MIX);
      expect(o.routing).toBe('radio');
      expect(o.initialGain).toBeCloseTo(mix.voiceGain, 9);
      expect(o.initialLowpassHz).toBeCloseTo(mix.lowpassHz, 6);
      expect(o.gain).toBeUndefined(); // One absolute level only: never a second gain next to the clarity gain.
      expect(o.edgeFadeMs).toBe(REAL.narrative.fragmentEdgeFadeMs);
      expect(o.offsetMs).toBeGreaterThan(0); // Varied, never the clip start.
      h.controller.dispose();
    }
    // Far and on-target extremes are the calibrated ends.
    const far = voiceMix(0, MIX);
    expect(far.voiceGain).toBeCloseTo(0.04, 9);
    expect(far.lowpassHz).toBeCloseTo(900, 6);
  });

  it('resets the mix cache for every new fragment: its first frame applies the current gain and low-pass', () => {
    const { h, samples } = makeRealRig({ initialState: playingState({ tuner: 10 }) });
    const seen = trackPlays(h, samples);
    h.controller.start();
    for (let i = 0; i < 1200 && fragmentsOf(seen, 'maya-round-01').length < 2; i += 1) h.step(50);
    expect(fragmentsOf(seen, 'maya-round-01')).toHaveLength(2);
    const handle = samples.active('maya-round-01') as FakeHandle;
    const mix = voiceMix(clarityOf(h.state(), CFG), MIX);
    // The mix did not change since the first fragment, yet the new handle still received it at once.
    expect(handle.gains[0]).toBeCloseTo(mix.voiceGain, 9);
    expect(handle.lowpasses[0]).toBeCloseTo(mix.lowpassHz, 6);
    h.controller.dispose();
  });

  it('follows the clarity while a fragment plays: the voice gain and the low-pass rise with 120 ms ramps', () => {
    const { h, samples } = makeRealRig({ initialState: playingState({ tuner: 40 }) });
    h.controller.start();
    h.step(50);
    h.step(50);
    const handle = samples.active('maya-round-01') as FakeHandle;
    expect(handle.gains.length).toBeGreaterThan(0);
    for (let i = 0; i < 6; i += 1) {
      h.press('ArrowRight');
      h.step(50);
    }
    const vc = DF_PRESENTATION_CONFIG.audio.voiceClarity;
    expect(handle.gains[handle.gains.length - 1]).toBeGreaterThan(handle.gains[0]);
    expect(handle.lowpasses[handle.lowpasses.length - 1]).toBeGreaterThan(handle.lowpasses[0]);
    for (const hz of handle.lowpasses) {
      expect(hz).toBeGreaterThanOrEqual(vc.lowpassMinHz);
      expect(hz).toBeLessThanOrEqual(vc.lowpassMaxHz);
    }
    for (const gain of handle.gains) {
      expect(gain).toBeGreaterThanOrEqual(vc.minVoiceGain - 1e-9);
      expect(gain).toBeLessThanOrEqual(vc.maxVoiceGain + 1e-9);
    }
    expect(handle.gainRamps.every((ms) => ms === REAL.narrative.clarityRampMs)).toBe(true);
    expect(handle.lowpassRamps.every((ms) => ms === REAL.narrative.clarityRampMs)).toBe(true);
    h.controller.dispose();
  });

  it('uses the Sam fragment range for round 4', () => {
    const { h, samples } = makeRealRig({ initialState: playingState({ round: 4, tuner: 10 }) });
    const seen = trackPlays(h, samples);
    h.controller.start();
    for (let i = 0; i < 1500 && fragmentsOf(seen, 'sam-round-04').length < 4; i += 1) h.step(50);
    const frags = fragmentsOf(seen, 'sam-round-04');
    expect(frags).toHaveLength(4);
    for (const f of frags) {
      expect(f.options?.durationMs).toBeGreaterThanOrEqual(REAL.narrative.samFragmentMinMs);
      expect(f.options?.durationMs).toBeLessThanOrEqual(REAL.narrative.samFragmentMaxMs);
    }
    h.controller.dispose();
  });

  it('on the connection the active fragment fades out, the full message plays exactly once from the start at 0.26 / 6000, then prepare', () => {
    const make = () => makeRealRig({ initialState: playingState({ tuner: 10 }) });
    // Dry run: when does the second fragment sound? The plan depends only on (seed, round), not on the knob.
    const dry = make();
    const dryPlays = trackPlays(dry.h, dry.samples);
    dry.h.controller.start();
    for (let i = 0; i < 1200 && fragmentsOf(dryPlays, 'maya-round-01').length < 2; i += 1) dry.h.step(50);
    const second = fragmentsOf(dryPlays, 'maya-round-01')[1] as { t: number; options?: DfPlayOptions };
    dry.h.controller.dispose();
    const secondStart = second.t;
    const secondLength = second.options?.durationMs as number;

    const { h, samples } = make();
    const seen = trackPlays(h, samples);
    h.controller.start();
    // The lock lands in the middle of the second fragment (it needs `lockHoldMs` of ticks inside the window).
    const tuneAt = secondStart + Math.floor(secondLength / 2) - CFG.lockHoldMs;
    while (h.clock.now() < tuneAt) h.step(50);
    tuneTo(h, h.state().target);
    let lastLive: FakeHandle | undefined;
    runUntil(h, () => {
      if (h.state().phase === 'stabilized') return true;
      lastLive = samples.active('maya-round-01');
      return false;
    });
    const lockedAt = h.clock.now();
    expect(lockedAt).toBeGreaterThan(secondStart);
    expect(lockedAt).toBeLessThan(secondStart + secondLength);
    // a. The active fragment fades out (the configured edge fade), it is not cut or left to finish.
    expect(lastLive).toBeDefined();
    expect(lastLive?.stops).toBeGreaterThanOrEqual(1);
    expect(lastLive?.stopFades).toContain(REAL.narrative.fragmentEdgeFadeMs);
    // b. The planner stopped: no further fragment, however long we wait.
    expect(fragmentsOf(seen, 'maya-round-01')).toHaveLength(2);
    // d. The message starts after the fade, from the beginning, at the clear values.
    runUntil(h, () => messagesOf(seen, 'maya-round-01').length === 1);
    const message = messagesOf(seen, 'maya-round-01')[0] as { t: number; options?: DfPlayOptions };
    expect(message.t).toBeGreaterThanOrEqual(lockedAt + REAL.narrative.fragmentEdgeFadeMs);
    expect(message.options?.offsetMs).toBeUndefined();
    expect(message.options?.durationMs).toBeUndefined();
    expect(message.options?.gain).toBe(REAL.audio.voiceClarity.maxVoiceGain);
    expect(message.options?.gain).toBeCloseTo(0.26, 9);
    expect(message.options?.initialLowpassHz).toBe(6000);
    expect(message.options?.routing).toBe('radio');
    expect(samples.activeIds().filter((id) => id === 'maya-round-01')).toHaveLength(1);
    // e and f. It ends, then the prepare step runs. Nothing was replayed or restarted.
    expect(h.state().phase).toBe('stabilized');
    runUntil(h, () => h.state().phase !== 'stabilized', 50, 20000);
    expect(h.clock.now() - message.t).toBeGreaterThanOrEqual(4000); // The whole clip (fake length 4000).
    expect(h.state().phase).toBe('listening');
    expect(h.controller.getFlow()).toBe('prepare');
    for (let i = 0; i < 60; i += 1) h.step(50);
    expect(messagesOf(seen, 'maya-round-01')).toHaveLength(1);
    expect(fragmentsOf(seen, 'maya-round-01')).toHaveLength(2);
    expect(samples.isPlaying('maya-round-01')).toBe(false);
    h.controller.dispose();
  }, 30000); // Real-time frames.

  it('a connection during a pause skips the fade and plays the message once', () => {
    const { h, samples } = makeRealRig({ initialState: playingState({ tuner: 62 }) });
    const seen = trackPlays(h, samples);
    h.controller.start();
    runUntil(h, () => h.state().phase === 'stabilized');
    // The first fragment (at most 1200 ms) is over by the lock (1500 ms), so no fragment is cut.
    const frags = fragmentsOf(seen, 'maya-round-01');
    expect(frags).toHaveLength(1);
    expect((frags[0]?.options?.durationMs as number) + (frags[0]?.t as number)).toBeLessThan(h.clock.now());
    runUntil(h, () => h.state().phase !== 'stabilized', 50, 20000);
    expect(messagesOf(seen, 'maya-round-01')).toHaveLength(1);
    expect(fragmentsOf(seen, 'maya-round-01')).toHaveLength(1);
    h.controller.dispose();
  });

  it('runs the pre-message scene first (a generic timed list), then the message, then waits for scene audio still sounding', () => {
    const scene: PreMessageScene = [
      { atMs: 0, sfx: 'breathing', gain: 0.05 },
      { atMs: 1000, sfx: 'knocking' },
    ];
    const { h, samples } = makeRealRig({
      initialState: playingState({ tuner: 62 }),
      preMessageScene: (round) => (round === 1 ? scene : []),
      samples: { durations: { breathing: 9000, knocking: 400 } },
    });
    const seen = trackPlays(h, samples);
    h.controller.start();
    runUntil(h, () => h.state().phase === 'stabilized');
    runUntil(h, () => messagesOf(seen, 'maya-round-01').length === 1);
    const at = (id: DfSampleId) => seen.find((p) => p.id === id && p.options?.durationMs === undefined)?.t as number;
    const sceneStart = at('breathing');
    expect(at('knocking') - sceneStart).toBeGreaterThanOrEqual(1000); // Timed by atMs.
    expect(at('maya-round-01')).toBeGreaterThanOrEqual(at('knocking')); // The message waits for the events to start.
    expect(samples.isPlaying('breathing')).toBe(true); // The breathing keeps sounding under the message.
    runUntil(h, () => !samples.isPlaying('maya-round-01'));
    expect(h.state().phase).toBe('stabilized'); // The message ended, the breathing has not: narrativeDone waits.
    runUntil(h, () => h.state().phase !== 'stabilized', 50, 20000);
    expect(h.clock.now()).toBeGreaterThanOrEqual(sceneStart + 9000);
    expect(messagesOf(seen, 'maya-round-01')).toHaveLength(1);
    h.controller.dispose();
  }, 30000);

  it('with the master muted the flow still completes and the text is forced', () => {
    const settings: DfSettingsLike = { reducedMotion: false, reducedDistortion: false, muted: true, masterVolume: 1 };
    const { h, samples } = makeRealRig({ initialState: playingState({ tuner: 62 }), settings });
    const seen = trackPlays(h, samples);
    h.controller.start();
    runUntil(h, () => h.state().phase === 'stabilized');
    expect(h.controller.getNarrative()?.forced).toBe(true);
    runUntil(h, () => h.state().phase !== 'stabilized', 50, 20000);
    expect(h.state().phase).toBe('listening');
    expect(messagesOf(seen, 'maya-round-01')).toHaveLength(1);
    expect(samples.masters[samples.masters.length - 1]).toEqual({ volume: 1, muted: true });
    h.controller.dispose();
  }, 30000);
});

describe('round line without audio (Req 31.18, 33.21, 33.23)', () => {
  it.each([
    ['no sample player', { noSamples: true }],
    ['samples missing or blocked', { samples: { available: [] as DfSampleId[] } }],
  ] as Array<[string, Partial<RigOptions>]>)('%s: shows the text and sends narrativeDone after the fallback duration', (_name, extra) => {
    const { h } = makeRealRig({ initialState: playingState({ tuner: 62 }), ...extra });
    h.controller.start();
    h.step(50);
    h.step(50);
    const textStart = h.clock.now();
    const narrative = h.controller.getNarrative();
    expect(narrative?.id).toBe('round1');
    expect(narrative?.forced).toBe(true); // Visible with the toggle off.
    expect(narrativeVisible(narrative ?? null, getSubtitlesEnabled())).toBe(true);
    runUntil(h, () => h.state().phase === 'stabilized');
    const lockedAt = h.clock.now();
    expect(lockedAt - textStart).toBeLessThan(DF_PRESENTATION_CONFIG.narrative.fallbackMs['maya-round-01']);
    runUntil(h, () => h.state().phase !== 'stabilized', 50, 20000);
    const doneAt = h.clock.now();
    expect(doneAt - textStart).toBeGreaterThanOrEqual(DF_PRESENTATION_CONFIG.narrative.fallbackMs['maya-round-01']);
    expect(doneAt - textStart).toBeLessThan(DF_PRESENTATION_CONFIG.narrative.fallbackMs['maya-round-01'] + 200);
    expect(h.state().phase).toBe('listening');
    h.controller.dispose();
  });

  it('a sample that loads late takes over the line while still tuning', () => {
    const { h, samples } = makeRealRig({ initialState: playingState({ tuner: 10 }), samples: { available: [] } });
    h.controller.start();
    h.step(50);
    h.step(50);
    expect(h.controller.getNarrative()?.forced).toBe(true);
    samples.available = null; // The decode finished.
    h.step(50);
    expect(samples.active('maya-round-01')).toBeDefined();
    expect(h.controller.getNarrative()?.forced).toBe(false);
    h.controller.dispose();
  });
});

describe('language and subtitles (Req 31.19, 33.19, 33.20, 33.22, 33.23)', () => {
  it('Spanish plays the recordings; English plays none and shows the English text', () => {
    const es = makeRealRig({ initialState: playingState({ tuner: 10 }) });
    es.h.controller.start();
    es.h.step(50);
    es.h.step(50);
    expect(playsOf(es.samples, 'maya-round-01')).toHaveLength(1);
    es.h.controller.dispose();

    setLanguage('en');
    const en = makeRealRig({ initialState: playingState({ tuner: 10 }) });
    en.h.controller.start();
    for (let i = 0; i < 40; i += 1) en.h.step(50);
    const voices = en.samples.plays.filter((p) => (DF_VOICE_IDS as readonly string[]).includes(p.id));
    expect(voices).toEqual([]);
    expect(en.h.controller.getNarrative()).toMatchObject({
      id: 'round1',
      text: lineTextFor('round1', 'en'),
      lang: 'en',
      forced: true,
    });
    en.h.controller.dispose();
  });

  it('English plays no fragment and no message: the text lasts the fallback duration, then narrativeDone (task 3.23)', () => {
    setLanguage('en');
    const { h, samples } = makeRealRig({ initialState: playingState({ tuner: 62 }) });
    h.controller.start();
    h.step(50);
    const textStart = h.clock.now();
    runUntil(h, () => h.state().phase === 'stabilized');
    runUntil(h, () => h.state().phase !== 'stabilized', 50, 20000);
    const fallback = DF_PRESENTATION_CONFIG.narrative.fallbackMs['maya-round-01'];
    expect(h.clock.now() - textStart).toBeGreaterThanOrEqual(fallback);
    expect(h.clock.now() - textStart).toBeLessThan(fallback + 200);
    expect(samples.plays.filter((p) => (DF_VOICE_IDS as readonly string[]).includes(p.id))).toEqual([]);
    expect(h.state().phase).toBe('listening');
    h.controller.dispose();
  });

  it('English does not even preload the Spanish recordings, only the sound effects', () => {
    setLanguage('en');
    const { h, samples } = makeRealRig({ seed: 7 });
    h.controller.start();
    h.press('Enter');
    const ids = samples.preloads.flat() as string[];
    expect(ids).toContain('disconnect');
    expect(ids.filter((id) => (DF_VOICE_IDS as readonly string[]).includes(id))).toEqual([]);
    h.controller.dispose();
  });

  it('switching the language during tuning stops the recording and shows the new text', () => {
    const { h, samples } = makeRealRig({ initialState: playingState({ tuner: 10 }) });
    h.controller.start();
    h.step(50);
    h.step(50);
    expect(samples.isPlaying('maya-round-01')).toBe(true);
    h.controller.setLanguage('en');
    expect(samples.isPlaying('maya-round-01')).toBe(false);
    h.step(50);
    h.step(50);
    expect(h.controller.getNarrative()).toMatchObject({ lang: 'en', forced: true });
    expect(playsOf(samples, 'maya-round-01')).toHaveLength(1);
    h.controller.dispose();
  });

  it('subtitles are off by default, toggle in memory, and the text is forced when muted', () => {
    const settings: DfSettingsLike = { reducedMotion: false, reducedDistortion: false, muted: false, masterVolume: 1 };
    const { h } = makeRealRig({ initialState: playingState({ tuner: 10 }), settings });
    h.controller.start();
    h.step(50);
    h.step(50);
    const last = (): DfRenderSnapshot => h.snapshots[h.snapshots.length - 1];
    expect(getSubtitlesEnabled()).toBe(false);
    expect(last().subtitlesEnabled).toBe(false);
    // A recording is audible: the text stays hidden.
    expect(last().narrative?.forced).toBe(false);
    expect(narrativeVisible(last().narrative, last().subtitlesEnabled)).toBe(false);
    // The toggle shows it.
    h.controller.setSubtitles(true);
    expect(last().subtitlesEnabled).toBe(true);
    expect(narrativeVisible(last().narrative, last().subtitlesEnabled)).toBe(true);
    h.controller.setSubtitles(false);
    expect(narrativeVisible(last().narrative, last().subtitlesEnabled)).toBe(false);
    // Muting forces the text even with the toggle off.
    settings.muted = true;
    h.step(50);
    expect(last().narrative?.forced).toBe(true);
    expect(narrativeVisible(last().narrative, last().subtitlesEnabled)).toBe(true);
    settings.muted = false;
    h.step(50);
    expect(narrativeVisible(last().narrative, last().subtitlesEnabled)).toBe(false);
    h.controller.dispose();
    setSubtitlesEnabled(false);
  });

  it('keeps the subtitles preference across a retry (a new controller)', () => {
    const first = makeRealRig({ seed: 1 });
    first.h.controller.start();
    first.h.controller.setSubtitles(true);
    first.h.controller.dispose();
    const second = makeRealRig({ seed: 2 });
    second.h.controller.start();
    expect(second.h.snapshots[0].subtitlesEnabled).toBe(true);
    second.h.controller.dispose();
  });
});

describe('master volume and mute (Req 33.25)', () => {
  it('mirrors the settings to the sample player', () => {
    const settings: DfSettingsLike = { reducedMotion: false, reducedDistortion: false, muted: false, masterVolume: 0.4 };
    const { h, samples } = makeRealRig({ initialState: playingState({ tuner: 10 }), settings });
    h.controller.start();
    h.step(50);
    h.step(50);
    expect(samples.masters[samples.masters.length - 1]).toEqual({ volume: 0.4, muted: false });
    settings.masterVolume = 0.1;
    settings.muted = true;
    h.step(50);
    expect(samples.masters[samples.masters.length - 1]).toEqual({ volume: 0.1, muted: true });
    const count = samples.masters.length;
    h.step(50);
    expect(samples.masters).toHaveLength(count); // Only changes are sent.
    h.controller.dispose();
  });
});

describe('full flow: phases, no overlap and scoring (Req 27.41, 30.18, 30.19, 33.1)', () => {
  it('runs incoming, tuning, stabilized, prepare, playback, input and reaction in order, and never overlaps tuning and memorization', () => {
    const { h, samples } = makeRealRig({ seed: 7 });
    const watch = watchFlow(h, samples);
    playToWinReal(h);
    h.step(50); // Records the finished flow.
    expect(h.state().session).toBe('won');
    expect(h.state().score).toBe(100);
    expect(watch.violations).toEqual([]);
    const firstRound = watch.flows.slice(0, 9);
    expect(firstRound).toEqual([
      'ready',
      'incoming',
      'tuning',
      'stabilized',
      'prepare',
      'playback',
      'input',
      'reaction',
      'incoming',
    ]);
    for (const flow of ['incoming', 'tuning', 'stabilized', 'prepare', 'playback', 'input', 'reaction', 'finished']) {
      expect(watch.flows).toContain(flow);
    }
    // Every round line played, in order of the rounds.
    const roundIds = samples.plays.map((p) => p.id).filter((id) => ROUND_RECORDINGS.includes(id));
    expect([...new Set(roundIds)]).toEqual(ROUND_RECORDINGS);
    h.controller.dispose();
  }, 60000); // Five real-time rounds in 50 ms frames.

  it('scores 10, 15, 20, 25 and 30 and reaches exactly 100', () => {
    const h = makeHarness({ seed: 7 });
    startAndLock(h);
    const scores: number[] = [];
    for (let round = 1; round <= 5; round += 1) {
      if (round > 1) lockTuning(h);
      answerRound(h, round);
      scores.push(h.state().score);
    }
    expect(scores).toEqual([10, 25, 45, 70, 100]);
    expect(h.state().errors).toBe(0);
    h.controller.dispose();
  }, 30000); // Seeded five-round run through the keys.

  it('lets the player repeat the pattern without limit and never charges an error', () => {
    const h = makeHarness({ initialState: answeringState(3) });
    h.controller.start();
    const sequences = h.state().sequences.map((s) => [...s]);
    for (let i = 0; i < 12; i += 1) {
      h.press('KeyR');
      expect(h.state().phase).toBe('listening');
      runUntil(h, () => h.state().phase === 'answering');
      expect(h.state().errors).toBe(0);
      expect(h.state().score).toBe(0);
    }
    expect(h.state().sequences.map((s) => [...s])).toEqual(sequences);
    h.controller.dispose();
  });

  it('three errors end the run: the third has no reaction line and starts the defeat timeline', () => {
    const { h, samples } = makeRealRig({ seed: 7 });
    startReal(h);
    const wrong = (): void => {
      runUntil(h, () => h.state().phase === 'answering');
      h.press(KEY_FOR[otherThan(h.state().sequences[0][0])]);
      h.press('Enter');
    };
    lockReal(h);
    wrong();
    expect(h.state().errors).toBe(1);
    expect(h.controller.getFlow()).toBe('reaction');
    const first = playsOf(samples, 'maya-error-01');
    expect(first).toHaveLength(1);
    expect(first[0].options?.routing).toBe('radio');
    // The reaction holds the replay: the pre-roll does not run down until the line ends.
    const preRoll = h.state().preRollRemainingMs;
    expect(preRoll).not.toBeNull();
    for (let i = 0; i < 20; i += 1) h.step(50);
    expect(h.state().preRollRemainingMs).toBe(preRoll);
    expect(h.controller.getNarrative()?.id).toBe('error1');

    wrong();
    expect(h.state().errors).toBe(2);
    expect(playsOf(samples, 'sam-error-02')).toHaveLength(1);
    runUntil(h, () => h.state().phase === 'answering');

    const before = samples.plays.length;
    wrong();
    expect(h.state().session).toBe('lost');
    expect(h.state().errors).toBe(3);
    expect(h.order).toEqual(['start', 'lost']);
    const afterLoss = samples.plays.slice(before).map((p) => p.id);
    expect(afterLoss[0]).toBe('maya-defeat');
    expect(afterLoss).not.toContain('maya-error-01');
    expect(afterLoss).not.toContain('sam-error-02');
    finishFinale(h);
    expect(samples.plays.slice(before).map((p) => p.id)).toEqual(['maya-defeat', 'disconnect', 'final-tone']);
    const view = h.controller.getFinale() as DfFinaleView;
    expect(view.kind).toBe('defeat');
    expect(view.title).toBe('SEÑAL PERDIDA');
    expect(view.actions).toEqual(['retry', 'exit']);
    expect(h.state().score).toBe(0);
    h.controller.dispose();
  }, 60000); // Three real-time error reactions.
});

describe('reaction after a correct round (Req 30.20, 30.21)', () => {
  it('plays maya-response-ok on the radio routing, waits for it, then advances into the next incoming phase', () => {
    const { h, samples } = makeRealRig({ seed: 7 });
    startReal(h);
    lockReal(h);
    runUntil(h, () => h.state().phase === 'answering');
    for (const signal of h.state().sequences[0]) h.press(KEY_FOR[signal]);
    h.press('Enter');
    expect(h.state().phase).toBe('roundComplete');
    expect(h.controller.getFlow()).toBe('reaction');
    const plays = playsOf(samples, 'maya-response-ok');
    expect(plays).toHaveLength(1);
    expect(plays[0].options?.routing).toBe('radio');
    expect(h.controller.getNarrative()?.id).toBe('correct');
    // The engine minimum (2500 ms) passes while the 4000 ms clip is still playing: no advance yet.
    for (let i = 0; i < 60; i += 1) h.step(50);
    expect(h.state().phase).toBe('roundComplete');
    runUntil(h, () => h.state().phase !== 'roundComplete');
    expect(h.state().round).toBe(2);
    expect(h.controller.getFlow()).toBe('incoming');
    expect(h.controller.getNarrative()).toBeNull();
    h.controller.dispose();
  }, 30000); // One real-time round.
});

describe('horror (Req 31.17 to 31.21)', () => {
  const roundFiveTuning = (extra: Partial<RigOptions> = {}) =>
    makeRealRig({
      initialState: playingState({ round: 5, tuner: 0 }),
      samples: { available: HORROR_SAMPLES, durationMs: 20000 },
      ...extra,
    });

  it('plays only while tuning or stabilized, on the right routing, with at most two at once', () => {
    const { h, samples } = roundFiveTuning();
    h.controller.start();
    h.step(50);
    const seen: Array<{ id: string; flow: string; routing: string | undefined }> = [];
    let counted = 0;
    let maxActive = 0;
    for (let i = 0; i < 900 && h.state().session === 'playing'; i += 1) {
      h.step(50);
      const fresh = samples.plays.slice(counted);
      counted = samples.plays.length;
      for (const p of fresh) {
        if (HORROR_IDS.has(p.id)) seen.push({ id: p.id, flow: h.controller.getFlow(), routing: p.options?.routing });
      }
      maxActive = Math.max(maxActive, samples.activeIds().filter((id) => HORROR_IDS.has(id)).length);
    }
    expect(seen.length).toBeGreaterThan(0);
    for (const e of seen) {
      expect(['tuning', 'stabilized']).toContain(e.flow);
      expect(e.routing).toBe(HORROR_ROUTING[e.id]);
    }
    expect(maxActive).toBeLessThanOrEqual(2);
    h.controller.dispose();
  }, 30000); // Up to 45 simulated seconds in 50 ms frames.

  it('honours the horror effects toggle', () => {
    const presentation = { ...REAL, effects: { ...REAL.effects, horrorSfx: false } };
    const { h, samples } = roundFiveTuning({ presentation });
    h.controller.start();
    for (let i = 0; i < 700 && h.state().session === 'playing'; i += 1) h.step(50);
    expect(samples.plays.filter((p) => HORROR_IDS.has(p.id))).toEqual([]);
    h.controller.dispose();
  }, 30000);

  it.each([
    ['input', () => answeringState(5)],
    ['playback', () => listeningState(5)],
  ] as Array<[string, () => DeadFrequencyState]>)('is silent during %s', (_name, make) => {
    const { h, samples } = roundFiveTuning({ initialState: make() });
    h.controller.start();
    for (let i = 0; i < 400 && h.state().phase !== 'answering'; i += 1) h.step(50);
    // Stay in the answer phase for a long time (no ticks change it).
    for (let i = 0; i < 700; i += 1) h.step(50);
    expect(samples.plays.filter((p) => HORROR_IDS.has(p.id))).toEqual([]);
    h.controller.dispose();
  }, 30000);

  it('a pause stops a playing effect', () => {
    const { h, samples } = roundFiveTuning();
    h.controller.start();
    h.step(50);
    runUntil(h, () => samples.activeIds().some((id) => HORROR_IDS.has(id)), 50, 40000);
    h.win.fire('blur');
    expect(samples.activeIds().filter((id) => HORROR_IDS.has(id))).toEqual([]);
    h.controller.dispose();
  }, 30000);
});

describe('victory and defeat with fake samples (Req 33.17, 33.18)', () => {
  it('runs silence, julian-final in full, disconnect, the supernatural whisper, the final tone, then the screen; the result is unchanged', () => {
    const { h, samples } = makeRealRig({ seed: 7, samples: { durations: { 'julian-final': 12000 } } });
    playToWinReal(h);
    const wonState = h.state();
    const atWin = samples.plays.length;
    expect(wonState.score).toBe(100);
    expect(h.order).toEqual(['start', 'win:100']);

    const winAt = h.clock.now();
    // The silence lasts 3000 ms; nothing plays during it.
    for (let i = 0; i < 40; i += 1) h.step(50);
    expect(samples.plays.length).toBe(atWin);
    expect(h.controller.getFinale()?.stepId).toBe('silence');
    runUntil(h, () => h.controller.getFinale()?.stepId === 'julian-final', 50, 10000);
    const julianAt = h.clock.now();
    expect(julianAt - winAt).toBeGreaterThanOrEqual(3000);
    // The recording (12000 ms) is longer than the planned step (8710 ms): it is held and plays in full.
    for (let i = 0; i < 210; i += 1) h.step(50); // 10500 ms
    expect(h.controller.getFinale()?.stepId).toBe('julian-final');
    expect(samples.isPlaying('julian-final')).toBe(true);
    runUntil(h, () => h.controller.getFinale()?.stepId !== 'julian-final', 50, 10000);
    expect(h.clock.now() - julianAt).toBeGreaterThanOrEqual(12000);
    finishFinale(h);

    const ids = samples.plays.slice(atWin).map((p) => p.id);
    expect(ids).toEqual(['julian-final', 'disconnect', 'final-whisper', 'final-tone']);
    expect(ids).not.toContain('maya-round-05'); // Maya's round 5 line is not replayed.
    const julian = samples.plays.slice(atWin).find((p) => p.id === 'julian-final');
    const whisper = samples.plays.slice(atWin).find((p) => p.id === 'final-whisper');
    expect(julian?.options?.routing).toBe('radio');
    expect(whisper?.options?.routing).toBe('supernatural');
    const view = h.controller.getFinale() as DfFinaleView;
    expect(view.title).toBe('TRANSMISIÓN FINALIZADA');
    expect(view.clue).toBe(lineTextFor('victory', 'es'));
    expect(h.state()).toBe(wonState); // The engine result never changes.
    expect(h.count('win')).toBe(1);
    h.controller.dispose();
  }, 60000); // Five real-time rounds plus the finale.

  it('without audio the victory text is shown for a fixed time and the screen still appears', () => {
    setLanguage('en');
    const { h } = makeRealRig({ initialState: wonState(), noSamples: true });
    h.controller.start();
    const { steps } = recordSteps(h);
    expect(steps).toEqual(['silence', 'julian-final', 'disconnect', 'final-whisper', 'final-tone', 'completion']);
    expect((h.controller.getFinale() as DfFinaleView).title).toBe('TRANSMISSION ENDED');
    h.controller.dispose();
  });
});

describe('pause, retry and exit cleanup (Req 33.25, 33.26)', () => {
  it('pause stops every sample, freezes the flow, and the line starts over after the resume', () => {
    const { h, samples } = makeRealRig({ initialState: playingState({ tuner: 10 }) });
    h.controller.start();
    h.step(50);
    h.step(50);
    expect(samples.isPlaying('maya-round-01')).toBe(true);
    const stale = playsOf(samples, 'maya-round-01')[0].options?.onEnded as () => void;
    const stopAlls = samples.stopAlls.length;
    h.win.fire('blur');
    expect(samples.stopAlls.length).toBeGreaterThan(stopAlls);
    expect(samples.activeIds()).toEqual([]);
    const plays = samples.plays.length;
    for (let i = 0; i < 100; i += 1) h.step(50);
    expect(samples.plays.length).toBe(plays); // Nothing plays while paused.
    h.win.fire('focus');
    h.step(50); // The first frame after the resume is discarded.
    h.step(50);
    expect(playsOf(samples, 'maya-round-01')).toHaveLength(2); // Started over.
    stale(); // A late end of the interrupted play is ignored.
    h.step(50);
    h.step(50);
    expect(playsOf(samples, 'maya-round-01')).toHaveLength(2);
    expect(samples.isPlaying('maya-round-01')).toBe(true);
    h.controller.dispose();
  });

  it('exit and retry stop and dispose the samples, leave no frame, listener or timer, and ignore late callbacks', () => {
    const { h, samples } = makeRealRig({ initialState: playingState({ tuner: 10 }) });
    h.controller.start();
    h.step(50);
    h.step(50);
    const late = playsOf(samples, 'maya-round-01')[0].options?.onEnded as () => void;
    h.controller.dispose();
    expect(samples.disposed).toBe(true);
    expect(samples.stopAlls[samples.stopAlls.length - 1]).toEqual({ fadeMs: 0, invalidate: true });
    expect(samples.activeIds()).toEqual([]);
    expect(h.frames.pendingCount()).toBe(0);
    expect(h.listenerTotal()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    const statuses = h.statuses.length;
    const plays = samples.plays.length;
    late();
    h.step(50);
    h.controller.dispose(); // Idempotent.
    expect(h.statuses.length).toBe(statuses);
    expect(samples.plays.length).toBe(plays);
  });

  it('a finished run with fake samples leaves nothing behind', () => {
    const { h, samples } = makeRealRig({ initialState: wonState() });
    h.controller.start();
    finishFinale(h);
    h.controller.dispose();
    expect(samples.disposed).toBe(true);
    expect(h.frames.pendingCount()).toBe(0);
    expect(h.listenerTotal()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

// ===========================================================================
// Task 3.24: confirmations, guaranteed scenes, optional horror, routing, cleanup and the finale.
// ===========================================================================

describe('confirmations after a correct round (task 3.24)', () => {
  /** Answers `round` correctly from an answering state and returns the ms until the next tuning starts. */
  function reactionDuration(round: 1 | 2 | 3 | 4 | 5, confirmations: { r3SilenceMs: number; r4TransitionMs: number }, audio?: AudioEngine) {
    const presentation: DfPresentationConfig = { ...REAL, narrative: { ...REAL.narrative, confirmations } };
    const rig = makeRealRig({ initialState: answeringState(round), presentation, ...(audio !== undefined ? { audio } : {}) });
    const { h, samples } = rig;
    h.controller.start();
    h.step(50);
    for (const signal of h.state().sequences[round - 1]) h.press(KEY_FOR[signal]);
    h.press('Enter');
    expect(h.state().phase).toBe('roundComplete');
    const t0 = h.clock.now();
    runUntil(h, () => h.state().phase !== 'roundComplete', 50, 60000);
    const elapsed = h.clock.now() - t0;
    h.controller.dispose();
    return { elapsed, samples };
  }

  const NO_EXTRA = { r3SilenceMs: 0, r4TransitionMs: 0 };

  it('plays maya-response-ok after round 1 only, and at most once per run', () => {
    const { h, samples } = makeRealRig({ seed: 7 });
    playToWinReal(h);
    expect(playsOf(samples, 'maya-response-ok')).toHaveLength(1);
    h.controller.dispose();
  }, 60000); // Five real-time rounds.

  it.each([2, 3, 4] as const)('round %i has no spoken confirmation and advances on its own', (round) => {
    const { elapsed, samples } = reactionDuration(round, NO_EXTRA);
    expect(playsOf(samples, 'maya-response-ok')).toEqual([]);
    expect(samples.plays.filter((p) => p.id.startsWith('maya-') || p.id.startsWith('sam-') || p.id.startsWith('julian-'))).toEqual([]);
    // Only the engine minimum readable interval remains (never waits for a voice that does not play).
    expect(elapsed).toBeLessThanOrEqual(CFG.dialogueMinMs + 200);
  }, 30000);

  // The configured 600 ms and 1000 ms are shorter than the 2500 ms engine minimum once the electronic confirmation
  // (about 1 s) is counted, so the waits are shown with larger values: the reaction waits for them and for nothing else.
  it('round 3 waits for the confirmation plus its silence and round 4 for the confirmation plus its transition', () => {
    const base = reactionDuration(3, NO_EXTRA).elapsed;
    const r3 = reactionDuration(3, { r3SilenceMs: 5000, r4TransitionMs: 0 }).elapsed;
    expect(r3).toBeGreaterThanOrEqual(5000);
    expect(r3).toBeGreaterThan(base + 1000);
    const r2 = reactionDuration(2, { r3SilenceMs: 5000, r4TransitionMs: 7000 }).elapsed;
    expect(r2).toBeLessThanOrEqual(CFG.dialogueMinMs + 200); // Round 2 ignores both waits.
    const r4 = reactionDuration(4, { r3SilenceMs: 5000, r4TransitionMs: 7000 }).elapsed;
    expect(r4).toBeGreaterThanOrEqual(7000);
  }, 60000);

  it('round 4 plays the unsettling transition from existing material (the presence hum); round 3 does not', () => {
    const r4 = makeAudioRig();
    reactionDuration(4, { r3SilenceMs: 600, r4TransitionMs: 1000 }, r4.engine);
    expect(r4.played.filter((id) => id === 'df-amb-presence').length).toBeGreaterThan(0);
    const r3 = makeAudioRig();
    reactionDuration(3, { r3SilenceMs: 600, r4TransitionMs: 1000 }, r3.engine);
    expect(r3.played).not.toContain('df-amb-presence');
  }, 30000);

  it('keeps the round 5 finale as before: no confirmation voice, the victory timeline runs', () => {
    const { h, samples } = makeRealRig({ seed: 7 });
    playToWinReal(h);
    expect(h.controller.getFinale()?.kind).toBe('victory');
    expect(playsOf(samples, 'maya-response-ok')).toHaveLength(1); // Round 1 only.
    h.controller.dispose();
  }, 60000);
});

describe('guaranteed pre-message scenes (task 3.24)', () => {
  const DURATIONS = {
    breathing: 9000,
    'entity-breathing': 9000,
    'door-creak': 8000,
    knocking: 9000,
    footsteps: 9000,
    'ambient-whisper': 3000,
    'maya-round-02': 3000,
  } as const;

  /** Starts `round` in tuning, locks the dial and returns the harness with every play timed. */
  function sceneRig(round: 1 | 2 | 3 | 4 | 5, extra: Partial<RigOptions> = {}, tune = true) {
    const rig = makeRealRig({
      initialState: playingState({ round }),
      samples: { durations: DURATIONS },
      ...extra,
    });
    const seen = trackPlays(rig.h, rig.samples);
    rig.h.controller.start();
    rig.h.step(50);
    if (tune) lockReal(rig.h);
    return { ...rig, seen };
  }
  const sceneOf = (seen: TimedPlay[], id: DfSampleId) =>
    seen.find((p) => p.id === id && p.options?.gain !== undefined && p.options.initialGain === undefined) as TimedPlay;
  const messageOf = (seen: TimedPlay[], id: DfSampleId) => messagesOf(seen, id).filter((p) => p.options?.gain !== undefined);
  const finish = (h: Harness) => runUntil(h, () => h.state().phase !== 'stabilized', 50, 30000);

  it('R2: breathing 0-5500 ms at 0.11 on the radio, the full message 2000 ms in, ducked to 0.08 over 250 ms, played once', () => {
    const { h, samples, seen } = sceneRig(2);
    runUntil(h, () => messageOf(seen, 'maya-round-02').length === 1);
    const breathing = sceneOf(seen, 'breathing');
    expect(breathing.options).toMatchObject({ gain: 0.11, durationMs: 5500, routing: 'radio' });
    expect(breathing.options?.offsetMs).toBeUndefined();
    const message = messageOf(seen, 'maya-round-02')[0];
    expect(message.t - breathing.t).toBeGreaterThanOrEqual(2000);
    expect(message.t - breathing.t).toBeLessThanOrEqual(2100);
    const handle = samples.active('breathing') as FakeHandle;
    expect(handle.gains).toEqual([0.08]);
    expect(handle.gainRamps).toEqual([250]);
    expect(samples.isPlaying('breathing')).toBe(true); // It continues under the voice.
    finish(h);
    expect(messageOf(seen, 'maya-round-02')).toHaveLength(1);
    h.controller.dispose();
  }, 30000);

  it('R2: the drain waits for the breathing tail after the message ended', () => {
    const { h, samples, seen } = sceneRig(2);
    runUntil(h, () => messageOf(seen, 'maya-round-02').length === 1);
    const breathingAt = sceneOf(seen, 'breathing').t;
    runUntil(h, () => !samples.isPlaying('maya-round-02'));
    expect(samples.isPlaying('breathing')).toBe(true);
    expect(h.state().phase).toBe('stabilized'); // narrativeDone has not been sent yet.
    finish(h);
    expect(h.clock.now() - breathingAt).toBeGreaterThanOrEqual(5500);
    expect(samples.isPlaying('breathing')).toBe(false);
    h.controller.dispose();
  }, 30000);

  it('R3: knocking 0-3000 ms at 0.14 on the radio, a 350 ms gap, then Julian', () => {
    const { h, seen } = sceneRig(3);
    runUntil(h, () => messageOf(seen, 'julian-round-03').length === 1);
    const knocking = sceneOf(seen, 'knocking');
    expect(knocking.options).toMatchObject({ gain: 0.14, durationMs: 3000, routing: 'radio' });
    const gap = messageOf(seen, 'julian-round-03')[0].t - knocking.t;
    expect(gap).toBeGreaterThanOrEqual(3000 + 350);
    expect(gap).toBeLessThanOrEqual(3000 + 350 + 150);
    finish(h);
    h.controller.dispose();
  }, 30000);

  it('R4: footsteps 0-2500 ms at 0.23, 350 ms, the full ambient-whisper at 0.10, 350 ms, then Sam; both outside the radio', () => {
    const { h, seen } = sceneRig(4);
    runUntil(h, () => messageOf(seen, 'sam-round-04').length === 1);
    const steps = sceneOf(seen, 'footsteps');
    const whisper = sceneOf(seen, 'ambient-whisper');
    expect(steps.options).toMatchObject({ gain: 0.23, durationMs: 2500, routing: 'supernatural' });
    expect(whisper.options).toMatchObject({ gain: 0.1, routing: 'supernatural' });
    expect(whisper.options?.durationMs).toBeUndefined(); // The full clip.
    expect(whisper.options?.offsetMs).toBeUndefined();
    expect(whisper.t - steps.t).toBeGreaterThanOrEqual(2500 + 350);
    expect(whisper.t - steps.t).toBeLessThanOrEqual(2500 + 350 + 150);
    const sam = messageOf(seen, 'sam-round-04')[0];
    expect(sam.t - whisper.t).toBeGreaterThanOrEqual(3000 + 350); // The whisper clip is 3000 ms here.
    expect(sam.t - whisper.t).toBeLessThanOrEqual(3000 + 350 + 150);
    expect(sam.options?.routing).toBe('radio');
    finish(h);
    h.controller.dispose();
  }, 30000);

  it('R5: door-creak 5200/1500 at 0.28, 300 ms, entity-breathing 0-4500 at 0.12, the message 2000 ms in, ducked to 0.07 over 250 ms', () => {
    const { h, samples, seen } = sceneRig(5);
    runUntil(h, () => messageOf(seen, 'maya-round-05').length === 1);
    const creak = sceneOf(seen, 'door-creak');
    const breathing = sceneOf(seen, 'entity-breathing');
    expect(creak.options).toMatchObject({ gain: 0.28, offsetMs: 5200, durationMs: 1500, routing: 'supernatural' });
    expect(breathing.options).toMatchObject({ gain: 0.12, durationMs: 4500, routing: 'supernatural' });
    expect(breathing.t - creak.t).toBeGreaterThanOrEqual(1500 + 300);
    expect(breathing.t - creak.t).toBeLessThanOrEqual(1500 + 300 + 150);
    const message = messageOf(seen, 'maya-round-05')[0];
    expect(message.t - breathing.t).toBeGreaterThanOrEqual(2000);
    expect(message.t - breathing.t).toBeLessThanOrEqual(2100);
    const handle = samples.active('entity-breathing') as FakeHandle;
    expect(handle.gains).toEqual([0.07]);
    expect(handle.gainRamps).toEqual([250]);
    finish(h);
    expect(messageOf(seen, 'maya-round-05')).toHaveLength(1);
    h.controller.dispose();
  }, 30000);

  it('keeps the scene sounds at their absolute gains: no extra ducking is applied to them', () => {
    const { h, samples, seen } = sceneRig(2);
    runUntil(h, () => messageOf(seen, 'maya-round-02').length === 1);
    const handle = samples.active('breathing') as FakeHandle;
    expect(handle.gains).toEqual([0.08]); // Only the configured under-voice level, never a horror duck factor.
    expect(sceneOf(seen, 'breathing').options?.gain).toBe(0.11);
    h.controller.dispose();
  }, 30000);

  it('fades out an optional effect of the same id when its guaranteed scene starts', () => {
    const presentation: DfPresentationConfig = {
      ...REAL,
      horror: { ...REAL.horror, byRound: { ...REAL.horror.byRound, 3: { allowed: ['knocking'], minIntervalMs: 1000 } } },
    };
    const { h, samples, seen } = sceneRig(3, { presentation }, false);
    runUntil(h, () => samples.isPlaying('knocking'), 50, 40000);
    const optional = samples.active('knocking') as FakeHandle;
    lockReal(h);
    runUntil(h, () => seen.some((p) => p.id === 'knocking' && p.options?.durationMs === 3000), 50, 40000);
    expect(optional.stopFades).toContain(REAL.horror.sceneStopFadeMs);
    h.controller.dispose();
  }, 60000);

  it('skips the scene audio but keeps the text flow when audio is unavailable, muted or English', () => {
    const unavailable = sceneRig(3, { samples: { available: [] } });
    finish(unavailable.h);
    expect(unavailable.h.state().phase).toBe('listening');
    expect(unavailable.seen.filter((p) => p.options?.durationMs === 3000)).toEqual([]);
    unavailable.h.controller.dispose();

    const settings: DfSettingsLike = { reducedMotion: false, reducedDistortion: false, muted: true, masterVolume: 1 };
    const muted = sceneRig(3, { settings });
    expect(muted.h.controller.getNarrative()?.forced).toBe(true);
    finish(muted.h);
    expect(muted.h.state().phase).toBe('listening');
    muted.h.controller.dispose();

    setLanguage('en');
    const english = sceneRig(4);
    expect(english.h.controller.getNarrative()?.forced).toBe(true);
    finish(english.h);
    expect(english.h.state().phase).toBe('listening');
    expect(english.seen.some((p) => p.id === 'ambient-whisper')).toBe(false);
    english.h.controller.dispose();
  }, 60000);

  it('cancels the scene on pause and on dispose', () => {
    const { h, samples, seen } = sceneRig(3);
    runUntil(h, () => seen.some((p) => p.id === 'knocking' && p.options?.durationMs === 3000));
    expect(samples.isPlaying('knocking')).toBe(true);
    h.win.fire('blur');
    expect(samples.activeIds()).toEqual([]);
    h.win.fire('focus');
    runUntil(h, () => samples.isPlaying('knocking'), 50, 5000); // The unfinished scene starts again after the resume.
    h.controller.dispose();
    expect(samples.activeIds()).toEqual([]);
    expect(samples.stopAlls[samples.stopAlls.length - 1]).toEqual({ fadeMs: 0, invalidate: true });
  }, 30000);
});

describe('optional horror through the controller (task 3.24)', () => {
  const withRound = (
    round: 2 | 3 | 4 | 5,
    entry: { allowed: (typeof REAL.horror.byRound)[2]['allowed']; minIntervalMs: number },
  ): DfPresentationConfig => ({
    ...REAL,
    horror: { ...REAL.horror, byRound: { ...REAL.horror.byRound, [round]: entry } },
  });

  it('reads the catalog from presentationConfig: only the configured id plays, on its configured routing and gain', () => {
    const presentation = withRound(2, { allowed: ['footsteps'], minIntervalMs: 1000 });
    const { h, samples } = makeRealRig({
      initialState: playingState({ round: 2, tuner: 0 }),
      samples: { available: HORROR_SAMPLES, durationMs: 2000 },
      presentation,
    });
    h.controller.start();
    for (let i = 0; i < 900 && h.state().session === 'playing'; i += 1) h.step(50);
    const optional = samples.plays.filter((p) => HORROR_IDS.has(p.id) && p.options?.initialGain === undefined);
    expect(optional.length).toBeGreaterThan(0);
    for (const p of optional) {
      expect(p.id).toBe('footsteps');
      expect(p.options?.routing).toBe('supernatural');
      expect(p.options?.gain).toBe(REAL.audio.gains.footsteps);
    }
    h.controller.dispose();
  }, 30000);

  it('ducks an optional breathing only while narrative audio sounds at the same time', () => {
    const presentation = withRound(2, { allowed: ['breathing'], minIntervalMs: 1000 });
    const { h, samples } = makeRealRig({
      initialState: playingState({ round: 2, tuner: 0 }),
      samples: { available: HORROR_SAMPLES, durationMs: 2000 },
      presentation,
    });
    h.controller.start();
    for (let i = 0; i < 1200 && h.state().session === 'playing'; i += 1) h.step(50);
    const gains = samples.plays.filter((p) => p.id === 'breathing').map((p) => p.options?.gain as number);
    expect(gains.length).toBeGreaterThan(0);
    const full = REAL.audio.gains.breathing;
    for (const gain of gains) expect([full, full * REAL.horror.narrativeDuckGain].some((g) => Math.abs(g - gain) < 1e-9)).toBe(true);
    h.controller.dispose();
  }, 30000);

  it('cancels every optional effect on pause and on dispose', () => {
    const presentation = withRound(5, { allowed: ['footsteps', 'whisper'], minIntervalMs: 1000 });
    const { h, samples } = makeRealRig({
      initialState: playingState({ round: 5, tuner: 0 }),
      samples: { available: HORROR_SAMPLES, durationMs: 20000 },
      presentation,
    });
    h.controller.start();
    h.step(50);
    runUntil(h, () => samples.activeIds().some((id) => HORROR_IDS.has(id)), 50, 40000);
    h.win.fire('blur');
    expect(samples.activeIds().filter((id) => HORROR_IDS.has(id))).toEqual([]);
    h.win.fire('focus');
    runUntil(h, () => samples.activeIds().some((id) => HORROR_IDS.has(id)), 50, 40000);
    h.controller.dispose();
    expect(samples.activeIds()).toEqual([]);
  }, 60000);
});

describe('finale unchanged by task 3.24', () => {
  it('plays the same victory steps with the configured gains, without a gain override', () => {
    const { h, samples } = makeRealRig({ seed: 7, samples: { durations: { 'julian-final': 12000 } } });
    playToWinReal(h);
    const atWin = samples.plays.length;
    runUntil(h, () => h.controller.getFinale()?.complete === true, 50, 60000);
    const finale = samples.plays.slice(atWin);
    expect(finale.map((p) => p.id)).toEqual(['julian-final', 'disconnect', 'final-whisper', 'final-tone']);
    for (const p of finale) expect(p.options?.gain).toBeUndefined(); // The sample player reads the table.
    expect(finale.map((p) => REAL.audio.gains[p.id])).toEqual([0.26, 0.18, 0.14, 0.15]);
    expect(finale.map((p) => p.options?.routing)).toEqual(['radio', 'radio', 'supernatural', 'supernatural']);
    h.controller.dispose();
  }, 90000);
});

// ---------------------------------------------------------------------------
// Block 08: integrated DEAD FREQUENCY V3 (bilingual hybrid audio, manifest-driven recordings)
// ---------------------------------------------------------------------------
describe('Block 08: per-language recordings through hasRecording (the explicit manifest)', () => {
  const englishOnly = (_slot: DfVoiceId, lang: 'en' | 'es'): boolean => lang === 'en';
  const nothing = (): boolean => false;
  const isVoice = (id: string): boolean => (DF_VOICE_IDS as readonly string[]).includes(id);

  it('English with an English recording plays its own slot and the subtitle follows the voice', () => {
    setLanguage('en');
    const { h, samples } = makeRealRig({ initialState: playingState({ tuner: 10 }), hasRecording: englishOnly });
    h.controller.start();
    h.step(50);
    h.step(50);
    expect(playsOf(samples, 'maya-round-01')).toHaveLength(1);
    expect(h.controller.getNarrative()).toMatchObject({ id: 'round1', lang: 'en', text: lineTextFor('round1', 'en'), forced: false });
    h.controller.dispose();
  });

  it('Spanish never falls back to the English recording: no voice plays and the Spanish text is forced', () => {
    const { h, samples } = makeRealRig({ initialState: playingState({ tuner: 10 }), hasRecording: englishOnly });
    h.controller.start();
    for (let i = 0; i < 40; i += 1) h.step(50);
    expect(samples.plays.filter((p) => isVoice(p.id))).toEqual([]);
    expect(h.controller.getNarrative()).toMatchObject({ id: 'round1', lang: 'es', text: lineTextFor('round1', 'es'), forced: true });
    h.controller.dispose();
  });

  it('preloads only the voice slots of the current language', () => {
    setLanguage('en');
    const en = makeRealRig({ seed: 7, hasRecording: englishOnly });
    en.h.controller.start();
    en.h.press('Enter');
    expect((en.samples.preloads.flat() as string[]).filter(isVoice).length).toBe(DF_VOICE_IDS.length);
    en.h.controller.dispose();
    setLanguage('es');
    const es = makeRealRig({ seed: 7, hasRecording: englishOnly });
    es.h.controller.start();
    es.h.press('Enter');
    expect((es.samples.preloads.flat() as string[]).filter(isVoice)).toEqual([]);
    expect(es.samples.preloads.flat()).toContain('knocking');
    es.h.controller.dispose();
  });

  it('with no voice recording configured (shipped voices are all disabled) no voice is requested in either language and the text keeps the original fallback pacing', () => {
    for (const lang of ['en', 'es'] as const) {
      setLanguage(lang);
      const { h, samples } = makeRealRig({ initialState: playingState({ tuner: 62 }), hasRecording: nothing });
      h.controller.start();
      h.step(50);
      const textStart = h.clock.now();
      runUntil(h, () => h.state().phase === 'stabilized');
      runUntil(h, () => h.state().phase !== 'stabilized', 50, 20000);
      const fallback = DF_PRESENTATION_CONFIG.narrative.fallbackMs['maya-round-01'];
      expect(h.clock.now() - textStart).toBeGreaterThanOrEqual(fallback);
      expect(h.clock.now() - textStart).toBeLessThan(fallback + 200);
      expect(samples.plays.filter((p) => isVoice(p.id))).toEqual([]);
      expect((samples.preloads.flat() as string[]).filter(isVoice)).toEqual([]);
      h.controller.dispose();
    }
  });

  it('a genuine five-round run scores 100 once without any recording, and the defeat comes after three combined errors', () => {
    const won = makeHarness({ seed: 7, hasRecording: nothing });
    playToWin(won);
    expect(won.state().session).toBe('won');
    expect(won.state().score).toBe(100);
    expect(won.state().round).toBe(5);
    expect(won.order).toEqual(['start', 'win:100']);
    won.controller.dispose();
    const lost = makeHarness({ seed: 7, hasRecording: nothing });
    playToLoss(lost);
    expect(lost.state().session).toBe('lost');
    expect(lost.state().errors).toBe(3);
    expect(lost.order).toEqual(['start', 'lost']);
    lost.controller.dispose();
  }, 30000);

  it('localizes the live region in Spanish only when asked (the integrated cabinet), English stays the original text', () => {
    const es = makeHarness({ seed: 7, localizeStatus: true });
    es.controller.start();
    expect(es.statuses.at(-1)).toBe('Listo. Pulsa Intro para empezar.');
    es.press('Enter');
    expect(es.statuses.at(-1)).toMatch(/^Sintonizando\./);
    es.controller.dispose();
    setLanguage('en');
    const en = makeHarness({ seed: 7, localizeStatus: true });
    en.controller.start();
    expect(en.statuses.at(-1)).toBe('Ready. Press Enter to start.');
    en.controller.dispose();
  });
});

// ---------------------------------------------------------------------------
// Block 08-B: procedural fallback of the horror, scene and finale effects
// ---------------------------------------------------------------------------
describe('Block 08-B: horror effects are audible without any recording', () => {
  const PROC = /^df-proc-/;
  /** The shipped setup: no recording enabled, so every sample play returns null. */
  function noFilesRig(round: 1 | 2 | 3 | 4 | 5, proceduralHorror = true, audio = makeAudioRig()) {
    const rig = makeRealRig({
      initialState: playingState({ round }),
      samples: { available: [] },
      audio: audio.engine,
      hasRecording: () => false,
      proceduralHorror,
    });
    rig.h.controller.start();
    rig.h.step(50);
    return { ...rig, audio };
  }
  const procs = (played: readonly string[]) => played.filter((id) => PROC.test(id));

  it('root cause: the original V3 path is silent when the recordings are missing (no procedural fallback)', () => {
    const { h, audio } = noFilesRig(2, false);
    lockReal(h);
    runUntil(h, () => h.state().phase !== 'stabilized', 50, 30000);
    expect(procs(audio.played)).toEqual([]);
    h.controller.dispose();
  }, 60000);

  it('R2 plays the guaranteed breathing scene procedurally, at the scene time and through the shared scope', () => {
    const { h, audio } = noFilesRig(2);
    lockReal(h);
    runUntil(h, () => audio.played.includes('df-proc-breathing'), 50, 15000);
    expect(audio.played).toContain('df-proc-breathing');
    const index = audio.played.indexOf('df-proc-breathing');
    expect(audio.gains[index]).toBeGreaterThan(0);
    expect(audio.gains[index]).toBeLessThanOrEqual(1);
    h.controller.dispose();
  }, 60000);

  it('R4 keeps the original scene order: footsteps, then the (wordless) whisper', () => {
    const { h, audio } = noFilesRig(4);
    lockReal(h);
    runUntil(h, () => audio.played.includes('df-proc-ambient-whisper'), 50, 20000);
    const steps = audio.played.indexOf('df-proc-footsteps');
    const whisper = audio.played.indexOf('df-proc-ambient-whisper');
    expect(steps).toBeGreaterThanOrEqual(0);
    expect(whisper).toBeGreaterThan(steps);
    h.controller.dispose();
  }, 60000);

  it('R5 plays the door creak then the entity breathing', () => {
    const { h, audio } = noFilesRig(5);
    lockReal(h);
    runUntil(h, () => audio.played.includes('df-proc-entity-breathing'), 50, 20000);
    expect(audio.played.indexOf('df-proc-door-creak')).toBeGreaterThanOrEqual(0);
    expect(audio.played.indexOf('df-proc-entity-breathing')).toBeGreaterThan(audio.played.indexOf('df-proc-door-creak'));
    h.controller.dispose();
  }, 60000);

  it('optional horror of the round plays procedurally while tuning, only with ids allowed in that round', () => {
    const { h, audio } = noFilesRig(3);
    const allowed = new Set([...DF_PRESENTATION_CONFIG.horror.byRound[3].allowed].map((id) => `df-proc-${id}`));
    for (let t = 0; t < 25000 && procs(audio.played).length === 0 && h.state().phase === 'tuning'; t += 50) h.step(50);
    const optional = procs(audio.played);
    expect(optional.length).toBeGreaterThan(0);
    for (const id of optional) expect(allowed.has(id)).toBe(true);
    h.controller.dispose();
  }, 60000);

  it('never starts a horror effect during the pattern playback or the input', () => {
    const { h, audio } = noFilesRig(3);
    lockReal(h);
    runUntil(h, () => h.state().phase === 'listening', 50, 30000);
    const atListening = audio.played.length;
    runUntil(h, () => h.state().phase === 'answering', 50, 30000);
    for (let i = 0; i < 40; i += 1) h.step(50);
    expect(procs(audio.played.slice(atListening))).toEqual([]);
    h.controller.dispose();
  }, 60000);

  it('a pause stops the sounding procedural effect (no orphaned playback)', () => {
    const { h, audio } = noFilesRig(2);
    lockReal(h);
    runUntil(h, () => audio.played.includes('df-proc-breathing'), 50, 15000);
    h.win.fire('blur');
    expect(audio.stopped).toContain('df-proc-breathing');
    h.controller.dispose();
  }, 60000);

  it('a playable recording still wins over the procedural sound', () => {
    const audio = makeAudioRig();
    const rig = makeRealRig({ initialState: playingState({ round: 2 }), audio: audio.engine, hasRecording: () => false, proceduralHorror: true });
    rig.h.controller.start();
    rig.h.step(50);
    lockReal(rig.h);
    runUntil(rig.h, () => playsOf(rig.samples, 'breathing').length > 0, 50, 15000);
    expect(playsOf(rig.samples, 'breathing').length).toBeGreaterThan(0);
    expect(audio.played).not.toContain('df-proc-breathing');
    rig.h.controller.dispose();
  }, 60000);

  it('the finale disconnect and final tone are synthesized when their recordings are missing', () => {
    const audio = makeAudioRig();
    const h = makeHarness({ seed: 7, audio: audio.engine, samples: makeFakeSamples({ available: [] }), hasRecording: () => false, proceduralHorror: true });
    playToWin(h);
    for (let i = 0; i < 300 && h.controller.getFinale()?.complete !== true; i += 1) h.step(100);
    expect(audio.played).toContain('df-proc-disconnect');
    expect(audio.played).toContain('df-proc-final-tone');
    h.controller.dispose();
  }, 60000);
});