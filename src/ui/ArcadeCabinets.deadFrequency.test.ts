// @vitest-environment jsdom
import { createElement, type MutableRefObject } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEAD_FREQUENCY_GAME_ID,
  FIRST_CLUE_ID,
  FIRST_TAPE_ID,
  SECOND_CLUE_ID,
  SECOND_TAPE_ID,
  SHADOW_FIGHT_GAME_ID,
  SNAKE_GAME_ID,
  THIRD_CLUE_ID,
  THIRD_TAPE_ID,
  type GameEvent,
  type GameState,
} from '../core/contracts';
import { cabinetStatus, cabinetStatuses } from '../core/cabinetStatus';
import { createInitialState, gameReducer } from '../core/gameReducer';
import { ArcadeCabinets } from './ArcadeCabinets';
import { cabinetStatusLabel } from './flowStrings';

/**
 * DEAD FREQUENCY V3 (game id `dead-frequency-001`) inside the application's cabinet list. The custom game is replaced
 * by a stub that exposes the props the host gives it; the game itself is covered in `src/arcade`. The App stays the
 * only owner of progression: the host callbacks are fed to the real reducer to check Sam's rescue and the tokens.
 */
const hoisted = vi.hoisted(() => ({ props: [] as unknown[] }));

vi.mock('../arcade', async (importOriginal) => {
  const original = await importOriginal<typeof import('../arcade')>();
  const react = await import('react');
  return {
    ...original,
    DeadFrequencyArcade: (props: unknown) => {
      hoisted.props.push(props);
      return react.createElement('div', { className: 'lmc-df-host', 'data-testid': 'dead-frequency-game' });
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

/** Acts one and two completed (Maya and Leo rescued) and Tape 03 ready with one token: DEAD FREQUENCY can be played. */
function actThreeReady(): GameState {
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
    { type: 'ARCADE_WON', gameId: SHADOW_FIGHT_GAME_ID, score: 900 },
    { type: 'TAPE_COLLECTED', tapeId: THIRD_TAPE_ID },
    { type: 'VHS_CLUE_FOUND', tapeId: THIRD_TAPE_ID, clueId: THIRD_CLUE_ID },
    { type: 'PHOTO_CAPTURED', tapeId: THIRD_TAPE_ID, photoId: `${THIRD_TAPE_ID}-memory` },
    { type: 'WORLD_TOKEN_COLLECTED', tokenId: 'token-filing-b' },
  ]);
}

function renderDeadFrequency(overrides: Partial<Parameters<typeof ArcadeCabinets>[0]> = {}) {
  const state = actThreeReady();
  const onWin = vi.fn();
  const onLose = vi.fn();
  const onClose = vi.fn();
  render(
    createElement(ArcadeCabinets, {
      language: 'en',
      unlocked: [SNAKE_GAME_ID, SHADOW_FIGHT_GAME_ID, DEAD_FREQUENCY_GAME_ID],
      completed: [SNAKE_GAME_ID, SHADOW_FIGHT_GAME_ID],
      statuses: cabinetStatuses(state),
      arcadeTokens: state.arcadeTokens,
      autoStartGameId: DEAD_FREQUENCY_GAME_ID,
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

describe('DEAD FREQUENCY cabinet wiring', () => {
  it('shows the V3 radio instead of the legacy dial, with one compact footer and no second START', () => {
    renderDeadFrequency();
    const section = document.querySelector('.arcade-cabinets--dead-frequency');
    expect(section).not.toBeNull();
    expect(screen.getByTestId('dead-frequency-game')).toBeTruthy();
    expect(document.querySelector('.dead-dial')).toBeNull();
    expect(section?.querySelector(':scope > .eyebrow')).toBeNull();
    const footer = section?.querySelector(':scope > .arcade-cabinets__dead-frequency-footer');
    expect(footer?.textContent).toContain('Esc returns to the cabinets.');
    expect(footer?.querySelector('button')?.textContent).toBe('Back to the cabinets');
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
  });

  it('passes the host language, mute and reduced distortion, and an exit guard slot', () => {
    renderDeadFrequency({ language: 'es', muted: false, reducedDistortion: true });
    const props = latest();
    expect(props.language).toBe('es');
    expect(props.muted).toBe(false);
    expect(props.reducedDistortion).toBe(true);
    expect(props.exitGuardRef).toBeDefined();
  });

  it('keeps the Tape 03 prerequisite: the cabinet is locked before the third clue', () => {
    const early = apply(createInitialState(), []);
    expect(cabinetStatus(early, DEAD_FREQUENCY_GAME_ID)?.status).toBe('locked');
    expect(cabinetStatus(actThreeReady(), DEAD_FREQUENCY_GAME_ID)?.status).toBe('ready');
  });
});

describe('DEAD FREQUENCY results reach the App once, and the App owns progression', () => {
  it('a victory reports dead-frequency-001 once with the engine score; the reducer rescues Sam and spends one token', () => {
    const { state, onWin, onLose } = renderDeadFrequency();
    expect(state.arcadeTokens).toBe(1);
    act(() => latest().onWin(100));
    expect(onWin).toHaveBeenCalledTimes(1);
    expect(onWin).toHaveBeenCalledWith(DEAD_FREQUENCY_GAME_ID, 100);
    expect(onLose).not.toHaveBeenCalled();
    const [gameId, score] = onWin.mock.calls[0] as [string, number];
    const after = gameReducer(state, { type: 'ARCADE_WON', gameId, score });
    expect(after.completedArcades).toContain(DEAD_FREQUENCY_GAME_ID);
    expect(after.arcadeTokens).toBe(0);
    const rescue = cabinetStatus(after, DEAD_FREQUENCY_GAME_ID);
    expect(rescue?.status).toBe('rescued');
    expect(cabinetStatusLabel(rescue!, 'en')).toContain('Sam');
    expect(gameReducer(after, { type: 'ARCADE_WON', gameId, score })).toEqual(after);
  });

  it('a defeat reports once, shows the failure screen and spends no token', () => {
    const { state, onWin, onLose } = renderDeadFrequency();
    act(() => latest().onLose());
    expect(onLose).toHaveBeenCalledTimes(1);
    expect(onLose).toHaveBeenCalledWith(DEAD_FREQUENCY_GAME_ID);
    expect(onWin).not.toHaveBeenCalled();
    expect(document.querySelector('.arcade-failure')).not.toBeNull();
    const after = gameReducer(state, { type: 'ARCADE_FAILED', gameId: DEAD_FREQUENCY_GAME_ID });
    expect(after.arcadeTokens).toBe(state.arcadeTokens);
    expect(after.completedArcades).not.toContain(DEAD_FREQUENCY_GAME_ID);
  });

  it('a retry asks the App for the retry menu (a fresh session is mounted by the App)', () => {
    vi.useFakeTimers();
    const onRetryRequested = vi.fn();
    renderDeadFrequency({ onRetryRequested });
    act(() => latest().onLose());
    fireEvent.click(screen.getByRole('button', { name: 'Continue (retry is free)' }));
    expect(onRetryRequested).toHaveBeenCalledWith(DEAD_FREQUENCY_GAME_ID);
  });
});

describe('Escape and Back', () => {
  it('Escape during an active session closes the game and fabricates no result', () => {
    const { onWin, onLose, onClose } = renderDeadFrequency();
    latest().exitGuardRef!.current = () => false;
    fireEvent.keyDown(document.querySelector('.arcade-cabinets--dead-frequency')!, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onWin).not.toHaveBeenCalled();
    expect(onLose).not.toHaveBeenCalled();
  });

  it('Escape with a pending result lets the result move the App on and does not also close', () => {
    const { onClose } = renderDeadFrequency();
    const guard = vi.fn(() => true);
    latest().exitGuardRef!.current = guard;
    fireEvent.keyDown(document.querySelector('.arcade-cabinets--dead-frequency')!, { key: 'Escape' });
    expect(guard).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Back asks the guard first and returns to the cabinet list when nothing was pending', () => {
    renderDeadFrequency();
    const guard = vi.fn(() => false);
    latest().exitGuardRef!.current = guard;
    fireEvent.click(screen.getByRole('button', { name: 'Back to the cabinets' }));
    expect(guard).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Arcade cabinets')).toBeTruthy();
  });
});
