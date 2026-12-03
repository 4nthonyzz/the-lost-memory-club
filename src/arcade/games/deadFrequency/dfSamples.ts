/**
 * Dead Frequency "Lost Signal" runtime sample player (task 3.17).
 *
 * Plays the optional recordings ENABLED in `audioManifest.ts` (exposed as `DF_PRESENTATION_CONFIG.audio.sfx` and
 * `audio.voices.en` / `audio.voices.es`). Integrated build: hybrid audio. Procedural audio stays the permanent
 * fallback; a disabled or missing recording is never requested and simply returns `null`.
 *
 * Language: voices are looked up and cached per language (`options.language`). A voice that has no file in the
 * current language returns `null` (subtitles only); it never falls back to the other language.
 *
 * Behaviour contract:
 * - Not gated on dev mode. In production the files are fetched when present. A missing file (HTTP error), a failed
 *   fetch, or a decode error makes `play` return `null`, and the caller falls back to text. Nothing throws.
 * - Lazy: nothing is fetched until `preload(ids)` (or a `play` of an id that is not loaded yet, which starts the
 *   load and returns `null`). `play` is synchronous and only plays decoded buffers.
 * - The context is created by `unlock()` (call it inside a user gesture). Before that, `preload` only records the
 *   wanted ids, and they load once the context exists.
 * - Routing `radio`: source -> high-pass -> low-pass -> level -> master. The low-pass is also the per-handle
 *   clarity control (`handle.setLowpass`). Routing `supernatural`: source -> light StereoPanner -> level -> master,
 *   never filtered. `ambient-whisper` and `final-whisper` are always supernatural, whatever the caller asks.
 * - Gains are absolute levels (default: the configured gain of the id), clamped to the shared `maxGain`. The master
 *   gain mirrors the settings volume and mute. Every ramp lasts at least the shared `minRampMs`.
 * - Partial playback (`offsetMs`, `durationMs`): the source starts at the offset and plays the segment (0 or
 *   undefined length = to the end of the clip). The handle's `durationMs` is the effective segment length and
 *   `clipDurationMs` the whole clip. A segment has an edge fade at each end of at most 80 ms, at least the shared
 *   minimum ramp and never longer than half the segment; `setGain` keeps that fade-out. `initialGain` and
 *   `initialLowpassHz` set the level and the clarity cutoff at the start instant (no default-filter first frame).
 * - One active playback per sample id: a second `play` of an id that is already active (not stopping) returns the
 *   existing handle and starts nothing. After `stop(id)` the id is free at once while the old playback fades out.
 * - A generation token is bumped by `dispose` and by `stopAll(fadeMs, true)`. Fetches and decodes that finish
 *   under an older token are discarded.
 * - `onEnded` fires at most once per handle, when the source ends or after `stop`. It does not fire on `dispose`
 *   or on an invalidating `stopAll`.
 * - No timers, no storage, no randomness.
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
import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import type { SharedLimits } from '../../shared/limits';
import { isLocalRelativeFile } from './audioManifest';
import { getLanguage } from './dialogue';
import { DF_PRESENTATION_CONFIG, DF_VOICE_IDS } from './presentationConfig';
import type { DfPresentationConfig, DfRouting, DfSampleId } from './presentationConfig';

/* ---------- Minimal structural types (no DOM dependency) ---------- */

export interface DfStereoPannerNodeLike extends AudioNodeLike {
  readonly pan: AudioParamLike;
}

/** The part of a browser audio context this module uses. */
export interface DfSampleContext {
  readonly currentTime: number;
  readonly destination: unknown;
  createGain(): GainNodeLike;
  createBufferSource(): BufferSourceNodeLike;
  createBiquadFilter(): BiquadFilterNodeLike;
  createStereoPanner(): DfStereoPannerNodeLike;
  decodeAudioData(data: ArrayBuffer): Promise<AudioBufferLike | null | undefined>;
  resume?(): Promise<void>;
  close?(): Promise<void>;
}

