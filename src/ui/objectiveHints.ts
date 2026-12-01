/**
 * player-guidance 3.1: truthful key hints for the objective line. `objectiveLine` (src/memories/storyFlow.ts, off
 * limits for this feature) writes [E] on its pickup steps, but tapes, tokens and the FOR J. box are picked up with [F].
 * This ui-owned wrapper keeps the memories text and corrects only those steps. It mirrors the step order of
 * `objectiveLine`, so every other line passes through unchanged.
 */
import { SECRET_BOX_ID, type GameState } from '../core/contracts';
import { ACT_LINKS, isTapePhotoCaptured } from '../core/progression';
import { MEMORY_ID } from '../core/contracts';
import type { Language } from './preferences';

const BOX_STEP: Readonly<Record<Language, string>> = {
  en: '5. Pick up the FOR J. box on the counter beside the TV [F]',
  es: '5. Recoge la caja FOR J. sobre el mostrador junto al televisor [F]',
};

const swapKey = (line: string): string => line.replace(/ \[E\]$/, ' [F]');

/** True while the current step is "find a token" (the same condition `objectiveLine` tests first). */
function isTokenStep(state: GameState): boolean {
  return state.collectedTapes.length > 0 && state.arcadeTokens === 0 && state.completedArcades.length < 3;
}

/** True while the current step is "search for the next tape" (first unfinished act is missing its tape). */
function isTapeStep(state: GameState): boolean {
  const open = ACT_LINKS.find(
    (link) =>
      !state.collectedTapes.includes(link.tapeId) ||
      !state.discoveredClues.includes(link.clueId) ||
      !isTapePhotoCaptured(state, link.tapeId) ||
      !state.completedArcades.includes(link.gameId),
  );
  return open !== undefined && !state.collectedTapes.includes(open.tapeId);
}

/** True while the current step is the FOR J. box (archive restored, box not yet collected). */
function isBoxStep(state: GameState): boolean {
  return (
    ACT_LINKS.every((link) => state.completedArcades.includes(link.gameId) && state.collectedTapes.includes(link.tapeId)) &&
    state.restoredMemories.includes(MEMORY_ID) &&
    !state.collectedSecrets.includes(SECRET_BOX_ID)
  );
}

/**
 * Returns `base` (the `objectiveLine` text) with the pickup key fixed to [F]. The box step is replaced with a
 * ui-owned line because the original also says to "replay ARCHIVE-09", which does not pick the box up.
 */
export function withPickupKeys(state: GameState, base: string, language: Language): string {
  if (isTokenStep(state)) return swapKey(base);
  if (isTapeStep(state)) return swapKey(base);
  if (isBoxStep(state)) return BOX_STEP[language];
  return base;
}
