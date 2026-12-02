import { describe, expect, it } from 'vitest';
import { DEAD_FREQUENCY_GAME_ID, FIRST_TAPE_ID, SECOND_TAPE_ID, SHADOW_FIGHT_GAME_ID, SNAKE_GAME_ID, THIRD_TAPE_ID, type GameState } from '../core/contracts';
import { createInitialState } from '../core/gameReducer';
import { getActiveTapeId } from './activeTape';

const state = (overrides: Partial<GameState>): GameState => ({ ...createInitialState(), ...overrides });

describe('getActiveTapeId', () => {
  it('is tape-001 on a fresh run', () => {
    expect(getActiveTapeId(createInitialState())).toBe(FIRST_TAPE_ID);
  });

  it('is null after tape-001 is collected until the first arcade is won', () => {
    expect(getActiveTapeId(state({ collectedTapes: [FIRST_TAPE_ID] }))).toBeNull();
    expect(getActiveTapeId(state({ collectedTapes: [FIRST_TAPE_ID], completedArcades: [] }))).toBeNull();
  });

  it('is tape-002 once the first arcade is won, then tape-003 after the second', () => {
    expect(getActiveTapeId(state({ collectedTapes: [FIRST_TAPE_ID], completedArcades: [SNAKE_GAME_ID] }))).toBe(SECOND_TAPE_ID);
    expect(
      getActiveTapeId(state({ collectedTapes: [FIRST_TAPE_ID, SECOND_TAPE_ID], completedArcades: [SNAKE_GAME_ID, SHADOW_FIGHT_GAME_ID] })),
    ).toBe(THIRD_TAPE_ID);
  });

  it('is null when every tape is collected', () => {
    expect(
      getActiveTapeId(
        state({
          collectedTapes: [FIRST_TAPE_ID, SECOND_TAPE_ID, THIRD_TAPE_ID],
          completedArcades: [SNAKE_GAME_ID, SHADOW_FIGHT_GAME_ID, DEAD_FREQUENCY_GAME_ID],
        }),
      ),
    ).toBeNull();
  });

  it('returns the first collectable tape in act order when several are open', () => {
    // Tape-001 still on the shelf while an arcade is already recorded: act order wins.
    expect(getActiveTapeId(state({ collectedTapes: [], completedArcades: [SNAKE_GAME_ID, SHADOW_FIGHT_GAME_ID] }))).toBe(FIRST_TAPE_ID);
  });
});
