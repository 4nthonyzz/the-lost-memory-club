/**
 * Shared local arcade audio (Block 09-A). EDIT THIS FILE to enable a shared recording.
 *
 * Root folder of every optional arcade recording: `public/arcade-audio-local/` (served at
 * `<BASE_URL>arcade-audio-local/`). Each game keeps its own manifest for its own files, and both games point to the
 * SHARED effects listed here, so a shared file exists once on disk:
 *
 *   public/arcade-audio-local/
 *     shared/            entity-breathing.wav, footsteps.wav, whisper.wav (used by DEAD FREQUENCY and LAST EXIT)
 *     unknown-opponent/  crt-glitch.wav, dark-drone.wav, heartbeat.wav, horror-stinger.wav
 *     dead-frequency/    sfx/*.wav and voices/{en,es}/*.wav
 *
 * Rules:
 * - Every entry starts disabled. A disabled entry is never requested.
 * - Procedural audio stays the permanent fallback of every recording.
 * - Paths are local and relative to `ARCADE_AUDIO_ROOT` (no scheme, no leading slash, no `..`).
 * - `provenanceHold: true` marks a file whose origin is still unresolved. Keep it disabled until the hold is lifted
 *   (the flag itself does not block loading; it documents the decision, and a test checks these stay disabled).
 * - Supported files: PCM WAV, mono or stereo, 44.1 or 48 kHz (decoded by the browser).
 *
 * Pure data module: no DOM, no fetch, no side effects. Snake does not use it (procedural only).
 */

/** Folder of every arcade recording, relative to the site base URL. Must end with "/". */
export const ARCADE_AUDIO_ROOT = 'arcade-audio-local/';

export interface LocalAudioEntry {
  /** Path relative to `ARCADE_AUDIO_ROOT`. */
  readonly file: string;
  /** False: the file is never requested. */
  readonly enabled: boolean;
  /** True while the file's provenance is unresolved: keep `enabled: false`. */
  readonly provenanceHold?: boolean;
}

export type SharedAudioId = 'entity-breathing' | 'footsteps' | 'whisper';

/** Effects used by more than one game. One file each, referenced by both game manifests. */
export const SHARED_AUDIO: Readonly<Record<SharedAudioId, LocalAudioEntry>> = Object.freeze({
  'entity-breathing': Object.freeze({ file: 'shared/entity-breathing.wav', enabled: true }),
  // Provenance unresolved: must stay disabled.
  footsteps: Object.freeze({ file: 'shared/footsteps.wav', enabled: false, provenanceHold: true }),
  whisper: Object.freeze({ file: 'shared/whisper.wav', enabled: true }),
});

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

/** Only the enabled files with a safe path, as an id -> path map. */
export function enabledFiles<K extends string>(table: Readonly<Record<K, LocalAudioEntry>>): Partial<Record<K, string>> {
  const out: Partial<Record<K, string>> = {};
  for (const id of Object.keys(table) as K[]) {
    const entry = table[id];
    if (entry.enabled && isLocalRelativeFile(entry.file)) out[id] = entry.file;
  }
  return out;
}

/** Joins a base URL (`/`, `/repo/` or `/repo`), a relative folder and a file with exactly one slash between parts. */
export function buildLocalAudioUrl(baseUrl: string, basePath: string, file: string): string {
  const rel = `${basePath.replace(/^\/+|\/+$/g, '')}/${file.replace(/^\/+/, '')}`;
  if (baseUrl === '') return rel;
  return `${baseUrl.replace(/\/+$/, '')}/${rel}`;
}
