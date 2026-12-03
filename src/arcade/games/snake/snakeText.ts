/**
 * SNAKE.EXE player-facing text, English and Spanish, in one table (pure data, no side effects).
 *
 * This module is the single source of every string the custom Snake shows or announces. The original
 * English constants (`TEXT`, `LOSS_REASON_TEXT`, `FINALE_TEXT`, `SNAKE_MESSAGES`, `CABINET_TEXT`) are
 * derived from the English column, so no sentence exists twice. The language comes from the host
 * application's preferences; nothing here reads the browser or stores anything.
 *
 * Narrative canon (target project): the player is Julian Reyes, the location is Midnight Rentals,
 * the collected fragments are edited memories, the ghost serpent is a corrupted memory, and the
 * impossible date is 31-09-98. Nothing here may reveal the contents of FOR J., Maya's forgiveness, the
 * cause of the fire, Julian's yearly return, the nature of ARCHIVE-09, The Archivist, or imply that
 * Maya, Leo or Sam died.
 */

export type SnakeLanguage = 'en' | 'es';

export const SNAKE_LANGUAGES: readonly SnakeLanguage[] = Object.freeze(['en', 'es'] as SnakeLanguage[]);

export function isSnakeLanguage(value: unknown): value is SnakeLanguage {
  return value === 'en' || value === 'es';
}

/** Fragment counts that raise a milestone system message. */
export const MESSAGE_FRAGMENTS: readonly number[] = Object.freeze([3, 5, 7, 9, 10]);

export interface SnakeTextTable {
  readonly overlay: {
    readonly readyTitle: string;
    readonly readyStart: string;
    readonly readyMove: string;
    readonly paused: string;
    readonly wonTitle: string;
    readonly lostTitle: string;
    readonly endHint: string;
    readonly ghostWarning: string;
    readonly ghostArmPending: string;
    readonly ghostLethal: string;
  };
  readonly lossReason: {
    readonly wall: string;
    readonly self: string;
    readonly ghost: string;
    readonly boardFull: string;
  };
  readonly hud: {
    readonly score: string;
    readonly fragments: string;
    readonly phase: string;
    readonly corruption: string;
  };
  readonly finale: {
    readonly breach: string;
    readonly corruption: string;
    readonly collapse: string;
    readonly failure: string;
    readonly recovering: string;
    readonly revealTitle: string;
    readonly collapseCaption: string;
    /** The impossible date, identical in both languages. */
    readonly revealDate: string;
    readonly revealSentence: string;
    /** Live-region sentence for the reveal. `{text}` is replaced by the reveal text. */
    readonly announcement: string;
    /** Live-region sentence when a real code is shown. `{text}` is replaced by the code. */
    readonly announcementCode: string;
    readonly placeholderSuffix: string;
  };
  readonly messages: Readonly<Record<number, string>>;
  readonly status: {
    readonly ready: string;
    readonly won: string;
    readonly lost: string;
    readonly paused: string;
    /** Placeholders: {score} {fragments} {goal} {phase}. */
    readonly playing: string;
    readonly warning: string;
    readonly danger: string;
    readonly frozen: string;
  };
  readonly captions: Readonly<Record<string, string>>;
  readonly cabinet: {
    readonly marquee: string;
    readonly subtitle: string;
    readonly joystickLabel: string;
    readonly startLabel: string;
    readonly keysPlate: string;
    /** Plate when the host menu started the run (no START button on the cabinet). */
    readonly keysPlateMoveOnly: string;
    readonly panelLabel: string;
    readonly pads: { readonly up: string; readonly down: string; readonly left: string; readonly right: string };
    readonly groupLabel: string;
    readonly boardLabel: string;
    readonly skip: string;
    readonly skipTitle: string;
  };
}

