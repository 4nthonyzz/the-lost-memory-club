// @vitest-environment jsdom
// cabinet-menu-hud 4.1: E on an unlocked cabinet opens the menu; Start launches once with the usual token spend;
// Back and Escape spend nothing; locked cabinets and the zero-token case keep their notices.
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FIRST_CLUE_ID,
  FIRST_TAPE_ID,
  SAVE_KEY,
  SECOND_CLUE_ID,
  SECOND_TAPE_ID,
  SHADOW_FIGHT_GAME_ID,
  SNAKE_GAME_ID,
  THIRD_CLUE_ID,
  THIRD_TAPE_ID,
} from './core/contracts';
import { PREFERENCES_KEY } from './ui/preferences';

const world = vi.hoisted(() => ({ inputEnabled: undefined as boolean | undefined }));

vi.mock('./world/WorldScene', async () => {
  const { createElement: ce } = await import('react');
  return {
    WorldScene: (props: { inputEnabled?: boolean; onArcadeInspect?: (kind: 'snake' | 'maze' | 'frequency') => void }) => {
      world.inputEnabled = props.inputEnabled;
      return ce(
        'div',
        { className: 'world-wrapper', tabIndex: 0 },
        ce('button', { type: 'button', onClick: () => props.onArcadeInspect?.('snake') }, 'stub-snake'),
        ce('button', { type: 'button', onClick: () => props.onArcadeInspect?.('maze') }, 'stub-maze'),
        ce('button', { type: 'button', onClick: () => props.onArcadeInspect?.('frequency') }, 'stub-frequency'),
      );
    },
  };
});

import { App } from './App';

function installMemoryStorage() {
  const data = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => (data.has(k) ? data.get(k)! : null),
    key: (i) => Array.from(data.keys())[i] ?? null,
    removeItem: (k) => {
      data.delete(k);
    },
    setItem: (k, v) => {
      data.set(k, String(v));
    },
  };
  Object.defineProperty(window, 'localStorage', { value: storage, configurable: true });
}

function photo(tapeId: string): string {
  return `${tapeId}:${tapeId}-memory`;
}

/** Act 1 only: SNAKE.EXE is unlocked. */
const ACT1 = { collectedTapes: [FIRST_TAPE_ID], discoveredClues: [FIRST_CLUE_ID], capturedPhotos: [photo(FIRST_TAPE_ID)] };
/** Act 2 unlocked: LAST EXIT opens once SNAKE.EXE is won. */
const ACT2 = { collectedTapes: [FIRST_TAPE_ID, SECOND_TAPE_ID], discoveredClues: [FIRST_CLUE_ID, SECOND_CLUE_ID], completedArcades: [SNAKE_GAME_ID], capturedPhotos: [photo(FIRST_TAPE_ID), photo(SECOND_TAPE_ID)] };
/** Act 3 unlocked: DEAD FREQUENCY opens once LAST EXIT is won. */
const ACT3 = {
  collectedTapes: [FIRST_TAPE_ID, SECOND_TAPE_ID, THIRD_TAPE_ID],
  discoveredClues: [FIRST_CLUE_ID, SECOND_CLUE_ID, THIRD_CLUE_ID],
  completedArcades: [SNAKE_GAME_ID, SHADOW_FIGHT_GAME_ID],
  capturedPhotos: [photo(FIRST_TAPE_ID), photo(SECOND_TAPE_ID), photo(THIRD_TAPE_ID)],
};

function seedRun(overrides: Record<string, unknown> = {}): void {
  window.localStorage.setItem(
    SAVE_KEY,
    JSON.stringify({
      version: 2,
      collectedTapes: [],
      discoveredClues: [],
      completedArcades: [],
      restoredMemories: [],
      capturedPhotos: [],
      collectedSecrets: [],
      arcadeTokens: 3,
      calendarDate: '17-08-97',
      introCompleted: true,
      endingUnlocked: false,
      chosenEnding: null,
      startedAt: 1_000,
      finishedAt: null,
      ...overrides,
    }),
  );
}

function seedLanguage(language: 'en' | 'es'): void {
  window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ version: 1, language, languageExplicit: true, reducedDistortion: false, muted: false }));
}

const savedTokens = (): number => JSON.parse(window.localStorage.getItem(SAVE_KEY) ?? '{}').arcadeTokens;
const menu = () => screen.queryByRole('dialog', { name: /^(Cabinet menu|Men\u00fa de la recreativa)/ });

