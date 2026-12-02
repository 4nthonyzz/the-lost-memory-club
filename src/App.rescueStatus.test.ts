// @vitest-environment jsdom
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
  SECOND_CLUE_ID,
  SECOND_TAPE_ID,
  SHADOW_FIGHT_GAME_ID,
  SNAKE_GAME_ID,
  type GameState,
} from './core/contracts';
import { cabinetStatus } from './core/cabinetStatus';
import { photoIdForTape } from './core/progression';
import { cabinetStatusLabel } from './ui/flowStrings';
import { PREFERENCES_KEY } from './ui/preferences';

/**
 * The reducer drops a save whose tape 02 was collected before cabinet 01 was won, so the
 * "previous cabinet not completed" lock cannot be reached through localStorage. The test supplies the
 * seeded state through `loadGameState` instead; everything else in the reducer stays real.
 */
const seeded = vi.hoisted(() => ({ state: null as GameState | null, worldLines: null as Record<string, string> | null }));

vi.mock('./core/gameReducer', async () => {
  const actual = await vi.importActual<typeof import('./core/gameReducer')>('./core/gameReducer');
  return { ...actual, loadGameState: () => seeded.state ?? actual.loadGameState() };
});

vi.mock('./world/WorldScene', async () => {
  const { createElement: ce } = await import('react');
  return {
    WorldScene: (props: {
      onInspect: (station: 'vhs' | 'arcade') => void;
      onArcadeInspect?: (kind: 'snake' | 'maze' | 'frequency') => void;
      cabinetStatusLines?: Record<string, string>;
    }) => {
      seeded.worldLines = props.cabinetStatusLines ?? null;
      return ce(
        'div',
        { className: 'world-wrapper', tabIndex: 0 },
        ce('button', { type: 'button', onClick: () => props.onInspect('arcade') }, 'stub-arcade'),
        ce('button', { type: 'button', onClick: () => props.onArcadeInspect?.('maze') }, 'stub-arcade-maze'),
        ce('button', { type: 'button', onClick: () => props.onArcadeInspect?.('frequency') }, 'stub-arcade-frequency'),
      );
    },
  };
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

function seedLanguage(language: 'en' | 'es'): void {
  window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ version: 1, language, languageExplicit: true, reducedDistortion: false, muted: false }));
}

/**
 * Cabinet 1 is ready. Cabinet 2 has its tape, clue and Polaroid but cabinet 1 is not won
 * (locked by the previous cabinet). Cabinet 3 has no tape (locked by a missing tape).
 */
function seedState(): GameState {
  return {
    ...createInitialState(),
    introCompleted: true,
    collectedTapes: [FIRST_TAPE_ID, SECOND_TAPE_ID],
    discoveredClues: [FIRST_CLUE_ID, SECOND_CLUE_ID],
    capturedPhotos: [photoIdForTape(FIRST_TAPE_ID), photoIdForTape(SECOND_TAPE_ID)],
    completedArcades: [],
  };
}

beforeEach(() => {
  installMemoryStorage();
  seeded.state = seedState();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  seeded.state = null;
  seeded.worldLines = null;
  vi.restoreAllMocks();
});

describe('arcade lock notice and cabinet list agree', () => {
  it('seeds the two lock reasons the test relies on', () => {
    expect(cabinetStatus(seeded.state!, SHADOW_FIGHT_GAME_ID)?.lockReason).toBe('previous-cabinet');
    expect(cabinetStatus(seeded.state!, DEAD_FREQUENCY_GAME_ID)?.lockReason).toBe('missing-tape');
  });

  /** Validates: Requirements 2.9 */
  for (const language of ['en', 'es'] as const) {
    it(`shows the same text in the world notice and the cabinet list (${language})`, () => {
      seedLanguage(language);
      render(createElement(App));

      const noticeFor = (buttonText: string): string => {
        fireEvent.click(screen.getByText(buttonText));
        return document.querySelector('.hud-status')?.textContent ?? '';
      };
      const previousCabinetNotice = noticeFor('stub-arcade-maze');
      const missingTapeNotice = noticeFor('stub-arcade-frequency');

      fireEvent.click(screen.getByText('stub-arcade'));
      const statusTexts = Array.from(document.querySelectorAll('.arcade-cabinet__status')).map((node) => node.textContent);

      expect(previousCabinetNotice).toBe(
        language === 'es' ? 'Leo \u2014 Bloqueado: gana primero SNAKE.EXE' : 'Leo \u2014 Locked: win SNAKE.EXE first',
      );
      expect(missingTapeNotice).toBe(
        language === 'es' ? 'Sam \u2014 Bloqueado: encuentra la Cinta 03' : 'Sam \u2014 Locked: find Tape 03',
      );
      expect(statusTexts[1]).toBe(previousCabinetNotice);
      expect(statusTexts[2]).toBe(missingTapeNotice);
      expect(statusTexts[0]).toBe(language === 'es' ? 'Maya \u2014 A\u00fan sin rescatar' : 'Maya \u2014 Not yet rescued');
    });
  }
});

describe('world cabinet status lines passed by the App', () => {
  /** Validates: Requirements 2.10 */
  for (const language of ['en', 'es'] as const) {
    it(`passes cabinetStatusLabel for every cabinet to the world (${language})`, () => {
      seedLanguage(language);
      render(createElement(App));
      const state = seeded.state!;
      expect(seeded.worldLines).not.toBeNull();
      for (const id of [SNAKE_GAME_ID, SHADOW_FIGHT_GAME_ID, DEAD_FREQUENCY_GAME_ID]) {
        expect(seeded.worldLines![id]).toBe(cabinetStatusLabel(cabinetStatus(state, id)!, language));
      }
      expect(seeded.worldLines![SHADOW_FIGHT_GAME_ID]).toBe(
        language === 'es' ? 'Leo \u2014 Bloqueado: gana primero SNAKE.EXE' : 'Leo \u2014 Locked: win SNAKE.EXE first',
      );
    });
  }
});
