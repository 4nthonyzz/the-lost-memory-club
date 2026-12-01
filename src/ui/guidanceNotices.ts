/**
 * player-guidance 3.4 to 3.9: pure decisions for the onboarding Notices. The App owns the queue as component state
 * and shows Notices through its existing 3.5 s notice mechanism; nothing here touches persistent state.
 */
import { ACT_LINKS, isTapePhotoCaptured } from '../core/progression';
import type { GameState } from '../core/contracts';

export type GuidanceNoticeId = 'introClosed' | 'ejectedNoPolaroid' | 'boxAppeared';

/** Adds `id` unless it is already waiting, so a moment is announced once. */
export function enqueueNotice(queue: readonly GuidanceNoticeId[], id: GuidanceNoticeId): readonly GuidanceNoticeId[] {
  return queue.includes(id) ? queue : [...queue, id];
}

/** Removes `id` from the queue (the notice was shown, or its moment no longer applies). */
export function dequeueNotice(queue: readonly GuidanceNoticeId[], id: GuidanceNoticeId): readonly GuidanceNoticeId[] {
  return queue.includes(id) ? queue.filter((entry) => entry !== id) : queue;
}

/** The next Notice to show: the oldest waiting one, and never while any overlay (or the play screen) is open. */
export function nextNotice(queue: readonly GuidanceNoticeId[], overlayOpen: boolean): GuidanceNoticeId | null {
  return overlayOpen ? null : queue[0] ?? null;
}

/**
 * The intro Notice is armed when the opening sequence closes during this session (phase 3 reached by the timer or by
 * skipping) on a fresh run, meaning Tape 01 is not collected. A save that was loaded after the intro never arms it.
 */
export function shouldArmIntroNotice(introWasActive: boolean, introActive: boolean, introPhase: number, state: GameState): boolean {
  return introWasActive && !introActive && introPhase === 3 && state.collectedTapes.length === 0;
}

/**
 * The ejected Notice is armed when a story tape (Tape 01 to 03) is closed and its Polaroid is not captured. ARCHIVE-09
 * has no Polaroid and is never in ACT_LINKS, so it never arms the Notice.
 */
export function shouldArmEjectedNotice(state: GameState, tapeId: string | null): boolean {
  if (tapeId === null || !ACT_LINKS.some((link) => link.tapeId === tapeId)) return false;
  return !isTapePhotoCaptured(state, tapeId);
}