beforeEach(() => {
  installMemoryStorage();
  world.inputEnabled = undefined;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('cabinet menu opening', () => {
  it('opens for an unlocked cabinet and suspends world input and the pointer-lock hint', () => {
    seedRun(ACT1);
    render(createElement(App));
    expect(document.querySelector('.hud-hint')).not.toBeNull();
    fireEvent.click(screen.getByText('stub-snake'));
    expect(menu()).not.toBeNull();
    expect(world.inputEnabled).toBe(false);
    expect(document.querySelector('.hud-hint')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Start Game' }));
  });

  it('does not open for locked cabinets and keeps the lock notice', () => {
    seedRun(ACT1);
    render(createElement(App));
    fireEvent.click(screen.getByText('stub-maze'));
    expect(menu()).toBeNull();
    expect(document.querySelector('.hud-status')?.textContent).toBe('Leo \u2014 Locked: find Tape 02');
    expect(world.inputEnabled).toBe(true);
  });

  it('with zero tokens keeps the existing no-token notice and opens no menu', () => {
    seedRun({ ...ACT1, arcadeTokens: 0 });
    render(createElement(App));
    fireEvent.click(screen.getByText('stub-snake'));
    expect(menu()).toBeNull();
    expect(document.querySelector('.hud-status')?.textContent).toContain('No arcade token');
  });

  const cases = [
    { stub: 'stub-snake', seed: ACT1, en: ['SNAKE.EXE', 'Trapped inside: Maya', 'Maya \u2014 Not yet rescued'], es: ['Atrapada dentro: Maya', 'Maya \u2014 A\u00fan sin rescatar'] },
    { stub: 'stub-maze', seed: ACT2, en: ['LAST EXIT / SHADOW FIGHT', 'Trapped inside: Leo', 'Leo \u2014 Not yet rescued'], es: ['Atrapado dentro: Leo', 'Leo \u2014 A\u00fan sin rescatar'] },
    { stub: 'stub-frequency', seed: ACT3, en: ['DEAD FREQUENCY', 'Trapped inside: Sam', 'Sam \u2014 Not yet rescued'], es: ['Atrapado dentro: Sam', 'Sam \u2014 A\u00fan sin rescatar'] },
  ];
  for (const language of ['en', 'es'] as const) {
    for (const entry of cases) {
      it(`shows the right friend, status and token count for ${entry.stub} (${language})`, () => {
        seedLanguage(language);
        seedRun({ ...entry.seed, arcadeTokens: 2 });
        render(createElement(App));
        fireEvent.click(screen.getByText(entry.stub));
        const text = menu()?.textContent ?? '';
        for (const part of entry[language]) expect(text).toContain(part);
        expect(text).toContain(language === 'es' ? 'Fichas: 2' : 'Tokens: 2');
        expect(screen.getByRole('button', { name: language === 'es' ? 'Jugar' : 'Start Game' })).toBeTruthy();
        expect(screen.getByRole('button', { name: language === 'es' ? 'Volver' : 'Back to Room' })).toBeTruthy();
      });
    }
  }
});

describe('cabinet menu Start and Back', () => {
  it('Start launches once with the unchanged token rule: nothing is spent on start, because the reducer spends on a win or loss', () => {
    vi.useFakeTimers();
    seedRun({ ...ACT1, arcadeTokens: 2 });
    render(createElement(App));
    fireEvent.click(screen.getByText('stub-snake'));
    expect(savedTokens()).toBe(2);
    const start = screen.getByRole('button', { name: 'Start Game' });
    fireEvent.click(start);
    fireEvent.click(start);
    expect(menu()).toBeNull();
    // The reducer spends the token on a win or a loss, as it did before the menu existed.
    expect(savedTokens()).toBe(2);
    act(() => vi.advanceTimersByTime(650));
    expect(screen.getByRole('dialog').getAttribute('aria-label')).toBe('SNAKE.EXE');
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });

  /** Property 4: for any cabinet and token count, Back or Escape leaves the token count unchanged. */
  for (const seed of [ACT1, ACT2, ACT3]) {
    for (const tokens of [1, 2, 3]) {
      for (const how of ['button', 'escape'] as const) {
        it(`Back via ${how} spends nothing and returns input (${seed.collectedTapes.length} tapes, ${tokens} tokens)`, () => {
          seedRun({ ...seed, arcadeTokens: tokens });
          render(createElement(App));
          const stub = seed === ACT1 ? 'stub-snake' : seed === ACT2 ? 'stub-maze' : 'stub-frequency';
          fireEvent.click(screen.getByText(stub));
          expect(menu()).not.toBeNull();
          if (how === 'button') fireEvent.click(screen.getByRole('button', { name: 'Back to Room' }));
          else fireEvent.keyDown(window, { key: 'Escape' });
          expect(menu()).toBeNull();
          expect(screen.queryByRole('dialog')).toBeNull();
          expect(savedTokens()).toBe(tokens);
          expect(world.inputEnabled).toBe(true);
          expect(document.activeElement).toBe(document.querySelector('.world-wrapper'));
        });
      }
    }
  }
});
