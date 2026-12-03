/**
 * Tests of the local sample manager and the sample director (task 4.34, recovered in Block 09-A). Fakes only: a fake context, a fake fetch,
 * and a fake sample manager. No real audio, network, or timers.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import { DEFAULT_UNKNOWN_OPPONENT_CONFIG } from './config';
import type { UnknownOpponentState } from './config';
import { init, step } from './engine';
import { UO_PRESENTATION_CONFIG } from './presentationConfig';
import { UO_AUDIO_MANIFEST, UO_SAMPLE_IDS } from './uoAudioManifest';
import type { UoSampleId, UoSampleSpec } from './uoAudioManifest';
import { revealStage } from './sprites';
import {
  createUoSampleDirector,
  createUoSamples,
  saturationCurve,
  type UoFetch,
  type UoSampleContext,
  type UoSampleHandle,
  type UoSamplePlayOptions,
  type UoSamples,
} from './uoSamples';

const CFG = UO_PRESENTATION_CONFIG.audioSamples;
/**
 * Block 09-A: the shipped manifest disables every recording. These recovered 08-B.1 player tests exercise the
 * playback architecture itself, so they use a fixture with every entry enabled (same paths and gains).
 */
const ENABLED: Readonly<Record<UoSampleId, UoSampleSpec>> = Object.fromEntries(
  UO_SAMPLE_IDS.map((id) => [id, { ...UO_AUDIO_MANIFEST[id], enabled: true }]),
) as Record<UoSampleId, UoSampleSpec>;
const GAME = DEFAULT_UNKNOWN_OPPONENT_CONFIG;

// ---------------------------------------------------------------------------
// Fake context
// ---------------------------------------------------------------------------

interface FakeParam {
  value: number;
  ramps: number[];
  setValueAtTime(v: number): void;
  linearRampToValueAtTime(v: number): void;
  cancelScheduledValues(): void;
}

function makeParam(): FakeParam {
  const p: FakeParam = {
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

interface FakeNode {
  kind: string;
  connectedTo: unknown[];
  disconnected: number;
  connect(d: unknown): void;
  disconnect(): void;
  [key: string]: unknown;
}

function makeNode(kind: string, extra: Record<string, unknown> = {}): FakeNode {
  const n: FakeNode = {
    kind,
    connectedTo: [],
    disconnected: 0,
    connect(d) {
      n.connectedTo.push(d);
    },
    disconnect() {
      n.disconnected += 1;
    },
    ...extra,
  };
  return n;
}

function makeRig(options: { decodeFails?: boolean } = {}) {
  const nodes: FakeNode[] = [];
  const sources: FakeNode[] = [];
  const track = (n: FakeNode): FakeNode => {
    nodes.push(n);
    return n;
  };
  const closed = { count: 0 };
  const decoded: unknown[] = [];
  const context = {
    currentTime: 1,
    destination: { kind: 'destination' },
    createGain: () => track(makeNode('gain', { gain: makeParam() })),
    createBufferSource: () => {
      const s = track(
        makeNode('source', {
          buffer: null,
          loop: false,
          stopped: 0,
          started: 0,
          onended: null,
          start() {
            s.started = (s.started as number) + 1;
          },
          stop() {
            s.stopped = (s.stopped as number) + 1;
            (s.onended as (() => void) | null)?.();
          },
        }),
      );
      sources.push(s);
      return s;
    },
    createBiquadFilter: () => track(makeNode('biquad', { type: '', frequency: makeParam(), Q: makeParam() })),
    createWaveShaper: () => track(makeNode('shaper', { curve: null, oversample: 'none' })),
    createStereoPanner: () => track(makeNode('panner', { pan: makeParam() })),
    decodeAudioData: (data: ArrayBuffer) => {
      decoded.push(data);
      return options.decodeFails === true ? Promise.reject(new Error('bad data')) : Promise.resolve({ getChannelData: () => new Float32Array(1) });
    },
    resume: () => Promise.resolve(),
    close: () => {
      closed.count += 1;
      return Promise.resolve();
    },
  };
  return { context: context as unknown as UoSampleContext, nodes, sources, closed, decoded };
}

function okFetch(urls: string[] = []): UoFetch {
  return (url) => {
    urls.push(url);
    return Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) });
  };
}

