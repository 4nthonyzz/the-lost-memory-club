/**
 * Dead Frequency sound mapping (pure). Maps one engine transition `prev -> next` to a plan of
 * procedural cue ids and ambient captions, and maps one engine state to continuous level
 * descriptors (tuning static and horror ambience). No audio nodes, timers, randomness or browser
 * access: the controller executes plans and levels through the shared AudioEngine, and audio
 * never feeds back into the engine (Req 6.13, 6.14).
 *
 * Every cue that conveys gameplay information also produces a caption, and the view shows a
 * visible highlight for the same event, so muted or unavailable audio loses no information
 * (Req 6.9, 28.10, 31.9).
 *
 * Recipes are built locally from the shared recipe data shapes (`ToneLayer`, `CueRecipe`) and do
 * not change `shared/audio/cues.ts`. The four signal recipes are distinct in waveform, pitch and
 * rhythm and each lasts less than the default cue-on time (450 ms), so a lit cue never runs into
 * the following one. Their identity is unchanged by Batch 06.
 *
 * One-shot mapping (`dfCuesFor`, each kind independent):
 *   - run start (ready -> playing): short static, caption [static];
 *   - tuning locks (tuning -> next phase): lock chime, caption [signal locked];
 *   - drift warning starts (tuning): subtle `df-drift` pulses, caption [signal drift];
 *   - a displacement is applied (tuning): `df-displace` crackle (soft tonal blip in reduced
 *     distortion), caption [signal shifted];
 *   - a connection failure (stability 0): `df-connection-lost`, caption [connection lost]; the
 *     third one ends the run with `df-terminated` controlled static (tonal in reduced
 *     distortion), caption [signal lost];
 *   - a wrong confirmation (answering, errors increased): error cue, caption [signal mismatch];
 *   - the player presses a signal (buffer grew): that signal's recipe, no caption;
 *   - a playback cue lights: that signal's recipe, caption such as [heartbeat]. A Valid_Cue plan
 *     never contains anything else: no other transition lights a cue (see the cross-module test);
 *   - entering `roundComplete`: `df-recovered`, caption [message recovered].
 *
 * Continuous mapping (level descriptors, not one-shots):
 *   - `staticLevel(state)`: tuning static, 0..1, decreasing as the signal strength improves and 0
 *     outside tuning, so it never masks a Valid_Cue, the pre-roll or dialogue;
 *   - `dfAmbienceFor(state, settings)`: horror layers per round from `roundModifiers`, ducked to
 *     0 during valid playback, the pre-roll and the dialogue pause; reduced distortion removes the
 *     breathing, whispers and storm audio and keeps their captions.
 *
 * Ghost sounds are scheduled outside the engine; `ghostCuePlan(button)` gives their recipe.
 *
 * All levels, gains and recipe shapes below are [PROVISIONAL] pending playtest.
 */

import { CUE_STATIC, type CueLayer, type CueRecipe, type ToneLayer, type ToneWave } from '../../shared/audio/cues';
import { SIGNAL_IDS, type DeadFrequencyState, type SignalId } from './config';
import { roundModifiers, type RoundModifierSettings } from './roundModifiers';
import { signalStrength } from './signal';

export type DfRecipeId =
  | 'df-heartbeat'
  | 'df-bell'
  | 'df-beep'
  | 'df-melody'
  | 'df-error'
  | 'df-lock'
  | 'df-drift'
  | 'df-displace'
  | 'df-displace-soft'
  | 'df-connection-lost'
  | 'df-terminated'
  | 'df-recovered'
  | 'df-ghost-heartbeat'
  | 'df-ghost-bell'
  | 'df-ghost-beep'
  | 'df-ghost-melody'
  | 'static';

/** Recipe id per signal. */
export const SIGNAL_RECIPE_IDS: Readonly<Record<SignalId, DfRecipeId>> = Object.freeze({
  heartbeat: 'df-heartbeat',
  bell: 'df-bell',
  beep: 'df-beep',
  melody: 'df-melody',
});

