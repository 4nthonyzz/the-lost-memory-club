/**
 * Minimal Web Audio wrapper shared by the arcade games.
 *
 * - The AudioContext is created lazily, only inside unlock() (a user gesture), through an
 *   injected factory. Nothing here touches the browser at import time.
 * - Graph: cue sources -> cue gain -> scope gain -> master gain -> compressor -> destination.
 * - Effective master gain = volume * maxGain (never above 0.3). Every gain change is a ramp of at
 *   least `minRampMs`. Mute ramps the master to 0 (50 ms with the default limits).
 * - Every method catches errors, never throws, never logs. A missing or failing context puts
 *   the engine in `unavailable` (no-op) mode; gameplay never depends on audio.
 */

import { DEFAULT_SHARED_LIMITS, type SharedLimits } from '../limits';
import { buildCue, type CueRecipe } from './cues';

/** Hard ceiling for the master gain regardless of the configured limits. */
export const HARD_MAX_GAIN = 0.3;

/* ---------- Minimal structural types (no DOM dependency) ---------- */

export interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
  cancelScheduledValues(time: number): unknown;
}

export interface AudioNodeLike {
  connect(destination: unknown): unknown;
  disconnect(): unknown;
}

export interface GainNodeLike extends AudioNodeLike {
  readonly gain: AudioParamLike;
}

export interface SourceNodeLike extends AudioNodeLike {
  start(when?: number): unknown;
  stop(when?: number): unknown;
  onended: ((event?: unknown) => unknown) | null;
}

export interface OscillatorNodeLike extends SourceNodeLike {
  type: string;
  readonly frequency: AudioParamLike;
  readonly detune?: AudioParamLike;
}

export interface BufferSourceNodeLike extends SourceNodeLike {
  buffer: unknown;
  loop: boolean;
}

export interface BiquadFilterNodeLike extends AudioNodeLike {
  type: string;
  readonly frequency: AudioParamLike;
  readonly Q: AudioParamLike;
}

export interface DynamicsCompressorNodeLike extends AudioNodeLike {
  readonly threshold: AudioParamLike;
  readonly knee: AudioParamLike;
  readonly ratio: AudioParamLike;
  readonly attack: AudioParamLike;
  readonly release: AudioParamLike;
}

export interface AudioBufferLike {
  getChannelData(channel: number): Float32Array;
}

export interface AudioContextLike {
  readonly currentTime: number;
  readonly sampleRate: number;
  readonly state: string;
  readonly destination: unknown;
  createGain(): GainNodeLike;
  createOscillator(): OscillatorNodeLike;
  createBufferSource(): BufferSourceNodeLike;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBufferLike;
  createBiquadFilter(): BiquadFilterNodeLike;
  createDynamicsCompressor(): DynamicsCompressorNodeLike;
  resume(): Promise<void>;
  close(): Promise<void>;
}

/* ---------- Public API ---------- */

export type AudioStatus = 'idle' | 'running' | 'suspended' | 'unavailable';

export interface CueHandle {
  /** Fades the cue out (ramped) and releases its nodes. Safe to call repeatedly. */
  stop(): void;
}

export interface PlayOptions {
  /** Extra level for this cue, 0..1 (default 1). Never raises the master ceiling. */
  gain?: number;
}

export interface AudioScope {
  /** Returns null when audio is unavailable, idle, suspended or muted, or on any error. */
  play(recipe: CueRecipe, options?: PlayOptions): CueHandle | null;
  stopAll(): void;
  dispose(): void;
}

export interface AudioEngine {
  status(): AudioStatus;
  /** Call inside a user gesture. Creates or resumes the context; retry-safe. */
  unlock(): void;
  /** 0..1 */
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;
  createScope(): AudioScope;
  /** Number of cue nodes (sources, filters, gains) currently alive in scopes. For tests. */
  activeNodeCount(): number;
  /** Notifies when the status may have changed. Returns an unsubscribe function. */
  onStatusChange(listener: () => void): () => void;
  /** Idempotent. Stops sources, disconnects, closes the context. A later unlock() starts afresh. */
  dispose(): void;
}

export interface AudioEngineOptions {
  /** Returns a context, or null. Defaults to the browser AudioContext, read lazily. */
  createContext?: () => AudioContextLike | null;
  limits?: SharedLimits;
}

