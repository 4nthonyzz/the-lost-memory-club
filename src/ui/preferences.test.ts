import { describe, expect, it } from 'vitest';
import { createDefaultPreferences, loadPreferences, parsePreferences, PREFERENCES_KEY, savePreferences } from './preferences';
import { getUiStrings } from './strings';

describe('preferences', () => {
  it('defaults to English with no explicit language choice', () => {
    expect(createDefaultPreferences()).toEqual({ version: 1, language: 'en', languageExplicit: false, reducedDistortion: false, muted: false });
  });

  it('uses its own versioned key', () => {
    expect(PREFERENCES_KEY).toBe('lost-memory-club.preferences.v1');
  });

  it('round-trips a valid save', () => {
    const saved = { version: 1, language: 'es', languageExplicit: true, reducedDistortion: true, muted: true };
    expect(parsePreferences(JSON.stringify(saved))).toEqual(saved);
  });

  it('falls back to defaults for missing, malformed or unsupported data', () => {
    const defaults = createDefaultPreferences();
    expect(parsePreferences(null)).toEqual(defaults);
    expect(parsePreferences('{broken')).toEqual(defaults);
    expect(parsePreferences('42')).toEqual(defaults);
    expect(parsePreferences('[]')).toEqual(defaults);
    expect(parsePreferences(JSON.stringify({ version: 2, language: 'es' }))).toEqual(defaults);
  });

  it('repairs invalid fields individually', () => {
    const result = parsePreferences(JSON.stringify({ version: 1, language: 'fr', languageExplicit: true, reducedDistortion: 'yes', muted: true }));
    expect(result).toEqual({ version: 1, language: 'en', languageExplicit: true, reducedDistortion: false, muted: true });
  });

  it('keeps a provided fallback for invalid fields', () => {
    const fallback = createDefaultPreferences(true);
    expect(parsePreferences('{broken', fallback).reducedDistortion).toBe(true);
    expect(parsePreferences(JSON.stringify({ version: 1, language: 'es' }), fallback).reducedDistortion).toBe(true);
  });

  it('survives environments without LocalStorage', () => {
    expect(loadPreferences()).toEqual(createDefaultPreferences());
    expect(savePreferences(createDefaultPreferences())).toBe(false);
  });
});

describe('preferences English-first language', () => {
  it('loads an old save with language es and no languageExplicit as English', () => {
    const result = parsePreferences(JSON.stringify({ version: 1, language: 'es', reducedDistortion: true, muted: false }));
    expect(result.language).toBe('en');
    expect(result.languageExplicit).toBe(false);
    expect(result.reducedDistortion).toBe(true);
  });
});

// Deterministic seeded generator (fast-check is not a dependency).
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}
const ITERATIONS = 200;
const LANGUAGES = ['en', 'es'] as const;

describe('preferences properties', () => {
  // Feature: premerge-polish, Property 1: Locale never overrides an unmade choice
  // Validates: Requirements 2.2, 2.6
  it('Property 1: language is en whenever languageExplicit is not true', () => {
    const next = rng(1);
    const explicitValues: unknown[] = [undefined, false, 0, 1, 'true', null, 'yes', {}, []];
    for (let i = 0; i < ITERATIONS; i++) {
      const record: Record<string, unknown> = {
        version: 1,
        language: next() < 0.5 ? 'es' : next() < 0.5 ? 'en' : 'fr',
        reducedDistortion: next() < 0.5,
        muted: next() < 0.5,
      };
      const marker = explicitValues[Math.floor(next() * explicitValues.length)];
      if (marker !== undefined) record.languageExplicit = marker;
      const loaded = parsePreferences(JSON.stringify(record));
      expect(loaded.language).toBe('en');
      expect(loaded.languageExplicit).toBe(false);
    }
  });

  // Feature: premerge-polish, Property 2: Explicit choice round-trips, implicit choice does not
  // Validates: Requirements 2.6, 2.7
  it('Property 2: explicit choice round-trips and implicit choice does not', () => {
    const next = rng(2);
    for (let i = 0; i < ITERATIONS; i++) {
      const language = LANGUAGES[Math.floor(next() * 2)];
      const base = createDefaultPreferences(next() < 0.5);
      const explicit = { ...base, language, languageExplicit: true, muted: next() < 0.5 };
      expect(parsePreferences(JSON.stringify(explicit))).toEqual(explicit);
      const implicit = { ...explicit, languageExplicit: false };
      const loaded = parsePreferences(JSON.stringify(implicit));
      expect(loaded.language).toBe('en');
      expect(loaded.languageExplicit).toBe(false);
    }
  });

  // Feature: premerge-polish, Property 4: Malformed or wrong-version input falls back to the English default
  // Validates: Requirements 2.9
  it('Property 4: malformed or wrong-version input falls back to the English default', () => {
    const next = rng(4);
    const defaults = createDefaultPreferences();
    const alphabet = '{}[]":,abc 0123truenull\\';
    const nonRecords = ['null', '42', '"es"', 'true', '[]', '[1,2]'];
    for (let i = 0; i < ITERATIONS; i++) {
      let garbage = '';
      const length = 1 + Math.floor(next() * 12);
      for (let j = 0; j < length; j++) garbage += alphabet[Math.floor(next() * alphabet.length)];
      let parsesAsRecordV1 = false;
      try {
        const v = JSON.parse(garbage) as { version?: unknown } | null;
        parsesAsRecordV1 = typeof v === 'object' && v !== null && !Array.isArray(v) && v.version === 1;
      } catch {
        parsesAsRecordV1 = false;
      }
      if (!parsesAsRecordV1) expect(parsePreferences(garbage)).toEqual(defaults);
      expect(parsePreferences(nonRecords[i % nonRecords.length])).toEqual(defaults);
      const wrongVersion = JSON.stringify({ version: 2 + Math.floor(next() * 5), language: 'es', languageExplicit: true });
      expect(parsePreferences(wrongVersion)).toEqual(defaults);
    }
    expect(parsePreferences(null)).toEqual(defaults);
    expect(defaults.language).toBe('en');
  });
});

describe('interface strings', () => {
  it('provides non-empty copy for every key in both languages', () => {
    for (const language of ['en', 'es'] as const) {
      const strings = getUiStrings(language);
      const values = [
        ...Object.values(strings.journal.kinds),
        ...Object.values(strings.save),
        ...Object.values(strings.settings),
        ...Object.values(strings.endings),
        ...Object.values(strings.shell.notices),
        ...Object.values(strings.shell.progress),
        ...Object.values(strings.shell.deck),
        strings.shell.title,
        strings.shell.next.text,
        strings.journal.title,
        strings.journal.progress(1, 8),
      ];
      for (const value of values) expect(value.length).toBeGreaterThan(0);
    }
  });

  it('translates the key labels', () => {
    expect(getUiStrings('en').journal.title).toBe('Memory Journal');
    expect(getUiStrings('es').journal.title).toBe('Diario de recuerdos');
    expect(getUiStrings('es').save.saving).not.toBe(getUiStrings('en').save.saving);
  });
});
