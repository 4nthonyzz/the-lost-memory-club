/**
 * Block 09 final release state (11 enabled recordings, four effects on provenance hold, no voices) of the optional local arcade recordings, across the shared manifest and both game
 * manifests. Pure data checks: no DOM, no fetch, and no requirement that any WAV file exists (a fresh clone has
 * none; every recording falls back to procedural audio).
 *
 * This test imports the game manifests from `shared/`. `src/arcade/boundary.test.ts` scans only non-test sources,
 * so the shared runtime modules still never import a game.
 */
import { describe, expect, it } from 'vitest';
import { DF_SFX_MANIFEST, DF_VOICE_MANIFEST } from '../../games/deadFrequency/audioManifest';
import { UO_AUDIO_MANIFEST } from '../../games/unknownOpponent/uoAudioManifest';
import { SHARED_AUDIO, isLocalRelativeFile, type LocalAudioEntry, type SharedAudioId } from './localAudioManifest';

type Table = Readonly<Record<string, LocalAudioEntry>>;

const TABLES: ReadonlyArray<readonly [string, Table]> = [
  ['SHARED_AUDIO', SHARED_AUDIO],
  ['UO_AUDIO_MANIFEST', UO_AUDIO_MANIFEST],
  ['DF_SFX_MANIFEST', DF_SFX_MANIFEST],
];

const VOICE_TABLES: ReadonlyArray<readonly [string, Table]> = [
  ['DF_VOICE_MANIFEST.en', DF_VOICE_MANIFEST.en],
  ['DF_VOICE_MANIFEST.es', DF_VOICE_MANIFEST.es],
];

const ALL_TABLES = [...TABLES, ...VOICE_TABLES];

const SHARED_IDS: readonly SharedAudioId[] = ['entity-breathing', 'footsteps', 'whisper'];

const RELEASE_FILES = [
  'shared/entity-breathing.wav',
  'shared/whisper.wav',
  'unknown-opponent/heartbeat.wav',
  'unknown-opponent/horror-stinger.wav',
  'dead-frequency/sfx/breathing.wav',
  'dead-frequency/sfx/disconnect.wav',
  'dead-frequency/sfx/door-creak.wav',
  'dead-frequency/sfx/final-tone.wav',
  'dead-frequency/sfx/heavy-breathing.wav',
  'dead-frequency/sfx/knocking.wav',
  'dead-frequency/sfx/urgent-knocking.wav',
];

const VOICE_STEMS = [
  'df_round1_sam',
  'df_round2_sam',
  'df_round3_sam',
  'df_round4_maya',
  'df_round5_sam',
  'df_correct_sam',
  'df_error1_sam',
  'df_error2_maya',
  'df_defeat_sam',
  'df_final_sam',
  'df_whisper_ambient',
  'df_whisper_final',
];

function entries(table: Table): Array<[string, LocalAudioEntry]> {
  return Object.entries(table);
}

function enabledFileUnion(): string[] {
  const files: string[] = [];
  for (const [, table] of ALL_TABLES) {
    for (const [, entry] of entries(table)) if (entry.enabled) files.push(entry.file);
  }
  return files;
}

