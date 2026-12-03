/**
 * LAST EXIT (UNKNOWN OPPONENT) optional recorded samples.
 *
 * Recovered from the original Batch 08-B.1 sample layer (commit 341474b, task 4.34) and adapted for Block 09-A:
 * - The development-only gate is replaced by the explicit local manifest (`uoAudioManifest.ts`). Only enabled
 *   entries are requested; a disabled entry never causes a request.
 * - Files are served from the shared root `<BASE_URL>arcade-audio-local/` (`shared/audio/localAudioManifest.ts`).
 * - The procedural cue stays the fallback of every sample, and a sample replaces its procedural cue only when it
 *   actually starts, so the two versions never play together.
 * Every failure (disabled, missing file, failed fetch or decode, throwing node) returns `null` from `play`.
 *
 * Why a separate context: the shared `AudioEngine` exposes no context, destination, or master node (only scopes
 * that play `CueRecipe` data, with no buffer support), and its contracts must not change. This module therefore owns
 * ONE AudioContext-like object (created by the controller inside the start gesture) and one master gain.
 * Volume and mute are mirrored with `setMaster(volume, muted)`, which the controller calls from the same settings
 * the panel feeds into the engine. Each sample level is capped by the shared `maxGain`.
 *
 * Two output profiles (original):
 * - speaker (arcade cabinet): source -> high-pass -> low-pass -> optional mild waveshaper -> mono downmix
 *   -> centred StereoPanner -> level -> master.
 * - supernatural: source -> StereoPanner (restrained pan) -> level -> master. No speaker filter.
 *
 * Safety: one generation token (bumped by `dispose`) discards stale async loads, at most one active instance per
 * looping id, a debounce per one-shot id, and `dispose` stops and disconnects every node. No timers, no storage,
 * no randomness.
 *
 * Part 2: `createUoSampleDirector` maps state diffs of the run to sample triggers (deterministic, tick driven).
 */

import { defaultCreateContext } from '../../shared/audio/audioEngine';
import type {
  AudioBufferLike,
  AudioNodeLike,
  AudioParamLike,
  BiquadFilterNodeLike,
  BufferSourceNodeLike,
  GainNodeLike,
} from '../../shared/audio/audioEngine';
import { ARCADE_AUDIO_ROOT, buildLocalAudioUrl, isLocalRelativeFile } from '../../shared/audio/localAudioManifest';
import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import type { SharedLimits } from '../../shared/limits';
import type { UoCaption, UoRecipeId } from './audioCues';
import { CAPTION_FOOTSTEPS, CAPTION_HEARTBEAT, CAPTION_WHISPERS } from './audioCues';
import { DEFAULT_UNKNOWN_OPPONENT_CONFIG } from './config';
import type { EnemyPhase, UnknownOpponentConfig, UnknownOpponentState } from './config';
import { isRevealActive } from './engine';
import { UO_PRESENTATION_CONFIG } from './presentationConfig';
import type { UoAudioSamplesConfig } from './presentationConfig';
import { UO_AUDIO_MANIFEST } from './uoAudioManifest';
import type { UoSampleId, UoSampleSpec } from './uoAudioManifest';

export type { UoSampleId } from './uoAudioManifest';

/* ---------- Minimal structural types (no DOM dependency) ---------- */

export interface WaveShaperNodeLike extends AudioNodeLike {
  curve: Float32Array | null;
  oversample: string;
}

export interface StereoPannerNodeLike extends AudioNodeLike {
  readonly pan: AudioParamLike;
}

/** The part of a browser audio context this module uses. */
export interface UoSampleContext {
  readonly currentTime: number;
  readonly destination: unknown;
  createGain(): GainNodeLike;
  createBufferSource(): BufferSourceNodeLike;
  createBiquadFilter(): BiquadFilterNodeLike;
  createWaveShaper(): WaveShaperNodeLike;
  createStereoPanner(): StereoPannerNodeLike;
  decodeAudioData(data: ArrayBuffer): Promise<AudioBufferLike | null | undefined>;
  resume?(): Promise<void>;
  close?(): Promise<void>;
}

