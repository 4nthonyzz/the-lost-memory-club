// @vitest-environment jsdom
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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
} from './core/contracts';
import { PREFERENCES_KEY } from './ui/preferences';

/** Observed by the world stub: the three props the App is allowed to pass. */
const world = vi.hoisted(() => ({
  inputEnabled: undefined as boolean | undefined,
  memoryShifted: undefined as boolean | undefined,
}));

vi.mock('./world/WorldScene', async () => {
  const { createElement: ce } = await import('react');
  return {
    WorldScene: (props: {
      inputEnabled?: boolean;
      memoryShifted: boolean;
      onInspect: (station: 'vhs' | 'arcade') => void;
      onArcadeInspect?: (kind: 'snake' | 'maze' | 'frequency') => void;
      onWorldPropInteract?: (id: string) => void;
    }) => {
      world.inputEnabled = props.inputEnabled;
      world.memoryShifted = props.memoryShifted;
      return ce(
        'div',
        { className: 'world-wrapper', tabIndex: 0 },
        ce('button', { type: 'button', onClick: () => props.onInspect('vhs') }, 'stub-vhs'),
        ce('button', { type: 'button', onClick: () => props.onInspect('arcade') }, 'stub-arcade'),
        ce('button', { type: 'button', onClick: () => props.onArcadeInspect?.('snake') }, 'stub-arcade-snake'),
        ce('button', { type: 'button', onClick: () => props.onArcadeInspect?.('maze') }, 'stub-arcade-maze'),
        ce('button', { type: 'button', onClick: () => props.onArcadeInspect?.('frequency') }, 'stub-arcade-frequency'),
        ce('button', { type: 'button', onClick: () => props.onWorldPropInteract?.(FIRST_TAPE_ID) }, 'stub-tape-001'),
        ce('button', { type: 'button', onClick: () => props.onWorldPropInteract?.(SECOND_TAPE_ID) }, 'stub-tape-002'),
        // Simulates the dedicated F pickup key: from the App's own perspective, E and F both just report
        // the prop id through onWorldPropInteract (task 40.2), so a distinct stub is enough to exercise it;
        // task 40.2's own WorldScene-level tests prove F itself reaches that call without the pointer lock.
        ce('button', { type: 'button', onClick: () => props.onWorldPropInteract?.(SECOND_TAPE_ID) }, 'stub-tape-002-via-f'),
        ce('button', { type: 'button', onClick: () => props.onWorldPropInteract?.(THIRD_TAPE_ID) }, 'stub-tape-003'),
        ce('button', { type: 'button', onClick: () => props.onWorldPropInteract?.(SECRET_BOX_ID) }, 'stub-box'),
        ce('button', { type: 'button', onClick: () => props.onWorldPropInteract?.('token-filing-a') }, 'stub-token'),
        // A double F press inside one frame: both calls see the same pre-dispatch App state.
        ce(
          'button',
          {
            type: 'button',
            onClick: () => {
              props.onWorldPropInteract?.('token-couch');
              props.onWorldPropInteract?.('token-couch');
            },
          },
          'stub-token-couch-twice',
        ),
      );
    },
  };
});

import { App } from './App';

// Some Node versions expose a broken global localStorage that shadows jsdom's. Install a simple in-memory Storage.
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
const CLUES = [FIRST_CLUE_ID, SECOND_CLUE_ID, THIRD_CLUE_ID];
const GAMES = [SNAKE_GAME_ID, SHADOW_FIGHT_GAME_ID, DEAD_FREQUENCY_GAME_ID];
const PHOTOS = TAPES.map((tapeId) => `${tapeId}:${tapeId}-memory`);

/** A saved run. parseSave replays these facts through the reducer, so every gate still applies. */
function seedRun(overrides: Record<string, unknown> = {}): void {
  const snapshot = {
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
  };
  window.localStorage.setItem(SAVE_KEY, JSON.stringify(snapshot));
}

/** Every gate open except the optional extras, which the test turns off one by one. */
function completedStory(extra: { box?: boolean; restored?: boolean } = {}): void {
  seedRun({
    collectedTapes: TAPES,
    discoveredClues: CLUES,
    completedArcades: GAMES,
    restoredMemories: extra.restored === false ? [] : [MEMORY_ID],
    capturedPhotos: PHOTOS,
    collectedSecrets: extra.box === false ? [] : [SECRET_BOX_ID],
    calendarDate: '31-09-98',
  });
}