/** Ghost recipe id per signal (distinct from every valid recipe). */
export const GHOST_RECIPE_IDS: Readonly<Record<SignalId, DfRecipeId>> = Object.freeze({
  heartbeat: 'df-ghost-heartbeat',
  bell: 'df-ghost-bell',
  beep: 'df-ghost-beep',
  melody: 'df-ghost-melody',
});

/** Caption text per signal (Req 28.8). */
export const SIGNAL_CAPTIONS: Readonly<Record<SignalId, string>> = Object.freeze({
  heartbeat: '[heartbeat]',
  bell: '[bell]',
  beep: '[beep]',
  melody: '[melody]',
});

export const CAPTION_STATIC = '[static]';
export const CAPTION_LOCKED = '[signal locked]';
export const CAPTION_MISMATCH = '[signal mismatch]';
export const CAPTION_DRIFT = '[signal drift]';
export const CAPTION_SHIFTED = '[signal shifted]';
export const CAPTION_CONNECTION_LOST = '[connection lost]';
export const CAPTION_SIGNAL_LOST = '[signal lost]';
export const CAPTION_RECOVERED = '[message recovered]';
export const CAPTION_BREATHING = '[breathing]';
export const CAPTION_WHISPERS = '[whispers]';
export const CAPTION_STORM = '[storm]';
export const CAPTION_UNKNOWN_PRESENCE = '[unknown presence]';
export const CAPTION_DIRECT_COMMUNICATION = '[direct communication]';
export const CAPTION_GHOST_SIGNAL = '[ghost signal]';

/** Visible time of a Dead Frequency caption. */
export const DF_CAPTION_MS = 1500;

function tone(
  wave: ToneWave,
  startHz: number,
  endHz: number,
  startMs: number,
  durationMs: number,
  peak: number,
  attackMs: number,
  releaseMs: number,
  detuneCents?: number,
): ToneLayer {
  return {
    kind: 'tone',
    wave,
    startHz,
    endHz,
    startMs,
    durationMs,
    peak,
    attackMs,
    releaseMs,
    ...(detuneCents !== undefined ? { detuneCents } : {}),
  };
}

const RECIPE_HEARTBEAT: CueRecipe = {
  id: 'df-heartbeat',
  durationMs: 350,
  layers: [
    tone('sine', 90, 55, 0, 150, 0.7, 40, 90),
    tone('sine', 90, 55, 200, 150, 0.5, 40, 90),
  ],
};

const RECIPE_BELL: CueRecipe = {
  id: 'df-bell',
  durationMs: 440,
  layers: [
    tone('sine', 880, 870, 0, 440, 0.5, 8, 400),
    tone('sine', 1760, 1750, 0, 300, 0.15, 8, 250),
  ],
};

const RECIPE_BEEP: CueRecipe = {
  id: 'df-beep',
  durationMs: 200,
  layers: [tone('square', 900, 900, 0, 200, 0.18, 10, 30)],
};

const RECIPE_MELODY: CueRecipe = {
  id: 'df-melody',
  durationMs: 430,
  layers: [
    tone('sine', 392, 392, 0, 130, 0.4, 15, 50),
    tone('sine', 494, 494, 140, 130, 0.4, 15, 50),
    tone('sine', 587, 587, 280, 150, 0.4, 15, 70),
  ],
};

/** Short low buzz for a wrong confirmation. */
const RECIPE_ERROR: CueRecipe = {
  id: 'df-error',
  durationMs: 260,
  layers: [
    tone('triangle', 160, 90, 0, 260, 0.35, 20, 150),
    tone('triangle', 153, 86, 0, 260, 0.25, 20, 150, 40),
  ],
};

/** Very short rising chime when tuning locks (kept short so it never masks the first cue). */
const RECIPE_LOCK: CueRecipe = {
  id: 'df-lock',
  durationMs: 110,
  layers: [tone('sine', 523, 784, 0, 110, 0.25, 15, 50)],
};