async function flush(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

function nodesOf(rig: ReturnType<typeof makeRig>, kind: string): FakeNode[] {
  return rig.nodes.filter((n) => n.kind === kind);
}

async function loaded(
  ids: UoSampleId[],
  extra: { now?: () => number; fetch?: UoFetch; decodeFails?: boolean } = {},
) {
  const rig = makeRig(extra.decodeFails === true ? { decodeFails: true } : {});
  const urls: string[] = [];
  const samples = createUoSamples({
    context: rig.context,
    fetch: extra.fetch ?? okFetch(urls),
    enabled: true,
    manifest: ENABLED,
    baseUrl: '/',
    ...(extra.now !== undefined ? { now: extra.now } : {}),
  });
  samples.preload(ids);
  await flush();
  return { rig, samples, urls };
}

// ---------------------------------------------------------------------------
// Manager
// ---------------------------------------------------------------------------

describe('createUoSamples', () => {
  it('does nothing when disabled (production): no fetch, no nodes, play returns null', async () => {
    const rig = makeRig();
    const urls: string[] = [];
    const samples = createUoSamples({ context: rig.context, fetch: okFetch(urls), enabled: false, manifest: ENABLED, baseUrl: '/' });
    samples.preload([...UO_SAMPLE_IDS]);
    await flush();
    expect(urls).toEqual([]);
    expect(rig.nodes).toHaveLength(0);
    expect(samples.available).toBe(false);
    expect(samples.play('whisper', { profile: 'supernatural' })).toBeNull();
  });

  it('loads lazily from the shared root and plays only decoded samples', async () => {
    const rig = makeRig();
    const urls: string[] = [];
    const samples = createUoSamples({ context: rig.context, fetch: okFetch(urls), enabled: true, manifest: ENABLED, baseUrl: '/' });
    expect(urls).toEqual([]);
    // Playing an unloaded sample returns null and starts its load.
    expect(samples.play('whisper', { profile: 'supernatural' })).toBeNull();
    await flush();
    // Block 09-A: whisper is a shared effect (one file, also used by DEAD FREQUENCY).
    expect(urls).toEqual(['/arcade-audio-local/shared/whisper.wav']);
    expect(samples.isReady('whisper')).toBe(true);
    expect(samples.play('whisper', { profile: 'supernatural' })).not.toBeNull();
    // A second preload does not fetch again.
    samples.preload(['whisper']);
    await flush();
    expect(urls).toHaveLength(1);
  });

  it('returns null without throwing for a missing file, a failed fetch, and a decode failure', async () => {
    const missing = await loaded(['footsteps'], {
      fetch: () => Promise.resolve({ ok: false, arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) }),
    });
    expect(missing.samples.isReady('footsteps')).toBe(false);
    expect(missing.samples.play('footsteps', { profile: 'supernatural' })).toBeNull();

    const rejected = await loaded(['footsteps'], { fetch: () => Promise.reject(new Error('network')) });
    expect(rejected.samples.play('footsteps', { profile: 'supernatural' })).toBeNull();

    const throwing = await loaded(['footsteps'], {
      fetch: () => {
        throw new Error('sync failure');
      },
    });
    expect(throwing.samples.play('footsteps', { profile: 'supernatural' })).toBeNull();

    const decode = await loaded(['heartbeat'], { decodeFails: true });
    expect(decode.samples.isReady('heartbeat')).toBe(false);
    expect(decode.samples.play('heartbeat', { profile: 'supernatural' })).toBeNull();
    expect(decode.rig.sources).toHaveLength(0);

    const noFetch = createUoSamples({ context: makeRig().context, fetch: null, enabled: true, manifest: ENABLED });
    noFetch.preload(['whisper']);
    await flush();
    expect(noFetch.play('whisper', { profile: 'supernatural' })).toBeNull();
  });

  it('builds the speaker chain with the values of the phase', async () => {
    const { rig, samples } = await loaded(['crt-glitch']);
    const handle = samples.play('crt-glitch', { profile: 'speaker', phase: 'anomaly' });
    expect(handle).not.toBeNull();
    const filters = nodesOf(rig, 'biquad');
    expect(filters.map((f) => f.type)).toEqual(['highpass', 'lowpass']);
    expect(filters.map((f) => (f.frequency as FakeParam).value)).toEqual([
      CFG.speaker.phases.anomaly.highpassHz,
      CFG.speaker.phases.anomaly.lowpassHz,
    ]);
    expect(CFG.speaker.phases.anomaly.highpassHz).toBeLessThan(CFG.speaker.phases.anomaly.lowpassHz);
    const shaper = nodesOf(rig, 'shaper');
    expect(shaper).toHaveLength(1);
    expect(shaper[0].curve).toBeInstanceOf(Float32Array);
    // Mono downmix gain (channelCount 1) and a centred panner.
    expect(nodesOf(rig, 'gain').some((g) => g.channelCount === 1 && g.channelCountMode === 'explicit')).toBe(true);
    expect((nodesOf(rig, 'panner')[0].pan as FakeParam).value).toBe(0);

    const strangerRig = await loaded(['crt-glitch']);
    strangerRig.samples.play('crt-glitch', { profile: 'speaker', phase: 'reflection' });
    expect(nodesOf(strangerRig.rig, 'biquad').map((f) => (f.frequency as FakeParam).value)).toEqual([
      CFG.speaker.phases.reflection.highpassHz,
      CFG.speaker.phases.reflection.lowpassHz,
    ]);
  });

  it('builds the supernatural chain with a restrained pan and no speaker filter', async () => {
    const { rig, samples } = await loaded(['whisper', 'footsteps']);
    samples.play('whisper', { profile: 'supernatural', pan: 5 });
    samples.play('footsteps', { profile: 'supernatural', pan: -5 });
    expect(nodesOf(rig, 'biquad')).toHaveLength(0);
    expect(nodesOf(rig, 'shaper')).toHaveLength(0);
    const pans = nodesOf(rig, 'panner').map((p) => (p.pan as FakeParam).value);
    expect(pans).toEqual([CFG.supernatural.maxPan, -CFG.supernatural.maxPan]);
    expect(CFG.supernatural.maxPan).toBeLessThanOrEqual(0.5);
  });

  it('keeps every sample level at or below the shared ceiling', async () => {
    const { rig, samples } = await loaded([...UO_SAMPLE_IDS], { now: () => 0 });
    for (const id of UO_SAMPLE_IDS) samples.play(id, { profile: 'supernatural', gain: 5 });
    const levels = nodesOf(rig, 'gain')
      .flatMap((g) => (g.gain as FakeParam).ramps)
      .filter((v) => v > 0);
    expect(levels.length).toBeGreaterThan(0);
    for (const v of levels) expect(v).toBeLessThanOrEqual(DEFAULT_SHARED_LIMITS.maxGain);
  });

  it('allows one active instance per looping id and re-uses it', async () => {
    const { rig, samples } = await loaded(['dark-drone']);
    const a = samples.play('dark-drone', { profile: 'supernatural', loop: true, gain: 0.5 });
    const b = samples.play('dark-drone', { profile: 'supernatural', loop: true, gain: 0.5 });
    expect(a).not.toBeNull();
    expect(b).toBe(a);
    expect(rig.sources).toHaveLength(1);
    expect(rig.sources[0].loop).toBe(true);
    // A stopped loop can start again.
    samples.stop('dark-drone');
    const c = samples.play('dark-drone', { profile: 'supernatural', loop: true });
    expect(c).not.toBeNull();
    expect(rig.sources).toHaveLength(2);
  });

  it('ramps a loop level and clamps it to the ceiling', async () => {
    const { rig, samples } = await loaded(['dark-drone']);
    samples.play('dark-drone', { profile: 'supernatural', loop: true, gain: 0.5 });
    const level = nodesOf(rig, 'gain').find((g) => (g.gain as FakeParam).ramps.length > 0) as FakeNode;
    samples.setLoopGain('dark-drone', 1, 300);
    expect((level.gain as FakeParam).value).toBeCloseTo(ENABLED['dark-drone'].gain, 9);
    samples.setLoopGain('dark-drone', 9, 300);
    expect((level.gain as FakeParam).value).toBeLessThanOrEqual(DEFAULT_SHARED_LIMITS.maxGain);
  });

  it('debounces a repeated one-shot', async () => {
    let t = 0;
    const { rig, samples } = await loaded(['heartbeat'], { now: () => t });
    expect(samples.play('heartbeat', { profile: 'supernatural' })).not.toBeNull();
    t = 100;
    expect(samples.play('heartbeat', { profile: 'supernatural' })).toBeNull();
    expect(rig.sources).toHaveLength(1);
    t = 400;
    expect(samples.play('heartbeat', { profile: 'supernatural' })).not.toBeNull();
    expect(rig.sources).toHaveLength(2);
  });

  it('plays nothing when disposed before the fetch resolves (stale async)', async () => {
    const rig = makeRig();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fetchLate: UoFetch = async () => {
      await gate;
      return { ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) };
    };
    const samples = createUoSamples({ context: rig.context, fetch: fetchLate, enabled: true, manifest: ENABLED });
    samples.preload(['whisper']);
    samples.dispose();
    release();
    await flush();
    expect(rig.decoded).toHaveLength(0);
    expect(samples.isReady('whisper')).toBe(false);
    expect(samples.play('whisper', { profile: 'supernatural' })).toBeNull();
    expect(rig.sources).toHaveLength(0);
  });

  it('stopAll releases and disconnects every node, and dispose does the same and closes an owned context', async () => {
    const rig = makeRig();
    const samples = createUoSamples({
      context: rig.context,
      fetch: okFetch(),
      enabled: true,
      manifest: ENABLED,
      now: () => 0,
      closeContextOnDispose: true,
    });
    samples.preload(['whisper', 'dark-drone', 'footsteps']);
    await flush();
    samples.play('dark-drone', { profile: 'supernatural', loop: true });
    samples.play('whisper', { profile: 'supernatural', pan: 0.2 });
    samples.stopAll();
    // The fake source ends on stop, which releases its chain.
    const chainNodes = rig.nodes.filter((n) => n.kind !== 'gain' || n.connectedTo.length > 0);
    expect(rig.sources.every((s) => s.stopped === 1)).toBe(true);
    expect(chainNodes.filter((n) => n.disconnected === 0).map((n) => n.kind)).toEqual(['gain']); // The master only.

    samples.play('footsteps', { profile: 'speaker' });
    samples.dispose();
    expect(rig.nodes.every((n) => n.disconnected > 0)).toBe(true);
    expect(rig.closed.count).toBe(1);
    samples.dispose();
    expect(rig.closed.count).toBe(1);
    expect(samples.play('footsteps', { profile: 'speaker' })).toBeNull();
  });

  it('mirrors volume and mute on the master gain', async () => {
    const { rig, samples } = await loaded(['whisper']);
    const master = nodesOf(rig, 'gain')[0];
    samples.setMaster(0.5, false);
    expect((master.gain as FakeParam).value).toBe(0.5);
    samples.setMaster(0.5, true);
    expect((master.gain as FakeParam).value).toBe(0);
  });

  it('builds a mild saturation curve that stays within -1 and 1', () => {
    const curve = saturationCurve(UO_PRESENTATION_CONFIG.audioSamples.speaker.saturation);
    expect(curve.length).toBe(256);
    expect(Math.max(...curve)).toBeLessThanOrEqual(1);
    expect(Math.min(...curve)).toBeGreaterThanOrEqual(-1);
    expect(curve[0]).toBeCloseTo(-1, 6);
  });
});

