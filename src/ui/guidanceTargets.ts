/**
 * player-guidance 1.1: which pickup the player needs next. Pure; the App passes the results to the world as props,
 * so the world never imports progression.
 */
import type { GameState, WorldTapeId } from '../core/contracts';
import { ACT_LINKS, canCollectSecretBox, canCollectTape } from '../core/progression';

type GuidanceInput = Pick<GameState, 'collectedTapes' | 'completedArcades'>;

/**
 * The first tape in ACT_LINKS order (Tape 01, 02, 03) that is not yet collected and whose chain makes it the
 * current step: `canCollectTape` is true only for an uncollected tape whose previous arcade is won, so a later tape
 * is never active (or visible on the shelf) before the earlier cabinet is won. Null when no tape can be taken
 * now, including after all three are collected.
 */
export function deriveActiveTapeId(state: GuidanceInput): WorldTapeId | null {
  for (const link of ACT_LINKS) {
    if (canCollectTape(state as GameState, link.tapeId)) return link.tapeId as WorldTapeId;
  }
  return null;
}

/** True while the FOR J. box is visible and not yet collected (same rule that shows it in the world). */
export function deriveForJActive(state: GameState): boolean {
  return canCollectSecretBox(state);
}
