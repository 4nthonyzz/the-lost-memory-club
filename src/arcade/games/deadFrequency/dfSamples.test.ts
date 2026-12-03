/**
 * Tests of the Dead Frequency sample player (task 3.17). Fakes only: a fake context, a fake fetch. No real audio,
 * network, or timers.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import { buildDfSampleUrl, createDfSamples as createRealDfSamples } from './dfSamples';
import type { DfFetch, DfSampleContext, DfSampleSettings, DfSamplesOptions } from './dfSamples';
import { DF_PRESENTATION_CONFIG, DF_SFX_IDS, DF_VOICE_IDS } from './presentationConfig';
import type { DfPresentationConfig, DfSampleId, DfSfxId, DfVoiceId } from './presentationConfig';

/**
 * Block 08: the integrated build ships with every recording DISABLED in `audioManifest.ts` (nothing is requested).
 * These original V3 sample-player tests exercise the playback architecture itself, so they run against a fixture
 * with the original V3 file layout enabled (every sfx, Spanish voices under `voices/es/<id>.wav`). Per-language
 * lookup and the disabled default are covered in `dfSamplesHybrid.test.ts`.
 */
const AUDIO: DfPresentationConfig['audio'] = {
  ...DF_PRESENTATION_CONFIG.audio,
  // The original V3 base path (Block 09-A moved the integrated manifest to the shared root `arcade-audio-local/`).
  basePath: 'arcade-audio-local/dead-frequency/',
  sfx: Object.fromEntries(DF_SFX_IDS.map((id) => [id, `sfx/${id}.wav`])) as Record<DfSfxId, string>,
  voices: { en: {}, es: Object.fromEntries(DF_VOICE_IDS.map((id) => [id, `voices/es/${id}.wav`])) as Record<DfVoiceId, string> },
};
const ORIGINAL_SFX = AUDIO.sfx as Record<DfSfxId, string>;
const ORIGINAL_VOICES_ES = AUDIO.voices.es as Record<DfVoiceId, string>;
const createDfSamples = (options: DfSamplesOptions) =>
  createRealDfSamples({ config: AUDIO, language: () => 'es', ...options });
const MAX = DEFAULT_SHARED_LIMITS.maxGain;

interface FakeParam {
  value: number;
  ramps: { target: number; at: number }[];
  setValueAtTime(v: number): void;
  linearRampToValueAtTime(v: number, t: number): void;
  cancelScheduledValues(): void;
}

function makeParam(): FakeParam {
  const p: FakeParam = {
    value: 0,
    ramps: [],
    setValueAtTime(v) {
      p.value = v;
    },
    linearRampToValueAtTime(v, t) {
      p.ramps.push({ target: v, at: t });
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

function makeRig(options: { decodeFails?: boolean; deferDecode?: boolean } = {}) {
  const nodes: FakeNode[] = [];
  const sources: FakeNode[] = [];
  const track = (n: FakeNode): FakeNode => {
    nodes.push(n);
    return n;
  };
  const closed = { count: 0, resumed: 0 };
  const deferred: (() => void)[] = [];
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
          start(...args: unknown[]) {
            s.started = (s.started as number) + 1;
            s.startArgs = args;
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
    createStereoPanner: () => track(makeNode('panner', { pan: makeParam() })),
    decodeAudioData: () => {
      if (options.decodeFails === true) return Promise.reject(new Error('bad data'));
      const buffer = { getChannelData: () => new Float32Array(1), duration: 2 };
      if (options.deferDecode === true) {
        return new Promise((resolve) => {
          deferred.push(() => resolve(buffer));
        });
      }
      return Promise.resolve(buffer);
    },
    resume: () => {
      closed.resumed += 1;
      return Promise.resolve();
    },
    close: () => {
      closed.count += 1;
      return Promise.resolve();
    },
  };
  return { context: context as unknown as DfSampleContext, nodes, sources, closed, deferred };
}

function okFetch(urls: string[] = []): DfFetch {
  return (url) => {
    urls.push(url);
    return Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) });
  };
}

