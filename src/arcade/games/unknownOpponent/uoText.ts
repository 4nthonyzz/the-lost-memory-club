/**
 * LAST EXIT / UNKNOWN OPPONENT: every player-facing line of the game in one place (EN and ES).
 *
 * Edit this file to customize the wording. The phase lines spoken by the opponent live in `narrative.ts`
 * (`PHASE_LINES`), next to the once-per-phase tracker. Nothing here changes a rule, a timing or the score.
 *
 * Narrative frame: the opponent is a possible corrupted reflection of Julian's own movements and memories. The
 * texts stay psychological and ambiguous. They do not name the Archivist or reveal any later story event.
 */
import type { UoLanguage } from './languagePreference';

export interface UoTextTable {
  /** Title of the game (the cabinet marquee and the ready screen): LAST EXIT in every language. */
  readonly title: string;
  readonly pressEnter: string;
  readonly controlsHint: string;
  readonly paused: string;
  /** HUD labels. */
  readonly player: string;
  readonly unknown: string;
  readonly you: string;
  readonly counter: string;
  readonly dodge: string;
  /** Mandatory reveal message (three seconds). */
  readonly revealMessage: string;
  readonly phaseNames: Readonly<Record<'stranger' | 'anomaly' | 'entity' | 'reflection', string>>;
  /** Victory screen. */
  readonly victoryTitle: string;
  readonly returnHint: string;
  /** Defeat screen. */
  readonly defeatTitle: string;
  readonly defeatSubtitle: string;
  readonly defeatHint: string;
  readonly scoreLabel: string;
  /** Polite status lines (screen readers). */
  readonly statusReady: string;
  readonly statusPaused: string;
  readonly statusWon: (score: number) => string;
  readonly statusLost: (score: number) => string;
  readonly statusFighting: (phaseName: string) => string;
  readonly statusLabelYou: string;
  /** Accessible names. */
  readonly groupLabel: string;
  readonly canvasLabel: string;
  readonly controlPanel: string;
  readonly joystick: string;
  readonly buttons: Readonly<Record<'quick' | 'heavy' | 'block', { name: string; aria: string }>>;
}

const EN: UoTextTable = Object.freeze<UoTextTable>({
  title: 'LAST EXIT',
  pressEnter: 'Press Enter to start',
  controlsHint:
    'A/D or \u2190/\u2192 move \u00b7 W or \u2191 jump \u00b7 J/Z/1 quick \u00b7 K/X/2 heavy \u00b7 L/C/3 block \u00b7 Esc exit',
  paused: 'Paused',
  player: 'PLAYER',
  unknown: 'UNKNOWN',
  you: 'YOU',
  counter: 'COUNTER',
  dodge: 'DODGE!',
  revealMessage: 'WHY ARE YOU FIGHTING YOURSELF?',
  phaseNames: Object.freeze({
    stranger: 'The Stranger',
    anomaly: 'The Anomaly',
    entity: 'The Entity',
    reflection: 'The Reflection',
  }),
  victoryTitle: 'OPPONENT DEFEATED. MEMORY RECOVERED.',
  returnHint: 'Esc: return to the arcade',
  defeatTitle: 'THE REFLECTION REMAINS.',
  defeatSubtitle: 'GAME OVER',
  defeatHint: 'Choose Retry or Exit',
  scoreLabel: 'Score',
  statusReady:
    'LAST EXIT. Press Enter to start. A/D or arrows move, W or up arrow jumps, J/Z/1 quick attack, K/X/2 heavy attack, L/C/3 block, Escape exits.',
  statusPaused: 'Paused.',
  statusWon: (score) => `Opponent defeated. Memory recovered. Score ${score} of 100.`,
  statusLost: (score) => `The reflection remains. Score ${score} of 100.`,
  statusFighting: (phaseName) => `Fighting ${phaseName}.`,
  statusLabelYou: 'Opponent label: YOU.',
  groupLabel: 'LAST EXIT',
  canvasLabel:
    'LAST EXIT arena. Press Enter to start. A/D or arrows move, W or up arrow jumps, J/Z/1 quick attack, K/X/2 heavy attack, L/C/3 block, Escape exits. Health, phase and status are announced below.',
  controlPanel: 'Control panel',
  joystick: 'Joystick: A or left arrow left, D or right arrow right, W or up arrow jump',
  buttons: Object.freeze({
    quick: { name: 'QUICK', aria: 'Quick attack (J, Z or 1)' },
    heavy: { name: 'HEAVY', aria: 'Heavy attack (K, X or 2)' },
    block: { name: 'BLOCK', aria: 'Block (L, C or 3)' },
  }),
});

