import type { GameState } from './contracts';
import { ACT_LINKS, isTapePhotoCaptured, type ActLink } from './progression';

export type CabinetStatus = 'locked' | 'ready' | 'rescued';

export type LockReason = 'missing-tape' | 'missing-clue' | 'missing-polaroid' | 'previous-cabinet';

export interface CabinetRescueState {
  readonly gameId: string;
  readonly act: 1 | 2 | 3;
  readonly tapeId: string;
  readonly status: CabinetStatus;
  /** Present only when status is 'locked'. */
  readonly lockReason?: LockReason;
}

/**
 * The first unmet condition for one act's cabinet, in the same order `canUnlockArcade` checks them.
 * Null if all are met.
 */
function lockReasonFor(state: GameState, link: ActLink): LockReason | null {
  if (!state.collectedTapes.includes(link.tapeId)) return 'missing-tape';
  if (!state.discoveredClues.includes(link.clueId)) return 'missing-clue';
  if (!isTapePhotoCaptured(state, link.tapeId)) return 'missing-polaroid';
  const index = ACT_LINKS.findIndex((entry) => entry.gameId === link.gameId);
  if (index > 0 && !state.completedArcades.includes(ACT_LINKS[index - 1]!.gameId)) return 'previous-cabinet';
  return null;
}

/** One cabinet's derived, read-only rescue state. Never mutates state. Null for an unknown game id. */
export function cabinetStatus(state: GameState, gameId: string): CabinetRescueState | null {
  const link = ACT_LINKS.find((entry) => entry.gameId === gameId);
  if (!link) return null;
  if (state.completedArcades.includes(gameId)) {
    return { gameId, act: link.act, tapeId: link.tapeId, status: 'rescued' };
  }
  const reason = lockReasonFor(state, link);
  if (reason !== null) return { gameId, act: link.act, tapeId: link.tapeId, status: 'locked', lockReason: reason };
  // No unmet condition and not completed: canUnlockArcade(state, gameId) is true.
  return { gameId, act: link.act, tapeId: link.tapeId, status: 'ready' };
}

/** Every cabinet's rescue state, in ACT_LINKS order. */
export function cabinetStatuses(state: GameState): readonly CabinetRescueState[] {
  return ACT_LINKS.map((link) => cabinetStatus(state, link.gameId)!);
}
