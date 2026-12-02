/**
 * UNKNOWN OPPONENT procedural phase music (Batch 08-B, task 4.29, provisional, original).
 *
 * Two parts:
 * 1. `musicPlanFor`: pure. Maps (phase, reveal, corruption, flags) to a music plan: layers and a master gain.
 *    The plan never exceeds `presentationConfig.audio.musicGain`, which stays below the cue gain.
 *    - The Stranger: a nostalgic, arpeggio-like pattern of soft triangle tones over a quiet pad.
 *    - The Anomaly: detuned tones with restrained interference noise (both reduced by Reduced_Distortion_Mode).
 *    - The Entity: low drones and a breathing-like slow swell (a slow-attack, slow-release noise and tone).
 *    - The Reflection: silent during the Reveal_Event, and strongly reduced afterwards.
 * 2. `createUoMusic`: plays the plan through a scope of the shared AudioEngine. The engine owns the master gain,
 *    the volume, mute, ramps, and the context, so music honors them. Music is built from the same recipe shape as
 *    the cues, one fixed-length segment at a time, replayed by an injected timer. A plan change fades the current
 *    segment out with the engine's gain ramp and starts the next one. Only `start()` unlocks the engine (the
 *    controller calls it inside a user gesture). `stop()` and `dispose()` clear the timer and the listener.
 *
 * Audio never feeds back into the engine state and gameplay never depends on it.
 */

import type { AudioEngine, AudioScope } from '../../shared/audio/audioEngine';
import type { CueLayer, CueRecipe, ToneWave } from '../../shared/audio/cues';
import { applySpeakerProfile } from './audioCues';
import type { EnemyPhase } from './config';
import { UO_PRESENTATION_CONFIG } from './presentationConfig';
import type { SpeakerFilter, UoPresentationConfig } from './presentationConfig';

/** Segment length (ms) of each phase, also the replay interval. */
export const UO_MUSIC_SEGMENT_MS: Readonly<Record<EnemyPhase, number>> = Object.freeze({
  stranger: 4000,
  anomaly: 4000,
  entity: 6000,
  reflection: 6000,
});

/** Overlap (ms) at the end of a segment: layers fade out while the next segment fades in. */
export const UO_MUSIC_OVERLAP_MS = 600;

/** Master gain share of each phase, as a fraction of `musicGain`. The reduced Reflection is strongly lower. */
export const UO_MUSIC_PHASE_SHARE: Readonly<Record<EnemyPhase, number>> = Object.freeze({
  stranger: 0.8,
  anomaly: 0.9,
  entity: 1,
  reflection: 0.25,
});

export interface UoMusicLayer {
  readonly type: 'tone' | 'noise';
  /** Tone frequency in Hz, or the noise filter center in Hz. */
  readonly freq: number;
  readonly detuneCents: number;
  /** 0..1 level inside the music master. */
  readonly gain: number;
  readonly wave: ToneWave;
  /** Noise only. */
  readonly filter: 'lowpass' | 'bandpass' | 'highpass';
  readonly q: number;
  readonly startMs: number;
  readonly durationMs: number;
  readonly attackMs: number;
  readonly releaseMs: number;
}

export interface UoMusicPlan {
  /** Same key means the same sound: the player does not restart a segment for an unchanged key. */
  readonly key: string;
  readonly phase: EnemyPhase;
  /** True when nothing sounds (the Reveal_Event). */
  readonly silent: boolean;
  /** 0..musicGain. */
  readonly masterGain: number;
  readonly segmentMs: number;
  readonly overlapMs: number;
  readonly layers: readonly UoMusicLayer[];
}

export interface UoMusicFlags {
  /** Reduced_Distortion_Mode: no interference noise and only a faint detune. */
  readonly reducedDistortion: boolean;
}

export const DEFAULT_UO_MUSIC_FLAGS: UoMusicFlags = Object.freeze({ reducedDistortion: false });

