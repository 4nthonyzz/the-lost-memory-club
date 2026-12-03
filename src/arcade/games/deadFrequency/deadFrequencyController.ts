/**
 * Framework-free DEAD FREQUENCY run controller (tasks 3.7 renderer side, 3.8, 3.12 and 3.19).
 *
 * The controller owns the loop, input capture, the pause listeners, tick feeding, the Lost Signal
 * round flow (incoming, tuning, narrative, prepare, reaction), procedural sound, sampled sound
 * (`dfSamples`), the horror scheduler, the victory and defeat timelines, the dial pointer
 * lifecycle, the start/win/lost callbacks and status publishing. It has no
 * React, no DOM access and no timers: every external thing is injected through
 * `DeadFrequencyControllerDeps` (event targets, clock, frame functions, audio engine, sample
 * player, callbacks). The engine (engine.ts) remains the only rule owner; the controller only
 * feeds it inputs and reads its state. Sound, narrative text and the finale never produce
 * engine input, and audio never decides the score or the outcome.
 *
 * Round flow (DF Lost Signal, task 3.19). The engine owns `tuning`, `stabilized`, the prepare
 * pre-roll, playback, input, evaluation and the `roundComplete` gate. The controller adds timing
 * around them, always by holding ticks (never by changing rules):
 *   incoming   incomingMs after the run start, after a reaction that restarts tuning, and after a
 *              round advance. No tick reaches the engine and the knob is disabled.
 *   tuning     the round line is heard as intermittent fragments of its recording (partial playback
 *              on the 'radio' routing, planned by `planNarrative`: 500 to 1200 ms, Sam 250 to 550 ms,
 *              2000 to 4000 ms pauses, at most 55% of the clip), or as text. Knob movement never
 *              restarts a fragment. Each fragment starts with the gain and low-pass of
 *              `voiceMix(clarityOf(state))` (`initialGain`, `initialLowpassHz`); while it plays they
 *              follow the clarity through ramps of `narrative.clarityRampMs`. The static follows the
 *              same clarity and keeps running in the pauses.
 *   stabilized the lock was reached (`connected`): the active fragment fades out, the fragment
 *              planner stops, the guaranteed pre-message scene of the round runs (`preMessageScene`,
 *              a list of timed events, empty until task 3.24), the full message plays exactly once
 *              from its start at the clear gain and low-pass (`voiceClarity.maxVoiceGain`,
 *              `lowpassMaxHz`), then the controller waits for any scene audio still sounding (for
 *              example narrative breathing) and sends `narrativeDone`. A distorted line is never
 *              finished first and replayed. Without a recording the text is shown for the text
 *              fallback duration first.
 *   prepare    prepareMs of held ticks, then the engine pre-roll and the playback.
 *   reaction   `maya-response-ok` after a correct round (then `advance` is sent), `maya-error-01`
 *              or `sam-error-02` after errors 1 and 2 (ticks held until the line ends).
 * Tuning and memorization never overlap: the round line ends before `narrativeDone`, the reaction
 * gate holds the replay, and a lit cue always silences narrative voices.
 *
 * Static source and integration (task 3.23): the existing procedural `tuning` grain layer of the
 * shared AudioScope (no new noise path). The audible static follows ONE curve, `voiceMix(clarity)
 * .staticGain = min + (max - min) * (1 - clarity) ^ exponent` (`audio.staticGain`). Before 3.23 the
 * level was the legacy strength curve (`staticLevel`, exponent 1.2) times a 0.35 ceiling times
 * `staticGain / staticGain.max`: a different curve applied twice. Now the legacy strength is not
 * used for the level; the layer level is `staticScopeLevel(staticGain, recipe peak)`, the
 * entry gain that makes `peak * level * scope max gain` (the scope master ceiling, 0.3) equal
 * `staticGain` at the output, the same absolute scale as the sampled voices. The master volume and
 * mute of the shared engine still apply on top. The static sounds only while tuning (including
 * incoming), so it is off once stabilized. Reduced distortion keeps its own, separate 0.6 factor
 * and the softer recipe. The grain layers have no loop API, so a level change takes effect on the
 * next grain (at most about 400 ms).
 *
 * Horror: `planHorror` per round (built from `DF_PRESENTATION_CONFIG.horror`) and
 * `nextHorrorEvents` each frame, only while tuning or stabilized and not inside a gate. Inside the
 * radio events use the 'radio' routing, the rest and the whispers use 'supernatural'. Samples that
 * are missing play nothing. The older procedural horror layers (bed, breathing, whispers, storm,
 * presence, direct) run only when no sample player is injected.
 *
 * Narrative text is NOT sent through `onCaption` (the shell shows voice captions unconditionally):
 * it is published in the render snapshot (`narrative`) for the radio overlay. The overlay shows it
 * when the subtitles toggle is on, and always (`forced`) when no recording is audible: language
 * English, sample missing, blocked, or the master mute. Ambient captions still use `onCaption`.
 * The old three-line archive-09 transmission (`transmission.ts`) is superseded and not used.
 * `deps.voice` is only cancelled on pause and exit (no speech synthesis is started).
 *
 * Key bindings (KeyboardEvent.code; Escape is NOT bound, the panel shell handles it):
 *   ArrowLeft / ArrowRight, A / D   tune -1 / +1 (config.tuningStep)
 *   Shift + the same keys           tune -10 / +10 (config.tuningLargeStep)
 *   ArrowUp / W, ArrowDown / S      fine tune +1 / -1 Tuning_Unit (Shift is ignored)
 *   Digit1-4 and Numpad1-4          press Heartbeat, Bell, Beep, Melody
 *   Backspace                       undo      KeyC  clear      KeyR  replay
 *   Enter and NumpadEnter           start while ready; confirm while answering; skip ahead in
 *                                   roundComplete (after its minimum)
 *   Space                           skip ahead in roundComplete (after its minimum)
 * When the focused tuning knob handles the arrows itself, the view container does not forward
 * them (keyRouting.ts).
 *
 * Auto-repeat decision: keyboard auto-repeat is ignored for every action (Req 29.11) except the
 * two tuning arrows. Holding an arrow repeats the tuning step at the browser repeat rate, which
 * makes a long sweep across 0..100 practical; the engine clamps the value and the hold timer
 * resets the moment the tuner leaves the tolerance window, so repeat cannot cause an unfair
 * outcome. Shift is tracked from its own key events and cleared on pause.
 *
 * Pause (Req 3.4, 3.7, 27.14): window blur, a hidden document or focus leaving the view container
 * pauses a 'playing' run or a running finale. While paused no tick is fed to the engine (so drift,
 * drain, the lock timer and playback stand still), the horror scheduler and
 * the finale are frozen, input is ignored, every sample and procedural sound is stopped, any dial
 * drag ends, and the first frame delta after the resume is discarded (no catch-up). The round line
 * starts over after the resume; a finale step restarts from its beginning.
 *
 * Dial pointer input (`dialPointerDown/Move/Up/Cancel`): kept for the angle based dial API. A drag
 * tracks a virtual dial angle that starts at the current dial angle and moves by the wrapped
 * change of the pointer angle, clamped to the dial sweep. The value is sent to the engine as a
 * `tune` delta, only in tuning, outside gates and while not paused.
 *
 * Continuous audio (provisional): the shared AudioScope has no loop API, so each continuous layer
 * is a short procedural grain re-triggered by the loop clock. Every grain starts and ends at zero
 * through its own envelope (attack and release of 50 ms or more); the master gain, mute, volume
 * and ceiling stay in the shared engine. A layer whose level is 0 has its sounding grains faded
 * out and starts no new one.
 *
 * Lifecycle: `start()` registers listeners and the loop; `dispose()` stops the loop (cancelling
 * the pending frame), disposes the input capture, removes the blur, focus and visibility
 * listeners, ends any drag, cancels the finale, the narrative and
 * every pending callback (an epoch guard drops late `onEnded` and decode results), stops and
 * disposes the audio scope, and calls `stopAll(0, true)` then `dispose()` on the injected sample
 * player (the controller owns it once injected). Both are idempotent. The controller creates no
 * timers.
 */

import { HARD_MAX_GAIN } from '../../shared/audio/audioEngine';
import type { AudioEngine, AudioScope, CueHandle } from '../../shared/audio/audioEngine';
import type { CueLayer, CueRecipe } from '../../shared/audio/cues';
import type { VoicePlayer } from './voiceTypes';
import type { Clock } from '../../shared/clock';
import { createInputCapture, type KeyTargetLike, type SignalTargetLike } from '../../shared/input';
import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import { createLoopDriver } from '../../shared/loop';
import type { SubtitleLine } from '../../shared/subtitles';
import {
  DF_CAPTION_MS,
  DF_RECIPES,
  dfAmbienceFor,
  dfCuesFor,
  recipeEnvelopeMs,
  type DfAmbience,
  type DfCuePlay,
} from './audioCues';
import {
  DEFAULT_DEAD_FREQUENCY_CONFIG,
  SIGNAL_IDS,
  type DeadFrequencyConfig,
  type DeadFrequencyInput,
  type DeadFrequencyState,
  type SignalId,
} from './config';
import {
  getLanguage,
  lineTextFor,
  lostSignalLine,
  roundLineId,
  setLanguage as setSessionLanguage,
  type Language,
  type LostSignalLineId,
} from './dialogue';
import { clarityOf, connectedEvent, init, roundPhaseOf, step, type RoundPhaseName } from './engine';
import type { DfPlayOptions, DfSampleHandle, DfSamples } from './dfSamples';
import { createFinaleRunner, type FinaleRunner } from './finaleRunner';
import {
  DEFAULT_FINALE_TUNING,
  defeatTimeline,
  victoryTimeline,
  type FinaleStep,
  type FinaleTimeline,
} from './finaleTimeline';
import {
  createHorrorState,
  horrorAllowedInPhase,
  horrorParamsFrom,
  nextHorrorEvents,
  type HorrorActive,
  type HorrorEvent,
  type HorrorId,
  type HorrorParams,
  type HorrorState,
} from './horrorScheduler';
import {
  createNarrativePlanner,
  narrativeTuningFrom,
  narrativeVoiceActive,
  planFragment,
  planNarrative,
  preMessageScene,
  voiceMix,
  voiceMixParamsFrom,
  type NarrativePlannerState,
  type NarrativeSegment,
  type PreMessageScene,
  type VoiceMix,
  type VoiceMixParams,
} from './narrativeAudio';
import { DF_PRESENTATION_CONFIG, DF_SFX_IDS, DF_VOICE_IDS } from './presentationConfig';
import { finaleStatusTextEs, statusTextEs } from './dfText';
import { proceduralHorrorLevel, proceduralHorrorRecipe, type DfProceduralId } from './horrorRecipes';
import type { DfPresentationConfig, DfSfxId, DfVoiceId } from './presentationConfig';
import { DIAL_MAX_DEG, DIAL_MIN_DEG, dialAngleDeg, normalizedFromAngle, radioModelFor } from './radioModel';
import { getSubtitlesEnabled, setSubtitlesEnabled } from './subtitlePreference';

/** Tuning static is not replayed more often than this (loop clock). */
export const STATIC_MIN_INTERVAL_MS = 120;

/** Level ceiling of the horror ambience layers, before the shared master ceiling [PROVISIONAL]. */
export const AMBIENCE_CEILING = 0.6;

/** Master ceiling of the shared audio scope (`min(limits.maxGain, HARD_MAX_GAIN)`), which every scope cue passes through. */
export const STATIC_SCOPE_MAX_GAIN = Math.min(DEFAULT_SHARED_LIMITS.maxGain, HARD_MAX_GAIN);

/**
 * Entry gain (0..1) of a scope cue so that its output equals `staticGain`, an absolute level on the
 * same scale as the sampled voices: output = recipe peak * entry gain * scope max gain.
 */
