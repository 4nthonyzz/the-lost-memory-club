import { describe, expect, it } from 'vitest';
import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import { ENEMY_PHASES } from './config';
import { UO_PRESENTATION_CONFIG, validatePresentationConfig } from './presentationConfig';
import type { UoPresentationConfig } from './presentationConfig';

const CFG = UO_PRESENTATION_CONFIG;

/** Builds a modified copy (the default config is frozen). */
function withOverrides(patch: {
  audio?: Partial<UoPresentationConfig['audio']>;
  victory?: Partial<UoPresentationConfig['victory']>;
  defeat?: Partial<UoPresentationConfig['defeat']>;
  effects?: Partial<UoPresentationConfig['effects']>;
  spectators?: Partial<UoPresentationConfig['spectators']>;
}): UoPresentationConfig {
  return {
    ...CFG,
    audio: { ...CFG.audio, ...patch.audio },
    victory: { ...CFG.victory, ...patch.victory },
    defeat: { ...CFG.defeat, ...patch.defeat },
    effects: { ...CFG.effects, ...patch.effects },
    spectators: { ...CFG.spectators, ...patch.spectators },
  };
}

describe('UO_PRESENTATION_CONFIG', () => {
  it('passes its own validation', () => {
    expect(() => validatePresentationConfig()).not.toThrow();
  });

  it('is frozen at every level that holds values', () => {
    expect(Object.isFrozen(CFG)).toBe(true);
    expect(Object.isFrozen(CFG.audio)).toBe(true);
    expect(Object.isFrozen(CFG.victory)).toBe(true);
    expect(Object.isFrozen(CFG.defeat)).toBe(true);
    expect(Object.isFrozen(CFG.effects)).toBe(true);
    expect(Object.isFrozen(CFG.spectators)).toBe(true);
    expect(Object.isFrozen(CFG.palette)).toBe(true);
    expect(Object.isFrozen(CFG.playerPalette)).toBe(true);
    expect(Object.isFrozen(CFG.provisionalReward)).toBe(true);
    expect(Object.isFrozen(CFG.provisionalReward.clue)).toBe(true);
    for (const phase of ENEMY_PHASES) expect(Object.isFrozen(CFG.palette[phase])).toBe(true);
  });

  it('has the specified provisional values', () => {
    expect(CFG.spectators.count).toBe(7);
    expect(CFG.victory).toEqual({ distortMs: 600, photoFadeMs: 900, minHoldMs: 1200 });
    expect(CFG.defeat).toEqual({ corruptionMs: 700 });
    expect(CFG.effects).toEqual({
      maxColorSeparationPx: 2,
      maxScanlineAlpha: 0.12,
      maxDisruptionPixels: 24,
      crackLifetimeMs: 500,
    });
    expect(CFG.provisionalReward.photographSrc).toBeNull();
    expect(CFG.provisionalReward.devOnly).toBe(true);
    expect(CFG.provisionalReward.caption).toBe('Leo, Maya, Sam and Julian \u2014 Midnight Rentals, 1998');
    expect(CFG.provisionalReward.clue).toEqual({ text: '104.9 MHz', provisional: true, devOnly: true });
  });

  it('keeps music below the cue gain and both within the shared ceiling', () => {
    expect(CFG.audio.musicGain).toBe(0.12);
    expect(CFG.audio.musicGain).toBeLessThan(CFG.audio.cueGain);
    expect(CFG.audio.cueGain).toBeLessThanOrEqual(DEFAULT_SHARED_LIMITS.maxGain);
  });

  it('keeps effect caps within the shared limits', () => {
    expect(CFG.effects.maxColorSeparationPx).toBeLessThanOrEqual(DEFAULT_SHARED_LIMITS.maxDisplacementPx);
  });

  it('defines a palette for every phase and a player palette', () => {
    for (const phase of ENEMY_PHASES) {
      expect(CFG.palette[phase].background).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(CFG.playerPalette.body).toMatch(/^#[0-9a-f]{6}$/i);
  });
});

describe('anatomy config (task 4.33)', () => {
  const A = CFG.anatomy;
  /** Modified copy of the anatomy section (the default is frozen). */
  function withAnatomy(patch: Partial<UoPresentationConfig['anatomy']['phases']['entity']>): UoPresentationConfig {
    return {
      ...CFG,
      anatomy: { ...A, phases: { ...A.phases, entity: { ...A.phases.entity, ...patch } } },
    };
  }

  it('is frozen and valid', () => {
    expect(Object.isFrozen(A)).toBe(true);
    expect(Object.isFrozen(A.phases)).toBe(true);
    expect(Object.isFrozen(A.player)).toBe(true);
    expect(Object.isFrozen(A.looks)).toBe(true);
    for (const phase of ENEMY_PHASES) expect(Object.isFrozen(A.phases[phase])).toBe(true);
    expect(() => validatePresentationConfig()).not.toThrow();
  });

  it('orders the provisional values and keeps the Reflection numbers equal to Leo', () => {
    expect(A.phases.stranger.hunch).toBe(0);
    expect(A.phases.anomaly.hunch).toBeLessThan(A.phases.entity.hunch);
    expect(A.phases.stranger.armLengthScale).toBeLessThan(A.phases.anomaly.armLengthScale);
    expect(A.phases.anomaly.armLengthScale).toBeLessThan(A.phases.entity.armLengthScale);
    expect(A.phases.entity.armLengthScale).toBeLessThanOrEqual(A.limits.maxArmLengthScale);
    expect({ ...A.phases.reflection, faceMode: A.player.faceMode }).toEqual(A.player);
    expect(A.phases.stranger.faceMode).toBe('smirk');
    expect(A.phases.entity.faceMode).toBe('hollow');
  });

  it('rejects out of bound or malformed anatomy values', () => {
    expect(() => validatePresentationConfig(withAnatomy({ armLengthScale: A.limits.maxArmLengthScale + 0.1 }))).toThrow(/armLengthScale/);
    expect(() => validatePresentationConfig(withAnatomy({ hunch: -1 }))).toThrow(/hunch/);
    expect(() => validatePresentationConfig(withAnatomy({ torsoWidthScale: Number.NaN }))).toThrow(RangeError);
    expect(() => validatePresentationConfig(withAnatomy({ headDrop: 0.5 }))).toThrow(/headDrop/);
    expect(() => validatePresentationConfig(withAnatomy({ faceMode: 'angry' as never }))).toThrow(/faceMode/);
  });
});

describe('validatePresentationConfig', () => {
  it('rejects music gain at or above the cue gain', () => {
    expect(() => validatePresentationConfig(withOverrides({ audio: { musicGain: CFG.audio.cueGain } }))).toThrow(
      RangeError,
    );
    expect(() => validatePresentationConfig(withOverrides({ audio: { musicGain: 0.2 + 0.2 } }))).toThrow(RangeError);
  });

  it('rejects gains above the shared ceiling or negative', () => {
    expect(() =>
      validatePresentationConfig(withOverrides({ audio: { cueGain: 0.5, musicGain: 0.1 } })),
    ).toThrow(/cueGain/);
    expect(() => validatePresentationConfig(withOverrides({ audio: { musicGain: -0.01 } }))).toThrow(/musicGain/);
  });

  it('rejects non-positive durations', () => {
    expect(() => validatePresentationConfig(withOverrides({ victory: { distortMs: 0 } }))).toThrow(RangeError);
    expect(() => validatePresentationConfig(withOverrides({ victory: { photoFadeMs: -1 } }))).toThrow(RangeError);
    expect(() => validatePresentationConfig(withOverrides({ victory: { minHoldMs: 0 } }))).toThrow(RangeError);
    expect(() => validatePresentationConfig(withOverrides({ defeat: { corruptionMs: 0 } }))).toThrow(RangeError);
    expect(() => validatePresentationConfig(withOverrides({ effects: { crackLifetimeMs: 0 } }))).toThrow(RangeError);
    expect(() => validatePresentationConfig(withOverrides({ victory: { distortMs: Number.NaN } }))).toThrow(
      RangeError,
    );
  });

  it('rejects negative caps and caps above the shared displacement limit', () => {
    expect(() => validatePresentationConfig(withOverrides({ effects: { maxScanlineAlpha: -0.1 } }))).toThrow(
      RangeError,
    );
    expect(() => validatePresentationConfig(withOverrides({ effects: { maxDisruptionPixels: -1 } }))).toThrow(
      RangeError,
    );
    expect(() => validatePresentationConfig(withOverrides({ effects: { maxColorSeparationPx: -1 } }))).toThrow(
      RangeError,
    );
    expect(() => validatePresentationConfig(withOverrides({ effects: { maxColorSeparationPx: 5 } }))).toThrow(
      /maxColorSeparationPx/,
    );
  });

  it('rejects an invalid spectator count', () => {
    expect(() => validatePresentationConfig(withOverrides({ spectators: { count: -1 } }))).toThrow(RangeError);
    expect(() => validatePresentationConfig(withOverrides({ spectators: { count: 2.5 } }))).toThrow(RangeError);
  });
});

describe('audio samples config (task 4.34)', () => {
  const S = CFG.audioSamples;
  /** Modified copy of the audioSamples block (the default is frozen). */
  function withSamples(patch: Partial<UoPresentationConfig['audioSamples']>): UoPresentationConfig {
    return { ...CFG, audioSamples: { ...S, ...patch } };
  }

  // LAST EXIT integration: the development-only WAV sample table, its base path and its dev gate were removed
  // (procedural audio only). The remaining block is checked below.
  it('is frozen, valid, and references no sample file or local audio path', () => {
    expect(Object.isFrozen(S)).toBe(true);
    expect(Object.isFrozen(S.speaker.phases)).toBe(true);
    expect(() => validatePresentationConfig()).not.toThrow();
    const keys = Object.keys(S);
    expect(keys).not.toContain('samples');
    expect(keys).not.toContain('sampleBasePath');
    expect(keys).not.toContain('devOnly');
    expect(JSON.stringify(S)).not.toMatch(/\.wav|arcade-audio-local/);
  });

  it('has the specified speaker bands, supernatural pan, drone levels, triggers, reveal timeline and speech default', () => {
    expect(S.speaker.phases).toEqual({
      stranger: { highpassHz: 150, lowpassHz: 6500 },
      anomaly: { highpassHz: 180, lowpassHz: 4500 },
      entity: { highpassHz: 220, lowpassHz: 3000 },
      reflection: { highpassHz: 250, lowpassHz: 2500 },
    });
    expect(S.speaker.stereoWidth).toBe(0);
    expect(S.speaker.saturation).toBeGreaterThan(0);
    expect(S.speaker.saturation).toBeLessThanOrEqual(0.5);
    expect(S.supernatural.maxPan).toBeLessThanOrEqual(0.5);
    expect(S.droneGain.stranger).toBe(0);
    expect(S.droneGain.reflection).toBe(0);
    expect(S.droneGain.anomaly).toBeGreaterThan(0);
    expect(S.droneGain.entity).toBeGreaterThan(S.droneGain.anomaly);
    expect(S.triggers).toEqual({ anomalyAmbientIntervalMs: 9000, transformCrtGlitch: true, entityTransformStinger: true });
    expect(S.reveal).toEqual({
      silenceUntilMs: 1000,
      heartbeatAtMs: 1000,
      heartbeatRepeatMs: 800,
      heartbeatUntilMs: 3000,
      stinger: true,
      stingerAtMs: 2000,
    });
    expect(S.narrative.syntheticSpeechDefault).toBe(false);
  });

  it('rejects unsafe bands and timings', () => {
    const inverted = { ...S.speaker, phases: { ...S.speaker.phases, entity: { highpassHz: 3000, lowpassHz: 220 } } };
    expect(() => validatePresentationConfig(withSamples({ speaker: inverted }))).toThrow(/highpassHz must be below/);
    expect(() => validatePresentationConfig(withSamples({ supernatural: { maxPan: 0.9 } }))).toThrow(/maxPan/);
    expect(() =>
      validatePresentationConfig(withSamples({ triggers: { ...S.triggers, anomalyAmbientIntervalMs: 0 } })),
    ).toThrow(/anomalyAmbientIntervalMs/);
    expect(() =>
      validatePresentationConfig(withSamples({ reveal: { ...S.reveal, heartbeatRepeatMs: -1 } })),
    ).toThrow(/heartbeatRepeatMs/);
    expect(() =>
      validatePresentationConfig(withSamples({ reveal: { ...S.reveal, heartbeatUntilMs: S.reveal.heartbeatAtMs } })),
    ).toThrow(/heartbeatUntilMs/);
  });
});
