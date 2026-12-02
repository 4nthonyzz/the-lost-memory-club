// @vitest-environment jsdom
// Custom SNAKE.EXE inside the real App: the cabinet menu, ArcadeCabinets, the adapter and its terminal bridge, the
// reducer and the save are all real. Only the leaf SnakeView (canvas engine) is replaced by a stub with three buttons
// that raise the engine events (win, finale complete, loss), so every lifecycle case is deterministic.
// The genuine ten-fragment victory is covered by the engine and controller tests in src/arcade/games/snake.
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { warmLazyWorld } from './App.testUtils';

beforeAll(() => warmLazyWorld());

import { FIRST_CLUE_ID, FIRST_TAPE_ID, SAVE_KEY, SNAKE_GAME_ID } from './core/contracts';
import { SNAKE_DEFEAT_HOLD_MS } from './arcade';
import { PREFERENCES_KEY } from './ui/preferences';
import { FAILURE_SCREEN_MS } from './ui/ArcadeCabinets';

vi.mock('./world/WorldScene', async () => {
  const { createElement: ce } = await import('react');
  return {
    WorldScene: (props: { onArcadeInspect?: (kind: 'snake' | 'maze' | 'frequency') => void }) =>
      ce(
        'div',
        { className: 'world-wrapper', tabIndex: 0 },
        ce('button', { type: 'button', onClick: () => props.onArcadeInspect?.('snake') }, 'stub-snake'),
      ),
  };
});

const stubViews = vi.hoisted(() => ({ props: [] as unknown[] }));

