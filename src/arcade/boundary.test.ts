import { describe, expect, it } from 'vitest';

/**
 * Import and asset boundary of the integrated custom arcade (adapters, games, shared and the public index).
 *
 * - It reaches no peer module (`ui`, `memories`, `world`, `core`, `App`): progression, tokens, inventory and
 *   persistence stay in the application. The application integrates it through `src/ui/ArcadeCabinets.tsx`.
 * - It is procedural only: no file request, no HTML audio element, no speech synthesis, no sample path, no
 *   storage, and no multimedia asset reference. Single exception (Block 08): the DEAD FREQUENCY sample player may
 *   load the optional local recordings listed in its explicit manifest (see `DF_SAMPLE_PLAYER` below).
 *
 * Sources are read as raw text through Vite's `import.meta.glob` (the project has no Node typings), like the
 * boundary test of `src/world`. `src/arcade/ArcadePanel.tsx` (the team's old placeholder) is outside this check
 * on purpose. Stylesheets cannot be read raw under Vitest, so only TypeScript sources are scanned.
 */

const raw = import.meta.glob(
  [
    './index.ts',
    './adapters/**/*.ts',
    './adapters/**/*.tsx',
    './games/**/*.ts',
    './games/**/*.tsx',
    './shared/**/*.ts',
    './shared/**/*.tsx',
  ],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>;

interface Source {
  /** Path relative to src/arcade, for example "adapters/SnakeArcade.tsx". */
  file: string;
  /** Source text without comments. */
  text: string;
}

const stripComments = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

const SOURCES: Source[] = Object.entries(raw)
  .filter(([key]) => !/\.test\.tsx?$/.test(key))
  .map(([key, text]) => ({ file: key.replace(/^\.\//, ''), text: stripComments(text) }));

/** Module specifiers of import/export-from/dynamic import. */
function specifiers(text: string): string[] {
  const found: string[] = [];
  for (const pattern of [
    /\b(?:import|export)\s[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]/g,
    /\bimport\s*['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ]) {
    for (const match of text.matchAll(pattern)) found.push(match[1]!);
  }
  return found;
}

/**
 * Resolves a relative specifier against a file path inside src/arcade.
 * Returns the resolved path, or null when it climbs out of src/arcade (a peer module of src).
 */
function resolveInside(file: string, specifier: string): string | null {
  const parts = file.split('/').slice(0, -1);
  for (const segment of specifier.split('/')) {
    if (segment === '.' || segment === '') continue;
    if (segment === '..') {
      if (parts.length === 0) return null;
      parts.pop();
    } else {
      parts.push(segment);
    }
  }
  return parts.join('/');
}

describe('src/arcade (integrated games) import boundary', () => {
  it('scans a meaningful set of files', () => {
    const names = SOURCES.map((source) => source.file);
    expect(SOURCES.length).toBeGreaterThan(25);
    expect(names).toContain('adapters/SnakeArcade.tsx');
    expect(names).toContain('games/snake/snakeController.ts');
    expect(names).toContain('index.ts');
  });

  it('imports nothing from ui, memories, world, core or the App: every relative import stays inside src/arcade', () => {
    const escapes = SOURCES.flatMap((source) =>
      specifiers(source.text)
        .filter((specifier) => specifier.startsWith('.'))
        .filter((specifier) => resolveInside(source.file, specifier) === null)
        .map((specifier) => `${source.file} -> ${specifier}`),
    );
    expect(escapes).toEqual([]);
  });

  it('only imports react, react-dom or relative modules (no new dependency)', () => {
    const external = SOURCES.flatMap((source) =>
      specifiers(source.text)
        .filter((specifier) => !specifier.startsWith('.'))
        .filter((specifier) => !/^react(\/|$)|^react-dom(\/|$)/.test(specifier))
        .map((specifier) => `${source.file} -> ${specifier}`),
    );
    expect(external).toEqual([]);
  });

  it('flags a specifier that climbs out of src/arcade (self-check of the rule)', () => {
    expect(resolveInside('adapters/SnakeArcade.tsx', '../games/snake/SnakeView')).toBe('games/snake/SnakeView');
    expect(resolveInside('adapters/SnakeArcade.tsx', '../../ui/ArcadeCabinets')).toBeNull();
    expect(resolveInside('index.ts', '../core/contracts')).toBeNull();
    expect(specifiers(`import { a } from '../../core/contracts'; export * from "../../memories"`)).toEqual([
      '../../core/contracts',
      '../../memories',
    ]);
  });
});

/**
 * Block 08 (DEAD FREQUENCY V3, hybrid audio): the only exception to "procedural only". Optional recordings may be
 * loaded by exactly one module, the DF sample player, from exactly one explicit local manifest. Every other file
 * stays procedural. Speech synthesis, HTML audio elements, storage and other sample modules remain forbidden
 * everywhere, including in these two files.
 */
const DF_SAMPLE_PLAYER = 'games/deadFrequency/dfSamples.ts';
const DF_AUDIO_MANIFEST = 'games/deadFrequency/audioManifest.ts';
/**
 * Block 09-A (shared hybrid arcade audio): LAST EXIT's recovered sample player and its manifest join the exception,
 * and the shared local audio root lives in one shared manifest. Snake stays procedural only.
 */
const UO_SAMPLE_PLAYER = 'games/unknownOpponent/uoSamples.ts';
const UO_AUDIO_MANIFEST = 'games/unknownOpponent/uoAudioManifest.ts';
const SHARED_AUDIO_MANIFEST = 'shared/audio/localAudioManifest.ts';
const AUDIO_MANIFESTS = [DF_AUDIO_MANIFEST, UO_AUDIO_MANIFEST, SHARED_AUDIO_MANIFEST];

describe('src/arcade (integrated games) is procedural only', () => {
  // [label, pattern, files allowed to match]
  const FORBIDDEN: ReadonlyArray<readonly [string, RegExp, readonly string[]]> = [
    ['the local audio folder', /arcade-audio-local/, [SHARED_AUDIO_MANIFEST]],
    ['a file request (fetch)', /\bfetch\s*\(/, []],
    ['XMLHttpRequest', /XMLHttpRequest/, []],
    ['an HTML audio element', /new\s+Audio\s*\(|HTMLAudioElement|createElement\(\s*['"]audio['"]/, []],
    ['speech synthesis', /speechSynthesis|SpeechSynthesisUtterance/, []],
    ['decoding a sample', /decodeAudioData/, [DF_SAMPLE_PLAYER, UO_SAMPLE_PLAYER]],
    ['storage', /localStorage|sessionStorage|indexedDB/, []],
    // A file name (a word character right before the extension), so a spread such as `...png.subarray` is not one.
    ['a multimedia file reference', /[\w-]\.(wav|mp3|ogg|flac|m4a|glb|gltf|png|jpe?g|gif|webp|mp4|webm)\b/i, AUDIO_MANIFESTS],
    ['a speech-synthesis voice player', /voicePlayer/, []],
  ];

  for (const [label, pattern, allowed] of FORBIDDEN) {
    it(`contains no reference to ${label}${allowed.length > 0 ? ` outside ${allowed.join(' and ')}` : ''}`, () => {
      const hits = SOURCES.filter((source) => pattern.test(source.text) && !allowed.includes(source.file)).map(
        (source) => source.file,
      );
      expect(hits).toEqual([]);
    });
  }

  it('only Dead Frequency files use its sample player, and no other game loads its recordings', () => {
    const users = SOURCES.filter((source) => /dfSamples/.test(source.text)).map((source) => source.file);
    expect(users.length).toBeGreaterThan(0);
    for (const file of users) expect(file.startsWith('games/deadFrequency/')).toBe(true);
  });

  it('only LAST EXIT files use its sample player and its manifest', () => {
    const users = SOURCES.filter((source) => /uoSamples|uoAudioManifest/.test(source.text)).map((source) => source.file);
    expect(users.length).toBeGreaterThan(0);
    for (const file of users) expect(file.startsWith('games/unknownOpponent/')).toBe(true);
  });

  it('Snake stays procedural only: no sample player, manifest, decoding or local audio path', () => {
    const snake = SOURCES.filter((source) => /^games\/snake\//.test(source.file) || /^adapters\/(Snake|snake)/.test(source.file));
    expect(snake.length).toBeGreaterThan(0);
    expect(
      snake.filter((source) => /dfSamples|uoSamples|audioManifest|uoAudioManifest|localAudioManifest|decodeAudioData|arcade-audio-local/.test(source.text)),
    ).toEqual([]);
  });

  it('the hybrid audio files make no external request: no absolute URL, no protocol-relative path', () => {
    for (const file of [DF_SAMPLE_PLAYER, UO_SAMPLE_PLAYER, ...AUDIO_MANIFESTS]) {
      const source = SOURCES.find((entry) => entry.file === file);
      expect(source, file).toBeDefined();
      expect(source!.text).not.toMatch(/['"`]\s*(https?:)?\/\//i);
    }
  });

  it('does not copy the original shell, integration layer, harness or global settings store', () => {
    const names = SOURCES.map((source) => source.file);
    for (const legacy of [
      'ArcadePanel.tsx',
      'GameReadyScreen.tsx',
      'integration/adapter.ts',
      'integration/worldLock.ts',
      'integration/exitShortcut.ts',
      'shared/settingsStore.ts',
      'shared/ArcadeControls.tsx',
      'dev/harness.tsx',
    ]) {
      expect(names).not.toContain(legacy);
    }
    // LAST EXIT (UNKNOWN OPPONENT) is integrated (Block 07); DEAD FREQUENCY V3 is integrated (Block 08).
    expect(names).toContain('games/deadFrequency/engine.ts');
    expect(names).toContain('adapters/DeadFrequencyArcade.tsx');
    expect(names).not.toContain('shared/audio/voicePlayer.ts');
    expect(names).toContain('games/unknownOpponent/engine.ts');
    expect(names).toContain('adapters/UnknownOpponentArcade.tsx');
    // Block 09-A: the original LAST EXIT sample player is recovered (manifest-gated, procedural fallback).
    expect(names).toContain('games/unknownOpponent/uoSamples.ts');
    expect(names).toContain('games/unknownOpponent/uoAudioManifest.ts');
    expect(names).toContain('shared/audio/localAudioManifest.ts');
  });

  it('never dispatches progression events or touches tokens or inventory', () => {
    const hits = SOURCES.filter((source) =>
      /ARCADE_(STARTED|WON|FAILED)|TOKEN_RECOVERED|arcadeTokens|completedArcades|gameReducer|\bdispatch\s*\(/.test(source.text),
    ).map((source) => source.file);
    expect(hits).toEqual([]);
  });

  it('registers no Escape key listener of its own (the host handles Escape)', () => {
    const hits = SOURCES.filter((source) => /['"]Escape['"]/.test(source.text)).map((source) => source.file);
    expect(hits).toEqual([]);
  });
});
