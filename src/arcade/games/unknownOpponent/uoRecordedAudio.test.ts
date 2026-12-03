/**
 * Controller-level regression tests for the optional recorded samples (Block 09-A) wired into
 * `createUnknownOpponentController`. Fakes only: fake frames and clock, fake key and signal targets, the real shared
 * audio engine over a fake AudioContext, and a fake sample context. No real audio, network or timers.
 */
import { describe, expect, it } from 'vitest';
import {
  createAudioEngine,
  type AudioContextLike,
  type AudioEngine,
  type AudioParamLike,
  type AudioScope,
} from '../../shared/audio/audioEngine';
import { SHARED_AUDIO } from '../../shared/audio/localAudioManifest';
import { createFakeClock } from '../../shared/clock';
import type { KeyEventLike, KeyTargetLike, SignalTargetLike } from '../../shared/input';
import { DF_SFX_MANIFEST } from '../deadFrequency/audioManifest';
import { UO_RECIPES } from './audioCues';
import { DEFAULT_UNKNOWN_OPPONENT_CONFIG } from './config';
import type { Fighter, UnknownOpponentState } from './config';
import { init } from './engine';
import { createUnknownOpponentController, type UoControllerRecordedAudioDeps } from './unknownOpponentController';
import type { UoControllerSettings } from './unknownOpponentController';
import { UO_AUDIO_FOLDER, UO_AUDIO_MANIFEST, UO_SAMPLE_IDS } from './uoAudioManifest';
import type { UoSampleId, UoSampleSpec } from './uoAudioManifest';
import { UO_PRELOAD_BY_PHASE } from './uoSamples';
import type { UoFetch, UoSampleContext } from './uoSamples';

const CFG = DEFAULT_UNKNOWN_OPPONENT_CONFIG;
const FRAME_MS = 1000 / CFG.tickRate + 0.001;

/**
 * The shipped manifest enables only some recordings (Block 09-B release state), so playback-architecture tests use
 * a fixture with every entry enabled, and the "nothing enabled" tests use a fixture with every entry disabled.
 */
const ENABLED: Readonly<Record<UoSampleId, UoSampleSpec>> = Object.fromEntries(
  UO_SAMPLE_IDS.map((id) => [id, { ...UO_AUDIO_MANIFEST[id], enabled: true }]),
) as Record<UoSampleId, UoSampleSpec>;

const DISABLED: Readonly<Record<UoSampleId, UoSampleSpec>> = Object.fromEntries(
  UO_SAMPLE_IDS.map((id) => [id, { ...UO_AUDIO_MANIFEST[id], enabled: false }]),
) as Record<UoSampleId, UoSampleSpec>;

/** Exact LAST EXIT recordings enabled in the shipped manifest. */
const SHIPPED_ENABLED_IDS: readonly UoSampleId[] = ['entity-breathing', 'heartbeat', 'horror-stinger', 'whisper'];
const SHIPPED_ENABLED_URLS = SHIPPED_ENABLED_IDS.map((id) => `/arcade-audio-local/${UO_AUDIO_MANIFEST[id].file}`);

async function flush(): Promise<void> {
  for (let i = 0; i < 60; i += 1) await Promise.resolve();
}

// ---------------------------------------------------------------------------
// Fakes: input targets, frames
// ---------------------------------------------------------------------------

type KeyType = 'keydown' | 'keyup';
type KeyListener = (event: KeyEventLike) => void;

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

// ---------------------------------------------------------------------------
// Fakes: procedural audio engine (records the recipe ids played)
// ---------------------------------------------------------------------------

function makeParam(): AudioParamLike {
  return { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} };
}

function makeNode(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { connect() {}, disconnect() {}, start() {}, stop() {}, onended: null, ...extra };
}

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

// ---------------------------------------------------------------------------
// Fakes: sample context
// ---------------------------------------------------------------------------

interface SParam {
  value: number;
  ramps: number[];
  setValueAtTime(v: number): void;
  linearRampToValueAtTime(v: number): void;
  cancelScheduledValues(): void;
}