/** Corruption is bucketed to quarters so the plan (and the key) only changes a few times per run. */
const CORRUPTION_STEPS = 4;

function bucketOf(level: number): number {
  const value = typeof level === 'number' && Number.isFinite(level) ? level : 0;
  const clamped = Math.min(100, Math.max(0, value));
  return Math.round((clamped / 100) * CORRUPTION_STEPS);
}

function layer(
  type: UoMusicLayer['type'],
  freq: number,
  gain: number,
  startMs: number,
  durationMs: number,
  extra: Partial<UoMusicLayer> = {},
): UoMusicLayer {
  return {
    type,
    freq,
    detuneCents: 0,
    gain,
    wave: 'sine',
    filter: 'lowpass',
    q: 0.7,
    startMs,
    durationMs,
    attackMs: Math.min(60, durationMs / 2),
    releaseMs: Math.min(300, durationMs / 2),
    ...extra,
  };
}

/** A-minor arpeggio notes (Hz) of The Stranger. */
const STRANGER_NOTES: readonly number[] = Object.freeze([220, 261.63, 329.63, 261.63]);

function strangerLayers(segmentMs: number, overlapMs: number): UoMusicLayer[] {
  const out: UoMusicLayer[] = [layer('tone', 110, 0.15, 0, segmentMs + overlapMs, { attackMs: 600, releaseMs: overlapMs })];
  const step = segmentMs / STRANGER_NOTES.length;
  STRANGER_NOTES.forEach((hz, i) => {
    out.push(layer('tone', hz, 0.2, i * step, step, { wave: 'triangle', attackMs: 40, releaseMs: step / 2 }));
  });
  return out;
}

function anomalyLayers(segmentMs: number, overlapMs: number, bucket: number, reduced: boolean): UoMusicLayer[] {
  const c = bucket / CORRUPTION_STEPS;
  const detune = reduced ? 6 : 15 + Math.round(35 * c);
  const full = segmentMs + overlapMs;
  const edge = { attackMs: 500, releaseMs: overlapMs };
  const out: UoMusicLayer[] = [
    layer('tone', 196, 0.3, 0, full, { wave: 'triangle', detuneCents: detune, ...edge }),
    layer('tone', 196, 0.3, 0, full, { wave: 'triangle', detuneCents: -detune, ...edge }),
    layer('tone', 207.65, 0.15, 0, full, { wave: 'sine', detuneCents: detune, ...edge }),
  ];
  // Restrained interference: faint, narrow-band noise that grows a little with corruption.
  if (!reduced) {
    out.push(layer('noise', 1800, 0.05 + 0.1 * c, 0, full, { filter: 'bandpass', q: 4, ...edge }));
  }
  return out;
}

function entityLayers(segmentMs: number, overlapMs: number, bucket: number): UoMusicLayer[] {
  const c = bucket / CORRUPTION_STEPS;
  const full = segmentMs + overlapMs;
  const half = segmentMs / 2;
  const edge = { attackMs: 800, releaseMs: overlapMs };
  return [
    layer('tone', 55, 0.35, 0, full, edge),
    layer('tone', 82.41, 0.2, 0, full, { detuneCents: Math.round(12 * c), ...edge }),
    // Breathing-like texture: a swell that rises over half a segment and falls over the other half.
    layer('noise', 400, 0.1 + 0.1 * c, 0, segmentMs, { filter: 'lowpass', q: 0.7, attackMs: half, releaseMs: half }),
    layer('tone', 110, 0.15, 0, segmentMs, { attackMs: half, releaseMs: half }),
  ];
}

function reflectionLayers(segmentMs: number, overlapMs: number): UoMusicLayer[] {
  const full = segmentMs + overlapMs;
  const edge = { attackMs: 800, releaseMs: overlapMs };
  return [layer('tone', 110, 0.4, 0, full, edge), layer('tone', 164.81, 0.2, 0, full, edge)];
}