const ES: UoTextTable = Object.freeze<UoTextTable>({
  title: 'LAST EXIT',
  pressEnter: 'Pulsa Enter para empezar',
  controlsHint:
    'A/D o \u2190/\u2192 mover \u00b7 W o \u2191 saltar \u00b7 J/Z/1 r\u00e1pido \u00b7 K/X/2 fuerte \u00b7 L/C/3 bloquear \u00b7 Esc salir',
  paused: 'En pausa',
  player: 'JUGADOR',
  unknown: 'DESCONOCIDO',
  you: 'T\u00da',
  counter: 'CONTRAGOLPE',
  dodge: '\u00a1ESQUIVA!',
  revealMessage: '\u00bfPOR QU\u00c9 EST\u00c1S PELEANDO CONTRA TI MISMO?',
  phaseNames: Object.freeze({
    stranger: 'El Extra\u00f1o',
    anomaly: 'La Anomal\u00eda',
    entity: 'La Entidad',
    reflection: 'El Reflejo',
  }),
  victoryTitle: 'OPONENTE DERROTADO. RECUERDO RECUPERADO.',
  returnHint: 'Esc: volver a las recreativas',
  defeatTitle: 'EL REFLEJO PERMANECE.',
  defeatSubtitle: 'FIN DE LA PARTIDA',
  defeatHint: 'Elige reintentar o salir',
  scoreLabel: 'Puntos',
  statusReady:
    'LAST EXIT. Pulsa Enter para empezar. A/D o flechas mueven, W o flecha arriba salta, J/Z/1 ataque r\u00e1pido, K/X/2 ataque fuerte, L/C/3 bloquea, Escape sale.',
  statusPaused: 'En pausa.',
  statusWon: (score) => `Oponente derrotado. Recuerdo recuperado. Puntos ${score} de 100.`,
  statusLost: (score) => `El reflejo permanece. Puntos ${score} de 100.`,
  statusFighting: (phaseName) => `Peleando contra ${phaseName}.`,
  statusLabelYou: 'Etiqueta del oponente: T\u00da.',
  groupLabel: 'LAST EXIT',
  canvasLabel:
    'Arena de LAST EXIT. Pulsa Enter para empezar. A/D o flechas mueven, W o flecha arriba salta, J/Z/1 ataque r\u00e1pido, K/X/2 ataque fuerte, L/C/3 bloquea, Escape sale. La salud, la fase y el estado se anuncian debajo.',
  controlPanel: 'Panel de control',
  joystick: 'Palanca: A o flecha izquierda, D o flecha derecha, W o flecha arriba para saltar',
  buttons: Object.freeze({
    quick: { name: 'R\u00c1PIDO', aria: 'Ataque r\u00e1pido (J, Z o 1)' },
    heavy: { name: 'FUERTE', aria: 'Ataque fuerte (K, X o 2)' },
    block: { name: 'BLOQUEO', aria: 'Bloquear (L, C o 3)' },
  }),
});

/** The table of a language. Anything but `es` gives English. */
export function uoText(language: UoLanguage | undefined): UoTextTable {
  return language === 'es' ? ES : EN;
}

/** HUD label of the opponent. The engine label is `UNKNOWN` before the reveal and `YOU` after it. */
export function opponentLabelText(label: string, language: UoLanguage | undefined): string {
  const t = uoText(language);
  return label === 'YOU' ? t.you : label === 'UNKNOWN' ? t.unknown : label;
}