const EN: SnakeTextTable = {
  overlay: {
    readyTitle: 'SNAKE.EXE - The Hungry Tape',
    readyStart: 'Press Enter to start',
    readyMove: 'WASD / ARROWS to move',
    paused: 'Paused',
    wonTitle: 'MEMORY RECOVERED',
    lostTitle: 'SIGNAL LOST',
    endHint: 'Retry is free',
    ghostWarning: 'WARNING: Something is following your trail.',
    ghostArmPending: 'WARNING: The trail is about to turn deadly.',
    ghostLethal: 'DANGER: Avoid the red trail.',
  },
  lossReason: {
    wall: 'You hit the wall.',
    self: 'You ran into yourself.',
    ghost: 'The ghost trail caught you.',
    boardFull: 'There is no room left on the tape.',
  },
  hud: { score: 'SCORE', fragments: 'FRAGMENTS', phase: 'PHASE', corruption: 'CORRUPTION' },
  finale: {
    breach: 'SYSTEM BREACH',
    corruption: 'MEMORY CORRUPTED',
    collapse: 'SYSTEM COLLAPSE',
    failure: 'SYSTEM FAILURE',
    recovering: 'RECOVERING HIDDEN FILE',
    revealTitle: 'HIDDEN FILE RECOVERED',
    collapseCaption: '[system collapse]',
    revealDate: '31-09-98',
    revealSentence: 'NO ONE LEAVES CLEAN',
    announcement: 'Hidden file recovered. {text}.',
    announcementCode: 'Hidden file recovered. Code: {text}.',
    placeholderSuffix: '(development placeholder)',
  },
  messages: {
    3: 'THIS MEMORY HAS BEEN EDITED.',
    5: 'SOMETHING ELSE WAS RECORDED.',
    7: 'YOU CANNOT KEEP ME ON A TAPE.',
    9: 'JULIAN... STOP REWINDING.',
    10: 'SYSTEM FAILURE. WELCOME BACK.',
  },
  status: {
    ready: 'SNAKE.EXE ready. Press Enter to start. Use WASD or the arrow keys to move.',
    won: 'Memory recovered. Score {score}.',
    lost: 'Signal lost. Score {score}. Retry is free.',
    paused: 'Paused. Focus the game to resume.',
    playing: 'Score {score}. Fragments {fragments} of {goal}. Phase {phase}.',
    warning: 'Warning: something is following your trail.',
    danger: 'Danger: avoid the red trail.',
    frozen: 'The trail is frozen.',
  },
  captions: {
    'ghost-warning': '[ghost warning]',
    heartbeat: '[heartbeat]',
    static: '[static]',
    distortion: '[distortion]',
    'signal-interference': '[signal interference]',
    'snake-finale-collapse': '[system collapse]',
  },
  cabinet: {
    marquee: 'SNAKE.EXE',
    subtitle: 'THE HUNGRY TAPE',
    joystickLabel: 'Joystick',
    startLabel: 'Start',
    keysPlate: 'MOVE: WASD / ARROWS  START: ENTER',
    keysPlateMoveOnly: 'MOVE: WASD / ARROWS',
    panelLabel: 'Control panel',
    pads: { up: 'Up', down: 'Down', left: 'Left', right: 'Right' },
    groupLabel: 'SNAKE.EXE',
    boardLabel:
      'SNAKE.EXE game board. Use WASD, the arrow keys or the joystick to move. Score and status are announced below.',
    skip: 'Skip',
    skipTitle: 'Skip (Enter or Space)',
  },
};