/** Reads the browser AudioContext constructor at call time only. */
export function defaultCreateContext(): AudioContextLike | null {
  const g = globalThis as unknown as Record<string, unknown>;
  const Ctor = (g.AudioContext ?? g.webkitAudioContext) as
    | (new () => AudioContextLike)
    | undefined;
  return typeof Ctor === 'function' ? new Ctor() : null;
}

function clamp01(value: number): number {
  if (typeof value !== 'number' || Number.isNaN(value)) return 0;
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}

function safe(fn: () => void): void {
  try {
    fn();
  } catch {
    // Audio never blocks gameplay.
  }
}

interface Entry {
  nodes: AudioNodeLike[];
  sources: SourceNodeLike[];
  gain: GainNodeLike;
  endTime: number;
  released: boolean;
  pendingSources: number;
}

export function createAudioEngine(options: AudioEngineOptions = {}): AudioEngine {
  const limits = options.limits ?? DEFAULT_SHARED_LIMITS;
  const factory = options.createContext ?? defaultCreateContext;
  const maxGain = Math.max(0, Math.min(limits.maxGain, HARD_MAX_GAIN));
  const rampSec = Math.max(0, limits.minRampMs) / 1000;

  let ctx: AudioContextLike | null = null;
  let master: GainNodeLike | null = null;
  let compressor: DynamicsCompressorNodeLike | null = null;
  let unavailable = false;
  let volume = 1;
  let muted = false;
  const scopes = new Set<ScopeImpl>();
  const listeners = new Set<() => void>();

  function notify(): void {
    for (const l of [...listeners]) safe(l);
  }

  function effectiveGain(): number {
    return muted ? 0 : clamp01(volume) * maxGain;
  }

  function rampParam(param: AudioParamLike, target: number): void {
    if (ctx === null) return;
    const now = ctx.currentTime;
    safe(() => param.cancelScheduledValues(now));
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(target, now + rampSec);
  }

  function applyMaster(): void {
    if (master === null) return;
    const node = master;
    safe(() => rampParam(node.gain, effectiveGain()));
  }

  function status(): AudioStatus {
    if (unavailable) return 'unavailable';
    if (ctx === null) return 'idle';
    try {
      return ctx.state === 'running' ? 'running' : 'suspended';
    } catch {
      return 'suspended';
    }
  }

  function teardownContext(): void {
    const old = ctx;
    const m = master;
    const c = compressor;
    ctx = null;
    master = null;
    compressor = null;
    for (const s of [...scopes]) s.dispose();
    scopes.clear();
    if (m !== null) safe(() => m.disconnect());
    if (c !== null) safe(() => c.disconnect());
    if (old !== null) {
      safe(() => {
        void old.close().catch(() => undefined);
      });
    }
  }

  function markUnavailable(): void {
    teardownContext();
    unavailable = true;
    notify();
  }

  function createGraph(created: AudioContextLike): void {
    const m = created.createGain();
    const c = created.createDynamicsCompressor();
    // Limiter-like settings.
    c.threshold.value = -12;
    c.knee.value = 6;
    c.ratio.value = 20;
    c.attack.value = 0.003;
    c.release.value = 0.25;
    m.gain.setValueAtTime(0, created.currentTime);
    m.connect(c);
    c.connect(created.destination);
    ctx = created;
    master = m;
    compressor = c;
    applyMaster();
  }

  function resumeContext(current: AudioContextLike): void {
    if (current.state === 'running') return;
    let result: Promise<void>;
    try {
      result = current.resume();
    } catch {
      return;
    }
    Promise.resolve(result).then(
      () => {
        if (ctx === current) notify();
      },
      () => {
        if (ctx === current) notify();
      },
    );
  }

  function unlock(): void {
    try {
      if (unavailable) return;
      let current: AudioContextLike | null = ctx;
      if (current === null) {
        let created: AudioContextLike | null = null;
        try {
          created = factory();
        } catch {
          created = null;
        }
        if (created === null || created === undefined) {
          markUnavailable();
          return;
        }
        try {
          createGraph(created);
        } catch {
          ctx = created;
          markUnavailable();
          return;
        }
        current = created;
      }
      if (current === null) return; // Defensive and unreachable: both branches above set it.
      resumeContext(current);
      notify();
    } catch {
      // Never throws.
    }
  }

  class ScopeImpl implements AudioScope {
    private entries = new Set<Entry>();
    private scopeGain: GainNodeLike | null = null;
    private disposed = false;

    count(): number {
      let n = 0;
      for (const e of this.entries) n += e.nodes.length + 1; // +1 for the cue gain
      return n;
    }

    private release(entry: Entry): void {
      if (entry.released) return;
      entry.released = true;
      for (const n of entry.nodes) safe(() => n.disconnect());
      safe(() => entry.gain.disconnect());
      this.entries.delete(entry);
    }

    private prune(): void {
      if (ctx === null) return;
      const now = ctx.currentTime;
      for (const e of [...this.entries]) {
        if (now > e.endTime + 0.1) this.release(e);
      }
    }

    private fadeAndStop(entry: Entry): void {
      const current = ctx;
      if (current === null) {
        this.release(entry);
        return;
      }
      safe(() => {
        const now = current.currentTime;
        entry.gain.gain.cancelScheduledValues(now);
        entry.gain.gain.setValueAtTime(entry.gain.gain.value, now);
        entry.gain.gain.linearRampToValueAtTime(0, now + rampSec);
        for (const s of entry.sources) safe(() => s.stop(now + rampSec));
      });
    }

    play(recipe: CueRecipe, playOptions?: PlayOptions): CueHandle | null {
      try {
        if (this.disposed || muted || status() !== 'running' || ctx === null || master === null) {
          return null;
        }
        const current = ctx;
        this.prune();
        if (this.scopeGain === null) {
          const g = current.createGain();
          g.gain.setValueAtTime(1, current.currentTime);
          g.connect(master);
          this.scopeGain = g;
        }
        const entryGain = current.createGain();
        const level = playOptions?.gain === undefined ? 1 : clamp01(playOptions.gain);
        entryGain.gain.setValueAtTime(level, current.currentTime);
        entryGain.connect(this.scopeGain);
        const entry: Entry = {
          nodes: [],
          sources: [],
          gain: entryGain,
          endTime: current.currentTime,
          released: false,
          pendingSources: 0,
        };
        this.entries.add(entry);
        try {
          // buildCue fills entry.nodes and entry.sources as it goes, so a mid-build failure
          // still leaves every created node tracked for release.
          entry.endTime = buildCue(current, recipe, entryGain, current.currentTime, entry);
          entry.pendingSources = entry.sources.length;
          for (const s of entry.sources) {
            s.onended = () => {
              entry.pendingSources -= 1;
              if (entry.pendingSources <= 0) this.release(entry);
            };
          }
        } catch {
          for (const s of entry.sources) safe(() => s.stop());
          this.release(entry);
          return null;
        }
        return {
          stop: () => {
            if (!entry.released) this.fadeAndStop(entry);
          },
        };
      } catch {
        return null;
      }
    }

    stopAll(): void {
      safe(() => {
        for (const e of [...this.entries]) this.fadeAndStop(e);
      });
    }

    dispose(): void {
      if (this.disposed) return;
      this.disposed = true;
      safe(() => {
        for (const e of [...this.entries]) {
          for (const s of e.sources) {
            safe(() => {
              s.onended = null;
              s.stop();
            });
          }
          this.release(e);
        }
      });
      const g = this.scopeGain;
      this.scopeGain = null;
      if (g !== null) safe(() => g.disconnect());
      scopes.delete(this);
    }
  }

  return {
    status,
    unlock,
    setVolume(next: number): void {
      try {
        volume = clamp01(next);
        applyMaster();
      } catch {
        // Never throws.
      }
    },
    setMuted(next: boolean): void {
      try {
        muted = next === true;
        applyMaster();
        notify();
      } catch {
        // Never throws.
      }
    },
    createScope(): AudioScope {
      const scope = new ScopeImpl();
      scopes.add(scope);
      return scope;
    },
    activeNodeCount(): number {
      let n = 0;
      for (const s of scopes) n += s.count();
      return n;
    },
    onStatusChange(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose(): void {
      try {
        const wasActive = ctx !== null;
        teardownContext();
        if (wasActive) notify();
      } catch {
        // Never throws.
      }
    },
  };
}
