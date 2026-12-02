// @vitest-environment jsdom
// cabinet-menu-hud 4.1: E on an unlocked cabinet opens the menu; Start launches once and spends nothing (only a win spends a token);
// Back and Escape spend nothing; locked cabinets and the zero-token case keep their notices.
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { warmLazyWorld } from './App.testUtils';

// App loads the world lazily; settle it once so every render below shows the world synchronously.
beforeAll(() => warmLazyWorld());
import { cabinetLabel } from './ui/flowStrings';
import {
  DEAD_FREQUENCY_GAME_ID,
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
const menu = () => document.querySelector<HTMLElement>('.cabinet-menu[role="dialog"]');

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
    expect(world.inputEnabled).toBe(true);
    fireEvent.click(screen.getByText('stub-snake'));
    expect(menu()).not.toBeNull();
    expect(world.inputEnabled).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'START' }));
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
    { stub: 'stub-snake', gameId: SNAKE_GAME_ID, seed: ACT1, en: ['SNAKE.EXE', 'Trapped inside: Maya', 'Maya \u2014 Not yet rescued'], es: ['Atrapada dentro: Maya', 'Maya \u2014 A\u00fan sin rescatar'] },
    { stub: 'stub-maze', gameId: SHADOW_FIGHT_GAME_ID, seed: ACT2, en: ['LAST EXIT', 'LEO 7450', 'Leo \u2014 Not yet rescued'], es: ['LEO 7450', 'Leo \u2014 A\u00fan sin rescatar'] }, // LAST EXIT uses the compact menu text (no "trapped inside" line).
    { stub: 'stub-frequency', gameId: DEAD_FREQUENCY_GAME_ID, seed: ACT3, en: ['DEAD FREQUENCY', 'Trapped inside: Sam', 'Sam \u2014 Not yet rescued'], es: ['Atrapado dentro: Sam', 'Sam \u2014 A\u00fan sin rescatar'] },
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
        // The dialog is named by the localized cabinet title; the visible title is the attract banner only.
        expect(menu()?.getAttribute('aria-label')).toBe(cabinetLabel(entry.gameId, language));
        expect(menu()?.querySelector('h1, h2, h3')).toBeNull();
        expect(text).toContain(language === 'es' ? 'Fichas: 2' : 'Tokens: 2');
        expect(screen.getByRole('button', { name: language === 'es' ? 'JUGAR' : 'START' })).toBeTruthy();
        expect(screen.getByRole('button', { name: language === 'es' ? 'SALIR' : 'EXIT' })).toBeTruthy();
      });
    }
  }
});

