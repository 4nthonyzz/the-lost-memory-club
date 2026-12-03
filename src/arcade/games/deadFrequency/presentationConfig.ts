/**
 * Dead Frequency "Lost Signal" presentation configuration.
 *
 * PRESENTATION ONLY: every value in this file changes how the game looks or
 * sounds. None of it changes engine rules (rounds, sequences, errors, score,
 * lock threshold, lock hold). Gameplay parameters live in `config.ts`.
 *
 * Pure module: no DOM, no timers, no randomness.
 */

import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import { DF_AUDIO_BASE_PATH, DF_SFX_MANIFEST, DF_VOICE_MANIFEST, enabledFiles, isLocalRelativeFile } from './audioManifest';

// ---------------------------------------------------------------- types

export type DfSfxId =
  | 'breathing'
  | 'disconnect'
  | 'distant-laugh'
  | 'door-creak'
  | 'entity-breathing'
  | 'final-tone'
  | 'footsteps'
  | 'heavy-breathing'
  | 'knocking'
  | 'urgent-knocking'
  | 'whisper';

export type DfVoiceId =
  | 'ambient-whisper'
  | 'final-whisper'
  | 'julian-final'
  | 'julian-round-03'
  | 'maya-defeat'
  | 'maya-error-01'
  | 'maya-response-ok'
  | 'maya-round-01'
  | 'maya-round-02'
  | 'maya-round-05'
  | 'sam-error-02'
  | 'sam-round-04';

export type DfSampleId = DfSfxId | DfVoiceId;

/** `radio` goes through the light radio filter; `supernatural` bypasses it. */
export type DfRouting = 'radio' | 'supernatural';

/**
 * Visual states of a pattern button. `falseActivation` is a legacy member that only `radioModel.buttonStateFor`
 * can still name; the buttons draw it as `normal` and no config value or style exists for it (task 3.25).
 */
export type DfButtonState = 'normal' | 'disabled' | 'pressed' | 'lit' | 'falseActivation';
/** The four approved pattern icons, in keyboard order: ECG line, bell, beep dot with waves, music note. */
export type DfIconId = 'heartbeat' | 'bell' | 'beep' | 'melody';
export type DfRound = 1 | 2 | 3 | 4 | 5;

export interface DfRoundCorruption {
  /** Screen interference intensity, 0..1 (presentation only). */
  readonly interference: number;
  /** Chance per second of a short glitch, 0..1. */
  readonly glitchChance: number;
  /** Wave and image distortion, 0..1. */
  readonly distortion: number;
  /** Chance per second of a false button activation. Always 0 since task 3.24 (false activations were removed). */
  readonly falseButtonActivation: number;
  /** Horizontal scanline jitter in conceptual pixels. */
  readonly scanlineJitter: number;
}

export interface DfHorrorRound {
  /** Optional horror sfx ids allowed in this round ('ambient-whisper' also joins from horror.ambientWhisperFromRound). */
  readonly allowed: readonly DfSfxId[];
  /** Minimum time between two optional horror effects in this round, in ms. */
  readonly minIntervalMs: number;
}

/** Every sample the optional horror scheduler can play. */
export type DfHorrorId = DfSfxId | 'ambient-whisper';

/**
 * One step of a guaranteed pre-message scene (task 3.24). Steps run in order. A step starts
 * gapBeforeMs after the previous step ENDED (ignored for the first step, which starts when the
 * scene starts). Gains are absolute levels: nothing is ducked on top of them.
 */
export interface DfSceneStep {
  readonly id: DfHorrorId;
  /** Start of the segment in the clip, in ms. */
  readonly offsetMs: number;
  /** Segment length in ms. 0 plays the full recording (to the end of the clip). */
  readonly durationMs: number;
  /** Absolute level. */
  readonly gain: number;
  /** Silence between the end of the previous step and the start of this one, in ms. */
  readonly gapBeforeMs: number;
  /**
   * Last step only. The full message starts this long after this step STARTED, while the step keeps
   * sounding. Without it the message starts gapAfterMs after the step ended.
   */
  readonly voiceLeadMs?: number;
  /** With voiceLeadMs: the level this step ramps to (over narrative.sceneDuckRampMs) when the message starts. */
  readonly gainUnderVoice?: number;
  /** Last step without voiceLeadMs: silence between its end and the start of the message, in ms. */
  readonly gapAfterMs?: number;
}