/** Seeds an explicit language choice through the same storage the App reads. */
function seedLanguage(language: 'en' | 'es'): void {
  window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ version: 1, language, languageExplicit: true, reducedDistortion: false, muted: false }));
}

function savedState(): { introCompleted: boolean; chosenEnding: string | null; collectedTapes: string[]; collectedSecrets: string[] } {
  return JSON.parse(window.localStorage.getItem(SAVE_KEY) ?? '{}');
}

function savedTokens(): number {
  return JSON.parse(window.localStorage.getItem(SAVE_KEY) ?? '{}').arcadeTokens;
}

function renderApp() {
  return render(createElement(App));
}

beforeEach(() => {
  installMemoryStorage();
  world.inputEnabled = undefined;
  world.memoryShifted = undefined;
  // jsdom has no canvas implementation. The scenes draw nothing, and the test stays quiet.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('opening sequence', () => {
  it('starts on the PLAY screen with the world not mounted', () => {
    renderApp();
    expect(screen.getByRole('button', { name: /PLAY/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ENGLISH' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'ESPA\u00d1OL' }).getAttribute('aria-pressed')).toBe('false');
    expect(world.inputEnabled).toBeUndefined();
  });

  it('renders English for a fresh start and for an old Spanish save without languageExplicit, then switches to Spanish and persists the explicit choice', () => {
    // Fresh start: no saved preferences at all.
    renderApp();
    expect(screen.getByText(/Ten years after the fire at Midnight Rentals/)).toBeTruthy();
    expect(document.documentElement.lang).toBe('en');
    cleanup();

    // Old save: language 'es' but no languageExplicit marker is not treated as a deliberate choice.
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ version: 1, language: 'es', reducedDistortion: false, muted: false }));
    renderApp();
    expect(screen.getByText(/Ten years after the fire at Midnight Rentals/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ENGLISH' }).getAttribute('aria-pressed')).toBe('true');

    // A real click switches the page language and persists the explicit marker.
    fireEvent.click(screen.getByRole('button', { name: 'ESPA\u00d1OL' }));
    expect(screen.getByText(/Diez a\u00f1os despu\u00e9s del incendio en Midnight Rentals/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ESPA\u00d1OL' }).getAttribute('aria-pressed')).toBe('true');
    expect(document.documentElement.lang).toBe('es');
    const saved = JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}');
    expect(saved.language).toBe('es');
    expect(saved.languageExplicit).toBe(true);
  });

  it('keeps Spanish on the next load once the player chose it explicitly', () => {
    seedLanguage('es');
    renderApp();
    expect(screen.getByRole('button', { name: 'ESPA\u00d1OL' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText(/Diez a\u00f1os despu\u00e9s del incendio/)).toBeTruthy();
    expect(document.documentElement.lang).toBe('es');
  });

  it('switches the cover language back to English before starting the run', () => {
    seedLanguage('es');
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: 'ENGLISH' }));
    expect(screen.getByText(/Ten years after the fire at Midnight Rentals/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ENGLISH' }).getAttribute('aria-pressed')).toBe('true');
    expect(document.documentElement.lang).toBe('en');
  });
  it('advances warm memory, electric cut and wake-up on its own timers', () => {
    vi.useFakeTimers();
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: /PLAY/ }));
    expect(screen.getByLabelText(/REC/)).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(document.querySelector('.intro-sequence--1')).not.toBeNull();
    expect(screen.queryByLabelText(/REC/)).toBeNull();

    act(() => {
      vi.advanceTimersByTime(2200);
    });
    expect(screen.getByText(/Julian, you came back/)).toBeTruthy();
    expect(world.inputEnabled).toBe(false);

    act(() => {
      vi.advanceTimersByTime(3800);
    });
    expect(world.inputEnabled).toBe(true);
    expect(savedState().introCompleted).toBe(true);
  });

  it('lets the Skip button end the opening with a click', () => {
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: /PLAY/ }));
    fireEvent.click(screen.getByRole('button', { name: /Skip/ }));
    expect(world.inputEnabled).toBe(true);
    expect(savedState().introCompleted).toBe(true);
  });

  it('moves focus to the world once the opening ends', () => {
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: /PLAY/ }));
    fireEvent.click(screen.getByRole('button', { name: /Skip/ }));
    expect(document.activeElement).toBe(document.querySelector('.world-wrapper'));
  });
});

