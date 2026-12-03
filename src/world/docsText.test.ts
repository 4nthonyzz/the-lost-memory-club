import { describe, expect, it } from 'vitest';

/**
 * Raw-text checks of the two project READMEs (no Node typings: Vite's import.meta.glob with ?raw).
 * world-documents-and-ci task 11.2 (Requirements 4.5, 5.1).
 */
const docs = import.meta.glob(['../../README.md', './README.md'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const ENTRIES = Object.entries(docs);

/** Code identifiers that legitimately keep the old name (shadow-fight-001, SHADOW_FIGHT_GAME_ID). */
function withoutIdentifiers(text: string): string {
  return text.replace(/shadow[-_]fight[-_\w]*/gi, '');
}

describe('README text (task 11.2)', () => {
  it('loads both READMEs', () => {
    expect(ENTRIES.map(([path]) => path).sort()).toEqual(['../../README.md', './README.md']);
    for (const [, text] of ENTRIES) expect(text.length).toBeGreaterThan(0);
  });

  it.each(ENTRIES)('%s has no current-tense "SHADOW FIGHT" naming', (_path, text) => {
    expect(withoutIdentifiers(text)).not.toMatch(/shadow\s+fight/i);
  });

  it.each(ENTRIES)('%s does not say the cabinets await service because the games do not exist', (_path, text) => {
    expect(text).not.toMatch(/awaiting service\W+because those games do not exist/i);
    expect(text).not.toMatch(/because those games do not exist/i);
  });
});

/**
 * THIRD_PARTY_ASSETS.md game-name column (world-documents-and-ci tasks 12.1 and 12.2, Requirement 5.3).
 * Asset paths, licenses and source URLs are pinned to their current values.
 */
const assetDocs = import.meta.glob('../../docs/THIRD_PARTY_ASSETS.md', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const ASSETS_TEXT = Object.values(assetDocs)[0] ?? '';

const ENABLED_ROWS = [
  ['dead-frequency/sfx/breathing.wav', 'https://freesound.org/s/336532/', 'DEAD FREQUENCY'],
  ['dead-frequency/sfx/disconnect.wav', 'https://freesound.org/s/321906/', 'DEAD FREQUENCY'],
  ['dead-frequency/sfx/door-creak.wav', 'https://freesound.org/s/590947/', 'DEAD FREQUENCY'],
  ['shared/entity-breathing.wav', 'https://freesound.org/s/681871/', 'LAST EXIT (UNKNOWN OPPONENT), DEAD FREQUENCY'],
  ['dead-frequency/sfx/final-tone.wav', 'https://freesound.org/s/369867/', 'DEAD FREQUENCY'],
  ['unknown-opponent/heartbeat.wav', 'https://freesound.org/s/332819/', 'LAST EXIT (UNKNOWN OPPONENT)'],
  ['dead-frequency/sfx/heavy-breathing.wav', 'https://freesound.org/s/151206/', 'DEAD FREQUENCY'],
  ['unknown-opponent/horror-stinger.wav', 'https://freesound.org/s/594989/', 'LAST EXIT (UNKNOWN OPPONENT)'],
  ['dead-frequency/sfx/knocking.wav', 'https://freesound.org/s/777656/', 'DEAD FREQUENCY'],
  ['dead-frequency/sfx/urgent-knocking.wav', 'https://freesound.org/s/462317/', 'DEAD FREQUENCY'],
  ['shared/whisper.wav', 'https://freesound.org/s/193818/', 'LAST EXIT (UNKNOWN OPPONENT), DEAD FREQUENCY'],
] as const;

const EXCLUDED_PATHS = [
  'unknown-opponent/crt-glitch.wav',
  'unknown-opponent/dark-drone.wav',
  'shared/footsteps.wav',
  'dead-frequency/sfx/distant-laugh.wav',
];

function tableCells(line: string): string[] {
  return line.split('|').slice(1, -1).map((c) => c.trim());
}

describe('THIRD_PARTY_ASSETS.md (tasks 12.1, 12.2)', () => {
  it('keeps the exact set of backticked .wav paths', () => {
    const found = [...ASSETS_TEXT.matchAll(/`([^`]+\.wav)`/g)].map((m) => m[1]).sort();
    const expected = [...ENABLED_ROWS.map((r) => r[0]), ...EXCLUDED_PATHS].sort();
    expect(found).toEqual(expected);
  });

  it.each(ENABLED_ROWS)('%s keeps its source URL, CC0 1.0 license and new game name', (path, url, game) => {
    const line = ASSETS_TEXT.split(/\r?\n/).find((l) => l.startsWith(`| \`${path}\``));
    expect(line).toBeDefined();
    const cells = tableCells(line ?? '');
    expect(cells[3]).toBe(url);
    expect(cells[4]).toBe('CC0 1.0');
    expect(cells[5]).toBe(game);
  });

  it('uses the LAST EXIT (UNKNOWN OPPONENT) name in the release-status prose', () => {
    expect(ASSETS_TEXT).toContain('LAST EXIT (UNKNOWN OPPONENT) and DEAD FREQUENCY fall back');
    expect(ASSETS_TEXT).not.toContain('UNKNOWN OPPONENT (LAST EXIT)');
  });

  it('has no bare UNKNOWN OPPONENT game cell', () => {
    expect(ASSETS_TEXT).not.toMatch(/\| UNKNOWN OPPONENT[,| ]/);
  });
});