function makeSParam(): SParam {
  const p: SParam = {
    value: 0,
    ramps: [],
    setValueAtTime(v) {
      p.value = v;
    },
    linearRampToValueAtTime(v) {
      p.ramps.push(v);
      p.value = v;
    },
    cancelScheduledValues() {},
  };
  return p;
}

interface SNode {
  kind: string;
  started: number;
  stopped: number;
  [key: string]: unknown;
}

function makeSNode(kind: string, extra: Record<string, unknown> = {}): SNode {
  return { kind, started: 0, stopped: 0, connect() {}, disconnect() {}, ...extra };
}

function makeRig() {
  const nodes: SNode[] = [];
  const sources: SNode[] = [];
  const track = (n: SNode): SNode => {
    nodes.push(n);
    return n;
  };
  const closed = { count: 0 };
  const context = {
    currentTime: 1,
    destination: { kind: 'destination' },
    createGain: () => track(makeSNode('gain', { gain: makeSParam() })),
    createBufferSource: () => {
      const s = track(
        makeSNode('source', {
          buffer: null,
          loop: false,
          onended: null,
          start() {
            s.started += 1;
          },
          stop() {
            s.stopped += 1;
            (s.onended as (() => void) | null)?.();
          },
        }),
      );
      sources.push(s);
      return s;
    },
    createBiquadFilter: () => track(makeSNode('biquad', { type: '', frequency: makeSParam(), Q: makeSParam() })),
    createWaveShaper: () => track(makeSNode('shaper', { curve: null, oversample: 'none' })),
    createStereoPanner: () => track(makeSNode('panner', { pan: makeSParam() })),
    decodeAudioData: () => Promise.resolve({ getChannelData: () => new Float32Array(1) }),
    resume: () => Promise.resolve(),
    close: () => {
      closed.count += 1;
      return Promise.resolve();
    },
  };
  const master = (): SNode | undefined => nodes.find((n) => n.kind === 'gain');
  return { context: context as unknown as UoSampleContext, nodes, sources, closed, master };
}

type Rig = ReturnType<typeof makeRig>;

function okFetch(urls: string[] = []): UoFetch {
  return (url) => {
    urls.push(url);
    return Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) });
  };
}

const missingFetch: UoFetch = () =>
  Promise.resolve({ ok: false, arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) });

// ---------------------------------------------------------------------------
// Constructed state: the first tick after Enter starts the Stranger -> Anomaly transition
// ---------------------------------------------------------------------------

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

/** The player's quick hit lands on an enemy with 76 health: it crosses the 75 boundary and starts a transition. */
function transitionDuel(): UnknownOpponentState {
  return {
    ...init(3),
    player: activeQuick(300, 1, 100),
    enemy: activeQuick(340, 2, 76),
  };
}

/**
 * Same exchange one phase later: the enemy is already in The Anomaly with 41 health, so the player's quick hit
 * crosses the 40 boundary and starts the Anomaly -> Entity transition (the horror-stinger trigger).
 */
function anomalyTransitionDuel(): UnknownOpponentState {
  return {
    ...init(3),
    enemyPhase: 'anomaly',
    phasesEntered: ['stranger', 'anomaly'],
    player: activeQuick(300, 1, 100),
    enemy: activeQuick(340, 2, CFG.phaseThresholds[1] + 1),
  };
}

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

interface HarnessOptions {
  recordedAudio?: UoControllerRecordedAudioDeps;
  audio?: AudioEngine;
  initialState?: UnknownOpponentState;
  settings?: UoControllerSettings;
}

