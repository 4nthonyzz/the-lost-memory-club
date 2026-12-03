/**
 * Block 08 hybrid audio: the DEAD FREQUENCY sample player with the explicit EN/ES manifest. Fakes only (context,
 * fetch). Checks that nothing is requested unless enabled, that voices are looked up only in the current language
 * (never the other one as a fallback), that a missing file never throws, and that mute and dispose are clean.
 */
import { describe, expect, it } from 'vitest';
import {
  DF_AUDIO_BASE_PATH,
  DF_SFX_MANIFEST,
  DF_VOICE_MANIFEST,
  DF_VOICE_SLOTS,
  enabledFiles,
  isLocalRelativeFile,
  type DfAudioFileEntry,
} from './audioManifest';
import { createDfSamples, dfSampleConfigured, dfSampleFile, type DfFetch, type DfSampleContext } from './dfSamples';
import { LOST_SIGNAL_LINES } from './dialogue';
import { DF_PRESENTATION_CONFIG, DF_SFX_IDS, DF_VOICE_IDS, type DfPresentationConfig } from './presentationConfig';

interface Param {
  value: number;
  setValueAtTime(v: number): void;
  linearRampToValueAtTime(v: number): void;
  cancelScheduledValues(): void;
}
function param(value = 0): Param {
  return {
    value,
    setValueAtTime(v) {
      this.value = v;
    },
    linearRampToValueAtTime(v) {
      this.value = v;
    },
    cancelScheduledValues() {},
  };
}

