import type { Language } from './preferences';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';
export type JournalEntryKind = 'memory' | 'clue' | 'archive' | 'truth';

export interface ShellStrings {
  eyebrow: string;
  title: string;
  subheading: string;
  buildPill: string;
  sceneHeading: string;
  renderOnline: string;
  footer: string;
  notices: {
    intro: string;
    crtConnected: string;
    arcadeConnected: string;
    arcadeLocked: string;
    arcadeLogged: string;
    demoArcadeWon: string;
    tapeCollected: string;
    clueConfirmed: string;
    needTape: string;
    archiveLoaded: string;
    endingLocked: string;
    boxCollected: string;
    reset: string;
    calendarShifted: string;
    arcadeAwakened: string;
    arcadeFailed: string;
    worldSearch: string;
    polaroidDeveloped: string;
    tokensFound: string;
  };
  progress: {
    eyebrow: string;
    heading: string;
    tape: string;
    clue: string;
    arcade: string;
    ending: string;
    yes: string;
    no: string;
    reset: string;
    openEnding: string;
  };
  deck: {
    eyebrow: string;
    title: string;
    collect: string;
    inspect: string;
    load: string;
    loaded: string;
    archiveLocked: string;
    archiveOpen: string;
    emptyDeck: string;
    close: string;
  };
  next: {
    eyebrow: string;
    text: string;
  };
}

export type ShellNotice = keyof ShellStrings['notices'];

export interface UiStrings {
  journal: {
    title: string;
    subtitle: string;
    empty: string;
    undeveloped: string;
    progress: (found: number, total: number) => string;
    atmosphereHeading: string;
    objectiveLabel: string;
    corruptionLabel: string;
    close: string;
    kinds: Record<JournalEntryKind, string>;
  };
  endings: {
    heading: string;
    intro: string;
    unavailable: string;
    newBadge: string;
    secretUnlocked: string;
    signal: string;
    afterglow: string;
    restart: string;
    /** Clean, explicit restart button on the epilogue card (task 39.2): starts a brand new run. */
    restartRun: string;
    archiveReady: string;
    frozenStamp: string;
    dawnStamp: string;
  };
  save: Record<SaveStatus, string>;
  settings: {
    title: string;
    language: string;
    english: string;
    spanish: string;
    reducedDistortion: string;
    reducedDistortionHint: string;
    mute: string;
  };
  shell: ShellStrings;
}

