// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDefaultPreferences, PREFERENCES_KEY, type Preferences } from './preferences';
import { usePreferences } from './usePreferences';

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

/** Some Node versions expose a broken global localStorage that shadows jsdom's. Install an in-memory Storage. */
function installStorage(): void {
  const data = new Map<string, string>();
  const storage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
  };
  Object.defineProperty(window, 'localStorage', { value: storage, configurable: true });
}

describe('usePreferences', () => {
  beforeEach(installStorage);
  afterEach(() => window.localStorage.clear());

  // Feature: premerge-polish, Property 3: A non-language patch preserves language and its explicit marker
  // Validates: Requirements 2.8
  it('Property 3: patches without language keys preserve language and languageExplicit', () => {
    const next = rng(3);
    for (let i = 0; i < 40; i++) {
      const start: Preferences = {
        ...createDefaultPreferences(next() < 0.5),
        language: next() < 0.5 ? 'es' : 'en',
        languageExplicit: true,
        muted: next() < 0.5,
      };
      window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify(start));
      const { result, unmount } = renderHook(() => usePreferences());
      expect(result.current[0].language).toBe(start.language);
      const patch: Partial<Preferences> = {};
      if (next() < 0.7) patch.reducedDistortion = next() < 0.5;
      if (next() < 0.7) patch.muted = next() < 0.5;
      act(() => result.current[1](patch));
      expect(result.current[0].language).toBe(start.language);
      expect(result.current[0].languageExplicit).toBe(true);
      unmount();
    }
  });

  it('defaults to English with no explicit choice when nothing is stored', () => {
    const { result } = renderHook(() => usePreferences());
    expect(result.current[0].language).toBe('en');
    expect(result.current[0].languageExplicit).toBe(false);
  });
});
