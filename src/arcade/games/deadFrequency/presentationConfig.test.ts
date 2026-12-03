import { describe, expect, it } from 'vitest';
import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import {
  DF_PRESENTATION_CONFIG as CFG,
  DF_SFX_IDS,
  DF_VOICE_IDS,
  validatePresentationConfig,
  type DfSampleId,
} from './presentationConfig';
import { DF_SFX_MANIFEST, DF_VOICE_MANIFEST } from './audioManifest';
const SHARED_IDS: readonly string[] = ['entity-breathing', 'footsteps', 'whisper'];

describe('DF presentation config', () => {
  it('is valid and frozen', () => {
    expect(validatePresentationConfig()).toEqual([]);
    expect(Object.isFrozen(CFG)).toBe(true);
    expect(Object.isFrozen(CFG.audio.gains)).toBe(true);
  });

  it('uses a 16:9 layout', () => {
    expect(CFG.layout.aspectRatio).toBeCloseTo(16 / 9, 10);
  });

  it('keeps every gain within the shared limit', () => {
    for (const gain of Object.values(CFG.audio.gains)) {
      expect(gain).toBeGreaterThanOrEqual(0);
      expect(gain).toBeLessThanOrEqual(DEFAULT_SHARED_LIMITS.maxGain);
    }
    expect(CFG.audio.voiceClarity.maxVoiceGain).toBeLessThanOrEqual(DEFAULT_SHARED_LIMITS.maxGain);
  });

  it('maps all 11 sfx and 12 voice ids to manifest files (per language) and gains', () => {
    expect(DF_SFX_IDS).toHaveLength(11);
    expect(DF_VOICE_IDS).toHaveLength(12);
    // Block 08: files come from the explicit manifest; the config only lists the ENABLED ones.
    for (const id of DF_SFX_IDS) {
      // Block 09-A: DF files under `dead-frequency/sfx/`; the three shared effects under `shared/` (one file each).
      expect(DF_SFX_MANIFEST[id].file).toBe(SHARED_IDS.includes(id) ? `shared/${id}.wav` : `dead-frequency/sfx/${id}.wav`);
      expect(CFG.audio.sfx[id]).toBe(DF_SFX_MANIFEST[id].enabled ? DF_SFX_MANIFEST[id].file : undefined);
    }
    for (const lang of ['en', 'es'] as const) {
      for (const id of DF_VOICE_IDS) {
        const entry = DF_VOICE_MANIFEST[lang][id];
        expect(entry.file.startsWith(`dead-frequency/voices/${lang}/`)).toBe(true);
        expect(CFG.audio.voices[lang][id]).toBe(entry.enabled ? entry.file : undefined);
      }
    }
    for (const id of [...DF_SFX_IDS, ...DF_VOICE_IDS]) expect(CFG.audio.gains[id]).toBeGreaterThan(0);
  });

  it('routes the supernatural samples around the radio filter', () => {
    for (const id of ['final-whisper', 'ambient-whisper', 'entity-breathing', 'footsteps', 'door-creak', 'distant-laugh'] as const) {
      expect(CFG.audio.routing[id]).toBe('supernatural');
    }
    expect(CFG.audio.routing['maya-round-01']).toBe('radio');
  });

  it('defaults to Spanish with subtitles off and victory silence of 3000 ms', () => {
    expect(CFG.narrative.defaultLanguage).toBe('es');
    expect(CFG.narrative.subtitlesDefault).toBe(false);
    expect(CFG.narrative.victorySilenceMs).toBe(3000);
    expect(CFG.narrative.fallbackMs['julian-final']).toBe(8710);
  });

  it('limits horror concurrency to 2 and follows the round distribution', () => {
    expect(CFG.horror.maxConcurrent).toBeLessThanOrEqual(2);
    expect(CFG.horror.byRound[1].allowed).toEqual([]);
    expect(CFG.horror.byRound[2].allowed).toContain('breathing');
    expect(CFG.horror.byRound[4].allowed).toContain('urgent-knocking');
    expect(CFG.horror.byRound[5].allowed).toContain('door-creak');
    expect(CFG.horror.byRound[3].allowed).not.toContain('door-creak');
  });

  // CHANGED (task 3.24): was "enables false button activation only from round 4" (round 4 > 0). False activations
  // were removed, so every round is 0 and the validator rejects any other value. The frequency interference and the
  // CRT corruption values stay.
  it('has no false button activation in any round and keeps the interference and CRT corruption', () => {
    for (const round of [1, 2, 3, 4, 5] as const) {
      expect(CFG.corruptionByRound[round].falseButtonActivation).toBe(0);
      expect(CFG.corruptionByRound[round].interference).toBeGreaterThan(0);
    }
    expect(CFG.corruptionByRound[5].distortion).toBeGreaterThan(CFG.corruptionByRound[1].distortion);
    const bad = { ...CFG, corruptionByRound: { ...CFG.corruptionByRound, 4: { ...CFG.corruptionByRound[4], falseButtonActivation: 0.2 } } };
    expect(validatePresentationConfig(bad)).not.toEqual([]);
  });

  it('holds the exact task 3.24 gains table, and the finale and reaction voices keep their gains', () => {
    expect(CFG.audio.gains).toEqual({
      breathing: 0.11, disconnect: 0.18, 'distant-laugh': 0.2, 'door-creak': 0.28,
      'entity-breathing': 0.12, 'final-tone': 0.15, footsteps: 0.23, 'heavy-breathing': 0.22,
      knocking: 0.14, 'urgent-knocking': 0.25, whisper: 0.2,
      'ambient-whisper': 0.1, 'final-whisper': 0.14, 'julian-final': 0.26, 'julian-round-03': 0.24,
      'maya-defeat': 0.24, 'maya-error-01': 0.22, 'maya-response-ok': 0.22, 'maya-round-01': 0.24,
      'maya-round-02': 0.24, 'maya-round-05': 0.24, 'sam-error-02': 0.22, 'sam-round-04': 0.24,
    });
  });

  it('routes the human voices, breathing and knocking inside the radio and the rest outside', () => {
    const inside = ['breathing', 'heavy-breathing', 'knocking', 'urgent-knocking'];
    const outside = ['footsteps', 'door-creak', 'distant-laugh', 'entity-breathing', 'whisper', 'ambient-whisper'];
    for (const id of inside) expect(CFG.audio.routing[id as DfSampleId]).toBe('radio');
    for (const id of outside) expect(CFG.audio.routing[id as DfSampleId]).toBe('supernatural');
    for (const id of DF_VOICE_IDS) {
      if (id !== 'ambient-whisper' && id !== 'final-whisper') expect(CFG.audio.routing[id]).toBe('radio');
    }
  });

  it('holds the confirmations and the guaranteed scene data', () => {
    expect(CFG.narrative.confirmations).toEqual({ r3SilenceMs: 600, r4TransitionMs: 1000 });
    expect(CFG.narrative.sceneDuckRampMs).toBe(250);
    expect(CFG.horror.sceneGuardMs).toBe(3000);
    expect(CFG.horror.ambientWhisperFromRound).toBe(4);
    expect(CFG.narrative.scenes[1]).toEqual([]);
    expect(CFG.narrative.scenes[2].map((s) => s.id)).toEqual(['breathing']);
    expect(CFG.narrative.scenes[4].map((s) => s.id)).toEqual(['footsteps', 'ambient-whisper']);
    expect(CFG.narrative.scenes[5][0]).toMatchObject({ id: 'door-creak', offsetMs: 5200, durationMs: 1500 });
  });

  it('holds the task 3.23 voice, static, filter and fragment calibration', () => {
    expect(CFG.audio.voiceClarity).toEqual({
      minVoiceGain: 0.04,
      maxVoiceGain: 0.26,
      lowpassMinHz: 900,
      lowpassMaxHz: 6000,
      gainExponent: 1,
      filterExponent: 1,
    });
    expect(CFG.audio.staticGain).toEqual({ min: 0.005, max: 0.12, exponent: 1.4 });
    expect(CFG.audio.radioFilter).toEqual({ highpassHz: 200, lowpassHz: 5500, q: 0.7 });
    expect(CFG.narrative).toMatchObject({
      fragmentMinMs: 500,
      fragmentMaxMs: 1200,
      samFragmentMinMs: 250,
      samFragmentMaxMs: 550,
      fragmentPauseMinMs: 2000,
      fragmentPauseMaxMs: 4000,
      fragmentMaxRatio: 0.55,
      clarityRampMs: 120,
      fragmentEdgeFadeMs: 80,
    });
    // `replayClearLine` is superseded by the intermittent fragments and the single full message.
    expect('replayClearLine' in CFG.narrative).toBe(false);
  });

  it('validates the new calibration fields', () => {
    const withAudio = (audio: Partial<typeof CFG.audio>) => ({ ...CFG, audio: { ...CFG.audio, ...audio } });
    const withNarrative = (narrative: Partial<typeof CFG.narrative>) => ({ ...CFG, narrative: { ...CFG.narrative, ...narrative } });
    expect(validatePresentationConfig(withAudio({ staticGain: { min: 0.005, max: 0.12, exponent: 0 } }))).not.toEqual([]);
    expect(validatePresentationConfig(withAudio({ voiceClarity: { ...CFG.audio.voiceClarity, gainExponent: -1 } }))).not.toEqual([]);
    expect(validatePresentationConfig(withAudio({ voiceClarity: { ...CFG.audio.voiceClarity, filterExponent: 0 } }))).not.toEqual([]);
    expect(validatePresentationConfig(withAudio({ radioFilter: { highpassHz: 200, lowpassHz: 5500, q: 0 } }))).not.toEqual([]);
    expect(validatePresentationConfig(withNarrative({ fragmentMinMs: 2000 }))).not.toEqual([]);
    expect(validatePresentationConfig(withNarrative({ samFragmentMinMs: 900 }))).not.toEqual([]);
    expect(validatePresentationConfig(withNarrative({ fragmentPauseMinMs: 5000 }))).not.toEqual([]);
    expect(validatePresentationConfig(withNarrative({ fragmentMaxRatio: 1.5 }))).not.toEqual([]);
    expect(validatePresentationConfig(withNarrative({ clarityRampMs: 10 }))).not.toEqual([]);
    expect(validatePresentationConfig(withNarrative({ fragmentEdgeFadeMs: 120 }))).not.toEqual([]);
  });

  it('rejects an invalid config', () => {
    const bad = { ...CFG, horror: { ...CFG.horror, maxConcurrent: 3 } };
    expect(validatePresentationConfig(bad)).not.toEqual([]);
    expect(validatePresentationConfig(CFG, 0.05)).not.toEqual([]);
  });
});