const ES: SnakeTextTable = {
  overlay: {
    readyTitle: 'SNAKE.EXE - La cinta hambrienta',
    readyStart: 'Pulsa Intro para empezar',
    readyMove: 'WASD / FLECHAS para moverte',
    paused: 'En pausa',
    wonTitle: 'RECUERDO RECUPERADO',
    lostTitle: 'SEÑAL PERDIDA',
    endHint: 'Reintentar es gratis',
    ghostWarning: 'AVISO: Algo sigue tu rastro.',
    ghostArmPending: 'AVISO: El rastro está a punto de volverse mortal.',
    ghostLethal: 'PELIGRO: Evita el rastro rojo.',
  },
  lossReason: {
    wall: 'Chocaste con la pared.',
    self: 'Chocaste contigo mismo.',
    ghost: 'El rastro fantasma te alcanzó.',
    boardFull: 'Ya no queda espacio en la cinta.',
  },
  hud: { score: 'PUNTOS', fragments: 'FRAGMENTOS', phase: 'FASE', corruption: 'CORRUPCIÓN' },
  finale: {
    breach: 'FALLO DEL SISTEMA',
    corruption: 'MEMORIA CORRUPTA',
    collapse: 'COLAPSO DEL SISTEMA',
    failure: 'FALLO DEL SISTEMA',
    recovering: 'RECUPERANDO ARCHIVO OCULTO',
    revealTitle: 'ARCHIVO OCULTO RECUPERADO',
    collapseCaption: '[colapso del sistema]',
    revealDate: '31-09-98',
    revealSentence: 'NADIE SALE SIN MANCHAS',
    announcement: 'Archivo oculto recuperado. {text}.',
    announcementCode: 'Archivo oculto recuperado. Código: {text}.',
    placeholderSuffix: '(marcador de desarrollo)',
  },
  messages: {
    3: 'ESTE RECUERDO FUE EDITADO.',
    5: 'ALGO MÁS FUE GRABADO.',
    7: 'NO PUEDES GUARDARME EN UNA CINTA.',
    9: 'JULIAN... DEJA DE REBOBINAR.',
    10: 'FALLO DEL SISTEMA. BIENVENIDO DE NUEVO.',
  },
  status: {
    ready: 'SNAKE.EXE listo. Pulsa Intro para empezar. Usa WASD o las flechas para moverte.',
    won: 'Recuerdo recuperado. Puntos {score}.',
    lost: 'Señal perdida. Puntos {score}. Reintentar es gratis.',
    paused: 'En pausa. Enfoca el juego para continuar.',
    playing: 'Puntos {score}. Fragmentos {fragments} de {goal}. Fase {phase}.',
    warning: 'Aviso: algo sigue tu rastro.',
    danger: 'Peligro: evita el rastro rojo.',
    frozen: 'El rastro está congelado.',
  },
  captions: {
    'ghost-warning': '[aviso del fantasma]',
    heartbeat: '[latido]',
    static: '[estática]',
    distortion: '[distorsión]',
    'signal-interference': '[interferencia de señal]',
    'snake-finale-collapse': '[colapso del sistema]',
  },
  cabinet: {
    marquee: 'SNAKE.EXE',
    subtitle: 'LA CINTA HAMBRIENTA',
    joystickLabel: 'Palanca',
    startLabel: 'Iniciar',
    keysPlate: 'MOVER: WASD / FLECHAS  INICIAR: INTRO',
    keysPlateMoveOnly: 'MOVER: WASD / FLECHAS',
    panelLabel: 'Panel de control',
    pads: { up: 'Arriba', down: 'Abajo', left: 'Izquierda', right: 'Derecha' },
    groupLabel: 'SNAKE.EXE',
    boardLabel:
      'Tablero de SNAKE.EXE. Usa WASD, las flechas o la palanca para moverte. La puntuación y el estado se anuncian debajo.',
    skip: 'Saltar',
    skipTitle: 'Saltar (Intro o Espacio)',
  },
};

export const SNAKE_TEXT: Readonly<Record<SnakeLanguage, SnakeTextTable>> = Object.freeze({ en: EN, es: ES });

/** The text table for a language. Anything that is not 'es' uses English. */
export function snakeTextFor(language: SnakeLanguage | undefined): SnakeTextTable {
  return language === 'es' ? ES : EN;
}

/** Replaces `{name}` placeholders. Unknown placeholders are left as written. */
export function fillText(template: string, values: Readonly<Record<string, string | number>>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match));
}
