// @vitest-environment jsdom
import { createElement, type MutableRefObject } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FIRST_CLUE_ID,
  FIRST_TAPE_ID,
  SECOND_CLUE_ID,
  SECOND_TAPE_ID,
  SHADOW_FIGHT_GAME_ID,
  SNAKE_GAME_ID,
  type GameEvent,
  type GameState,
} from '../core/contracts';
import { cabinetStatus, cabinetStatuses } from '../core/cabinetStatus';
import { createInitialState, gameReducer } from '../core/gameReducer';
import { ArcadeCabinets } from './ArcadeCabinets';
import { cabinetStatusLabel } from './flowStrings';

/**
 * LAST EXIT (game id `shadow-fight-001`) inside the application's cabinet list. The custom game is replaced by a stub
 * that exposes the props the host gives it; the game itself is covered in `src/arcade`. The App stays the only owner
 * of progression: here the host callbacks are fed to the real reducer to check Leo's rescue and token accounting.
 */
const hoisted = vi.hoisted(() => ({ props: [] as unknown[] }));

vi.mock('../arcade', async (importOriginal) => {
  const original = await importOriginal<typeof import('../arcade')>();
  const react = await import('react');
  return {
    ...original,
    UnknownOpponentArcade: (props: unknown) => {
      hoisted.props.push(props);
      return react.createElement('div', { className: 'lmc-uo-host', 'data-testid': 'last-exit-game' });
    },
  };
});

interface StubProps {
  language: string;
  muted: boolean;
  reducedDistortion: boolean;
  onWin: (score: number) => void;
  onLose: () => void;
  exitGuardRef?: MutableRefObject<(() => boolean) | null>;
}

const latest = (): StubProps => hoisted.props.at(-1) as StubProps;

const apply = (state: GameState, events: readonly GameEvent[]): GameState =>
  events.reduce((current, event) => gameReducer(current, event), state);

/** Act one completed (Maya rescued) and Tape 02 ready, with one token: LAST EXIT can be played. */
function actTwoReady(): GameState {
  return apply(createInitialState(), [
    { type: 'TAPE_COLLECTED', tapeId: FIRST_TAPE_ID },
    { type: 'VHS_CLUE_FOUND', tapeId: FIRST_TAPE_ID, clueId: FIRST_CLUE_ID },
    { type: 'PHOTO_CAPTURED', tapeId: FIRST_TAPE_ID, photoId: `${FIRST_TAPE_ID}-memory` },
    { type: 'WORLD_TOKEN_COLLECTED', tokenId: 'token-couch' },
    { type: 'ARCADE_WON', gameId: SNAKE_GAME_ID, score: 1200 },
    { type: 'TAPE_COLLECTED', tapeId: SECOND_TAPE_ID },
    { type: 'VHS_CLUE_FOUND', tapeId: SECOND_TAPE_ID, clueId: SECOND_CLUE_ID },
    { type: 'PHOTO_CAPTURED', tapeId: SECOND_TAPE_ID, photoId: `${SECOND_TAPE_ID}-memory` },
    { type: 'WORLD_TOKEN_COLLECTED', tokenId: 'token-filing-a' },
  ]);
}

function renderLastExit(overrides: Partial<Parameters<typeof ArcadeCabinets>[0]> = {}) {
  const state = actTwoReady();
  const onWin = vi.fn();
  const onLose = vi.fn();
  const onClose = vi.fn();
  render(
    createElement(ArcadeCabinets, {
      language: 'en',
      unlocked: [SNAKE_GAME_ID, SHADOW_FIGHT_GAME_ID],
      completed: [SNAKE_GAME_ID],
      statuses: cabinetStatuses(state),
      arcadeTokens: state.arcadeTokens,
      autoStartGameId: SHADOW_FIGHT_GAME_ID,
      allowSimulation: false,
      muted: true,
      onWin,
      onLose,
      onClose,
      ...overrides,
    }),
  );
  return { state, onWin, onLose, onClose };
}

