/**
 * DF Lost Signal narrative audio planner (pure, Req 31.16 to 31.19, 33.21; task 3.23).
 *
 * The planner never touches audio or the clock. Each tick it receives what the controller
 * observes and returns actions plus the next planner state. Knob movement (clarity) is not an
 * input, so it can never restart a fragment.
 *
 * While tuning the round line is heard as intermittent fragments: a fragment (500 to 1200 ms, Sam
 * 250 to 550 ms, at most 55% of the clip) followed by a pause (2000 to 4000 ms), repeated. Offsets
 * and lengths come from a deterministic hash of (seed, round, fragment index), never from
 * `Math.random`. A fragment starts at a varied offset, avoids the clip start, and never repeats
 * the previous segment. The static keeps running during the pauses (it is a separate source), and
 * `voiceActive` tells the horror scheduler when the voice is silent.
 *
 * When the dial stabilizes (connected) the planner runs this sequence once:
 *   a. fade out the active fragment (`fadeFragment`), then stop planning fragments;
 *   b. run the guaranteed pre-message scene events of the round (`startScenes`, data owned by
 *      `preMessageScene` / `narrative.scenes`); `scenePending` stays true until the scene lets the
 *      message start (a voice lead after a sound started, or a gap after the last sound ended);
 *   c. play the full message once, from its start (`playMessage`; the controller fixes the gain and
 *      low-pass at their clear values);
 *   d. wait for the message to end and for any scene audio (breathing) still sounding;
 *   e. emit `narrativeDone`.
 * A distorted line is never finished first and then replayed.
 *
 * Without audio the text is shown for `fallbackTextMs` and `narrativeDone` follows once the
 * connection exists and that time has elapsed.
 */

import { mixSeed } from '../../shared/rng';
import { DF_PRESENTATION_CONFIG } from './presentationConfig';
import type { DfPresentationConfig, DfSfxId } from './presentationConfig';

export type NarrativePhase = 'tuning' | 'stabilized' | (string & {});

// ---------------------------------------------------------------------------
// Voice and static mix (linear voice curves, exponent static curve)
// ---------------------------------------------------------------------------

export interface VoiceMixParams {
  readonly voiceGainMin: number;
  readonly voiceGainMax: number;
  readonly gainExponent: number;
  readonly lowpassMinHz: number;
  readonly lowpassMaxHz: number;
  readonly filterExponent: number;
  readonly staticGainMin: number;
  readonly staticGainMax: number;
  readonly staticExponent: number;
}

/** Builds the mix parameters from the audio section of the presentation config (single source of values). */
export function voiceMixParamsFrom(audio: DfPresentationConfig['audio']): VoiceMixParams {
  return Object.freeze({
    voiceGainMin: audio.voiceClarity.minVoiceGain,
    voiceGainMax: audio.voiceClarity.maxVoiceGain,
    gainExponent: audio.voiceClarity.gainExponent,
    lowpassMinHz: audio.voiceClarity.lowpassMinHz,
    lowpassMaxHz: audio.voiceClarity.lowpassMaxHz,
    filterExponent: audio.voiceClarity.filterExponent,
    staticGainMin: audio.staticGain.min,
    staticGainMax: audio.staticGain.max,
    staticExponent: audio.staticGain.exponent,
  });
}

export const DEFAULT_VOICE_MIX: VoiceMixParams = voiceMixParamsFrom(DF_PRESENTATION_CONFIG.audio);

export interface VoiceMix {
  /** Absolute voice level. */
  readonly voiceGain: number;
  /** Absolute static level at the output (same scale as `voiceGain`). */
  readonly staticGain: number;
  readonly lowpassHz: number;
}

/**
 * Maps clarity c (clamped to 0..1) to:
 *   voiceGain = min + (max - min) * c ^ gainExponent
 *   lowpassHz = lmin + (lmax - lmin) * c ^ filterExponent
 *   staticGain = smin + (smax - smin) * (1 - c) ^ staticExponent
 */
