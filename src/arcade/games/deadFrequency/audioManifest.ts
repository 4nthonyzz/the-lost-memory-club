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
 * - Files are local, same-origin and relative to `DF_AUDIO_BASE_PATH` (the shared root `arcade-audio-local/`) under
 *   the Vite `public/` folder, so `dead-frequency/voices/en/df_round1_sam_en.wav` is served from
 *   `public/arcade-audio-local/dead-frequency/voices/en/df_round1_sam_en.wav`. The shared effects (entity-breathing,
 *   footsteps, whisper) come from `public/arcade-audio-local/shared/` (see `shared/audio/localAudioManifest.ts`).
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
import {
  ARCADE_AUDIO_ROOT,
  SHARED_AUDIO,
  enabledFiles as sharedEnabledFiles,
  isLocalRelativeFile as sharedIsLocalRelativeFile,
  type LocalAudioEntry,
} from '../../shared/audio/localAudioManifest';

export type DfAudioLanguage = 'en' | 'es';

/**
 * Base path of every Dead Frequency recording, relative to the site base URL (Block 09-A: the shared arcade audio
 * root). Dead Frequency files live in `dead-frequency/` under it; the shared effects in `shared/`.
 */
export const DF_AUDIO_BASE_PATH = ARCADE_AUDIO_ROOT;

/** Folder of the Dead Frequency files, relative to `DF_AUDIO_BASE_PATH`. */
export const DF_AUDIO_FOLDER = 'dead-frequency/';

/** Path relative to `DF_AUDIO_BASE_PATH`; `enabled: false` means the file is never requested. */
export type DfAudioFileEntry = LocalAudioEntry;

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
    out[id] = Object.freeze({ file: `${DF_AUDIO_FOLDER}voices/${lang}/${VOICE_STEMS[id]}_${lang}.wav`, enabled: false });
  }
  return out;
}

/**
 * Prerecorded voices per language. Every entry starts disabled. Enable an entry only after the file is in place
 * and its license is recorded. Example:
 *   'maya-round-01': { file: 'dead-frequency/voices/en/df_round1_sam_en.wav', enabled: true },
 */
export const DF_VOICE_MANIFEST: Readonly<Record<DfAudioLanguage, Readonly<Record<DfVoiceId, DfAudioFileEntry>>>> =
  Object.freeze({
    en: Object.freeze({
      ...voiceTable('en'),
      // Override individual entries here, for example:
      // 'maya-round-01': { file: 'dead-frequency/voices/en/df_round1_sam_en.wav', enabled: true },
    }),
    es: Object.freeze({
      ...voiceTable('es'),
      // 'maya-round-01': { file: 'dead-frequency/voices/es/df_round1_sam_es.wav', enabled: true },
    }),
  });

/**
 * Optional recorded sound effects (language independent). The procedural horror layers stay as the permanent
 * fallback. Original V3 file names are kept so approved files can be dropped in unchanged.
 *
 * Block 09-A: `entity-breathing`, `footsteps` and `whisper` are SHARED with LAST EXIT. They are not listed with
 * their own file here: they reference `SHARED_AUDIO` (`shared/audio/localAudioManifest.ts`), so the file exists
 * once and its enabled flag is edited in one place.
 */
export const DF_SFX_MANIFEST: Readonly<Record<DfSfxId, DfAudioFileEntry>> = Object.freeze({
  breathing: { file: `${DF_AUDIO_FOLDER}sfx/breathing.wav`, enabled: true },
  disconnect: { file: `${DF_AUDIO_FOLDER}sfx/disconnect.wav`, enabled: true },
  // Provenance unresolved (one underlying CC0 component source is no longer accessible): must stay disabled.
  'distant-laugh': { file: `${DF_AUDIO_FOLDER}sfx/distant-laugh.wav`, enabled: false, provenanceHold: true },
  'door-creak': { file: `${DF_AUDIO_FOLDER}sfx/door-creak.wav`, enabled: true },
  'entity-breathing': SHARED_AUDIO['entity-breathing'],
  'final-tone': { file: `${DF_AUDIO_FOLDER}sfx/final-tone.wav`, enabled: true },
  footsteps: SHARED_AUDIO.footsteps,
  'heavy-breathing': { file: `${DF_AUDIO_FOLDER}sfx/heavy-breathing.wav`, enabled: true },
  knocking: { file: `${DF_AUDIO_FOLDER}sfx/knocking.wav`, enabled: true },
  'urgent-knocking': { file: `${DF_AUDIO_FOLDER}sfx/urgent-knocking.wav`, enabled: true },
  whisper: SHARED_AUDIO.whisper,
});

/** Only the enabled files, as the id -> path map the sample player reads. */
export const enabledFiles = sharedEnabledFiles;

/**
 * A manifest path must stay local: relative, no scheme, no protocol-relative prefix, no parent traversal.
 * Anything else is ignored (never requested).
 */
export const isLocalRelativeFile = sharedIsLocalRelativeFile;
