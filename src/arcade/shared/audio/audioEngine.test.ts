import { describe, expect, it } from 'vitest';
import {
  createAudioEngine,
  type AudioContextLike,
  type AudioParamLike,
} from './audioEngine';
import { CUE_COLLECT, CUE_RECIPES, envelopePoints, fillNoise } from './cues';

interface ParamEvent {
  type: 'set' | 'ramp';
  value: number;
  time: number;
}

interface FakeParam extends AudioParamLike {
  events: ParamEvent[];
}

function fakeParam(initial = 0): FakeParam {
  const events: ParamEvent[] = [];
  const param: FakeParam = {
    value: initial,
    events,
    setValueAtTime(value, time) {
      events.push({ type: 'set', value, time });
      param.value = value;
    },
    linearRampToValueAtTime(value, time) {
      events.push({ type: 'ramp', value, time });
      param.value = value;
    },
    cancelScheduledValues() {},
  };
  return param;
}

interface FakeNode {
  kind: string;
  disconnected: boolean;
  started: boolean;
  stopped: boolean;
  gain?: FakeParam;
  [key: string]: unknown;
}

interface FakeContext extends AudioContextLike {
  nodes: FakeNode[];
  closeCalls: number;
  resumeTo: 'running' | 'suspended';
  state: string;
  currentTime: number;
}

function makeNode(ctx: FakeContext, kind: string, extra: Record<string, unknown> = {}): FakeNode {
  const node: FakeNode = {
    kind,
    disconnected: false,
    started: false,
    stopped: false,
    connect() {},
    disconnect() {
      node.disconnected = true;
    },
    start() {
      node.started = true;
    },
    stop() {
      node.stopped = true;
    },
    onended: null,
    ...extra,
  };
  ctx.nodes.push(node);
  return node;
}