async function flush(): Promise<void> {
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
}

function nodesOf(rig: ReturnType<typeof makeRig>, kind: string): FakeNode[] {
  return rig.nodes.filter((n) => n.kind === kind);
}

async function setup(
  ids: DfSampleId[],
  extra: {
    fetch?: DfFetch;
    decodeFails?: boolean;
    deferDecode?: boolean;
    baseUrl?: string;
    settings?: () => DfSampleSettings;
  } = {},
) {
  const rig = makeRig({ decodeFails: extra.decodeFails === true, deferDecode: extra.deferDecode === true });
  const urls: string[] = [];
  const samples = createDfSamples({
    createContext: () => rig.context,
    fetch: extra.fetch ?? okFetch(urls),
    baseUrl: extra.baseUrl ?? '/',
    settings: extra.settings ?? (() => ({})),
  });
  samples.unlock();
  samples.preload(ids);
  await flush();
  return { rig, samples, urls };
}

describe('buildDfSampleUrl and lazy loading', () => {
  it('joins base URLs with a single slash for "/", "/repo/" and "/repo"', () => {
    expect(buildDfSampleUrl('/', AUDIO.basePath, ORIGINAL_SFX.whisper)).toBe('/arcade-audio-local/dead-frequency/sfx/whisper.wav');
    expect(buildDfSampleUrl('/repo/', AUDIO.basePath, ORIGINAL_VOICES_ES['maya-round-01'])).toBe(
      '/repo/arcade-audio-local/dead-frequency/voices/es/maya-round-01.wav',
    );
    expect(buildDfSampleUrl('/repo', AUDIO.basePath, 'sfx/a.wav')).toBe('/repo/arcade-audio-local/dead-frequency/sfx/a.wav');
  });

  it('fetches nothing until preload, then only the requested ids with the right URLs', async () => {
    const urls: string[] = [];
    const rig = makeRig();
    const samples = createDfSamples({
      createContext: () => rig.context,
      fetch: okFetch(urls),
      baseUrl: '/repo/',
      settings: () => ({}),
    });
    samples.unlock();
    await flush();
    expect(urls).toEqual([]);
    samples.preload(['whisper', 'maya-round-01', 'whisper']);
    await flush();
    expect(urls).toEqual([
      '/repo/arcade-audio-local/dead-frequency/sfx/whisper.wav',
      '/repo/arcade-audio-local/dead-frequency/voices/es/maya-round-01.wav',
    ]);
  });

  it('defers preload requested before unlock until the context exists', async () => {
    const urls: string[] = [];
    const rig = makeRig();
    const samples = createDfSamples({ createContext: () => rig.context, fetch: okFetch(urls), baseUrl: '/', settings: () => ({}) });
    samples.preload(['knocking']);
    await flush();
    expect(urls).toEqual([]);
    samples.unlock();
    await flush();
    expect(urls).toHaveLength(1);
    expect(samples.play('knocking')).not.toBeNull();
  });

  it('play of an id that is not loaded returns null and starts a lazy load', async () => {
    const { samples, urls } = await setup([]);
    expect(samples.play('footsteps')).toBeNull();
    await flush();
    expect(urls).toHaveLength(1);
    expect(samples.play('footsteps')).not.toBeNull();
  });

  it('every configured id maps to a file URL', () => {
    for (const id of [...DF_SFX_IDS, ...DF_VOICE_IDS]) {
      const file = (ORIGINAL_SFX as Record<string, string>)[id] ?? (ORIGINAL_VOICES_ES as Record<string, string>)[id];
      expect(file).toMatch(/\.wav$/);
    }
  });
});

