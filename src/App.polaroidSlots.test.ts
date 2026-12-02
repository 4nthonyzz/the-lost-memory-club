// @vitest-environment jsdom
// friend-art-upgrade task 5: App derives polaroidSlots from state (rescued = completedArcades, developed = captured photo only).
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { warmLazyWorld } from './App.testUtils';

// App loads the world lazily; settle it once so every render below shows the world synchronously.
beforeAll(() => warmLazyWorld());
import {
  DEAD_FREQUENCY_GAME_ID,
  FIRST_CLUE_ID,
  FIRST_TAPE_ID,
  MEMORY_ID,
  SAVE_KEY,
  SECOND_CLUE_ID,
  SECOND_TAPE_ID,
  SECRET_BOX_ID,
  SHADOW_FIGHT_GAME_ID,
  SNAKE_GAME_ID,
  THIRD_CLUE_ID,
  THIRD_TAPE_ID,
  type GameState,
} from './core/contracts';
import { photoIdForTape } from './core/progression';

/**
 * Real saves cannot reach the member card with a partly finished run (an ending needs all three arcades), so the
 * mixed-state case supplies the state through `loadGameState`, like App.rescueStatus.test.ts. The reducer stays real.
 */
const seeded = vi.hoisted(() => ({ state: null as GameState | null }));

vi.mock('./core/gameReducer', async () => {
  const actual = await vi.importActual<typeof import('./core/gameReducer')>('./core/gameReducer');
  return { ...actual, loadGameState: () => seeded.state ?? actual.loadGameState() };
});

vi.mock('./world/WorldScene', async () => {
  const { createElement: ce } = await import('react');
  return { WorldScene: () => ce('div', { className: 'world-wrapper', tabIndex: 0 }) };
});

import { App } from './App';
import { createInitialState } from './core/gameReducer';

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

function slotStates(): string[] {
  return Array.from(document.querySelectorAll('.member-card__polaroid')).map((slot) => slot.getAttribute('data-slot-state') ?? '');
}

function openMemberCard(): void {
  fireEvent.click(screen.getByRole('button', { name: /Member card/ }));
  expect(screen.getByRole('dialog', { name: 'Member card' })).toBeTruthy();
}

beforeEach(() => {
  installMemoryStorage();
  seeded.state = null;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  seeded.state = null;
  vi.restoreAllMocks();
});

describe('App computes polaroidSlots from state', () => {
  it('marks a won cabinet rescued, a photo-only tape developed and an untouched tape empty', () => {
    seeded.state = {
      ...createInitialState(),
      introCompleted: true,
      startedAt: 1_000,
      finishedAt: 91_000,
      chosenEnding: 'bittersweet-dawn',
      collectedTapes: [FIRST_TAPE_ID, SECOND_TAPE_ID],
      discoveredClues: [FIRST_CLUE_ID, SECOND_CLUE_ID],
      capturedPhotos: [photoIdForTape(FIRST_TAPE_ID), photoIdForTape(SECOND_TAPE_ID)],
      completedArcades: [SNAKE_GAME_ID],
    };
    render(createElement(App));
    openMemberCard();
    expect(slotStates()).toEqual(['rescued', 'developed', 'empty']);
    const slots = document.querySelectorAll('.member-card__polaroid');
    expect(slots[0]!.querySelector('.member-card__caption')?.textContent).toBe('Maya \u00b7 Rescued');
    expect(slots[1]!.querySelector('svg')?.classList.contains('friend-portrait--silhouette')).toBe(true);
    expect(slots[2]!.querySelector('svg')).toBeNull();
    // The counter still follows captured photos (2/3) and won cabinets (1/3).
    expect(document.querySelector('.member-card__stats')?.textContent).toContain('2/3');
    expect(document.querySelector('.member-card__stats')?.textContent).toContain('1/3');
  });

  it('puts the photo of a later tape on its own slot, not on the first free one', () => {
    seeded.state = {
      ...createInitialState(),
      introCompleted: true,
      startedAt: 1_000,
      finishedAt: 91_000,
      chosenEnding: 'bittersweet-dawn',
      collectedTapes: [FIRST_TAPE_ID, THIRD_TAPE_ID],
      discoveredClues: [FIRST_CLUE_ID, THIRD_CLUE_ID],
      capturedPhotos: [photoIdForTape(THIRD_TAPE_ID)],
      completedArcades: [],
    };
    render(createElement(App));
    openMemberCard();
    expect(slotStates()).toEqual(['empty', 'empty', 'developed']);
  });

  it('shows all three portraits for a finished saved run loaded through the real reducer', () => {
    const tapes = [FIRST_TAPE_ID, SECOND_TAPE_ID, THIRD_TAPE_ID];
    window.localStorage.setItem(
      SAVE_KEY,
      JSON.stringify({
        version: 2,
        collectedTapes: tapes,
        discoveredClues: [FIRST_CLUE_ID, SECOND_CLUE_ID, THIRD_CLUE_ID],
        completedArcades: [SNAKE_GAME_ID, SHADOW_FIGHT_GAME_ID, DEAD_FREQUENCY_GAME_ID],
        restoredMemories: [MEMORY_ID],
        capturedPhotos: tapes.map((tapeId) => photoIdForTape(tapeId)),
        collectedSecrets: [SECRET_BOX_ID],
        arcadeTokens: 3,
        calendarDate: '31-09-98',
        introCompleted: true,
        chosenEnding: 'archivists-truth',
        startedAt: 1_000,
        finishedAt: 91_000,
      }),
    );
    render(createElement(App));
    openMemberCard();
    expect(slotStates()).toEqual(['rescued', 'rescued', 'rescued']);
    expect(document.querySelectorAll('.member-card svg')).toHaveLength(3);
  });
});