vi.mock('./arcade/games/snake/SnakeView', async () => {
  const { createElement: ce } = await import('react');
  interface StubProps {
    language?: string;
    autoStart?: boolean;
    onWin: (score: number) => void;
    onLost?: () => void;
    onFinaleComplete?: () => void;
  }
  return {
    SnakeView: (props: StubProps) => {
      stubViews.props.push(props);
      return ce(
        'div',
        {
          tabIndex: 0,
          'data-testid': 'snake-view',
          'data-language': props.language,
          'data-autostart': String(props.autoStart),
          // The real view focuses its container on start, which is what keeps Escape inside the cabinet.
          ref: (element: HTMLDivElement | null) => element?.focus(),
        },
        ce('button', { type: 'button', onClick: () => props.onWin(100) }, 'engine-win'),
        ce('button', { type: 'button', onClick: () => props.onFinaleComplete?.() }, 'finale-complete'),
        ce('button', { type: 'button', onClick: () => props.onLost?.() }, 'engine-lose'),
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

function seedAct1(arcadeTokens = 3): void {
  window.localStorage.setItem(
    SAVE_KEY,
    JSON.stringify({
      version: 2,
      collectedTapes: [FIRST_TAPE_ID],
      discoveredClues: [FIRST_CLUE_ID],
      completedArcades: [],
      restoredMemories: [],
      capturedPhotos: [`${FIRST_TAPE_ID}:${FIRST_TAPE_ID}-memory`],
      collectedSecrets: [],
      arcadeTokens,
      calendarDate: '17-08-97',
      introCompleted: true,
      endingUnlocked: false,
      chosenEnding: null,
      startedAt: 1_000,
      finishedAt: null,
    }),
  );
}

function seedLanguage(language: 'en' | 'es'): void {
  window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ version: 1, language, languageExplicit: true, reducedDistortion: false, muted: true }));
}

const saved = () => JSON.parse(window.localStorage.getItem(SAVE_KEY) ?? '{}') as {
  completedArcades: string[];
  arcadeTokens: number;
  arcadeFailures: Record<string, number>;
};
const memoryCard = () => screen.queryByText('[ RECOVERED MEMORY // 31-09-98 ]');

/** E on the cabinet, START, and the coin cut: the custom game is on screen. */
function openSnake(): void {
  fireEvent.click(screen.getByText('stub-snake'));
  fireEvent.click(screen.getByRole('button', { name: /^(START|JUGAR)$/ }));
  act(() => vi.advanceTimersByTime(650));
  expect(screen.getByRole('dialog').getAttribute('aria-label')).toBe('SNAKE.EXE');
  expect(screen.getByTestId('snake-view')).toBeTruthy();
}

const press = (label: string) => fireEvent.click(screen.getByText(label));
const escape = () => fireEvent.keyDown(document.activeElement!, { key: 'Escape' });

beforeEach(() => {
  installMemoryStorage();
  stubViews.props.length = 0;
  vi.useFakeTimers();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the custom SNAKE.EXE inside the application', () => {
  it('starts the run itself after the cabinet menu START, with no second menu, in the preferred language', () => {
    seedLanguage('es');
    seedAct1();
    render(createElement(App));
    fireEvent.click(screen.getByText('stub-snake'));
    fireEvent.click(screen.getByRole('button', { name: 'JUGAR' }));
    act(() => vi.advanceTimersByTime(650));
    const view = screen.getByTestId('snake-view');
    expect(view.getAttribute('data-autostart')).toBe('true');
    expect(view.getAttribute('data-language')).toBe('es');
    expect(document.querySelector('.cabinet-menu')).toBeNull();
    expect(saved().arcadeTokens).toBe(3);
  });
});

describe('victory through the real application', () => {
  it('reports nothing when the engine wins; the finale completion rescues Maya, spends one token and opens the memory card', () => {
    seedAct1();
    render(createElement(App));
    openSnake();
    press('engine-win');
    expect(saved().completedArcades).toEqual([]);
    expect(saved().arcadeTokens).toBe(3);
    expect(memoryCard()).toBeNull();
    expect(screen.getByTestId('snake-view')).toBeTruthy();

    press('finale-complete');
    expect(saved().completedArcades).toEqual([SNAKE_GAME_ID]);
    expect(saved().arcadeTokens).toBe(2);
    expect(memoryCard()).not.toBeNull();
    expect(screen.queryByTestId('snake-view')).toBeNull();
  });

  it('reports exactly once even if the finale signal and the engine win repeat', () => {
    seedAct1();
    render(createElement(App));
    openSnake();
    press('engine-win');
    press('finale-complete');
    expect(saved().arcadeTokens).toBe(2);
    expect(saved().completedArcades).toEqual([SNAKE_GAME_ID]);
    act(() => vi.advanceTimersByTime(20_000));
    expect(saved().arcadeTokens).toBe(2);
    expect(saved().completedArcades).toEqual([SNAKE_GAME_ID]);
  });

  it('Escape during the finale of a won run delivers the victory once and shows the memory card instead of losing it', () => {
    seedAct1();
    render(createElement(App));
    openSnake();
    press('engine-win');
    escape();
    expect(saved().completedArcades).toEqual([SNAKE_GAME_ID]);
    expect(saved().arcadeTokens).toBe(2);
    expect(memoryCard()).not.toBeNull();
    // A second Escape closes the memory card without delivering anything again.
    escape();
    expect(saved().arcadeTokens).toBe(2);
    expect(saved().completedArcades).toEqual([SNAKE_GAME_ID]);
  });

  it('the Back button during the finale of a won run delivers the victory once', () => {
    seedAct1();
    render(createElement(App));
    openSnake();
    press('engine-win');
    fireEvent.click(screen.getByRole('button', { name: 'Back to the cabinets' }));
    expect(saved().completedArcades).toEqual([SNAKE_GAME_ID]);
    expect(saved().arcadeTokens).toBe(2);
    expect(memoryCard()).not.toBeNull();
  });

  it('closing the dialog by clicking outside it during the finale still delivers the victory once, never later', () => {
    seedAct1();
    render(createElement(App));
    openSnake();
    press('engine-win');
    fireEvent.mouseDown(document.querySelector('.modal-backdrop')!);
    expect(saved().completedArcades).toEqual([SNAKE_GAME_ID]);
    expect(saved().arcadeTokens).toBe(2);
    act(() => vi.advanceTimersByTime(20_000));
    expect(saved().arcadeTokens).toBe(2);
  });

  it('Escape before any result closes the game and records nothing', () => {
    seedAct1();
    render(createElement(App));
    openSnake();
    escape();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(saved().completedArcades).toEqual([]);
    expect(saved().arcadeTokens).toBe(3);
    expect(saved().arcadeFailures).toEqual({});
    act(() => vi.advanceTimersByTime(20_000));
    expect(saved().arcadeTokens).toBe(3);
    expect(saved().completedArcades).toEqual([]);
  });
});

describe('defeat and retry through the real application', () => {
  it('shows the custom defeat first, then records one free failure, then offers the retry menu', () => {
    seedAct1();
    render(createElement(App));
    openSnake();
    press('engine-lose');
    expect(document.querySelector('.arcade-failure')).toBeNull();
    expect(saved().arcadeFailures).toEqual({});
    act(() => vi.advanceTimersByTime(SNAKE_DEFEAT_HOLD_MS));
    expect(document.querySelector('.arcade-failure')).not.toBeNull();
    expect(saved().arcadeFailures).toEqual({ [SNAKE_GAME_ID]: 1 });
    expect(saved().arcadeTokens).toBe(3);
    expect(saved().completedArcades).toEqual([]);

    act(() => vi.advanceTimersByTime(FAILURE_SCREEN_MS));
    expect(screen.getByRole('button', { name: 'RETRY' })).toBeTruthy();
    expect(saved().arcadeFailures).toEqual({ [SNAKE_GAME_ID]: 1 });
  });

  it('RETRY starts a fresh isolated session: the previous run cannot report into it', () => {
    seedAct1();
    render(createElement(App));
    openSnake();
    const firstRun = stubViews.props.at(-1) as { onWin: (s: number) => void; onFinaleComplete?: () => void; onLost?: () => void };
    press('engine-lose');
    // Two separate steps: the failure screen must render before its own continue timer exists.
    act(() => vi.advanceTimersByTime(SNAKE_DEFEAT_HOLD_MS));
    act(() => vi.advanceTimersByTime(FAILURE_SCREEN_MS));
    fireEvent.click(screen.getByRole('button', { name: 'RETRY' }));
    act(() => vi.advanceTimersByTime(650));
    expect(screen.getByTestId('snake-view')).toBeTruthy();

    // The old run is gone; whatever it still emits changes nothing.
    act(() => {
      firstRun.onWin(100);
      firstRun.onFinaleComplete?.();
      firstRun.onLost?.();
      vi.advanceTimersByTime(SNAKE_DEFEAT_HOLD_MS * 3);
    });
    expect(saved().completedArcades).toEqual([]);
    expect(saved().arcadeTokens).toBe(3);
    expect(saved().arcadeFailures).toEqual({ [SNAKE_GAME_ID]: 1 });
    expect(screen.getByTestId('snake-view')).toBeTruthy();
  });

  it('Escape during the defeat presentation closes the game and records no failure', () => {
    seedAct1();
    render(createElement(App));
    openSnake();
    press('engine-lose');
    escape();
    expect(screen.queryByRole('dialog')).toBeNull();
    act(() => vi.advanceTimersByTime(SNAKE_DEFEAT_HOLD_MS * 4));
    expect(saved().arcadeFailures).toEqual({});
    expect(saved().arcadeTokens).toBe(3);
    expect(document.querySelector('.arcade-failure')).toBeNull();
  });

  it('a lost run followed by a won retry spends exactly one token', () => {
    seedAct1();
    render(createElement(App));
    openSnake();
    press('engine-lose');
    act(() => vi.advanceTimersByTime(SNAKE_DEFEAT_HOLD_MS));
    act(() => vi.advanceTimersByTime(FAILURE_SCREEN_MS));
    fireEvent.click(screen.getByRole('button', { name: 'RETRY' }));
    act(() => vi.advanceTimersByTime(650));
    press('engine-win');
    press('finale-complete');
    expect(saved().arcadeTokens).toBe(2);
    expect(saved().completedArcades).toEqual([SNAKE_GAME_ID]);
    expect(saved().arcadeFailures).toEqual({ [SNAKE_GAME_ID]: 1 });
  });
});