describe('failures fall back to null without throwing', () => {
  it('a 404 returns null', async () => {
    const { samples } = await setup(['whisper'], {
      fetch: () => Promise.resolve({ ok: false, arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) }),
    });
    expect(samples.play('whisper')).toBeNull();
  });

  it('a rejected fetch returns null', async () => {
    const { samples } = await setup(['whisper'], { fetch: () => Promise.reject(new Error('offline')) });
    expect(samples.play('whisper')).toBeNull();
  });

  it('a decode error returns null', async () => {
    const { samples } = await setup(['whisper'], { decodeFails: true });
    expect(samples.play('whisper')).toBeNull();
  });

  it('no fetch available returns null', async () => {
    const rig = makeRig();
    const samples = createDfSamples({ createContext: () => rig.context, fetch: null, baseUrl: '/', settings: () => ({}) });
    samples.unlock();
    samples.preload(['whisper']);
    await flush();
    expect(samples.play('whisper')).toBeNull();
  });

  it('no context available returns null and never throws', async () => {
    const samples = createDfSamples({ createContext: () => null, fetch: okFetch(), baseUrl: '/', settings: () => ({}) });
    samples.unlock();
    samples.preload(['whisper']);
    await flush();
    expect(samples.play('whisper')).toBeNull();
    expect(() => samples.dispose()).not.toThrow();
  });
});

describe('Property 78: no sample plays twice at once, stale decodes dropped', () => {
  it('drops a decode that finishes after dispose', async () => {
    const { rig, samples } = await setup(['whisper'], { deferDecode: true });
    samples.dispose();
    rig.deferred.forEach((resolve) => resolve());
    await flush();
    expect(samples.play('whisper')).toBeNull();
    expect(rig.sources).toHaveLength(0);
  });

  it('drops a decode that finishes after an invalidating stopAll', async () => {
    const { rig, samples } = await setup(['whisper'], { deferDecode: true });
    samples.stopAll(0, true);
    rig.deferred.forEach((resolve) => resolve());
    await flush();
    expect(samples.play('whisper')).toBeNull();
  });

  it('a second play of an active id returns the same handle and starts no second source', async () => {
    const { rig, samples } = await setup(['whisper']);
    const a = samples.play('whisper');
    const b = samples.play('whisper');
    expect(a).not.toBeNull();
    expect(b).toBe(a);
    expect(rig.sources).toHaveLength(1);
    expect(samples.isPlaying('whisper')).toBe(true);
  });

  it('holds for seeded random sequences of play, stop, end, and stopAll', async () => {
    const ids: DfSampleId[] = ['whisper', 'knocking', 'maya-round-01', 'final-whisper'];
    const { rig, samples } = await setup(ids);
    let seed = 12345;
    const rand = (n: number): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    for (let i = 0; i < 400; i += 1) {
      const id = ids[rand(ids.length)] as DfSampleId;
      const op = rand(5);
      if (op <= 1) samples.play(id);
      else if (op === 2) samples.stop(id, 0);
      else if (op === 3) {
        const running = rig.sources.filter((s) => (s.onended as unknown) !== null && s.stopped === 0);
        const s = running[rand(Math.max(1, running.length))];
        (s?.onended as (() => void) | null | undefined)?.();
      } else if (rand(8) === 0) samples.stopAll(0);
      // Live (not stopped, not ended) sources per id never exceed one.
      const live = rig.sources.filter((s) => (s.onended as unknown) !== null && s.stopped === 0);
      expect(live.length).toBeLessThanOrEqual(ids.length);
      const playing = ids.filter((x) => samples.isPlaying(x));
      expect(live.length).toBe(playing.length);
    }
  });

  it('after stop the id is free again', async () => {
    const { rig, samples } = await setup(['whisper']);
    const a = samples.play('whisper');
    samples.stop('whisper', 0);
    expect(samples.isPlaying('whisper')).toBe(false);
    const b = samples.play('whisper');
    expect(b).not.toBeNull();
    expect(b).not.toBe(a);
    expect(rig.sources).toHaveLength(2);
  });
});