beforeEach(() => {
  hoisted.props.length = 0;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('LAST EXIT cabinet wiring', () => {
  it('shows the custom UNKNOWN OPPONENT instead of the legacy stance game, with one compact footer', () => {
    renderLastExit();
    const section = document.querySelector('.arcade-cabinets--last-exit');
    expect(section).not.toBeNull();
    expect(screen.getByTestId('last-exit-game')).toBeTruthy();
    expect(document.querySelector('.shadow-stance')).toBeNull();
    expect(section?.querySelector(':scope > .eyebrow')).toBeNull();
    const footer = section?.querySelector(':scope > .arcade-cabinets__last-exit-footer');
    expect(footer?.textContent).toContain('Esc returns to the cabinets.');
    expect(footer?.querySelector('button')?.textContent).toBe('Back to the cabinets');
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
  });

  it('passes the host language, mute and reduced distortion, and an exit guard slot', () => {
    renderLastExit({ language: 'es', muted: false, reducedDistortion: true });
    const props = latest();
    expect(props.language).toBe('es');
    expect(props.muted).toBe(false);
    expect(props.reducedDistortion).toBe(true);
    expect(props.exitGuardRef).toBeDefined();
  });

  it('keeps the exterior name LAST EXIT on the cabinet list', () => {
    const state = actTwoReady();
    render(
      createElement(ArcadeCabinets, {
        language: 'en',
        unlocked: [SNAKE_GAME_ID, SHADOW_FIGHT_GAME_ID],
        completed: [SNAKE_GAME_ID],
        statuses: cabinetStatuses(state),
        arcadeTokens: state.arcadeTokens,
        allowSimulation: false,
        onWin: vi.fn(),
        onClose: vi.fn(),
      }),
    );
    expect(document.body.textContent).toContain('LAST EXIT');
  });
});

describe('LAST EXIT results reach the App once, and the App owns progression', () => {
  it('a victory reports shadow-fight-001 once with the engine score; the reducer rescues Leo and spends one token', () => {
    const { state, onWin, onLose } = renderLastExit();
    expect(state.arcadeTokens).toBe(1);
    expect(cabinetStatus(state, SHADOW_FIGHT_GAME_ID)?.status).toBe('ready');
    act(() => latest().onWin(100));
    expect(onWin).toHaveBeenCalledTimes(1);
    expect(onWin).toHaveBeenCalledWith(SHADOW_FIGHT_GAME_ID, 100);
    expect(onLose).not.toHaveBeenCalled();

    const [gameId, score] = onWin.mock.calls[0] as [string, number];
    const after = gameReducer(state, { type: 'ARCADE_WON', gameId, score });
    expect(after.completedArcades).toContain(SHADOW_FIGHT_GAME_ID);
    expect(after.arcadeTokens).toBe(0);
    const rescue = cabinetStatus(after, SHADOW_FIGHT_GAME_ID);
    expect(rescue?.status).toBe('rescued');
    expect(cabinetStatusLabel(rescue!, 'en')).toContain('Leo');
    // A duplicated report could never rescue twice or spend a second token.
    expect(gameReducer(after, { type: 'ARCADE_WON', gameId, score })).toEqual(after);
  });

  it('a defeat reports once, shows the failure screen and spends no token', () => {
    const { state, onWin, onLose } = renderLastExit();
    act(() => latest().onLose());
    expect(onLose).toHaveBeenCalledTimes(1);
    expect(onLose).toHaveBeenCalledWith(SHADOW_FIGHT_GAME_ID);
    expect(onWin).not.toHaveBeenCalled();
    expect(document.querySelector('.arcade-failure')).not.toBeNull();
    const after = gameReducer(state, { type: 'ARCADE_FAILED', gameId: SHADOW_FIGHT_GAME_ID });
    expect(after.arcadeTokens).toBe(state.arcadeTokens);
    expect(after.completedArcades).not.toContain(SHADOW_FIGHT_GAME_ID);
  });

  it('a retry mounts a fresh session', () => {
    vi.useFakeTimers();
    const onRetryRequested = vi.fn();
    const { onLose } = renderLastExit({ onRetryRequested });
    const first = latest();
    act(() => first.onLose());
    expect(onLose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Continue (retry is free)' }));
    expect(onRetryRequested).toHaveBeenCalledWith(SHADOW_FIGHT_GAME_ID);
  });
});

describe('Escape and Back', () => {
  it('Escape during an active session closes the game and fabricates no result', () => {
    const { onWin, onLose, onClose } = renderLastExit();
    latest().exitGuardRef!.current = () => false;
    fireEvent.keyDown(document.querySelector('.arcade-cabinets--last-exit')!, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onWin).not.toHaveBeenCalled();
    expect(onLose).not.toHaveBeenCalled();
  });

  it('Escape with a pending result lets the result move the App on and does not also close', () => {
    const { onClose } = renderLastExit();
    const guard = vi.fn(() => true);
    latest().exitGuardRef!.current = guard;
    fireEvent.keyDown(document.querySelector('.arcade-cabinets--last-exit')!, { key: 'Escape' });
    expect(guard).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Back asks the guard first and returns to the cabinet list when nothing was pending', () => {
    renderLastExit();
    const guard = vi.fn(() => false);
    latest().exitGuardRef!.current = guard;
    fireEvent.click(screen.getByRole('button', { name: 'Back to the cabinets' }));
    expect(guard).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Arcade cabinets')).toBeTruthy();
  });
});