/**
 * Pure music plan. `revealActive` (the Reveal_Event is running) gives silence, master gain 0. The Reflection after
 * the reveal is strongly reduced. Corruption (0..100, invalid values count as 0) shapes the Anomaly and Entity
 * layers. The master gain never exceeds `config.audio.musicGain`, which is below `config.audio.cueGain`.
 */
export function musicPlanFor(
  phase: EnemyPhase,
  revealActive: boolean,
  corruptionLevel: number,
  flags: UoMusicFlags = DEFAULT_UO_MUSIC_FLAGS,
  config: Pick<UoPresentationConfig, 'audio'> = UO_PRESENTATION_CONFIG,
): UoMusicPlan {
  const segmentMs = UO_MUSIC_SEGMENT_MS[phase];
  const overlapMs = UO_MUSIC_OVERLAP_MS;
  if (revealActive) {
    return Object.freeze({ key: 'silent', phase, silent: true, masterGain: 0, segmentMs, overlapMs, layers: Object.freeze([]) });
  }
  const reduced = flags.reducedDistortion === true;
  const bucket = bucketOf(corruptionLevel);
  let layers: UoMusicLayer[];
  let usesBucket = false;
  switch (phase) {
    case 'stranger':
      layers = strangerLayers(segmentMs, overlapMs);
      break;
    case 'anomaly':
      layers = anomalyLayers(segmentMs, overlapMs, bucket, reduced);
      usesBucket = true;
      break;
    case 'entity':
      layers = entityLayers(segmentMs, overlapMs, bucket);
      usesBucket = true;
      break;
    default:
      layers = reflectionLayers(segmentMs, overlapMs);
      break;
  }
  const masterGain = Math.max(0, Math.min(config.audio.musicGain, config.audio.musicGain * UO_MUSIC_PHASE_SHARE[phase]));
  const key = `${phase}|${usesBucket ? bucket : 0}|${reduced ? 'r' : 'f'}|${masterGain}`;
  return Object.freeze({
    key,
    phase,
    silent: false,
    masterGain,
    segmentMs,
    overlapMs,
    layers: Object.freeze(layers.map((l) => Object.freeze(l))),
  });
}

/** Builds the shared-engine recipe of one music segment. Every envelope starts and ends at 0. */
export function musicRecipeFor(plan: UoMusicPlan): CueRecipe {
  const layers: CueLayer[] = plan.layers.map((l, index): CueLayer => {
    if (l.type === 'tone') {
      return {
        kind: 'tone',
        wave: l.wave,
        startHz: l.freq,
        endHz: l.freq,
        ...(l.detuneCents !== 0 ? { detuneCents: l.detuneCents } : {}),
        startMs: l.startMs,
        durationMs: l.durationMs,
        peak: l.gain,
        attackMs: l.attackMs,
        releaseMs: l.releaseMs,
      };
    }
    return {
      kind: 'noise',
      seed: 7200 + index,
      filter: l.filter,
      filterHz: l.freq,
      q: l.q,
      startMs: l.startMs,
      durationMs: l.durationMs,
      peak: l.gain,
      attackMs: l.attackMs,
      releaseMs: l.releaseMs,
    };
  });
  return { id: `uo-music-${plan.key}`, durationMs: plan.segmentMs + plan.overlapMs, layers };
}

/** The part of the shared AudioEngine the music uses. */
export type UoMusicEngine = Pick<AudioEngine, 'status' | 'unlock' | 'createScope' | 'onStatusChange'>;

/** Injected timer functions. `null` disables the segment loop (a single segment per plan change). */
export interface UoMusicTimers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface UoMusicOptions {
  timers?: UoMusicTimers | null;
  config?: Pick<UoPresentationConfig, 'audio'>;
  /**
   * Arcade speaker band per phase (task 4.34). When set, every music segment is shaped by `applySpeakerProfile`
   * (mode `music`) before it plays. Opt-in: without it the recipes are unchanged.
   */
  speaker?: Readonly<Record<EnemyPhase, SpeakerFilter>> | undefined;
}

