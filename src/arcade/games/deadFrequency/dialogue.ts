/**
 * Dead Frequency dialogue catalog (pure data plus helpers, Req 30.15, 33.14).
 *
 * Dialogue only: five round fragments, three failure lines and three final transmission lines,
 * in English (`en`, the default) and Spanish (`es`). Texts are provisional narrative content
 * owned by the narrative member and are kept verbatim from the spec. No global localization.
 *
 * The selected language lives in a small in-memory, module-level holder so it survives retries
 * within the arcade session. It is never persisted and nothing here reads the browser.
 */

import { DF_PRESENTATION_CONFIG } from './presentationConfig';

export type Language = 'en' | 'es';

export const LANGUAGES: readonly Language[] = Object.freeze(['en', 'es'] as Language[]);
/**
 * Legacy default of the session holder and of `transmission.ts` (English). The Lost Signal default
 * is `DEFAULT_LOST_SIGNAL_LANGUAGE`; the controller switches the holder in a later task, together
 * with the legacy lifecycle and transmission tests that assert English.
 */
export const DEFAULT_LANGUAGE: Language = 'en';
/**
 * DF Lost Signal: the default session language. It comes from
 * `DF_PRESENTATION_CONFIG.narrative.defaultLanguage` ('es' by default, Req 33.19) and is kept here
 * as an alias for existing callers. `presentationConfig.ts` imports nothing from this file, so the
 * import creates no cycle.
 */
export const DEFAULT_LOST_SIGNAL_LANGUAGE: Language = DF_PRESENTATION_CONFIG.narrative.defaultLanguage;

export function isLanguage(value: unknown): value is Language {
  return value === 'en' || value === 'es';
}

/** A round dialogue fragment. The title is the fragment name and is the same in both languages. */
export interface RoundDialogue {
  readonly round: number;
  readonly title: string;
  readonly text: string;
}

export interface DfTexts {
  /** Fragments for rounds 1 to 5, in order. */
  readonly roundDialogue: readonly RoundDialogue[];
  /** Failure lines for errors 1 to 3, in order. */
  readonly failure: readonly string[];
  /** The three final transmission lines (legacy V3 transmission), in order. */
  readonly finalLines: readonly [string, string, string];
}

// NARRATIVE CONFIGURATION (edit here). Canon: Julian Reyes is the player, Sam speaks from Midnight Rentals on
// 89.4 MHz (Tape 03), Maya gives the emergency warning. The generator fails and smoke fills the store. These texts
// must not reveal ARCHIVE-09, FOR J., Maya's forgiveness, Julian's annual return or any unconfirmed death.

const EN: DfTexts = {
  roundDialogue: [
    { round: 1, title: 'First Contact', text: 'Is anyone there? Julian, can you hear me?' },
    { round: 2, title: 'The Counter', text: "The counter line went dead. Don't lose the signal." },
    { round: 3, title: 'The Generator', text: 'Something is wrong with the generator.' },
    { round: 4, title: 'Smoke', text: 'Get out! The smoke is already inside!' },
    { round: 5, title: 'The Last Signal', text: "Julian... hold the signal. Don't lose it." },
  ],
  failure: ["Julian? I can't hear you anymore.", 'Julian, the signal is breaking up! Hurry!', 'Julian... the signal is gone...'],
  finalLines: [
    'Midnight Rentals... eighty-nine point four.',
    'Julian, I can hear you now.',
    "Stay on the signal. I'm still here.",
  ],
};

const ES: DfTexts = {
  roundDialogue: [
    { round: 1, title: 'First Contact', text: '¿Hay alguien ahí? Julian, ¿puedes escucharme?' },
    { round: 2, title: 'The Counter', text: 'La línea del mostrador se cortó. No pierdas la señal.' },
    { round: 3, title: 'The Generator', text: 'Hay algo mal con el generador.' },
    { round: 4, title: 'Smoke', text: '¡Sal de ahí! El humo ya está dentro.' },
    { round: 5, title: 'The Last Signal', text: 'Julian... mantén la señal. No la pierdas.' },
  ],
  failure: ['¿Julian? Ya no te escucho.', '¡Julian, la señal se corta! ¡Date prisa!', 'Julian... la señal se ha ido...'],
  finalLines: [
    'Midnight Rentals... ochenta y nueve punto cuatro.',
    'Julian, ahora sí te escucho.',
    'No pierdas la señal. Sigo aquí.',
  ],
};

function freezeTexts(texts: DfTexts): DfTexts {
  return Object.freeze({
    roundDialogue: Object.freeze(texts.roundDialogue.map((r) => Object.freeze({ ...r }))),
    failure: Object.freeze([...texts.failure]),
    finalLines: Object.freeze([...texts.finalLines]) as readonly [string, string, string],
  });
}

export const DIALOGUE_CATALOG: Readonly<Record<Language, DfTexts>> = Object.freeze({
  en: freezeTexts(EN),
  es: freezeTexts(ES),
});

/** Unknown languages fall back to English text (the previous behavior, kept for callers). */
function textsFor(lang: Language): DfTexts {
  return DIALOGUE_CATALOG[isLanguage(lang) ? lang : DEFAULT_LANGUAGE];
}

// ---------------------------------------------------------------------------
// DF Lost Signal catalog keyed to the recordings (Req 33.19, 33.20)
// ---------------------------------------------------------------------------

export type LostSignalLineId =
  | 'round1'
  | 'round2'
  | 'round3'
  | 'round4'
  | 'round5'
  | 'correct'
  | 'error1'
  | 'error2'
  | 'defeat'
  | 'victory'
  | 'ambient'
  | 'finalWhisper';

export type LineSpeaker = 'maya' | 'julian' | 'sam' | 'unknown';