export function voiceMix(clarity: number, params: VoiceMixParams = DEFAULT_VOICE_MIX): VoiceMix {
  const c = Number.isFinite(clarity) ? Math.min(1, Math.max(0, clarity)) : 0;
  return {
    voiceGain: params.voiceGainMin + (params.voiceGainMax - params.voiceGainMin) * Math.pow(c, params.gainExponent),
    staticGain: params.staticGainMin + (params.staticGainMax - params.staticGainMin) * Math.pow(1 - c, params.staticExponent),
    lowpassHz: params.lowpassMinHz + (params.lowpassMaxHz - params.lowpassMinHz) * Math.pow(c, params.filterExponent),
  };
}

// ---------------------------------------------------------------------------
// Pre-message scene hook (data in `narrative.scenes`, task 3.24)
// ---------------------------------------------------------------------------

/**
 * One sound event of a guaranteed pre-message scene. Events run in order. The first starts `atMs`
 * after the scene starts. A later event starts `afterPreviousMs` after the previous one ENDED when
 * that is given (a gap that follows the real length of the previous sound), else `atMs` after the
 * scene started. An event whose sound could not play counts as ended at once, without a gap.
 */
export interface PreMessageSceneEvent {
  /** Start time in ms after the scene starts (used when `afterPreviousMs` is absent). */
  readonly atMs: number;
  /** Start this long after the previous event ended, in ms. */
  readonly afterPreviousMs?: number;
  readonly sfx: DfSfxId | 'ambient-whisper';
  /** Absolute level; default: the configured gain of the sample. No other gain is applied on top. */
  readonly gain?: number;
  readonly routing?: 'radio' | 'supernatural';
  /** Partial playback: start of the segment in ms (default 0). */
  readonly offsetMs?: number;
  /** Partial playback: segment length in ms. 0 or absent plays the full recording. */
  readonly durationMs?: number;
  /** Last event only: the full message starts this long after this event STARTED, while it keeps sounding. */
  readonly voiceLeadMs?: number;
  /** With `voiceLeadMs`: the level this event ramps to when the message starts. */
  readonly gainUnderVoice?: number;
  /** Ramp of that duck in ms (default: `narrative.sceneDuckRampMs`). */
  readonly duckRampMs?: number;
  /** Last event without `voiceLeadMs`: silence between its end and the start of the message, in ms. */
  readonly messageGapMs?: number;
}

export type PreMessageScene = readonly PreMessageSceneEvent[];

/**
 * Guaranteed events of a round that run after the dial stabilizes and before the full message,
 * built from `narrative.scenes` of the presentation config (round 1 has none).
 */
export function preMessageScene(round: number, cfg: Pick<DfPresentationConfig, 'narrative'> = DF_PRESENTATION_CONFIG): PreMessageScene {
  const steps = Number.isInteger(round) ? cfg.narrative.scenes[round as 1 | 2 | 3 | 4 | 5] : undefined;
  if (steps === undefined) return [];
  return steps.map((step, index): PreMessageSceneEvent => ({
    atMs: 0,
    ...(index > 0 ? { afterPreviousMs: step.gapBeforeMs } : {}),
    sfx: step.id,
    gain: step.gain,
    ...(step.offsetMs > 0 ? { offsetMs: step.offsetMs } : {}),
    ...(step.durationMs > 0 ? { durationMs: step.durationMs } : {}),
    ...(step.voiceLeadMs !== undefined ? { voiceLeadMs: step.voiceLeadMs } : {}),
    ...(step.gainUnderVoice !== undefined ? { gainUnderVoice: step.gainUnderVoice } : {}),
    ...(step.voiceLeadMs !== undefined ? { duckRampMs: cfg.narrative.sceneDuckRampMs } : {}),
    ...(step.gapAfterMs !== undefined ? { messageGapMs: step.gapAfterMs } : {}),
  }));
}

// ---------------------------------------------------------------------------
// Fragment planner
// ---------------------------------------------------------------------------

