// @vitest-environment jsdom
// player-guidance 3.4 to 3.9: onboarding notices (intro closed, tape picked up, tape closed without its Polaroid,
// FOR J. box). Every notice uses the existing 3.5 s mechanism and never shows behind an overlay.
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIRST_CLUE_ID, FIRST_TAPE_ID, MEMORY_ID, SAVE_KEY, SECOND_CLUE_ID, SECOND_TAPE_ID, SHADOW_FIGHT_GAME_ID, SNAKE_GAME_ID, THIRD_CLUE_ID, THIRD_TAPE_ID, DEAD_FREQUENCY_GAME_ID } from './core/contracts';
import { getFlowStrings } from './ui/flowStrings';
import { PREFERENCES_KEY } from './ui/preferences';

const NOTICE_MS = 3500;
const INTRO_EN = 'Look left: Tape 01 glows on the shelf [F]. The TV & VCR is straight ahead [E].';
const INTRO_ES = 'Mira a la izquierda: la Cinta 01 brilla en el estante [F]. El televisor y el VCR est\u00e1n justo delante [E].';
const EJECT_EN = 'Tape ejected without its Polaroid. Re-insert it in the VCR [E] and press [SPACE] when the anomaly glitch appears.';
const EJECT_ES = 'Cinta expulsada sin su Polaroid. Vuelve a insertarla en el VCR [E] y pulsa [ESPACIO] cuando aparezca el fallo de anomal\u00eda.';
const PICKUP_EN = '+ Tape 01 picked up \u2014 Take it to the TV & VCR: [E] / [F] Use TV & VCR';

vi.mock('./world/WorldScene', async () => {
  const { createElement: ce } = await import('react');
  return {
    WorldScene: (props: { onInspect: (station: 'vhs' | 'arcade') => void; onWorldPropInteract?: (id: string) => void }) =>
      ce(
        'div',
        { className: 'world-wrapper', tabIndex: 0 },
        ce('button', { type: 'button', onClick: () => props.onInspect('vhs') }, 'stub-vhs'),
        ce('button', { type: 'button', onClick: () => props.onWorldPropInteract?.('tape-001') }, 'stub-tape-001'),
      ),
  };
});