export interface LostSignalLine {
  readonly id: LostSignalLineId;
  /** Voice slot id (original V3 id). Its EN and ES files are listed in `audioManifest.ts`. */
  readonly recordingId: string;
  /** Speaker id. Ambient and final whispers are shown without a speaker name. */
  readonly speaker: LineSpeaker;
  /** True when subtitles never show the speaker name. */
  readonly anonymous: boolean;
  readonly text: Readonly<Record<Language, string>>;
}

function line(
  id: LostSignalLineId,
  recordingId: string,
  speaker: LineSpeaker,
  es: string,
  en: string,
  anonymous = false,
): LostSignalLine {
  return Object.freeze({ id, recordingId, speaker, anonymous, text: Object.freeze({ es, en }) });
}

/**
 * The voiced lines (subtitles and recordings). The second argument is the ORIGINAL V3 voice slot id, kept because
 * the controller keys its pacing on it; the files of each slot per language are listed in `audioManifest.ts`.
 */
export const LOST_SIGNAL_LINES: readonly LostSignalLine[] = Object.freeze([
  line('round1', 'maya-round-01', 'sam', '¿Hay alguien ahí? Julian, ¿puedes escucharme?', 'Is anyone there? Julian, can you hear me?'),
  line('round2', 'maya-round-02', 'sam', 'La línea del mostrador se cortó. No pierdas la señal.', "The counter line went dead. Don't lose the signal."),
  line('round3', 'julian-round-03', 'sam', 'Hay algo mal con el generador.', 'Something is wrong with the generator.'),
  line('round4', 'sam-round-04', 'maya', '¡Sal de ahí! El humo ya está dentro.', 'Get out! The smoke is already inside!'),
  line('round5', 'maya-round-05', 'sam', 'Julian... mantén la señal. No la pierdas.', "Julian... hold the signal. Don't lose it."),
  line('correct', 'maya-response-ok', 'sam', '¡Funcionó! Te escucho.', 'It worked! I can hear you.'),
  line('error1', 'maya-error-01', 'sam', '¿Julian? Ya no te escucho.', "Julian? I can't hear you anymore."),
  line('error2', 'sam-error-02', 'maya', '¡Julian, la señal se corta! ¡Date prisa!', 'Julian, the signal is breaking up! Hurry!'),
  line('defeat', 'maya-defeat', 'sam', 'Julian... la señal se ha ido...', 'Julian... the signal is gone...'),
  line('victory', 'julian-final', 'sam', 'Julian... ahora te escucho claro. Ochenta y nueve punto cuatro. Quédate conmigo.', 'Julian... I can hear you clearly now. Eighty-nine point four. Stay with me.'),
  line('ambient', 'ambient-whisper', 'unknown', 'Julian...', 'Julian...', true),
  line('finalWhisper', 'final-whisper', 'unknown', 'No debiste responder.', "You shouldn't have answered.", true),
]);

export function lostSignalLine(id: LostSignalLineId): LostSignalLine {
  const found = LOST_SIGNAL_LINES.find((l) => l.id === id);
  if (!found) throw new Error(`Unknown Lost Signal line: ${String(id)}`);
  return found;
}

export function roundLineId(round: number): LostSignalLineId | undefined {
  return Number.isInteger(round) && round >= 1 && round <= 5 ? (`round${round}` as LostSignalLineId) : undefined;
}

/** Subtitle text of a line. Unknown languages use the default language. */
export function lineTextFor(id: LostSignalLineId, lang: Language): string {
  return lostSignalLine(id).text[isLanguage(lang) ? lang : DEFAULT_LOST_SIGNAL_LANGUAGE];
}

/**
 * LEGACY helper of the original Spanish-only V3 layout: the slot id only when the language is `es`. The integrated
 * controller no longer uses it; it asks `hasRecording(slot, lang)` (the EN/ES manifest in `audioManifest.ts`).
 */
export function recordingFor(id: LostSignalLineId, lang: Language): string | null {
  return lang === 'es' ? lostSignalLine(id).recordingId : null;
}

/** The fragment of a round (1 to 5), or undefined for any other round. Unknown languages use English. */
export function dialogueFor(round: number, lang: Language): RoundDialogue | undefined {
  if (!Number.isInteger(round)) return undefined;
  return textsFor(lang).roundDialogue[round - 1];
}

/** The failure line of an error number (1 to 3), or undefined for any other number. */
export function failureDialogueFor(errorCount: number, lang: Language): string | undefined {
  if (!Number.isInteger(errorCount)) return undefined;
  return textsFor(lang).failure[errorCount - 1];
}

/** The three final transmission lines (legacy V3 transmission). */
export function finalLinesFor(lang: Language): readonly [string, string, string] {
  return textsFor(lang).finalLines;
}

// ---------------------------------------------------------------------------
// In-memory session language (no persistence)
// ---------------------------------------------------------------------------

// DF Lost Signal (task 3.19): the session holder defaults to Spanish. The legacy `DEFAULT_LANGUAGE`
// ('en') stays as the fallback of the catalog helpers and of `transmission.ts`.
let currentLanguage: Language = DEFAULT_LOST_SIGNAL_LANGUAGE;
const listeners = new Set<() => void>();

export function getLanguage(): Language {
  return currentLanguage;
}

/** Selects a language. Invalid values are ignored. Subscribers are notified only on change. */
export function setLanguage(lang: Language): void {
  if (!isLanguage(lang) || lang === currentLanguage) return;
  currentLanguage = lang;
  for (const listener of Array.from(listeners)) listener();
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Back to the default language (Spanish, Req 33.19; explicit use and test isolation). Notifies on change. */
export function resetLanguage(): void {
  setLanguage(DEFAULT_LOST_SIGNAL_LANGUAGE);
}