export interface NarrativeTuning {
  /** Text duration used when no clip is available. */
  readonly fallbackTextMs: number;
  readonly fragmentMinMs: number;
  readonly fragmentMaxMs: number;
  readonly samFragmentMinMs: number;
  readonly samFragmentMaxMs: number;
  readonly fragmentPauseMinMs: number;
  readonly fragmentPauseMaxMs: number;
  readonly fragmentMaxRatio: number;
  /** Time the planner waits for a fragment fade-out before it continues (`fragmentEdgeFadeMs`). */
  readonly fragmentEdgeFadeMs: number;
}

/** Builds the planner tuning from the narrative section of the presentation config. */
export function narrativeTuningFrom(
  narrative: DfPresentationConfig['narrative'],
  fallbackTextMs: number,
): NarrativeTuning {
  return Object.freeze({
    fallbackTextMs,
    fragmentMinMs: narrative.fragmentMinMs,
    fragmentMaxMs: narrative.fragmentMaxMs,
    samFragmentMinMs: narrative.samFragmentMinMs,
    samFragmentMaxMs: narrative.samFragmentMaxMs,
    fragmentPauseMinMs: narrative.fragmentPauseMinMs,
    fragmentPauseMaxMs: narrative.fragmentPauseMaxMs,
    fragmentMaxRatio: narrative.fragmentMaxRatio,
    fragmentEdgeFadeMs: narrative.fragmentEdgeFadeMs,
  });
}

export const DEFAULT_NARRATIVE_TUNING: NarrativeTuning = narrativeTuningFrom(
  DF_PRESENTATION_CONFIG.narrative,
  DF_PRESENTATION_CONFIG.narrative.fallbackMs['maya-round-01'],
);

/** A piece of the round clip: where it starts and how long it lasts, in ms. */
export interface NarrativeSegment {
  readonly offsetMs: number;
  readonly durationMs: number;
}

export type NarrativeStage =
  | 'idle'
  | 'fragment'
  | 'pause'
  | 'fading'
  | 'scenes'
  | 'message'
  | 'drain'
  | 'text'
  | 'done';

export type NarrativeActionType =
  | 'fragment' // play `segment` of the round clip (clarity gain and low-pass from its first frame)
  | 'fadeFragment' // connection: fade out the active fragment
  | 'startScenes' // run the pre-message scene events (the message follows once the scene releases it)
  | 'playMessage' // play the full message once from its start, at the clear gain and low-pass
  | 'start' // show the round line as text (no clip)
  | 'narrativeDone'; // send the `narrativeDone` input

export interface NarrativeAction {
  readonly type: NarrativeActionType;
  /** Only for `fragment`. */
  readonly segment?: NarrativeSegment;
}

export interface NarrativeInput {
  readonly phase: NarrativePhase;
  readonly nowMs: number;
  /** Duration of the round clip (or the best estimate), or null when there is no audio. */
  readonly clipDurationMs: number | null;
  /** When the connection happened, or null while not connected. */
  readonly connectedAtMs: number | null;
  /** True while the full message is audibly playing. */
  readonly messagePlaying: boolean;
  /** True while the scene has not yet released the message (events still to start, or its lead or gap not over). */
  readonly scenePending: boolean;
  /** True while scene audio (for example narrative breathing) is still sounding. */
  readonly sceneActive: boolean;
}

export interface NarrativePlannerState {
  readonly seed: number;
  readonly round: number;
  /** Uses the Sam fragment range. */
  readonly sam: boolean;
  readonly stage: NarrativeStage;
  /** Fragments planned so far (also the hash index of the next one). */
  readonly index: number;
  /** End of the active fragment, pause or fade, in clock ms. */
  readonly stageEndsAtMs: number | null;
  /** The active fragment, or null. */
  readonly segment: NarrativeSegment | null;
  /** The most recent fragment (never repeated by the next one). */
  readonly last: NarrativeSegment | null;
  readonly messageStartedAtMs: number | null;
  readonly textStartedAtMs: number | null;
}

