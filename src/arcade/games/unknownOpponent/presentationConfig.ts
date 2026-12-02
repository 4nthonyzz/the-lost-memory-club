/**
 * UNKNOWN OPPONENT presentation configuration (Batch 08-B, task 4.25).
 *
 * Pure module: one frozen object and a validator. No React, DOM, randomness, clocks, or storage.
 * Every value here is PROVISIONAL (pending playtest and art review). These values are presentation
 * only and are separate from the combat config (`config.ts`), which stays frozen.
 *
 * Gain rules: `musicGain` stays below `cueGain`, and both stay at or below the shared master ceiling
 * `DEFAULT_SHARED_LIMITS.maxGain`. Effect caps stay within the shared limits where a shared limit exists.
 * The provisional reward is development-only content and is never a claimed unlock.
 */

import { DEFAULT_SHARED_LIMITS, type SharedLimits } from '../../shared/limits';
import type { EnemyPhase } from './config';

/** Colors of one Enemy_Phase look. All values are CSS hex strings. */
export interface PhasePalette {
  readonly background: string;
  readonly floor: string;
  readonly neon: string;
  readonly enemyBody: string;
  readonly accent: string;
}

// ===== BEGIN anatomy types (Batch 08-B.1, task 4.33) =====

/** Face drawn on a fighter head. `void` is black eyes only, `brokenSmile` is black eyes plus a wide broken grin. */
export type FaceMode = 'normal' | 'smirk' | 'hollow' | 'void' | 'brokenSmile';

export const FACE_MODES: readonly FaceMode[] = Object.freeze(['normal', 'smirk', 'hollow', 'void', 'brokenSmile'] as FaceMode[]);

/**
 * Body proportions of one look. All "steps" are multiples of the sprite pixel grid (4 px), so the values scale
 * with nothing but the grid. Presentation only: the committed attack reach, bands, and hit boxes never read them.
 */
export interface AnatomyParams {
  /** Steps the cranium is sheared forward over the jaw (head tilt). */
  readonly headTilt: number;
  /** Steps the front shoulder drops and the back shoulder rises. */
  readonly shoulderAsymmetry: number;
  /** Steps of forward hunch of the upper body (the upper torso shifts by half of it, rounded down). */
  readonly hunch: number;
  /** Multiplier of the torso half width. */
  readonly torsoWidthScale: number;
  /** Multiplier of the DECORATIVE arm length. The committed attack limb always uses the exact reach. */
  readonly armLengthScale: number;
  /** Hand size in steps (square). */
  readonly handSize: number;
  /** Finger or claw length in steps below the hand (0 = no fingers). */
  readonly clawLength: number;
  /** Fraction of the standing height the head is lowered between the shoulders. */
  readonly headDrop: number;
  /** Steps the knees are bent (also lowers the body by the same amount). */
  readonly legBend: number;
  /** Length in steps of the hair strands hanging over the face (0 = none). */
  readonly hairStrands: number;
  /** Multiplier of the pose lean (below 1 reads stiffer and more upright). */
  readonly leanScale: number;
  /** 1 = fists-up guard in the stance poses, 0 = arms hang. Blended looks switch at 0.5. */
  readonly guard: number;
  readonly faceMode: FaceMode;
}

/** Colors of one character look. The jacket color comes from the phase palette `enemyBody` (or the player body). */
export interface LookColors {
  readonly skin: string;
  readonly hair: string;
  readonly shirt: string;
  readonly pants: string;
  readonly belt: string;
  readonly shoe: string;
  readonly sole: string;
}

export interface AnatomyLimits {
  readonly maxHeadTilt: number;
  readonly maxShoulderAsymmetry: number;
  readonly maxHunch: number;
  readonly minTorsoWidthScale: number;
  readonly maxTorsoWidthScale: number;
  /** Upper bound of `armLengthScale`; keeps decorative idle arms inside the body footprint (vertical clamp). */
  readonly maxArmLengthScale: number;
  readonly maxHandSize: number;
  readonly maxClawLength: number;
  readonly maxHeadDrop: number;
  readonly maxLegBend: number;
  readonly maxHairStrands: number;
  readonly maxLeanScale: number;
}