const EN: UiStrings = {
  journal: {
    title: 'Memory Journal',
    subtitle: 'Midnight Rentals \u00b7 1996\u20131998',
    empty: 'No memories developed yet. Find a tape and watch it closely.',
    undeveloped: 'Undeveloped',
    progress: (found, total) => `${found} of ${total} fragments recovered`,
    atmosphereHeading: 'The Living Club',
    objectiveLabel: 'Next',
    corruptionLabel: 'Corruption',
    close: 'Close journal',
    kinds: { memory: 'Memory', clue: 'Clue', archive: 'Archive', truth: 'Truth' },
  },
  endings: {
    heading: 'Choose what happens after 23:59',
    intro: 'ARCHIVE 09 is live. The door, the loop and Maya\'s message are waiting.',
    unavailable: 'Restore ARCHIVE 09 to see what the camera recorded.',
    newBadge: 'NEW EVIDENCE',
    secretUnlocked: 'The tape marked FOR J. has stopped hiding.',
    signal: 'The next frame may be the first one you remember correctly.',
    afterglow: 'The television is still recording. Choose before it reaches 00:00.',
    restart: 'Return to the room',
    restartRun: 'Restart the run',
    archiveReady: 'ARCHIVE-10: MAYA',
    frozenStamp: '31-09-98', dawnStamp: '01 OCT 1998',
  },
  save: {
    idle: 'Not saved yet',
    saving: 'Saving\u2026',
    saved: 'Saved',
    error: 'Save failed. Progress stays in memory.',
  },
  settings: {
    title: 'Settings',
    language: 'Language',
    english: 'English',
    spanish: 'Espa\u00f1ol',
    reducedDistortion: 'Reduced distortion',
    reducedDistortionHint: 'Turns off flashing, shaking and sudden glitches.',
    mute: 'Mute audio',
  },
  shell: {
    eyebrow: 'ARCHIVE 09 / EST. 1996',
    title: 'THE LOST MEMORY CLUB',
    subheading: 'Some memories should stay forgotten.',
    buildPill: 'PROTOTYPE BUILD \u00b7 NOT THE FINAL GAME',
    sceneHeading: 'ARCHIVE FLOOR \u00b7 PROTOTYPE',
    renderOnline: 'RENDER ONLINE',
    footer: 'KIROWEEN 2026 \u00b7 ORIGINAL PROTOTYPE \u00b7 NO THIRD-PARTY ASSETS INCLUDED',
    notices: {
      intro: 'The CRT is waiting. Do not look at the clock.',
      crtConnected: 'CRT SIGNAL ACQUIRED',
      arcadeConnected: 'ARCADE SIGNAL ACQUIRED',
      arcadeLocked: 'ARCADE LOCKED \u00b7 Watch the tape and capture its Polaroid first.',
      arcadeLogged: 'The cabinet accepts the coin. Something inside wakes up.',
      demoArcadeWon: 'Demo: the cabinet remembers your win.',
      tapeCollected: 'Tape recovered. Its label is warmer than it should be.',
      clueConfirmed: 'CLUE RECORDED \u00b7 The local time has changed.',
      needTape: 'No VHS tape inserted \u2014 Search the archive shelves for Tape 01',
      archiveLoaded: 'ARCHIVE 09 LIVE. The television is recording you.',
      endingLocked: 'Restore ARCHIVE 09 before opening the final recording.',
      boxCollected: 'The box marked FOR J. is in your hands. Do not open it yet.',
      reset: 'The room forgets this run.',
      calendarShifted: 'The wall clock has stopped at 31-09-98.',
      arcadeAwakened: 'A cabinet has just switched on by itself.',
      arcadeFailed: 'The CRT signal collapses. The room keeps the mistake.',
      worldSearch: 'You searched the room and found a memory.',
      polaroidDeveloped: 'The Polaroid develops. Something is watching from the frame.',
      tokensFound: 'Three arcade tokens are tucked under the VHS shelf.',
    },
    progress: {
      eyebrow: 'FIELD NOTES',
      heading: 'Prototype Progress',
      tape: 'VHS collected',
      clue: 'Clue discovered',
      arcade: 'Arcade completed',
      ending: 'Ending unlocked',
      yes: 'YES',
      no: 'NO',
      reset: 'Reset local prototype state',
      openEnding: 'Open the ending',
    },
    deck: {
      eyebrow: 'ARCHIVE / MODULE 03',
      title: 'VHS deck',
      collect: 'Collect prototype tape',
      inspect: 'Inspect label clue',
      load: 'Load tape',
      loaded: 'Loaded',
      archiveLocked: 'Locked: win the arcade to restore Archive 09.',
      archiveOpen: 'Load Archive 09',
      emptyDeck: 'Load a tape to start playback.',
      close: 'Close',
    },
    next: {
      eyebrow: 'WHAT COMES NEXT?',
      text: 'Open the CRT to find the first tape. Pause on the strange frame and tune the tracking to uncover the clue that unlocks the arcade.',
    },
  },
};