describe('routing', () => {
  it('radio routing uses high-pass and low-pass from the config, supernatural uses neither', async () => {
    const { rig, samples } = await setup(['maya-round-01', 'whisper']);
    samples.play('maya-round-01');
    const filters = nodesOf(rig, 'biquad');
    expect(filters.map((f) => f.type)).toEqual(['highpass', 'lowpass']);
    expect((filters[0]?.frequency as { value: number }).value).toBe(AUDIO.radioFilter.highpassHz);
    expect((filters[1]?.frequency as { value: number }).value).toBe(AUDIO.radioFilter.lowpassHz);
    expect(nodesOf(rig, 'panner')).toHaveLength(0);
    samples.play('whisper');
    expect(nodesOf(rig, 'biquad')).toHaveLength(2);
    expect(nodesOf(rig, 'panner')).toHaveLength(1);
    const pan = (nodesOf(rig, 'panner')[0]?.pan as { value: number }).value;
    expect(Math.abs(pan)).toBeGreaterThan(0);
    expect(Math.abs(pan)).toBeLessThanOrEqual(0.5);
  });

  it('whispers are never filtered, even when radio routing is requested', async () => {
    const { rig, samples } = await setup(['ambient-whisper', 'final-whisper']);
    samples.play('ambient-whisper', { routing: 'radio' });
    samples.play('final-whisper', { routing: 'radio' });
    expect(nodesOf(rig, 'biquad')).toHaveLength(0);
    expect(nodesOf(rig, 'panner')).toHaveLength(2);
  });

  it('setLowpass ramps the radio low-pass within the clarity range and is a no-op for supernatural', async () => {
    const { rig, samples } = await setup(['maya-round-01', 'whisper']);
    const voice = samples.play('maya-round-01');
    voice?.setLowpass(1, 100);
    voice?.setLowpass(1e9, 100);
    const lp = nodesOf(rig, 'biquad')[1]?.frequency as FakeParam;
    expect(lp.ramps.map((r) => r.target)).toEqual([AUDIO.voiceClarity.lowpassMinHz, AUDIO.voiceClarity.lowpassMaxHz]);
    const ghost = samples.play('whisper');
    expect(() => ghost?.setLowpass(500, 100)).not.toThrow();
    expect(nodesOf(rig, 'biquad')).toHaveLength(2);
  });
});

describe('gains and master', () => {
  it('uses the configured gain and clamps requested gains to the shared max', async () => {
    const { rig, samples } = await setup(['maya-round-01', 'knocking']);
    samples.play('maya-round-01');
    samples.play('knocking', { gain: 5 });
    const levels = nodesOf(rig, 'gain').slice(1); // [0] is the master
    const targets = levels.map((n) => (n.gain as FakeParam).ramps.at(-1)?.target);
    expect(targets[0]).toBeCloseTo(AUDIO.gains['maya-round-01']);
    expect(targets[1]).toBe(MAX);
  });

  it('setGain clamps and ramps no faster than minRampMs', async () => {
    const { rig, samples } = await setup(['maya-round-01']);
    const h = samples.play('maya-round-01');
    const lvl = nodesOf(rig, 'gain')[1]?.gain as FakeParam;
    h?.setGain(9, 0);
    h?.setGain(-1, 0);
    const [up, down] = lvl.ramps.slice(-2);
    expect(up?.target).toBe(MAX);
    expect(down?.target).toBe(0);
    expect((up?.at ?? 0) - 1).toBeGreaterThanOrEqual(DEFAULT_SHARED_LIMITS.minRampMs / 1000 - 1e-9);
  });

  it('mirrors volume and mute from settings and setMaster', async () => {
    let settings: DfSampleSettings = { volume: 0.4, muted: false };
    const { rig, samples } = await setup([], { settings: () => settings });
    const master = nodesOf(rig, 'gain')[0]?.gain as FakeParam;
    expect(master.value).toBeCloseTo(0.4);
    settings = { volume: 0.4, muted: true };
    samples.syncSettings();
    expect(master.value).toBe(0);
    settings = { volume: 2 };
    samples.syncSettings();
    expect(master.value).toBe(1);
    samples.setMaster(0.25, false);
    expect(master.value).toBeCloseTo(0.25);
    samples.setMaster(0.25, true);
    expect(master.value).toBe(0);
  });

  it('reports the decoded duration', async () => {
    const { samples } = await setup(['maya-round-01']);
    expect(samples.play('maya-round-01')?.durationMs).toBe(2000);
  });
});