export interface UoAnatomyConfig {
  readonly phases: Readonly<Record<EnemyPhase, AnatomyParams>>;
  /** Leo, the player. The Reflection ends on exactly these numbers (its face mode is staged by the reveal). */
  readonly player: AnatomyParams;
  readonly looks: {
    readonly leo: LookColors;
    readonly stranger: LookColors;
    readonly anomaly: LookColors;
    readonly entity: LookColors;
  };
  readonly limits: AnatomyLimits;
  /** Number of pixel-break specks around the Reflection once it is recognised (hidden in reduced distortion). */
  readonly reflectionSpecks: number;
}

// ===== END anatomy types =====

// ===== BEGIN audio samples types (Batch 08-B.1, task 4.34) =====
//
// LAST EXIT integration: procedural audio only. The development-only local WAV samples of the original batch (their
// file table, base path and dev gate) were removed together with `uoSamples.ts`; the original audio resources are
// kept outside this repository. What remains here shapes the procedural cues and music (speaker band per phase) or
// documents the original sample timeline values; none of it loads a file.

/** Band of the small arcade speaker (high-pass, then low-pass). */
export interface SpeakerFilter {
  readonly highpassHz: number;
  readonly lowpassHz: number;
}

export interface UoAudioSamplesConfig {
  /** Arcade speaker profile: music, impacts, block, and CRT sounds come out of the cabinet speaker. */
  readonly speaker: {
    readonly phases: Readonly<Record<EnemyPhase, SpeakerFilter>>;
    /** Mild waveshaper amount, 0 to 0.5 (0 = off). */
    readonly saturation: number;
    /** 0 = mono (centred), 1 = full stereo. Narrow by default. */
    readonly stereoWidth: number;
  };
  /** Supernatural profile: no speaker filter, restrained stereo placement. */
  readonly supernatural: { readonly maxPan: number };
  /** Multiplier (0 to 1) of the dark-drone sample gain per phase. */
  readonly droneGain: Readonly<Record<EnemyPhase, number>>;
  readonly triggers: {
    /** Anomaly only: one whisper or footsteps sample per interval, alternating, by the presentation clock. */
    readonly anomalyAmbientIntervalMs: number;
    /** CRT glitch sample once when the Stranger to Anomaly transition starts. */
    readonly transformCrtGlitch: boolean;
    /** Restrained stinger sample once when the Anomaly to Entity transition starts. */
    readonly entityTransformStinger: boolean;
  };
  /** Reveal timeline in ms from the start of the Reveal_Event. */
  readonly reveal: {
    readonly silenceUntilMs: number;
    readonly heartbeatAtMs: number;
    readonly heartbeatRepeatMs: number;
    readonly heartbeatUntilMs: number;
    readonly stinger: boolean;
    readonly stingerAtMs: number;
  };
  readonly narrative: {
    /** Synthetic (browser) speech is off by default for Unknown Opponent. Captions are always shown. */
    readonly syntheticSpeechDefault: boolean;
  };
}

// ===== END audio samples types =====

export interface UoPresentationConfig {
  readonly palette: Readonly<Record<EnemyPhase, PhasePalette>>;
  readonly playerPalette: { readonly body: string; readonly accent: string };
  readonly spectators: { readonly count: number };
  readonly audio: {
    /** Gain of the phase music. Must stay below `cueGain`. */
    readonly musicGain: number;
    /** Reference gain of the gameplay cues (the shared master ceiling). */
    readonly cueGain: number;
  };
  readonly victory: {
    readonly distortMs: number;
    readonly photoFadeMs: number;
    /** Minimum time the final hold stays before it may be dismissed. */
    readonly minHoldMs: number;
  };
  readonly defeat: { readonly corruptionMs: number };
  readonly effects: {
    readonly maxColorSeparationPx: number;
    readonly maxScanlineAlpha: number;
    readonly maxDisruptionPixels: number;
    readonly crackLifetimeMs: number;
  };
  /** Character anatomy (task 4.33), provisional. */
  readonly anatomy: UoAnatomyConfig;
  /**
   * Local audio samples, arcade speaker profile and speech default (task 4.34), provisional. A separate key from
   * `audio` (music and cue gains), which `uoMusic.ts` and its tests use as `Pick<..., 'audio'>`.
   */
  readonly audioSamples: UoAudioSamplesConfig;
  readonly provisionalReward: {
    /** `null` means the procedural placeholder is drawn. */
    readonly photographSrc: string | null;
    readonly caption: string;
    readonly devOnly: boolean;
    readonly clue: { readonly text: string; readonly provisional: boolean; readonly devOnly: boolean };
  };
}

