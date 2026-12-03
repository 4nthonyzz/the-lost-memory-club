/**
 * DEAD FREQUENCY local audio manifest (EDIT THIS FILE to enable recordings).
 *
 * Hybrid audio: the pattern tones, tuning static, ambience and every horror layer are procedural and always
 * available. Recordings listed here are OPTIONAL extras played through the original V3 radio processing
 * (fragmented delivery, signal-dependent clarity, radio filters). Nothing in this file claims that a file
 * exists or is licensed.
 *
 * Rules enforced by the sample player (`dfSamples.ts`):
 * - Only entries with `enabled: true` are ever requested. A disabled entry makes no network request.
 * - Files are local, same-origin and relative to `DF_AUDIO_BASE_PATH` under the Vite `public/` folder, so a file
 *   `voices/en/df_round1_sam.wav` is served from `public/arcade-audio-local/dead-frequency/voices/en/df_round1_sam.wav`.
 * - Voices are looked up ONLY in the current language. A missing English file is never replaced by the Spanish
 *   one (or the reverse): the line is shown as a localized subtitle instead.
 * - A missing, failing or undecodable file never interrupts gameplay; the procedural fallback and subtitles remain.
 *
 * To enable a file: copy it to the folder above, set `enabled: true`, and record its license in the project
 * asset license list. To replace a file, change `file`. Gains live in `presentationConfig.ts` (`audio.gains`),
 * fallback durations in `narrative.fallbackMs`, and dialogue text in `dialogue.ts`.
 *
 * Voice slot ids (`maya-round-01`, `julian-final`, ...) are the ORIGINAL internal V3 ids. The controller keys its
 * pacing on them, so they are kept; the character who now speaks each slot is listed in `DF_VOICE_SLOTS`.
 *
 * Pure data module: no DOM, no fetch, no side effects.
 */

import type { DfSfxId, DfVoiceId } from './presentationConfig';

export type DfAudioLanguage = 'en' | 'es';

/** Folder of every Dead Frequency recording, relative to the site base URL. Must end with "/". */
export const DF_AUDIO_BASE_PATH = 'arcade-audio-local/dead-frequency/';

export interface DfAudioFileEntry {
  /** Path relative to `DF_AUDIO_BASE_PATH`. */
  readonly file: string;
  /** False: the file is never requested (default until a licensed file is provided and approved). */
  readonly enabled: boolean;
}

export type DfVoiceCharacter = 'Sam' | 'Maya' | 'Entity';

/** Production notes for one voice slot (documentation as data; the README table is generated from the same values). */
export interface DfVoiceSlotInfo {
  /** Dialogue line id in `dialogue.ts` (`LOST_SIGNAL_LINES`). */
  readonly lineId: string;
  readonly character: DfVoiceCharacter;
  /** Recommended clip length. The fragment planner and the finale adapt to the real length. */
  readonly recommendedMs: readonly [number, number];
  readonly context: string;
}

/** Character, line and context of every voice slot. */
export const DF_VOICE_SLOTS: Readonly<Record<DfVoiceId, DfVoiceSlotInfo>> = Object.freeze({
  'maya-round-01': { lineId: 'round1', character: 'Sam', recommendedMs: [3000, 5000], context: 'Round 1 transmission, fragmented while tuning, full once the signal is stable.' },
  'maya-round-02': { lineId: 'round2', character: 'Sam', recommendedMs: [3000, 5000], context: 'Round 2 transmission, after the breathing scene.' },
  'julian-round-03': { lineId: 'round3', character: 'Sam', recommendedMs: [2500, 5000], context: 'Round 3 transmission, after the knocking scene.' },
  'sam-round-04': { lineId: 'round4', character: 'Maya', recommendedMs: [2500, 5000], context: 'Round 4 emergency warning, short urgent fragments, after footsteps and a whisper.' },
  'maya-round-05': { lineId: 'round5', character: 'Sam', recommendedMs: [3500, 6000], context: 'Round 5 transmission, after the door creak and entity breathing.' },
  'maya-response-ok': { lineId: 'correct', character: 'Sam', recommendedMs: [1500, 2500], context: 'Reaction after the first correct pattern (once per run).' },
  'maya-error-01': { lineId: 'error1', character: 'Sam', recommendedMs: [2000, 3000], context: 'Reaction to the first error.' },
  'sam-error-02': { lineId: 'error2', character: 'Maya', recommendedMs: [2000, 3000], context: 'Reaction to the second error.' },
  'maya-defeat': { lineId: 'defeat', character: 'Sam', recommendedMs: [2000, 5000], context: 'Defeat finale, before the disconnection and final tone.' },
  'julian-final': { lineId: 'victory', character: 'Sam', recommendedMs: [5000, 9000], context: 'Victory finale, full line after the silence, before the disconnection.' },
  'ambient-whisper': { lineId: 'ambient', character: 'Entity', recommendedMs: [1500, 3000], context: 'Supernatural whisper (no radio filter), rounds 4 and 5 while tuning.' },
  'final-whisper': { lineId: 'finalWhisper', character: 'Entity', recommendedMs: [2000, 3500], context: 'Supernatural whisper (no radio filter) after the victory disconnection.' },
});