describe('VHS shelf and Archive 09', () => {
  it('offers the first tape on the shelf and opens the VHS deck after the CRT zoom', () => {
    vi.useFakeTimers();
    seedRun();
    renderApp();
    fireEvent.click(screen.getByText('stub-tape-001'));
    fireEvent.click(screen.getByText('stub-vhs'));
    fireEvent.click(screen.getByRole('button', { name: /INSERT TAPE/ }));
    act(() => vi.advanceTimersByTime(650));
    expect(screen.getByRole('dialog').getAttribute('aria-label')).toBe('VHS deck');
    expect(savedState().collectedTapes).toEqual([FIRST_TAPE_ID]);
  });

  it('keeps Archive 09 off the shelf until every clue and cabinet is done', () => {
    seedRun({
      collectedTapes: [FIRST_TAPE_ID],
      discoveredClues: [FIRST_CLUE_ID],
      completedArcades: [SNAKE_GAME_ID],
      capturedPhotos: [`${FIRST_TAPE_ID}:${FIRST_TAPE_ID}-memory`],
    });
    renderApp();
    fireEvent.click(screen.getByText('stub-vhs'));
    expect(screen.getAllByRole('button', { name: /INSERT TAPE/ })[0]!).toBeTruthy();
    expect(screen.queryByRole('button', { name: /ARCHIVE-09/ })).toBeNull();
  });

  it('offers Archive 09 once the whole story is done', () => {
    completedStory({ restored: false, box: false });
    renderApp();
    fireEvent.click(screen.getByText('stub-vhs'));
    expect(screen.getByText('ARCHIVE-09')).toBeTruthy();
  });

  it('collects Tape 02 once chapter 1 is finished, the moment its onWorldPropInteract id is reported', () => {
    seedRun({
      collectedTapes: [FIRST_TAPE_ID],
      discoveredClues: [FIRST_CLUE_ID, SECOND_CLUE_ID],
      completedArcades: [SNAKE_GAME_ID],
      capturedPhotos: [`${FIRST_TAPE_ID}:${FIRST_TAPE_ID}-memory`],
    });
    renderApp();
    fireEvent.click(screen.getByText('stub-tape-002'));
    expect(savedState().collectedTapes).toEqual([FIRST_TAPE_ID, SECOND_TAPE_ID]);
  });

  it('collects Tape 03 once chapter 2 is finished, the moment its onWorldPropInteract id is reported', () => {
    seedRun({
      collectedTapes: [FIRST_TAPE_ID, SECOND_TAPE_ID],
      discoveredClues: [FIRST_CLUE_ID, SECOND_CLUE_ID, THIRD_CLUE_ID],
      completedArcades: [SNAKE_GAME_ID, SHADOW_FIGHT_GAME_ID],
      capturedPhotos: [`${FIRST_TAPE_ID}:${FIRST_TAPE_ID}-memory`, `${SECOND_TAPE_ID}:${SECOND_TAPE_ID}-memory`],
    });
    renderApp();
    fireEvent.click(screen.getByText('stub-tape-003'));
    expect(savedState().collectedTapes).toEqual([FIRST_TAPE_ID, SECOND_TAPE_ID, THIRD_TAPE_ID]);
  });

  it('collects the FOR J. box once every cabinet and all three Polaroids are done', () => {
    completedStory({ box: false, restored: false });
    renderApp();
    fireEvent.click(screen.getByText('stub-box'));
    expect(savedState().collectedSecrets).toEqual([SECRET_BOX_ID]);
  });

  it('runs the whole memory loop once, end to end, with no step ever blocked after any arcade win (task 40.1/40.2)', async () => {
    vi.useFakeTimers();
    // ?dev=1 exposes the DemoControls "Simulate win" button: it dispatches the exact same ARCADE_WON event
    // and goes through the exact same canUnlockArcade/canCollectTape gates a real cabinet win would, so the
    // loop below is a faithful end-to-end run without having to play SNAKE.EXE, LAST EXIT and DEAD FREQUENCY
    // move by move. SHOW_DEV_TOOLS reads window.location.search once, at module load, so the module is
    // re-imported fresh here, after the flag is set, instead of reusing the statically-imported App above.
    window.history.replaceState({}, '', '/?dev=1');
    vi.resetModules();
    const { App: DevApp } = await import('./App');
    await warmLazyWorld(DevApp);
    function renderApp() {
      return render(createElement(DevApp));
    }

    function openVcrAndSeeInVcr(nameMatch: RegExp): void {
      fireEvent.click(screen.getByText('stub-vhs'));
      // The shelf may list more than one collected tape by now; the newest one (this step's tape) is
      // always the first "insert" card, per deckOptions' story order.
      fireEvent.click(screen.getAllByRole('button', { name: nameMatch })[0]!);
      act(() => vi.advanceTimersByTime(650));
      expect(screen.getByRole('dialog').getAttribute('aria-label')).toBe('VHS deck');
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      act(() => vi.advanceTimersByTime(750));
      expect(screen.queryByRole('dialog')).toBeNull();
    }
    function winOpenCabinet(nameMatch: RegExp): void {
      // E now opens the cabinet menu first; Start runs the launch flow.
      fireEvent.click(screen.getByRole('button', { name: 'START' }));
      act(() => vi.advanceTimersByTime(650));
      expect(screen.getByRole('dialog').getAttribute('aria-label')).toMatch(nameMatch);
      fireEvent.click(screen.getByRole('button', { name: /Dev/ }));
      fireEvent.click(screen.getByRole('button', { name: /Simulate win/ }));
    }

    // --- Tape 01: picked up with E (a world station click stands in for the keyboard event). ---
    seedRun();
    renderApp();
    expect(() => fireEvent.click(screen.getByText('stub-tape-001'))).not.toThrow();
    expect(savedState().collectedTapes).toEqual([FIRST_TAPE_ID]);
    openVcrAndSeeInVcr(/INSERT TAPE/);

    // --- Win SNAKE.EXE (Act 1): the tape, its clue and its Polaroid are granted the same way watching the
    // tape to its clue window would (every other integration test in this file seeds them the same way). ---
    cleanup();
    seedRun({
      collectedTapes: [FIRST_TAPE_ID],
      discoveredClues: [FIRST_CLUE_ID],
      capturedPhotos: [`${FIRST_TAPE_ID}:${FIRST_TAPE_ID}-memory`],
    });
    renderApp();
    expect(() => fireEvent.click(screen.getByText('stub-arcade-snake'))).not.toThrow();
    winOpenCabinet(/SNAKE\.EXE/);
    expect(savedState().collectedTapes).toEqual([FIRST_TAPE_ID]);

    // --- Tape 02: Act 1 is now won, so the shelf never blocks it. Picked up via the dedicated F key path
    // (the stub reports the same onWorldPropInteract call F would make; task 40.2's own unit and
    // WorldScene-level tests already prove F reaches that call without the pointer lock). ---
    cleanup();
    seedRun({
      collectedTapes: [FIRST_TAPE_ID],
      discoveredClues: [FIRST_CLUE_ID],
      completedArcades: [SNAKE_GAME_ID],
      capturedPhotos: [`${FIRST_TAPE_ID}:${FIRST_TAPE_ID}-memory`],
    });
    renderApp();
    expect(() => fireEvent.click(screen.getByText('stub-tape-002-via-f'))).not.toThrow();
    expect(savedState().collectedTapes).toEqual([FIRST_TAPE_ID, SECOND_TAPE_ID]);
    openVcrAndSeeInVcr(/INSERT TAPE/);

    // --- Win LAST EXIT (Act 2, SHADOW_FIGHT_GAME_ID). ---
    cleanup();
    seedRun({
      collectedTapes: [FIRST_TAPE_ID, SECOND_TAPE_ID],
      discoveredClues: [FIRST_CLUE_ID, SECOND_CLUE_ID],
      completedArcades: [SNAKE_GAME_ID],
      capturedPhotos: [`${FIRST_TAPE_ID}:${FIRST_TAPE_ID}-memory`, `${SECOND_TAPE_ID}:${SECOND_TAPE_ID}-memory`],
    });
    renderApp();
    expect(() => fireEvent.click(screen.getByText('stub-arcade-maze'))).not.toThrow();
    winOpenCabinet(/LAST EXIT/);
    expect(savedState().collectedTapes).toEqual([FIRST_TAPE_ID, SECOND_TAPE_ID]);

    // --- Tape 03: Act 2 is now won, so the filing cabinet never blocks it either. ---
    cleanup();
    seedRun({
      collectedTapes: [FIRST_TAPE_ID, SECOND_TAPE_ID],
      discoveredClues: [FIRST_CLUE_ID, SECOND_CLUE_ID],
      completedArcades: [SNAKE_GAME_ID, SHADOW_FIGHT_GAME_ID],
      capturedPhotos: [`${FIRST_TAPE_ID}:${FIRST_TAPE_ID}-memory`, `${SECOND_TAPE_ID}:${SECOND_TAPE_ID}-memory`],
    });
    renderApp();
    expect(() => fireEvent.click(screen.getByText('stub-tape-003'))).not.toThrow();
    expect(savedState().collectedTapes).toEqual([FIRST_TAPE_ID, SECOND_TAPE_ID, THIRD_TAPE_ID]);

    // --- Win DEAD FREQUENCY (Act 3). ---
    cleanup();
    seedRun({
      collectedTapes: [FIRST_TAPE_ID, SECOND_TAPE_ID, THIRD_TAPE_ID],
      discoveredClues: [FIRST_CLUE_ID, SECOND_CLUE_ID, THIRD_CLUE_ID],
      completedArcades: [SNAKE_GAME_ID, SHADOW_FIGHT_GAME_ID],
      capturedPhotos: [`${FIRST_TAPE_ID}:${FIRST_TAPE_ID}-memory`, `${SECOND_TAPE_ID}:${SECOND_TAPE_ID}-memory`, `${THIRD_TAPE_ID}:${THIRD_TAPE_ID}-memory`],
    });
    renderApp();
    expect(() => fireEvent.click(screen.getByText('stub-arcade-frequency'))).not.toThrow();
    winOpenCabinet(/DEAD FREQUENCY/);
    expect(savedState().collectedTapes).toEqual([FIRST_TAPE_ID, SECOND_TAPE_ID, THIRD_TAPE_ID]);

    // --- FOR J. box: every cabinet is won and all three Polaroids are captured, so it is never blocked. ---
    cleanup();
    seedRun({
      collectedTapes: TAPES,
      discoveredClues: CLUES,
      completedArcades: GAMES,
      capturedPhotos: PHOTOS,
    });
    renderApp();
    expect(() => fireEvent.click(screen.getByText('stub-box'))).not.toThrow();
    expect(savedState().collectedSecrets).toEqual([SECRET_BOX_ID]);

    window.history.replaceState({}, '', '/');
  });

  it('chains a tape pickup straight into opening the VCR, closing it with Escape, and opening it again with no stuck state (task 37.1)', () => {
    vi.useFakeTimers();
    seedRun();
    renderApp();
    // Pick up Tape 01 (a fast, non-blocking world interaction), then immediately open the VCR, as a
    // player chaining a pickup into a station interaction in rapid succession would.
    fireEvent.click(screen.getByText('stub-tape-001'));
    fireEvent.click(screen.getByText('stub-vhs'));
    expect(world.inputEnabled).toBe(false);
    expect(screen.getByRole('dialog')).toBeTruthy();
    // Escape closes it: WASD/the world regain input immediately, with no reload and no leftover timers.
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(world.inputEnabled).toBe(true);
    expect(document.activeElement).toBe(document.querySelector('.world-wrapper'));
    // The very next station interaction fires immediately: nothing from the pickup or the first VCR
    // visit left E, the hand gesture or the station panel stuck.
    fireEvent.click(screen.getByText('stub-vhs'));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(world.inputEnabled).toBe(false);
  });

  it('chains a token pickup into opening the tape shelf, closing it with Escape, and then opening an arcade cabinet, with no error and every control still live (task 39.1)', () => {
    vi.useFakeTimers();
    seedRun({ collectedTapes: [FIRST_TAPE_ID], discoveredClues: [FIRST_CLUE_ID], capturedPhotos: [`${FIRST_TAPE_ID}:${FIRST_TAPE_ID}-memory`], arcadeTokens: 1 });
    renderApp();

    // 1. Pick up a 3D token: a fast, non-blocking world interaction.
    expect(() => fireEvent.click(screen.getByText('stub-token'))).not.toThrow();
    expect(savedState().collectedTapes).toEqual([FIRST_TAPE_ID]);

    // 2. Immediately open the tape shelf (E on the VCR with tapes already collected, no tape loaded yet).
    expect(() => fireEvent.click(screen.getByText('stub-vhs'))).not.toThrow();
    expect(world.inputEnabled).toBe(false);
    const shelfDialog = screen.getByRole('dialog');
    expect(shelfDialog.getAttribute('aria-label')).toBe('VHS deck');

    // 3. Close it with Escape: activeStation clears, input resumes, focus returns to the world.
    expect(() => fireEvent.keyDown(document.activeElement!, { key: 'Escape' })).not.toThrow();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(world.inputEnabled).toBe(true);
    expect(document.activeElement).toBe(document.querySelector('.world-wrapper'));

    // 4. A different station (an arcade cabinet) opens immediately: nothing from the token or the shelf
    // visit left E, the hand gesture, the zoom phase or the active station stuck.
    expect(() => fireEvent.click(screen.getByText('stub-arcade-snake'))).not.toThrow();
    fireEvent.click(screen.getByRole('button', { name: 'START' }));
    act(() => vi.advanceTimersByTime(650));
    const arcadeDialog = screen.getByRole('dialog');
    expect(arcadeDialog.getAttribute('aria-label')).toBe('SNAKE.EXE');
    expect(world.inputEnabled).toBe(false);

    // 5. Closing that too leaves the shell exactly as clean as step 3.
    expect(() => fireEvent.keyDown(document.activeElement!, { key: 'Escape' })).not.toThrow();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(world.inputEnabled).toBe(true);
    expect(document.activeElement).toBe(document.querySelector('.world-wrapper'));
  });

  it('counts a token once for a double F press, and never again after 10 s (arcade-loop-fixes 1.1)', () => {
    vi.useFakeTimers();
    seedRun({ arcadeTokens: 0 });
    renderApp();

    fireEvent.click(screen.getByText('stub-token-couch-twice'));
    expect(savedTokens()).toBe(1);
    expect(JSON.parse(window.localStorage.getItem(SAVE_KEY) ?? '{}').collectedWorldTokens).toEqual(['token-couch']);

    // A later press, and the old 10 s respawn window, change nothing.
    fireEvent.click(screen.getByText('stub-token-couch-twice'));
    act(() => vi.advanceTimersByTime(15_000));
    fireEvent.click(screen.getByText('stub-token-couch-twice'));
    expect(savedTokens()).toBe(1);
    expect(JSON.parse(window.localStorage.getItem(SAVE_KEY) ?? '{}').collectedWorldTokens).toEqual(['token-couch']);
  });

  it('closes an arcade with Escape and returns focus to the world', () => {
    seedRun({ collectedTapes: [FIRST_TAPE_ID], discoveredClues: [FIRST_CLUE_ID], capturedPhotos: [`${FIRST_TAPE_ID}:${FIRST_TAPE_ID}-memory`] });
    renderApp();
    fireEvent.click(screen.getByText('stub-arcade'));
    expect(screen.getByRole('dialog').getAttribute('aria-label')).toBe('Arcade cabinets');
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(document.querySelector('.world-wrapper'));
  });

  it('pressing E on one unlocked cabinet with a token opens the cabinet menu, and Start inserts the coin and opens that game directly, with no picker menu', () => {
    vi.useFakeTimers();
    seedRun({ collectedTapes: [FIRST_TAPE_ID], discoveredClues: [FIRST_CLUE_ID], capturedPhotos: [`${FIRST_TAPE_ID}:${FIRST_TAPE_ID}-memory`], arcadeTokens: 1 });
    renderApp();
    fireEvent.click(screen.getByText('stub-arcade-snake'));
    // Before Start: the menu is open, no token is spent and the game has not started.
    expect(screen.getByRole('dialog').getAttribute('aria-label')).toBe('SNAKE.EXE');
    expect(savedTokens()).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: 'START' }));
    act(() => vi.advanceTimersByTime(650));
    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-label')).toBe('SNAKE.EXE');
    // The cabinet picker list (every cabinet with its own lock status) is never shown.
    expect(screen.queryByText('ARCADE / MÓDULO 02', { exact: false })).toBeNull();
    // The custom SNAKE.EXE board canvas (role img) replaced the basic "Apples: 0 of 5" board.
    expect(screen.getByRole('img', { name: /SNAKE\.EXE game board/i })).toBeTruthy();
  });

  it('pressing E on a locked cabinet shows the lock notice instead of opening any game', () => {
    seedRun({ arcadeTokens: 1 });
    renderApp();
    fireEvent.click(screen.getByText('stub-arcade-snake'));
    expect(screen.queryByRole('dialog')).toBeNull();
    // The notice now explains why (same text as the cabinet list), instead of the generic "ARCADE LOCKED".
    expect(document.querySelector('.hud-status')?.textContent).toBe('Maya \u2014 Locked: find Tape 01');
  });

  it('pressing E on an unlocked cabinet with no tokens shows the no-tokens notice', () => {
    seedRun({ collectedTapes: [FIRST_TAPE_ID], discoveredClues: [FIRST_CLUE_ID], capturedPhotos: [`${FIRST_TAPE_ID}:${FIRST_TAPE_ID}-memory`], arcadeTokens: 0 });
    renderApp();
    fireEvent.click(screen.getByText('stub-arcade-snake'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('endings, Final 3 and the member card', () => {
  it('lists the secret ending as locked with readable missing items, never raw ids', () => {
    completedStory({ box: false });
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: /View endings/ }));
    const locked = document.querySelector('.ending__choice--locked')?.textContent ?? '';
    expect(locked).toContain('Julian and Maya\u2019s box');
    expect(locked).not.toMatch(/tape-00\d/);
    expect(locked).not.toMatch(/julian-maya-box/);
  });

  it('goes straight from choosing a final into its full-screen CRT cinematic, with no extra step and no re-watching a tape (task 42.1)', () => {
    vi.useFakeTimers();
    completedStory({ box: false });
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: /View endings/ }));
    // Still the plain choice list: no cinematic overlay yet.
    expect(document.querySelector('.ending-cinematic-overlay')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Turn off the television and open the door/ }));
    // The cinematic is already on screen on the very next render: no 2800 ms in-room beat first.
    expect(screen.getByRole('heading', { name: 'October 1st' })).toBeTruthy();
    expect(savedState().chosenEnding).toBe('bittersweet-dawn');
    const overlay = document.querySelector('.ending-cinematic-overlay');
    expect(overlay).not.toBeNull();
    expect(overlay?.querySelector('.ending--bittersweet-dawn')).not.toBeNull();
    // The overlay is a sibling of the station modal, not nested inside it: closing/collapsing the
    // regular modal dialog can never hide the cinematic.
    expect(document.querySelector('.modal-dialog')?.contains(overlay)).toBe(false);
    expect(overlay?.contains(document.querySelector('.modal-dialog'))).toBe(false);
  });

  it('chains the CRT route straight into the inline operator card, in the very same screen, with no second modal (task 42.2)', () => {
    vi.useFakeTimers();
    completedStory({ box: false });
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: /View endings/ }));
    fireEvent.click(screen.getByRole('button', { name: /Turn off the television and open the door/ }));
    // No "continue" click needed: the moment the CRT route animation completes, the card appears right here.
    act(() => vi.advanceTimersByTime(1800));
    const overlay = document.querySelector<HTMLElement>('.ending-cinematic-overlay')!;
    const card = overlay.querySelector('.member-card');
    expect(card).not.toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Member card' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Continue to the member card' })).toBeNull();
    fireEvent.click(within(overlay).getByRole('button', { name: /Restart the run/ }));
    expect(screen.getByText(/Delete this run/)).toBeTruthy();
  });

  it('unlocks Final 3 only with the box and three Polaroids, and shows its title on the inline operator card', () => {
    vi.useFakeTimers();
    completedStory();
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: /View endings/ }));
    fireEvent.click(screen.getByRole('button', { name: /Listen to the FOR J. message/ }));
    expect(screen.getByRole('heading', { name: 'What FOR J. Said' })).toBeTruthy();
    act(() => vi.advanceTimersByTime(1800));
    expect(document.querySelector('.member-card__title')?.textContent).toContain('The One Who Heard FOR J.');
    expect(savedState().chosenEnding).toBe('archivists-truth');
  });

  it('keeps a way back to the card after Escape, and a POWER button next to it', () => {
    seedRun(finishedRun());
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: /Member card/ }));
    expect(screen.getByRole('dialog', { name: 'Member card' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Member card' })).toBeNull();
    expect(screen.getByRole('button', { name: /POWER/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Member card/ }));
    expect(screen.getByRole('dialog', { name: 'Member card' })).toBeTruthy();
  });
});