export function staticScopeLevel(staticGain: number, recipePeak: number, scopeMaxGain: number = STATIC_SCOPE_MAX_GAIN): number {
  const denominator = recipePeak * scopeMaxGain;
  if (!(denominator > 0) || !Number.isFinite(staticGain)) return 0;
  return Math.min(1, Math.max(0, staticGain / denominator));
}

/** Extra wait after a recording's own length before a gate gives up on its end callback. */
const VOICE_GATE_MARGIN_MS = 1500;

/** Entry gain (0..1 of the scope) of the quiet procedural transition after round 4 (the existing `presence` hum). */
const R4_TRANSITION_GAIN = 0.4;

/** Document-like target. `visibilityState` is read on `visibilitychange`. */
export type VisibilityTargetLike = SignalTargetLike & { readonly visibilityState?: string };

/** Per-run emission flags. The view keeps them in a ref so a StrictMode replay cannot reset them. */
export interface RunFlags {
  startNotified: boolean;
  endNotified: boolean;
}

/** Mutable holder for the engine state (a React ref satisfies it). */
export interface DfStateHolder {
  current: DeadFrequencyState;
}

/** The accessibility and audio settings the controller reads. */
export interface DfSettingsLike {
  reducedMotion: boolean;
  reducedDistortion: boolean;
  /** Master mute. When true the narrative text is shown even if the subtitles toggle is off. */
  muted?: boolean | undefined;
  /** Master volume 0..1, mirrored to the sample player. */
  masterVolume?: number | undefined;
}

/** The ten round phases the radio shows (`incoming` and `ready` are controller phases). */
export type DfFlowPhase = 'ready' | 'incoming' | RoundPhaseName;

/** The narrative line currently shown in the overlay. */
export interface DfNarrativeView {
  readonly id: LostSignalLineId;
  readonly text: string;
  /** Speaker display name, or null for anonymous whispers. */
  readonly speaker: string | null;
  readonly lang: Language;
  /**
   * True when the text must be shown regardless of the subtitles toggle: no recording is audible
   * (English, missing or blocked sample) or the master is muted.
   */
  readonly forced: boolean;
}

/** What the view needs to draw of the victory or defeat presentation. */
export interface DfFinaleView {
  readonly kind: 'victory' | 'defeat';
  /** Id of the current step: silence, julian-final, disconnect, final-whisper, final-tone, completion, maya-defeat, defeat. */
  readonly stepId: string;
  readonly complete: boolean;
  /** Screen title once complete ("TRANSMISIÓN FINALIZADA" / "SEÑAL PERDIDA" and the English pair). */
  readonly title: string | null;
  /** The final clue line, victory only, once complete. Never claims an unlock. */
  readonly clue: string | null;
  readonly actions: readonly ('retry' | 'exit' | 'continue')[];
  readonly lang: Language;
}

/** What the view needs to draw. Published only when something visible changes. */
export interface DfRenderSnapshot {
  readonly state: Readonly<DeadFrequencyState>;
  /** True only while a 'playing' run (or the finale) is paused. */
  readonly paused: boolean;
  readonly language: Language;
  /** The victory or defeat presentation, or null while the run is going on. */
  readonly finale: DfFinaleView | null;
  /** True while a dial drag is active (the view releases pointer capture when this ends). */
  readonly dragging: boolean;
  readonly flow: DfFlowPhase;
  /** Signal clarity 0..1 (`clarityOf`), the only signal quality the CRT wave needs. */
  readonly clarity: number;
  readonly narrative: DfNarrativeView | null;
  /** The narrative subtitles toggle (off by default). */
  readonly subtitlesEnabled: boolean;
  /** The button lit by the player's own press (its procedural sound plays), or null. */
  readonly flash: SignalId | null;
}

export type DfKeyAction =
  | 'tuneDown'
  | 'tuneUp'
  | 'tuneFineUp'
  | 'tuneFineDown'
  | SignalId
  | 'undo'
  | 'clear'
  | 'replay'
  | 'enter'
  | 'space'
  | 'shift';

/** Fixed fine tuning step (1 Tuning_Unit, 0.1 MHz) of W/S and ArrowUp/ArrowDown. */
const FINE_TUNING_STEP = 1;

export const DF_KEY_BINDINGS: Readonly<Record<string, DfKeyAction>> = Object.freeze({
  ArrowLeft: 'tuneDown',
  ArrowRight: 'tuneUp',
  KeyA: 'tuneDown',
  KeyD: 'tuneUp',
  ArrowUp: 'tuneFineUp',
  KeyW: 'tuneFineUp',
  ArrowDown: 'tuneFineDown',
  KeyS: 'tuneFineDown',
  Digit1: 'heartbeat',
  Numpad1: 'heartbeat',
  Digit2: 'bell',
  Numpad2: 'bell',
  Digit3: 'beep',
  Numpad3: 'beep',
  Digit4: 'melody',
  Numpad4: 'melody',
  Backspace: 'undo',
  KeyC: 'clear',
  KeyR: 'replay',
  Enter: 'enter',
  NumpadEnter: 'enter',
  Space: 'space',
  ShiftLeft: 'shift',
  ShiftRight: 'shift',
});

function isSignalAction(action: DfKeyAction): action is SignalId {
  return (SIGNAL_IDS as readonly string[]).includes(action);
}

// ---------------------------------------------------------------------------
// Continuous audio layers (pure data and level mapping)
// ---------------------------------------------------------------------------

export type AmbienceLayerId = 'tuning' | 'bed' | 'breathing' | 'whispers' | 'storm' | 'presence' | 'direct';

export const AMBIENCE_LAYER_IDS: readonly AmbienceLayerId[] = Object.freeze([
  'tuning',
  'bed',
  'breathing',
  'whispers',
  'storm',
  'presence',
  'direct',
] as AmbienceLayerId[]);

export interface AmbienceLayerSpec {
  readonly recipe: CueRecipe;
  /** Re-trigger interval on the loop clock; a little shorter than the grain so grains overlap. */
  readonly intervalMs: number;
}

function noise(
  seed: number,
  filter: 'lowpass' | 'bandpass' | 'highpass',
  filterHz: number,
  q: number,
  durationMs: number,
  peak: number,
  attackMs: number,
  releaseMs: number,
): CueLayer {
  return { kind: 'noise', seed, filter, filterHz, q, startMs: 0, durationMs, peak, attackMs, releaseMs };
}

function hum(
  wave: 'sine' | 'triangle' | 'sawtooth',
  startHz: number,
  endHz: number,
  durationMs: number,
  peak: number,
  attackMs: number,
  releaseMs: number,
  detuneCents?: number,
): CueLayer {
  return {
    kind: 'tone',
    wave,
    startHz,
    endHz,
    startMs: 0,
    durationMs,
    peak,
    attackMs,
    releaseMs,
    ...(detuneCents !== undefined ? { detuneCents } : {}),
  };
}

/** Grain recipes of the continuous layers. All values [PROVISIONAL] pending playtest. */
export const AMBIENCE_LAYERS: Readonly<Record<AmbienceLayerId, AmbienceLayerSpec>> = Object.freeze({
  tuning: {
    recipe: { id: 'df-amb-tuning', durationMs: 500, layers: [noise(2101, 'lowpass', 2200, 0.7, 500, 0.5, 100, 150)] },
    intervalMs: 400,
  },
  bed: {
    recipe: { id: 'df-amb-bed', durationMs: 700, layers: [noise(2102, 'bandpass', 1400, 0.8, 700, 0.5, 150, 200)] },
    intervalMs: 550,
  },
  breathing: {
    recipe: { id: 'df-amb-breathing', durationMs: 1600, layers: [noise(2103, 'lowpass', 450, 0.7, 1600, 0.7, 600, 700)] },
    intervalMs: 1500,
  },
  whispers: {
    recipe: { id: 'df-amb-whispers', durationMs: 1000, layers: [noise(2104, 'bandpass', 2600, 7, 1000, 0.5, 250, 400)] },
    intervalMs: 900,
  },
  storm: {
    recipe: {
      id: 'df-amb-storm',
      durationMs: 1800,
      layers: [noise(2105, 'lowpass', 260, 0.7, 1800, 0.8, 600, 800), hum('sawtooth', 48, 42, 1800, 0.2, 600, 800)],
    },
    intervalMs: 1600,
  },
  presence: {
    recipe: {
      id: 'df-amb-presence',
      durationMs: 1400,
      layers: [hum('sine', 55, 50, 1400, 0.45, 500, 600), hum('sine', 58, 52, 1400, 0.35, 500, 600, 25)],
    },
    intervalMs: 1300,
  },
  direct: {
    recipe: {
      id: 'df-amb-direct',
      durationMs: 1200,
      layers: [hum('triangle', 220, 208, 1200, 0.3, 400, 500), noise(2106, 'bandpass', 900, 4, 1200, 0.25, 400, 500)],
    },
    intervalMs: 1100,
  },
});

/** Reduced-distortion substitute of the tuning static: a quieter, darker, non-harsh hiss. */
export const TUNING_STATIC_SOFT: AmbienceLayerSpec = Object.freeze({
  recipe: { id: 'df-amb-tuning-soft', durationMs: 520, layers: [noise(2107, 'lowpass', 700, 0.7, 520, 0.4, 120, 180)] },
  intervalMs: 420,
});

/**
 * Gain of every continuous layer for an ambience descriptor, each in 0..1 of the shared scope.
 * Pure. Everything is 0 while ducked. `tuningStaticLevel` is the scope entry gain of the tuning
 * static, already derived from the calibrated static curve (`staticScopeLevel`); it is not
 * scaled again here, except by the separate reduced-distortion factor, which keeps the static but
 * quieter and softer (`TUNING_STATIC_SOFT`). The breathing, whispers and storm levels are already
 * 0 in the descriptor in that mode.
 */
export function ambienceLevels(
  amb: DfAmbience,
  reducedDistortion: boolean,
  tuningStaticLevel = 0,
): Record<AmbienceLayerId, number> {
  if (amb.ducked) {
    return { tuning: 0, bed: 0, breathing: 0, whispers: 0, storm: 0, presence: 0, direct: 0 };
  }
  const unit = (value: number): number => Math.min(1, Math.max(0, value));
  return {
    tuning: unit(tuningStaticLevel * (reducedDistortion ? 0.6 : 1)),
    bed: unit(amb.staticBed * AMBIENCE_CEILING),
    breathing: unit(amb.breathing * AMBIENCE_CEILING),
    whispers: unit(amb.whispers * AMBIENCE_CEILING),
    storm: unit(amb.storm * AMBIENCE_CEILING),
    presence: unit(amb.unknownPresence * AMBIENCE_CEILING),
    direct: unit(amb.directCommunication * AMBIENCE_CEILING),
  };
}

// ---------------------------------------------------------------------------
// Pure view helpers (tested in lifecycle.test.ts)
// ---------------------------------------------------------------------------

const NO_EFFECTS: DfSettingsLike = Object.freeze({ reducedMotion: false, reducedDistortion: false });

/** Clear phase label shown by the view (Req 29, 30). */
export function phaseLabel(state: Readonly<DeadFrequencyState>): string {
  if (state.session === 'ready') return 'READY';
  if (state.session === 'won') return 'SIGNAL STABILIZED';
  if (state.session === 'lost') return 'CONNECTION TERMINATED';
  switch (state.phase) {
    case 'tuning':
      return 'TUNING';
    case 'stabilized':
      return 'SIGNAL LOCKED';
    case 'listening':
      return state.manifestation !== null ? 'STAND BY' : 'LISTENING';
    case 'interference':
      return state.message ?? 'SIGNAL MISMATCH';
    case 'answering':
      return 'YOUR TURN';
    case 'roundComplete':
      return 'MESSAGE RECOVERED';
    default:
      return 'CHECKING';
  }
}

/**
 * The approved instruction line of the radio model for the current state (Batch 06), or null
 * where no line applies (ready screen, won, lost). Pure; the texts live in `radioModel.ts`.
 */
