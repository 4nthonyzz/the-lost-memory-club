import { afterEach, describe, expect, it } from 'vitest';
import {
  UO_DEFAULT_LANGUAGE,
  UO_LANGUAGES,
  createLanguagePreference,
  getLanguage,
  isUoLanguage,
  resetLanguage,
  setLanguage,
  subscribe,
} from './languagePreference';
import type { UoLanguage } from './languagePreference';

afterEach(() => {
  resetLanguage();
});

describe('module language preference', () => {
  it('defaults to English', () => {
    expect(UO_DEFAULT_LANGUAGE).toBe('en');
    expect(getLanguage()).toBe('en');
    expect([...UO_LANGUAGES]).toEqual(['en', 'es']);
  });

  it('sets and gets Spanish, then resets to English', () => {
    setLanguage('es');
    expect(getLanguage()).toBe('es');
    resetLanguage();
    expect(getLanguage()).toBe('en');
  });

  it('ignores invalid values', () => {
    setLanguage('fr' as UoLanguage);
    expect(getLanguage()).toBe('en');
    setLanguage('es');
    setLanguage(undefined as unknown as UoLanguage);
    expect(getLanguage()).toBe('es');
    expect(isUoLanguage('en')).toBe(true);
    expect(isUoLanguage('EN')).toBe(false);
  });

  it('notifies subscribers only on change and stops after unsubscribe', () => {
    let calls = 0;
    const unsubscribe = subscribe(() => {
      calls += 1;
    });
    setLanguage('en');
    expect(calls).toBe(0);
    setLanguage('es');
    expect(calls).toBe(1);
    setLanguage('es');
    expect(calls).toBe(1);
    resetLanguage();
    expect(calls).toBe(2);
    unsubscribe();
    setLanguage('es');
    expect(calls).toBe(2);
  });

  it('keeps notifying the remaining listeners when one unsubscribes during a notification', () => {
    let second = 0;
    const off = subscribe(() => off());
    const off2 = subscribe(() => {
      second += 1;
    });
    setLanguage('es');
    expect(second).toBe(1);
    off2();
  });
});

describe('createLanguagePreference', () => {
  it('creates isolated holders', () => {
    const a = createLanguagePreference();
    const b = createLanguagePreference();
    a.set('es');
    expect(a.get()).toBe('es');
    expect(b.get()).toBe('en');
    expect(getLanguage()).toBe('en');
  });

  it('does not touch browser storage', () => {
    const touched: string[] = [];
    const names = ['localStorage', 'sessionStorage'] as const;
    const saved = names.map((n) => Object.getOwnPropertyDescriptor(globalThis, n));
    const installed: string[] = [];
    for (const name of names) {
      const existing = Object.getOwnPropertyDescriptor(globalThis, name);
      if (existing !== undefined && existing.configurable === false) continue;
      Object.defineProperty(globalThis, name, {
        configurable: true,
        get() {
          touched.push(name);
          return undefined;
        },
      });
      installed.push(name);
    }
    try {
      const pref = createLanguagePreference();
      pref.set('es');
      pref.get();
      pref.reset();
      setLanguage('es');
      getLanguage();
      resetLanguage();
    } finally {
      names.forEach((name, i) => {
        if (!installed.includes(name)) return;
        const original = saved[i];
        if (original === undefined) Reflect.deleteProperty(globalThis, name);
        else Object.defineProperty(globalThis, name, original);
      });
    }
    expect(touched).toEqual([]);
  });
});