export interface DfPresentationConfig {
  readonly palette: {
    readonly background: string;
    readonly wood: string;
    readonly woodDark: string;
    readonly woodLight: string;
    readonly metal: string;
    readonly controls: string;
    readonly signal: string;
    readonly signalDim: string;
    readonly danger: string;
    readonly led: string;
    readonly text: string;
  };
  readonly typography: {
    /** System monospace stack only: no external font is loaded (no local pixel font exists in the repo). */
    readonly fontFamily: string;
    readonly sizes: { readonly title: number; readonly label: number; readonly readout: number; readonly small: number };
    /** Extra space between letters, in conceptual px. */
    readonly letterSpacing: number;
    /** Offset of the hard (blur-free) text shadow, in conceptual px. */
    readonly textShadow: number;
  };
  readonly layout: {
    readonly aspectRatio: number;
    /** Width in px of the design canvas that every px size (typography, padding, knob) refers to. */
    readonly conceptualWidth: number;
    /** Case padding in conceptual px (sides and bottom; the top uses 80% of it). */
    readonly padding: number;
    /** Region heights as fractions of the conceptual height (sum <= 1). They are `fr` weights of the row tracks. */
    readonly regions: {
      readonly header: number;
      readonly screen: number;
      readonly buttonsRow: number;
    };
    /** Region widths as fractions of the conceptual width. They are `fr` weights of the column tracks. */
    readonly columns: { readonly grille: number; readonly screen: number; readonly knobPanel: number };
    /** Gap between grid tracks, in conceptual px. */
    readonly gap: number;
    /** Border of the case, in conceptual px. */
    readonly border: number;
    /** Border of every wooden panel (grille, bezel, side, row), in conceptual px. */
    readonly panelBorder: number;
    /** Minimum row track sizes (the `minmax` minimums), in conceptual px. */
    readonly minRegions: { readonly header: number; readonly screen: number; readonly buttonsRow: number };
    /** Minimum column track sizes (the `minmax` minimums), in conceptual px. */
    readonly minColumns: { readonly grille: number; readonly screen: number; readonly knobPanel: number };
    /** Right-hand panel: frequency plate, knob and label. Conceptual px. */
    readonly knobPanel: {
      readonly padding: number;
      readonly gap: number;
      readonly platePadding: number;
      readonly plateBorder: number;
      /** Smallest knob the panel must still hold. */
      readonly minKnob: number;
    };
    /** Bottom row: four pad buttons, LED, BORRAR, REPETIR, TRANSMITIR. Conceptual px. */
    readonly bottomRow: {
      readonly paddingX: number;
      readonly paddingY: number;
      /** Space between the pad group, the LED and the key group. */
      readonly gap: number;
      readonly padGap: number;
      readonly keyGap: number;
      /** Side length of each square pad button. */
      readonly padSize: number;
      readonly ledSize: number;
      readonly keyHeight: number;
      readonly keyPaddingX: number;
      readonly keyBorder: number;
      /** Widths of the BORRAR, REPETIR and TRANSMITIR keys. */
      readonly keyWidths: { readonly clear: number; readonly repeat: number; readonly transmit: number };
    };
  };
  readonly crt: {
    readonly gridColumns: number;
    readonly gridRows: number;
    readonly scanlineAlpha: number;
    readonly glow: number;
    readonly curvature: number;
    readonly noiseAlpha: number;
    /** Share of the art pixels of the glass that carry a noise speck (0..1). */
    readonly noiseDensity: number;
    /** Alpha of the soft glass reflection (0..1). */
    readonly reflectionAlpha: number;
  };
  /** Pixel-art textures. Generated once, deterministically, from the palette (see `pixelTextures.ts`). */
  readonly textures: {
    /** Conceptual px of one art pixel. Every material uses it. */
    readonly pixelScale: number;
    /** Seed of the pseudo-random generator. */
    readonly seed: number;
    readonly wood: { readonly width: number; readonly height: number; readonly scratches: number; readonly wearPatches: number };
    readonly metal: { readonly size: number };
    readonly plastic: { readonly size: number };
    readonly grille: {
      /** Rows of one slot, inner shadow included. */
      readonly slotHeight: number;
      /** Rows from one slot to the next. */
      readonly slotPitch: number;
      /** Art pixels between the frame and the slots. */
      readonly margin: number;
      readonly dust: number;
      readonly scratches: number;
      readonly wearBlobs: number;
    };
  };
  readonly wave: {
    readonly samples: number;
    /** Peak amplitude at clarity 0, as a fraction of half the screen height. */
    readonly baseAmplitude: number;
    readonly irregularity: number;
    readonly harmonics: number;
    readonly noiseAmplitude: number;
    /** Peak amplitude at clarity 1, as a fraction of half the screen height. */
    readonly flatVibration: number;
    readonly lineWidth: number;
    /** Cycles of the base wave across the screen. */
    readonly cycles: number;
    /** Phase speed in radians per second. */
    readonly speed: number;
    /** Time step in ms at which the noise pattern changes. */
    readonly noiseStepMs: number;
  };
  readonly knob: {
    /** Tuner units (0..100 scale) per radian of drag. */
    readonly sensitivity: number;
    readonly ticks: number;
    /** Decorative grips around the knob. They rotate with the knob. */
    readonly grips: number;
    readonly size: number;
    readonly indicator: { readonly style: 'line' | 'dot'; readonly length: number; readonly width: number };
    /** Rotation at tuned 0, radians. */
    readonly minAngle: number;
    /** Total sweep from tuned 0 to tuned 100, radians (below one full turn). */
    readonly sweep: number;
    readonly fineStep: number;
    readonly coarseStep: number;
  };
  readonly buttons: {
    /** Pad colors: aged beige plastic when normal, phosphor green when lit. */
    readonly colors: {
      readonly normalBackground: string;
      readonly normalBorder: string;
      readonly normalIcon: string;
      readonly highlight: string;
      readonly shadow: string;
      readonly litBackground: string;
      readonly litBorder: string;
      readonly litIcon: string;
    };
    /** Share of the pad's inner surface that the icon occupies (0.6..0.65). */
    readonly iconCoverage: number;
    /** A pressed pad moves this many art pixels (1..2). */
    readonly pressShift: number;
    /** Brightness factor of a disabled pad (0..1); the icon stays recognizable. */
    readonly disabledBrightness: number;
    readonly litMs: number;
    /** Pad icons in keyboard order (the controller's signal order). */
    readonly icons: readonly DfIconId[];
    /** Accessible names of the pad icons, per language. */
    readonly names: { readonly es: Readonly<Record<DfIconId, string>>; readonly en: Readonly<Record<DfIconId, string>> };
    /** Suffix added to a pad's accessible name while it is pressed or lit, per language. */
    readonly stateNames: {
      readonly es: { readonly pressed: string; readonly lit: string };
      readonly en: { readonly pressed: string; readonly lit: string };
    };
    /** Spanish UI labels (default). */
    readonly labels: { readonly repeat: string; readonly transmit: string };
    /** English label map for a future English UI. */
    readonly labelsEn: { readonly repeat: string; readonly transmit: string };
  };
  readonly corruptionByRound: Readonly<Record<DfRound, DfRoundCorruption>>;
  readonly audio: {
    /** Relative path; the runtime prefixes `import.meta.env.BASE_URL`. */
    readonly basePath: string;
    /**
     * ENABLED recorded sound effects only (from `audioManifest.ts`). An absent id is never requested and keeps
     * its procedural fallback.
     */
    readonly sfx: Readonly<Partial<Record<DfSfxId, string>>>;
    /**
     * ENABLED prerecorded voices per language (from `audioManifest.ts`). A voice is only looked up in the current
     * language; an absent entry means subtitles only, never the other language.
     */
    readonly voices: Readonly<Record<'en' | 'es', Readonly<Partial<Record<DfVoiceId, string>>>>>;
    readonly gains: Readonly<Record<DfSampleId, number>>;
    readonly routing: Readonly<Record<DfSampleId, DfRouting>>;
    readonly fadeInMs: number;
    readonly fadeOutMs: number;
    /**
     * Lower number wins: patterns > dialogue > feedback > horror. The controller compares these
     * ranks when voices, reactions and horror sounds overlap (see `deadFrequencyController.ts`).
     */
    readonly priorities: {
      readonly patterns: number;
      readonly dialogue: number;
      readonly feedback: number;
      readonly horror: number;
    };
    /**
     * Absolute level of the tuning static at the output (same scale as the voice gains):
     * `min + (max - min) * (1 - clarity) ^ exponent`.
     */
    readonly staticGain: { readonly min: number; readonly max: number; readonly exponent: number };
    /**
     * Voice calibration. With clarity c in 0..1:
     * `voiceGain = minVoiceGain + (maxVoiceGain - minVoiceGain) * c ^ gainExponent` and
     * `lowpassHz = lowpassMinHz + (lowpassMaxHz - lowpassMinHz) * c ^ filterExponent`.
     */
    readonly voiceClarity: {
      readonly minVoiceGain: number;
      readonly maxVoiceGain: number;
      readonly lowpassMinHz: number;
      readonly lowpassMaxHz: number;
      readonly gainExponent: number;
      readonly filterExponent: number;
    };
    readonly radioFilter: {
      readonly highpassHz: number;
      readonly lowpassHz: number;
      readonly q: number;
    };
  };
  readonly narrative: {
    readonly defaultLanguage: 'es' | 'en';
    readonly subtitlesDefault: boolean;
    /** Fallback duration per voice line when audio is unavailable, in ms. */
    readonly fallbackMs: Readonly<Record<DfVoiceId, number>>;
    readonly incomingMs: number;
    readonly prepareMs: number;
    readonly reactionMs: number;
    readonly victorySilenceMs: number;
    /**
     * Confirmation after a correct round (task 3.24). Round 1 plays maya-response-ok once per run, round 2 only
     * the procedural confirmation, round 3 that confirmation plus r3SilenceMs of silence, round 4 that
     * confirmation plus an r4TransitionMs unsettling transition (procedural, existing material).
     */
    readonly confirmations: { readonly r3SilenceMs: number; readonly r4TransitionMs: number };
    /** Guaranteed pre-message scene steps per round (task 3.24). Round 1 has none. */
    readonly scenes: Readonly<Record<DfRound, readonly DfSceneStep[]>>;
    /** Ramp of a scene sound that ducks under the message, in ms. */
    readonly sceneDuckRampMs: number;
    /** Length range of one fragment of the round line while tuning, in ms. */
    readonly fragmentMinMs: number;
    readonly fragmentMaxMs: number;
    /** Fragment length range of the `sam-round-04` line, in ms. */
    readonly samFragmentMinMs: number;
    readonly samFragmentMaxMs: number;
    /** Silence between two fragments, in ms. */
    readonly fragmentPauseMinMs: number;
    readonly fragmentPauseMaxMs: number;
    /** A fragment is never longer than this share of the clip (0..1). */
    readonly fragmentMaxRatio: number;
    /** Ramp used when the clarity moves the voice gain and low-pass of a playing fragment, in ms. */
    readonly clarityRampMs: number;
    /** Fade at each edge of a fragment, in ms (at most 80, never longer than half the fragment). */
    readonly fragmentEdgeFadeMs: number;
  };
  readonly horror: {
    readonly byRound: Readonly<Record<DfRound, DfHorrorRound>>;
    readonly maxConcurrent: number;
    /** 'ambient-whisper' (supernatural voice) is also available from this round on. */
    readonly ambientWhisperFromRound: number;
    /** Fade-in of each optional horror sample, in ms. */
    readonly fadeInMs: Readonly<Record<DfHorrorId, number>>;
    /** Random extra interval as a fraction of the round minimum (0..1). */
    readonly jitterFraction: number;
    /** Delay applied when the scheduler resumes after a suppressed phase, in ms. */
    readonly resumeDelayMs: number;
    /** Gain factor of an optional event that starts while narrative audio is playing. Never applied to scene sounds. */
    readonly narrativeDuckGain: number;
    /** Only these ids may start while narrative audio is playing (subtle breathing). */
    readonly duckableIds: readonly DfHorrorId[];
    /** An optional event of the same id as a guaranteed scene sound is suppressed within this time before the scene could start, in ms. */
    readonly sceneGuardMs: number;
    /** Fade used to stop an optional event when its guaranteed scene starts, in ms. */
    readonly sceneStopFadeMs: number;
  };
  readonly effects: {
    readonly crtScanlines: boolean;
    readonly waveNoise: boolean;
    readonly corruption: boolean;
    readonly horrorSfx: boolean;
    readonly ambientStatic: boolean;
  };
}