export interface DfFetchResponse {
  readonly ok: boolean;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type DfFetch = (url: string) => Promise<DfFetchResponse>;

export interface DfSampleSettings {
  volume?: number | undefined;
  muted?: boolean | undefined;
}

export interface DfPlayOptions {
  /** Overrides the configured routing, except for the two whisper ids that are always `supernatural`. */
  routing?: DfRouting;
  /** Absolute level, clamped to the shared max gain. Default: the configured gain of the id. */
  gain?: number;
  loop?: boolean;
  fadeInMs?: number;
  /**
   * Partial playback: start of the segment in the clip, in ms (default 0). A value at or past the end of the
   * clip moves back so that `durationMs` fits at the end (`play` returns null when no `durationMs` is given).
   */
  offsetMs?: number;
  /**
   * Partial playback: length of the segment in ms. 0 or undefined plays to the end of the clip. A segment that
   * would run past the end of the clip is cut at the clip end.
   */
  durationMs?: number;
  /**
   * Absolute level at the start of the playback, replacing `gain`. The envelope rises to it from the first
   * instant, so a clarity-driven level is right from the first frame. Clamped to the shared max gain.
   */
  initialGain?: number;
  /**
   * Cutoff of the clarity low-pass (`radio` routing) at the start instant, instead of the default radio
   * cutoff. Clamped to the configured clarity range.
   */
  initialLowpassHz?: number;
  /**
   * Edge fade of a partial playback (`offsetMs` or `durationMs` given), in ms. At most `SEGMENT_EDGE_FADE_MAX_MS`,
   * at least the shared minimum ramp, and never longer than half the segment. Default: the maximum.
   */
  edgeFadeMs?: number;
  /** Fires once when the playback ends or is stopped. */
  onEnded?: () => void;
}

/** Longest fade at each edge of a partial playback, in ms. */
export const SEGMENT_EDGE_FADE_MAX_MS = 80;

export interface DfSampleHandle {
  readonly id: DfSampleId;
  /** Fades out and releases the nodes. Safe to call repeatedly. Default fade: the configured `fadeOutMs`. */
  stop(fadeOutMs?: number): void;
  /** Ramps the absolute level (clamped to the shared max gain). */
  setGain(gain: number, rampMs: number): void;
  /** Ramps the clarity low-pass of a `radio` playback, clamped to the configured clarity range. No-op otherwise. */
  setLowpass(hz: number, rampMs: number): void;
  /** Effective length of this playback in ms: the segment length for a partial play, else the clip (0 when unknown). */
  readonly durationMs: number;
  /** Length of the whole decoded clip in ms (0 when unknown). */
  readonly clipDurationMs?: number;
}

export interface DfSamples {
  /** Creates or resumes the context. Call it inside a user gesture. Never throws. */
  unlock(): void;
  /** Starts loading the ids that are not loaded yet (lazy, idempotent). Never throws. */
  preload(ids: readonly DfSampleId[]): void;
  /** Returns null when the sample is unavailable (not loaded yet, missing, failed, disposed). */
  play(id: DfSampleId, options?: DfPlayOptions): DfSampleHandle | null;
  isPlaying(id: DfSampleId): boolean;
  stop(id: DfSampleId, fadeMs?: number): void;
  /** Stops every playback. With `invalidate` true the generation token is also bumped (pending loads are dropped). */
  stopAll(fadeMs?: number, invalidate?: boolean): void;
  /** Mirrors the shared volume (0..1) and mute. */
  setMaster(volume: number, muted: boolean): void;
  /** Reads the settings getter and applies it to the master gain. */
  syncSettings(): void;
  /** Idempotent. Stops and disconnects everything, invalidates pending loads, and closes the context. */
  dispose(): void;
}

export interface DfSamplesOptions {
  createContext?: () => DfSampleContext | null;
  fetch?: DfFetch | null;
  /** Default `import.meta.env.BASE_URL`. May be `/` or `/sub/`. */
  baseUrl?: string;
  config?: DfPresentationConfig['audio'];
  settings: () => DfSampleSettings;
  limits?: Readonly<SharedLimits>;
  /**
   * Current voice language, read on every `preload` and `play`. Voices are cached per language, so switching the
   * language never plays a clip of the previous one. Default: the Dead Frequency session language.
   */
  language?: () => DfSampleLanguage;
}

/* ---------- Helpers ---------- */

/** Restrained stereo offset of supernatural playbacks, alternating by playback count. */
const SUPERNATURAL_PAN = 0.25;

const ALWAYS_SUPERNATURAL: ReadonlySet<DfSampleId> = new Set<DfSampleId>(['ambient-whisper', 'final-whisper']);

function defaultContext(): DfSampleContext | null {
  return defaultCreateContext() as unknown as DfSampleContext | null;
}

function defaultFetch(): DfFetch | null {
  const candidate = (globalThis as unknown as { fetch?: unknown }).fetch;
  if (typeof candidate !== 'function') return null;
  const call = candidate as (url: string) => Promise<DfFetchResponse>;
  return (url) => call.call(globalThis, url);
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

/** Joins a base URL, the config base path, and a file with exactly one slash between parts. */
export function buildDfSampleUrl(baseUrl: string, basePath: string, file: string): string {
  const rel = `${basePath.replace(/^\/+|\/+$/g, '')}/${file.replace(/^\/+/, '')}`;
  if (baseUrl === '') return rel;
  return `${baseUrl.replace(/\/+$/, '')}/${rel}`;
}

export type DfSampleLanguage = 'en' | 'es';

const VOICE_ID_SET: ReadonlySet<string> = new Set<string>(DF_VOICE_IDS);

/** True for a prerecorded voice slot (language specific); false for a sound effect (language independent). */
export function isDfVoiceId(id: string): boolean {
  return VOICE_ID_SET.has(id);
}

/**
 * The configured file of a sample, or null. A voice is looked up ONLY in `lang`: a missing English voice never
 * resolves to the Spanish file (or the reverse). Paths that are not local and relative are rejected.
 */
export function dfSampleFile(config: DfPresentationConfig['audio'], id: string, lang: DfSampleLanguage): string | null {
  const table: Readonly<Record<string, string | undefined>> = isDfVoiceId(id)
    ? ((config.voices?.[lang] ?? {}) as Readonly<Record<string, string | undefined>>)
    : (config.sfx as Readonly<Record<string, string | undefined>>);
  const file = table[id];
  return typeof file === 'string' && isLocalRelativeFile(file) ? file : null;
}

/** True when the manifest enables a file for this sample in this language (no request is made to find out). */
export function dfSampleConfigured(config: DfPresentationConfig['audio'], id: string, lang: DfSampleLanguage): boolean {
  return dfSampleFile(config, id, lang) !== null;
}

function durationOf(buffer: AudioBufferLike): number {
  const b = buffer as unknown as { duration?: unknown; length?: unknown; sampleRate?: unknown };
  if (typeof b.duration === 'number' && Number.isFinite(b.duration)) return Math.max(0, b.duration * 1000);
  if (typeof b.length === 'number' && typeof b.sampleRate === 'number' && b.sampleRate > 0) {
    return Math.max(0, (b.length / b.sampleRate) * 1000);
  }
  return 0;
}

interface Instance {
  readonly id: DfSampleId;
  readonly source: BufferSourceNodeLike;
  readonly level: GainNodeLike;
  readonly lowpass: BiquadFilterNodeLike | null;
  readonly nodes: AudioNodeLike[];
  readonly handle: DfSampleHandle;
  readonly onEnded: (() => void) | undefined;
  /** Partial playback only: when the fade-out starts and the playback ends (context time, s). */
  readonly tail: { readonly fadeStartAt: number; readonly endAt: number } | null;
  stopping: boolean;
  released: boolean;
  endedFired: boolean;
}

/* ---------- Player ---------- */

export function createDfSamples(options: DfSamplesOptions): DfSamples {
  const config = options.config ?? DF_PRESENTATION_CONFIG.audio;
  const limits = options.limits ?? DEFAULT_SHARED_LIMITS;
  const baseUrl = options.baseUrl ?? import.meta.env.BASE_URL;
  const createContext = options.createContext ?? defaultContext;
  const fetchFn: DfFetch | null = options.fetch === undefined ? defaultFetch() : options.fetch;
  const radio = config.radioFilter;
  const clarity = config.voiceClarity;

  let disposed = false;
  let generation = 0;
  let ctx: DfSampleContext | null = null;
  let master: GainNodeLike | null = null;
  let playCount = 0;

  const languageNow = (): DfSampleLanguage => {
    try {
      const lang = (options.language ?? getLanguage)();
      return lang === 'en' ? 'en' : 'es';
    } catch {
      return 'es';
    }
  };
  /** Cache key: voices are per language (`en:<id>`), sound effects are shared (`<id>`). */
  const keyOf = (id: DfSampleId, lang: DfSampleLanguage): string => (isDfVoiceId(id) ? `${lang}:${id}` : id);

  const buffers = new Map<string, AudioBufferLike>();
  const pending = new Set<string>();
  const failed = new Set<string>();
  /** Loads requested before the context existed, by cache key. */
  const wanted = new Map<string, { readonly id: DfSampleId; readonly lang: DfSampleLanguage }>();
  const active = new Set<Instance>();
  const byId = new Map<DfSampleId, Instance>();

  const rampSec = (ms: number): number => Math.max(Number.isFinite(ms) ? ms : 0, limits.minRampMs) / 1000;
  const level = (gain: number): number => clamp(gain, 0, limits.maxGain);

  function rampTo(param: AudioParamLike, target: number, ms: number): void {
    const context = ctx;
    if (context === null) return;
    const t = context.currentTime;
    safe(() => param.cancelScheduledValues(t));
    param.setValueAtTime(param.value, t);
    param.linearRampToValueAtTime(target, t + rampSec(ms));
  }

  /**
   * Ramps the level of a playback to `target`. A partial playback keeps its scheduled fade-out: the ramp ends
   * before the fade-out starts, and a call inside the fade-out window is ignored.
   */
  function rampGain(inst: Instance, target: number, ms: number): void {
    const context = ctx;
    if (context === null) return;
    const param = inst.level.gain;
    const tail = inst.tail;
    if (tail === null) {
      rampTo(param, target, ms);
      return;
    }
    const t = context.currentTime;
    if (t >= tail.fadeStartAt) return;
    safe(() => param.cancelScheduledValues(t));
    param.setValueAtTime(param.value, t);
    param.linearRampToValueAtTime(target, Math.min(t + rampSec(ms), tail.fadeStartAt));
    param.setValueAtTime(target, tail.fadeStartAt);
    param.linearRampToValueAtTime(0, tail.endAt);
  }

  function masterTarget(settings: DfSampleSettings): number {
    if (settings.muted === true) return 0;
    return clamp(settings.volume ?? 1, 0, 1);
  }

  let current: DfSampleSettings = {};
  function readSettings(): DfSampleSettings {
    try {
      const s = options.settings();
      return { volume: s.volume, muted: s.muted };
    } catch {
      return {};
    }
  }

  function applyMaster(): void {
    const m = master;
    if (m === null || disposed) return;
    safe(() => rampTo(m.gain, masterTarget(current), 0));
  }

  function ensureContext(): DfSampleContext | null {
    if (disposed) return null;
    if (ctx !== null) return ctx;
    try {
      const created = createContext();
      if (created === null || created === undefined) return null;
      ctx = created;
      const m = created.createGain();
      m.gain.setValueAtTime(masterTarget(current), created.currentTime);
      m.connect(created.destination);
      master = m;
    } catch {
      ctx = null;
      master = null;
      return null;
    }
    return ctx;
  }

  function finish(inst: Instance, notify: boolean): void {
    if (inst.released) return;
    inst.released = true;
    inst.stopping = true;
    active.delete(inst);
    if (byId.get(inst.id) === inst) byId.delete(inst.id);
    safe(() => {
      inst.source.onended = null;
    });
    for (const node of inst.nodes) safe(() => node.disconnect());
    if (notify && !inst.endedFired) {
      inst.endedFired = true;
      safe(() => inst.onEnded?.());
    }
  }

  function stopInstance(inst: Instance, fadeMs: number): void {
    if (inst.released || inst.stopping) return;
    inst.stopping = true;
    if (byId.get(inst.id) === inst) byId.delete(inst.id);
    const context = ctx;
    if (context === null) {
      finish(inst, true);
      return;
    }
    try {
      rampTo(inst.level.gain, 0, fadeMs);
      inst.source.stop(context.currentTime + rampSec(fadeMs));
    } catch {
      finish(inst, true);
    }
  }

  function load(id: DfSampleId, lang: DfSampleLanguage): void {
    const context = ctx;
    const key = keyOf(id, lang);
    // Unconfigured (disabled in the manifest) samples are never requested.
    const file = dfSampleFile(config, id, lang);
    if (context === null || fetchFn === null || file === null || disposed) {
      if (file === null || fetchFn === null) failed.add(key);
      return;
    }
    const token = generation;
    const stale = (): boolean => disposed || token !== generation;
    const url = buildDfSampleUrl(baseUrl, config.basePath, file);
    pending.add(key);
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
        buffers.set(key, decoded);
      } catch {
        if (!stale()) failed.add(key);
      } finally {
        if (token === generation) pending.delete(key);
      }
    })();
  }

  function preload(ids: readonly DfSampleId[]): void {
    try {
      if (disposed) return;
      const lang = languageNow();
      for (const id of ids) {
        const key = keyOf(id, lang);
        if (buffers.has(key) || pending.has(key) || failed.has(key)) continue;
        if (ctx !== null) load(id, lang);
        else wanted.set(key, { id, lang });
      }
    } catch {
      // Never throws.
    }
  }

  function routingOf(id: DfSampleId, requested: DfRouting | undefined): DfRouting {
    if (ALWAYS_SUPERNATURAL.has(id)) return 'supernatural';
    return requested ?? config.routing[id] ?? 'supernatural';
  }

  function play(id: DfSampleId, opts: DfPlayOptions = {}): DfSampleHandle | null {
    try {
      const context = ctx;
      const m = master;
      if (disposed || context === null || m === null) return null;
      const existing = byId.get(id);
      if (existing !== undefined && !existing.stopping && !existing.released) return existing.handle;
      // Only the current language's clip is ever played.
      const buffer = buffers.get(keyOf(id, languageNow()));
      if (buffer === undefined) {
        preload([id]);
        return null;
      }
      const route = routingOf(id, opts.routing);
      const base = level(opts.initialGain ?? opts.gain ?? config.gains[id] ?? 0);

      // Partial playback: the segment is resolved against the real clip length before any node exists.
      const clipMs = durationOf(buffer);
      const reqOffset = typeof opts.offsetMs === 'number' && Number.isFinite(opts.offsetMs) ? Math.max(0, opts.offsetMs) : 0;
      const reqLength = typeof opts.durationMs === 'number' && Number.isFinite(opts.durationMs) ? Math.max(0, opts.durationMs) : 0;
      const partial = reqOffset > 0 || reqLength > 0;
      let segmentMs = clipMs;
      let offsetMs = reqOffset;
      if (partial) {
        if (clipMs > 0) {
          if (offsetMs >= clipMs) {
            // Nothing is left at that offset. A caller that planned with an estimated clip length gets the
            // requested length from the end of the clip instead of silence; with no length there is nothing to play.
            if (reqLength <= 0) return null;
            offsetMs = Math.max(0, clipMs - Math.min(reqLength, clipMs));
          }
          const remaining = clipMs - offsetMs;
          segmentMs = reqLength > 0 ? Math.min(reqLength, remaining) : remaining;
        } else {
          segmentMs = reqLength;
        }
      }
      const segmentSec = segmentMs / 1000;
      const edgeFadeSec =
        partial && segmentMs > 0
          ? Math.min(
              segmentSec / 2,
              Math.max(limits.minRampMs, Math.min(opts.edgeFadeMs ?? SEGMENT_EDGE_FADE_MAX_MS, SEGMENT_EDGE_FADE_MAX_MS)) / 1000,
            )
          : 0;

      const source = context.createBufferSource();
      const lvl = context.createGain();
      const nodes: AudioNodeLike[] = [source];
      let lowpass: BiquadFilterNodeLike | null = null;
      let tail: AudioNodeLike = source;
      const append = (node: AudioNodeLike): void => {
        nodes.push(node);
        tail.connect(node);
        tail = node;
      };
      try {
        source.buffer = buffer;
        source.loop = opts.loop === true && !partial;
        if (route === 'radio') {
          const hp = context.createBiquadFilter();
          hp.type = 'highpass';
          hp.frequency.value = radio.highpassHz;
          hp.Q.value = radio.q;
          append(hp);
          const lp = context.createBiquadFilter();
          lp.type = 'lowpass';
          // The clarity cutoff is set before the source starts, so the first frame is already filtered.
          lp.frequency.value =
            opts.initialLowpassHz === undefined
              ? radio.lowpassHz
              : clamp(opts.initialLowpassHz, clarity.lowpassMinHz, clarity.lowpassMaxHz);
          lp.Q.value = radio.q;
          append(lp);
          lowpass = lp;
        } else {
          const panner = context.createStereoPanner();
          panner.pan.value = (playCount % 2 === 0 ? -1 : 1) * SUPERNATURAL_PAN;
          append(panner);
        }
        append(lvl);
        playCount += 1;
        const t0 = context.currentTime;
        lvl.gain.setValueAtTime(0, t0);
        if (partial && segmentMs > 0) {
          // Edge fades inside the segment: up to `base` at the start level, and back to 0 at the end.
          lvl.gain.linearRampToValueAtTime(base, t0 + edgeFadeSec);
          lvl.gain.setValueAtTime(base, t0 + segmentSec - edgeFadeSec);
          lvl.gain.linearRampToValueAtTime(0, t0 + segmentSec);
        } else {
          lvl.gain.linearRampToValueAtTime(base, t0 + rampSec(opts.fadeInMs ?? config.fadeInMs));
        }
        lvl.connect(m);
      } catch {
        for (const node of nodes) safe(() => node.disconnect());
        safe(() => lvl.disconnect());
        return null;
      }

      const lowpassNode = lowpass;
      const startAt = context.currentTime;
      const segmentTail =
        partial && segmentMs > 0
          ? { fadeStartAt: startAt + segmentSec - edgeFadeSec, endAt: startAt + segmentSec }
          : null;
      const handle: DfSampleHandle = {
        id,
        durationMs: segmentMs,
        clipDurationMs: clipMs,
        stop: (fadeOutMs) => stopInstance(inst, fadeOutMs ?? config.fadeOutMs),
        setGain: (gain, rampMs) => {
          if (inst.released || inst.stopping || disposed) return;
          safe(() => rampGain(inst, level(gain), rampMs));
        },
        setLowpass: (hz, rampMs) => {
          if (lowpassNode === null || inst.released || inst.stopping || disposed) return;
          safe(() => rampTo(lowpassNode.frequency, clamp(hz, clarity.lowpassMinHz, clarity.lowpassMaxHz), rampMs));
        },
      };
      const inst: Instance = {
        id,
        source,
        level: lvl,
        lowpass,
        nodes,
        handle,
        onEnded: opts.onEnded,
        tail: segmentTail,
        stopping: false,
        released: false,
        endedFired: false,
      };
      active.add(inst);
      byId.set(id, inst);
      try {
        source.onended = () => finish(inst, true);
        if (partial) {
          // Start at the offset for the segment length (no length argument: to the end of the clip).
          const start = source.start as unknown as (when: number, offset: number, duration?: number) => unknown;
          if (segmentMs > 0) start.call(source, startAt, offsetMs / 1000, segmentSec);
          else start.call(source, startAt, offsetMs / 1000);
        } else {
          source.start(startAt);
        }
      } catch {
        safe(() => source.stop());
        finish(inst, false);
        return null;
      }
      return handle;
    } catch {
      return null;
    }
  }

  function stopAll(fadeMs: number = config.fadeOutMs, invalidate = false): void {
    if (invalidate) {
      generation += 1;
      pending.clear();
      wanted.clear();
    }
    for (const inst of [...active]) {
      if (invalidate) {
        // Silent teardown: no ended callback for an invalidated session.
        safe(() => {
          inst.source.onended = null;
          inst.source.stop();
        });
        inst.endedFired = true;
        finish(inst, false);
      } else {
        stopInstance(inst, fadeMs);
      }
    }
  }

  return {
    unlock() {
      try {
        const context = ensureContext();
        if (context === null) return;
        current = readSettings();
        applyMaster();
        const resume = context.resume;
        if (resume !== undefined) {
          safe(() => {
            void resume.call(context).catch(() => undefined);
          });
        }
        for (const [key, entry] of [...wanted]) {
          wanted.delete(key);
          if (!buffers.has(key) && !pending.has(key) && !failed.has(key)) load(entry.id, entry.lang);
        }
      } catch {
        // Never throws.
      }
    },
    preload,
    play,
    isPlaying: (id) => {
      const inst = byId.get(id);
      return inst !== undefined && !inst.stopping && !inst.released;
    },
    stop(id, fadeMs = config.fadeOutMs) {
      const inst = byId.get(id);
      if (inst !== undefined) stopInstance(inst, fadeMs);
    },
    stopAll,
    setMaster(volume, muted) {
      current = { volume, muted };
      applyMaster();
    },
    syncSettings() {
      if (disposed) return;
      current = readSettings();
      applyMaster();
    },
    dispose() {
      if (disposed) return;
      stopAll(0, true);
      disposed = true;
      const m = master;
      master = null;
      if (m !== null) safe(() => m.disconnect());
      buffers.clear();
      failed.clear();
      const context = ctx;
      ctx = null;
      if (context !== null && context.close !== undefined) {
        const close = context.close;
        safe(() => {
          void close.call(context).catch(() => undefined);
        });
      }
    },
  };
}
