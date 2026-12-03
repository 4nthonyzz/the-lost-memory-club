/**
 * DEAD FREQUENCY interface text, English and Spanish (EDIT HERE).
 *
 * Narrative lines (subtitles of the voices, round fragments, finale lines) live in `dialogue.ts`. This file holds
 * the on-device labels, the compact control help, and the Spanish live-region status text used by the integrated
 * cabinet. The original English status helpers in `deadFrequencyController.ts` stay the English source of truth;
 * the Spanish text below translates them phrase by phrase, so both languages always describe the same state.
 *
 * Pure module: no DOM, no timers.
 */

import type { DeadFrequencyConfig, DeadFrequencyState } from './config';
import { DEFAULT_DEAD_FREQUENCY_CONFIG, INCOMPLETE_HINT } from './config';
import type { Language } from './dialogue';
import {
  INSTRUCTION_FIND,
  INSTRUCTION_HOLD,
  INSTRUCTION_LISTEN,
  INSTRUCTION_RECOVERED,
  INSTRUCTION_REPEAT,
  INSTRUCTION_UNSTABLE,
  INSTRUCTION_WARNING,
  radioModelFor,
} from './radioModel';

export interface DfUiText {
  readonly subtitles: string;
  readonly exit: string;
  readonly retry: string;
  readonly back: string;
  readonly paused: string;
  readonly start: string;
  readonly readyPrompt: string;
  /** Compact control help shown once under the radio. */
  readonly controls: string;
  readonly knobLabel: string;
  readonly knobAria: string;
  readonly clear: string;
  readonly round: string;
  readonly score: string;
  readonly screenAria: (mhz: string) => string;
  readonly groupAria: string;
}

export const DF_UI_TEXT: Readonly<Record<Language, DfUiText>> = Object.freeze({
  en: Object.freeze({
    subtitles: 'Subtitles',
    exit: 'EXIT',
    retry: 'RETRY',
    back: 'RETURN TO THE ARCADE',
    paused: 'PAUSED - click or focus the game to resume',
    start: 'Start',
    readyPrompt: 'Press Enter to start.',
    controls: 'Knob: drag, A/D, or ← → (Shift = big steps) · W/S or ↑ ↓ = fine 0.1 MHz · Tones: 1-4 or pads · Backspace undo · C clear · R repeat · Enter transmit',
    knobLabel: 'TUNING',
    knobAria: 'Tuning',
    clear: 'CLEAR',
    round: 'ROUND',
    score: 'SCORE',
    screenAria: (mhz: string) => `Signal screen. Tuned to ${mhz} MHz.`,
    groupAria: 'DEAD FREQUENCY radio',
  }),
  es: Object.freeze({
    subtitles: 'Subtítulos',
    exit: 'SALIR',
    retry: 'REINTENTAR',
    back: 'VOLVER AL ARCADE',
    paused: 'EN PAUSA - haz clic o enfoca el juego para continuar',
    start: 'Empezar',
    readyPrompt: 'Pulsa Intro para empezar.',
    controls: 'Perilla: arrastra, A/D o ← → (Mayús = pasos grandes) · W/S o ↑ ↓ = ajuste fino 0,1 MHz · Tonos: 1-4 o botones · Retroceso deshace · C borra · R repite · Intro transmite',
    knobLabel: 'SINTONÍA',
    knobAria: 'Sintonía',
    clear: 'BORRAR',
    round: 'RONDA',
    score: 'PUNTOS',
    screenAria: (mhz: string) => `Pantalla de señal. Sintonizado en ${mhz} MHz.`,
    groupAria: 'Radio DEAD FREQUENCY',
  }),
});

export function dfUiText(lang: Language): DfUiText {
  return DF_UI_TEXT[lang === 'en' ? 'en' : 'es'];
}

/** Spanish sound captions (the controller emits the English bracketed captions). */
const ES_CAPTIONS: Readonly<Record<string, string>> = Object.freeze({
  '[heartbeat]': '[latido]',
  '[bell]': '[campana]',
  '[beep]': '[pitido]',
  '[melody]': '[melodía]',
  '[static]': '[estática]',
  '[signal locked]': '[señal fijada]',
  '[signal mismatch]': '[señal incorrecta]',
  '[signal drift]': '[la señal se desplaza]',
  '[signal shifted]': '[la señal se ha movido]',
  '[connection lost]': '[conexión perdida]',
  '[signal lost]': '[señal perdida]',
  '[message recovered]': '[mensaje recuperado]',
  '[breathing]': '[respiración]',
  '[whispers]': '[susurros]',
  '[storm]': '[tormenta]',
  '[unknown presence]': '[presencia desconocida]',
  '[direct communication]': '[comunicación directa]',
  '[ghost signal]': '[señal fantasma]',
  '[manifestation]': '[manifestación]',
  '[heavy breathing]': '[respiración agitada]',
  '[entity breathing]': '[algo respira]',
  '[knocking]': '[golpes]',
  '[urgent knocking]': '[golpes urgentes]',
  '[footsteps]': '[pasos]',
  '[whisper]': '[susurro]',
  '[ambient whisper]': '[susurro]',
  '[distant laugh]': '[risa lejana]',
  '[door creak]': '[crujido de puerta]',
  '[disconnect]': '[desconexión]',
  '[final tone]': '[tono final]',
});

/** A sound caption in the given language. Unknown captions are returned unchanged. */
export function captionText(text: string, lang: Language): string {
  return lang === 'es' ? (ES_CAPTIONS[text] ?? text) : text;
}

