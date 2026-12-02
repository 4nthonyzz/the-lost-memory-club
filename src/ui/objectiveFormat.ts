import { MEMORY_ID, SECRET_BOX_ID, type GameState } from '../core/contracts';
import { ACT_LINKS, canCollectSecretBox, isTapePhotoCaptured } from '../core/progression';
import { getFlowStrings } from './flowStrings';
import type { Language } from './preferences';

/**
 * Which objective step the player is on, derived from state the same way `objectiveLine` walks it.
 * Only the steps this formatter touches are named; everything else is 'other'.
 */
type ObjectiveStep = 'tokens' | 'tape' | 'archive-or-box-both' | 'archive-only' | 'box-only' | 'other';

function objectiveStep(state: GameState): ObjectiveStep {
  if (state.collectedTapes.length > 0 && state.arcadeTokens === 0 && state.completedArcades.length < 3) return 'tokens';
  for (const link of ACT_LINKS) {
    if (!state.collectedTapes.includes(link.tapeId)) return 'tape';
    if (!state.discoveredClues.includes(link.clueId)) return 'other';
    if (!isTapePhotoCaptured(state, link.tapeId)) return 'other';
    if (!state.completedArcades.includes(link.gameId)) return 'other';
  }
  const boxCollected = state.collectedSecrets.includes(SECRET_BOX_ID);
  if (!state.restoredMemories.includes(MEMORY_ID)) {
    if (boxCollected) return 'archive-only';
    return canCollectSecretBox(state) ? 'archive-or-box-both' : 'other';
  }
  return boxCollected ? 'other' : 'box-only';
}

/** Pickup is F in the world, so the objective banner must not say [E] for tokens, tapes and the FOR J. box. */
function pickupKey(line: string): string {
  return line.replace(/\[E\]\s*$/, '[F]');
}

/**
 * Adjusts the raw objective line for display. Pickup steps (tokens, Tape 1-3, FOR J. box) end in [F]
 * instead of [E]. The FOR J. steps say truthfully that the box and ARCHIVE-09 are both needed for the
 * third ending, in either order, and show only what remains. Other lines pass through unchanged.
 * Idempotent: the result depends only on `state` and on whether `rawLine` is a line of that step.
 */
export function formatObjective(state: GameState, rawLine: string, language: Language): string {
  const text = getFlowStrings(language).objective;
  switch (objectiveStep(state)) {
    case 'tokens':
    case 'tape':
      return pickupKey(rawLine);
    case 'archive-or-box-both':
      return rawLine.startsWith('4.') ? text.forJBoth : rawLine;
    case 'archive-only':
      return rawLine.startsWith('4.') ? text.forJArchiveOnly : rawLine;
    case 'box-only':
      return rawLine.startsWith('5.') ? text.forJBoxOnly : rawLine;
    default:
      return rawLine;
  }
}