// ---------------------------------------------------------------- data

const SFX_IDS: readonly DfSfxId[] = [
  'breathing', 'disconnect', 'distant-laugh', 'door-creak', 'entity-breathing', 'final-tone',
  'footsteps', 'heavy-breathing', 'knocking', 'urgent-knocking', 'whisper',
];

const VOICE_IDS: readonly DfVoiceId[] = [
  'ambient-whisper', 'final-whisper', 'julian-final', 'julian-round-03', 'maya-defeat',
  'maya-error-01', 'maya-response-ok', 'maya-round-01', 'maya-round-02', 'maya-round-05',
  'sam-error-02', 'sam-round-04',
];

export const DF_SFX_IDS = SFX_IDS;
export const DF_VOICE_IDS = VOICE_IDS;

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value as object)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

// Recorded files come from the explicit local manifest (`audioManifest.ts`): only enabled entries are listed.
const sfxFiles = enabledFiles(DF_SFX_MANIFEST);
const voiceFiles = { en: enabledFiles(DF_VOICE_MANIFEST.en), es: enabledFiles(DF_VOICE_MANIFEST.es) };

/**
 * Absolute levels per sample (task 3.24 calibration). The finale and reaction voices keep the values they
 * had before (disconnect, final-tone, final-whisper, julian-final, maya-defeat, maya-error-01, sam-error-02).
 */
