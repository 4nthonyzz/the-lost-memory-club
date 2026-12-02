// @vitest-environment jsdom
// hud-polish 1.1: transient bottom notices expire after 3.5 s and an ARCADE_WON clears them at once.
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { warmLazyWorld } from './App.testUtils';

// App loads the world lazily; settle it once so every render below shows the world synchronously.
beforeAll(() => warmLazyWorld());
import { FIRST_CLUE_ID, FIRST_TAPE_ID, SAVE_KEY, SECOND_CLUE_ID, SECOND_TAPE_ID, SNAKE_GAME_ID } from './core/contracts';

const NOTICE_MS = 3500;

vi.mock('./world/WorldScene', async () => {
  const { createElement: ce } = await import('react');
  return {
    WorldScene: (props: { onArcadeInspect?: (kind: 'snake' | 'maze' | 'frequency') => void; onInspect: (station: 'vhs' | 'arcade') => void }) =>
      ce(
        'div',
        { className: 'world-wrapper', tabIndex: 0 },
        ce('button', { type: 'button', onClick: () => props.onArcadeInspect?.('maze') }, 'stub-maze'),
        ce('button', { type: 'button', onClick: () => props.onArcadeInspect?.('frequency') }, 'stub-frequency'),
        ce('button', { type: 'button', onClick: () => props.onInspect('vhs') }, 'stub-vhs'),
      ),
  };
});

/** Stand-in for the VHS deck: one button takes the Polaroid, which is what unlocks the cabinet. */
vi.mock('./memories/VhsPlayerBoundary', async () => {
  const { createElement: ce } = await import('react');
  return {
    VhsPlayerBoundary: (props: { tape: { id: string }; onPhotoCaptured?: (tapeId: string, photoId: string) => void }) =>
      ce('button', { type: 'button', onClick: () => props.onPhotoCaptured?.(props.tape.id, `${props.tape.id}-memory`) }, 'stub-capture-photo'),
  };
});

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

/** Tape and clue are stored; only the Polaroid is missing, so taking it wakes SNAKE.EXE. */
const CLUE_ONLY = { collectedTapes: [FIRST_TAPE_ID], discoveredClues: [FIRST_CLUE_ID] };

const toast = () => document.querySelector('.hud-status')?.textContent ?? null;
const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

type AppComponent = typeof import('./App').App;

/** Opens the deck and takes the Polaroid, which raises the "switched on by itself" notice. */
function awakenSnake(app: AppComponent): void {
  render(createElement(app));
  fireEvent.click(screen.getByText('stub-vhs'));
  fireEvent.click(screen.getByRole('button', { name: /INSERT TAPE/ }));
  advance(650);
  fireEvent.click(screen.getByText('stub-capture-photo'));
}

beforeEach(() => {
  vi.useFakeTimers();
  installMemoryStorage();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.history.replaceState({}, '', '/');
});

describe('transient notice expiry', () => {
  it('shows the "switched on by itself" notice, then removes it after 3.5 s', async () => {
    seedRun(CLUE_ONLY);
    const { App } = await import('./App');
    awakenSnake(App);
    expect(toast()).toBe('The SNAKE.EXE cabinet has just switched on by itself.');
    advance(NOTICE_MS - 1);
    expect(toast()).toBe('The SNAKE.EXE cabinet has just switched on by itself.');
    advance(1);
    expect(toast()).toBeNull();
    expect(document.querySelector('.hud-status')).toBeNull();
  });

  it('restarts the timer when the notice is replaced, and never leaves the old detail behind', async () => {
    seedRun({ ...CLUE_ONLY, collectedTapes: [FIRST_TAPE_ID, SECOND_TAPE_ID], discoveredClues: [FIRST_CLUE_ID, SECOND_CLUE_ID] });
    const { App } = await import('./App');
    render(createElement(App));
    fireEvent.click(screen.getByText('stub-maze'));
    const first = toast();
    expect(first).toContain('Leo');
    advance(2000);
    fireEvent.click(screen.getByText('stub-frequency'));
    const second = toast();
    expect(second).not.toBe(first);
    // 3000 ms after the replacement the first timer would long be gone; the second notice is still up.
    advance(3000);
    expect(toast()).toBe(second);
    advance(500);
    expect(toast()).toBeNull();
  });

  it('keeps unrelated persistent UI (the save indicator) after a notice expires', async () => {
    seedRun();
    const { App } = await import('./App');
    render(createElement(App));
    fireEvent.click(screen.getByText('stub-maze'));
    expect(toast()).not.toBeNull();
    advance(NOTICE_MS);
    expect(toast()).toBeNull();
    expect(document.querySelector('.save-indicator')).not.toBeNull();
  });

  it('clears the timer on unmount without throwing', async () => {
    seedRun();
    const { App } = await import('./App');
    const view = render(createElement(App));
    fireEvent.click(screen.getByText('stub-maze'));
    view.unmount();
    expect(() => advance(NOTICE_MS * 2)).not.toThrow();
  });
});

describe('ARCADE_WON clears notices', () => {
  it('removes a visible notice immediately when the dev "Simulate win" dispatches ARCADE_WON', async () => {
    window.history.replaceState({}, '', '/?dev=1');
    vi.resetModules();
    const { App: DevApp } = await import('./App');
    await warmLazyWorld(DevApp);
    seedRun(CLUE_ONLY);
    awakenSnake(DevApp);
    expect(toast()).toContain('switched on by itself');
    fireEvent.click(screen.getByRole('button', { name: /Dev/ }));
    fireEvent.click(screen.getByRole('button', { name: /Simulate win/ }));
    const saved = JSON.parse(window.localStorage.getItem(SAVE_KEY) ?? '{}');
    expect(saved.completedArcades).toContain(SNAKE_GAME_ID);
    // No time has passed: the notice is gone because of the win, not because of the timer.
    expect(toast()).toBeNull();
    expect(document.querySelector('.hud-status')).toBeNull();
  });
});