function makeHarness(opts: HarnessOptions = {}) {
  const clock = createFakeClock(0);
  const frames = createFakeFrames();
  const keys = createFakeKeyTarget();
  const win = createFakeSignalTarget();
  const doc = createFakeSignalTarget();
  const settings: UoControllerSettings & { muted?: boolean; masterVolume?: number } = opts.settings ?? {
    reducedMotion: false,
    reducedDistortion: false,
  };
  const controller = createUnknownOpponentController({
    keyTarget: keys.target,
    windowTarget: win.target,
    documentTarget: doc.target,
    clock,
    requestFrame: frames.request,
    cancelFrame: frames.cancel,
    audio: opts.audio,
    musicTimers: null,
    seed: 1,
    initialState: opts.initialState,
    recordedAudio: opts.recordedAudio,
    getSettings: () => settings,
    onStart: () => {},
    onWin: () => {},
  });
  const h = {
    controller,
    frames,
    win,
    settings,
    enter(): void {
      const e: KeyEventLike = { code: 'Enter', repeat: false, preventDefault() {} };
      keys.fire('keydown', e);
      keys.fire('keyup', e);
    },
    frame(n = 1): void {
      for (let i = 0; i < n; i += 1) {
        clock.advance(FRAME_MS);
        frames.runPending(clock.now());
      }
    },
  };
  return h;
}

function spyContext(rig: Rig | null) {
  const calls = { count: 0 };
  return {
    calls,
    createContext: (): UoSampleContext | null => {
      calls.count += 1;
      return rig === null ? null : rig.context;
    },
  };
}

function spyFetch() {
  const calls = { count: 0 };
  const fetch: UoFetch = () => {
    calls.count += 1;
    return Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) });
  };
  return { calls, fetch };
}

/**
 * Runs the transition scenario: Enter, the discarded first frame, decode, then the transition tick.
 * `manifest: null` uses the SHIPPED manifest (no override).
 */