const gains: Record<DfSampleId, number> = {
  breathing: 0.11, disconnect: 0.18, 'distant-laugh': 0.2, 'door-creak': 0.28,
  'entity-breathing': 0.12, 'final-tone': 0.15, footsteps: 0.23, 'heavy-breathing': 0.22,
  knocking: 0.14, 'urgent-knocking': 0.25, whisper: 0.2,
  'ambient-whisper': 0.1, 'final-whisper': 0.14, 'julian-final': 0.26, 'julian-round-03': 0.24,
  'maya-defeat': 0.24, 'maya-error-01': 0.22, 'maya-response-ok': 0.22, 'maya-round-01': 0.24,
  'maya-round-02': 0.24, 'maya-round-05': 0.24, 'sam-error-02': 0.22, 'sam-round-04': 0.24,
};

const routing: Record<DfSampleId, DfRouting> = {
  breathing: 'radio', disconnect: 'radio', 'distant-laugh': 'supernatural', 'door-creak': 'supernatural',
  'entity-breathing': 'supernatural', 'final-tone': 'supernatural', footsteps: 'supernatural',
  'heavy-breathing': 'radio', knocking: 'radio', 'urgent-knocking': 'radio', whisper: 'supernatural',
  'ambient-whisper': 'supernatural', 'final-whisper': 'supernatural', 'julian-final': 'radio',
  'julian-round-03': 'radio', 'maya-defeat': 'radio', 'maya-error-01': 'radio', 'maya-response-ok': 'radio',
  'maya-round-01': 'radio', 'maya-round-02': 'radio', 'maya-round-05': 'radio', 'sam-error-02': 'radio',
  'sam-round-04': 'radio',
};

/** Approximate clip lengths; used only when audio is unavailable. */
const fallbackMs: Record<DfVoiceId, number> = {
  'ambient-whisper': 3000, 'final-whisper': 3500, 'julian-final': 8710, 'julian-round-03': 5000,
  'maya-defeat': 5000, 'maya-error-01': 3000, 'maya-response-ok': 2500, 'maya-round-01': 5000,
  'maya-round-02': 5000, 'maya-round-05': 6000, 'sam-error-02': 3000, 'sam-round-04': 5000,
};

const corruptionByRound: Record<DfRound, DfRoundCorruption> = {
  1: { interference: 0.05, glitchChance: 0, distortion: 0, falseButtonActivation: 0, scanlineJitter: 0 },
  2: { interference: 0.15, glitchChance: 0.02, distortion: 0.05, falseButtonActivation: 0, scanlineJitter: 0.5 },
  3: { interference: 0.3, glitchChance: 0.05, distortion: 0.15, falseButtonActivation: 0, scanlineJitter: 1 },
  4: { interference: 0.5, glitchChance: 0.1, distortion: 0.3, falseButtonActivation: 0, scanlineJitter: 2 },
  5: { interference: 0.7, glitchChance: 0.15, distortion: 0.5, falseButtonActivation: 0, scanlineJitter: 3 },
};

/** Optional horror per round: the single source of truth read by `horrorScheduler.ts` (task 3.24). */
const horrorByRound: Record<DfRound, DfHorrorRound> = {
  1: { allowed: [], minIntervalMs: 60000 },
  2: { allowed: ['breathing', 'knocking'], minIntervalMs: 6000 },
  3: { allowed: ['breathing', 'heavy-breathing', 'knocking', 'whisper'], minIntervalMs: 5000 },
  4: { allowed: ['heavy-breathing', 'entity-breathing', 'urgent-knocking', 'footsteps', 'whisper'], minIntervalMs: 4000 },
  5: { allowed: ['entity-breathing', 'footsteps', 'whisper', 'distant-laugh', 'door-creak'], minIntervalMs: 3000 },
};