// ---------------------------------------------------------------------------
// Director (with a fake manager)
// ---------------------------------------------------------------------------

type PlayCall = { id: UoSampleId; options: UoSamplePlayOptions };

function makeFakeSamples(playable = true) {
  const calls: PlayCall[] = [];
  const stops: string[] = [];
  const gains: Array<[UoSampleId, number]> = [];
  const state = { playable, stopAll: 0, ready: new Set<string>(), preloaded: [] as UoSampleId[] };
  const fake: UoSamples = {
    available: true,
    unlock() {},
    preload(ids) {
      state.preloaded.push(...ids);
    },
    isReady: (id) => state.ready.has(id),
    play(id, options): UoSampleHandle | null {
      calls.push({ id, options });
      return state.playable ? { id, stop() {} } : null;
    },
    setLoopGain(id, gain) {
      gains.push([id, gain]);
    },
    setMaster() {},
    stop(id) {
      stops.push(id);
    },
    stopAll() {
      state.stopAll += 1;
    },
    dispose() {},
  };
  return { fake, calls, stops, gains, state };
}

const PLAYING = step(init(1), { kind: 'start' });

function st(over: Partial<UnknownOpponentState>): UnknownOpponentState {
  return { ...PLAYING, ...over };
}

function revealState(k: number): UnknownOpponentState {
  return st({
    enemyPhase: 'reflection',
    label: 'YOU',
    reveal: { started: true, remaining: GAME.revealTicks - k, complete: k >= GAME.revealTicks },
  });
}

