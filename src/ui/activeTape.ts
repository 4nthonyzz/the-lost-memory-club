/**
 * The tape the world beacon points at. Pure: derived from GameState, never stored.
 *
 * Rule: the first tape in ACT_LINKS order for which `canCollectTape` is true. This is the same predicate the App uses to
 * build `availableWorldTapes` (which filters the targetable and rendered world tapes), so the active tape is always the
 * first entry of that list and the beacon can never point at a hidden tape.
 */
import { WORLD_TAPE_IDS, type GameState, type WorldTapeId } from '../core/contracts';
import { ACT_LINKS, canCollectTape } from '../core/progression';

function isWorldTapeId(id: string): id is WorldTapeId {
  return (WORLD_TAPE_IDS as readonly string[]).includes(id);
}

export function getActiveTapeId(state: GameState): WorldTapeId | null {
  for (const link of ACT_LINKS) {
    if (canCollectTape(state, link.tapeId) && isWorldTapeId(link.tapeId)) return link.tapeId;
  }
  return null;
}
