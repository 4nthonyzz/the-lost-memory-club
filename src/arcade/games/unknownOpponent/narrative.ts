/**
 * UNKNOWN OPPONENT narrative catalog (pure, provisional, separate from combat logic).
 * Only types are shared with the engine. The once-per-run phase dialogue tracker reads three state fields
 * (session, enemyPhase, reveal) and never writes them. Voice and Subtitle delivery live in narrativeDelivery.ts.
 * No line names or hints at The Archivist (secret ending only).
 */

import type { EnemyPhase, UnknownOpponentState } from './config';

export type Language = 'en' | 'es';

export interface PhaseLine {
  readonly en: string;
  readonly es: string;
}

/** Lines shown when a phase begins. The Stranger (first phase) has none. */
export const PHASE_LINES: Readonly<Partial<Record<EnemyPhase, PhaseLine>>> = Object.freeze({
  anomaly: Object.freeze({
    es: 'Una noche m\u00e1s. Eso fue lo que prometiste.',
    en: 'One more night. That\u2019s what you promised.',
  }),
  entity: Object.freeze({
    es: 'El espejo recuerda tus movimientos.',
    en: 'The mirror remembers your movements.',
  }),
  reflection: Object.freeze({
    es: '\u00bfPor qu\u00e9 est\u00e1s peleando contra ti mismo?',
    en: 'Why are you fighting yourself?',
  }),
});

/** Line for a phase in a language (Spanish for 'es', English otherwise), or null for The Stranger. */
export function phaseLineFor(phase: EnemyPhase, lang: Language): string | null {
  const line = PHASE_LINES[phase];
  return line === undefined ? null : lang === 'es' ? line.es : line.en;
}

/** Phases that have a line (The Stranger has none). */
export type DialoguePhase = Exclude<EnemyPhase, 'stranger'>;

/** One phase line to deliver. The language is chosen by the delivery at delivery time. */
export interface PhaseDialogue {
  /** Stable id, one per phase (also used as the Subtitle id and the voice line id). */
  readonly id: string;
  readonly phase: DialoguePhase;
  readonly line: PhaseLine;
}

/** The part of the engine state the tracker reads. */
export type PhaseDialogueInput = Pick<UnknownOpponentState, 'session' | 'enemyPhase' | 'reveal'>;

export interface PhaseDialogueTracker {
  /**
   * The line to deliver for this state, or null. A line is returned when the run is playing and the state is in
   * The Anomaly, The Entity, or the Reflection reveal (started), and that phase has not spoken yet in this run.
   * Repeated calls for the same phase return null.
   */
  next(state: Readonly<PhaseDialogueInput>): PhaseDialogue | null;
  /** Phase-start notification: the line of `phase` the first time, null afterwards and always for The Stranger. */
  accept(phase: EnemyPhase): PhaseDialogue | null;
  hasDelivered(phase: EnemyPhase): boolean;
  /** Forgets every delivered phase (Retry). */
  reset(): void;
}

/** Pure bookkeeping: a closure over a set of phases, no timers and no side effects. */
export function createPhaseDialogueTracker(): PhaseDialogueTracker {
  const delivered = new Set<EnemyPhase>();

  function accept(phase: EnemyPhase): PhaseDialogue | null {
    const line = PHASE_LINES[phase];
    if (line === undefined || delivered.has(phase)) return null;
    delivered.add(phase);
    return Object.freeze({ id: `uo-line-${phase}`, phase: phase as DialoguePhase, line });
  }

  return {
    accept,
    next(state) {
      if (state.session !== 'playing') return null;
      const phase: EnemyPhase =
        state.reveal.started || state.enemyPhase === 'reflection' ? 'reflection' : state.enemyPhase;
      return accept(phase);
    },
    hasDelivered: (phase) => delivered.has(phase),
    reset() {
      delivered.clear();
    },
  };
}

export const VICTORY_TITLE = 'MEMORY RECOVERED';
export const DEFEAT_TITLE = 'YOU LOST THE MEMORY';
export const PHOTO_PLACEHOLDER_TEXT =
  'PLACEHOLDER PHOTOGRAPH: Leo, Maya, Sam and Julian at Midnight Rentals (development only)';
export const PHOTO_UNAVAILABLE_TEXT = 'Photograph unavailable.';

export interface RewardInput {
  photograph?: { src?: string; alt: string; placeholder?: boolean };
  standalone: boolean;
}

export interface RewardPresentation {
  readonly kind: 'photograph' | 'placeholder' | 'unavailable';
  readonly text: string;
  readonly src?: string;
}

/**
 * What the victory screen shows: the supplied photograph, the development placeholder (standalone
 * only), or "Photograph unavailable.". Only used on a win; the view never calls it on a loss.
 */
export function rewardPresentation(input: RewardInput): RewardPresentation {
  const photo = input.photograph;
  if (photo !== undefined && photo.alt.length > 0) {
    const out: RewardPresentation =
      photo.src !== undefined
        ? { kind: 'photograph', text: photo.alt, src: photo.src }
        : { kind: 'photograph', text: photo.alt };
    return Object.freeze(out);
  }
  if (input.standalone) return Object.freeze({ kind: 'placeholder', text: PHOTO_PLACEHOLDER_TEXT });
  return Object.freeze({ kind: 'unavailable', text: PHOTO_UNAVAILABLE_TEXT });
}
