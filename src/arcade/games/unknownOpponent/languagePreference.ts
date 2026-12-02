/**
 * UNKNOWN OPPONENT narrative language preference (Batch 08-B, task 4.25).
 *
 * In-memory only: default `en`, `es` selectable, invalid values ignored, subscribers notified only on change.
 * Nothing is persisted and nothing reads the browser.
 *
 * Why this module is local: Dead Frequency has its own holder in `deadFrequency/dialogue.ts`, and the
 * architecture forbids imports between games. This module repeats the same pattern and API shape
 * (`getLanguage`, `setLanguage`, `subscribe`, `resetLanguage`, `isLanguage`) for Unknown Opponent, with no
 * shared-contract change. The two preferences are independent.
 */

export type UoLanguage = 'en' | 'es';

export const UO_LANGUAGES: readonly UoLanguage[] = Object.freeze(['en', 'es'] as UoLanguage[]);
export const UO_DEFAULT_LANGUAGE: UoLanguage = 'en';

export function isUoLanguage(value: unknown): value is UoLanguage {
  return value === 'en' || value === 'es';
}

export interface LanguagePreference {
  get(): UoLanguage;
  /** Invalid values are ignored. Subscribers are notified only when the value changes. */
  set(language: UoLanguage): void;
  subscribe(listener: () => void): () => void;
  /** Back to the default. Notifies on change. */
  reset(): void;
}

/** Creates an isolated holder (used by the module-level instance and by tests). */
export function createLanguagePreference(): LanguagePreference {
  let current: UoLanguage = UO_DEFAULT_LANGUAGE;
  const listeners = new Set<() => void>();

  function set(language: UoLanguage): void {
    if (!isUoLanguage(language) || language === current) return;
    current = language;
    for (const listener of Array.from(listeners)) listener();
  }

  return {
    get: () => current,
    set,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    reset: () => set(UO_DEFAULT_LANGUAGE),
  };
}

const session = createLanguagePreference();

export function getLanguage(): UoLanguage {
  return session.get();
}

export function setLanguage(language: UoLanguage): void {
  session.set(language);
}

export function subscribe(listener: () => void): () => void {
  return session.subscribe(listener);
}

/** Back to the default language (explicit use and test isolation). */
export function resetLanguage(): void {
  session.reset();
}