async function runTransition(
  fetch: UoFetch,
  manifest: Readonly<Record<UoSampleId, UoSampleSpec>> | null = ENABLED,
  initialState: UnknownOpponentState = transitionDuel(),
) {
  const rig = makeRig();
  const audio = makeAudioRig();
  const ctx = spyContext(rig);
  const recordedAudio: UoControllerRecordedAudioDeps = { enabled: true, createContext: ctx.createContext, fetch, baseUrl: '/' };
  if (manifest !== null) recordedAudio.manifest = manifest;
  const h = makeHarness({
    audio: audio.engine,
    initialState,
    recordedAudio,
  });
  h.controller.start();
  h.enter();
  h.frame(1); // The first frame discards its delta, and its sync preloads the Stranger samples.
  await flush();
  const tickBefore = h.controller.getState().tick;
  h.frame(1);
  return { h, rig, audio, ctx, tickBefore };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('shipped manifest and shared paths', () => {
  it('ships exactly the release recordings enabled and keeps the unresolved-provenance files disabled and on hold', () => {
    const enabled = UO_SAMPLE_IDS.filter((id) => UO_AUDIO_MANIFEST[id].enabled).sort();
    expect(enabled).toEqual([...SHIPPED_ENABLED_IDS].sort());
    expect(UO_AUDIO_MANIFEST['crt-glitch'].enabled).toBe(false);
    expect(UO_AUDIO_MANIFEST['dark-drone'].enabled).toBe(false);
    expect(UO_AUDIO_MANIFEST['crt-glitch'].provenanceHold).toBe(true);
    expect(UO_AUDIO_MANIFEST['dark-drone'].provenanceHold).toBe(true);
    expect(SHARED_AUDIO.footsteps.provenanceHold).toBe(true);
    expect(SHARED_AUDIO.footsteps.enabled).toBe(false);
    expect(UO_AUDIO_MANIFEST.footsteps.enabled).toBe(false);
  });

  it('shares whisper, entity-breathing and footsteps files with Dead Frequency and keeps its own files in its folder', () => {
    for (const id of ['whisper', 'entity-breathing', 'footsteps'] as const) {
      expect(UO_AUDIO_MANIFEST[id].file).toBe(SHARED_AUDIO[id].file);
      expect(UO_AUDIO_MANIFEST[id].file).toBe(DF_SFX_MANIFEST[id].file);
      expect(UO_AUDIO_MANIFEST[id].file.startsWith('shared/')).toBe(true);
    }
    for (const id of ['crt-glitch', 'dark-drone', 'heartbeat', 'horror-stinger'] as const) {
      expect(UO_AUDIO_MANIFEST[id].file).toBe(`${UO_AUDIO_FOLDER}${id}.wav`);
      expect(UO_AUDIO_MANIFEST[id].file.startsWith('unknown-opponent/')).toBe(true);
    }
    const files = UO_SAMPLE_IDS.map((id) => UO_AUDIO_MANIFEST[id].file);
    expect(new Set(files).size).toBe(files.length);
  });
});

describe('no work unless enabled', () => {
  it('creates no context and requests nothing with a manifest that has every entry disabled', () => {
    const ctx = spyContext(makeRig());
    const f = spyFetch();
    const h = makeHarness({
      audio: makeAudioRig().engine,
      recordedAudio: { enabled: true, createContext: ctx.createContext, fetch: f.fetch, manifest: DISABLED },
    });
    h.controller.start();
    h.enter();
    h.frame(5);
    expect(h.controller.getState().session).toBe('playing');
    expect(ctx.calls.count).toBe(0);
    expect(f.calls.count).toBe(0);
    h.controller.dispose();
  });

  it('creates no context and requests nothing when the dep is disabled, even with every entry enabled', () => {
    const ctx = spyContext(makeRig());
    const f = spyFetch();
    const h = makeHarness({
      audio: makeAudioRig().engine,
      recordedAudio: { enabled: false, createContext: ctx.createContext, fetch: f.fetch, manifest: ENABLED },
    });
    h.controller.start();
    h.enter();
    h.frame(5);
    expect(ctx.calls.count).toBe(0);
    expect(f.calls.count).toBe(0);
    h.controller.dispose();
  });

  it('creates no context before the start gesture even with every entry enabled', () => {
    const ctx = spyContext(makeRig());
    const f = spyFetch();
    const h = makeHarness({
      audio: makeAudioRig().engine,
      recordedAudio: { enabled: true, createContext: ctx.createContext, fetch: f.fetch, manifest: ENABLED },
    });
    h.controller.start();
    h.frame(5);
    expect(h.controller.getState().session).toBe('ready');
    expect(ctx.calls.count).toBe(0);
    expect(f.calls.count).toBe(0);
    h.controller.dispose();
  });
});

describe('enabled recordings', () => {
  it('creates exactly one context inside the start gesture and requests only local arcade audio URLs', async () => {
    const rig = makeRig();
    const ctx = spyContext(rig);
    const urls: string[] = [];
    const h = makeHarness({
      audio: makeAudioRig().engine,
      recordedAudio: { enabled: true, createContext: ctx.createContext, fetch: okFetch(urls), manifest: ENABLED, baseUrl: '/' },
    });
    h.controller.start();
    h.frame(3);
    expect(ctx.calls.count).toBe(0);
    h.enter();
    expect(ctx.calls.count).toBe(1);
    h.frame(3);
    await flush();
    h.frame(3);
    expect(ctx.calls.count).toBe(1);
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) expect(url.startsWith('/arcade-audio-local/')).toBe(true);
    const expected = UO_PRELOAD_BY_PHASE.stranger.map((id) => `/arcade-audio-local/${ENABLED[id].file}`);
    expect(expected).toContain('/arcade-audio-local/unknown-opponent/crt-glitch.wav');
    for (const url of expected) expect(urls).toContain(url);
    h.controller.dispose();
  });

  it('plays the decoded crt-glitch at the transition and does not play the procedural phase sting', async () => {
    const { h, rig, audio, tickBefore } = await runTransition(okFetch());
    expect(h.controller.getState().transition).not.toBeNull();
    expect(h.controller.getState().tick).toBeGreaterThan(tickBefore);
    expect(rig.sources.filter((s) => s.started > 0).length).toBeGreaterThanOrEqual(1);
    expect(audio.played).not.toContain(UO_RECIPES.phaseSting.id);
    h.controller.dispose();
  });

  it('falls back to the procedural phase sting when the recording is missing and keeps ticking', async () => {
    const { h, rig, audio, tickBefore } = await runTransition(missingFetch);
    expect(h.controller.getState().transition).not.toBeNull();
    expect(rig.sources.filter((s) => s.started > 0)).toHaveLength(0);
    expect(audio.played).toContain(UO_RECIPES.phaseSting.id);
    expect(h.controller.getState().tick).toBeGreaterThan(tickBefore);
    h.frame(3);
    expect(h.controller.getState().tick).toBeGreaterThan(tickBefore + 1);
    h.controller.dispose();
  });
});