export function phaseInstruction(
  state: Readonly<DeadFrequencyState>,
  config: Partial<Pick<DeadFrequencyConfig, 'clarityFalloffSteps' | 'lockThreshold'>> = DEFAULT_DEAD_FREQUENCY_CONFIG,
): string | null {
  if (state.session !== 'playing') return null;
  const text = radioModelFor(state, 'en', NO_EFFECTS, { ...DEFAULT_DEAD_FREQUENCY_CONFIG, ...config }).instruction;
  return text === '' ? null : text;
}

/**
 * Short visible note shown near the answer controls (signal buttons, Replay, Undo, Clear,
 * Confirm) while they are inactive, or null while they are active or not shown (Req 29.19).
 */
export function answerControlsNote(state: Readonly<DeadFrequencyState>, paused: boolean): string | null {
  if (state.session === 'ready') return null;
  if (state.session === 'won' || state.session === 'lost') return 'Inactive: run finished';
  if (paused) return 'Inactive while paused';
  switch (state.phase) {
    case 'tuning':
      return 'Inactive while tuning';
    case 'listening':
    case 'interference':
      return 'Inactive while listening';
    case 'roundComplete':
      return 'Inactive during the message';
    case 'answering':
      return null;
    default:
      return 'Inactive while checking';
  }
}

/** Short visible note near the tuning dial while it is inactive, else null. */
export function tuningControlsNote(state: Readonly<DeadFrequencyState>, paused: boolean): string | null {
  if (state.session === 'ready') return null;
  if (state.session === 'won' || state.session === 'lost') return 'Inactive: run finished';
  if (paused) return 'Inactive while paused';
  return state.phase === 'tuning' ? null : 'Inactive after tuning';
}

/**
 * Polite live-region text of a state. Changes only when something worth announcing changes. It
 * never contains the narrative line (that is published through the overlay), so it is identical
 * with sound, muted, blocked or unavailable audio. `_lang` is kept for call compatibility.
 */
export function statusText(
  state: Readonly<DeadFrequencyState>,
  paused: boolean,
  config: Pick<DeadFrequencyConfig, 'clarityFalloffSteps' | 'lockThreshold' | 'dialogueMinMs'> = DEFAULT_DEAD_FREQUENCY_CONFIG,
  _lang: Language = 'en',
): string {
  if (state.session === 'ready') return 'Ready. Press Enter to start.';
  if (state.session === 'won') return `Signal stabilized. Score ${state.score}.`;
  if (state.session === 'lost') return `Connection terminated. Score ${state.score}.`;
  if (paused) return 'Paused. Focus or click the game to resume.';
  const instruction = phaseInstruction(state, config);
  if (state.phase === 'tuning') {
    const note = state.message !== null ? ` ${state.message}.` : '';
    return `Tuning.${note} ${instruction ?? ''}`.trimEnd();
  }
  if (state.phase === 'roundComplete' && state.dialogue !== null) {
    const ready = state.dialogue.elapsedMs >= config.dialogueMinMs;
    const head = `Message recovered. Round ${state.round} of 5. Score ${state.score}.`;
    return `${head}${ready ? ' Press Enter to continue.' : ''}`;
  }
  const label = phaseLabel(state);
  let text = `${label}. Round ${state.round} of 5. Score ${state.score}. Errors ${state.errors} of 3.`;
  if (state.message !== null && state.message !== label) text += ` ${state.message}.`;
  if (state.hint !== null) text += ` ${state.hint}.`;
  if (instruction !== null) text += ` ${instruction}`;
  return text;
}

/** Live-region text of the victory or defeat presentation. No unlock claim. */
export function finaleStatusText(view: DfFinaleView, score: number): string {
  if (view.kind === 'victory') {
    if (view.complete) return `Transmission ended. Score ${score} of 100. Return to the arcade.`;
    return view.stepId === 'silence' ? 'Transmission. Silence.' : 'Transmission.';
  }
  if (view.complete) return `Signal lost. Score ${score}. Retry or exit.`;
  return 'Connection terminated.';
}

/** True when the overlay shows the narrative line: the toggle is on, or the text is forced. */
export function narrativeVisible(narrative: DfNarrativeView | null, subtitlesEnabled: boolean): boolean {
  return narrative !== null && (subtitlesEnabled || narrative.forced);
}

/** Key that changes exactly when the visible output changes (the hold bar is quantized to 1%). */
export function renderKey(
  state: Readonly<DeadFrequencyState>,
  paused: boolean,
  config: Pick<DeadFrequencyConfig, 'lockHoldMs' | 'dialogueMinMs'> = DEFAULT_DEAD_FREQUENCY_CONFIG,
): string {
  const holdPct = Math.min(100, Math.floor((state.holdMs / config.lockHoldMs) * 100));
  return [
    state.session,
    state.phase,
    state.round,
    state.tuner,
    state.target,
    Math.round(state.stability),
    state.driftWarning !== null ? 1 : 0,
    holdPct,
    state.buffer.join(','),
    state.errors,
    state.score,
    state.playback !== null && state.playback.cue !== null ? state.playback.cue : '-',
    state.hint ?? '',
    state.message ?? '',
    state.manifestation !== null ? 1 : 0,
    state.preRollRemainingMs !== null ? 1 : 0,
    state.dialogue !== null && state.dialogue.elapsedMs >= config.dialogueMinMs ? 1 : 0,
    paused ? 1 : 0,
  ].join('|');
}

/** Wraps an angle difference into [-180, 180). */
function wrapDeg(angleDeg: number): number {
  return ((((angleDeg + 180) % 360) + 360) % 360) - 180;
}

const SPEAKER_NAMES: Readonly<Record<string, string | null>> = Object.freeze({
  maya: 'Maya',
  julian: 'Julian',
  sam: 'Sam',
  unknown: null,
});

// ---------------------------------------------------------------------------
// Controller
// ---------------------------------------------------------------------------

export interface DeadFrequencyControllerDeps {
  /** Receives keydown and keyup. */
  keyTarget: KeyTargetLike;
  /** Window-like target for `blur` and `focus` (pause and held-key clearing). */
  windowTarget?: SignalTargetLike | undefined;
  /** Document-like target for `visibilitychange` (pause and held-key clearing). */
  documentTarget?: VisibilityTargetLike | undefined;
  clock: Clock;
  requestFrame?: ((callback: (timestamp: number) => void) => number) | undefined;
  cancelFrame?: ((handle: number) => void) | undefined;
  /** Optional audio engine. One AudioScope is created per controller and disposed with it. */
  audio?: AudioEngine | undefined;
  /**
   * Optional sample player (the recordings and horror effects). The controller unlocks it inside
   * the Start gesture, mirrors the master volume and mute, and owns its disposal. Without it the
   * round line, reactions and finale run as text, and no horror sample plays.
   */
  samples?: DfSamples | undefined;
  /** Presentation configuration (timings, audio maps, horror plan, toggles). Default: the real one. */
  presentation?: Readonly<DfPresentationConfig> | undefined;
  /**
   * Guaranteed timed events of a round that run after the dial stabilizes and before the full
   * message. Default: `preMessageScene(round, presentation)`, the `narrative.scenes` of the config.
   */
  preMessageScene?: ((round: number) => PreMessageScene) | undefined;
  /** Publish the live-region status in Spanish when the session language is Spanish. Default false (English). */
  localizeStatus?: boolean | undefined;
  /**
   * Whether a voice slot has a recording in a language. Default: the original V3 rule (Spanish only). The
   * integrated view passes the manifest check (`dfSampleConfigured`), so unconfigured voices are never requested.
   */
  hasRecording?: ((slot: DfVoiceId, lang: Language) => boolean) | undefined;
  /**
   * Block 08-B: when a horror, scene or finale sound effect has no playable recording, synthesize it through
   * the shared audio scope (`horrorRecipes.ts`) at the same moment and level. Default false (original V3:
   * recording only). The integrated view enables it, because no recording ships by default.
   */
  proceduralHorror?: boolean | undefined;
  /** Optional voice player (owned by the host). Only cancelled on pause and exit. */
  voice?: VoicePlayer | undefined;
  /** Lazy voice player lookup; wins over `voice` when it returns a player. */
  getVoice?: (() => VoicePlayer | undefined) | undefined;
  /** Current accessibility and audio settings, read when needed. Defaults to no reduction. */
  getSettings?: (() => DfSettingsLike) | undefined;
  /** Seed for this run. Used only when neither `stateRef` nor `initialState` is given. */
  seed: number;
  config?: Readonly<DeadFrequencyConfig> | undefined;
  /** Narrative tuning target. Invalid values fall back to the configured default (engine). */
  tuningTarget?: unknown;
  /** Test hook: a constructed engine state to start from. Ignored when `stateRef` is given. */
  initialState?: DeadFrequencyState | undefined;
  /** Engine state holder. The view supplies its ref so the state survives an effect replay. */
  stateRef?: DfStateHolder | undefined;
  /** Run flags holder. The view supplies its ref; defaults to fresh flags. */
  runFlags?: RunFlags | undefined;
  /** Called once when the run goes ready -> playing. */
  onStart: () => void;
  /** Called once when the engine reports 'won', before any presentation. */
  onWin: (score: number) => void;
  /** Called once when the engine reports 'lost', before any presentation. */
  onLost?: (() => void) | undefined;
  /** Polite live-region text. Called only when the text changes. */
  onStatusChange?: ((text: string) => void) | undefined;
  /** Receives ambient captions. Called whether or not sound is playing. */
  onCaption?: ((line: SubtitleLine) => void) | undefined;
  /** Called when something visible changed (the engine render key plus flow, narrative, drag and finale). */
  onRender?: ((snapshot: DfRenderSnapshot) => void) | undefined;
  /** Moves keyboard focus into the view (on start and when the ready screen goes away). */
  focusView?: (() => void) | undefined;
}

export interface DeadFrequencyController {
  /** Registers listeners, publishes the first status and starts the loop. No-op after dispose. */
  start(): void;
  /** Idempotent. Leaves no frame request, listener, drag, sample or audio node behind. */
  dispose(): void;
  /** Sets the "focus left the view" pause reason. */
  setFocusOut(value: boolean): void;
  /** Mouse equivalents of the keys. Each is ignored while paused, disposed or not started. */
  startRun(): void;
  tune(delta: number): void;
  press(button: SignalId): void;
  undo(): void;
  clear(): void;
  replay(): void;
  confirm(): void;
  /** Leaves the reaction gate (the engine ignores it before the minimum interval). */
  advance(): void;
  /** Dial pointer API (angles in degrees, 0 = up, clockwise positive). */
  dialPointerDown(angleDeg: number): void;
  dialPointerMove(angleDeg: number): void;
  dialPointerUp(): void;
  dialPointerCancel(): void;
  isDragging(): boolean;
  /** Selects the narrative language (session holder) and republishes. Invalid values are ignored. */
  setLanguage(lang: Language): void;
  /** Turns the narrative subtitles on or off (session holder, off by default). */
  setSubtitles(enabled: boolean): void;
  /** Current engine state, for the view's first render and for tests. Read only. */
  getState(): Readonly<DeadFrequencyState>;
  /** True while a 'playing' run or the finale is paused. */
  isPaused(): boolean;
  /** The victory or defeat presentation, or null while the run is going on. */
  getFinale(): DfFinaleView | null;
  /** The current flow phase (`incoming`, `tuning`, `stabilized`, `prepare`, `playback`, ...). */
  getFlow(): DfFlowPhase;
  /** The narrative line currently shown, or null. */
  getNarrative(): DfNarrativeView | null;
}

interface LayerEntry {
  handles: CueHandle[];
  nextAt: number;
}

type GateKind = 'incoming' | 'prepare' | 'errorReaction';

interface Gate {
  readonly kind: GateKind;
  remainingMs: number;
  handle: DfSampleHandle | null;
}