function makeContext(resumeTo: 'running' | 'suspended' = 'running'): FakeContext {
  const ctx: FakeContext = {
    nodes: [] as FakeNode[],
    closeCalls: 0,
    resumeTo,
    state: 'suspended',
    currentTime: 1,
    sampleRate: 8000,
    destination: {},
    createGain: () => makeNode(ctx, 'gain', { gain: fakeParam(1) }),
    createOscillator: () =>
      makeNode(ctx, 'osc', { type: 'sine', frequency: fakeParam(), detune: fakeParam() }),
    createBufferSource: () => makeNode(ctx, 'buffer', { buffer: null, loop: false }),
    createBuffer: (_c: number, length: number) => {
      const data = new Float32Array(length);
      return { getChannelData: () => data };
    },
    createBiquadFilter: () => makeNode(ctx, 'filter', { type: '', frequency: fakeParam(), Q: fakeParam() }),
    createDynamicsCompressor: () =>
      makeNode(ctx, 'compressor', {
        threshold: fakeParam(),
        knee: fakeParam(),
        ratio: fakeParam(),
        attack: fakeParam(),
        release: fakeParam(),
      }),
    resume: () => {
      ctx.state = ctx.resumeTo;
      return Promise.resolve();
    },
    close: () => {
      ctx.closeCalls += 1;
      ctx.state = 'closed';
      return Promise.resolve();
    },
  } as unknown as FakeContext;
  return ctx;
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function runningEngine() {
  const ctx = makeContext();
  const engine = createAudioEngine({ createContext: () => ctx });
  engine.unlock();
  await flush();
  const master = ctx.nodes.find((n) => n.kind === 'gain')!;
  return { ctx, engine, master };
}

describe('audio engine availability', () => {
  it('goes unavailable and no-ops when no context exists', () => {
    const engine = createAudioEngine({ createContext: () => null });
    expect(engine.status()).toBe('idle');
    engine.unlock();
    expect(engine.status()).toBe('unavailable');
    const scope = engine.createScope();
    expect(scope.play(CUE_COLLECT)).toBeNull();
    expect(() => {
      engine.setVolume(0.5);
      engine.setMuted(true);
      scope.stopAll();
      scope.dispose();
      engine.dispose();
    }).not.toThrow();
    expect(engine.activeNodeCount()).toBe(0);
  });

  it('goes unavailable when the context constructor throws', () => {
    const engine = createAudioEngine({
      createContext: () => {
        throw new Error('blocked');
      },
    });
    expect(() => engine.unlock()).not.toThrow();
    expect(engine.status()).toBe('unavailable');
    expect(engine.createScope().play(CUE_COLLECT)).toBeNull();
  });

  it('creates no context before unlock', () => {
    let created = 0;
    const engine = createAudioEngine({
      createContext: () => {
        created += 1;
        return makeContext();
      },
    });
    engine.setVolume(0.4);
    engine.setMuted(false);
    expect(engine.createScope().play(CUE_COLLECT)).toBeNull();
    expect(engine.status()).toBe('idle');
    expect(created).toBe(0);
  });

  it('stays suspended after resume and retries on the next unlock', async () => {
    const ctx = makeContext('suspended');
    const engine = createAudioEngine({ createContext: () => ctx });
    engine.unlock();
    await flush();
    expect(engine.status()).toBe('suspended');
    expect(engine.createScope().play(CUE_COLLECT)).toBeNull();
    ctx.resumeTo = 'running';
    engine.unlock();
    await flush();
    expect(engine.status()).toBe('running');
    expect(engine.createScope().play(CUE_COLLECT)).not.toBeNull();
  });
});

describe('audio engine gain control', () => {
  it('ramps the master to 0 within 100 ms on mute and refuses new cues', async () => {
    const { ctx, engine, master } = await runningEngine();
    const scope = engine.createScope();
    expect(scope.play(CUE_COLLECT)).not.toBeNull();
    engine.setMuted(true);
    const last = master.gain!.events[master.gain!.events.length - 1];
    expect(last.type).toBe('ramp');
    expect(last.value).toBe(0);
    expect(last.time - ctx.currentTime).toBeLessThanOrEqual(0.1);
    const before = ctx.nodes.length;
    expect(scope.play(CUE_COLLECT)).toBeNull();
    expect(ctx.nodes.length).toBe(before);
    engine.setMuted(false);
    expect(scope.play(CUE_COLLECT)).not.toBeNull();
  });

  it('maps volume to volume * maxGain and never exceeds 0.3', async () => {
    const { engine, master } = await runningEngine();
    const lastRamp = () => {
      const ev = master.gain!.events.filter((e) => e.type === 'ramp');
      return ev[ev.length - 1].value;
    };
    engine.setVolume(0.5);
    expect(lastRamp()).toBeCloseTo(0.15, 10);
    engine.setVolume(1);
    expect(lastRamp()).toBeCloseTo(0.3, 10);
    engine.setVolume(7);
    expect(lastRamp()).toBeLessThanOrEqual(0.3);
    for (const e of master.gain!.events) expect(e.value).toBeLessThanOrEqual(0.3);
  });

  it('never ramps a gain faster than the minimum ramp', async () => {
    const { ctx, engine, master } = await runningEngine();
    engine.setVolume(0.2);
    engine.setMuted(true);
    engine.setMuted(false);
    const handle = engine.createScope().play(CUE_COLLECT);
    handle?.stop();
    for (const node of ctx.nodes) {
      if (node.kind !== 'gain') continue;
      const events = node.gain!.events;
      for (let i = 1; i < events.length; i += 1) {
        if (events[i].type === 'ramp' && events[i - 1].type === 'set') {
          expect(events[i].time - events[i - 1].time).toBeGreaterThanOrEqual(0.05 - 1e-9);
        }
      }
    }
    expect(master.gain!.events.some((e) => e.type === 'ramp')).toBe(true);
  });
});

describe('cue recipes', () => {
  it('start and end at 0 and never exceed 1', () => {
    for (const recipe of Object.values(CUE_RECIPES)) {
      for (const layer of recipe.layers) {
        const pts = envelopePoints(layer);
        expect(pts[0].value).toBe(0);
        expect(pts[pts.length - 1].value).toBe(0);
        for (const p of pts) expect(p.value).toBeLessThanOrEqual(1);
        expect(layer.attackMs).toBeGreaterThanOrEqual(50);
        expect(layer.releaseMs).toBeGreaterThanOrEqual(50);
        expect(layer.startMs + layer.durationMs).toBeLessThanOrEqual(recipe.durationMs);
      }
    }
  });

  it('builds gain envelopes that start and end at 0', async () => {
    const { ctx, engine } = await runningEngine();
    const scope = engine.createScope();
    for (const recipe of Object.values(CUE_RECIPES)) {
      const from = ctx.nodes.length;
      expect(scope.play(recipe)).not.toBeNull();
      // Envelope gains carry four scheduled events; scope and cue gains carry one.
      const envelopes = ctx.nodes
        .slice(from)
        .filter((n) => n.kind === 'gain' && n.gain!.events.length === 4);
      expect(envelopes.length).toBe(recipe.layers.length);
      for (const env of envelopes) {
        const ev = env.gain!.events;
        expect(ev[0].value).toBe(0);
        expect(ev[ev.length - 1].value).toBe(0);
      }
    }
  });

  it('keeps the interference cue brief and quiet, and noise deterministic', () => {
    const cue = CUE_RECIPES.interference;
    expect(cue.durationMs).toBeGreaterThanOrEqual(250);
    expect(cue.durationMs).toBeLessThanOrEqual(400);
    for (const layer of cue.layers) expect(layer.peak).toBeLessThanOrEqual(0.15);
    const a = new Float32Array(64);
    const b = new Float32Array(64);
    fillNoise(a, 99);
    fillNoise(b, 99);
    expect(Array.from(a)).toEqual(Array.from(b));
  });
});

describe('audio engine disposal', () => {
  it('leaves zero active nodes after scope dispose and releases sources', async () => {
    const { ctx, engine } = await runningEngine();
    const scope = engine.createScope();
    scope.play(CUE_RECIPES.distortion);
    expect(engine.activeNodeCount()).toBeGreaterThan(0);
    scope.dispose();
    expect(engine.activeNodeCount()).toBe(0);
    const sources = ctx.nodes.filter((n) => n.kind === 'osc' || n.kind === 'buffer');
    expect(sources.length).toBeGreaterThan(0);
    for (const s of sources) {
      expect(s.stopped).toBe(true);
      expect(s.disconnected).toBe(true);
    }
    expect(scope.play(CUE_COLLECT)).toBeNull();
  });

  it('stops, disconnects and closes on engine dispose, idempotently', async () => {
    const { ctx, engine, master } = await runningEngine();
    engine.createScope().play(CUE_RECIPES.static);
    engine.createScope().play(CUE_RECIPES.warning);
    expect(engine.activeNodeCount()).toBeGreaterThan(0);
    engine.dispose();
    expect(engine.activeNodeCount()).toBe(0);
    expect(master.disconnected).toBe(true);
    expect(ctx.closeCalls).toBe(1);
    for (const n of ctx.nodes) {
      if (n.kind === 'osc' || n.kind === 'buffer') expect(n.stopped).toBe(true);
    }
    expect(() => engine.dispose()).not.toThrow();
    expect(ctx.closeCalls).toBe(1);
    expect(engine.createScope().play(CUE_COLLECT)).toBeNull();
  });
});
