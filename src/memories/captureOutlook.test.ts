import { describe, expect, it } from 'vitest';
import { SNAKE_GAME_ID } from '../core/contracts';
import { createInitialState, gameReducer } from '../core/gameReducer';
import { ACT_LINKS, canUnlockArcade } from '../core/progression';
import { captureOutlook } from './captureOutlook';

const [first, second] = ACT_LINKS;

function withTapeAndClue(link: (typeof ACT_LINKS)[number]) {
  let state = gameReducer(createInitialState(), { type: 'TAPE_COLLECTED', tapeId: link.tapeId });
  state = gameReducer(state, { type: 'VHS_CLUE_FOUND', tapeId: link.tapeId, clueId: link.clueId });
  return state;
}

describe('captureOutlook', () => {
  it('is true for the first tape once its clue is found, and matches canUnlockArcade after the real capture', () => {
    const state = withTapeAndClue(first!);
    expect(canUnlockArcade(state, SNAKE_GAME_ID)).toBe(false);
    const outlook = captureOutlook(state, first!.tapeId, 'en');
    expect(outlook.willUnlockArcade).toBe(true);
    const after = gameReducer(state, { type: 'PHOTO_CAPTURED', tapeId: first!.tapeId, photoId: `${first!.tapeId}-memory` });
    expect(canUnlockArcade(after, first!.gameId)).toBe(true);
  });

  it('is false when the clue has not been found (the capture would be rejected)', () => {
    const state = gameReducer(createInitialState(), { type: 'TAPE_COLLECTED', tapeId: first!.tapeId });
    expect(captureOutlook(state, first!.tapeId, 'en').willUnlockArcade).toBe(false);
  });

  it('is false for a later cabinet while the previous cabinet is not won', () => {
    let state = withTapeAndClue(first!);
    state = gameReducer(state, { type: 'TAPE_COLLECTED', tapeId: second!.tapeId });
    const outlook = captureOutlook(state, second!.tapeId, 'en');
    expect(outlook.willUnlockArcade).toBe(false);
    expect(outlook.nextStepHint.length).toBeGreaterThan(0);
  });

  it('is false for the archive or unknown tapes and does not mutate the state', () => {
    const state = withTapeAndClue(first!);
    const snapshot = JSON.stringify(state);
    expect(captureOutlook(state, 'archive-09', 'es').willUnlockArcade).toBe(false);
    expect(JSON.stringify(state)).toBe(snapshot);
  });
});