interface CorrectReaction {
  handle: DfSampleHandle | null;
  remainingMs: number;
  done: boolean;
  /** The quiet transition sound of round 4 (procedural), stopped with the reaction. */
  transition: CueHandle | null;
  /** Time since the round was completed, in ms (frames only, so a pause does not count). */
  elapsedMs: number;
  /** Round 4: the transition has not started yet (it follows the electronic confirmation). */
  transitionPending: boolean;
}

/** What happened to one scene event: when it started, whether a sound played, when it ended. */
interface SceneEventRun {
  readonly startedAt: number;
  /** False when the sound could not play (missing, blocked, muted): it counts as ended at once, without a gap. */
  played: boolean;
  handle: DfSampleHandle | null;
  endedAt: number | null;
}

/** A running pre-message scene: ordered sound events, the handles still sounding and what each event did. */
interface SceneRun {
  readonly events: PreMessageScene;
  readonly startedAt: number;
  next: number;
  readonly handles: Set<DfSampleHandle>;
  readonly runs: SceneEventRun[];
}

/** Round line session of one tuning episode. */
interface NarrativeSession {
  readonly lineId: LostSignalLineId;
  readonly recId: DfVoiceId;
  readonly seed: number;
  readonly round: number;
  mode: 'clip' | 'text';
  planner: NarrativePlannerState;
  /** The fragment or message that is sounding, if any. */
  handle: DfSampleHandle | null;
  kind: 'fragment' | 'message' | null;
  playing: boolean;
  /** Length of the whole clip, learned from the first handle (null: use the configured estimate). */
  clipMs: number | null;
  connectedAt: number | null;
  token: number;
  scene: SceneRun | null;
  /** The scene of this session was started (it is not run twice, even after a pause). */
  scenesRan: boolean;
  /** Block 08-B, text mode with the procedural fallback: the text is over but the scene still sounds. */
  textDoneHeld?: boolean;
}

interface FinaleSession {
  readonly kind: 'victory' | 'defeat';
  readonly lang: Language;
  readonly timeline: FinaleTimeline;
  runner: FinaleRunner | null;
}