describe('createUoSampleDirector', () => {
  it('plays the CRT glitch once at the Stranger to Anomaly transition start and replaces the procedural sting', () => {
    const { fake, calls } = makeFakeSamples();
    const d = createUoSampleDirector({ samples: fake });
    const before = st({ enemyPhase: 'stranger' });
    const after = st({ enemyPhase: 'stranger', transition: { remaining: 90 } });
    expect(d.onTick(before, after)).toEqual(['phaseSting']);
    expect(calls).toEqual([{ id: 'crt-glitch', options: { profile: 'speaker', phase: 'stranger' } }]);
    // The same transition start again (for example a retry of the diff) does not repeat it.
    expect(d.onTick(before, after)).toEqual([]);
    expect(calls).toHaveLength(1);
    d.reset();
    expect(d.onTick(before, after)).toEqual(['phaseSting']);
    expect(calls).toHaveLength(2);
  });

  it('keeps the procedural cue when the sample is not available', () => {
    const { fake } = makeFakeSamples(false);
    const d = createUoSampleDirector({ samples: fake });
    const result = d.onTick(st({ enemyPhase: 'stranger' }), st({ enemyPhase: 'stranger', transition: { remaining: 90 } }));
    expect(result).toEqual([]);
  });

  it('plays the stinger once at the Anomaly to Entity transition start', () => {
    const { fake, calls } = makeFakeSamples();
    const d = createUoSampleDirector({ samples: fake });
    const before = st({ enemyPhase: 'anomaly' });
    const after = st({ enemyPhase: 'anomaly', transition: { remaining: 120 } });
    expect(d.onTick(before, after)).toEqual(['phaseSting']);
    d.onTick(before, after);
    expect(calls.filter((c) => c.id === 'horror-stinger')).toHaveLength(1);
    expect(calls[0].options.profile).toBe('supernatural');
  });

  it('alternates whisper and footsteps every ambient interval with alternating sides', () => {
    const { fake, calls } = makeFakeSamples();
    const d = createUoSampleDirector({ samples: fake });
    const ticksPerInterval = Math.round((CFG.triggers.anomalyAmbientIntervalMs / 1000) * GAME.tickRate);
    const s = st({ enemyPhase: 'anomaly' });
    for (let i = 0; i < ticksPerInterval - 1; i += 1) d.onTick(s, s);
    expect(calls).toHaveLength(0);
    for (let i = 0; i < ticksPerInterval * 3 + 1; i += 1) d.onTick(s, s);
    const pan = CFG.supernatural.maxPan;
    expect(calls.map((c) => [c.id, c.options.pan])).toEqual([
      ['whisper', -pan],
      ['footsteps', pan],
      ['whisper', pan],
      ['footsteps', -pan],
    ]);
  });

  it('follows the reveal timeline: silence, heartbeat from 1000 ms every 800 ms, stinger at 2000 ms', () => {
    const { fake, calls, state } = makeFakeSamples();
    // Block 09-A: the drone is suppressed only when the heartbeat recording is decoded.
    state.ready.add('heartbeat');
    const captions: string[] = [];
    const d = createUoSampleDirector({ samples: fake, onCaption: (c) => captions.push(c.text) });
    const suppressedAt: number[] = [];
    const timeline: Array<[number, string]> = [];
    for (let k = 0; k <= GAME.revealTicks; k += 1) {
      const before = k === 0 ? st({ enemyPhase: 'entity' }) : revealState(k - 1);
      const after = revealState(k);
      const before0 = calls.length;
      if (d.onTick(before, after).includes('revealDrone')) suppressedAt.push(k);
      for (const c of calls.slice(before0)) timeline.push([k, c.id]);
    }
    const tickMs = 1000 / GAME.tickRate;
    expect(suppressedAt).toEqual([0]);
    expect(timeline.map(([k, id]) => [Math.round(k * tickMs), id])).toEqual([
      [1000, 'heartbeat'],
      [1800, 'heartbeat'],
      [2000, 'horror-stinger'],
      [2600, 'heartbeat'],
    ]);
    // The stinger lands in the recognize stage of the sprite timeline.
    expect(revealStage((CFG.reveal.stingerAtMs + 1) / 3000)).toBe('recognize');
    expect(captions).toEqual(['[heartbeat]']);
  });

  it('falls back to the procedural reveal drone when the heartbeat cannot play', () => {
    const { fake, state } = makeFakeSamples(false);
    state.ready.add('heartbeat');
    const fallbacks: string[] = [];
    const d = createUoSampleDirector({ samples: fake, fallbackCue: (r) => fallbacks.push(r) });
    for (let k = 0; k <= GAME.revealTicks; k += 1) {
      d.onTick(k === 0 ? st({ enemyPhase: 'entity' }) : revealState(k - 1), revealState(k));
    }
    expect(fallbacks).toEqual(['revealDrone']);
  });

  it('starts, retunes, and stops the loops by phase and during the reveal', () => {
    const { fake, calls, stops, gains } = makeFakeSamples();
    const d = createUoSampleDirector({ samples: fake });
    d.sync(st({ enemyPhase: 'stranger' }));
    expect(calls).toHaveLength(0);
    d.sync(st({ enemyPhase: 'anomaly' }));
    expect(calls.map((c) => [c.id, c.options.loop, c.options.gain])).toEqual([['dark-drone', true, CFG.droneGain.anomaly]]);
    d.sync(st({ enemyPhase: 'anomaly' }));
    expect(calls).toHaveLength(1);
    d.sync(st({ enemyPhase: 'entity' }));
    expect(gains).toEqual([['dark-drone', CFG.droneGain.entity]]);
    expect(calls.map((c) => c.id)).toEqual(['dark-drone', 'entity-breathing']);
    expect(CFG.droneGain.entity).toBeGreaterThan(CFG.droneGain.anomaly);
    d.sync(revealState(1));
    expect(stops.sort()).toEqual(['dark-drone', 'entity-breathing']);
    // After the reveal there is no drone in the Reflection.
    const before = calls.length;
    d.sync(revealState(GAME.revealTicks));
    expect(calls).toHaveLength(before);
  });

  it('pauses by stopping the samples and ignoring ticks, and restores the loops on resume', () => {
    const { fake, calls, state } = makeFakeSamples();
    const d = createUoSampleDirector({ samples: fake });
    d.sync(st({ enemyPhase: 'anomaly' }));
    d.pause();
    expect(state.stopAll).toBe(1);
    d.sync(st({ enemyPhase: 'anomaly' }));
    expect(d.onTick(st({ enemyPhase: 'stranger' }), st({ enemyPhase: 'stranger', transition: { remaining: 90 } }))).toEqual([]);
    expect(calls).toHaveLength(1);
    d.resume();
    d.sync(st({ enemyPhase: 'anomaly' }));
    expect(calls.map((c) => c.id)).toEqual(['dark-drone', 'dark-drone']);
  });
});