/** Stand-in for the deck: a Polaroid button and a Close button (the player's eject/close). */
vi.mock('./memories/VhsPlayerBoundary', async () => {
  const { createElement: ce } = await import('react');
  return {
    VhsPlayerBoundary: (props: { tape: { id: string }; onPhotoCaptured?: (tapeId: string, photoId: string) => void; onClose: () => void }) =>
      ce(
        'div',
        null,
        ce('button', { type: 'button', onClick: () => props.onPhotoCaptured?.(props.tape.id, `${props.tape.id}-memory`) }, 'stub-capture-photo'),
        ce('button', { type: 'button', onClick: () => props.onClose() }, 'stub-close-deck'),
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

const seedLanguage = (language: 'en' | 'es') =>
  window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ version: 1, language, languageExplicit: true, reducedDistortion: false, muted: false }));

const toast = () => document.querySelector('.hud-status')?.textContent ?? null;
const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const modalOpen = () => document.querySelector('.modal-backdrop') !== null;

async function renderApp() {
  vi.resetModules();
  const { App } = await import('./App');
  render(createElement(App));
}

/** From a fresh save: PLAY, then Skip closes the opening and starts gameplay. */
function playAndSkipIntro() {
  fireEvent.click(screen.getByRole('button', { name: /PLAY|JUGAR/ }));
  fireEvent.click(screen.getByRole('button', { name: /Skip|Saltar/ }));
}

/** Opens the deck, inserts the first tape and lets the VCR zoom finish, so the deck stub is mounted. */
function openDeck() {
  fireEvent.click(screen.getByText('stub-vhs'));
  const inserts = Array.from(document.querySelectorAll<HTMLButtonElement>('.deck-vhs-card__insert'));
  fireEvent.click(inserts[inserts.length - 1]!);
  advance(650);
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

describe('notice (a): intro closed', () => {
  it('shows once right after the intro closes on a fresh run, then auto-dismisses at 3.5 s', async () => {
    seedRun({ introCompleted: false });
    await renderApp();
    expect(toast()).toBeNull();
    playAndSkipIntro();
    expect(modalOpen()).toBe(false);
    expect(toast()).toBe(INTRO_EN);
    advance(NOTICE_MS - 1);
    expect(toast()).toBe(INTRO_EN);
    advance(1);
    expect(toast()).toBeNull();
    advance(NOTICE_MS * 3);
    expect(toast()).toBeNull();
  });

  it('shows the Spanish text in Spanish', async () => {
    seedLanguage('es');
    seedRun({ introCompleted: false });
    await renderApp();
    playAndSkipIntro();
    expect(toast()).toBe(INTRO_ES);
  });

  it('is not shown when a mid-game save is loaded', async () => {
    seedRun({ collectedTapes: [FIRST_TAPE_ID] });
    await renderApp();
    expect(toast()).toBeNull();
    advance(NOTICE_MS * 2);
    expect(toast()).toBeNull();
  });

  it('is not shown when a fresh-run save with the intro already completed is reloaded (decision: in-session intro only)', async () => {
    seedRun();
    await renderApp();
    advance(NOTICE_MS * 2);
    expect(toast()).toBeNull();
  });

  it('waits for the opening itself: nothing is shown while the intro is running', async () => {
    seedRun({ introCompleted: false });
    await renderApp();
    fireEvent.click(screen.getByRole('button', { name: /PLAY|JUGAR/ }));
    expect(toast()).toBeNull();
  });
});

describe('notice (b): tape picked up', () => {
  it('shows the single merged TV/VCR pickup notice (no second message) and auto-dismisses at 3.5 s', async () => {
    seedRun();
    await renderApp();
    fireEvent.click(screen.getByText('stub-tape-001'));
    expect(toast()).toBe(PICKUP_EN);
    expect(document.querySelectorAll('.hud-status')).toHaveLength(1);
    expect(getFlowStrings('en').world.tapePickup[FIRST_TAPE_ID]).toBe(PICKUP_EN);
    advance(NOTICE_MS - 1);
    expect(toast()).toBe(PICKUP_EN);
    advance(1);
    expect(toast()).toBeNull();
    advance(NOTICE_MS * 2);
    expect(toast()).toBeNull();
  });
});

describe('notice (c): tape closed without its Polaroid', () => {
  it('waits for the VCR zoom to finish, then shows once and auto-dismisses at 3.5 s', async () => {
    seedRun({ collectedTapes: [FIRST_TAPE_ID], discoveredClues: [FIRST_CLUE_ID] });
    await renderApp();
    openDeck();
    fireEvent.click(screen.getByText('stub-close-deck'));
    // The VCR zoom-out still covers the room: the notice is held, not shown behind it.
    expect(toast()).toBeNull();
    advance(749);
    expect(toast()).toBeNull();
    advance(1);
    expect(toast()).toBe(EJECT_EN);
    advance(NOTICE_MS - 1);
    expect(toast()).toBe(EJECT_EN);
    advance(1);
    expect(toast()).toBeNull();
    advance(NOTICE_MS * 2);
    expect(toast()).toBeNull();
  });

  it('shows the Spanish text in Spanish', async () => {
    seedLanguage('es');
    seedRun({ collectedTapes: [FIRST_TAPE_ID], discoveredClues: [FIRST_CLUE_ID] });
    await renderApp();
    openDeck();
    fireEvent.click(screen.getByText('stub-close-deck'));
    advance(750);
    expect(toast()).toBe(EJECT_ES);
  });

  it('is not shown when the Polaroid was captured', async () => {
    seedRun({ collectedTapes: [FIRST_TAPE_ID], discoveredClues: [FIRST_CLUE_ID] });
    await renderApp();
    openDeck();
    fireEvent.click(screen.getByText('stub-capture-photo'));
    fireEvent.click(screen.getByText('stub-close-deck'));
    advance(750);
    expect(toast()).not.toBe(EJECT_EN);
    advance(NOTICE_MS * 2);
    expect(toast()).toBeNull();
  });

  it('is not shown when the Polaroid was captured in an earlier session (saved)', async () => {
    seedRun({ collectedTapes: [FIRST_TAPE_ID], discoveredClues: [FIRST_CLUE_ID], capturedPhotos: [`${FIRST_TAPE_ID}:${FIRST_TAPE_ID}-memory`] });
    await renderApp();
    openDeck();
    fireEvent.click(screen.getByText('stub-close-deck'));
    advance(750);
    expect(toast()).toBeNull();
  });

  it('is not shown for the Archive tape, which has no Polaroid', async () => {
    seedRun({
      collectedTapes: [FIRST_TAPE_ID, SECOND_TAPE_ID, THIRD_TAPE_ID],
      discoveredClues: [FIRST_CLUE_ID, SECOND_CLUE_ID, THIRD_CLUE_ID],
      completedArcades: [SNAKE_GAME_ID, SHADOW_FIGHT_GAME_ID, DEAD_FREQUENCY_GAME_ID],
      capturedPhotos: [FIRST_TAPE_ID, SECOND_TAPE_ID, THIRD_TAPE_ID].map((id) => `${id}:${id}-memory`),
      restoredMemories: [],
    });
    await renderApp();
    openDeck(); // the last card on the shelf is ARCHIVE-09
    fireEvent.click(screen.getByText('stub-close-deck'));
    advance(750);
    // The ending screen opens next. Closing it returns to the room, which is when a queued notice would show.
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(modalOpen()).toBe(false);
    expect(toast()).not.toBe(EJECT_EN);
    expect(MEMORY_ID).toBe('archive-09');
  });
});