export function createDeadFrequencyController(
  deps: DeadFrequencyControllerDeps,
): DeadFrequencyController {
  const cfg: Readonly<DeadFrequencyConfig> = deps.config ?? DEFAULT_DEAD_FREQUENCY_CONFIG;
  const pres: Readonly<DfPresentationConfig> = deps.presentation ?? DF_PRESENTATION_CONFIG;
  const samples = deps.samples;
  const clock = deps.clock;
  const holder: DfStateHolder = deps.stateRef ?? {
    current: deps.initialState ?? init(deps.seed, cfg, deps.tuningTarget),
  };
  const run: RunFlags = deps.runFlags ?? { startNotified: false, endNotified: false };

  const mixParams: VoiceMixParams = voiceMixParamsFrom(pres.audio);
  const sceneFor = deps.preMessageScene ?? ((round: number): PreMessageScene => preMessageScene(round, pres));
  const horrorParams: HorrorParams = horrorParamsFrom(pres);

  const pauseFlags = { windowBlurred: false, hidden: false, focusOut: false };
  const shiftHeld = new Set<string>();
  const layers = new Map<AmbienceLayerId, LayerEntry>();
  let started = false;
  let disposed = false;
  let paused = false;
  let discardDelta = true;
  let lastStatus: string | null = null;
  let lastKey: string | null = null;
  let lastStaticMs = Number.NEGATIVE_INFINITY;
  let lastAmbientCaptions = '';
  let audioScope: AudioScope | null = null;
  let teardown: (() => void) | null = null;
  let setFocusOutImpl: ((value: boolean) => void) | null = null;

  // Dial drag.
  let dragging = false;
  let virtualAngle = 0;
  let lastPointerAngle = 0;

  // Lost Signal flow state. There is no ghost layer any more (task 3.24): no false button activation is
  // ever scheduled, shown, sounded or announced. A button lights only for a valid cue or an accepted press.
  /** Bumped whenever audio is interrupted or the controller ends: late `onEnded` callbacks are dropped. */
  let epoch = 0;
  let gate: Gate | null = null;
  let correctReaction: CorrectReaction | null = null;
  let nar: NarrativeSession | null = null;
  let narrativeLine: { lineId: LostSignalLineId; audible: boolean } | null = null;
  let finale: FinaleSession | null = null;
  let flash: { button: SignalId; remainingMs: number } | null = null;
  let horror: HorrorState | null = null;
  let horrorRound = 0;
  /** Optional horror playbacks: the handle and when it ends (start plus its EFFECTIVE length, null when unknown). */
  const horrorHandles = new Map<HorrorId, { handle: DfSampleHandle; endsAtMs: number | null }>();
  /** The `maya-response-ok` confirmation plays at most once per run (the controller is new on every retry). */
  let responseOkPlayed = false;
  let lastMasterKey = '';
  let lastMixKey = '';

  const pausedNow = (): boolean => paused && (holder.current.session === 'playing' || finale !== null);

  /** True when `a` wins over `b` in `audio.priorities` (lower number wins). */
  const outranks = (a: keyof DfPresentationConfig['audio']['priorities'], b: keyof DfPresentationConfig['audio']['priorities']): boolean =>
    pres.audio.priorities[a] < pres.audio.priorities[b];

  /** Audio, captions and voice never affect gameplay: every call is wrapped. */
  const guarded = (fn: () => void): void => {
    try {
      fn();
    } catch {
      // Ignored on purpose.
    }
  };

  const settingsNow = (): DfSettingsLike => {
    try {
      const s = deps.getSettings?.();
      return {
        reducedMotion: s?.reducedMotion === true,
        reducedDistortion: s?.reducedDistortion === true,
        muted: s?.muted === true,
        masterVolume: typeof s?.masterVolume === 'number' ? s.masterVolume : undefined,
      };
    } catch {
      return NO_EFFECTS;
    }
  };

  const voiceNow = (): VoicePlayer | undefined => {
    try {
      return deps.getVoice?.() ?? deps.voice;
    } catch {
      return deps.voice;
    }
  };

  const cancelVoice = (): void => guarded(() => voiceNow()?.cancel());

  const ambientCaption = (id: string, text: string): void =>
    guarded(() => deps.onCaption?.({ id, text, kind: 'ambient', minDurationMs: DF_CAPTION_MS }));

  const mixNow = (): VoiceMix => voiceMix(clarityOf(holder.current, cfg), mixParams);

  const syncMaster = (): void =>
    guarded(() => {
      if (samples === undefined) return;
      const s = settingsNow();
      if (s.masterVolume === undefined && s.muted !== true) {
        // No master information: leave the player on its own settings getter.
        if (lastMasterKey === '') {
          lastMasterKey = 'own';
          samples.syncSettings();
        }
        return;
      }
      const key = `${s.masterVolume ?? 1}|${s.muted === true}`;
      if (key === lastMasterKey) return;
      lastMasterKey = key;
      samples.setMaster(s.masterVolume ?? 1, s.muted === true);
    });

  const playCue = (cue: DfCuePlay, nowMs: number): void => {
    if (cue.recipe === 'static') {
      if (nowMs - lastStaticMs < STATIC_MIN_INTERVAL_MS) return;
      lastStaticMs = nowMs;
    }
    if (audioScope === null) return;
    // A null result (muted, suspended, unavailable) is ignored: nothing waits for sound.
    audioScope.play(DF_RECIPES[cue.recipe], cue.gain === undefined ? undefined : { gain: cue.gain });
  };

  const executePlan = (before: DeadFrequencyState, after: DeadFrequencyState): void =>
    guarded(() => {
      const reduced = settingsNow().reducedDistortion;
      const plan = dfCuesFor(before, after, { reducedDistortion: reduced });
      const nowMs = clock.now();
      // The third wrong confirmation ends the run with the controlled static instead of the buzz.
      const endsInAnswering = after.session === 'lost' && before.phase === 'answering';
      for (const cue of plan.cues) {
        if (endsInAnswering && cue.recipe === 'df-error') continue;
        guarded(() => playCue(cue, nowMs));
      }
      if (endsInAnswering) {
        guarded(() => playCue({ recipe: reduced ? 'df-connection-lost' : 'df-terminated' }, nowMs));
        ambientCaption('df-signal-lost', '[signal lost]');
      }
      for (const caption of plan.captions) ambientCaption(caption.id, caption.text);
      if (after.manifestation !== null && before.manifestation === null) {
        ambientCaption('df-manifestation', '[manifestation]');
      }
    });

  // -------------------------------------------------------------------------
  // Sampled voices
  // -------------------------------------------------------------------------
  /**
   * True when a voice slot has a recording in this language. Default: the original V3 rule (Spanish recordings
   * only). The integrated view passes the explicit manifest check, so each language uses only its own files.
   */
  const hasRecording = (slot: DfVoiceId, lang: Language): boolean => {
    try {
      return deps.hasRecording !== undefined ? deps.hasRecording(slot, lang) === true : lang === 'es';
    } catch {
      return false;
    }
  };
  /** The voice slot of a line when it has a recording in the current language, else null (subtitles only). */
  const recordingNow = (lineId: LostSignalLineId): DfVoiceId | null => {
    const lang = getLanguage();
    const slot = lostSignalLine(lineId).recordingId as DfVoiceId;
    return hasRecording(slot, lang) ? slot : null;
  };

  /**
   * Plays the recording of a Lost Signal line in the current language on its configured routing. Returns
   * null without a sample player, or when the current language has no enabled file (never the other
   * language), or when the sample is missing, blocked or not loaded.
   * `onEnded` is dropped when the audio was interrupted meanwhile (epoch guard).
   */
  const startLine = (
    lineId: LostSignalLineId,
    gain: number | undefined,
    onEnded: () => void,
    extra: Partial<DfPlayOptions> = {},
  ): DfSampleHandle | null => {
    if (samples === undefined || disposed) return null;
    const recording = recordingNow(lineId);
    if (recording === null) return null;
    const id = recording as DfVoiceId;
    const myEpoch = epoch;
    try {
      return samples.play(id, {
        routing: pres.audio.routing[id],
        ...(gain !== undefined ? { gain } : {}),
        ...extra,
        onEnded: () => {
          if (myEpoch === epoch) onEnded();
        },
      });
    } catch {
      return null;
    }
  };

  const recIdOf = (lineId: LostSignalLineId): DfVoiceId => lostSignalLine(lineId).recordingId as DfVoiceId;

  /** A gate or reaction waits for the recording at most this long (its length plus a margin). */
  const waitCapMs = (handle: DfSampleHandle, recId: DfVoiceId): number =>
    (handle.durationMs > 0 ? handle.durationMs : pres.narrative.fallbackMs[recId]) + VOICE_GATE_MARGIN_MS;

  // -------------------------------------------------------------------------
  // Procedural fallback of the horror, scene and finale effects (Block 08-B)
  // -------------------------------------------------------------------------
  /** End time (controller clock, ms) of each live procedural handle. A stopped handle is removed. */
  const proceduralEnds = new Map<DfSampleHandle, number>();
  /**
   * Synthesizes `id` through the shared scope when its recording could not play. Returns a handle with the same
   * shape as a sample handle (stop, duration), so concurrency, scenes and cancellation stay on their original
   * paths. Null when disabled, without a scope, muted, suspended or on any error (nothing waits for it).
   */
  const playProcedural = (id: DfProceduralId, absoluteGain: number | undefined, durationMs?: number): DfSampleHandle | null => {
    if (deps.proceduralHorror !== true || audioScope === null || disposed) return null;
    try {
      const recipe = proceduralHorrorRecipe(id, durationMs);
      if (recipe === null) return null;
      const level = proceduralHorrorLevel(id, recipe, absoluteGain ?? pres.audio.gains[id] ?? 0, STATIC_SCOPE_MAX_GAIN);
      if (level <= 0) return null;
      const cue = audioScope.play(recipe, { gain: level });
      if (cue === null) return null;
      const handle: DfSampleHandle = {
        id,
        durationMs: recipe.durationMs,
        clipDurationMs: recipe.durationMs,
        stop: () => {
          proceduralEnds.delete(handle);
          guarded(() => cue.stop());
        },
        setGain: () => undefined,
        setLowpass: () => undefined,
      };
      proceduralEnds.set(handle, clock.now() + recipe.durationMs);
      return handle;
    } catch {
      return null;
    }
  };
  /** Stops every live procedural effect (pause, language change, exit), like `samples.stopAll()` for recordings. */
  const stopProcedural = (): void => {
    for (const handle of [...proceduralEnds.keys()]) guarded(() => handle.stop());
    proceduralEnds.clear();
  };
  /** True while a sample or procedural handle still sounds. */
  const handleSounding = (handle: DfSampleHandle): boolean => {
    const end = proceduralEnds.get(handle);
    if (end !== undefined) {
      if (clock.now() < end) return true;
      proceduralEnds.delete(handle);
      return false;
    }
    return samples !== undefined && samples.isPlaying(handle.id);
  };

  const playSfx = (id: DfSfxId, options: { gain?: number; routing?: 'radio' | 'supernatural' } = {}): DfSampleHandle | null => {
    if (samples === undefined || disposed) return null;
    let handle: DfSampleHandle | null = null;
    try {
      handle = samples.play(id, { routing: options.routing ?? pres.audio.routing[id], ...(options.gain !== undefined ? { gain: options.gain } : {}) });
    } catch {
      handle = null;
    }
    return handle ?? playProcedural(id, options.gain);
  };

  const preloadSamples = (): void =>
    guarded(() => {
      if (samples === undefined) return;
      // Only the voice slots that have a recording in the current language (never the other language).
      const lang = getLanguage();
      samples.preload([...DF_VOICE_IDS.filter((id) => hasRecording(id, lang)), ...DF_SFX_IDS]);
    });

  const showLine = (lineId: LostSignalLineId | null, audible: boolean): void => {
    narrativeLine = lineId === null ? null : { lineId, audible };
  };

  // -------------------------------------------------------------------------
  // Continuous ambience
  // -------------------------------------------------------------------------

  const stopLayer = (id: AmbienceLayerId): void => {
    const entry = layers.get(id);
    if (entry === undefined) return;
    layers.delete(id);
    for (const handle of entry.handles) guarded(() => handle.stop());
  };

  const stopAmbience = (): void => {
    for (const id of AMBIENCE_LAYER_IDS) stopLayer(id);
  };

  const updateAmbience = (nowMs: number): void =>
    guarded(() => {
      const state = holder.current;
      const settings = settingsNow();
      const active = !pausedNow();
      const amb = dfAmbienceFor(state, settings);
      if (active) {
        const key = amb.captions.join('|');
        if (key !== lastAmbientCaptions) {
          lastAmbientCaptions = key;
          for (const text of amb.captions) ambientCaption(text === '[static]' ? 'df-static' : `df-amb-${text}`, text);
        }
      }
      // The tuning static level comes straight from the calibrated static curve (see the header):
      // no legacy strength curve and no second scaling. It sounds only while tuning.
      const staticSpec = settings.reducedDistortion ? TUNING_STATIC_SOFT : AMBIENCE_LAYERS.tuning;
      const staticPeak = staticSpec.recipe.layers[0]?.peak ?? 0;
      const tuningStatic =
        state.session === 'playing' && state.phase === 'tuning'
          ? staticScopeLevel(mixNow().staticGain, staticPeak)
          : 0;
      const levels = ambienceLevels(amb, settings.reducedDistortion, tuningStatic);
      // The sampled horror replaces the procedural horror layers; only the tuning static remains.
      const proceduralHorror = samples === undefined;
      const staticOn = pres.effects.ambientStatic;
      for (const id of AMBIENCE_LAYER_IDS) {
        let level = active ? levels[id] : 0;
        if (id === 'tuning') level = staticOn ? level : 0;
        else if (!proceduralHorror) level = 0;
        if (level <= 0) {
          stopLayer(id);
          continue;
        }
        if (audioScope === null) continue;
        const entry = layers.get(id);
        if (entry !== undefined && nowMs < entry.nextAt) continue;
        const spec = id === 'tuning' && settings.reducedDistortion ? TUNING_STATIC_SOFT : AMBIENCE_LAYERS[id];
        const handle = audioScope.play(spec.recipe, { gain: level });
        const target: LayerEntry = entry ?? { handles: [], nextAt: 0 };
        if (handle !== null) {
          target.handles.push(handle);
          if (target.handles.length > 3) target.handles.shift();
        }
        target.nextAt = nowMs + spec.intervalMs;
        layers.set(id, target);
      }
    });

  // -------------------------------------------------------------------------
  // Flow phase and snapshot pieces
  // -------------------------------------------------------------------------

  const flowNow = (): DfFlowPhase => {
    const s = holder.current;
    if (s.session === 'ready') return 'ready';
    if (s.session !== 'playing' || finale !== null) return 'finished';
    if (gate !== null) return gate.kind === 'errorReaction' ? 'reaction' : gate.kind;
    return roundPhaseOf(s);
  };

  const narrativeNow = (): DfNarrativeView | null => {
    const line = narrativeLine;
    if (line === null) return null;
    const lang = getLanguage();
    const entry = lostSignalLine(line.lineId);
    return {
      id: line.lineId,
      text: lineTextFor(line.lineId, lang),
      speaker: entry.anonymous ? null : (SPEAKER_NAMES[entry.speaker] ?? null),
      lang,
      forced: !line.audible || settingsNow().muted === true,
    };
  };

  const finaleView = (f: FinaleSession): DfFinaleView => {
    const runner = f.runner;
    const current = runner === null ? f.timeline[0] : runner.step;
    const complete = runner !== null && runner.done;
    return {
      kind: f.kind,
      stepId: current.id,
      complete,
      title: complete ? (current.title ?? null) : null,
      clue: complete && f.kind === 'victory' ? lineTextFor('victory', f.lang) : null,
      actions: complete ? (current.actions ?? []) : [],
      lang: f.lang,
    };
  };

  // -------------------------------------------------------------------------
  // Publishing
  // -------------------------------------------------------------------------

  const currentStatus = (): string => {
    // The integrated cabinet asks for the Spanish live region in Spanish (`localizeStatus`); the original English
    // text stays the default and the English source of truth.
    const localize = deps.localizeStatus === true;
    if (finale !== null) {
      const view = finaleView(finale);
      return localize && view.lang === 'es'
        ? finaleStatusTextEs(view, holder.current.score)
        : finaleStatusText(view, holder.current.score);
    }
    const lang = getLanguage();
    return localize && lang === 'es'
      ? statusTextEs(holder.current, pausedNow(), cfg)
      : statusText(holder.current, pausedNow(), cfg, lang);
  };

  const publishStatus = (): void => {
    const text = currentStatus();
    if (text === lastStatus) return;
    lastStatus = text;
    deps.onStatusChange?.(text);
  };

  const publishRender = (): void => {
    const state = holder.current;
    const isPaused = pausedNow();
    const lang = getLanguage();
    const view = finale === null ? null : finaleView(finale);
    const narrative = narrativeNow();
    const subtitles = getSubtitlesEnabled();
    const flow = flowNow();
    const key = [
      renderKey(state, isPaused, cfg),
      lang,
      dragging ? 1 : 0,
      flow,
      narrative === null ? '-' : `${narrative.id}|${narrative.forced ? 1 : 0}`,
      subtitles ? 1 : 0,
      flash !== null ? flash.button : '-',
      view === null ? '-' : `${view.stepId}|${view.complete ? 1 : 0}`,
    ].join('#');
    if (key === lastKey) return;
    lastKey = key;
    deps.onRender?.({
      state,
      paused: isPaused,
      language: lang,
      finale: view,
      dragging,
      flow,
      clarity: clarityOf(state, cfg),
      narrative,
      subtitlesEnabled: subtitles,
      flash: flash !== null ? flash.button : null,
    });
  };

  // -------------------------------------------------------------------------
  // Dial drag
  // -------------------------------------------------------------------------

  const endDrag = (): void => {
    dragging = false;
  };

  const canTune = (): boolean =>
    started &&
    !disposed &&
    !pausedNow() &&
    gate === null &&
    holder.current.session === 'playing' &&
    holder.current.phase === 'tuning';

  // -------------------------------------------------------------------------
  // Gates (held ticks): incoming, prepare, error reaction
  // -------------------------------------------------------------------------

  const beginGate = (kind: GateKind, ms: number, handle: DfSampleHandle | null = null): void => {
    if (!(ms > 0)) return;
    gate = { kind, remainingMs: ms, handle };
  };

  const releaseGate = (): void => {
    const g = gate;
    gate = null;
    if (g === null) return;
    if (g.kind === 'errorReaction') {
      guarded(() => g.handle?.stop());
      showLine(null, false);
      afterErrorReaction();
    }
  };

  /** After a reaction to an error: a restarted tuning (connection failure) gets its incoming phase. */
  function afterErrorReaction(): void {
    const s = holder.current;
    if (s.session === 'playing' && s.phase === 'tuning') beginGate('incoming', pres.narrative.incomingMs);
  }

  const startErrorReaction = (errors: number): void => {
    const lineId: LostSignalLineId = errors === 1 ? 'error1' : 'error2';
    const recId = recIdOf(lineId);
    // A new tuning episode (connection failure) starts over; a wrong answer has none to end.
    endNarrative();
    const g: Gate = { kind: 'errorReaction', remainingMs: pres.narrative.reactionMs, handle: null };
    const handle = startLine(lineId, undefined, () => {
      if (gate === g) g.remainingMs = 0;
    });
    g.handle = handle;
    if (handle !== null) g.remainingMs = waitCapMs(handle, recId);
    showLine(lineId, handle !== null);
    if (g.remainingMs > 0) gate = g;
    else {
      showLine(null, false);
      afterErrorReaction();
    }
  };

  /**
   * Confirmation after a correct round (task 3.24). The procedural electronic confirmation (`df-recovered`)
   * is played by the transition plan (`dfCuesFor`) and is never duplicated here.
   *   round 1  `maya-response-ok` once per run (text fallback when it cannot play), then advance;
   *   round 2  nothing else: advance as soon as the engine allows;
   *   round 3  `confirmations.r3SilenceMs` of silence after the confirmation, then advance;
   *   round 4  a `confirmations.r4TransitionMs` quiet procedural transition after the confirmation, then advance.
   * No step waits for a voice that does not play. The engine's own minimum readable interval still applies.
   */
  const startCorrectReaction = (round: number): void => {
    const r: CorrectReaction = { handle: null, remainingMs: 0, done: true, transition: null, elapsedMs: 0, transitionPending: false };
    correctReaction = r;
    const confirmation = recipeEnvelopeMs(DF_RECIPES['df-recovered']);
    if (round === 1) {
      if (responseOkPlayed) return;
      responseOkPlayed = true;
      const lineId: LostSignalLineId = 'correct';
      r.remainingMs = pres.narrative.reactionMs;
      const handle = startLine(lineId, undefined, () => {
        if (correctReaction === r) r.done = true;
      });
      r.handle = handle;
      if (handle !== null) r.remainingMs = waitCapMs(handle, recIdOf(lineId));
      r.done = r.remainingMs <= 0;
      showLine(lineId, handle !== null);
    } else if (round === 3) {
      r.remainingMs = confirmation + pres.narrative.confirmations.r3SilenceMs;
      r.done = r.remainingMs <= 0;
    } else if (round === 4) {
      r.remainingMs = confirmation + pres.narrative.confirmations.r4TransitionMs;
      r.transitionPending = pres.narrative.confirmations.r4TransitionMs > 0;
      r.done = r.remainingMs <= 0;
    }
  };

  const stopTransition = (r: CorrectReaction): void => {
    const t = r.transition;
    r.transition = null;
    r.transitionPending = false;
    if (t !== null) guarded(() => t.stop());
  };

  const clearCorrectReaction = (): void => {
    const r = correctReaction;
    correctReaction = null;
    if (r === null) return;
    guarded(() => r.handle?.stop());
    stopTransition(r);
    if (narrativeLine?.lineId === 'correct') showLine(null, false);
  };

  const reactionFrame = (delta: number): void => {
    const r = correctReaction;
    if (r === null) return;
    if (holder.current.phase !== 'roundComplete') {
      clearCorrectReaction();
      return;
    }
    r.elapsedMs += delta;
    // Round 4: the quiet transition starts when the electronic confirmation has ended.
    if (r.transitionPending && r.elapsedMs >= recipeEnvelopeMs(DF_RECIPES['df-recovered'])) {
      r.transitionPending = false;
      guarded(() => {
        r.transition = audioScope?.play(AMBIENCE_LAYERS.presence.recipe, { gain: R4_TRANSITION_GAIN }) ?? null;
      });
    }
    if (!r.done) {
      r.remainingMs -= delta;
      if (r.remainingMs <= 0) {
        r.done = true;
        stopTransition(r);
      }
    }
    // The engine ignores `advance` until its minimum interval has passed; keep asking.
    if (r.done) apply({ kind: 'advance' });
  };

  // -------------------------------------------------------------------------
  // Round line (narrative)
  // -------------------------------------------------------------------------

  function stopNarrativeClip(n: NarrativeSession): void {
    n.token += 1;
    const handle = n.handle;
    n.handle = null;
    n.playing = false;
    n.kind = null;
    if (handle !== null) guarded(() => handle.stop());
  }

  function stopScene(n: NarrativeSession): void {
    const scene = n.scene;
    n.scene = null;
    if (scene === null) return;
    for (const handle of scene.handles) guarded(() => handle.stop());
    scene.handles.clear();
  }

  function endNarrative(): void {
    const n = nar;
    nar = null;
    if (n !== null) {
      stopNarrativeClip(n);
      stopScene(n);
      if (narrativeLine?.lineId === n.lineId) showLine(null, false);
    }
  }

  const isSamRecording = (recId: DfVoiceId): boolean => recId === 'sam-round-04';

  const freshPlanner = (n: NarrativeSession): NarrativePlannerState =>
    createNarrativePlanner(n.seed, n.round, isSamRecording(n.recId));

  const tuningFor = (n: NarrativeSession) => narrativeTuningFrom(pres.narrative, pres.narrative.fallbackMs[n.recId]);

  /** True when a recording could play: a sample player exists and the language has one. */
  const canPlayClip = (n: NarrativeSession): boolean =>
    samples !== undefined && recordingNow(n.lineId) !== null;

  /**
   * Clip length the fragment planner works with: the real length once a handle reported it, else the
   * configured estimate, else the shortest clip that still allows the longest fragment. A segment that
   * runs past the real end is cut by the sample player.
   */
  const planningClipMs = (n: NarrativeSession): number => {
    if (n.clipMs !== null && n.clipMs > 0) return n.clipMs;
    const estimate = pres.narrative.fallbackMs[n.recId];
    if (estimate > 0) return estimate;
    const longest = isSamRecording(n.recId) ? pres.narrative.samFragmentMaxMs : pres.narrative.fragmentMaxMs;
    return Math.ceil(longest / pres.narrative.fragmentMaxRatio);
  };

  const mixKey = (mix: VoiceMix): string => `${Math.round(mix.voiceGain * 1000)}|${Math.round(mix.lowpassHz / 10)}`;

  const learnClipLength = (n: NarrativeSession, handle: DfSampleHandle, wholeClip: boolean): void => {
    const real = handle.clipDurationMs ?? (wholeClip ? handle.durationMs : 0);
    if (real > 0) n.clipMs = real;
  };

  const toTextMode = (n: NarrativeSession): void => {
    stopNarrativeClip(n);
    n.mode = 'text';
    n.planner = freshPlanner(n);
    lastMixKey = '';
    showLine(n.lineId, false);
  };

  /**
   * Plays one fragment of the round recording. It starts with the gain and low-pass of the current
   * clarity (`initialGain`, `initialLowpassHz`), so the first frame already has the right mix. The
   * mix cache is reset for the new handle. False when no recording can play.
   */
  const playFragment = (n: NarrativeSession, segment: NarrativeSegment): boolean => {
    const mix = mixNow();
    n.token += 1;
    const token = n.token;
    const handle = startLine(
      n.lineId,
      undefined,
      () => {
        if (nar !== n || n.token !== token) return;
        n.playing = false;
      },
      {
        offsetMs: segment.offsetMs,
        durationMs: segment.durationMs,
        initialGain: mix.voiceGain,
        initialLowpassHz: mix.lowpassHz,
        edgeFadeMs: pres.narrative.fragmentEdgeFadeMs,
      },
    );
    if (handle === null) return false;
    n.mode = 'clip';
    n.handle = handle;
    n.kind = 'fragment';
    n.playing = true;
    learnClipLength(n, handle, false);
    lastMixKey = '';
    showLine(n.lineId, true);
    return true;
  };

  /** Plays the full message once from its start at the clear gain and low-pass (no artificial losses). */
  const playMessage = (n: NarrativeSession): boolean => {
    n.token += 1;
    const token = n.token;
    const handle = startLine(
      n.lineId,
      pres.audio.voiceClarity.maxVoiceGain,
      () => {
        if (nar !== n || n.token !== token) return;
        n.playing = false;
      },
      { initialLowpassHz: pres.audio.voiceClarity.lowpassMaxHz },
    );
    if (handle === null) return false;
    n.mode = 'clip';
    n.handle = handle;
    n.kind = 'message';
    n.playing = true;
    learnClipLength(n, handle, true);
    lastMixKey = '';
    showLine(n.lineId, true);
    return true;
  };

  /** Connection: the active fragment fades out and is released. */
  const fadeFragment = (n: NarrativeSession): void => {
    n.token += 1;
    const handle = n.handle;
    n.handle = null;
    n.playing = false;
    n.kind = null;
    if (handle !== null) guarded(() => handle.stop(pres.narrative.fragmentEdgeFadeMs));
  };

  /** Fades out an optional horror sample of this id (its guaranteed scene sound is about to start). */
  const fadeOutOptional = (id: HorrorId): void => {
    const entry = horrorHandles.get(id);
    if (entry === undefined) return;
    horrorHandles.delete(id);
    guarded(() => entry.handle.stop(pres.horror.sceneStopFadeMs));
  };

  /**
   * Starts one scene event with its absolute gain (no extra ducking). A sound that cannot play (no player,
   * muted, missing, blocked, English whisper) counts as ended at once, so nothing waits for it.
   */
  const startSceneEvent = (scene: SceneRun, event: PreMessageScene[number], nowMs: number): void => {
    const run: SceneEventRun = { startedAt: nowMs, played: false, handle: null, endedAt: null };
    scene.runs.push(run);
    fadeOutOptional(event.sfx);
    // The whisper is a language-specific voice slot: without a recording in the current language it counts as
    // ended at once (no request, never the other language).
    const noVoice = event.sfx === 'ambient-whisper' && !hasRecording('ambient-whisper', getLanguage());
    if (samples === undefined || disposed || (noVoice && deps.proceduralHorror !== true)) {
      run.endedAt = nowMs;
      return;
    }
    const myEpoch = epoch;
    let handle: DfSampleHandle | null = null;
    if (!noVoice) try {
      handle = samples.play(event.sfx, {
        routing: event.routing ?? pres.audio.routing[event.sfx],
        ...(event.gain !== undefined ? { gain: event.gain } : {}),
        ...(event.offsetMs !== undefined && event.offsetMs > 0 ? { offsetMs: event.offsetMs } : {}),
        ...(event.durationMs !== undefined && event.durationMs > 0 ? { durationMs: event.durationMs } : {}),
        onEnded: () => {
          if (myEpoch !== epoch) return;
          run.endedAt ??= clock.now();
          if (handle !== null) scene.handles.delete(handle);
        },
      });
    } catch {
      handle = null;
    }
    // No playable recording: synthesize the same segment length at the scene's own absolute gain.
    handle ??= playProcedural(event.sfx, event.gain, event.durationMs);
    if (handle === null) {
      run.endedAt = nowMs;
      return;
    }
    run.played = true;
    run.handle = handle;
    if (run.endedAt === null) scene.handles.add(handle);
  };

  /** Starts the guaranteed pre-message events of the round (once per session). */
  const startScenes = (n: NarrativeSession, nowMs: number): void => {
    if (n.scenesRan) return;
    n.scenesRan = true;
    let events: PreMessageScene = [];
    try {
      events = [...sceneFor(n.round)].sort((a, b) => a.atMs - b.atMs);
    } catch {
      events = [];
    }
    n.scene = { events, startedAt: nowMs, next: 0, handles: new Set(), runs: [] };
  };

  /**
   * Starts every scene event that is due, in order. The first starts at `atMs`; a later one starts
   * `afterPreviousMs` after the previous sound really ended (no gap when that sound never played).
   * Generic: it knows nothing about the content of a scene.
   */
  const advanceScene = (n: NarrativeSession, nowMs: number): void => {
    const scene = n.scene;
    if (scene === null) return;
    // A handle that is no longer playing (ended, stopped, dropped) does not hold the sequence.
    for (const run of scene.runs) {
      const handle = run.handle;
      if (handle !== null && run.endedAt === null && samples !== undefined && !handleSounding(handle)) {
        run.endedAt = nowMs;
        scene.handles.delete(handle);
      }
    }
    while (scene.next < scene.events.length) {
      const event = scene.events[scene.next];
      const prev = scene.next > 0 ? scene.runs[scene.next - 1] : null;
      let due: boolean;
      if (prev !== null && event.afterPreviousMs !== undefined) {
        due = prev.endedAt !== null && (!prev.played || nowMs - prev.endedAt >= event.afterPreviousMs);
      } else {
        due = nowMs - scene.startedAt >= event.atMs;
      }
      if (!due) break;
      scene.next += 1;
      startSceneEvent(scene, event, nowMs);
    }
  };

  /** True until the scene lets the message start (a voice lead after a sound started, or a gap after it ended). */
  const scenePendingOf = (n: NarrativeSession, nowMs: number): boolean => {
    const scene = n.scene;
    if (scene === null || scene.events.length === 0) return false;
    if (scene.next < scene.events.length) return true;
    const last = scene.events[scene.events.length - 1];
    const run = scene.runs[scene.runs.length - 1];
    if (!run.played) return false;
    if (last.voiceLeadMs !== undefined) return run.endedAt === null && nowMs - run.startedAt < last.voiceLeadMs;
    if (run.endedAt === null) return true;
    return nowMs - run.endedAt < (last.messageGapMs ?? 0);
  };
  const sceneActiveOf = (n: NarrativeSession): boolean => n.scene !== null && n.scene.handles.size > 0;

  /** The message starts: the last scene sound that keeps sounding ramps down to its under-voice level. */
  const duckScene = (n: NarrativeSession): void => {
    const scene = n.scene;
    if (scene === null || scene.events.length === 0) return;
    const last = scene.events[scene.events.length - 1];
    const run = scene.runs[scene.runs.length - 1];
    if (last.gainUnderVoice === undefined || run === undefined || run.handle === null || run.endedAt !== null) return;
    const handle = run.handle;
    const target = last.gainUnderVoice;
    guarded(() => handle.setGain(target, last.duckRampMs ?? pres.narrative.sceneDuckRampMs));
  };

  const beginNarrative = (s: Readonly<DeadFrequencyState>): NarrativeSession | null => {
    const lineId = roundLineId(s.round);
    if (lineId === undefined) return null;
    const recId = recIdOf(lineId);
    const n: NarrativeSession = {
      lineId,
      recId,
      seed: s.rngSeed,
      round: s.round,
      mode: 'text',
      planner: createNarrativePlanner(s.rngSeed, s.round, isSamRecording(recId)),
      handle: null,
      kind: null,
      playing: false,
      clipMs: null,
      connectedAt: null,
      token: 0,
      scene: null,
      scenesRan: false,
    };
    // A remount that starts already locked counts as connected now.
    if (s.phase === 'stabilized') n.connectedAt = clock.now();
    nar = n;
    n.mode = canPlayClip(n) ? 'clip' : 'text';
    showLine(lineId, false);
    return n;
  };

  /**
   * Applies the clarity mix to the playing fragment: gain and low-pass follow `voiceMix` through
   * ramps of `narrative.clarityRampMs`. The full message keeps its fixed clear values.
   */
  const applyVoiceMix = (n: NarrativeSession): void => {
    const handle = n.handle;
    if (handle === null || !n.playing || n.kind !== 'fragment') return;
    const mix = mixNow();
    const key = mixKey(mix);
    if (key === lastMixKey) return;
    lastMixKey = key;
    guarded(() => {
      handle.setGain(mix.voiceGain, pres.narrative.clarityRampMs);
      handle.setLowpass(mix.lowpassHz, pres.narrative.clarityRampMs);
    });
  };

  /** A recording that became available while still tuning replaces the text mode. */
  const probeClip = (n: NarrativeSession): void => {
    const now = clock.now();
    const probe = createNarrativePlanner(n.seed, n.round, isSamRecording(n.recId));
    const segment = planFragment(probe, planningClipMs(n), tuningFor(n));
    if (!playFragment(n, segment)) return;
    n.planner = { ...probe, stage: 'fragment', index: 1, segment, stageEndsAtMs: now + segment.durationMs };
  };

  const runNarrative = (): void => {
    if (!started || disposed || paused) return;
    const s = holder.current;
    if (s.session !== 'playing' || gate !== null) return;
    if (s.phase !== 'tuning' && s.phase !== 'stabilized') {
      if (nar !== null) endNarrative();
      return;
    }
    const n = nar ?? beginNarrative(s);
    if (n === null) return;
    if (n.mode === 'text' && n.connectedAt === null && canPlayClip(n)) probeClip(n);
    // Block 08-B: without a round recording the planner stays in text mode, which never runs the guaranteed
    // pre-message scene. With the procedural fallback the scene starts at the connection, as in clip mode,
    // and the end of the text waits until the scene released the message and stopped sounding.
    const textScenes = deps.proceduralHorror === true && n.mode === 'text';
    if (textScenes && n.connectedAt !== null && !n.scenesRan) startScenes(n, clock.now());
    if (textScenes && n.textDoneHeld === true) {
      const now = clock.now();
      advanceScene(n, now);
      if (scenePendingOf(n, now) || sceneActiveOf(n)) return;
      n.textDoneHeld = false;
      endNarrative();
      beginGate('prepare', pres.narrative.prepareMs);
      apply({ kind: 'narrativeDone' });
      return;
    }
    for (let guard = 0; guard < 8; guard += 1) {
      const now = clock.now();
      advanceScene(n, now);
      const plan = planNarrative(
        n.planner,
        {
          phase: s.phase,
          nowMs: now,
          clipDurationMs: n.mode === 'clip' ? planningClipMs(n) : null,
          connectedAtMs: n.connectedAt,
          messagePlaying: n.kind === 'message' && n.playing,
          scenePending: scenePendingOf(n, now),
          sceneActive: sceneActiveOf(n),
        },
        tuningFor(n),
      );
      n.planner = plan.state;
      if (plan.actions.length === 0) break;
      let finished = false;
      for (const action of plan.actions) {
        if (action.type === 'fragment' && action.segment !== undefined) {
          if (!playFragment(n, action.segment)) toTextMode(n);
        } else if (action.type === 'fadeFragment') {
          fadeFragment(n);
        } else if (action.type === 'startScenes') {
          startScenes(n, now);
        } else if (action.type === 'playMessage') {
          if (!playMessage(n)) toTextMode(n);
          else duckScene(n);
        } else if (action.type === 'start') {
          showLine(n.lineId, false);
        } else if (action.type === 'narrativeDone') {
          finished = true;
        }
      }
      if (finished) {
        const now = clock.now();
        if (textScenes && n.scene !== null && (scenePendingOf(n, now) || sceneActiveOf(n))) {
          // The procedural scene is still sounding: hold the end of the text until it is over.
          n.textDoneHeld = true;
          return;
        }
        endNarrative();
        beginGate('prepare', pres.narrative.prepareMs);
        apply({ kind: 'narrativeDone' });
        return;
      }
    }
    applyVoiceMix(n);
  };

  /** Stops the narrative voice, restarts its planner and keeps the connection time (pause, language). */
  const resetNarrativePlay = (): void => {
    const n = nar;
    if (n === null) return;
    const messageStarted = n.planner.stage === 'message' || n.planner.stage === 'drain';
    stopNarrativeClip(n);
    n.planner = freshPlanner(n);
    n.mode = canPlayClip(n) ? 'clip' : 'text';
    if (n.scene !== null) {
      // Its sounds were stopped with everything else. A scene whose message has not started runs again.
      if (!messageStarted) n.scenesRan = false;
      n.scene = null;
    }
    lastMixKey = '';
  };

  // -------------------------------------------------------------------------
  // Horror
  // -------------------------------------------------------------------------

  const stopHorror = (): void => {
    for (const entry of horrorHandles.values()) guarded(() => entry.handle.stop(pres.audio.fadeOutMs));
    horrorHandles.clear();
  };

  const playHorror = (event: HorrorEvent): void => {
    if (samples === undefined) return;
    const id = event.id;
    ambientCaption(`df-horror-${id}`, `[${id.replace(/-/g, ' ')}]`);
    // The whisper recordings are per language; without one in this language the procedural (wordless) whisper
    // plays when enabled, otherwise only the caption shows.
    const noWhisperRecording = id === 'ambient-whisper' && !hasRecording('ambient-whisper', getLanguage());
    if (noWhisperRecording && deps.proceduralHorror !== true) return;
    if (horrorHandles.size >= Math.min(2, pres.horror.maxConcurrent) || horrorHandles.has(id)) return;
    const myEpoch = epoch;
    let handle: DfSampleHandle | null = null;
    if (!noWhisperRecording) {
      try {
        handle = samples.play(id, {
          routing: event.routing,
          gain: event.gain,
          fadeInMs: event.fadeInMs,
          onEnded: () => {
            if (myEpoch === epoch && handle !== null && horrorHandles.get(id)?.handle === handle) horrorHandles.delete(id);
          },
        });
      } catch {
        handle = null;
      }
    }
    // No playable recording: the same event, at the same time and level, synthesized.
    handle ??= playProcedural(id, event.gain);
    if (handle === null) return;
    // Concurrency follows the EFFECTIVE length of the playback (a partial or short clip), not the event.
    horrorHandles.set(id, { handle, endsAtMs: handle.durationMs > 0 ? clock.now() + handle.durationMs : null });
  };

  /** Time until the guaranteed scene of the round could start, in ms, or null when it cannot start soon. */
  const sceneStartsInMs = (s: Readonly<DeadFrequencyState>): number | null => {
    if (s.phase === 'stabilized' || (nar !== null && nar.connectedAt !== null)) return 0;
    if (s.phase === 'tuning' && s.holdMs > 0) return Math.max(0, cfg.lockHoldMs - s.holdMs);
    return null;
  };

  const horrorFrame = (): void =>
    guarded(() => {
      const s = holder.current;
      if (samples === undefined || !pres.effects.horrorSfx || s.session !== 'playing' || finale !== null) {
        stopHorror();
        return;
      }
      const phase = gate !== null ? 'gate' : s.phase;
      if (!horrorAllowedInPhase(phase)) stopHorror();
      if (horror === null || horrorRound !== s.round) {
        horrorRound = s.round;
        horror = createHorrorState(s.rngSeed, s.round, horrorParams);
      }
      const nowMs = clock.now();
      // Optional events play in the pauses between fragments. They are ducked only while narrative audio
      // really sounds (a fragment, its fade or the message) and the dialogue outranks horror. Scene
      // sounds are never ducked by this path. Feedback lines never overlap horror (gates, roundComplete).
      const voiceActive = nar !== null && narrativeVoiceActive(nar.planner, nowMs) && outranks('dialogue', 'horror');
      // Procedural events report no `onEnded`: release the ones whose sound has finished.
      for (const [id, entry] of [...horrorHandles]) {
        if (proceduralEnds.has(entry.handle) && !handleSounding(entry.handle)) horrorHandles.delete(id);
      }
      const active: HorrorActive[] = [...horrorHandles].map(([id, entry]) => ({ id, endsAtMs: entry.endsAtMs }));
      let sceneIds: HorrorId[] = [];
      try {
        sceneIds = sceneFor(s.round).map((e) => e.sfx);
      } catch {
        sceneIds = [];
      }
      const next = nextHorrorEvents(horror, { nowMs, phase, voiceActive, active, sceneIds, sceneStartsInMs: sceneStartsInMs(s) });
      horror = next.state;
      for (const event of next.events) playHorror(event);
    });

  // -------------------------------------------------------------------------
  // Victory and defeat
  // -------------------------------------------------------------------------

  const enterFinaleStep = (f: FinaleSession, stepInfo: FinaleStep): void => {
    const runner = f.runner;
    if (runner === null || finale !== f) return;
    switch (stepInfo.kind) {
      case 'silence':
        showLine(null, false);
        break;
      case 'voice': {
        const lineId = stepInfo.lineId;
        if (lineId === undefined) break;
        showLine(lineId, false);
        if (!stepInfo.audible) break;
        const handle = startLine(lineId, undefined, () => {
          if (finale !== f) return;
          runner.hold(false);
          runner.finishStep();
          publishStatus();
          publishRender();
        });
        if (handle !== null) {
          showLine(lineId, true);
          runner.hold(true);
        }
        break;
      }
      case 'sfx':
        playSfx(stepInfo.id as DfSfxId);
        break;
      default:
        showLine(null, false);
    }
  };

  const startFinale = (kind: 'victory' | 'defeat'): void => {
    if (finale !== null) return;
    endNarrative();
    stopHorror();
    clearCorrectReaction();
    gate = null;
    flash = null;
    endDrag();
    const lang = getLanguage();
    const options = {
      lang,
      tuning: { ...DEFAULT_FINALE_TUNING, silenceMs: pres.narrative.victorySilenceMs },
    };
    // The finale voice of this kind must have a recording in this language; otherwise the original timed-text path.
    const audioOn = samples !== undefined && hasRecording(kind === 'victory' ? 'julian-final' : 'maya-defeat', lang);
    const timeline = kind === 'victory' ? victoryTimeline(audioOn, options) : defeatTimeline(audioOn, options);
    const f: FinaleSession = { kind, lang, timeline, runner: null };
    finale = f;
    f.runner = createFinaleRunner(timeline, (stepInfo) => enterFinaleStep(f, stepInfo));
    f.runner.start();
    publishStatus();
    publishRender();
  };

  // -------------------------------------------------------------------------
  // Audio interruption (pause, language change)
  // -------------------------------------------------------------------------

  /** Stops every sample and invalidates pending `onEnded` callbacks. Timers keep their text fallback. */
  const interruptAudio = (): void => {
    epoch += 1;
    guarded(() => samples?.stopAll());
    stopProcedural();
    horrorHandles.clear();
    resetNarrativePlay();
    if (gate !== null && gate.kind === 'errorReaction') {
      gate.handle = null;
      gate.remainingMs = Math.min(gate.remainingMs, pres.narrative.reactionMs);
    }
    if (correctReaction !== null) {
      correctReaction.handle = null;
      correctReaction.remainingMs = Math.min(correctReaction.remainingMs, pres.narrative.reactionMs);
      correctReaction.done = correctReaction.remainingMs <= 0;
    }
  };

  // -------------------------------------------------------------------------
  // Engine feeding
  // -------------------------------------------------------------------------

  const handleChange = (before: DeadFrequencyState, after: DeadFrequencyState): void => {
    if (before.session === after.session) return;
    if (after.session === 'playing') {
      if (run.startNotified) return;
      run.startNotified = true;
      discardDelta = true;
      // The Start gesture: create or resume the sample context here, synchronously.
      guarded(() => samples?.unlock());
      syncMaster();
      preloadSamples();
      deps.onStart();
      // The ready screen (and its Start button) goes away; keep keyboard focus inside the view.
      guarded(() => deps.focusView?.());
    } else if (after.session === 'won') {
      if (!run.endNotified) {
        run.endNotified = true;
        // The win callback (and so the single win emission) runs before any presentation.
        deps.onWin(holder.current.score);
      }
      startFinale('victory');
    } else if (after.session === 'lost') {
      if (run.endNotified) return;
      run.endNotified = true;
      deps.onLost?.();
      startFinale('defeat');
    }
  };

  /** Round flow around one engine transition (gates, reactions, connection time). Presentation only. */
  const flowOnTransition = (before: DeadFrequencyState, after: DeadFrequencyState): void => {
    if (after.session !== 'playing') return;
    if (connectedEvent(before, after) && nar !== null) nar.connectedAt = clock.now();
    if (before.session === 'ready') {
      beginGate('incoming', pres.narrative.incomingMs);
    } else if (before.phase === 'roundComplete' && after.phase === 'tuning') {
      clearCorrectReaction();
      beginGate('incoming', pres.narrative.incomingMs);
    }
    if (after.errors > before.errors) startErrorReaction(after.errors);
    if (after.phase === 'roundComplete' && before.phase !== 'roundComplete') startCorrectReaction(after.round);
    // A lit cue silences the reaction voices when patterns outrank feedback (`audio.priorities`).
    const lit = after.playback !== null ? after.playback.cue : null;
    if (lit !== null && outranks('patterns', 'feedback')) {
      guarded(() => {
        gate?.handle?.stop();
        correctReaction?.handle?.stop();
      });
    }
  };

  /** Feeds one input to the engine, then maps the transition to sound, callbacks and output. */
  function apply(input: DeadFrequencyInput): void {
    const before = holder.current;
    const after = step(before, input, cfg);
    if (after === before) return;
    holder.current = after;
    if (dragging && (after.session !== 'playing' || after.phase !== 'tuning')) endDrag();
    executePlan(before, after);
    handleChange(before, after);
    guarded(() => flowOnTransition(before, after));
    updateAmbience(clock.now());
    if (input.kind !== 'tick') guarded(runNarrative);
    publishStatus();
    publishRender();
  }

  /** Player input is accepted only while running, not paused and outside a held gate. */
  const act = (input: DeadFrequencyInput): void => {
    if (!started || disposed || pausedNow()) return;
    if (gate !== null && input.kind !== 'start') return;
    apply(input);
  };

  const pressSignal = (button: SignalId): void => {
    if (!started || disposed || pausedNow() || gate !== null) return;
    const before = holder.current;
    apply({ kind: 'press', button });
    // The button lights while its procedural sound plays.
    if (holder.current.buffer.length > before.buffer.length) {
      flash = { button, remainingMs: pres.buttons.litMs };
    }
    publishRender();
  };

  const enterAction = (): void => {
    if (!started || disposed || finale !== null) return;
    const phase = holder.current.phase;
    if (holder.current.session === 'ready') act({ kind: 'start' });
    else if (phase === 'roundComplete') act({ kind: 'advance' });
    else act({ kind: 'confirm' });
  };

  const spaceAction = (): void => {
    if (!started || disposed || finale !== null) return;
    if (holder.current.phase === 'roundComplete') act({ kind: 'advance' });
  };

  function start(): void {
    if (started || disposed) return;
    started = true;

    if (deps.audio !== undefined) {
      try {
        audioScope = deps.audio.createScope();
      } catch {
        audioScope = null;
      }
    }

    const updatePause = (): void => {
      const next = pauseFlags.windowBlurred || pauseFlags.hidden || pauseFlags.focusOut;
      if (next === paused) return;
      paused = next;
      discardDelta = true;
      shiftHeld.clear();
      if (paused) {
        endDrag();
        guarded(() => audioScope?.stopAll());
        layers.clear();
        cancelVoice();
        interruptAudio();
      } else if (finale?.runner != null) {
        // A finale step that lost its audio starts again from its beginning.
        finale.runner.restartStep();
      }
      publishStatus();
      publishRender();
    };

    const capture = createInputCapture<DfKeyAction, 'none'>({
      target: deps.keyTarget,
      ...(deps.windowTarget !== undefined ? { windowTarget: deps.windowTarget } : {}),
      ...(deps.documentTarget !== undefined ? { documentTarget: deps.documentTarget } : {}),
      bindings: { shell: {}, game: DF_KEY_BINDINGS },
      onAction: (action, info) => {
        if (action === 'shift') {
          if (info.phase === 'down') shiftHeld.add(info.code);
          else shiftHeld.delete(info.code);
          return;
        }
        if (info.phase !== 'down') return;
        const isFineTuning = action === 'tuneFineUp' || action === 'tuneFineDown';
        const isTuning = action === 'tuneDown' || action === 'tuneUp' || isFineTuning;
        // Auto-repeat counts as a deliberate press only for tuning (see the header comment).
        if (info.repeat && !isTuning) return;
        if (isFineTuning) {
          // Fine keys always move exactly 1 Tuning_Unit; Shift does not change it.
          act({ kind: 'tune', delta: action === 'tuneFineUp' ? FINE_TUNING_STEP : -FINE_TUNING_STEP });
        } else if (isTuning) {
          const amount = shiftHeld.size > 0 ? cfg.tuningLargeStep : cfg.tuningStep;
          act({ kind: 'tune', delta: action === 'tuneUp' ? amount : -amount });
        } else if (isSignalAction(action)) {
          pressSignal(action);
        } else if (action === 'undo') {
          act({ kind: 'undo' });
        } else if (action === 'clear') {
          act({ kind: 'clear' });
        } else if (action === 'replay') {
          act({ kind: 'replay' });
        } else if (action === 'enter') {
          enterAction();
        } else if (action === 'space') {
          spaceAction();
        }
      },
    });

    const win = deps.windowTarget;
    const doc = deps.documentTarget;
    const onWindowBlur = (): void => {
      pauseFlags.windowBlurred = true;
      updatePause();
    };
    const onWindowFocus = (): void => {
      pauseFlags.windowBlurred = false;
      updatePause();
    };
    const onVisibility = (): void => {
      pauseFlags.hidden = doc?.visibilityState === 'hidden';
      updatePause();
    };
    win?.addEventListener('blur', onWindowBlur);
    win?.addEventListener('focus', onWindowFocus);
    doc?.addEventListener('visibilitychange', onVisibility);

    setFocusOutImpl = (value) => {
      pauseFlags.focusOut = value;
      updatePause();
    };

    const loop = createLoopDriver({
      clock,
      ...(deps.requestFrame !== undefined ? { requestFrame: deps.requestFrame } : {}),
      ...(deps.cancelFrame !== undefined ? { cancelFrame: deps.cancelFrame } : {}),
      onFrame: ({ deltaMs }) => {
        const delta = discardDelta ? 0 : deltaMs;
        discardDelta = false;
        syncMaster();
        if (!paused && delta > 0) {
          if (flash !== null) {
            flash.remainingMs -= delta;
            if (flash.remainingMs <= 0) flash = null;
          }
          if (holder.current.session === 'playing') {
            if (gate !== null) {
              gate.remainingMs -= delta;
              if (gate.remainingMs <= 0) releaseGate();
            } else {
              // The engine caps each tick (maxTickMs), so a long frame can never cause a burst.
              apply({ kind: 'tick', dtMs: delta });
            }
            if (holder.current.session === 'playing') {
              reactionFrame(delta);
              guarded(runNarrative);
              horrorFrame();
            }
          } else if (finale?.runner != null) {
            finale.runner.advance(delta);
          }
        }
        updateAmbience(clock.now());
        publishStatus();
        publishRender();
      },
    });

    guarded(() => deps.focusView?.());
    // A state that is already won or lost (a view remount) shows the presentation without a second callback.
    if (holder.current.session === 'won') startFinale('victory');
    else if (holder.current.session === 'lost') startFinale('defeat');
    publishStatus();
    publishRender();
    loop.start();

    teardown = () => {
      loop.stop();
      capture.dispose();
      win?.removeEventListener('blur', onWindowBlur);
      win?.removeEventListener('focus', onWindowFocus);
      doc?.removeEventListener('visibilitychange', onVisibility);
      setFocusOutImpl = null;
      shiftHeld.clear();
      endDrag();
      stopAmbience();
      guarded(() => audioScope?.stopAll());
      guarded(() => audioScope?.dispose());
      audioScope = null;
      layers.clear();
    };
  }

  return {
    start,
    dispose() {
      if (disposed) return;
      disposed = true;
      epoch += 1;
      cancelVoice();
      finale = null;
      gate = null;
      correctReaction = null;
      flash = null;
      const n = nar;
      nar = null;
      if (n !== null) n.token += 1;
      horrorHandles.clear();
      const release = teardown;
      teardown = null;
      release?.();
      endDrag();
      // Retry and exit: stop every sample, drop pending decodes (generation token), release the context.
      guarded(() => samples?.stopAll(0, true));
      stopProcedural();
      guarded(() => samples?.dispose());
    },
    setFocusOut(value) {
      setFocusOutImpl?.(value);
    },
    startRun: () => act({ kind: 'start' }),
    tune: (delta) => act({ kind: 'tune', delta }),
    press: (button) => pressSignal(button),
    undo: () => act({ kind: 'undo' }),
    clear: () => act({ kind: 'clear' }),
    replay: () => act({ kind: 'replay' }),
    confirm: () => act({ kind: 'confirm' }),
    advance: () => act({ kind: 'advance' }),
    dialPointerDown(angleDeg) {
      if (!canTune() || !Number.isFinite(angleDeg)) return;
      dragging = true;
      virtualAngle = dialAngleDeg(holder.current.tuner);
      lastPointerAngle = angleDeg;
      publishRender();
    },
    dialPointerMove(angleDeg) {
      if (!dragging) return;
      if (!canTune()) {
        endDrag();
        publishRender();
        return;
      }
      if (!Number.isFinite(angleDeg)) return;
      const change = wrapDeg(angleDeg - lastPointerAngle);
      lastPointerAngle = angleDeg;
      virtualAngle = Math.min(DIAL_MAX_DEG, Math.max(DIAL_MIN_DEG, virtualAngle + change));
      const tuner = holder.current.tuner;
      const delta = normalizedFromAngle(virtualAngle, tuner) - tuner;
      if (delta !== 0) act({ kind: 'tune', delta });
    },
    dialPointerUp() {
      if (!dragging) return;
      endDrag();
      publishRender();
    },
    dialPointerCancel() {
      if (!dragging) return;
      endDrag();
      publishRender();
    },
    isDragging: () => dragging,
    setLanguage(lang) {
      const before = getLanguage();
      setSessionLanguage(lang);
      if (disposed) return;
      if (getLanguage() !== before && started) {
        // The next line follows the new language: stop the current voice, keep the flow.
        interruptAudio();
        if (finale === null) preloadSamples();
      }
      if (started) {
        publishStatus();
        publishRender();
      }
    },
    setSubtitles(enabled) {
      setSubtitlesEnabled(enabled);
      if (started && !disposed) publishRender();
    },
    getState: () => holder.current,
    isPaused: pausedNow,
    getFinale: () => (finale === null ? null : finaleView(finale)),
    getFlow: flowNow,
    getNarrative: narrativeNow,
  };
}