export interface UoFetchResponse {
  readonly ok: boolean;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type UoFetch = (url: string) => Promise<UoFetchResponse>;

/** Creates a context-like object. Browser only (lazy). Returns null when none exists. */
export function defaultSampleContext(): UoSampleContext | null {
  return defaultCreateContext() as unknown as UoSampleContext | null;
}

/** Reads the global fetch lazily. Returns null when none exists. */
export function defaultSampleFetch(): UoFetch | null {
  const candidate = (globalThis as unknown as { fetch?: unknown }).fetch;
  if (typeof candidate !== 'function') return null;
  const call = candidate as (url: string) => Promise<UoFetchResponse>;
  return (url) => call.call(globalThis, url);
}

/* ---------- Sample manager ---------- */

export type UoSampleProfile = 'speaker' | 'supernatural';

export interface UoSamplePlayOptions {
  profile: UoSampleProfile;
  /** Phase whose speaker band is used (speaker profile only). Default `stranger`. */
  phase?: EnemyPhase;
  /** Stereo position -1..1 (supernatural only). Clamped to the configured `maxPan`. */
  pan?: number;
  loop?: boolean;
  /** Multiplier 0..1 of the sample gain. Default 1. */
  gain?: number;
}

export interface UoSampleHandle {
  readonly id: UoSampleId;
  /** Fades out (ramped) and releases the nodes. Safe to call repeatedly. */
  stop(): void;
}

export interface UoSamples {
  /** True when samples may play at all (enabled, not disposed, a context exists). */
  readonly available: boolean;
  /** Resumes the context. Call it inside the start gesture. */
  unlock(): void;
  /** Starts loading the ids that are not loaded yet (lazy, idempotent). Disabled ids are never requested. */
  preload(ids: readonly UoSampleId[]): void;
  /** True when the id is decoded and ready to play. */
  isReady(id: UoSampleId): boolean;
  /** Returns null when the sample is unavailable (disabled, not loaded, failed, debounced one-shot). */
  play(id: UoSampleId, options: UoSamplePlayOptions): UoSampleHandle | null;
  /** Ramps the level of the active loop of `id` to `gain` (0..1 multiplier). */
  setLoopGain(id: UoSampleId, gain: number, rampMs?: number): void;
  /** Mirrors the shared volume (0..1) and mute. */
  setMaster(volume: number, muted: boolean): void;
  stop(id: UoSampleId): void;
  stopAll(): void;
  /** Idempotent. Stops and disconnects everything, invalidates pending loads, and closes an owned context. */
  dispose(): void;
}

export interface UoSamplesOptions {
  context: UoSampleContext | null;
  /** Injectable fetch. `null` or `undefined` makes every load fail (all `play` calls return null). */
  fetch?: UoFetch | null | undefined;
  enabled: boolean;
  /** Site base URL. Default `import.meta.env.BASE_URL`. */
  baseUrl?: string;
  /** Recording table (paths, enabled flags, gains). Default `UO_AUDIO_MANIFEST`. */
  manifest?: Readonly<Record<UoSampleId, UoSampleSpec>>;
  config?: Readonly<UoAudioSamplesConfig>;
  limits?: Readonly<SharedLimits>;
  /** Node that receives the master gain. Default: `context.destination`. */
  output?: unknown;
  /** Minimum ms between two starts of the same one-shot id. Default 250. */
  oneShotDebounceMs?: number;
  /** Clock in ms for the debounce. Default: the context time. */
  now?: () => number;
  /** Close the context on dispose (the controller owns the context it creates). Default false. */
  closeContextOnDispose?: boolean;
}

interface Instance {
  readonly id: UoSampleId;
  readonly loop: boolean;
  readonly source: BufferSourceNodeLike;
  readonly level: GainNodeLike;
  readonly nodes: AudioNodeLike[];
  readonly base: number;
  released: boolean;
  /** The one handle of this instance (a duplicate loop request gets the same object). */
  handle: UoSampleHandle | null;
}

function safe(fn: () => void): void {
  try {
    fn();
  } catch {
    // Audio never blocks gameplay.
  }
}

function clamp(value: number, min: number, max: number): number {
  if (typeof value !== 'number' || Number.isNaN(value)) return min;
  return value < min ? min : value > max ? max : value;
}

/** The request URL of a recording, or null when it is disabled or its path is not local. No request is made. */
export function uoSampleUrl(
  id: UoSampleId,
  manifest: Readonly<Record<UoSampleId, UoSampleSpec>> = UO_AUDIO_MANIFEST,
  baseUrl: string = import.meta.env.BASE_URL,
): string | null {
  const entry = manifest[id];
  if (entry === undefined || entry.enabled !== true || !isLocalRelativeFile(entry.file)) return null;
  return buildLocalAudioUrl(baseUrl, ARCADE_AUDIO_ROOT, entry.file);
}

/** Mild tanh waveshaper curve. Pure and deterministic. */
export function saturationCurve(amount: number, points = 256): Float32Array {
  const drive = 1 + clamp(amount, 0, 0.5) * 6;
  const norm = Math.tanh(drive);
  const curve = new Float32Array(points);
  for (let i = 0; i < points; i += 1) {
    const x = (i / (points - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * drive) / norm;
  }
  return curve;
}

export function createUoSamples(options: UoSamplesOptions): UoSamples {
  const config = options.config ?? UO_PRESENTATION_CONFIG.audioSamples;
  const manifest = options.manifest ?? UO_AUDIO_MANIFEST;
  const limits = options.limits ?? DEFAULT_SHARED_LIMITS;
  const baseUrl = options.baseUrl ?? import.meta.env.BASE_URL;
  const fetchFn = options.fetch ?? null;
  const debounceMs = options.oneShotDebounceMs ?? 250;
  const ctx = options.enabled === true ? options.context : null;
  let disposed = false;
  let generation = 0;
  let master: GainNodeLike | null = null;
  let curve: Float32Array | null = null;

  const buffers = new Map<UoSampleId, AudioBufferLike>();
  const pending = new Set<UoSampleId>();
  const failed = new Set<UoSampleId>();
  const active = new Set<Instance>();
  const loops = new Map<UoSampleId, Instance>();
  const lastOneShot = new Map<UoSampleId, number>();

  if (ctx !== null) {
    try {
      const m = ctx.createGain();
      m.gain.setValueAtTime(1, ctx.currentTime);
      m.connect(options.output ?? ctx.destination);
      master = m;
    } catch {
      master = null;
    }
  }

  const now = (): number => {
    if (options.now !== undefined) return options.now();
    return ctx === null ? 0 : ctx.currentTime * 1000;
  };
  const usable = (): boolean => !disposed && ctx !== null && master !== null;
  const rampSec = (ms: number): number => Math.max(ms, limits.minRampMs) / 1000;

  function levelFor(id: UoSampleId, multiplier: number): number {
    const gain = manifest[id]?.gain ?? 0;
    return Math.min(limits.maxGain, Math.max(0, gain * clamp(multiplier, 0, 1)));
  }

  function rampTo(param: AudioParamLike, target: number, ms: number): void {
    if (ctx === null) return;
    const t = ctx.currentTime;
    safe(() => param.cancelScheduledValues(t));
    param.setValueAtTime(param.value, t);
    param.linearRampToValueAtTime(target, t + rampSec(ms));
  }

  function release(inst: Instance): void {
    if (inst.released) return;
    inst.released = true;
    active.delete(inst);
    if (loops.get(inst.id) === inst) loops.delete(inst.id);
    safe(() => {
      inst.source.onended = null;
    });
    for (const node of inst.nodes) safe(() => node.disconnect());
  }

  function fadeOut(inst: Instance, ms: number): void {
    if (inst.released) return;
    if (loops.get(inst.id) === inst) loops.delete(inst.id);
    const current = ctx;
    if (current === null) {
      release(inst);
      return;
    }
    safe(() => {
      rampTo(inst.level.gain, 0, ms);
      inst.source.stop(current.currentTime + rampSec(ms));
    });
  }

  function load(id: UoSampleId): void {
    // A disabled (or unsafe) entry is never requested.
    const url = uoSampleUrl(id, manifest, baseUrl);
    if (!usable() || fetchFn === null || ctx === null || url === null) {
      failed.add(id);
      return;
    }
    const context = ctx;
    const token = generation;
    const stale = (): boolean => disposed || token !== generation;
    pending.add(id);
    void (async () => {
      try {
        const response = await fetchFn(url);
        if (stale()) return;
        if (!response.ok) throw new Error('sample not found');
        const data = await response.arrayBuffer();
        if (stale()) return;
        const decoded = await context.decodeAudioData(data);
        if (stale()) return;
        if (decoded === null || decoded === undefined) throw new Error('sample not decoded');
        buffers.set(id, decoded);
      } catch {
        if (!stale()) failed.add(id);
      } finally {
        if (!stale()) pending.delete(id);
      }
    })();
  }

  function buildChain(
    context: UoSampleContext,
    source: BufferSourceNodeLike,
    level: GainNodeLike,
    nodes: AudioNodeLike[],
    opts: UoSamplePlayOptions,
  ): void {
    let tail: AudioNodeLike = source;
    const append = (node: AudioNodeLike): void => {
      nodes.push(node);
      tail.connect(node);
      tail = node;
    };
    if (opts.profile === 'speaker') {
      const band = config.speaker.phases[opts.phase ?? 'stranger'];
      const hp = context.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = band.highpassHz;
      append(hp);
      const lp = context.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = band.lowpassHz;
      append(lp);
      if (config.speaker.saturation > 0) {
        const shaper = context.createWaveShaper();
        if (curve === null) curve = saturationCurve(config.speaker.saturation);
        shaper.curve = curve;
        shaper.oversample = '2x';
        append(shaper);
      }
      if (config.speaker.stereoWidth <= 0) {
        // Mono downmix (a small cabinet speaker), then re-centred below.
        const mono = context.createGain();
        const props = mono as unknown as { channelCount?: number; channelCountMode?: string };
        props.channelCount = 1;
        props.channelCountMode = 'explicit';
        append(mono);
      }
      const panner = context.createStereoPanner();
      panner.pan.value = 0;
      append(panner);
    } else {
      const panner = context.createStereoPanner();
      panner.pan.value = clamp(opts.pan ?? 0, -config.supernatural.maxPan, config.supernatural.maxPan);
      append(panner);
    }
    append(level);
  }

  function play(id: UoSampleId, opts: UoSamplePlayOptions): UoSampleHandle | null {
    try {
      if (!usable() || ctx === null || master === null) return null;
      if (manifest[id]?.enabled !== true) return null;
      const buffer = buffers.get(id);
      if (buffer === undefined) {
        preload([id]);
        return null;
      }
      const loop = opts.loop === true;
      if (loop) {
        const existing = loops.get(id);
        if (existing !== undefined && !existing.released) return handleOf(existing);
      } else {
        const t = now();
        const last = lastOneShot.get(id);
        if (last !== undefined && t - last < debounceMs) return null;
        lastOneShot.set(id, t);
      }
      const context = ctx;
      const source = context.createBufferSource();
      const level = context.createGain();
      const nodes: AudioNodeLike[] = [source];
      const base = levelFor(id, opts.gain ?? 1);
      const inst: Instance = { id, loop, source, level, nodes, base, released: false, handle: null };
      active.add(inst);
      if (loop) loops.set(id, inst);
      try {
        source.buffer = buffer;
        source.loop = loop;
        level.gain.setValueAtTime(0, context.currentTime);
        level.gain.linearRampToValueAtTime(base, context.currentTime + rampSec(0));
        buildChain(context, source, level, nodes, opts);
        level.connect(master);
        source.onended = () => release(inst);
        source.start(context.currentTime);
      } catch {
        safe(() => source.stop());
        release(inst);
        return null;
      }
      return handleOf(inst);
    } catch {
      return null;
    }
  }

  function handleOf(inst: Instance): UoSampleHandle {
    if (inst.handle === null) inst.handle = { id: inst.id, stop: () => fadeOut(inst, 0) };
    return inst.handle;
  }

  function preload(ids: readonly UoSampleId[]): void {
    try {
      if (!usable()) return;
      for (const id of ids) {
        if (buffers.has(id) || pending.has(id) || failed.has(id)) continue;
        load(id);
      }
    } catch {
      // Never throws.
    }
  }

  return {
    get available() {
      return usable();
    },
    unlock() {
      const current = ctx;
      if (current === null || disposed || current.resume === undefined) return;
      safe(() => {
        void current.resume?.().catch(() => undefined);
      });
    },
    preload,
    isReady: (id) => buffers.has(id) && !disposed && manifest[id]?.enabled === true,
    play,
    setLoopGain(id, gain, rampMs = 300) {
      const inst = loops.get(id);
      if (inst === undefined || inst.released || disposed) return;
      safe(() => rampTo(inst.level.gain, levelFor(id, gain), rampMs));
    },
    setMaster(volume, muted) {
      const m = master;
      if (m === null || disposed) return;
      safe(() => rampTo(m.gain, muted === true ? 0 : clamp(volume, 0, 1), 0));
    },
    stop(id) {
      for (const inst of [...active]) if (inst.id === id) fadeOut(inst, 0);
    },
    stopAll() {
      for (const inst of [...active]) fadeOut(inst, 0);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      generation += 1;
      for (const inst of [...active]) {
        safe(() => {
          inst.source.onended = null;
          inst.source.stop();
        });
        release(inst);
      }
      const m = master;
      master = null;
      if (m !== null) safe(() => m.disconnect());
      buffers.clear();
      pending.clear();
      lastOneShot.clear();
      const current = ctx;
      if (options.closeContextOnDispose === true && current !== null) {
        safe(() => {
          void current.close?.().catch(() => undefined);
        });
      }
    },
  };
}

/* ---------- Director: state diffs -> sample triggers ---------- */

/** Samples to preload while a phase is current (lazy, only what the next steps need). */
export const UO_PRELOAD_BY_PHASE: Readonly<Record<EnemyPhase, readonly UoSampleId[]>> = Object.freeze({
  stranger: Object.freeze(['crt-glitch', 'dark-drone', 'whisper', 'footsteps'] as UoSampleId[]),
  anomaly: Object.freeze(['dark-drone', 'whisper', 'footsteps', 'entity-breathing', 'horror-stinger'] as UoSampleId[]),
  entity: Object.freeze(['dark-drone', 'entity-breathing', 'heartbeat', 'horror-stinger'] as UoSampleId[]),
  reflection: Object.freeze(['heartbeat', 'horror-stinger'] as UoSampleId[]),
});

/** Ramp of loop level changes, in ms. */
const LOOP_RAMP_MS = 400;

export interface UoSampleDirectorOptions {
  samples: UoSamples;
  config?: Readonly<UoAudioSamplesConfig>;
  game?: Pick<UnknownOpponentConfig, 'tickRate' | 'revealTicks'>;
  /** Called with a caption when a sample actually started. */
  onCaption?: (caption: UoCaption) => void;
  /** Called when a sample that replaced a procedural cue could not play, so the cue still sounds. */
  fallbackCue?: (recipe: UoRecipeId) => void;
}

export interface UoSampleDirector {
  /**
   * Call for every engine tick (`before` -> `after`). Fires the one-off triggers and the Anomaly ambient samples.
   * Returns the procedural recipes that a sample replaced for this tick, so the caller skips them.
   */
  onTick(before: Readonly<UnknownOpponentState>, after: Readonly<UnknownOpponentState>): readonly UoRecipeId[];
  /** Call once per frame: preloads, and starts, retunes, or stops the loops of the current state. */
  sync(state: Readonly<UnknownOpponentState>): void;
  pause(): void;
  resume(): void;
  /** Forgets every fired trigger (a new run). A retry normally creates a new director instead. */
  reset(): void;
  dispose(): void;
}

export function createUoSampleDirector(options: UoSampleDirectorOptions): UoSampleDirector {
  const samples = options.samples;
  const cfg = options.config ?? UO_PRESENTATION_CONFIG.audioSamples;
  const game = options.game ?? DEFAULT_UNKNOWN_OPPONENT_CONFIG;
  const tickMs = 1000 / game.tickRate;
  const maxPan = cfg.supernatural.maxPan;
  let fired = new Set<string>();
  let paused = false;
  let disposed = false;
  let ambientMs = 0;
  let ambientCount = 0;
  let lastLoopGain = new Map<UoSampleId, number>();
  /**
   * Block 09-A: the procedural reveal drone is suppressed only when the heartbeat recording is decoded at the
   * start of the reveal. Otherwise the drone plays at its original time and no late fallback is added.
   */
  let revealDroneSuppressed = false;

  const caption = (c: UoCaption): void => {
    try {
      options.onCaption?.(c);
    } catch {
      // Captions never block audio.
    }
  };

  const once = (key: string): boolean => {
    if (fired.has(key)) return false;
    fired.add(key);
    return true;
  };

  function stopLoops(): void {
    samples.stop('dark-drone');
    samples.stop('entity-breathing');
    lastLoopGain = new Map();
  }

  function desiredLoops(state: Readonly<UnknownOpponentState>): Map<UoSampleId, number> {
    const want = new Map<UoSampleId, number>();
    if (state.session !== 'playing' || isRevealActive(state)) return want;
    const drone = cfg.droneGain[state.enemyPhase];
    if (drone > 0) want.set('dark-drone', drone);
    if (state.enemyPhase === 'entity') want.set('entity-breathing', 1);
    return want;
  }

  function ambient(after: Readonly<UnknownOpponentState>): void {
    if (after.session !== 'playing' || after.enemyPhase !== 'anomaly' || after.transition !== null) return;
    ambientMs += tickMs;
    if (ambientMs + 1e-6 < cfg.triggers.anomalyAmbientIntervalMs) return;
    ambientMs -= cfg.triggers.anomalyAmbientIntervalMs;
    const n = ambientCount;
    ambientCount += 1;
    const whisper = n % 2 === 0;
    // Deterministic side: left, right, right, left, ...
    const side = (n + Math.floor(n / 2)) % 2 === 0 ? -1 : 1;
    const handle = samples.play(whisper ? 'whisper' : 'footsteps', { profile: 'supernatural', pan: side * maxPan });
    if (handle !== null) caption(whisper ? CAPTION_WHISPERS : CAPTION_FOOTSTEPS);
  }

  function revealTimeline(after: Readonly<UnknownOpponentState>): void {
    const r = cfg.reveal;
    const elapsedTicks = after.reveal.complete ? game.revealTicks : Math.max(0, game.revealTicks - after.reveal.remaining);
    const elapsedMs = elapsedTicks * tickMs;
    // Heartbeat: from heartbeatAtMs, every heartbeatRepeatMs, strictly before heartbeatUntilMs.
    if (elapsedMs + 1e-6 >= r.heartbeatAtMs) {
      let index = Math.floor((elapsedMs + 1e-6 - r.heartbeatAtMs) / r.heartbeatRepeatMs);
      const lastIndex = Math.ceil((r.heartbeatUntilMs - r.heartbeatAtMs) / r.heartbeatRepeatMs) - 1;
      index = Math.min(index, lastIndex);
      if (index >= 0 && once(`beat:${index}`)) {
        const handle = samples.play('heartbeat', { profile: 'supernatural', pan: 0 });
        if (handle !== null) {
          if (index === 0) caption(CAPTION_HEARTBEAT);
        } else if (index === 0 && revealDroneSuppressed && once('beat-fallback')) {
          // The drone was skipped for this heartbeat, which could not start after all: play the drone now.
          try {
            options.fallbackCue?.('revealDrone');
          } catch {
            // Fallback never blocks audio.
          }
        }
      }
    }
    if (r.stinger && elapsedMs + 1e-6 >= r.stingerAtMs && once('reveal-stinger')) {
      samples.play('horror-stinger', { profile: 'supernatural', pan: 0, gain: 0.8 });
    }
  }

  return {
    onTick(before, after) {
      const suppress: UoRecipeId[] = [];
      if (disposed || paused || !samples.available) return suppress;
      try {
        if (after.session !== 'playing') return suppress;
        const transitionStarted = before.transition === null && after.transition !== null;
        if (transitionStarted && after.enemyPhase === 'stranger' && cfg.triggers.transformCrtGlitch && once('crt')) {
          if (samples.play('crt-glitch', { profile: 'speaker', phase: after.enemyPhase }) !== null) suppress.push('phaseSting');
        }
        if (transitionStarted && after.enemyPhase === 'anomaly' && cfg.triggers.entityTransformStinger && once('entity-stinger')) {
          if (samples.play('horror-stinger', { profile: 'supernatural', pan: 0 }) !== null) suppress.push('phaseSting');
        }
        if (!before.reveal.started && after.reveal.started && samples.isReady('heartbeat')) {
          revealDroneSuppressed = true;
          suppress.push('revealDrone');
        }
        // Runs while the Reveal_Event is active, and once on the tick it completes.
        if (after.reveal.started && !(before.reveal.complete && after.reveal.complete)) revealTimeline(after);
        ambient(after);
      } catch {
        // Presentation never affects gameplay.
      }
      return suppress;
    },

    sync(state) {
      if (disposed || paused || !samples.available) return;
      try {
        samples.preload(UO_PRELOAD_BY_PHASE[state.enemyPhase]);
        const want = desiredLoops(state);
        for (const id of ['dark-drone', 'entity-breathing'] as const) {
          const gain = want.get(id);
          if (gain === undefined) {
            if (lastLoopGain.has(id)) samples.stop(id);
            lastLoopGain.delete(id);
            continue;
          }
          if (!lastLoopGain.has(id)) {
            const handle = samples.play(id, { profile: 'supernatural', loop: true, gain, pan: 0 });
            if (handle !== null) lastLoopGain.set(id, gain);
          } else if (lastLoopGain.get(id) !== gain) {
            samples.setLoopGain(id, gain, LOOP_RAMP_MS);
            lastLoopGain.set(id, gain);
          }
        }
      } catch {
        // Presentation never affects gameplay.
      }
    },

    pause() {
      if (disposed) return;
      paused = true;
      samples.stopAll();
      lastLoopGain = new Map();
    },

    resume() {
      if (disposed) return;
      paused = false;
    },

    reset() {
      fired = new Set();
      ambientMs = 0;
      ambientCount = 0;
      revealDroneSuppressed = false;
      stopLoops();
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      samples.stopAll();
      fired = new Set();
      lastLoopGain = new Map();
    },
  };
}
