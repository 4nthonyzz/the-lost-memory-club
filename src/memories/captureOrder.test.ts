// @vitest-environment jsdom
// arcade-loop-fixes 2.1: capture the Polaroid before the clue moment, keep playing, and the cabinet unlocks with no replay.
// The harness wires VhsPlayerContent to the real reducer exactly like App does (clueEventFor, PHOTO_CAPTURED, captureOutlook).

import { createElement, useReducer } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cabinetStatus } from '../core/cabinetStatus';
import { FIRST_TAPE_ID, SNAKE_GAME_ID, type GameState } from '../core/contracts';
import { createInitialState, gameReducer } from '../core/gameReducer';
import { canUnlockArcade } from '../core/progression';
import { captureOutlook } from './captureOutlook';
import { CAPTURE_LEAD } from './captureState';
import { ACTS } from './fragments/memoryCatalog';
import { getPlayerStrings } from './i18n';
import { TRANSPORT_FPS } from './restoration/types';
import { clueEventFor } from './session';
import { VhsPlayerContent } from './VhsPlayer';

const strings = getPlayerStrings('en');
const TAPE = ACTS[0]!.tape;
const WINDOW_START = TAPE.clueWindows[0]!.startFrame / TRANSPORT_FPS;
/** Inside the capture window and before the clue is reported (start + 0.4 s). */
const BEFORE_CLUE = WINDOW_START - CAPTURE_LEAD / 2;
const PAST_CLUE = WINDOW_START + 1;

let latest: GameState = createInitialState();
function Harness() {
  const [state, dispatch] = useReducer(gameReducer, undefined, () =>
    gameReducer(createInitialState(), { type: 'TAPE_COLLECTED', tapeId: FIRST_TAPE_ID }),
  );
  latest = state;
  return createElement(VhsPlayerContent, {
    tape: TAPE,
    language: 'en',
    reducedDistortion: false,
    muted: true,
    onClueDetected: (detection) => dispatch(clueEventFor(detection)),
    onPhotoCaptured: (tapeId, photoId) => dispatch({ type: 'PHOTO_CAPTURED', tapeId, photoId }),
    onClose: () => undefined,
    ...captureOutlook(state, TAPE.id, 'en'),
  });
}

function seek(position: number): void {
  fireEvent.change(screen.getByLabelText(strings.timeline), { target: { value: String(position) } });
}

const captureButton = () => document.querySelector<HTMLButtonElement>('.vhs-capture-button');
const notice = () => document.querySelector<HTMLElement>('.vhs-notice');

beforeEach(() => {
  // The render loop never advances: the tests seek the timeline directly.
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AA==');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('capture order through the player and the real reducer', () => {
  it('Polaroid before the clue: pending notice, then the clue unlocks SNAKE.EXE in the same playback', () => {
    render(createElement(Harness));
    seek(BEFORE_CLUE);
    expect(latest.discoveredClues).toEqual([]);

    fireEvent.click(captureButton()!);
    expect(latest.capturedPhotos).toHaveLength(1);
    expect(canUnlockArcade(latest, SNAKE_GAME_ID)).toBe(false);
    expect(notice()!.textContent).not.toContain('ARCADE UNLOCKED');
    expect(notice()!.textContent).toContain('Keep the tape playing');

    seek(PAST_CLUE);
    expect(latest.discoveredClues).toHaveLength(1);
    expect(latest.capturedPhotos).toHaveLength(1);
    expect(canUnlockArcade(latest, SNAKE_GAME_ID)).toBe(true);
    expect(cabinetStatus(latest, SNAKE_GAME_ID)?.status).toBe('ready');
  });

  it('clue before the Polaroid still unlocks on capture and says so', () => {
    render(createElement(Harness));
    seek(PAST_CLUE);
    expect(latest.discoveredClues).toHaveLength(1);
    expect(canUnlockArcade(latest, SNAKE_GAME_ID)).toBe(false);
    fireEvent.click(captureButton()!);
    expect(canUnlockArcade(latest, SNAKE_GAME_ID)).toBe(true);
    expect(notice()!.textContent).toBe('POLAROID CAPTURED \u2014 ARCADE UNLOCKED');
  });
});