export interface UoMusic {
  /** Unlocks the engine and starts the current plan. Call it only inside a user gesture. Idempotent. */
  start(): void;
  /** Sets the plan. Before `start()` it only stores the plan. An unchanged plan key does nothing. */
  update(plan: UoMusicPlan): void;
  /** Fades the music out and clears the timer and the listener (pause, retry). `start()` resumes. */
  stop(): void;
  /** Stops, releases the scope, and makes every later call inert (exit). */
  dispose(): void;
  readonly running: boolean;
}

/** Timer functions of the host, read lazily at call time. */
const HOST_TIMERS: UoMusicTimers = {
  setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>),
};

function safe(fn: () => void): void {
  try {
    fn();
  } catch {
    // Audio never blocks gameplay.
  }
}

export function createUoMusic(engine: UoMusicEngine, options: UoMusicOptions = {}): UoMusic {
  const timers = options.timers === undefined ? HOST_TIMERS : options.timers;
  const config = options.config ?? UO_PRESENTATION_CONFIG;
  const speaker = options.speaker;
  let scope: AudioScope | null = null;
  let plan: UoMusicPlan | null = null;
  let started = false;
  let disposed = false;
  let timer: unknown = null;
  let hasTimer = false;
  let lastPlayOk = false;
  let unsubscribe: (() => void) | null = null;

  const audible = (p: UoMusicPlan | null): p is UoMusicPlan => p !== null && !p.silent && p.masterGain > 0 && p.layers.length > 0;

  function clearTimer(): void {
    if (hasTimer && timers !== null) {
      const handle = timer;
      safe(() => timers.clearTimeout(handle));
    }
    timer = null;
    hasTimer = false;
  }

  function fadeOut(): void {
    const current = scope;
    if (current !== null) safe(() => current.stopAll());
  }

  function playNow(): void {
    clearTimer();
    lastPlayOk = false;
    if (!started || disposed || !audible(plan)) return;
    const current = plan;
    safe(() => {
      if (scope === null) scope = engine.createScope();
      // Music level relative to the cue level: musicGain / cueGain, never above 1.
      const gain = Math.max(0, Math.min(1, current.masterGain / config.audio.cueGain));
      const base = musicRecipeFor(current);
      const recipe = speaker === undefined ? base : applySpeakerProfile(base, speaker[current.phase], 'music');
      const handle = scope.play(recipe, { gain });
      lastPlayOk = handle !== null;
    });
    if (timers !== null) {
      safe(() => {
        timer = timers.setTimeout(() => {
          hasTimer = false;
          timer = null;
          playNow();
        }, current.segmentMs);
        hasTimer = true;
      });
    }
  }

  function onStatusChange(): void {
    // A context that finished resuming, or a mute that ended: try again when the last attempt made no sound.
    if (started && !disposed && !lastPlayOk && audible(plan)) playNow();
  }

  function stop(): void {
    started = false;
    clearTimer();
    fadeOut();
    lastPlayOk = false;
    const off = unsubscribe;
    unsubscribe = null;
    if (off !== null) safe(off);
  }

  return {
    start() {
      if (disposed || started) return;
      started = true;
      safe(() => engine.unlock());
      safe(() => {
        unsubscribe = engine.onStatusChange(onStatusChange);
      });
      playNow();
    },

    update(next) {
      if (disposed || next === null || typeof next !== 'object') return;
      if (plan !== null && plan.key === next.key) return;
      plan = next;
      if (!started) return;
      fadeOut();
      playNow();
    },

    stop() {
      if (disposed) return;
      stop();
    },

    dispose() {
      if (disposed) return;
      stop();
      const owned = scope;
      scope = null;
      if (owned !== null) safe(() => owned.dispose());
      plan = null;
      disposed = true;
    },

    get running() {
      return started && !disposed;
    },
  };
}