export const UO_PRESENTATION_CONFIG: Readonly<UoPresentationConfig> = Object.freeze({
  palette: Object.freeze({
    // The Stranger: warm, ordinary light. `enemyBody` is the burgundy jacket (task 4.33).
    stranger: Object.freeze({
      background: '#2a1d16',
      floor: '#4a3426',
      neon: '#ffb45e',
      enemyBody: '#7a2433',
      accent: '#ffd9a8',
    }),
    // The Anomaly: violet. `enemyBody` is a duller burgundy jacket (task 4.33).
    anomaly: Object.freeze({
      background: '#1c1230',
      floor: '#33224f',
      neon: '#a56bff',
      enemyBody: '#66283f',
      accent: '#d9c2ff',
    }),
    // The Entity: dark crimson.
    entity: Object.freeze({
      background: '#1d0709',
      floor: '#33100f',
      neon: '#d1243a',
      enemyBody: '#7d1020',
      accent: '#ff8a96',
    }),
    // The Reflection: the player's teal.
    reflection: Object.freeze({
      background: '#0a1d22',
      floor: '#143339',
      neon: '#3fc5c0',
      enemyBody: '#4a9aa6',
      accent: '#b6f0ee',
    }),
  }),
  playerPalette: Object.freeze({ body: '#4a9aa6', accent: '#b6f0ee' }),
  spectators: Object.freeze({ count: 7 }),
  audio: Object.freeze({
    musicGain: 0.12,
    cueGain: DEFAULT_SHARED_LIMITS.maxGain,
  }),
  victory: Object.freeze({ distortMs: 600, photoFadeMs: 900, minHoldMs: 1200 }),
  defeat: Object.freeze({ corruptionMs: 700 }),
  effects: Object.freeze({
    maxColorSeparationPx: 2,
    maxScanlineAlpha: 0.12,
    maxDisruptionPixels: 24,
    crackLifetimeMs: 500,
  }),
  // ===== BEGIN anatomy values (Batch 08-B.1, task 4.33, all PROVISIONAL pending art review) =====
  anatomy: Object.freeze({
    phases: Object.freeze({
      // The Stranger: Leo's build, burgundy outfit, smirk, stiffer and more upright (half the pose lean).
      stranger: Object.freeze({
        headTilt: 0,
        shoulderAsymmetry: 0,
        hunch: 0,
        torsoWidthScale: 1,
        armLengthScale: 1,
        handSize: 2,
        clawLength: 0,
        headDrop: 0,
        legBend: 0,
        hairStrands: 0,
        leanScale: 0.5,
        guard: 1,
        faceMode: 'smirk',
      } as AnatomyParams),
      // The Anomaly: tilted head, uneven shoulders, slight hunch, long spread hands, hollow sockets.
      anomaly: Object.freeze({
        headTilt: 1,
        shoulderAsymmetry: 2,
        hunch: 2,
        torsoWidthScale: 0.95,
        armLengthScale: 1.25,
        handSize: 3,
        clawLength: 2,
        headDrop: 0.04,
        legBend: 0,
        hairStrands: 0,
        leanScale: 0.8,
        guard: 0,
        faceMode: 'hollow',
      } as AnatomyParams),
      // The Entity: very hunched, head lowered between the shoulders, narrow torso, very long thin arms with claws.
      entity: Object.freeze({
        headTilt: 1,
        shoulderAsymmetry: 1,
        hunch: 5,
        torsoWidthScale: 0.7,
        armLengthScale: 1.6,
        handSize: 2,
        clawLength: 5,
        headDrop: 0.1,
        legBend: 3,
        hairStrands: 8,
        leanScale: 0.6,
        guard: 0,
        faceMode: 'hollow',
      } as AnatomyParams),
      // The Reflection ends as Leo (same numbers as `player`); the face mode is staged by the reveal.
      reflection: Object.freeze({
        headTilt: 0,
        shoulderAsymmetry: 0,
        hunch: 0,
        torsoWidthScale: 1,
        armLengthScale: 1,
        handSize: 2,
        clawLength: 0,
        headDrop: 0,
        legBend: 0,
        hairStrands: 0,
        leanScale: 1,
        guard: 1,
        faceMode: 'brokenSmile',
      } as AnatomyParams),
    }),
    // Leo: balanced fists-up stance, focused brows.
    player: Object.freeze({
      headTilt: 0,
      shoulderAsymmetry: 0,
      hunch: 0,
      torsoWidthScale: 1,
      armLengthScale: 1,
      handSize: 2,
      clawLength: 0,
      headDrop: 0,
      legBend: 0,
      hairStrands: 0,
      leanScale: 1,
      guard: 1,
      faceMode: 'normal',
    } as AnatomyParams),
    looks: Object.freeze({
      // Messy dark-brown hair, light skin, light-grey shirt, dark-grey jeans, white sneakers.
      leo: Object.freeze({
        skin: '#d9ab82',
        hair: '#3a2418',
        shirt: '#c9ccd2',
        pants: '#3a3f4a',
        belt: '#1d1a1f',
        shoe: '#f1f1ee',
        sole: '#9aa0aa',
      }),
      // Darker hair, cream shirt, burgundy trousers.
      stranger: Object.freeze({
        skin: '#d2a47c',
        hair: '#1f1410',
        shirt: '#e8dcc0',
        pants: '#5a1b28',
        belt: '#241014',
        shoe: '#2a1a1a',
        sole: '#120a0a',
      }),
      anomaly: Object.freeze({
        skin: '#b7aac9',
        hair: '#17101a',
        shirt: '#b8a8a8',
        pants: '#1d1a22',
        belt: '#0d0b10',
        shoe: '#1a1620',
        sole: '#0b0910',
      }),
      entity: Object.freeze({
        skin: '#8c5a60',
        hair: '#12060a',
        shirt: '#4a1a1f',
        pants: '#2a0c10',
        belt: '#12060a',
        shoe: '#1d0a0d',
        sole: '#0a0305',
      }),
    }),
    limits: Object.freeze({
      maxHeadTilt: 3,
      maxShoulderAsymmetry: 3,
      maxHunch: 8,
      minTorsoWidthScale: 0.5,
      maxTorsoWidthScale: 1.2,
      maxArmLengthScale: 2,
      maxHandSize: 4,
      maxClawLength: 8,
      maxHeadDrop: 0.2,
      maxLegBend: 4,
      maxHairStrands: 12,
      maxLeanScale: 1.5,
    }),
    reflectionSpecks: 3,
  }) as UoAnatomyConfig,
  // ===== END anatomy values =====
  // ===== BEGIN audio samples values (Batch 08-B.1, task 4.34, all PROVISIONAL) =====
  // The samples are for local development testing only; redistribution is under review (license not settled).
  audioSamples: Object.freeze({
    speaker: Object.freeze({
      phases: Object.freeze({
        stranger: Object.freeze({ highpassHz: 150, lowpassHz: 6500 }),
        anomaly: Object.freeze({ highpassHz: 180, lowpassHz: 4500 }),
        entity: Object.freeze({ highpassHz: 220, lowpassHz: 3000 }),
        reflection: Object.freeze({ highpassHz: 250, lowpassHz: 2500 }),
      }),
      saturation: 0.15,
      stereoWidth: 0,
    }),
    supernatural: Object.freeze({ maxPan: 0.35 }),
    droneGain: Object.freeze({ stranger: 0, anomaly: 0.5, entity: 0.9, reflection: 0 }),
    triggers: Object.freeze({
      anomalyAmbientIntervalMs: 9000,
      transformCrtGlitch: true,
      entityTransformStinger: true,
    }),
    reveal: Object.freeze({
      silenceUntilMs: 1000,
      heartbeatAtMs: 1000,
      heartbeatRepeatMs: 800,
      heartbeatUntilMs: 3000,
      stinger: true,
      stingerAtMs: 2000,
    }),
    narrative: Object.freeze({ syntheticSpeechDefault: false }),
  }) as UoAudioSamplesConfig,
  // ===== END audio samples values =====
  provisionalReward: Object.freeze({
    photographSrc: null,
    caption: 'Leo, Maya, Sam and Julian \u2014 Midnight Rentals, 1998',
    devOnly: true,
    clue: Object.freeze({ text: '104.9 MHz', provisional: true, devOnly: true }),
  }),
}) as Readonly<UoPresentationConfig>;

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