describe('partial playback (task 3.23)', () => {
  const MIN_RAMP = DEFAULT_SHARED_LIMITS.minRampMs / 1000;
  const startArgs = (rig: ReturnType<typeof makeRig>, index = 0) => rig.sources[index]?.startArgs as number[];
  const levelOf = (rig: ReturnType<typeof makeRig>) => nodesOf(rig, 'gain')[1]?.gain as FakeParam;
  const rounded = (ramps: FakeParam['ramps']) => ramps.map((r) => ({ target: r.target, at: Number(r.at.toFixed(9)) }));

  it('starts the source at the offset for the segment length and reports the effective duration', async () => {
    const { rig, samples } = await setup(['maya-round-01']);
    const handle = samples.play('maya-round-01', { offsetMs: 500, durationMs: 800 });
    expect(startArgs(rig)).toEqual([1, 0.5, 0.8]);
    expect(handle?.durationMs).toBe(800);
    expect(handle?.clipDurationMs).toBe(2000);
    expect(rig.sources[0]?.loop).toBe(false);
  });

  it('plays to the end of the clip when the duration is 0 or undefined', async () => {
    const { rig, samples } = await setup(['maya-round-01', 'knocking']);
    const a = samples.play('maya-round-01', { offsetMs: 500, durationMs: 0 });
    const b = samples.play('knocking', { offsetMs: 1500 });
    expect(startArgs(rig, 0)).toEqual([1, 0.5, 1.5]);
    expect(a?.durationMs).toBe(1500);
    expect(startArgs(rig, 1)).toEqual([1, 1.5, 0.5]);
    expect(b?.durationMs).toBe(500);
  });

  it('cuts a segment that would run past the end, and moves an offset past the end back', async () => {
    const { rig, samples } = await setup(['maya-round-01', 'knocking', 'whisper']);
    expect(samples.play('maya-round-01', { offsetMs: 1500, durationMs: 1000 })?.durationMs).toBe(500);
    const moved = samples.play('knocking', { offsetMs: 5000, durationMs: 800 });
    expect(moved?.durationMs).toBe(800);
    expect(startArgs(rig, 1)).toEqual([1, 1.2, 0.8]);
    expect(samples.play('whisper', { offsetMs: 5000 })).toBeNull(); // Nothing left to play.
  });

  it('a normal play is unchanged: start(when) only and the whole clip as its duration', async () => {
    const { rig, samples } = await setup(['maya-round-01']);
    const handle = samples.play('maya-round-01');
    expect(startArgs(rig)).toEqual([1]);
    expect(handle?.durationMs).toBe(2000);
  });

  it('keeps the edge fades within 80 ms, at least the minimum ramp, and at most half the segment', async () => {
    for (const [segmentMs, expectedFadeMs] of [
      [2000 - 100, 80],
      [800, 80],
      [200, 80],
      [120, 60],
      [100, 50],
      [60, 30],
    ] as const) {
      const { rig, samples } = await setup(['maya-round-01']);
      samples.play('maya-round-01', { offsetMs: 100, durationMs: segmentMs });
      const ramps = levelOf(rig).ramps;
      const fadeIn = ramps[0] as { target: number; at: number };
      const fadeOut = ramps[1] as { target: number; at: number };
      expect(Math.round((fadeIn.at - 1) * 1000)).toBe(expectedFadeMs);
      expect(fadeOut.target).toBe(0);
      expect(fadeOut.at).toBeCloseTo(1 + segmentMs / 1000, 9); // The fade-out ends with the segment.
      expect(fadeIn.at - 1).toBeLessThanOrEqual(0.08 + 1e-9);
      expect(fadeIn.at - 1).toBeLessThanOrEqual(segmentMs / 2000 + 1e-9);
      if (segmentMs >= 100) expect(fadeIn.at - 1).toBeGreaterThanOrEqual(MIN_RAMP - 1e-9);
    }
  });

  it('honours a shorter requested edge fade but never one below the minimum ramp or above 80 ms', async () => {
    const { rig, samples } = await setup(['maya-round-01', 'knocking', 'whisper']);
    samples.play('maya-round-01', { offsetMs: 100, durationMs: 800, edgeFadeMs: 60 });
    samples.play('knocking', { offsetMs: 100, durationMs: 800, edgeFadeMs: 10 });
    samples.play('whisper', { offsetMs: 100, durationMs: 800, edgeFadeMs: 500 });
    const fades = [1, 2, 3].map((i) => Math.round(((nodesOf(rig, 'gain')[i]?.gain as FakeParam).ramps[0]?.at ?? 0) * 1000 - 1000));
    expect(fades).toEqual([60, 50, 80]);
  });

  it('applies initialGain at the start instant (not a later tick), clamped, and never multiplied by another gain', async () => {
    const { rig, samples } = await setup(['maya-round-01', 'knocking']);
    samples.play('maya-round-01', { offsetMs: 100, durationMs: 800, gain: 0.2, initialGain: 0.1 });
    const lvl = levelOf(rig);
    expect(lvl.ramps[0]?.target).toBeCloseTo(0.1, 12); // The first ramp already goes to the clarity level.
    expect(lvl.ramps).toHaveLength(2); // Fade in and fade out only: no later correction.
    samples.play('knocking', { initialGain: 5 });
    expect((nodesOf(rig, 'gain')[2]?.gain as FakeParam).ramps.at(-1)?.target).toBe(MAX);
  });

  it('sets the clarity low-pass before the source starts, clamped to the clarity range', async () => {
    const { rig, samples } = await setup(['maya-round-01', 'knocking', 'whisper']);
    samples.play('maya-round-01', { initialLowpassHz: 2300, offsetMs: 100, durationMs: 800 });
    samples.play('knocking', { initialLowpassHz: 50 });
    samples.play('whisper', { initialLowpassHz: 100 }); // Supernatural: no filter at all.
    const lowpasses = nodesOf(rig, 'biquad').filter((f) => f.type === 'lowpass');
    expect(lowpasses.map((f) => (f.frequency as { value: number }).value)).toEqual([2300, AUDIO.voiceClarity.lowpassMinHz]);
    expect(nodesOf(rig, 'biquad').filter((f) => f.type === 'highpass').map((f) => (f.Q as { value: number }).value)).toEqual([
      AUDIO.radioFilter.q,
      AUDIO.radioFilter.q,
    ]);
    const { rig: other, samples: plain } = await setup(['maya-round-01']);
    plain.play('maya-round-01');
    expect((nodesOf(other, 'biquad')[1]?.frequency as { value: number }).value).toBe(AUDIO.radioFilter.lowpassHz);
  });

  it('a clarity ramp of 120 ms keeps the scheduled fade-out of a segment', async () => {
    const { rig, samples } = await setup(['maya-round-01']);
    const handle = samples.play('maya-round-01', { offsetMs: 100, durationMs: 800 });
    handle?.setGain(0.2, 120);
    const ramps = rounded(levelOf(rig).ramps);
    expect(ramps.slice(-2)).toEqual([
      { target: 0.2, at: 1.12 },
      { target: 0, at: 1.8 },
    ]);
  });

  it('a clarity change inside the fade-out is ignored, and a ramp never runs into the fade-out', async () => {
    const { rig, samples } = await setup(['maya-round-01']);
    const handle = samples.play('maya-round-01', { offsetMs: 100, durationMs: 800 });
    const before = levelOf(rig).ramps.length;
    handle?.setGain(0.2, 1000); // Would end after the fade-out starts: cut at 1.72.
    expect(rounded(levelOf(rig).ramps).slice(-2)).toEqual([
      { target: 0.2, at: 1.72 },
      { target: 0, at: 1.8 },
    ]);
    (rig.context as unknown as { currentTime: number }).currentTime = 1.75;
    const count = levelOf(rig).ramps.length;
    handle?.setGain(0.25, 120);
    expect(levelOf(rig).ramps.length).toBe(count);
    expect(count).toBeGreaterThan(before);
  });

  it('a full playback keeps the plain 120 ms ramp and no scheduled fade-out', async () => {
    const { rig, samples } = await setup(['maya-round-01']);
    const handle = samples.play('maya-round-01');
    handle?.setGain(0.2, 120);
    expect(rounded(levelOf(rig).ramps).at(-1)).toEqual({ target: 0.2, at: 1.12 });
  });

  it('a partial playback still frees its id after stop and fires onEnded once', async () => {
    const { rig, samples } = await setup(['maya-round-01']);
    let calls = 0;
    const handle = samples.play('maya-round-01', { offsetMs: 100, durationMs: 800, onEnded: () => (calls += 1) });
    handle?.stop(80);
    expect(samples.isPlaying('maya-round-01')).toBe(false);
    expect(samples.play('maya-round-01', { offsetMs: 300, durationMs: 600 })).not.toBeNull();
    expect(calls).toBe(1);
    expect(rig.sources).toHaveLength(2);
  });
});

