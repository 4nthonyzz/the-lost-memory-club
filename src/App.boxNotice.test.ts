// @vitest-environment jsdom
// friend-dialogue 2.1: a one-time notice when the FOR J. box becomes available (canCollectSecretBox goes false -> true).
// The box unlocks when the third arcade is won with three Polaroids, not when ARCHIVE-09 plays.
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { warmLazyWorld } from './App.testUtils';

// App loads the world lazily; settle it once so every render below shows the world synchronously.
beforeAll(() => warmLazyWorld());
import {
  DEAD_FREQUENCY_GAME_ID,
  FIRST_CLUE_ID,
  FIRST_TAPE_ID,
  SAVE_KEY,
  SECOND_CLUE_ID,
  SECOND_TAPE_ID,
  SECRET_BOX_ID,
  SHADOW_FIGHT_GAME_ID,
  SNAKE_GAME_ID,
  THIRD_CLUE_ID,
  THIRD_TAPE_ID,
} from './core/contracts';
import { photoIdForTape } from './core/progression';
import { getFlowStrings } from './ui/flowStrings';
import { PREFERENCES_KEY } from './ui/preferences';

const NOTICE_MS = 3500;
const EN_TEXT = 'A secret box labelled FOR J. has appeared on the counter beside the TV. It leads to a third ending.';
const ES_TEXT = 'Ha aparecido una caja secreta con la etiqueta FOR J. en el mostrador junto al televisor. Lleva a un tercer final.';

vi.mock('./world/WorldScene', async () => {
  const { createElement: ce } = await import('react');
  return {
    WorldScene: (props: { availableWorldBox?: boolean; onWorldPropInteract?: (propId: string) => void }) =>
      ce(
        'div',
        { className: 'world-wrapper', tabIndex: 0, 'data-box': String(props.availableWorldBox === true) },
        ce('button', { type: 'button', onClick: () => props.onWorldPropInteract?.('julian-maya-box') }, 'stub-box'),
      ),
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

const TAPES = [FIRST_TAPE_ID, SECOND_TAPE_ID, THIRD_TAPE_ID];

/** Two cabinets won, the third is ready: winning it makes the box available. */
function seedBeforeThirdWin(overrides: Record<string, unknown> = {}): void {
  window.localStorage.setItem(
    SAVE_KEY,
    JSON.stringify({
      version: 2,
      collectedTapes: TAPES,
      discoveredClues: [FIRST_CLUE_ID, SECOND_CLUE_ID, THIRD_CLUE_ID],
      completedArcades: [SNAKE_GAME_ID, SHADOW_FIGHT_GAME_ID],
      restoredMemories: [],
      capturedPhotos: TAPES.map((id) => photoIdForTape(id)),
      collectedSecrets: [],
      arcadeTokens: 3,
      calendarDate: '31-09-98',
      introCompleted: true,
      endingUnlocked: false,
      chosenEnding: null,
      startedAt: 1_000,
      finishedAt: null,
      ...overrides,
    }),
  );
}

const ALL_WON = { completedArcades: [SNAKE_GAME_ID, SHADOW_FIGHT_GAME_ID, DEAD_FREQUENCY_GAME_ID] };

const toast = () => document.querySelector('.hud-status')?.textContent ?? null;
const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const boxVisible = () => document.querySelector('.world-wrapper')?.getAttribute('data-box');

async function renderDevApp() {
  window.history.replaceState({}, '', '/?dev=1');
  vi.resetModules();
  const { App } = await import('./App');
  await warmLazyWorld(App);
  render(createElement(App));
}

/** Wins the next open cabinet through the dev panel, which calls the same winArcade the cabinet does. */
function simulateWin() {
  fireEvent.click(screen.getByRole('button', { name: /Dev/ }));
  fireEvent.click(screen.getByRole('button', { name: /Simulate win|Simular victoria/ }));
}

function closeMemoryCard() {
  fireEvent.keyDown(window, { key: 'Escape' });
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

describe('FOR J. box notice', () => {
  it('has exact EN and ES text', () => {
    expect(getFlowStrings('en').world.boxAppeared).toBe(EN_TEXT);
    expect(getFlowStrings('es').world.boxAppeared).toBe(ES_TEXT);
  });

  it('appears once, after the memory card closes, when the third cabinet win makes the box available', async () => {
    seedBeforeThirdWin();
    await renderDevApp();
    expect(boxVisible()).toBe('false');
    simulateWin();
    expect(boxVisible()).toBe('true');
    // The memory card covers the room, so the notice waits instead of expiring behind the dimmed modal.
    expect(document.querySelector('.modal-backdrop')).not.toBeNull();
    expect(toast()).toBeNull();
    advance(NOTICE_MS * 2);
    expect(toast()).toBeNull();
    closeMemoryCard();
    expect(toast()).toBe(EN_TEXT);
    // It is not raised again on later renders.
    advance(NOTICE_MS - 1);
    expect(toast()).toBe(EN_TEXT);
    advance(1);
    expect(toast()).toBeNull();
    advance(NOTICE_MS * 2);
    expect(toast()).toBeNull();
  });

  it('shows the Spanish text when the language is Spanish', async () => {
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ version: 1, language: 'es', languageExplicit: true, reducedDistortion: false, muted: false }));
    seedBeforeThirdWin();
    await renderDevApp();
    simulateWin();
    closeMemoryCard();
    expect(toast()).toBe(ES_TEXT);
  });

  it('is not shown when a save with the box already available is loaded', async () => {
    seedBeforeThirdWin(ALL_WON);
    await renderDevApp();
    expect(boxVisible()).toBe('true');
    expect(toast()).toBeNull();
    advance(NOTICE_MS * 2);
    expect(toast()).toBeNull();
  });

  it('is not shown again after the box is collected', async () => {
    seedBeforeThirdWin(ALL_WON);
    await renderDevApp();
    fireEvent.click(screen.getByText('stub-box'));
    expect(boxVisible()).toBe('false');
    expect(toast()).toBe('The box marked FOR J. is in your hands. Do not open it yet.');
    advance(NOTICE_MS);
    expect(toast()).toBeNull();
    advance(NOTICE_MS * 2);
    expect(toast()).toBeNull();
    expect(JSON.parse(window.localStorage.getItem(SAVE_KEY) ?? '{}').collectedSecrets).toEqual([SECRET_BOX_ID]);
  });
});