function fail(message: string): never {
  throw new RangeError(`UO_PRESENTATION_CONFIG: ${message}`);
}

function requireFinite(name: string, value: number): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${name} must be a finite number`);
}

function requireGain(name: string, value: number, max: number): void {
  requireFinite(name, value);
  if (value < 0) fail(`${name} must not be negative`);
  if (value > max) fail(`${name} must not exceed ${max}`);
}

function requirePositive(name: string, value: number): void {
  requireFinite(name, value);
  if (!(value > 0)) fail(`${name} must be greater than 0`);
}

function requireNonNegative(name: string, value: number): void {
  requireFinite(name, value);
  if (value < 0) fail(`${name} must not be negative`);
}

function requireColor(name: string, value: string): void {
  if (typeof value !== 'string' || !HEX_COLOR.test(value)) fail(`${name} must be a #rrggbb color`);
}

/**
 * Throws a `RangeError` with an English message when a value is unsafe: gains above the shared ceiling,
 * music not below the cue gain, non-positive durations, negative caps, caps above the shared limits,
 * an invalid spectator count, or a malformed color. Returns normally for a valid config.
 */
export function validatePresentationConfig(
  config: Readonly<UoPresentationConfig> = UO_PRESENTATION_CONFIG,
  limits: Readonly<SharedLimits> = DEFAULT_SHARED_LIMITS,
): void {
  const { audio, victory, defeat, effects, spectators } = config;

  requireGain('audio.cueGain', audio.cueGain, limits.maxGain);
  requireGain('audio.musicGain', audio.musicGain, limits.maxGain);
  if (!(audio.musicGain < audio.cueGain)) fail('audio.musicGain must be below audio.cueGain');

  requirePositive('victory.distortMs', victory.distortMs);
  requirePositive('victory.photoFadeMs', victory.photoFadeMs);
  requirePositive('victory.minHoldMs', victory.minHoldMs);
  requirePositive('defeat.corruptionMs', defeat.corruptionMs);
  requirePositive('effects.crackLifetimeMs', effects.crackLifetimeMs);

  requireNonNegative('effects.maxColorSeparationPx', effects.maxColorSeparationPx);
  requireNonNegative('effects.maxScanlineAlpha', effects.maxScanlineAlpha);
  requireNonNegative('effects.maxDisruptionPixels', effects.maxDisruptionPixels);
  if (effects.maxColorSeparationPx > limits.maxDisplacementPx) {
    fail(`effects.maxColorSeparationPx must not exceed ${limits.maxDisplacementPx}`);
  }
  if (effects.maxScanlineAlpha > 1) fail('effects.maxScanlineAlpha must not exceed 1');

  if (!Number.isInteger(spectators.count) || spectators.count < 0) {
    fail('spectators.count must be a non-negative integer');
  }

  for (const phase of Object.keys(config.palette) as EnemyPhase[]) {
    const p = config.palette[phase];
    requireColor(`palette.${phase}.background`, p.background);
    requireColor(`palette.${phase}.floor`, p.floor);
    requireColor(`palette.${phase}.neon`, p.neon);
    requireColor(`palette.${phase}.enemyBody`, p.enemyBody);
    requireColor(`palette.${phase}.accent`, p.accent);
  }
  requireColor('playerPalette.body', config.playerPalette.body);
  requireColor('playerPalette.accent', config.playerPalette.accent);

  validateAnatomy(config.anatomy);
  validateAudioSamples(config.audioSamples);
}