/** Two soft, low, quiet pulses: a readable warning that never distorts. */
const RECIPE_DRIFT: CueRecipe = {
  id: 'df-drift',
  durationMs: 320,
  layers: [
    tone('sine', 330, 300, 0, 140, 0.15, 30, 80),
    tone('sine', 330, 300, 170, 150, 0.15, 30, 80),
  ],
};

/** Brief high-passed crackle with a low sawtooth under it when the target moves. */
const RECIPE_DISPLACE: CueRecipe = {
  id: 'df-displace',
  durationMs: 180,
  layers: [
    { kind: 'noise', seed: 909, filter: 'highpass', filterHz: 3000, q: 0.7, startMs: 0, durationMs: 180, peak: 0.22, attackMs: 10, releaseMs: 120 },
    tone('sawtooth', 200, 120, 0, 140, 0.08, 10, 80),
  ],
};

/** Reduced-distortion substitute of the crackle: one soft tonal blip. */
const RECIPE_DISPLACE_SOFT: CueRecipe = {
  id: 'df-displace-soft',
  durationMs: 160,
  layers: [tone('triangle', 240, 200, 0, 160, 0.15, 20, 90)],
};

/** Two falling tones: the connection dropped (stability reached 0). */
const RECIPE_CONNECTION_LOST: CueRecipe = {
  id: 'df-connection-lost',
  durationMs: 620,
  layers: [
    tone('triangle', 220, 110, 0, 300, 0.3, 20, 150),
    tone('triangle', 196, 98, 320, 300, 0.3, 20, 150),
  ],
};

/** Controlled static fading to silence: the third connection failure ends the run. */
const RECIPE_TERMINATED: CueRecipe = {
  id: 'df-terminated',
  durationMs: 800,
  layers: [
    { kind: 'noise', seed: 31337, filter: 'lowpass', filterHz: 1500, q: 0.7, startMs: 0, durationMs: 800, peak: 0.3, attackMs: 80, releaseMs: 500 },
    tone('sine', 70, 50, 0, 800, 0.15, 80, 500),
  ],
};

/** Gentle two-note rise when a round's message is recovered. */
const RECIPE_RECOVERED: CueRecipe = {
  id: 'df-recovered',
  durationMs: 310,
  layers: [
    tone('triangle', 349, 349, 0, 150, 0.3, 20, 70),
    tone('triangle', 523, 523, 160, 150, 0.3, 20, 90),
  ],
};

/**
 * Ghost recipe of a signal: the valid recipe's pitch and rhythm, but triangle-waved, detuned
 * (lower and flat by cents), at 40% of the level, with a quiet band-passed noise bed. It cannot
 * be mistaken for the valid recipe: different waveform, pitch, detune and noise layer.
 */
function ghostRecipe(id: DfRecipeId, base: CueRecipe, noiseSeed: number): CueRecipe {
  const layers = base.layers.map((layer): CueLayer =>
    layer.kind === 'tone'
      ? tone(
          'triangle',
          layer.startHz * 0.94,
          layer.endHz * 0.94,
          layer.startMs,
          layer.durationMs,
          layer.peak * 0.4,
          layer.attackMs,
          layer.releaseMs,
          -45,
        )
      : layer,
  );
  return {
    id,
    durationMs: base.durationMs,
    layers: [
      ...layers,
      { kind: 'noise', seed: noiseSeed, filter: 'bandpass', filterHz: 600, q: 5, startMs: 0, durationMs: base.durationMs, peak: 0.05, attackMs: 20, releaseMs: 60 },
    ],
  };
}