const horrorFadeInMs: Record<DfHorrorId, number> = {
  breathing: 600, 'heavy-breathing': 600, 'entity-breathing': 800, knocking: 100, 'urgent-knocking': 100,
  footsteps: 400, whisper: 500, 'distant-laugh': 500, 'door-creak': 200, 'ambient-whisper': 500,
  disconnect: 200, 'final-tone': 200,
};

/**
 * Guaranteed pre-message scenes (task 3.24, final calibration values). Round 1 has none. Gains are absolute.
 * Routing comes from `audio.routing`: breathing and knocking sound inside the radio, the rest outside.
 */
const scenes: Record<DfRound, readonly DfSceneStep[]> = {
  1: [],
  2: [{ id: 'breathing', offsetMs: 0, durationMs: 5500, gain: 0.11, gapBeforeMs: 0, voiceLeadMs: 2000, gainUnderVoice: 0.08 }],
  3: [{ id: 'knocking', offsetMs: 0, durationMs: 3000, gain: 0.14, gapBeforeMs: 0, gapAfterMs: 350 }],
  4: [
    { id: 'footsteps', offsetMs: 0, durationMs: 2500, gain: 0.23, gapBeforeMs: 0 },
    { id: 'ambient-whisper', offsetMs: 0, durationMs: 0, gain: 0.1, gapBeforeMs: 350, gapAfterMs: 350 },
  ],
  5: [
    // A fixed segment of the recording, never searched at runtime.
    { id: 'door-creak', offsetMs: 5200, durationMs: 1500, gain: 0.28, gapBeforeMs: 0 },
    { id: 'entity-breathing', offsetMs: 0, durationMs: 4500, gain: 0.12, gapBeforeMs: 300, voiceLeadMs: 2000, gainUnderVoice: 0.07 },
  ],
};

export const DF_PRESENTATION_CONFIG: DfPresentationConfig = deepFreeze({
  palette: {
    background: '#0C110D',
    wood: '#644632',
    woodDark: '#382419',
    woodLight: '#926841',
    metal: '#9A9175',
    controls: '#C2AB79',
    signal: '#91E65D',
    signalDim: '#1F3A14',
    danger: '#9E3939',
    led: '#E0583A',
    text: '#D8E6C8',
  },
  typography: {
    fontFamily: '"Courier New", Consolas, "Lucida Console", monospace',
    sizes: { title: 32, label: 19.2, readout: 29.44, small: 17.92 },
    letterSpacing: 1.28,
    textShadow: 2,
  },
  layout: {
    aspectRatio: 16 / 9,
    conceptualWidth: 1280,
    padding: 25.6,
    regions: { header: 0.12, screen: 0.56, buttonsRow: 0.24 },
    columns: { grille: 0.2, screen: 0.52, knobPanel: 0.28 },
    gap: 15.36,
    border: 5,
    panelBorder: 4,
    minRegions: { header: 64, screen: 340, buttonsRow: 120 },
    minColumns: { grille: 180, screen: 560, knobPanel: 300 },
    knobPanel: { padding: 15.36, gap: 12.8, platePadding: 9, plateBorder: 4, minKnob: 200 },
    bottomRow: {
      paddingX: 16,
      paddingY: 10,
      gap: 16,
      padGap: 12,
      keyGap: 12,
      padSize: 88,
      ledSize: 28,
      keyHeight: 60,
      keyPaddingX: 14,
      keyBorder: 3,
      keyWidths: { clear: 112, repeat: 136, transmit: 170 },
    },
  },
  crt: {
    gridColumns: 10,
    gridRows: 6,
    scanlineAlpha: 0.16,
    glow: 0.42,
    curvature: 0.15,
    noiseAlpha: 0.08,
    noiseDensity: 0.01,
    reflectionAlpha: 0.07,
  },
  textures: {
    pixelScale: 4,
    seed: 20260,
    wood: { width: 128, height: 64, scratches: 16, wearPatches: 3 },
    metal: { size: 32 },
    plastic: { size: 32 },
    grille: { slotHeight: 4, slotPitch: 8, margin: 6, dust: 90, scratches: 9, wearBlobs: 2 },
  },
  wave: {
    samples: 160,
    baseAmplitude: 0.8,
    irregularity: 1,
    harmonics: 3,
    noiseAmplitude: 0.5,
    flatVibration: 0.03,
    lineWidth: 2,
    cycles: 3,
    speed: 2.2,
    noiseStepMs: 60,
  },
  knob: {
    sensitivity: 100 / (1.5 * Math.PI),
    ticks: 11,
    grips: 36,
    size: 280,
    indicator: { style: 'line', length: 0.4, width: 6 },
    minAngle: -0.75 * Math.PI,
    sweep: 1.5 * Math.PI,
    fineStep: 1,
    coarseStep: 10,
  },
  buttons: {
    colors: {
      normalBackground: '#B89A62',
      normalBorder: '#695032',
      normalIcon: '#292219',
      highlight: '#D9C18D',
      shadow: '#443322',
      litBackground: '#9CDB58',
      litBorder: '#D4FF9C',
      litIcon: '#24391B',
    },
    iconCoverage: 0.62,
    pressShift: 1,
    disabledBrightness: 0.6,
    litMs: 400,
    icons: ['heartbeat', 'bell', 'beep', 'melody'],
    names: {
      es: { heartbeat: 'Latido', bell: 'Campana', beep: 'Pitido', melody: 'Melodía' },
      en: { heartbeat: 'Heartbeat', bell: 'Bell', beep: 'Beep', melody: 'Melody' },
    },
    stateNames: {
      es: { pressed: ', pulsado', lit: ', encendido' },
      en: { pressed: ', pressed', lit: ', lit' },
    },
    labels: { repeat: 'REPETIR', transmit: 'TRANSMITIR' },
    labelsEn: { repeat: 'REPEAT', transmit: 'TRANSMIT' },
  },
  corruptionByRound,
  audio: {
    basePath: DF_AUDIO_BASE_PATH,
    sfx: sfxFiles,
    voices: voiceFiles,
    gains,
    routing,
    fadeInMs: 200,
    fadeOutMs: 300,
    priorities: { patterns: 1, dialogue: 2, feedback: 3, horror: 4 },
    staticGain: { min: 0.005, max: 0.12, exponent: 1.4 },
    voiceClarity: {
      minVoiceGain: 0.04,
      maxVoiceGain: 0.26,
      lowpassMinHz: 900,
      lowpassMaxHz: 6000,
      gainExponent: 1,
      filterExponent: 1,
    },
    radioFilter: { highpassHz: 200, lowpassHz: 5500, q: 0.7 },
  },
  narrative: {
    defaultLanguage: 'es',
    subtitlesDefault: false,
    fallbackMs,
    incomingMs: 1200,
    prepareMs: 800,
    reactionMs: 2500,
    victorySilenceMs: 3000,
    confirmations: { r3SilenceMs: 600, r4TransitionMs: 1000 },
    scenes,
    sceneDuckRampMs: 250,
    fragmentMinMs: 500,
    fragmentMaxMs: 1200,
    samFragmentMinMs: 250,
    samFragmentMaxMs: 550,
    fragmentPauseMinMs: 2000,
    fragmentPauseMaxMs: 4000,
    fragmentMaxRatio: 0.55,
    clarityRampMs: 120,
    fragmentEdgeFadeMs: 80,
  },
  horror: {
    byRound: horrorByRound,
    maxConcurrent: 2,
    ambientWhisperFromRound: 4,
    fadeInMs: horrorFadeInMs,
    jitterFraction: 0.3,
    resumeDelayMs: 2500,
    narrativeDuckGain: 0.5,
    duckableIds: ['breathing', 'heavy-breathing', 'entity-breathing'],
    sceneGuardMs: 3000,
    sceneStopFadeMs: 120,
  },
  effects: { crtScanlines: true, waveNoise: true, corruption: true, horrorSfx: true, ambientStatic: true },
});

