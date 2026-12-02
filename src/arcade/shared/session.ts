/**
 * Pure session-state helpers shared by all arcade engines.
 * No React, DOM, Canvas or WebAudio dependencies.
 */

export type SessionState = 'ready' | 'playing' | 'won' | 'lost';

/** The only legal transitions: ready->playing, playing->won, playing->lost, won->ready, lost->ready. */
const LEGAL_TRANSITIONS: Readonly<Record<SessionState, readonly SessionState[]>> = {
  ready: ['playing'],
  playing: ['won', 'lost'],
  won: ['ready'],
  lost: ['ready'],
};

export const MIN_SCORE = 0;
export const MAX_SCORE = 100;

/** Returns true only for the five legal session transitions. Self-transitions are illegal. */
export function canTransition(from: SessionState, to: SessionState): boolean {
  return LEGAL_TRANSITIONS[from].includes(to);
}

/** A session is terminal once it is won or lost (gameplay input and ticks no longer change it). */
export function isTerminal(state: SessionState): boolean {
  return state === 'won' || state === 'lost';
}

/**
 * Clamps a score to an integer in 0..100.
 * Rule: NaN -> 0, +Infinity -> 100, -Infinity -> 0, fractions are floored
 * (so 99.9 -> 99), then the result is limited to 0..100.
 */
export function clampScore(value: number): number {
  if (Number.isNaN(value)) return MIN_SCORE;
  if (value >= MAX_SCORE) return MAX_SCORE;
  if (value <= MIN_SCORE) return MIN_SCORE;
  return Math.floor(value);
}