/** A fresh planner. Fragments depend only on (seed, round). */
export function createNarrativePlanner(seed = 0, round = 1, sam = false): NarrativePlannerState {
  return {
    seed,
    round,
    sam,
    stage: 'idle',
    index: 0,
    stageEndsAtMs: null,
    segment: null,
    last: null,
    messageStartedAtMs: null,
    textStartedAtMs: null,
  };
}

export interface NarrativePlan {
  readonly state: NarrativePlannerState;
  readonly actions: readonly NarrativeAction[];
  /** True while the narrative voice (a fragment or the message) is audible. Horror may play in the silences. */
  readonly voiceActive: boolean;
}

/** True while a fragment, its fade-out or the full message is audible. */
export function narrativeVoiceActive(state: NarrativePlannerState, nowMs: number): boolean {
  if (state.stage === 'message') return true;
  if (state.stage === 'fading') return true;
  return state.stage === 'fragment' && state.stageEndsAtMs !== null && nowMs < state.stageEndsAtMs;
}

/** Deterministic value in [0, 1) from (seed, round, index, salt). */
function unit(seed: number, round: number, index: number, salt: number): number {
  const h = mixSeed(mixSeed(seed, Math.imul(round | 0, 7919) + (index | 0)), salt);
  return (h >>> 0) / 4294967296;
}

const SALT_LENGTH = 1;
const SALT_OFFSET = 2;
const SALT_PAUSE = 3;

/** Share of the clip, from its start, that fragments avoid. */
const START_GUARD_RATIO = 0.1;
/** Minimum distance between the starts of two consecutive fragments, as a share of the fragment length. */
const MIN_SHIFT_RATIO = 0.35;
const OFFSET_ATTEMPTS = 8;

/**
 * The fragment with the given index. Length: within the (Sam) range and at most `fragmentMaxRatio`
 * of the clip (the cap wins when the clip is short). Offset: varied, outside the first 10% of the
 * clip, at least 35% of the length away from the previous fragment, and never identical to it.
 */
export function planFragment(
  state: Pick<NarrativePlannerState, 'seed' | 'round' | 'sam' | 'index' | 'last'>,
  clipDurationMs: number,
  tuning: NarrativeTuning,
): NarrativeSegment {
  const clip = Math.max(1, Math.floor(clipDurationMs));
  const lo = state.sam ? tuning.samFragmentMinMs : tuning.fragmentMinMs;
  const hi = state.sam ? tuning.samFragmentMaxMs : tuning.fragmentMaxMs;
  const wanted = Math.round(lo + (hi - lo) * unit(state.seed, state.round, state.index, SALT_LENGTH));
  const cap = Math.max(1, Math.floor(clip * tuning.fragmentMaxRatio));
  const duration = Math.max(1, Math.min(wanted, cap));
  const maxOffset = Math.max(0, clip - duration);
  const minOffset = Math.min(maxOffset, Math.round(clip * START_GUARD_RATIO));
  const span = maxOffset - minOffset;
  const last = state.last;
  const minShift = Math.max(1, Math.round(duration * MIN_SHIFT_RATIO));

  let offset = minOffset;
  let found = false;
  for (let attempt = 0; attempt < OFFSET_ATTEMPTS; attempt += 1) {
    const candidate = minOffset + Math.round(span * unit(state.seed, state.round, state.index, SALT_OFFSET + attempt * 11));
    if (last === null || Math.abs(candidate - last.offsetMs) >= minShift) {
      offset = candidate;
      found = true;
      break;
    }
  }
  if (!found && last !== null) {
    // No random candidate was far enough: take the end of the range that is farther from the last start.
    offset = Math.abs(minOffset - last.offsetMs) >= Math.abs(maxOffset - last.offsetMs) ? minOffset : maxOffset;
  }
  let length = duration;
  if (last !== null && last.offsetMs === offset && last.durationMs === length) {
    // Collapsed range (a ratio near 1): shorten by a tenth so the segment still differs.
    length = Math.max(1, length - Math.max(1, Math.round(length * 0.1)));
  }
  return { offsetMs: offset, durationMs: length };
}