function fakeContext() {
  const masters: Param[] = [];
  let closed = 0;
  const node = () => ({ connect() {}, disconnect() {} });
  const context: DfSampleContext = {
    currentTime: 0,
    destination: {},
    createGain() {
      const gain = param(1);
      masters.push(gain);
      return { ...node(), gain } as never;
    },
    createBufferSource() {
      return { ...node(), buffer: null, loop: false, onended: null, start() {}, stop() {} } as never;
    },
    createBiquadFilter() {
      return { ...node(), type: 'lowpass', frequency: param(1000), Q: param(1) } as never;
    },
    createStereoPanner() {
      return { ...node(), pan: param(0) } as never;
    },
    decodeAudioData: async () => ({ duration: 2, length: 88200, sampleRate: 44100 }) as never,
    resume: async () => undefined,
    close: async () => {
      closed += 1;
    },
  };
  return { context, masters, closedCount: () => closed };
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

function recordingFetch(urls: string[], ok = true): DfFetch {
  return async (url) => {
    urls.push(url);
    return { ok, arrayBuffer: async () => new ArrayBuffer(8) };
  };
}

/** Only round 1 recorded in English; the Spanish table has no file at all. */
function englishOnlyConfig(): DfPresentationConfig['audio'] {
  return {
    ...DF_PRESENTATION_CONFIG.audio,
    sfx: { knocking: 'dead-frequency/sfx/knocking.wav' },
    voices: { en: { 'maya-round-01': 'dead-frequency/voices/en/df_round1_sam_en.wav' }, es: {} },
  };
}

/** Exact Dead Frequency sound effects enabled in the shipped manifest (Block 09-B release state). */
const SHIPPED_SFX_FILES: Readonly<Partial<Record<(typeof DF_SFX_IDS)[number], string>>> = {
  breathing: 'dead-frequency/sfx/breathing.wav',
  disconnect: 'dead-frequency/sfx/disconnect.wav',
  'door-creak': 'dead-frequency/sfx/door-creak.wav',
  'entity-breathing': 'shared/entity-breathing.wav',
  'final-tone': 'dead-frequency/sfx/final-tone.wav',
  'heavy-breathing': 'dead-frequency/sfx/heavy-breathing.wav',
  knocking: 'dead-frequency/sfx/knocking.wav',
  'urgent-knocking': 'dead-frequency/sfx/urgent-knocking.wav',
  whisper: 'shared/whisper.wav',
};

/** The audio config a manifest with every entry disabled produces (nothing listed). */
function allDisabledConfig(): DfPresentationConfig['audio'] {
  const off = (table: Readonly<Record<string, DfAudioFileEntry>>): Partial<Record<string, string>> =>
    enabledFiles(Object.fromEntries(Object.entries(table).map(([id, entry]) => [id, { ...entry, enabled: false }])));
  return {
    ...DF_PRESENTATION_CONFIG.audio,
    sfx: off(DF_SFX_MANIFEST),
    voices: { en: off(DF_VOICE_MANIFEST.en), es: off(DF_VOICE_MANIFEST.es) },
  };
}

describe('manifest release state, and a manifest with every entry disabled requests nothing', () => {
  it('ships exactly the release sound effects enabled, every voice disabled, and lists every slot for both languages', () => {
    const enabledSfx = DF_SFX_IDS.filter((id) => DF_SFX_MANIFEST[id].enabled).sort();
    expect(enabledSfx).toEqual(Object.keys(SHIPPED_SFX_FILES).sort());
    expect(DF_SFX_MANIFEST.footsteps.enabled).toBe(false);
    expect(DF_SFX_MANIFEST['distant-laugh'].enabled).toBe(false);
    expect(DF_SFX_MANIFEST['distant-laugh'].provenanceHold).toBe(true);
    for (const lang of ['en', 'es'] as const) {
      for (const id of DF_VOICE_IDS) {
        expect(DF_VOICE_MANIFEST[lang][id].enabled).toBe(false);
        expect(DF_VOICE_MANIFEST[lang][id].file).toMatch(new RegExp(`^dead-frequency/voices/${lang}/df_[a-z0-9_]+_${lang}\\.wav$`));
      }
    }
    expect(DF_PRESENTATION_CONFIG.audio.sfx).toEqual(SHIPPED_SFX_FILES);
    expect(DF_PRESENTATION_CONFIG.audio.voices).toEqual({ en: {}, es: {} });
  });

  it('preloading and playing every id with an all-disabled config makes no request and returns null', async () => {
    const urls: string[] = [];
    const rig = fakeContext();
    const config = allDisabledConfig();
    expect(config.sfx).toEqual({});
    expect(config.voices).toEqual({ en: {}, es: {} });
    const samples = createDfSamples({ createContext: () => rig.context, fetch: recordingFetch(urls), baseUrl: '/', settings: () => ({}), config, language: () => 'en' });
    samples.unlock();
    samples.preload([...DF_SFX_IDS, ...DF_VOICE_IDS]);
    await flush();
    for (const id of [...DF_SFX_IDS, ...DF_VOICE_IDS]) expect(samples.play(id)).toBeNull();
    await flush();
    expect(urls).toEqual([]);
    samples.dispose();
  });

  it('every voice slot names its character and dialogue line', () => {
    const lineIds = new Set(LOST_SIGNAL_LINES.map((line) => line.id));
    for (const id of DF_VOICE_IDS) {
      expect(lineIds.has(DF_VOICE_SLOTS[id].lineId as never)).toBe(true);
      const line = LOST_SIGNAL_LINES.find((entry) => entry.recordingId === id)!;
      expect(line.id).toBe(DF_VOICE_SLOTS[id].lineId);
    }
  });
});

describe('shipped manifest on a fresh clone (no WAV on disk)', () => {
  it('requests only the enabled release sound effects, never a voice or footsteps, and every play returns null (procedural fallback) without throwing', async () => {
    for (const lang of ['en', 'es'] as const) {
      const urls: string[] = [];
      const rig = fakeContext();
      const samples = createDfSamples({ createContext: () => rig.context, fetch: recordingFetch(urls, false), baseUrl: '/', settings: () => ({}), language: () => lang });
      samples.unlock();
      samples.preload([...DF_SFX_IDS, ...DF_VOICE_IDS]);
      await flush();
      for (const id of [...DF_SFX_IDS, ...DF_VOICE_IDS]) {
        expect(() => samples.play(id)).not.toThrow();
        expect(samples.play(id)).toBeNull();
      }
      await flush();
      const expected = Object.values(SHIPPED_SFX_FILES).map((file) => `/arcade-audio-local/${file}`).sort();
      expect([...new Set(urls)].sort()).toEqual(expected);
      expect(urls.some((url) => url.includes('/voices/') || url.includes('footsteps') || url.includes('distant-laugh'))).toBe(false);
      samples.dispose();
      await flush();
      expect(rig.closedCount()).toBe(1);
    }
  });
});

describe('EN/ES voice selection never falls back to the other language', () => {
  it('resolves a voice only in the current language', () => {
    const audio = englishOnlyConfig();
    expect(dfSampleFile(audio, 'maya-round-01', 'en')).toBe('dead-frequency/voices/en/df_round1_sam_en.wav');
    expect(dfSampleFile(audio, 'maya-round-01', 'es')).toBeNull();
    expect(dfSampleConfigured(audio, 'knocking', 'es')).toBe(true);
    expect(dfSampleConfigured(audio, 'knocking', 'en')).toBe(true);
  });

  it('plays the English clip in English, and in Spanish requests nothing and returns null (subtitles only)', async () => {
    const urls: string[] = [];
    const rig = fakeContext();
    let lang: 'en' | 'es' = 'en';
    const samples = createDfSamples({
      createContext: () => rig.context,
      fetch: recordingFetch(urls),
      baseUrl: '/',
      settings: () => ({}),
      config: englishOnlyConfig(),
      language: () => lang,
    });
    samples.unlock();
    samples.preload(['maya-round-01']);
    await flush();
    expect(urls).toEqual(['/arcade-audio-local/dead-frequency/voices/en/df_round1_sam_en.wav']);
    const handle = samples.play('maya-round-01');
    expect(handle).not.toBeNull();
    handle?.stop(0);

    lang = 'es';
    samples.preload(['maya-round-01']);
    await flush();
    expect(samples.play('maya-round-01')).toBeNull();
    await flush();
    expect(urls).toHaveLength(1);
    samples.dispose();
  });

  it('caches each language separately (a switch back reuses the English clip without a new request)', async () => {
    const urls: string[] = [];
    const rig = fakeContext();
    let lang: 'en' | 'es' = 'en';
    const config = { ...englishOnlyConfig(), voices: { en: { 'maya-round-01': 'dead-frequency/voices/en/a_en.wav' }, es: { 'maya-round-01': 'dead-frequency/voices/es/a_es.wav' } } };
    const samples = createDfSamples({ createContext: () => rig.context, fetch: recordingFetch(urls), baseUrl: '/', settings: () => ({}), config, language: () => lang });
    samples.unlock();
    samples.preload(['maya-round-01']);
    await flush();
    lang = 'es';
    samples.preload(['maya-round-01']);
    await flush();
    lang = 'en';
    samples.preload(['maya-round-01']);
    await flush();
    expect(urls).toEqual(['/arcade-audio-local/dead-frequency/voices/en/a_en.wav', '/arcade-audio-local/dead-frequency/voices/es/a_es.wav']);
    samples.dispose();
  });

  it('a missing file (HTTP error) returns null without throwing', async () => {
    const urls: string[] = [];
    const rig = fakeContext();
    const samples = createDfSamples({ createContext: () => rig.context, fetch: recordingFetch(urls, false), baseUrl: '/', settings: () => ({}), config: englishOnlyConfig(), language: () => 'en' });
    samples.unlock();
    samples.preload(['maya-round-01', 'knocking']);
    await flush();
    expect(() => samples.play('maya-round-01')).not.toThrow();
    expect(samples.play('maya-round-01')).toBeNull();
    expect(samples.play('knocking')).toBeNull();
    samples.dispose();
  });
});

describe('mute and cleanup', () => {
  it('mirrors the global mute on the master gain, and dispose closes the context once', async () => {
    const rig = fakeContext();
    let muted = false;
    const samples = createDfSamples({ createContext: () => rig.context, fetch: recordingFetch([]), baseUrl: '/', settings: () => ({ volume: 1, muted }), config: englishOnlyConfig(), language: () => 'en' });
    samples.unlock();
    const master = rig.masters[0]!;
    expect(master.value).toBe(1);
    muted = true;
    samples.syncSettings();
    expect(master.value).toBe(0);
    samples.setMaster(1, false);
    expect(master.value).toBe(1);
    samples.dispose();
    samples.dispose();
    await flush();
    expect(rig.closedCount()).toBe(1);
    expect(samples.play('knocking')).toBeNull();
  });
});

describe('manifest paths stay local', () => {
  it('rejects absolute, protocol-relative, scheme and parent-traversal paths', () => {
    for (const bad of ['https://example.com/a.wav', '//cdn/a.wav', '/abs/a.wav', 'data:audio/wav;base64,AA', '../a.wav', 'voices/../../a.wav', '']) {
      expect(isLocalRelativeFile(bad)).toBe(false);
    }
    expect(isLocalRelativeFile('voices/en/df_round1_sam_en.wav')).toBe(true);
    expect(isLocalRelativeFile(DF_AUDIO_BASE_PATH)).toBe(true);
  });

  it('never lists an enabled entry with an unsafe path', () => {
    const table = { a: { file: 'https://evil.example/a.wav', enabled: true }, b: { file: 'sfx/b.wav', enabled: true }, c: { file: 'sfx/c.wav', enabled: false } };
    expect(enabledFiles(table)).toEqual({ b: 'sfx/b.wav' });
    const audio = { ...DF_PRESENTATION_CONFIG.audio, sfx: { knocking: 'https://evil.example/k.wav' } };
    expect(dfSampleFile(audio, 'knocking', 'en')).toBeNull();
  });
});