/** All recipes used by Dead Frequency, by id. `static` is the shared static recipe, unchanged. */
export const DF_RECIPES: Readonly<Record<DfRecipeId, CueRecipe>> = Object.freeze({
  'df-heartbeat': RECIPE_HEARTBEAT,
  'df-bell': RECIPE_BELL,
  'df-beep': RECIPE_BEEP,
  'df-melody': RECIPE_MELODY,
  'df-error': RECIPE_ERROR,
  'df-lock': RECIPE_LOCK,
  'df-drift': RECIPE_DRIFT,
  'df-displace': RECIPE_DISPLACE,
  'df-displace-soft': RECIPE_DISPLACE_SOFT,
  'df-connection-lost': RECIPE_CONNECTION_LOST,
  'df-terminated': RECIPE_TERMINATED,
  'df-recovered': RECIPE_RECOVERED,
  'df-ghost-heartbeat': ghostRecipe('df-ghost-heartbeat', RECIPE_HEARTBEAT, 7001),
  'df-ghost-bell': ghostRecipe('df-ghost-bell', RECIPE_BELL, 7002),
  'df-ghost-beep': ghostRecipe('df-ghost-beep', RECIPE_BEEP, 7003),
  'df-ghost-melody': ghostRecipe('df-ghost-melody', RECIPE_MELODY, 7004),
  static: CUE_STATIC,
});

/**
 * Feedback recipes that play on a transition tick and must finish before the first signal cue:
 * the tuning lock chime, the error cue and the run-start static (Req 29.14, 29.17). The engine
 * pre-playback interval (`preRollMs`) must be at least `recipeEnvelopeMs` of each of these.
 * The other new one-shots (drift, displacement, connection lost, recovered) only occur in tuning
 * or in the dialogue pause, never before a playback.
 */
export const FEEDBACK_RECIPE_IDS: readonly DfRecipeId[] = Object.freeze([
  'df-lock',
  'df-error',
  'static',
] as DfRecipeId[]);

/** The four Valid_Cue recipe ids. */
export const VALID_RECIPE_IDS: readonly DfRecipeId[] = Object.freeze(SIGNAL_IDS.map((id) => SIGNAL_RECIPE_IDS[id]));

/**
 * Full envelope length of a recipe in ms: the end of its last layer (start + duration, which
 * already contains that layer's attack, sustain and release), or the declared recipe duration if
 * that is longer. The shared builder stops every source at exactly that end.
 */
export function recipeEnvelopeMs(recipe: CueRecipe): number {
  let end = recipe.durationMs;
  for (const layer of recipe.layers) {
    end = Math.max(end, layer.startMs + Math.max(1, layer.durationMs));
  }
  return end;
}

export interface DfCuePlay {
  recipe: DfRecipeId;
  /** Extra level for this cue, 0..1. Omitted means the default level. */
  gain?: number;
}

export interface DfCaption {
  id: string;
  text: string;
}

export interface DfAudioPlan {
  cues: DfCuePlay[];
  captions: DfCaption[];
}

/** Level of the static cue at the run start. */
export const START_STATIC_GAIN = 0.5;
/** Level of a ghost sound (lower than a valid cue, which plays at the default level). */
export const GHOST_GAIN = 0.5;

/** Optional accessibility input of the one-shot mapping. */
export interface DfCueSettings {
  reducedDistortion?: boolean;
}

function pushCaption(plan: DfAudioPlan, id: string, text: string): void {
  if (!plan.captions.some((c) => c.id === id)) plan.captions.push({ id, text });
}

/** Plan for a ghost button sound: its distinct recipe at a lower level, captioned [ghost signal]. */
export function ghostCuePlan(button: SignalId): DfAudioPlan {
  return {
    cues: [{ recipe: GHOST_RECIPE_IDS[button], gain: GHOST_GAIN }],
    captions: [{ id: 'df-ghost', text: CAPTION_GHOST_SIGNAL }],
  };
}

/**
 * Plan for one transition `prev -> next`. Identical states (and states that differ only by the
 * hold timer, a plain playback tick, stability or a hint) produce an empty plan.
 */
