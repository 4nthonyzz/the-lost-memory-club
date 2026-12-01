import { DEAD_FREQUENCY_GAME_ID, SHADOW_FIGHT_GAME_ID, SNAKE_GAME_ID } from './core/contracts';
import type { RescuedFriends } from './world/worldTypes';

/** App-level mapping from a completed arcade game to the friend it rescues. The world only sees the resulting flags. */
export const RESCUE_GAME_BY_FRIEND = Object.freeze({
  maya: SNAKE_GAME_ID,
  leo: SHADOW_FIGHT_GAME_ID,
  sam: DEAD_FREQUENCY_GAME_ID,
} as const);

/**
 * Derives the rescued-friend flags from `state.completedArcades`. Pure and read-only: unknown ids are ignored, and a
 * missing or malformed list (not an array) yields nobody rescued.
 */
export function deriveRescuedFlags(completed: readonly string[] | null | undefined): RescuedFriends {
  const list = Array.isArray(completed) ? completed : [];
  return {
    maya: list.includes(RESCUE_GAME_BY_FRIEND.maya),
    leo: list.includes(RESCUE_GAME_BY_FRIEND.leo),
    sam: list.includes(RESCUE_GAME_BY_FRIEND.sam),
  };
}