describe('onEnded', () => {
  it('fires once on natural end', async () => {
    const { rig, samples } = await setup(['knocking']);
    let calls = 0;
    samples.play('knocking', { onEnded: () => (calls += 1) });
    (rig.sources[0]?.onended as () => void)();
    expect(calls).toBe(1);
    expect(samples.isPlaying('knocking')).toBe(false);
  });

  it('fires once when stopped before the end, even if stopped repeatedly', async () => {
    const { rig, samples } = await setup(['knocking']);
    let calls = 0;
    const h = samples.play('knocking', { onEnded: () => (calls += 1) });
    h?.stop(100);
    h?.stop(100);
    samples.stop('knocking', 0);
    expect(calls).toBe(1);
    expect(rig.sources[0]?.stopped).toBe(1);
  });

  it('does not fire on dispose', async () => {
    const { samples } = await setup(['knocking']);
    let calls = 0;
    samples.play('knocking', { onEnded: () => (calls += 1) });
    samples.dispose();
    expect(calls).toBe(0);
  });

  it('a throwing onEnded does not break the player', async () => {
    const { rig, samples } = await setup(['knocking']);
    samples.play('knocking', {
      onEnded: () => {
        throw new Error('boom');
      },
    });
    expect(() => (rig.sources[0]?.onended as () => void)()).not.toThrow();
  });
});

describe('Property 79: dispose leaves no active sample', () => {
  it('stops, disconnects, closes the context, and refuses later work', async () => {
    const { rig, samples } = await setup(['whisper', 'maya-round-01']);
    samples.play('whisper', { loop: true });
    samples.play('maya-round-01');
    samples.dispose();
    expect(samples.isPlaying('whisper')).toBe(false);
    expect(samples.isPlaying('maya-round-01')).toBe(false);
    expect(rig.nodes.every((n) => n.disconnected >= 1)).toBe(true);
    expect(rig.sources.every((s) => (s.stopped as number) >= 1)).toBe(true);
    expect(rig.closed.count).toBe(1);
    expect(samples.play('whisper')).toBeNull();
    samples.unlock();
    samples.preload(['knocking']);
    await flush();
    expect(samples.play('knocking')).toBeNull();
    expect(rig.sources).toHaveLength(2);
  });

  it('is idempotent', async () => {
    const { rig, samples } = await setup(['whisper']);
    samples.dispose();
    samples.dispose();
    expect(rig.closed.count).toBe(1);
  });

  it('unlock resumes the context', async () => {
    const { rig } = await setup([]);
    expect(rig.closed.resumed).toBeGreaterThanOrEqual(1);
  });
});