function pauseMs(state: NarrativePlannerState, tuning: NarrativeTuning): number {
  const u = unit(state.seed, state.round, state.index, SALT_PAUSE);
  return Math.round(tuning.fragmentPauseMinMs + (tuning.fragmentPauseMaxMs - tuning.fragmentPauseMinMs) * u);
}

function out(state: NarrativePlannerState, nowMs: number, ...actions: NarrativeAction[]): NarrativePlan {
  return { state, actions, voiceActive: narrativeVoiceActive(state, nowMs) };
}

export function planNarrative(
  state: NarrativePlannerState,
  input: NarrativeInput,
  tuning: NarrativeTuning = DEFAULT_NARRATIVE_TUNING,
): NarrativePlan {
  const now = input.nowMs;
  if (state.stage === 'done') return out(state, now);
  if (input.phase !== 'tuning' && input.phase !== 'stabilized') return out(state, now);

  const connected = input.connectedAtMs !== null;

  // Text fallback (no audio).
  if (input.clipDurationMs === null) {
    if (state.stage !== 'text' || state.textStartedAtMs === null) {
      return out({ ...state, stage: 'text', textStartedAtMs: now, segment: null, stageEndsAtMs: null }, now, { type: 'start' });
    }
    if (connected && now - state.textStartedAtMs >= tuning.fallbackTextMs) {
      return out({ ...state, stage: 'done' }, now, { type: 'narrativeDone' });
    }
    return out(state, now);
  }

  const clip = input.clipDurationMs;

  const startFragment = (from: NarrativePlannerState): NarrativePlan => {
    const segment = planFragment(from, clip, tuning);
    return out(
      {
        ...from,
        stage: 'fragment',
        index: from.index + 1,
        segment,
        stageEndsAtMs: now + segment.durationMs,
      },
      now,
      { type: 'fragment', segment },
    );
  };

  const onConnect = (from: NarrativePlannerState): NarrativePlan => {
    const audible = from.stage === 'fragment' && from.stageEndsAtMs !== null && now < from.stageEndsAtMs;
    if (audible) {
      return out(
        { ...from, stage: 'fading', last: from.segment, segment: null, stageEndsAtMs: now + tuning.fragmentEdgeFadeMs },
        now,
        { type: 'fadeFragment' },
      );
    }
    return out({ ...from, stage: 'scenes', last: from.segment ?? from.last, segment: null, stageEndsAtMs: null }, now, {
      type: 'startScenes',
    });
  };

  switch (state.stage) {
    case 'idle':
    case 'text':
      return connected ? onConnect(state) : startFragment({ ...state, stage: 'idle', textStartedAtMs: null });
    case 'fragment':
      if (connected) return onConnect(state);
      if (state.stageEndsAtMs !== null && now >= state.stageEndsAtMs) {
        const next: NarrativePlannerState = {
          ...state,
          stage: 'pause',
          last: state.segment,
          segment: null,
          stageEndsAtMs: now + pauseMs(state, tuning),
        };
        return out(next, now);
      }
      return out(state, now);
    case 'pause':
      if (connected) return onConnect(state);
      if (state.stageEndsAtMs !== null && now >= state.stageEndsAtMs) return startFragment(state);
      return out(state, now);
    case 'fading':
      if (state.stageEndsAtMs === null || now >= state.stageEndsAtMs) {
        return out({ ...state, stage: 'scenes', stageEndsAtMs: null }, now, { type: 'startScenes' });
      }
      return out(state, now);
    case 'scenes':
      if (input.scenePending) return out(state, now);
      return out({ ...state, stage: 'message', messageStartedAtMs: now }, now, { type: 'playMessage' });
    case 'message': {
      const started = state.messageStartedAtMs ?? now;
      const ended = !input.messagePlaying || now - started >= clip;
      return ended ? out({ ...state, stage: 'drain' }, now) : out(state, now);
    }
    case 'drain':
      if (input.sceneActive) return out(state, now);
      return out({ ...state, stage: 'done' }, now, { type: 'narrativeDone' });
    default:
      return out(state, now);
  }
}