/** Spanish phrases of the engine messages, hints, phase labels and instructions (English text -> Spanish). */
const ES_PHRASES: Readonly<Record<string, string>> = Object.freeze({
  READY: 'LISTO',
  'SIGNAL STABILIZED': 'SEÑAL ESTABILIZADA',
  'CONNECTION TERMINATED': 'CONEXIÓN TERMINADA',
  TUNING: 'SINTONIZANDO',
  'SIGNAL LOCKED': 'SEÑAL FIJADA',
  'STAND BY': 'ESPERA',
  LISTENING: 'ESCUCHANDO',
  'SIGNAL MISMATCH': 'SEÑAL INCORRECTA',
  'YOUR TURN': 'TU TURNO',
  'MESSAGE RECOVERED': 'MENSAJE RECUPERADO',
  CHECKING: 'COMPROBANDO',
  'CONNECTION UNSTABLE — LAST CHANCE': 'CONEXIÓN INESTABLE — ÚLTIMA OPORTUNIDAD',
  'CONNECTION LOST': 'CONEXIÓN PERDIDA',
  [INCOMPLETE_HINT]: 'INTRODUCE TODOS LOS TONOS',
  [INSTRUCTION_WARNING]: 'AVISO — LA SEÑAL SE DESPLAZA.',
  [INSTRUCTION_UNSTABLE]: 'CONEXIÓN INESTABLE.',
  [INSTRUCTION_HOLD]: 'MANTÉN LA FRECUENCIA.',
  [INSTRUCTION_FIND]: 'BUSCA LA SEÑAL MÁS FUERTE.',
  [INSTRUCTION_LISTEN]: 'ESCUCHA LA TRANSMISIÓN.',
  [INSTRUCTION_REPEAT]: 'REPITE LA SECUENCIA.',
  [INSTRUCTION_RECOVERED]: 'MENSAJE RECUPERADO.',
});

/** Spanish of a known English phrase; unknown text is returned unchanged. */
export function esPhrase(text: string): string {
  return ES_PHRASES[text] ?? text;
}

const NO_EFFECTS = Object.freeze({ reducedMotion: false, reducedDistortion: false });

function phaseLabelEs(state: Readonly<DeadFrequencyState>): string {
  if (state.session === 'ready') return 'LISTO';
  if (state.session === 'won') return 'SEÑAL ESTABILIZADA';
  if (state.session === 'lost') return 'CONEXIÓN TERMINADA';
  switch (state.phase) {
    case 'tuning':
      return 'SINTONIZANDO';
    case 'stabilized':
      return 'SEÑAL FIJADA';
    case 'listening':
      return state.manifestation !== null ? 'ESPERA' : 'ESCUCHANDO';
    case 'interference':
      return esPhrase(state.message ?? 'SIGNAL MISMATCH');
    case 'answering':
      return 'TU TURNO';
    case 'roundComplete':
      return 'MENSAJE RECUPERADO';
    default:
      return 'COMPROBANDO';
  }
}

/**
 * Spanish live-region status, the counterpart of `statusText` in the controller (same states, same content).
 * English callers keep using `statusText` directly.
 */
export function statusTextEs(
  state: Readonly<DeadFrequencyState>,
  paused: boolean,
  config: Pick<DeadFrequencyConfig, 'clarityFalloffSteps' | 'lockThreshold' | 'dialogueMinMs'> = DEFAULT_DEAD_FREQUENCY_CONFIG,
): string {
  if (state.session === 'ready') return 'Listo. Pulsa Intro para empezar.';
  if (state.session === 'won') return `Señal estabilizada. Puntos ${state.score}.`;
  if (state.session === 'lost') return `Conexión terminada. Puntos ${state.score}.`;
  if (paused) return 'En pausa. Enfoca o haz clic en el juego para continuar.';
  const raw =
    state.session === 'playing'
      ? radioModelFor(state, 'en', NO_EFFECTS, { ...DEFAULT_DEAD_FREQUENCY_CONFIG, ...config }).instruction
      : '';
  const instruction = raw === '' ? null : esPhrase(raw);
  if (state.phase === 'tuning') {
    const note = state.message !== null ? ` ${esPhrase(state.message)}.` : '';
    return `Sintonizando.${note} ${instruction ?? ''}`.trimEnd();
  }
  if (state.phase === 'roundComplete' && state.dialogue !== null) {
    const ready = state.dialogue.elapsedMs >= config.dialogueMinMs;
    const head = `Mensaje recuperado. Ronda ${state.round} de 5. Puntos ${state.score}.`;
    return `${head}${ready ? ' Pulsa Intro para continuar.' : ''}`;
  }
  const label = phaseLabelEs(state);
  let text = `${label}. Ronda ${state.round} de 5. Puntos ${state.score}. Errores ${state.errors} de 3.`;
  if (state.message !== null && esPhrase(state.message) !== label) text += ` ${esPhrase(state.message)}.`;
  if (state.hint !== null) text += ` ${esPhrase(state.hint)}.`;
  if (instruction !== null) text += ` ${instruction}`;
  return text;
}

/** Spanish live-region text of the victory or defeat presentation (counterpart of `finaleStatusText`). */
export function finaleStatusTextEs(view: { readonly kind: 'victory' | 'defeat'; readonly complete: boolean; readonly stepId: string }, score: number): string {
  if (view.kind === 'victory') {
    if (view.complete) return `Transmisión finalizada. Puntos ${score} de 100. Vuelve al arcade.`;
    return view.stepId === 'silence' ? 'Transmisión. Silencio.' : 'Transmisión.';
  }
  if (view.complete) return `Señal perdida. Puntos ${score}.`;
  return 'Conexión terminada.';
}
