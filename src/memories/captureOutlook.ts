import type { GameState } from '../core/contracts';
import { gameReducer } from '../core/gameReducer';
import { ACT_LINKS, canUnlockArcade, isTapePhotoCaptured } from '../core/progression';
import type { Language } from './i18n';
import { objectiveLine } from './storyFlow';

export interface CaptureOutlook {
  /** True when storing this tape's Polaroid would make its linked cabinet playable. */
  willUnlockArcade: boolean;
  /** The next objective after the capture. Only shown when willUnlockArcade is false. */
  nextStepHint: string;
}

/**
 * Pure preview of what capturing the current tape's Polaroid would change. It runs the real reducer on a
 * copy of the state (no dispatch, no storage), so the confirmation text always follows the real unlock rule.
 */
export function captureOutlook(state: GameState, tapeId: string, language: Language): CaptureOutlook {
  const link = ACT_LINKS.find((entry) => entry.tapeId === tapeId);
  if (!link) return { willUnlockArcade: false, nextStepHint: objectiveLine(state, language) };
  const after = gameReducer(state, { type: 'PHOTO_CAPTURED', tapeId, photoId: `${tapeId}-memory` });
  const willUnlockArcade = canUnlockArcade(after, link.gameId);
  // Polaroid first: the capture window opens before the clue moment. The photo is kept, and the clue completes the unlock.
  if (!willUnlockArcade && isTapePhotoCaptured(after, tapeId) && !after.discoveredClues.includes(link.clueId)) {
    const es = language === 'es';
    return { willUnlockArcade, nextStepHint: es ? 'Sigue reproduciendo la cinta: la pista es lo \u00faltimo que falta.' : 'Keep the tape playing: the clue is the last thing missing.' };
  }
  return { willUnlockArcade, nextStepHint: objectiveLine(after, language) };
}