describe('shipped manifest (release state)', () => {
  function missingRecordingFetch(urls: string[]): UoFetch {
    return (url) => {
      urls.push(url);
      return Promise.resolve({ ok: false, arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) });
    };
  }

  it('fresh clone (no WAV on disk): plays, ticks, keeps procedural cues, starts no sample and requests only enabled shipped files', async () => {
    const urls: string[] = [];
    const { h, rig, audio, tickBefore } = await runTransition(missingRecordingFetch(urls), null);
    expect(h.controller.getState().session).toBe('playing');
    expect(h.controller.getState().transition).not.toBeNull();
    expect(h.controller.getState().tick).toBeGreaterThan(tickBefore);
    await flush();
    h.frame(5);
    await flush();
    h.frame(5);
    expect(h.controller.getState().tick).toBeGreaterThan(tickBefore + 5);
    expect(audio.played).toContain(UO_RECIPES.phaseSting.id);
    expect(rig.sources.filter((s) => s.started > 0)).toHaveLength(0);
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      expect(SHIPPED_ENABLED_URLS).toContain(url);
      expect(url).not.toMatch(/crt-glitch|dark-drone|footsteps/);
    }
    h.controller.dispose();
    expect(rig.closed.count).toBe(1);
  });

  it('plays the decoded horror-stinger at the Anomaly -> Entity transition instead of the procedural phase sting', async () => {
    const { h, rig, audio, tickBefore } = await runTransition(okFetch(), null, anomalyTransitionDuel());
    expect(h.controller.getState().enemyPhase).toBe('anomaly');
    expect(h.controller.getState().transition).not.toBeNull();
    expect(h.controller.getState().tick).toBeGreaterThan(tickBefore);
    expect(rig.sources.filter((s) => s.started > 0).length).toBeGreaterThanOrEqual(1);
    expect(audio.played).not.toContain(UO_RECIPES.phaseSting.id);
    h.controller.dispose();
  });

  it('falls back to the procedural phase sting at the Anomaly -> Entity transition when horror-stinger is missing', async () => {
    const { h, rig, audio, tickBefore } = await runTransition(missingFetch, null, anomalyTransitionDuel());
    expect(h.controller.getState().enemyPhase).toBe('anomaly');
    expect(h.controller.getState().transition).not.toBeNull();
    expect(rig.sources.filter((s) => s.started > 0)).toHaveLength(0);
    expect(audio.played).toContain(UO_RECIPES.phaseSting.id);
    h.frame(3);
    expect(h.controller.getState().tick).toBeGreaterThan(tickBefore + 1);
    h.controller.dispose();
  });

  it('keeps the Stranger -> Anomaly transition procedural (crt-glitch disabled) and never requests crt-glitch', async () => {
    const urls: string[] = [];
    const { h, rig, audio } = await runTransition(okFetch(urls), null);
    expect(h.controller.getState().transition).not.toBeNull();
    expect(audio.played).toContain(UO_RECIPES.phaseSting.id);
    expect(urls.some((url) => url.includes('crt-glitch'))).toBe(false);
    expect(urls.some((url) => url.includes('dark-drone') || url.includes('footsteps'))).toBe(false);
    expect(rig.sources.filter((s) => s.started > 0)).toHaveLength(0);
    h.controller.dispose();
  });
});