// ===== BEGIN audio samples validation (task 4.34) =====

function validateAudioSamples(a: UoAudioSamplesConfig): void {
  for (const phase of Object.keys(a.speaker.phases) as EnemyPhase[]) {
    const f = a.speaker.phases[phase];
    requirePositive(`audioSamples.speaker.phases.${phase}.highpassHz`, f.highpassHz);
    requirePositive(`audioSamples.speaker.phases.${phase}.lowpassHz`, f.lowpassHz);
    if (!(f.highpassHz < f.lowpassHz)) fail(`audioSamples.speaker.phases.${phase}: highpassHz must be below lowpassHz`);
  }
  requireRange('audioSamples.speaker.saturation', a.speaker.saturation, 0, 0.5);
  requireRange('audioSamples.speaker.stereoWidth', a.speaker.stereoWidth, 0, 1);
  requireRange('audioSamples.supernatural.maxPan', a.supernatural.maxPan, 0, 0.5);
  for (const phase of Object.keys(a.droneGain) as EnemyPhase[]) {
    requireRange(`audioSamples.droneGain.${phase}`, a.droneGain[phase], 0, 1);
  }
  requirePositive('audioSamples.triggers.anomalyAmbientIntervalMs', a.triggers.anomalyAmbientIntervalMs);
  const r = a.reveal;
  requireNonNegative('audioSamples.reveal.silenceUntilMs', r.silenceUntilMs);
  requirePositive('audioSamples.reveal.heartbeatAtMs', r.heartbeatAtMs);
  requirePositive('audioSamples.reveal.heartbeatRepeatMs', r.heartbeatRepeatMs);
  requirePositive('audioSamples.reveal.heartbeatUntilMs', r.heartbeatUntilMs);
  requirePositive('audioSamples.reveal.stingerAtMs', r.stingerAtMs);
  if (r.heartbeatAtMs < r.silenceUntilMs) fail('audioSamples.reveal.heartbeatAtMs must not be before silenceUntilMs');
  if (r.stingerAtMs < r.silenceUntilMs) fail('audioSamples.reveal.stingerAtMs must not be before silenceUntilMs');
  if (!(r.heartbeatUntilMs > r.heartbeatAtMs)) fail('audioSamples.reveal.heartbeatUntilMs must be after heartbeatAtMs');
}