describe('arcade audio release state (Block 09-B)', () => {
  it('enables exactly the 11 release files, each once across all manifests', () => {
    const union = [...new Set(enabledFileUnion())].sort();
    expect(union).toEqual([...RELEASE_FILES].sort());
    expect(union).toHaveLength(11);
  });

  it('holds exactly four effects: crt-glitch, dark-drone, footsteps and distant-laugh', () => {
    const held = new Set<string>();
    for (const [, table] of TABLES) {
      for (const [, entry] of entries(table)) if (entry.provenanceHold === true) held.add(entry.file);
    }
    expect([...held].sort()).toEqual(
      [
        'dead-frequency/sfx/distant-laugh.wav',
        'shared/footsteps.wav',
        'unknown-opponent/crt-glitch.wav',
        'unknown-opponent/dark-drone.wav',
      ].sort(),
    );
    expect(DF_SFX_MANIFEST['distant-laugh'].enabled).toBe(false);
    expect(DF_SFX_MANIFEST['distant-laugh'].provenanceHold).toBe(true);
  });

  it('keeps crt-glitch, dark-drone and footsteps disabled and on provenance hold, and never enables a held entry', () => {
    for (const id of ['crt-glitch', 'dark-drone'] as const) {
      expect(UO_AUDIO_MANIFEST[id].enabled).toBe(false);
      expect(UO_AUDIO_MANIFEST[id].provenanceHold).toBe(true);
    }
    for (const [, table] of TABLES) {
      expect(table.footsteps?.enabled).toBe(false);
      expect(table.footsteps?.provenanceHold).toBe(true);
    }
    for (const [name, table] of ALL_TABLES) {
      for (const [id, entry] of entries(table)) {
        if (entry.provenanceHold === true) expect({ table: name, id, enabled: entry.enabled }).toEqual({ table: name, id, enabled: false });
      }
    }
  });

  it('keeps all 24 voice entries disabled with their original file names', () => {
    for (const lang of ['en', 'es'] as const) {
      const table = DF_VOICE_MANIFEST[lang] as Table;
      const list = entries(table);
      expect(list).toHaveLength(12);
      for (const [, entry] of list) expect(entry.enabled).toBe(false);
      const files = list.map(([, entry]) => entry.file).sort();
      expect(files).toEqual(VOICE_STEMS.map((stem) => `dead-frequency/voices/${lang}/${stem}_${lang}.wav`).sort());
    }
  });

  it('resolves every shared id to the same shared/ path in all three manifests, and no other entry points into shared/', () => {
    for (const id of SHARED_IDS) {
      const file = SHARED_AUDIO[id].file;
      expect(file.startsWith('shared/')).toBe(true);
      expect(UO_AUDIO_MANIFEST[id].file).toBe(file);
      expect(DF_SFX_MANIFEST[id].file).toBe(file);
      expect(UO_AUDIO_MANIFEST[id].enabled).toBe(SHARED_AUDIO[id].enabled);
      expect(DF_SFX_MANIFEST[id].enabled).toBe(SHARED_AUDIO[id].enabled);
    }
    for (const [name, table] of ALL_TABLES) {
      for (const [id, entry] of entries(table)) {
        if (!(SHARED_IDS as readonly string[]).includes(id)) {
          expect({ table: name, id, shared: entry.file.startsWith('shared/') }).toEqual({ table: name, id, shared: false });
        }
      }
    }
  });

  it('never stores the same file name under two different folders', () => {
    const folderByName = new Map<string, Set<string>>();
    for (const [, table] of ALL_TABLES) {
      for (const [, entry] of entries(table)) {
        const slash = entry.file.lastIndexOf('/');
        const name = entry.file.slice(slash + 1);
        const folder = entry.file.slice(0, slash);
        const set = folderByName.get(name) ?? new Set<string>();
        set.add(folder);
        folderByName.set(name, set);
      }
    }
    for (const [name, folders] of folderByName) expect({ name, folders: [...folders] }).toEqual({ name, folders: [[...folders][0]] });
    const all = ALL_TABLES.flatMap(([, table]) => entries(table).map(([, entry]) => entry.file));
    for (const dup of ['dead-frequency/sfx/whisper.wav', 'unknown-opponent/whisper.wav', 'dead-frequency/sfx/entity-breathing.wav', 'unknown-opponent/entity-breathing.wav', 'dead-frequency/sfx/footsteps.wav', 'unknown-opponent/footsteps.wav']) {
      expect(all).not.toContain(dup);
    }
  });

  it('gives every enabled entry a local relative .wav path', () => {
    for (const file of enabledFileUnion()) {
      expect(isLocalRelativeFile(file)).toBe(true);
      expect(file.endsWith('.wav')).toBe(true);
    }
  });
});