describe('master level, pause and cleanup', () => {
  it('mirrors mute and volume on the sample master gain, applying changes on the next frame', () => {
    const rig = makeRig();
    const ctx = spyContext(rig);
    const settings = { reducedMotion: false, reducedDistortion: false, muted: true, masterVolume: 1 };
    const h = makeHarness({
      audio: makeAudioRig().engine,
      settings,
      recordedAudio: { enabled: true, createContext: ctx.createContext, fetch: okFetch(), manifest: ENABLED, baseUrl: '/' },
    });
    h.controller.start();
    h.enter();
    h.frame(2);
    const master = rig.master();
    expect(master).toBeDefined();
    const ramps = (master?.gain as SParam).ramps;
    expect(ramps[ramps.length - 1]).toBe(0);
    settings.muted = false;
    settings.masterVolume = 0.5;
    h.frame(1);
    expect(ramps[ramps.length - 1]).toBe(0.5);
    h.controller.dispose();
  });

  it('stops every sample on pause, closes the context exactly once on dispose and leaves no frame pending', async () => {
    const { h, rig } = await runTransition(okFetch());
    const started = rig.sources.filter((s) => s.started > 0);
    expect(started.length).toBeGreaterThanOrEqual(1);
    expect(started.every((s) => s.stopped === 0)).toBe(true);
    h.win.fire('blur');
    h.frame(1);
    expect(started.every((s) => s.stopped >= 1)).toBe(true);
    expect(rig.closed.count).toBe(0);
    h.controller.dispose();
    expect(rig.closed.count).toBe(1);
    h.controller.dispose();
    expect(rig.closed.count).toBe(1);
    expect(h.frames.pendingCount()).toBe(0);
  });

  it('gives a retry (dispose and a new controller) a fresh context without reusing the first', async () => {
    const first = await runTransition(okFetch());
    first.h.controller.dispose();
    expect(first.rig.closed.count).toBe(1);
    const sourcesAfterFirst = first.rig.sources.length;
    const nodesAfterFirst = first.rig.nodes.length;

    const second = await runTransition(okFetch());
    expect(second.ctx.calls.count).toBe(1);
    expect(second.rig).not.toBe(first.rig);
    expect(second.rig.nodes.length).toBeGreaterThan(0);
    expect(second.rig.sources.filter((s) => s.started > 0).length).toBeGreaterThanOrEqual(1);
    expect(first.rig.sources.length).toBe(sourcesAfterFirst);
    expect(first.rig.nodes.length).toBe(nodesAfterFirst);
    expect(first.rig.closed.count).toBe(1);
    second.h.controller.dispose();
    expect(second.rig.closed.count).toBe(1);
    expect(first.rig.closed.count).toBe(1);
  });
});

describe('failures never block the run', () => {
  it('survives a throwing createContext', () => {
    const f = spyFetch();
    const h = makeHarness({
      audio: makeAudioRig().engine,
      recordedAudio: {
        enabled: true,
        createContext: () => {
          throw new Error('no context');
        },
        fetch: f.fetch,
        manifest: ENABLED,
        baseUrl: '/',
      },
    });
    h.controller.start();
    expect(() => h.enter()).not.toThrow();
    expect(h.controller.getState().session).toBe('playing');
    const tick = h.controller.getState().tick;
    expect(() => h.frame(5)).not.toThrow();
    expect(h.controller.getState().tick).toBeGreaterThan(tick);
    expect(f.calls.count).toBe(0);
    h.controller.dispose();
  });

  it('survives a rejecting and a throwing fetch', async () => {
    const fetches: UoFetch[] = [
      () => Promise.reject(new Error('network')),
      () => {
        throw new Error('sync failure');
      },
    ];
    for (const fetch of fetches) {
      const rig = makeRig();
      const h = makeHarness({
        audio: makeAudioRig().engine,
        recordedAudio: { enabled: true, createContext: () => rig.context, fetch, manifest: ENABLED, baseUrl: '/' },
      });
      h.controller.start();
      expect(() => h.enter()).not.toThrow();
      expect(h.controller.getState().session).toBe('playing');
      const tick = h.controller.getState().tick;
      expect(() => h.frame(3)).not.toThrow();
      await flush();
      expect(() => h.frame(3)).not.toThrow();
      expect(h.controller.getState().tick).toBeGreaterThan(tick);
      expect(rig.sources.filter((s) => s.started > 0)).toHaveLength(0);
      h.controller.dispose();
      expect(rig.closed.count).toBe(1);
    }
  });
});