export function dfCuesFor(
  prev: Readonly<DeadFrequencyState>,
  next: Readonly<DeadFrequencyState>,
  settings: DfCueSettings = {},
): DfAudioPlan {
  const plan: DfAudioPlan = { cues: [], captions: [] };
  if (prev === next) return plan;
  const reduced = settings.reducedDistortion === true;
  const bothTuning =
    prev.phase === 'tuning' &&
    next.phase === 'tuning' &&
    prev.session === 'playing' &&
    next.session === 'playing' &&
    prev.round === next.round;

  if (prev.session === 'ready' && next.session === 'playing') {
    plan.cues.push({ recipe: 'static', gain: START_STATIC_GAIN });
    pushCaption(plan, 'df-static', CAPTION_STATIC);
  }

  if (prev.phase === 'tuning' && next.phase !== 'tuning' && next.session === 'playing') {
    plan.cues.push({ recipe: 'df-lock' });
    pushCaption(plan, 'df-locked', CAPTION_LOCKED);
  }

  if (bothTuning && prev.driftWarning === null && next.driftWarning !== null) {
    plan.cues.push({ recipe: 'df-drift' });
    pushCaption(plan, 'df-drift', CAPTION_DRIFT);
  }

  if (bothTuning && next.displacementsApplied === prev.displacementsApplied + 1) {
    plan.cues.push({ recipe: reduced ? 'df-displace-soft' : 'df-displace' });
    pushCaption(plan, 'df-displace', CAPTION_SHIFTED);
  }

  if (prev.phase === 'tuning' && next.errors > prev.errors) {
    // A connection failure (stability reached 0). The third one ends the run.
    if (next.session === 'lost') {
      plan.cues.push({ recipe: reduced ? 'df-connection-lost' : 'df-terminated' });
      pushCaption(plan, 'df-signal-lost', CAPTION_SIGNAL_LOST);
    } else {
      plan.cues.push({ recipe: 'df-connection-lost' });
      pushCaption(plan, 'df-connection-lost', CAPTION_CONNECTION_LOST);
    }
  }

  if (prev.phase === 'answering' && next.errors > prev.errors) {
    plan.cues.push({ recipe: 'df-error' });
    pushCaption(plan, 'df-mismatch', CAPTION_MISMATCH);
  }

  if (next.buffer.length > prev.buffer.length && next.phase === 'answering') {
    const pressed = next.buffer[next.buffer.length - 1];
    if (SIGNAL_IDS.includes(pressed)) plan.cues.push({ recipe: SIGNAL_RECIPE_IDS[pressed] });
  }

  if (next.phase === 'roundComplete' && prev.phase !== 'roundComplete' && next.session === 'playing') {
    plan.cues.push({ recipe: 'df-recovered' });
    pushCaption(plan, 'df-recovered', CAPTION_RECOVERED);
  }

  const lit = next.playback !== null ? next.playback.cue : null;
  if (lit !== null && next.playback !== null && next.session === 'playing') {
    const before = prev.playback;
    if (before === null || before.cue !== lit || before.index !== next.playback.index) {
      plan.cues.push({ recipe: SIGNAL_RECIPE_IDS[lit] });
      pushCaption(plan, `df-cue-${lit}`, SIGNAL_CAPTIONS[lit]);
    }
  }

  return plan;
}

// ---------------------------------------------------------------------------
// Continuous level descriptors
// ---------------------------------------------------------------------------

/** Exponent of the static curve (1 would be linear; above 1 the static fades faster near the target). */
export const STATIC_LEVEL_EXPONENT = 1.2;

/**
 * Tuning static for a signal strength: `((100 - strength) / 100) ^ 1.2` in 0..1. Strictly
 * decreasing in strength over 0..100, 1 at strength 0 and 0 at strength 100. The controller
 * scales it by its own ceiling, so volume, mute and ramps still bound the sound.
 */
export function staticLevelForStrength(strength: number): number {
  const s = Number.isFinite(strength) ? Math.min(100, Math.max(0, strength)) : 0;
  return Math.min(1, Math.pow((100 - s) / 100, STATIC_LEVEL_EXPONENT));
}

/**
 * Continuous tuning static of a state (0..1). Non-zero only while tuning in a running session;
 * 0 during the pre-roll, playback, answering and dialogue, so it never masks a Valid_Cue or the
 * dialogue.
 */
export function staticLevel(state: Readonly<DeadFrequencyState>): number {
  if (state.session !== 'playing' || state.phase !== 'tuning') return 0;
  return staticLevelForStrength(signalStrength(state.tuner, state.target));
}