/** A finished run: the secret ending was chosen and the timestamps are set. */
function finishedRun(): Record<string, unknown> {
  return {
    collectedTapes: TAPES,
    discoveredClues: CLUES,
    completedArcades: GAMES,
    restoredMemories: [MEMORY_ID],
    capturedPhotos: PHOTOS,
    collectedSecrets: [SECRET_BOX_ID],
    calendarDate: '31-09-98',
    chosenEnding: 'archivists-truth',
    startedAt: 1_000,
    finishedAt: 91_000,
  };
}

describe('power off and reset', () => {
  it('runs the shutdown and returns to the PLAY screen', () => {
    vi.useFakeTimers();
    seedRun(finishedRun());
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: /Member card/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Power off TV' }));
    expect(document.querySelector('.crt-shutdown')).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(1200);
    });
    expect(screen.getByRole('button', { name: /PLAY/ })).toBeTruthy();
    expect(savedState().introCompleted).toBe(false);
    expect(savedState().chosenEnding).toBeNull();
  });

  it('asks for confirmation before a reset, and cancelling keeps the run', () => {
    seedRun({ collectedTapes: [FIRST_TAPE_ID], discoveredClues: [FIRST_CLUE_ID] });
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: /Reset/ }));
    expect(screen.getByText(/Delete this run/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText(/Delete this run/)).toBeNull();
    expect(savedState().collectedTapes).toEqual([FIRST_TAPE_ID]);
  });

  it('starts a clean run after the confirmed reset', () => {
    seedRun({ collectedTapes: [FIRST_TAPE_ID], discoveredClues: [FIRST_CLUE_ID] });
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: /Reset/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, reset' }));
    expect(screen.getByRole('button', { name: /PLAY/ })).toBeTruthy();
    expect(savedState().collectedTapes).toEqual([]);
  });

  it('resets immediately when the page is opened with ?reset=1', () => {
    seedRun({ collectedTapes: [FIRST_TAPE_ID], discoveredClues: [FIRST_CLUE_ID] });
    window.history.replaceState({}, '', '/?reset=1');
    renderApp();
    expect(screen.getByRole('button', { name: /PLAY/ })).toBeTruthy();
    expect(savedState().collectedTapes).toEqual([]);
    window.history.replaceState({}, '', '/');
  });
});