describe('cabinet menu Start and Back', () => {
  it('Start launches once with the unchanged token rule: nothing is spent on start, because the reducer spends only on a win', () => {
    vi.useFakeTimers();
    seedRun({ ...ACT1, arcadeTokens: 2 });
    render(createElement(App));
    fireEvent.click(screen.getByText('stub-snake'));
    expect(savedTokens()).toBe(2);
    const start = screen.getByRole('button', { name: 'START' });
    fireEvent.click(start);
    fireEvent.click(start);
    expect(menu()).toBeNull();
    // The reducer spends the token only on a win; a loss is free.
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
          if (how === 'button') fireEvent.click(screen.getByRole('button', { name: 'EXIT' }));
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

/** Starts SNAKE.EXE from the menu and plays with no input until the run is lost and the failure screen shows. */
function loseSnakeRun(): void {
  fireEvent.click(screen.getByText('stub-snake'));
  fireEvent.click(screen.getByRole('button', { name: 'START' }));
  act(() => vi.advanceTimersByTime(650));
  expect(screen.getByRole('dialog').getAttribute('aria-label')).toBe('SNAKE.EXE');
  // The custom SNAKE.EXE needs a few seconds to reach the wall, then shows its own "SIGNAL LOST" overlay for a
  // short hold before the failure screen appears. The bound only has to be large enough for both.
  for (let step = 0; step < 200 && !document.querySelector('.arcade-failure'); step += 1) {
    act(() => vi.advanceTimersByTime(140));
  }
  expect(document.querySelector('.arcade-failure')).not.toBeNull();
}

describe('loss and retry flow', () => {
  it('a lost run returns to the menu in retry mode (button), spends nothing and keeps the world input off', () => {
    vi.useFakeTimers();
    seedRun({ ...ACT1, arcadeTokens: 2 });
    render(createElement(App));
    loseSnakeRun();
    expect(savedTokens()).toBe(2);
    fireEvent.click(screen.getByRole('button', { name: 'Continue (retry is free)' }));
    expect(menu()).not.toBeNull();
    // The custom game's cabinet (`.snake-cabinet`) replaced the basic board (`.snake-board`).
    expect(document.querySelector('.snake-cabinet')).toBeNull();
    expect(screen.getByRole('button', { name: 'RETRY' }).getAttribute('aria-current')).toBe('true');
    expect(menu()?.textContent).toContain('Run lost \u2014 retry is free');
    expect(menu()?.textContent).toContain('Tokens: 2');
    expect(savedTokens()).toBe(2);
    expect(world.inputEnabled).toBe(false);
  });

  it('a lost run also reaches the retry menu on its own after the failure screen', () => {
    vi.useFakeTimers();
    seedRun({ ...ACT1, arcadeTokens: 2 });
    render(createElement(App));
    loseSnakeRun();
    expect(menu()).toBeNull();
    act(() => vi.advanceTimersByTime(2700));
    expect(menu()).not.toBeNull();
    expect(screen.getByRole('button', { name: 'RETRY' })).toBeTruthy();
    expect(savedTokens()).toBe(2);
  });

  it('RETRY launches the game once with tokens unchanged, in Spanish too', () => {
    vi.useFakeTimers();
    seedLanguage('es');
    seedRun({ ...ACT1, arcadeTokens: 2 });
    render(createElement(App));
    fireEvent.click(screen.getByText('stub-snake'));
    fireEvent.click(screen.getByRole('button', { name: 'JUGAR' }));
    act(() => vi.advanceTimersByTime(650));
    for (let step = 0; step < 200 && !document.querySelector('.arcade-failure'); step += 1) act(() => vi.advanceTimersByTime(140));
    fireEvent.click(screen.getByRole('button', { name: 'Continuar (reintentar es gratis)' }));
    expect(menu()?.textContent).toContain('Partida perdida \u2014 reintentar es gratis');
    const retry = screen.getByRole('button', { name: 'REINTENTAR' });
    fireEvent.click(retry);
    fireEvent.click(retry);
    expect(menu()).toBeNull();
    expect(savedTokens()).toBe(2);
    act(() => vi.advanceTimersByTime(650));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.getByRole('dialog').getAttribute('aria-label')).toBe('SNAKE.EXE');
    expect(document.querySelector('.snake-cabinet')).not.toBeNull();
    expect(savedTokens()).toBe(2);
  });

  it('EXIT from retry mode returns to the room with tokens unchanged and input restored', () => {
    vi.useFakeTimers();
    seedRun({ ...ACT1, arcadeTokens: 2 });
    render(createElement(App));
    loseSnakeRun();
    fireEvent.click(screen.getByRole('button', { name: 'Continue (retry is free)' }));
    expect(menu()).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'EXIT' }));
    expect(menu()).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(savedTokens()).toBe(2);
    expect(world.inputEnabled).toBe(true);
    // Opening the cabinet again is a normal START menu, not a stale retry menu.
    fireEvent.click(screen.getByText('stub-snake'));
    expect(screen.getByRole('button', { name: 'START' })).toBeTruthy();
    expect(menu()?.textContent).not.toContain('retry is free');
  });

  it('Escape from retry mode also exits with tokens unchanged', () => {
    vi.useFakeTimers();
    seedRun({ ...ACT1, arcadeTokens: 3 });
    render(createElement(App));
    loseSnakeRun();
    fireEvent.click(screen.getByRole('button', { name: 'Continue (retry is free)' }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(menu()).toBeNull();
    expect(savedTokens()).toBe(3);
    expect(world.inputEnabled).toBe(true);
  });

  it('lose, RETRY, then win: ARCADE_WON spends exactly one token', async () => {
    vi.useFakeTimers();
    window.history.replaceState({}, '', '/?dev=1');
    try {
      vi.resetModules();
      const { App: DevApp } = await import('./App');
      await warmLazyWorld(DevApp);
      seedRun({ ...ACT1, arcadeTokens: 2 });
      render(createElement(DevApp));
      loseSnakeRun();
      fireEvent.click(screen.getByRole('button', { name: 'Continue (retry is free)' }));
      expect(screen.getByRole('button', { name: 'RETRY' })).toBeTruthy();
      expect(savedTokens()).toBe(2);
      fireEvent.click(screen.getByRole('button', { name: 'RETRY' }));
      act(() => vi.advanceTimersByTime(650));
      expect(screen.getByRole('dialog').getAttribute('aria-label')).toBe('SNAKE.EXE');
      expect(savedTokens()).toBe(2);
      fireEvent.click(screen.getByRole('button', { name: /Dev/ }));
      fireEvent.click(screen.getByRole('button', { name: /Simulate win/ }));
      expect(savedTokens()).toBe(1);
    } finally {
      window.history.replaceState({}, '', '/');
    }
  });
});