/** Provisional level of each horror layer per round (0..1 of the controller's ambience ceiling). */
const AMBIENCE_LEVELS: Readonly<
  Record<1 | 2 | 3 | 4 | 5, { bed: number; breathing: number; whispers: number; storm: number; unknownPresence: number; direct: number }>
> = Object.freeze({
  1: { bed: 0, breathing: 0, whispers: 0, storm: 0, unknownPresence: 0, direct: 0 },
  2: { bed: 0.12, breathing: 0, whispers: 0, storm: 0, unknownPresence: 0, direct: 0 },
  3: { bed: 0.16, breathing: 0.2, whispers: 0.15, storm: 0.15, unknownPresence: 0, direct: 0 },
  4: { bed: 0.2, breathing: 0.22, whispers: 0.2, storm: 0.2, unknownPresence: 0.25, direct: 0 },
  5: { bed: 0.24, breathing: 0.25, whispers: 0.3, storm: 0.25, unknownPresence: 0.3, direct: 0.35 },
});

export interface DfAmbience {
  /** True while valid-signal audio and dialogue have priority: every level below is 0. */
  ducked: boolean;
  /** Continuous tuning static (same value as `staticLevel`). */
  tuningStatic: number;
  /** Horror static bed (round 2 and later). */
  staticBed: number;
  breathing: number;
  whispers: number;
  storm: number;
  unknownPresence: number;
  /** Round 5 direct communication layer. */
  directCommunication: number;
  /** Captions of the audible layers, plus those whose audio reduced distortion replaced. */
  captions: string[];
}

/**
 * True while valid-signal audio or the dialogue has priority over ambience: the pre-roll, the
 * playback (lit or gap) and the interference replay, and the dialogue pause. The manifestation
 * window of rounds 4 and 5 is the one horror beat that stays audible, since it precedes the
 * pre-roll and no Valid_Cue is lit during it.
 */
export function ambienceDucked(state: Readonly<DeadFrequencyState>): boolean {
  if (state.session !== 'playing') return true;
  if (state.phase === 'roundComplete') return true;
  if (state.phase === 'listening' || state.phase === 'interference') return state.manifestation === null;
  return false;
}

/**
 * Horror ambience of a state per the round modifiers. Reduced distortion removes the breathing,
 * whispers and storm audio (levels 0) and keeps their captions (Req 31.10).
 */
export function dfAmbienceFor(
  state: Readonly<DeadFrequencyState>,
  settings: RoundModifierSettings,
): DfAmbience {
  const tuningStatic = staticLevel(state);
  if (ambienceDucked(state)) {
    return {
      ducked: true,
      tuningStatic,
      staticBed: 0,
      breathing: 0,
      whispers: 0,
      storm: 0,
      unknownPresence: 0,
      directCommunication: 0,
      captions: tuningStatic > 0 ? [CAPTION_STATIC] : [],
    };
  }
  const mods = roundModifiers(state.round, settings);
  const levels = AMBIENCE_LEVELS[mods.round];
  const reducedDistortion = settings.reducedDistortion === true;
  const present3 = mods.round >= 3;
  const staticBed = mods.static ? levels.bed : 0;
  const breathing = mods.breathing ? levels.breathing : 0;
  const whispers = mods.whispers ? levels.whispers : 0;
  const storm = present3 && !reducedDistortion ? levels.storm : 0;
  const unknownPresence = mods.unknownVoice ? levels.unknownPresence : 0;
  const directCommunication = mods.directCommunication ? levels.direct : 0;

  const captions: string[] = [];
  if (tuningStatic > 0 || mods.static) captions.push(CAPTION_STATIC);
  if (present3) captions.push(CAPTION_BREATHING, CAPTION_WHISPERS, CAPTION_STORM);
  if (mods.unknownVoice) captions.push(CAPTION_UNKNOWN_PRESENCE);
  if (mods.directCommunication) captions.push(CAPTION_DIRECT_COMMUNICATION);

  return {
    ducked: false,
    tuningStatic,
    staticBed,
    breathing,
    whispers,
    storm,
    unknownPresence,
    directCommunication,
    captions,
  };
}