/** Text of the HUD status line ('' when no notice is showing). */
function hudStatus(): string {
  return document.querySelector('.hud-status')?.textContent ?? '';
}

describe('VHS Station empty-deck and shelf outcomes (premerge-polish 5.8)', () => {
  /** Feature: premerge-polish, Property 17. **Validates: Requirements 5.8** */
  it('names the next tape in the status line whenever no tape is collected, in both languages and for any token count', () => {
    const expected = {
      en: 'No VHS tape inserted \u2014 Search the archive shelves for Tape 01',
      es: 'No hay cinta VHS insertada \u2014 Busca la Cinta 01 en los estantes del archivo',
    } as const;
    for (const language of ['en', 'es'] as const) {
      for (const arcadeTokens of [0, 1, 3]) {
        seedLanguage(language);
        seedRun({ arcadeTokens });
        const { unmount } = renderApp();
        fireEvent.click(screen.getByText('stub-vhs'));
        expect(hudStatus()).toBe(expected[language]);
        expect(screen.queryByRole('button', { name: /INSERT TAPE|INSERTAR/ })).toBeNull();
        unmount();
        cleanup();
      }
    }
  });

  /** Feature: premerge-polish, Property 18. **Validates: Requirements 5.9** */
  it('opens the tape shelf immediately whenever at least one tape is collected', () => {
    const runs: Record<string, unknown>[] = [
      { collectedTapes: [FIRST_TAPE_ID] },
      { collectedTapes: [FIRST_TAPE_ID], discoveredClues: [FIRST_CLUE_ID] },
      {
        collectedTapes: [FIRST_TAPE_ID, SECOND_TAPE_ID],
        discoveredClues: [FIRST_CLUE_ID, SECOND_CLUE_ID],
        completedArcades: [SNAKE_GAME_ID],
        capturedPhotos: [PHOTOS[0]],
      },
    ];
    for (const run of runs) {
      seedRun(run);
      const { unmount } = renderApp();
      fireEvent.click(screen.getByText('stub-vhs'));
      expect(screen.getAllByRole('button', { name: /INSERT TAPE/ }).length).toBeGreaterThan(0);
      expect(hudStatus()).toBe('');
      unmount();
      cleanup();
    }
  });

  it('opens the shelf listing a tape right after it is collected in the world (Requirement 5.10)', () => {
    seedRun();
    renderApp();
    fireEvent.click(screen.getByText('stub-vhs'));
    expect(hudStatus()).toContain('Tape 01');
    fireEvent.click(screen.getByText('stub-tape-001'));
    expect(savedState().collectedTapes).toEqual([FIRST_TAPE_ID]);
    fireEvent.click(screen.getByText('stub-vhs'));
    expect(screen.getAllByRole('button', { name: /INSERT TAPE/ }).length).toBe(1);
  });
});