// ===== END audio samples validation =====

// ===== BEGIN anatomy validation (task 4.33) =====

function requireRange(name: string, value: number, min: number, max: number): void {
  requireFinite(name, value);
  if (value < min) fail(`${name} must be at least ${min}`);
  if (value > max) fail(`${name} must not exceed ${max}`);
}

function validateAnatomyParams(name: string, p: AnatomyParams, l: AnatomyLimits): void {
  requireRange(`${name}.headTilt`, p.headTilt, 0, l.maxHeadTilt);
  requireRange(`${name}.shoulderAsymmetry`, p.shoulderAsymmetry, 0, l.maxShoulderAsymmetry);
  requireRange(`${name}.hunch`, p.hunch, 0, l.maxHunch);
  requireRange(`${name}.torsoWidthScale`, p.torsoWidthScale, l.minTorsoWidthScale, l.maxTorsoWidthScale);
  requireRange(`${name}.armLengthScale`, p.armLengthScale, 0, l.maxArmLengthScale);
  requireRange(`${name}.handSize`, p.handSize, 1, l.maxHandSize);
  requireRange(`${name}.clawLength`, p.clawLength, 0, l.maxClawLength);
  requireRange(`${name}.headDrop`, p.headDrop, 0, l.maxHeadDrop);
  requireRange(`${name}.legBend`, p.legBend, 0, l.maxLegBend);
  requireRange(`${name}.hairStrands`, p.hairStrands, 0, l.maxHairStrands);
  requireRange(`${name}.leanScale`, p.leanScale, 0, l.maxLeanScale);
  requireRange(`${name}.guard`, p.guard, 0, 1);
  if (!FACE_MODES.includes(p.faceMode)) fail(`${name}.faceMode is not a known face mode`);
}

function validateAnatomy(anatomy: UoAnatomyConfig): void {
  for (const phase of Object.keys(anatomy.phases) as EnemyPhase[]) {
    validateAnatomyParams(`anatomy.phases.${phase}`, anatomy.phases[phase], anatomy.limits);
  }
  validateAnatomyParams('anatomy.player', anatomy.player, anatomy.limits);
  for (const key of Object.keys(anatomy.looks) as (keyof UoAnatomyConfig['looks'])[]) {
    const look = anatomy.looks[key];
    for (const part of Object.keys(look) as (keyof LookColors)[]) requireColor(`anatomy.looks.${key}.${part}`, look[part]);
  }
  if (!Number.isInteger(anatomy.reflectionSpecks) || anatomy.reflectionSpecks < 0) {
    fail('anatomy.reflectionSpecks must be a non-negative integer');
  }
}

// ===== END anatomy validation =====