// ---------------------------------------------------------------- validation

/** Returns a list of problems; an empty list means the config is valid. */
export function validatePresentationConfig(
  cfg: DfPresentationConfig = DF_PRESENTATION_CONFIG,
  maxGain: number = DEFAULT_SHARED_LIMITS.maxGain,
): string[] {
  const errors: string[] = [];
  const check = (ok: boolean, msg: string): void => {
    if (!ok) errors.push(msg);
  };
  const unit = (v: number): boolean => Number.isFinite(v) && v >= 0 && v <= 1;
  const hex = /^#[0-9A-Fa-f]{6}$/;

  for (const [k, v] of Object.entries(cfg.palette)) check(hex.test(v), `palette.${k} must be #RRGGBB`);

  const l = cfg.layout;
  check(Math.abs(l.aspectRatio - 16 / 9) < 1e-9, 'layout.aspectRatio must be 16/9');
  check(l.conceptualWidth > 0 && l.padding >= 0, 'layout.conceptualWidth/padding invalid');
  check(l.regions.header + l.regions.screen + l.regions.buttonsRow <= 1, 'layout.regions must sum to <= 1');
  check(l.columns.grille + l.columns.screen + l.columns.knobPanel <= 1, 'layout.columns must sum to <= 1');
  const positive = (v: number): boolean => Number.isFinite(v) && v > 0;
  check(positive(l.gap) && positive(l.border) && positive(l.panelBorder), 'layout.gap/border/panelBorder must be positive');
  for (const [name, v] of [...Object.entries(l.minRegions), ...Object.entries(l.minColumns)]) {
    check(positive(v), `layout.min* ${name} must be positive`);
  }
  const kp = l.knobPanel;
  check([kp.padding, kp.gap, kp.platePadding, kp.plateBorder, kp.minKnob].every(positive), 'layout.knobPanel values must be positive');
  check(kp.minKnob <= cfg.knob.size, 'layout.knobPanel.minKnob must not exceed knob.size');
  const br = l.bottomRow;
  check(
    [br.paddingX, br.paddingY, br.gap, br.padGap, br.keyGap, br.padSize, br.ledSize, br.keyHeight, br.keyPaddingX, br.keyBorder].every(positive) &&
      Object.values(br.keyWidths).every(positive),
    'layout.bottomRow values must be positive',
  );

  check(cfg.crt.gridColumns > 0 && cfg.crt.gridRows > 0, 'crt grid must be positive');
  for (const k of ['scanlineAlpha', 'glow', 'curvature', 'noiseAlpha', 'noiseDensity', 'reflectionAlpha'] as const) {
    check(unit(cfg.crt[k]), `crt.${k} must be 0..1`);
  }

  const tx = cfg.textures;
  check(positive(tx.pixelScale), 'textures.pixelScale must be positive');
  check(Number.isInteger(tx.seed), 'textures.seed must be an integer');
  check(Number.isInteger(tx.wood.width) && Number.isInteger(tx.wood.height) && tx.wood.width >= 16 && tx.wood.height >= 16,
    'textures.wood size must be integers >= 16');
  check(Number.isInteger(tx.metal.size) && tx.metal.size >= 8 && Number.isInteger(tx.plastic.size) && tx.plastic.size >= 8,
    'textures.metal/plastic size must be integers >= 8');
  const gr = tx.grille;
  check(Number.isInteger(gr.slotHeight) && gr.slotHeight >= 3 && gr.slotPitch >= gr.slotHeight + 2 && gr.margin >= 3,
    'textures.grille slot geometry invalid');
  check([tx.wood.scratches, tx.wood.wearPatches, gr.dust, gr.scratches, gr.wearBlobs].every((v) => Number.isInteger(v) && v >= 0),
    'textures counts must be integers >= 0');

  const w = cfg.wave;
  check(w.samples >= 8, 'wave.samples must be >= 8');
  check(unit(w.baseAmplitude) && unit(w.flatVibration), 'wave amplitudes must be 0..1');
  check(w.flatVibration < w.baseAmplitude, 'wave.flatVibration must be below baseAmplitude');
  check(w.harmonics >= 0 && w.noiseStepMs > 0 && w.cycles > 0, 'wave.harmonics/noiseStepMs/cycles invalid');

  const ty = cfg.typography.sizes;
  check(ty.title > 0 && ty.label > 0 && ty.readout > 0 && ty.small > 0, 'typography.sizes must be positive');
  check(cfg.typography.letterSpacing >= 0 && cfg.typography.textShadow >= 0, 'typography.letterSpacing/textShadow must be >= 0');

  const k = cfg.knob;
  check(Number.isInteger(k.grips) && k.grips >= 8, 'knob.grips must be an integer >= 8');
  check(Number.isInteger(k.ticks) && k.ticks >= 2, 'knob.ticks must be an integer >= 2');
  check(k.size > 0 && k.indicator.width > 0 && k.indicator.length > 0, 'knob.size/indicator invalid');
  check(k.indicator.style === 'line' || k.indicator.style === 'dot', 'knob.indicator.style must be line or dot');
  check(k.sensitivity > 0, 'knob.sensitivity must be positive');
  check(k.sweep > 0 && k.sweep < 2 * Math.PI, 'knob.sweep must be within (0, 2pi)');
  check(k.fineStep > 0 && k.coarseStep >= k.fineStep, 'knob steps invalid');

  check(cfg.buttons.icons.length === 4, 'buttons.icons must list four icons');
  for (const [name, color] of Object.entries(cfg.buttons.colors)) {
    check(hex.test(color), `buttons.colors.${name} must be #RRGGBB`);
  }
  check(cfg.buttons.iconCoverage >= 0.6 && cfg.buttons.iconCoverage <= 0.65, 'buttons.iconCoverage must be within 0.6..0.65');
  check(cfg.buttons.pressShift >= 1 && cfg.buttons.pressShift <= 2, 'buttons.pressShift must be within 1..2 art pixels');
  check(cfg.buttons.disabledBrightness > 0 && cfg.buttons.disabledBrightness < 1, 'buttons.disabledBrightness must be in (0, 1)');
  for (const lang of ['es', 'en'] as const) {
    check(cfg.buttons.stateNames[lang].pressed.length > 0 && cfg.buttons.stateNames[lang].lit.length > 0, `buttons.stateNames.${lang} must not be empty`);
    for (const icon of cfg.buttons.icons) {
      check((cfg.buttons.names[lang][icon] ?? '').length > 0, `buttons.names.${lang}.${icon} must not be empty`);
    }
  }
  check(cfg.buttons.labelsEn.repeat.length > 0 && cfg.buttons.labelsEn.transmit.length > 0, 'buttons.labelsEn must not be empty');

  for (let r = 1 as DfRound; r <= 5; r = (r + 1) as DfRound) {
    const c = cfg.corruptionByRound[r];
    check(!!c && unit(c.interference) && unit(c.glitchChance) && unit(c.distortion) && unit(c.falseButtonActivation),
      `corruptionByRound[${r}] invalid`);
    if (c) check(c.falseButtonActivation === 0, `falseButtonActivation must be 0 (false activations were removed, round ${r})`);
    if (r > 1) {
      const prev = cfg.corruptionByRound[(r - 1) as DfRound];
      check(!!c && c.interference >= prev.interference, `interference must not decrease at round ${r}`);
    }
  }

  const a = cfg.audio;
  check(a.basePath.endsWith('/') && !a.basePath.startsWith('/'), 'audio.basePath must be relative and end with "/"');
  check(isLocalRelativeFile(a.basePath), 'audio.basePath must be a local relative path');
  for (const file of [...Object.values(a.sfx), ...Object.values(a.voices.en), ...Object.values(a.voices.es)]) {
    check(typeof file === 'string' && isLocalRelativeFile(file), `audio file ${String(file)} must be local and relative`);
  }
  for (const [id, gain] of Object.entries(a.gains)) {
    check(gain >= 0 && gain <= maxGain, `gain for ${id} must be within 0..${maxGain}`);
  }
  for (const id of [...SFX_IDS, ...VOICE_IDS]) {
    check(a.gains[id] !== undefined && a.routing[id] !== undefined, `missing gain or routing for ${id}`);
  }
  check(
    a.staticGain.min >= 0 && a.staticGain.min <= a.staticGain.max && a.staticGain.max <= maxGain,
    'staticGain range invalid',
  );
  check(Number.isFinite(a.staticGain.exponent) && a.staticGain.exponent > 0, 'staticGain.exponent must be > 0');
  const vc = a.voiceClarity;
  check(vc.minVoiceGain >= 0 && vc.minVoiceGain <= vc.maxVoiceGain && vc.maxVoiceGain <= maxGain, 'voiceClarity gains invalid');
  check(vc.lowpassMinHz > 0 && vc.lowpassMinHz < vc.lowpassMaxHz, 'voiceClarity lowpass range invalid');
  check(Number.isFinite(vc.gainExponent) && vc.gainExponent > 0, 'voiceClarity.gainExponent must be > 0');
  check(Number.isFinite(vc.filterExponent) && vc.filterExponent > 0, 'voiceClarity.filterExponent must be > 0');
  const rf = a.radioFilter;
  check(rf.highpassHz > 0 && rf.highpassHz < rf.lowpassHz, 'radioFilter cutoffs invalid');
  check(Number.isFinite(rf.q) && rf.q > 0, 'radioFilter.q must be > 0');
  check(a.fadeInMs >= DEFAULT_SHARED_LIMITS.minRampMs && a.fadeOutMs >= DEFAULT_SHARED_LIMITS.minRampMs, 'fades below minRampMs');
  const p = a.priorities;
  check(Object.values(p).every((v) => Number.isFinite(v)), 'audio.priorities must be numbers');

  const n = cfg.narrative;
  check(n.defaultLanguage === 'es' || n.defaultLanguage === 'en', 'narrative.defaultLanguage must be es or en');
  check(n.victorySilenceMs === 3000, 'victorySilenceMs must be 3000');
  for (const id of VOICE_IDS) check(n.fallbackMs[id] > 0, `fallbackMs for ${id} must be positive`);
  check(n.incomingMs >= 0 && n.prepareMs >= 0 && n.reactionMs >= 0, 'narrative durations must be >= 0');
  const minRamp = DEFAULT_SHARED_LIMITS.minRampMs;
  check(n.fragmentMinMs > 0 && n.fragmentMinMs <= n.fragmentMaxMs, 'narrative fragment range invalid');
  check(n.samFragmentMinMs > 0 && n.samFragmentMinMs <= n.samFragmentMaxMs, 'narrative Sam fragment range invalid');
  check(n.fragmentPauseMinMs >= 0 && n.fragmentPauseMinMs <= n.fragmentPauseMaxMs, 'narrative fragment pause range invalid');
  check(n.fragmentMaxRatio > 0 && n.fragmentMaxRatio <= 1, 'narrative.fragmentMaxRatio must be in (0, 1]');
  check(Number.isFinite(n.clarityRampMs) && n.clarityRampMs >= minRamp, 'narrative.clarityRampMs below minRampMs');
  check(
    Number.isFinite(n.fragmentEdgeFadeMs) && n.fragmentEdgeFadeMs >= minRamp && n.fragmentEdgeFadeMs <= 80,
    'narrative.fragmentEdgeFadeMs must be within minRampMs..80',
  );
  check(2 * n.fragmentEdgeFadeMs <= Math.min(n.fragmentMinMs, n.samFragmentMinMs), 'narrative edge fades exceed the shortest fragment');

  check(cfg.horror.maxConcurrent >= 1 && cfg.horror.maxConcurrent <= 2, 'horror.maxConcurrent must be 1..2');
  for (const r of [1, 2, 3, 4, 5] as const) {
    check(cfg.horror.byRound[r].minIntervalMs > 0, `horror round ${r} minIntervalMs must be positive`);
  }
  const h = cfg.horror;
  check(Number.isInteger(h.ambientWhisperFromRound) && h.ambientWhisperFromRound >= 1, 'horror.ambientWhisperFromRound must be a round number');
  check(h.jitterFraction >= 0 && h.jitterFraction <= 1, 'horror.jitterFraction must be 0..1');
  check(h.resumeDelayMs >= 0 && h.sceneGuardMs >= 0, 'horror.resumeDelayMs/sceneGuardMs must be >= 0');
  check(h.narrativeDuckGain > 0 && h.narrativeDuckGain <= 1, 'horror.narrativeDuckGain must be in (0, 1]');
  check(h.sceneStopFadeMs >= minRamp, 'horror.sceneStopFadeMs below minRampMs');
  for (const id of [...SFX_IDS, 'ambient-whisper' as const]) {
    check(Number.isFinite(h.fadeInMs[id]) && h.fadeInMs[id] >= minRamp, `horror.fadeInMs for ${id} invalid`);
  }

  const cf = n.confirmations;
  check(cf.r3SilenceMs >= 0 && cf.r4TransitionMs >= 0, 'narrative.confirmations must be >= 0');
  check(Number.isFinite(n.sceneDuckRampMs) && n.sceneDuckRampMs >= minRamp, 'narrative.sceneDuckRampMs below minRampMs');
  check(n.scenes[1].length === 0, 'narrative.scenes[1] must be empty');
  for (const r of [1, 2, 3, 4, 5] as const) {
    const steps = n.scenes[r];
    steps.forEach((step, i) => {
      const where = `narrative.scenes[${r}][${i}]`;
      check(a.gains[step.id] !== undefined, `${where}: unknown sample ${step.id}`);
      check(step.offsetMs >= 0 && step.durationMs >= 0 && step.gapBeforeMs >= 0, `${where}: times must be >= 0`);
      check(step.gain >= 0 && step.gain <= maxGain, `${where}: gain must be within 0..${maxGain}`);
      if (step.voiceLeadMs !== undefined || step.gainUnderVoice !== undefined) {
        check(i === steps.length - 1, `${where}: voiceLeadMs applies to the last step only`);
        check(step.voiceLeadMs !== undefined && step.voiceLeadMs >= 0, `${where}: gainUnderVoice needs voiceLeadMs`);
        check(
          step.gainUnderVoice === undefined || (step.gainUnderVoice >= 0 && step.gainUnderVoice <= maxGain),
          `${where}: gainUnderVoice must be within 0..${maxGain}`,
        );
      }
    });
  }

  return errors;
}
