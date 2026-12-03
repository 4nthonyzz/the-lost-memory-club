/**
 * LAST EXIT (UNKNOWN OPPONENT) local audio manifest (Block 09-A). EDIT THIS FILE to enable a recording.
 *
 * Hybrid audio: every cue and the phase music are procedural and always available. The seven recordings below are
 * OPTIONAL layers of the original Batch 08-B.1 sample design (`uoSamples.ts`): the CRT glitch and the restrained
 * stinger replace the procedural phase sting, the heartbeat replaces the procedural reveal drone, and the drone,
 * entity breathing, whispers and footsteps add the original ambient layers. Nothing here claims that a file exists
 * or is licensed.
 *
 * Rules (enforced by `uoSamples.ts`):
 * - Only `enabled: true` entries are ever requested; with every entry disabled no audio context is even created.
 * - A recording plays only when it is decoded; otherwise the procedural cue plays (never both).
 * - Paths are relative to the shared root `arcade-audio-local/` (`public/arcade-audio-local/`).
 * - `entity-breathing`, `footsteps` and `whisper` are SHARED with DEAD FREQUENCY: their path and enabled flag come
 *   from `shared/audio/localAudioManifest.ts` (edit them there). Only their LAST EXIT gain is set here.
 * - `provenanceHold: true`: provenance unresolved, keep disabled.
 *
 * `gain` is the absolute level of the recording (0 to the shared ceiling 0.3), the original 08-B.1 values.
 * Timing and per-phase intensity live in `presentationConfig.ts` (`audioSamples.droneGain`, `triggers`, `reveal`).
 *
 * Pure data module: no DOM, no fetch, no side effects.
 */

import { SHARED_AUDIO, type LocalAudioEntry } from '../../shared/audio/localAudioManifest';

/** The seven optional recordings. */
export const UO_SAMPLE_IDS = Object.freeze([
  'crt-glitch',
  'dark-drone',
  'entity-breathing',
  'footsteps',
  'heartbeat',
  'horror-stinger',
  'whisper',
] as const);

export type UoSampleId = (typeof UO_SAMPLE_IDS)[number];

export interface UoSampleSpec extends LocalAudioEntry {
  /** Absolute level, 0 to the shared `maxGain`. */
  readonly gain: number;
}

/** Folder of the LAST EXIT-only files, relative to the shared root. */
export const UO_AUDIO_FOLDER = 'unknown-opponent/';

export const UO_AUDIO_MANIFEST: Readonly<Record<UoSampleId, UoSampleSpec>> = Object.freeze({
  // Provenance unresolved: must stay disabled.
  'crt-glitch': Object.freeze({ file: `${UO_AUDIO_FOLDER}crt-glitch.wav`, enabled: false, provenanceHold: true, gain: 0.1 }),
  // Provenance unresolved: must stay disabled.
  'dark-drone': Object.freeze({ file: `${UO_AUDIO_FOLDER}dark-drone.wav`, enabled: false, provenanceHold: true, gain: 0.2 }),
  'entity-breathing': Object.freeze({ ...SHARED_AUDIO['entity-breathing'], gain: 0.2 }),
  footsteps: Object.freeze({ ...SHARED_AUDIO.footsteps, gain: 0.22 }),
  heartbeat: Object.freeze({ file: `${UO_AUDIO_FOLDER}heartbeat.wav`, enabled: true, gain: 0.28 }),
  'horror-stinger': Object.freeze({ file: `${UO_AUDIO_FOLDER}horror-stinger.wav`, enabled: true, gain: 0.12 }),
  whisper: Object.freeze({ ...SHARED_AUDIO.whisper, gain: 0.22 }),
});

/** True when at least one recording is enabled (otherwise the game stays fully procedural, with no extra context). */
export function anyUoRecordingEnabled(manifest: Readonly<Record<UoSampleId, UoSampleSpec>> = UO_AUDIO_MANIFEST): boolean {
  return UO_SAMPLE_IDS.some((id) => manifest[id].enabled === true);
}