/** File name stem of every voice slot. The language folder and suffix are added per language. */
const VOICE_STEMS: Readonly<Record<DfVoiceId, string>> = {
  'maya-round-01': 'df_round1_sam',
  'maya-round-02': 'df_round2_sam',
  'julian-round-03': 'df_round3_sam',
  'sam-round-04': 'df_round4_maya',
  'maya-round-05': 'df_round5_sam',
  'maya-response-ok': 'df_correct_sam',
  'maya-error-01': 'df_error1_sam',
  'sam-error-02': 'df_error2_maya',
  'maya-defeat': 'df_defeat_sam',
  'julian-final': 'df_final_sam',
  'ambient-whisper': 'df_whisper_ambient',
  'final-whisper': 'df_whisper_final',
};

function voiceTable(lang: DfAudioLanguage): Record<DfVoiceId, DfAudioFileEntry> {
  const out = {} as Record<DfVoiceId, DfAudioFileEntry>;
  for (const id of Object.keys(VOICE_STEMS) as DfVoiceId[]) {
    out[id] = Object.freeze({ file: `voices/${lang}/${VOICE_STEMS[id]}_${lang}.wav`, enabled: false });
  }
  return out;
}

/**
 * Prerecorded voices per language. Every entry starts disabled. Enable an entry only after the file is in place
 * and its license is recorded. Example:
 *   'maya-round-01': { file: 'voices/en/df_round1_sam_en.wav', enabled: true },
 */
export const DF_VOICE_MANIFEST: Readonly<Record<DfAudioLanguage, Readonly<Record<DfVoiceId, DfAudioFileEntry>>>> =
  Object.freeze({
    en: Object.freeze({
      ...voiceTable('en'),
      // Override individual entries here, for example:
      // 'maya-round-01': { file: 'voices/en/df_round1_sam_en.wav', enabled: true },
    }),
    es: Object.freeze({
      ...voiceTable('es'),
      // 'maya-round-01': { file: 'voices/es/df_round1_sam_es.wav', enabled: true },
    }),
  });

/**
 * Optional recorded sound effects (language independent). The procedural horror layers stay as the permanent
 * fallback. Original V3 file names are kept so approved files can be dropped in unchanged.
 */
export const DF_SFX_MANIFEST: Readonly<Record<DfSfxId, DfAudioFileEntry>> = Object.freeze({
  breathing: { file: 'sfx/breathing.wav', enabled: false },
  disconnect: { file: 'sfx/disconnect.wav', enabled: false },
  'distant-laugh': { file: 'sfx/distant-laugh.wav', enabled: false },
  'door-creak': { file: 'sfx/door-creak.wav', enabled: false },
  'entity-breathing': { file: 'sfx/entity-breathing.wav', enabled: false },
  'final-tone': { file: 'sfx/final-tone.wav', enabled: false },
  footsteps: { file: 'sfx/footsteps.wav', enabled: false },
  'heavy-breathing': { file: 'sfx/heavy-breathing.wav', enabled: false },
  knocking: { file: 'sfx/knocking.wav', enabled: false },
  'urgent-knocking': { file: 'sfx/urgent-knocking.wav', enabled: false },
  whisper: { file: 'sfx/whisper.wav', enabled: false },
});

/** Only the enabled files, as the id -> path map the sample player reads. */
export function enabledFiles<K extends string>(table: Readonly<Record<K, DfAudioFileEntry>>): Partial<Record<K, string>> {
  const out: Partial<Record<K, string>> = {};
  for (const id of Object.keys(table) as K[]) {
    const entry = table[id];
    if (entry.enabled && isLocalRelativeFile(entry.file)) out[id] = entry.file;
  }
  return out;
}

/**
 * A manifest path must stay local: relative, no scheme, no protocol-relative prefix, no parent traversal.
 * Anything else is ignored (never requested).
 */
export function isLocalRelativeFile(file: string): boolean {
  if (typeof file !== 'string' || file === '') return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(file)) return false;
  if (file.startsWith('/') || file.startsWith('\\')) return false;
  if (file.split(/[\\/]/).includes('..')) return false;
  return true;
}