const ES: UiStrings = {
  journal: {
    title: 'Diario de recuerdos',
    subtitle: 'Midnight Rentals \u00b7 1996\u20131998',
    empty: 'A\u00fan no se ha revelado ning\u00fan recuerdo. Busca una cinta y obs\u00e9rvala con atenci\u00f3n.',
    undeveloped: 'Sin revelar',
    progress: (found, total) => `${found} de ${total} fragmentos recuperados`,
    atmosphereHeading: 'El Club Viviente',
    objectiveLabel: 'Siguiente',
    corruptionLabel: 'Corrupci\u00f3n',
    close: 'Cerrar diario',
    kinds: { memory: 'Recuerdo', clue: 'Pista', archive: 'Archivo', truth: 'Verdad' },
  },
  endings: {
    heading: 'Elige qu\u00e9 ocurre despu\u00e9s de las 23:59',
    intro: 'ARCHIVE 09 est\u00e1 en directo. Esperan la puerta, el bucle y el mensaje de Maya.',
    unavailable: 'Restaura ARCHIVE 09 para ver lo que grab\u00f3 la c\u00e1mara.',
    newBadge: 'NUEVA PRUEBA',
    secretUnlocked: 'La cinta marcada FOR J. ha dejado de esconderse.',
    signal: 'El siguiente fotograma puede ser el primero que recuerdes correctamente.',
    afterglow: 'El televisor sigue grabando. Elige antes de que llegue a las 00:00.',
    restart: 'Volver a la habitaci\u00f3n',
    restartRun: 'Reiniciar partida',
    archiveReady: 'ARCHIVE-10: MAYA',
    frozenStamp: '31-09-98', dawnStamp: '01 OCT 1998',
  },
  save: {
    idle: 'A\u00fan sin guardar',
    saving: 'Guardando\u2026',
    saved: 'Guardado',
    error: 'Error al guardar. El progreso queda en memoria.',
  },
  settings: {
    title: 'Ajustes',
    language: 'Idioma',
    english: 'English',
    spanish: 'Espa\u00f1ol',
    reducedDistortion: 'Distorsi\u00f3n reducida',
    reducedDistortionHint: 'Desactiva destellos, temblores y fallos bruscos.',
    mute: 'Silenciar audio',
  },
  shell: {
    eyebrow: 'ARCHIVO 09 / EST. 1996',
    title: 'EL CLUB DE LA MEMORIA PERDIDA',
    subheading: 'Algunos recuerdos deber\u00edan quedar olvidados.',
    buildPill: 'VERSI\u00d3N PROTOTIPO \u00b7 NO ES EL JUEGO FINAL',
    sceneHeading: 'SUELO DEL ARCHIVO \u00b7 PROTOTIPO',
    renderOnline: 'RENDER ACTIVO',
    footer: 'KIROWEEN 2026 \u00b7 PROTOTIPO ORIGINAL \u00b7 SIN ASSETS DE TERCEROS',
    notices: {
      intro: 'La CRT te espera. No mires el reloj.',
      crtConnected: 'SE\u00d1AL CRT ADQUIRIDA',
      arcadeConnected: 'SE\u00d1AL ARCADE ADQUIRIDA',
      arcadeLocked: 'RECREATIVA BLOQUEADA \u00b7 Reproduce la cinta y captura primero su Polaroid.',
      arcadeLogged: 'La cabina acepta la ficha. Algo despierta dentro.',
      demoArcadeWon: 'Demo: victoria en la recreativa registrada.',
      tapeCollected: 'Cinta recuperada. La etiqueta est\u00e1 m\u00e1s caliente de lo normal.',
      clueConfirmed: 'PISTA REGISTRADA \u00b7 La hora del local ha cambiado.',
      needTape: 'No hay cinta VHS insertada \u2014 Busca la Cinta 01 en los estantes del archivo',
      archiveLoaded: 'ARCHIVE 09 EN DIRECTO. El televisor te est\u00e1 grabando.',
      endingLocked: 'Restaura ARCHIVE 09 antes de abrir la grabaci\u00f3n final.',
      boxCollected: 'La caja marcada FOR J. est\u00e1 en tus manos. Todav\u00eda no la abras.',
      reset: 'La habitaci\u00f3n olvida esta partida.',
      calendarShifted: 'El reloj de la pared acaba de detenerse en 31-09-98.',
      arcadeAwakened: 'Una cabina acaba de encenderse sola.',
      arcadeFailed: 'La señal CRT se derrumba. La habitación guarda el error.',
      worldSearch: 'Has buscado en la habitación y encontrado un recuerdo.',
      polaroidDeveloped: 'La Polaroid se revela. Algo observa desde el encuadre.',
      tokensFound: 'Hay tres fichas de recreativa bajo el estante de VHS.',
    },
    progress: {
      eyebrow: 'NOTAS DE CAMPO',
      heading: 'Progreso del prototipo',
      tape: 'VHS recogido',
      clue: 'Pista descubierta',
      arcade: 'Recreativa completada',
      ending: 'Final desbloqueado',
      yes: 'S\u00cd',
      no: 'NO',
      reset: 'Reiniciar estado local del prototipo',
      openEnding: 'Abrir el final',
    },
    deck: {
      eyebrow: 'ARCHIVO / M\u00d3DULO 03',
      title: 'Platina VHS',
      collect: 'Recoger cinta',
      inspect: 'Inspeccionar pista de la etiqueta',
      load: 'Cargar cinta',
      loaded: 'Cargada',
      archiveLocked: 'Bloqueado: gana la recreativa para restaurar el Archivo 09.',
      archiveOpen: 'Cargar Archivo 09',
      emptyDeck: 'Carga una cinta para empezar la reproducci\u00f3n.',
      close: 'Cerrar',
    },
    next: {
      eyebrow: '\u00bfQU\u00c9 SIGUE?',
      text: 'Abre la CRT para encontrar la primera cinta. Pausa en el fotograma extra\u00f1o y ajusta el tracking para descubrir la pista que desbloquea la recreativa.',
    },
  },
};

export function getUiStrings(language: Language): UiStrings {
  return language === 'es' ? ES : EN;
}
