import { ACTS } from '../memories/fragments/memoryCatalog';
import { shelfTapeLabel } from '../memories/storyFlow';
import { ACT_LINKS, type MemberTitleKey, type SecretRequirement } from '../core/progression';
import type { CabinetRescueState } from '../core/cabinetStatus';
import type { Language } from './preferences';

export type ArcadeKind = 'snake' | 'shadow' | 'dead';

/** Copy for the screens added around the story flow: intro, shelf, cabinets, endings, member card and HUD. */
export interface FlowStrings {
  intro: {
    skip: string;
    rec: string;
    cast: string;
    sparks: string;
    thought: string;
    beatOne: string;
    beatTwo: string;
    sceneLabels: readonly [string, string, string];
    guide: string;
  };
  operator: {
    cover: string;
    role: string;
    lastShift: string;
    bio: string;
  };
  coverHook: string;
  cinematic: {
    'bittersweet-dawn': string;
    'forever-1998': string;
    'archivists-truth': string;
  };
  hud: {
    endings: string;
    credential: string;
    power: string;
    reset: string;
    resetAsk: string;
    resetYes: string;
    resetNo: string;
    controlsShow: string;
    controlsHide: string;
    controlsLines: readonly string[];
    controlsStatus: string;
    audioOn: string;
    audioMuted: string;
    audioLabel: string;
    notesRead: (read: number, total: number) => string;
    panelNoticeActive: string;
    panelNoticePassive: string;
    keyboardLookHint: string;
  };
  inventory: {
    title: string;
    tapes: string;
    tokens: (count: number) => string;
    foundTokens: string;
    /** Shown once the FOR J. box is in the player's pocket. */
    forJBox: string;
  };
  /** Objective banner copy for the third-ending steps (the FOR J. box and ARCHIVE-09 can happen in either order). */
  objective: {
    /** Step 4, box and ARCHIVE-09 both still missing. */
    forJBoth: string;
    /** Step 4, box already collected: only ARCHIVE-09 remains. */
    forJArchiveOnly: string;
    /** Step 5, ARCHIVE-09 already restored: only the box remains. */
    forJBoxOnly: string;
  };
  world: {
    searchFeedback: Record<string, string>;
    tapePickup: Record<string, string>;
    /** One-time notice raised when the FOR J. box becomes available (friend-dialogue 2.1). */
    boxAppeared: string;
  };
  shelf: {
    heading: string;
    deckHeader: string;
    slotEmpty: string;
    slotReady: string;
    intro: string;
    pickup: string;
    box: string;
    boxLocked: string;
    archive: string;
    lockedBy: (act: number) => string;
    insert: string;
    insertButton: string;
    readyStatus: string;
    replayedStatus: string;
    liveStatus: string;
    replay: string;
    empty: string;
    tapeLocation: (act: number) => string;
    noTapeReady: string;
    keyHint: string;
    boxLabel: string;
    archiveLabel: string;
    polaroidCaptured: string;
    polaroidPending: string;
  };
  arcade: {
    heading: string;
    intro: string;
    level: (act: number) => string;
    play: string;
    simulate: string;
    back: string;
    done: string;
    ready: string;
    lockedBy: (act: number) => string;
    help: Record<ArcadeKind, string>;
    lore: Record<ArcadeKind, string>;
    label: Record<ArcadeKind, string>;
    signal: Record<ArcadeKind, string>;
    won: string;
    lost: string;
    round: (current: number, total: number) => string;
    misses: (count: number) => string;
    lockProgress: (percent: number) => string;
    apples: (eaten: number, goal: number) => string;
    dial: string;
    tokens: (count: number) => string;
    noTokens: string;
    failureHeading: string;
    retry: string;
    failureLines: Record<ArcadeKind, readonly string[]>;
    escape: string;
  };
  /** The pre-game cabinet menu (`CabinetMenu`). Every cabinet's minigame is implemented, so no prototype text is needed. */
  cabinetMenu: {
    trapped: (friend: string) => string;
    objective: Record<ArcadeKind, string>;
    controls: Record<ArcadeKind, string>;
    /** Says what Start does: it plays the coin cut and opens the game. The reducer spends the token only on a win, not on start or on a loss. */
    startNote: string;
    tokens: (count: number) => string;
    /** Arcade button labels: START (first run), RETRY (after a lost run) and EXIT. */
    start: string;
    retry: string;
    back: string;
    /** Shown in retry mode. A lost run never spends a token. */
    retryLine: string;
    keys: string;
    /** Label before the attract-screen high score, e.g. "HI-SCORE: MAYA 9990". The scores are fictional attract-mode values, not player data. */
    hiScore: string;
    /**
     * Compact menu for the listed cabinets only (LAST EXIT): the controls as key labels, a short token rule and a short
     * navigation hint replace `controls`, `startNote` and `keys`, and the "trapped inside" line is not shown.
     */
    compact: Partial<Record<ArcadeKind, { controlKeys: readonly { keys: string; action: string }[]; startNote: string; keys: string }>>;
  };
  action: {
    insertTape: string;
    tapeLabel: (tapeId: string) => string;
    clueToArcade: (machine: string) => string;
    insertCoin: (machine: string) => string;
    skip: string;
  };
  memory: {
    lore: (machine: string) => string;
    evidence: (machine: string) => string;
    scene: Record<ArcadeKind, { title: string; caption: string }>;
    recoveredStamp: string;
  };
  endings: {
    continue: string;
    lockedName: string;
    missingPrefix: string;
    voice: string;
  };
  secret: {
    polaroids: (have: number, need: number) => string;
    box: string;
    arcade: (name: string) => string;
  };
  member: {
    time: string;
    polaroids: string;
    arcades: string;
    close: string;
    power: string;
    noTime: string;
    /** Polaroid slot captions: rescued friend ("Rescued"/"Rescatada"), photo taken but not rescued, and the empty slot. */
    slot: { rescuedFeminine: string; rescuedMasculine: string; developed: string; empty: string };
    titles: Record<MemberTitleKey, string>;
    stamps: Record<MemberTitleKey, string>;
  };
}

const pad = (value: number): string => String(value).padStart(2, '0');

const EN: FlowStrings = {
  intro: {
    skip: 'Skip [Space]',
    rec: 'REC \u25cf 1997',
    cast: 'MAYA \u00b7 LEO \u00b7 SAM \u00b7 JULIAN',
    sparks: '\u26a1',
    thought: 'Julian, you came back. The shop has been abandoned for a decade, but the machines are still on. Find the three tapes, photograph what really happened, and pull your friends out of the static.',
    beatOne: 'LAST NIGHT AT MIDNIGHT RENTALS. MAYA, LEO AND SAM CAME TO SAY GOODBYE BEFORE CLOSING.',
    beatTwo: 'JULIAN REFUSED TO LET THEM GO. THE CLOCK FROZE AT 31-09-98.',
    sceneLabels: ['30-09-1998 • LAST SHIFT AT MIDNIGHT RENTALS', '30-09-1998 • GENERATOR SHORT CIRCUIT', 'TODAY • 03:12 AM • THE RETURN'],
    guide: 'The television is waiting at the counter.',
  },
  operator: {
    cover: 'OPERATOR: JULIAN REYES // LAST SHIFT: 30-09-1998',
    role: 'Night-shift manager, Midnight Rentals',
    lastShift: 'LAST SHIFT: 30-09-1998',
    bio: 'Julian Reyes, former night-shift manager, returned to the condemned rental shop to reconstruct what happened on September 30, 1998.',
  },
  cinematic: {
    'bittersweet-dawn': 'Julian accepts that Maya, Leo and Sam are gone. He turns off the CRT, opens the door, and lets October 1st exist.',
    'forever-1998': 'Julian presses PLAY again. The three friends return as static silhouettes, watching him from the impossible 31st of September.',
    'archivists-truth': 'Maya\u2019s voice says: Never blame yourself, Julian. Leave and live. The ghosts fade, and the CRT goes dark in peace.',
  },
  coverHook: 'Ten years after the fire at Midnight Rentals, someone left an unlabeled tape and a burned token at your door. Your three friends are still trapped in the last shift: 31-09-98.',
  hud: {
    endings: 'View endings',
    credential: 'Member card',
    power: '[ POWER \u23fb ]',
    reset: '\u21bb Reset',
    resetAsk: 'Delete this run and start over?',
    resetYes: 'Yes, reset',
    resetNo: 'Cancel',
    controlsShow: 'Show controls',
    controlsHide: 'Hide controls',
    controlsLines: ['Enter: capture the mouse, then move and look', 'W A S D: move', 'Arrow keys: move', 'Mouse: look (after clicking the view)', 'I J K L: look with the keyboard', 'E: interact with furniture, notes and the arcade cabinet', 'F: pick up tokens, VHS tapes and the FOR J. box, and use the VCR', 'Space: jump', 'Esc: release the mouse', 'M: toggle audio'],
    controlsStatus: 'Station messages appear in the status line at the bottom of the screen.',
    audioOn: 'AUDIO: ON [M]',
    audioMuted: 'AUDIO: MUTED [M]',
    audioLabel: 'Toggle audio (M)',
    notesRead: (read, total) => `NOTES READ: ${read} / ${total}`,
    panelNoticeActive: 'Station request sent. Click the view or press Enter to continue exploring. Messages appear below.',
    panelNoticePassive: 'Station request sent. The view resumes when the panel closes. Messages appear below.',
    keyboardLookHint: 'Mouse capture is unavailable. Use I J K L to look around and W A S D or the arrow keys to move.',
  },
  inventory: {
    title: 'POCKET INVENTORY',
    tapes: 'Tapes',
    tokens: (count) => `Tokens: ${count}`,
    foundTokens: 'Three arcade tokens are tucked under the VHS shelf.',
    forJBox: 'FOR J. Box: Collected',
  },
  objective: {
    forJBoth: '4. Play ARCHIVE-09 in the VCR [E] and pick up the FOR J. box on the counter beside the TV [F]. The third ending needs both, in either order',
    forJArchiveOnly: '4. Play ARCHIVE-09 in the VCR [E] to unlock the third ending',
    forJBoxOnly: '5. Pick up the FOR J. box on the counter beside the TV [F] to unlock the third ending',
  },
  world: {
    searchFeedback: {
      'desk-notebook': 'Julian\'s shift log is still open: Maya was the last name written before the smoke alarm.',
      'filing-cabinet-a': 'You search beside the filing cabinet and find one tarnished token under the dust.',
      // Task 41.3: an ambient hint toward the hidden ARCHIVE-09 / FOR J. box, folded into the existing
      // filing-cabinet-b note. It never names the box or the mechanic outright, only enough for an
      // attentive player to go looking once the three main tapes are done.
      'filing-cabinet-b': 'Behind the TAPES 01-40 folders, Julian wrote: LEO SAID THE MIRROR WAS LATE. A loose line underneath, half-erased: "...one more tape, never logged, kept apart once the three are watched."',
      couch: 'Between the red couch cushions, you find dust, a burnt key and one cold token.',
      'record-player': 'The turntable needle points at an empty groove. Sam\'s voice is scratched into the label: DO NOT REWIND.',
      'token-desk': 'You lift a gold token from beside Julian\'s shift log.',
      'token-filing-a': 'A brass token from Maya (30-09-98): it was taped beneath the sales log. She wanted to close the shop on time.',
      'token-filing-b': 'Leo\'s scratched token (30-09-98): the L was cut with a knife. It was resting on top of the stack of old CRT monitors. He tried to disconnect the generator when he saw the smoke.',
      'token-couch': 'Sam\'s cold token (30-09-98): it was left on an archive shelf, where he dropped it while he called for help from the counter phone.',
      'token-turntable': 'A token was hiding beneath the turntable\'s record crate.',
    },
    tapePickup: {
      'tape-001': '+ Tape 01 picked up — Take it to the TV & VCR: [E] / [F] Use TV & VCR',
      'tape-002': '+ Tape 02 picked up — Take it to the TV & VCR: [E] / [F] Use TV & VCR',
      'tape-003': '+ Tape 03 picked up — Take it to the TV & VCR: [E] / [F] Use TV & VCR',
    },
    boxAppeared: 'A secret box labelled FOR J. has appeared on the counter beside the TV. It leads to a third ending.',
  },
  shelf: {
    heading: 'VHS shelf',
    deckHeader: 'DECK VCR // KV-1996',
    slotEmpty: '[ EMPTY SLOT ]',
    slotReady: '[ TAPE READY ]',
    intro: 'Insert a tape you already collected from a shelf, or open the live Archive reel.',
    pickup: 'Take and play',
    box: '[ PHYSICAL OBJECT ] Julian and Maya\u2019s box (Hidden FOR J. tape \u2014 Requires 3 Polaroids)',
    boxLocked: '[ PHYSICAL OBJECT ] Julian and Maya\u2019s box (Hidden FOR J. tape \u2014 Requires 3 Polaroids)',
    archive: 'Play',
    lockedBy: (act) => act === 2 ? 'Locked \u2014 Complete SNAKE.EXE first (Maya\u2019s memory)' : 'Locked \u2014 Complete LAST EXIT first (Leo\u2019s memory)',
    insert: 'Insert',
    insertButton: '[ ▶ INSERT TAPE ]',
    readyStatus: 'READY TO INSERT',
    replayedStatus: 'PLAYED BACK',
    liveStatus: '[ LIVE ] RECORDING NOW',
    replay: 'Watch again',
    empty: 'No collected tapes are ready. Return to the room and find one on a shelf.',
    // Empty_Deck_Message. Tapes 01 and 02 sit on archive shelves; tape 03 is in a filing cabinet.
    tapeLocation: (act) => `No VHS tape inserted \u2014 ${act === 3 ? 'Search the archive filing cabinets for' : 'Search the archive shelves for'} Tape ${String(act).padStart(2, '0')}`,
    noTapeReady: 'No new tape is ready. Complete the current arcade chapter first.',
    keyHint: 'Press E to insert the first collected tape.',
    boxLabel: 'Julian and Maya\u2019s box',
    archiveLabel: '[ LIVE ] ARCHIVE-09 — TV camera (It is recording you now)',
    polaroidCaptured: '\u2605 Polaroid captured',
    polaroidPending: '\u25cb Polaroid pending \u2014 press Space during the anomaly',
  },
  arcade: {
    heading: 'Arcade cabinets',
    intro: 'Complete the memories in order. Each win opens the next chapter.',
    level: (act) => `LEVEL ${pad(act)}`,
    play: 'Play',
    simulate: 'Quick win (demo)',
    back: 'Back to the cabinets',
    done: 'Completed',
    ready: 'Ready',
    lockedBy: (act) => act === 1 ? `Cabinet locked \u2014 watch Tape 01 and capture Maya\u2019s Polaroid first.` : act === 2 ? `Cabinet locked \u2014 complete SNAKE.EXE and collect Tape 02 first.` : `Cabinet locked \u2014 complete LAST EXIT and collect Tape 03 first.` ,
    help: {
      snake: 'Recover all 10 tape fragments. WASD or the Arrow keys steer. Walls, your own tail and the red ghost trail end the run.',
      shadow: 'Fight the unknown opponent. A/D or \u2190/\u2192 move, W or \u2191 jump, J/Z/1 quick, K/X/2 heavy, L/C/3 block. A block or a low dodge opens a counter window.',
      dead: 'Drag the knob, or use A/D or \u2190/\u2192 to tune (Shift = big steps). W/S or \u2191/\u2193 fine-tune by 0.1 MHz. Hold Space on the signal until it locks.',
    },
    lore: {
      snake: 'Every point you devour is an edited memory. If you bite your tail, the screen prints: YOU CANNOT SAVE SOMEONE ON A TAPE.',
      shadow: 'LAST EXIT is corrupted. It projects your silhouette repeating your blows with a delay: WHY DO YOU KEEP FIGHTING THE ONLY ONE WHO SURVIVED?',
      dead: 'Interference from the September 30 emergency radio. Maya is screaming from the opposite cabinet: GET OUT BEFORE THE SMOKE REACHES YOU.',
    },
    label: {
      snake: 'SNAKE.EXE',
      shadow: 'LAST EXIT',
      dead: 'DEAD FREQUENCY',
    },
    signal: {
      snake: 'Signal detected in SNAKE.EXE',
      shadow: 'Anomaly in LAST EXIT',
      dead: 'Frequency active in DEAD FREQUENCY',
    },
    won: 'Cabinet beaten.',
    lost: 'Run over. Press Enter to try again.',
    round: (current, total) => `Round ${current} of ${total}`,
    misses: (count) => `Misses: ${count}`,
    lockProgress: (percent) => `Lock ${percent}%`,
    apples: (eaten, goal) => `Apples: ${eaten} of ${goal}`,
    dial: 'Dial',
    tokens: (count) => `Tokens ready: ${count}/3`,
    noTokens: 'No arcade token. Search the filing cabinets or the red couch for another one.',
    failureHeading: '[ SIGNAL LOST // 31-09-98 ]',
    retry: 'Continue (retry is free)',
    failureLines: {
      snake: ['Julian... the door is still open. Leave before midnight.', 'You cannot lock me inside a tape, Julian.', 'The clock never marked September 31st... accept what happened.'],
      shadow: ['You told us it would only be one more night, Julian.', 'Why do you keep fighting your own reflection?', 'No one stayed in the club after closing. Only you.'],
      dead: ['Can you hear me, Julian? The counter line went dead...', 'The smoke is coming through the back door. Get out!', 'There is no one on the other side of the tape, Julian.'],
    },
    escape: 'Esc returns to the cabinets.',
  },
  cabinetMenu: {
    trapped: (friend) => `Trapped inside: ${friend}`,
    objective: {
      snake: 'Recover all 10 tape fragments. Avoid collisions and the shadow serpent.',
      shadow: 'Defeat the opponent. Dodge, block and counter.',
      dead: 'Tune the radio, hold the signal, then repeat the tones. Three errors end the run.',
    },
    controls: {
      snake: 'WASD or the Arrow keys (or the on-screen joystick) steer the snake.',
      shadow: 'A/D or \u2190/\u2192 move, W or \u2191 jump, J/Z/1 quick, K/X/2 heavy, L/C/3 block.',
      dead: 'Drag the knob, or A/D or \u2190/\u2192 tune (Shift = big steps). W/S or \u2191/\u2193 fine 0.1 MHz. 1-4: tones. Enter: transmit.',
    },
    startNote: 'Start inserts the coin and opens the game. A token is used only when you win. Back to Room spends nothing.',
    tokens: (count) => `Tokens: ${count}`,
    start: 'START',
    retry: 'RETRY',
    back: 'EXIT',
    retryLine: 'Run lost \u2014 retry is free',
    keys: 'Up/Down choose. Enter or Space confirms. Esc exits.',
    hiScore: 'HI-SCORE',
    compact: {
      shadow: {
        controlKeys: [
          { keys: 'A/D \u00b7 \u2190/\u2192', action: 'Move' },
          { keys: 'W \u00b7 \u2191', action: 'Jump' },
          { keys: 'J/Z/1', action: 'Quick' },
          { keys: 'K/X/2', action: 'Heavy' },
          { keys: 'L/C/3', action: 'Block' },
        ],
        startNote: 'Tokens are spent only on a win.',
        keys: 'Enter confirms \u00b7 Esc exits',
      },
    },
  },
  action: {
    insertTape: 'INSERTING TAPE',
    tapeLabel: (tapeId) => tapeId === 'archive-09' ? 'ARCHIVE 09' : `TAPE ${tapeId.slice(-1).padStart(2, '0')}`,
    clueToArcade: (machine) => `Signal detected in ${machine}`,
    insertCoin: (machine) => `INSERT COIN \u00b7 ${machine}`,
    skip: 'Skip interaction',
  },
  memory: {
    lore: (machine) => machine.includes('SNAKE')
      ? `Julian found Maya\u2019s high score still breathing inside ${machine}.`
      : machine.includes('LAST EXIT')
        ? `Julian found Leo\u2019s reflection moving after the screen stopped.`
        : `Julian found the dead channel repeating 31-09-98 through ${machine}.`,
    evidence: (machine) => `Recovered evidence: ${machine} was still recording after the fire.`,
    scene: {
      snake: { title: 'MAYA // REWOUND TAPE', caption: 'The rewind reveals boarded windows from 1997. Julian had been editing old footage long before the fire.' },
      shadow: { title: 'LEO // BACK CORRIDOR', caption: 'The rear generator spits sparks. Leo\u2019s silhouette points at the cable and warns Julian not to touch it.' },
      dead: { title: 'SAM // DEAD FREQUENCY', caption: 'A red-green radio dial catches Sam\u2019s emergency call through the smoke and wakes ARCHIVE-09.' },
    },
    recoveredStamp: '[ RECOVERED MEMORY // 31-09-98 ]',
  },
  endings: {
    continue: 'Continue to the member card',
    lockedName: '\ud83d\udd12 What FOR J. Said',
    missingPrefix: 'Missing: ',
    voice: 'Maya: Never blame yourself, Julian. Leave and live.',
  },
  secret: {
    polaroids: (have, need) => `${need} anomalous Polaroids (${have}/${need})`,
    box: 'Julian and Maya\u2019s box',
    arcade: (name) => `Cabinet: ${name}`,
  },
  member: {
    time: 'Time',
    polaroids: 'Polaroids',
    arcades: 'Cabinets',
    close: 'Close card',
    power: '[ POWER \u23fb ]',
    noTime: '--:--',
    slot: { rescuedFeminine: 'Rescued', rescuedMasculine: 'Rescued', developed: 'Photo taken', empty: 'Empty' },
    titles: {
      'first-friday': 'The One Who Opened the Door',
      'eye-of-the-lens': 'Witness of the Empty Room',
      'september-guardian': 'Resident of 31-09-98',
      'relentless-archivist': 'The One Who Heard FOR J.',
    },
    stamps: {
      'first-friday': 'You opened the door before the clock could reset.',
      'eye-of-the-lens': 'You kept the Polaroid that proved the room was empty.',
      'september-guardian': 'You stayed past 23:59 and the tape learned your name.',
      'relentless-archivist': 'You listened to the message hidden under FOR J.',
    },
  },
};

const ES: FlowStrings = {
  intro: {
    skip: 'Saltar [Espacio]',
    rec: 'REC \u25cf 1997',
    cast: 'MAYA \u00b7 LEO \u00b7 SAM \u00b7 JULIAN',
    sparks: '\u26a1',
    thought: 'Julian, otra vez aquí... El local lleva una década abandonado, pero las máquinas siguen encendidas. Encuentra las 3 cintas, fotografía la verdad de aquella noche y libera a tus amigos de la estática.',
    beatOne: 'ÚLTIMA NOCHE EN MIDNIGHT RENTALS. MAYA, LEO Y SAM VINIERON A DESPEDIRSE ANTES DEL CIERRE.',
    beatTwo: 'JULIAN SE NEGÓ A DEJARLOS IR. EL RELOJ SE CONGELÓ EN 31-09-98.',
    sceneLabels: ['30-09-1998 • ÚLTIMO TURNO EN MIDNIGHT RENTALS', '30-09-1998 • CORTOCIRCUITO EN EL GENERADOR', 'HOY • 03:12 AM • EL REGRESO'],
    guide: 'El televisor te espera en el mostrador.',
  },
  operator: {
    cover: 'OPERADOR: JULIAN REYES // ÚLTIMO TURNO: 30-09-1998',
    role: 'Exencargado del turno nocturno, Midnight Rentals',
    lastShift: 'ÚLTIMO TURNO: 30-09-1998',
    bio: 'Julian Reyes, exencargado del turno nocturno, ha vuelto al videoclub clausurado para reconstruir qué ocurrió la noche del 30 de septiembre de 1998.',
  },
  cinematic: {
    'bittersweet-dawn': 'Julian acepta que Maya, Leo y Sam se han ido. Apaga la CRT, abre la puerta y deja que exista el 1 de octubre.',
    'forever-1998': 'Julian pulsa PLAY otra vez. Los tres amigos regresan como siluetas de estática y lo observan desde el imposible 31 de septiembre.',
    'archivists-truth': 'La voz de Maya dice: Nunca te culpes, Julian. Sal y vive. Los fantasmas desaparecen y la CRT se apaga en paz.',
  },
  coverHook: 'Diez años después del incendio en Midnight Rentals, alguien dejó una cinta sin etiqueta y una ficha quemada frente a tu puerta. Tus tres amigos siguen atrapados en el último turno: 31-09-98.',
  hud: {
    endings: 'Ver finales',
    credential: 'Credencial de socio',
    power: '[ POWER \u23fb ]',
    reset: '\u21bb Reiniciar',
    resetAsk: '\u00bfBorrar esta partida y empezar de nuevo?',
    resetYes: 'S\u00ed, reiniciar',
    resetNo: 'Cancelar',
    controlsShow: 'Mostrar controles',
    controlsHide: 'Ocultar controles',
    controlsLines: ['Enter: capturar el rat\u00f3n, despu\u00e9s moverse y mirar', 'W A S D: moverse', 'Flechas: moverse', 'Ratón: mirar (después de pulsar la vista)', 'I J K L: mirar con teclado', 'E: interactuar con muebles, notas y la recreativa', 'F: recoger fichas, cintas VHS y la caja FOR J., y usar el VCR', 'Espacio: saltar', 'Esc: liberar el ratón', 'M: activar/desactivar audio'],
    controlsStatus: 'Los mensajes de las estaciones aparecen en la línea de estado inferior.',
    audioOn: 'AUDIO: SÍ [M]',
    audioMuted: 'AUDIO: NO [M]',
    audioLabel: 'Activar o desactivar audio (M)',
    notesRead: (read, total) => `NOTAS LEÍDAS: ${read} / ${total}`,
    panelNoticeActive: 'Solicitud enviada. Pulsa la vista o Enter para seguir explorando. Los mensajes aparecen abajo.',
    panelNoticePassive: 'Solicitud enviada. La vista se reanuda al cerrar el panel. Los mensajes aparecen abajo.',
    keyboardLookHint: 'La captura del ratón no está disponible. Usa I J K L para mirar y W A S D o las flechas para moverte.',
  },
  inventory: {
    title: 'INVENTARIO DE BOLSILLO',
    tapes: 'Cintas',
    tokens: (count) => `Fichas: ${count}`,
    foundTokens: 'Hay tres fichas de recreativa bajo el estante de VHS.',
    forJBox: 'Caja FOR J.: Recogida',
  },
  objective: {
    forJBoth: '4. Reproduce ARCHIVE-09 en la platina [E] y recoge la caja FOR J. sobre el mostrador junto al televisor [F]. El tercer final necesita ambas cosas, en cualquier orden',
    forJArchiveOnly: '4. Reproduce ARCHIVE-09 en la platina [E] para abrir el tercer final',
    forJBoxOnly: '5. Recoge la caja FOR J. sobre el mostrador junto al televisor [F] para abrir el tercer final',
  },
  world: {
    searchFeedback: {
      'desk-notebook': 'El bloc de turnos de Julian sigue abierto: Maya fue el último nombre antes de la alarma de humo.',
      'filing-cabinet-a': 'Rebuscaste junto al archivador y encontraste 1 ficha oxidada entre el polvo.',
      'filing-cabinet-b': 'Detrás de las carpetas TAPES 01-40, Julian escribió: LEO DIJO QUE EL REFLEJO LLEGABA TARDE. Una línea suelta debajo, casi borrada: «...una cinta más, nunca registrada, guardada aparte cuando se vean las tres».',
      couch: 'Entre los cojines rojos encontraste polvo, una llave quemada y 1 ficha fría.',
      'record-player': 'La aguja apunta a un surco vacío. La voz de Sam está arañada en la etiqueta: NO REBOBINES.',
      'token-desk': 'Levantaste una ficha dorada junto al bloc de turnos de Julian.',
      'token-filing-a': 'Ficha de Maya (30-09-98) — Estaba pegada bajo el registro de ventas; ella quería cerrar el local a tiempo.',
      'token-filing-b': 'Ficha rayada de Leo (30-09-98) — Tiene una «L» grabada con navaja. Estaba sobre la pila de viejos monitores CRT; intentó desconectar el generador al ver el humo.',
      'token-couch': 'Ficha fría de Sam (30-09-98) — Quedó sobre un estante del archivo cuando pidió ayuda por el teléfono del mostrador.',
      'token-turntable': 'Había una ficha escondida bajo la caja de discos del tocadiscos.',
    },
    tapePickup: {
      'tape-001': '+ Cinta 01 recogida — Llévala al televisor y al VCR: [E] / [F] Usar TV y VCR',
      'tape-002': '+ Cinta 02 recogida — Llévala al televisor y al VCR: [E] / [F] Usar TV y VCR',
      'tape-003': '+ Cinta 03 recogida — Llévala al televisor y al VCR: [E] / [F] Usar TV y VCR',
    },
    boxAppeared: 'Ha aparecido una caja secreta con la etiqueta FOR J. en el mostrador junto al televisor. Lleva a un tercer final.',
  },
  shelf: {
    heading: 'Estante de VHS',
    deckHeader: 'DECK VCR // KV-1996',
    slotEmpty: '[ RANURA VACÍA ]',
    slotReady: '[ CINTA LISTA ]',
    intro: 'Inserta una cinta que ya recogiste en un estante o abre el Archivo en directo.',
    pickup: 'Recoger y reproducir',
    box: '[ OBJETO FÍSICO ] Caja de Julian y Maya (Cinta oculta FOR J. — Requiere 3 Polaroids)',
    boxLocked: '[ OBJETO FÍSICO ] Caja de Julian y Maya (Cinta oculta FOR J. — Requiere 3 Polaroids)',
    archive: 'Reproducir',
    lockedBy: (act) => act === 2 ? 'Bloqueada — Completa primero SNAKE.EXE (Recuerdo de Maya)' : 'Bloqueada — Completa primero LAST EXIT (Recuerdo de Leo)',
    insert: 'Insertar',
    insertButton: '[ ▶ INSERTAR CINTA ]',
    readyStatus: 'LISTA PARA INSERTAR',
    replayedStatus: 'REPRODUCIDA',
    liveStatus: '[ EN VIVO ] GRABANDO AHORA',
    replay: 'Volver a ver',
    empty: 'No llevas cintas listas. Vuelve al cuarto y busca una en los estantes.',
    tapeLocation: (act) => `No hay cinta VHS insertada \u2014 Busca la Cinta ${String(act).padStart(2, '0')} en ${act === 3 ? 'los archivadores' : 'los estantes'} del archivo`,
    noTapeReady: 'No hay una cinta nueva lista. Completa primero el capítulo de la recreativa.',
    keyHint: 'Pulsa E para insertar la primera cinta que ya recogiste.',
    boxLabel: 'Caja de Julian y Maya',
    archiveLabel: '[ EN VIVO ] ARCHIVE-09 — Cámara del televisor (Te está grabando ahora)',
    polaroidCaptured: '\u2605 Polaroid capturada',
    polaroidPending: '\u25cb Polaroid pendiente \u2014 pulsa Espacio en la anomal\u00eda',
  },
  arcade: {
    heading: 'Recreativas',
    intro: 'Completa los recuerdos en orden. Cada victoria abre el siguiente capítulo.',
    level: (act) => `NIVEL ${pad(act)}`,
    play: 'Jugar',
    simulate: 'Victoria r\u00e1pida (demo)',
    back: 'Volver a las recreativas',
    done: 'Completada',
    ready: 'Disponible',
    lockedBy: (act) => act === 1 ? 'Cabina bloqueada — reproduce la Cinta 01 y captura primero la Polaroid de Maya.' : act === 2 ? 'Cabina bloqueada — completa SNAKE.EXE y recoge primero la Cinta 02.' : 'Cabina bloqueada — completa LAST EXIT y recoge primero la Cinta 03.',
    help: {
      snake: 'Recupera los 10 fragmentos de cinta. WASD o flechas giran la serpiente. Las paredes, tu propia cola y el rastro rojo del fantasma terminan la partida.',
      shadow: 'Pelea contra el oponente desconocido. A/D o \u2190/\u2192 mover, W o \u2191 saltar, J/Z/1 r\u00e1pido, K/X/2 fuerte, L/C/3 bloquear. Un bloqueo o una esquiva baja abre una ventana de contraataque.',
      dead: 'Arrastra la perilla, o usa A/D o \u2190/\u2192 para sintonizar (Shift = pasos grandes). W/S o \u2191/\u2193 ajustan fino en 0.1 MHz. Mant\u00e9n Espacio sobre la se\u00f1al hasta que enganche.',
    },
    lore: {
      snake: 'Cada punto que devoras es un recuerdo editado. Si te muerdes la cola, la pantalla imprime: NO PUEDES GUARDAR A ALGUIEN EN UNA CINTA.',
      shadow: 'LAST EXIT est\u00e1 corrupta. Proyecta tu propia silueta repitiendo tus golpes con retraso: \u00bfPOR QU\u00c9 SIGUES PELEANDO CON EL \u00daNICO QUE SOBREVIVI\u00d3?',
      dead: 'Interferencia de la radio de emergencia del 30 de septiembre. Maya grita desde la cabina de enfrente: SAL ANTES DE QUE EL HUMO TE ALCANCE.',
    },
    label: {
      snake: 'SNAKE.EXE',
      shadow: 'LAST EXIT',
      dead: 'DEAD FREQUENCY',
    },
    signal: {
      snake: 'Se\u00f1al detectada en SNAKE.EXE',
      shadow: 'Anomal\u00eda en LAST EXIT',
      dead: 'Frecuencia activa en DEAD FREQUENCY',
    },
    won: 'Recreativa superada.',
    lost: 'Partida terminada. Pulsa Enter para intentarlo otra vez.',
    round: (current, total) => `Ronda ${current} de ${total}`,
    misses: (count) => `Fallos: ${count}`,
    lockProgress: (percent) => `Enganche ${percent}%`,
    apples: (eaten, goal) => `Manzanas: ${eaten} de ${goal}`,
    dial: 'Sinton\u00eda',
    tokens: (count) => `Fichas listas: ${count}/3`,
    noTokens: 'No hay ficha de recreativa. Busca otra en los archivadores o en el sofá rojo.',
    failureHeading: '[ SEÑAL PERDIDA // 31-09-98 ]',
    retry: 'Continuar (reintentar es gratis)',
    failureLines: {
      snake: ['Julian... la puerta sigue abierta. Sal antes de medianoche.', 'No puedes encerrarme dentro de un casete, Julian.', 'El reloj nunca marcó el 31 de septiembre... acepta lo que pasó.'],
      shadow: ['Nos dijiste que solo sería una noche más, Julian.', '¿Por qué sigues peleando contra tu propio reflejo?', 'Nadie se quedó en el club después del cierre. Solo tú.'],
      dead: ['¿Me escuchas, Julian? La línea del mostrador se cortó...', 'El humo está entrando por la puerta trasera. ¡Sal de ahí!', 'No hay nadie al otro lado de la cinta, Julian.'],
    },
    escape: 'Esc vuelve a las recreativas.',
  },
  cabinetMenu: {
    trapped: (friend) => `Atrapad${friend === 'Maya' ? 'a' : 'o'} dentro: ${friend}`,
    objective: {
      snake: 'Recupera los 10 fragmentos de cinta. Evita las colisiones y la serpiente fantasma.',
      shadow: 'Derrota al oponente. Esquiva, bloquea y contraataca.',
      dead: 'Sintoniza la radio, mant\u00e9n la se\u00f1al y repite los tonos. Tres errores terminan la partida.',
    },
    controls: {
      snake: 'WASD o flechas (o la palanca en pantalla) giran la serpiente.',
      shadow: 'A/D o \u2190/\u2192 mover, W o \u2191 saltar, J/Z/1 r\u00e1pido, K/X/2 fuerte, L/C/3 bloquear.',
      dead: 'Arrastra la perilla, o A/D o \u2190/\u2192 sintonizan (Shift = pasos grandes). W/S o \u2191/\u2193 fino 0.1 MHz. 1-4: tonos. Intro: transmitir.',
    },
    startNote: 'Jugar inserta la moneda y abre el juego. Solo se usa una ficha si ganas. Volver no gasta nada.',
    tokens: (count) => `Fichas: ${count}`,
    start: 'JUGAR',
    retry: 'REINTENTAR',
    back: 'SALIR',
    retryLine: 'Partida perdida \u2014 reintentar es gratis',
    keys: 'Arriba/Abajo eligen. Enter o Espacio confirman. Esc sale.',
    hiScore: 'PUNTUACI\u00d3N M\u00c1X.',
    compact: {
      shadow: {
        controlKeys: [
          { keys: 'A/D \u00b7 \u2190/\u2192', action: 'Mover' },
          { keys: 'W \u00b7 \u2191', action: 'Saltar' },
          { keys: 'J/Z/1', action: 'R\u00e1pido' },
          { keys: 'K/X/2', action: 'Fuerte' },
          { keys: 'L/C/3', action: 'Bloquear' },
        ],
        startNote: 'Solo se gasta una ficha al ganar.',
        keys: 'Enter confirma \u00b7 Esc sale',
      },
    },
  },
  action: {
    insertTape: 'INSERTANDO CINTA',
    tapeLabel: (tapeId) => tapeId === 'archive-09' ? 'ARCHIVO 09' : `CINTA ${tapeId.slice(-1).padStart(2, '0')}`,
    clueToArcade: (machine) => `Se\u00f1al detectada en ${machine}`,
    insertCoin: (machine) => `INSERTA FICHA \u00b7 ${machine}`,
    skip: 'Saltar interacci\u00f3n',
  },
  memory: {
    lore: (machine) => machine.includes('SNAKE')
      ? `Julian descubri\u00f3 que el r\u00e9cord de Maya segu\u00eda latiendo dentro de ${machine}.`
      : machine.includes('LAST EXIT')
        ? 'Julian descubri\u00f3 que la silueta de Leo se mov\u00eda cuando la pantalla ya estaba quieta.'
        : `Julian descubri\u00f3 que el canal muerto repet\u00eda 31-09-98 a trav\u00e9s de ${machine}.`,
    evidence: (machine) => `Prueba recuperada: ${machine} segu\u00eda grabando despu\u00e9s del incendio.`,
    scene: {
      snake: { title: 'MAYA // CINTA REBOBINADA', caption: 'El rebobinado revela las ventanas tapiadas de 1997. Julian editaba v\u00eddeos viejos mucho antes del incendio.' },
      shadow: { title: 'LEO // PASILLO TRASERO', caption: 'El generador lanza chispas. La silueta de Leo se\u00f1ala el cable y advierte a Julian que no lo toque.' },
      dead: { title: 'SAM // FRECUENCIA MUERTA', caption: 'Un dial de radio rojo y verde capta la llamada de auxilio de Sam entre el humo y despierta ARCHIVE-09.' },
    },
    recoveredStamp: '[ MEMORIA RECUPERADA // 31-09-98 ]',
  },
  endings: {
    continue: 'Continuar a la credencial',
    lockedName: '\ud83d\udd12 Lo que dec\u00eda FOR J.',
    missingPrefix: 'Faltan: ',
    voice: 'Maya: Nunca te culpes, Julian. Sal y vive.',
  },
  secret: {
    polaroids: (have, need) => `${need} Polaroids an\u00f3malas (${have}/${need})`,
    box: 'Caja de Julian y Maya',
    arcade: (name) => `Recreativa: ${name}`,
  },
  member: {
    time: 'Tiempo',
    polaroids: 'Polaroids',
    arcades: 'Recreativas',
    close: 'Cerrar credencial',
    power: '[ POWER \u23fb ]',
    noTime: '--:--',
    slot: { rescuedFeminine: 'Rescatada', rescuedMasculine: 'Rescatado', developed: 'Foto hecha', empty: 'Vac\u00eda' },
    titles: {
      'first-friday': 'El Que Abri\u00f3 la Puerta',
      'eye-of-the-lens': 'Testigo de la Sala Vac\u00eda',
      'september-guardian': 'Residente del 31-09-98',
      'relentless-archivist': 'El Que Escuch\u00f3 FOR J.',
    },
    stamps: {
      'first-friday': 'Abriste la puerta antes de que el reloj pudiera reiniciarse.',
      'eye-of-the-lens': 'Conservaste la Polaroid que demostraba que la sala estaba vac\u00eda.',
      'september-guardian': 'Pasaste de las 23:59 y la cinta aprendi\u00f3 tu nombre.',
      'relentless-archivist': 'Escuchaste el mensaje escondido bajo FOR J.',
    },
  },
};

export function getFlowStrings(language: Language): FlowStrings {
  return language === 'es' ? ES : EN;
}

function gameName(gameId: string): string {
  return ACTS.find((act) => act.gameId === gameId)?.gameName ?? gameId;
}

export function arcadeKindForGame(gameId: string): ArcadeKind {
  const act = ACT_LINKS.find((link) => link.gameId === gameId)?.act;
  return act === 1 ? 'snake' : act === 2 ? 'shadow' : 'dead';
}

export function cabinetLabel(gameId: string, language: Language): string {
  const strings = getFlowStrings(language).arcade;
  return strings.label[arcadeKindForGame(gameId)];
}

export function arcadeAwakenedNotice(gameId: string, language: Language): string {
  const machine = cabinetLabel(gameId, language);
  return language === 'es'
    ? `La cabina ${machine} acaba de encenderse sola.`
    : `The ${machine} cabinet has just switched on by itself.`;
}

/** Readable text for one missing requirement of the secret ending. Never shows raw ids. */
export function formatSecretRequirement(requirement: SecretRequirement, language: Language): string {
  const strings = getFlowStrings(language).secret;
  switch (requirement.kind) {
    case 'tape':
      return shelfTapeLabel(requirement.tapeId, language);
    case 'arcade':
      return strings.arcade(cabinetLabel(requirement.gameId, language));
    case 'box':
      return strings.box;
    case 'polaroids':
      return strings.polaroids(requirement.have, requirement.need);
  }
}

export type FriendName = 'Maya' | 'Leo' | 'Sam';

/** Which Friend each act belongs to. Act numbers come from ACT_LINKS. */
export const FRIEND_BY_ACT: Readonly<Record<1 | 2 | 3, FriendName>> = { 1: 'Maya', 2: 'Leo', 3: 'Sam' };

export function friendForGame(gameId: string): FriendName | null {
  const act = ACT_LINKS.find((link) => link.gameId === gameId)?.act;
  return act ? FRIEND_BY_ACT[act as 1 | 2 | 3] ?? null : null;
}

export function friendForTape(tapeId: string): FriendName | null {
  const act = ACT_LINKS.find((link) => link.tapeId === tapeId)?.act;
  return act ? FRIEND_BY_ACT[act as 1 | 2 | 3] ?? null : null;
}

/** One-line Friend reference for a tape: who is trapped, and in which cabinet. Empty for unknown tapes. */
export function tapeFriendLine(tapeId: string, language: Language): string {
  const link = ACT_LINKS.find((entry) => entry.tapeId === tapeId);
  const friend = friendForTape(tapeId);
  if (!link || !friend) return '';
  const machine = cabinetLabel(link.gameId, language);
  return language === 'es'
    ? `${friend} \u2014 atrapad${friend === 'Maya' ? 'a' : 'o'} en ${machine}`
    : `${friend} \u2014 trapped in ${machine}`;
}

/** Short, lower-case reason a cabinet is locked, or null when the reason is absent or has no text. */
function lockReasonText(rescue: CabinetRescueState, language: Language): string | null {
  const es = language === 'es';
  switch (rescue.lockReason) {
    case 'missing-tape':
      return es ? `encuentra la Cinta 0${rescue.act}` : `find Tape 0${rescue.act}`;
    case 'missing-clue':
      return es ? 'mira la cinta para hallar la pista' : 'watch the tape for the clue';
    case 'missing-polaroid':
      return es ? 'captura la Polaroid' : 'capture the Polaroid';
    case 'previous-cabinet': {
      const previous = ACT_LINKS.find((link) => link.act === rescue.act - 1);
      if (!previous) return null;
      const label = cabinetLabel(previous.gameId, language);
      return es ? `gana primero ${label}` : `win ${label} first`;
    }
    default:
      return null;
  }
}

/**
 * Localized label for one cabinet's rescue state. Every state names the trapped friend.
 * Spanish gender agrees with the friend, the same rule as `tapeFriendLine`: Maya is feminine
 * (bloqueada, rescatada), Leo and Sam are masculine (bloqueado, rescatado).
 * A locked cabinet with no usable `lockReason` falls back to the `arcade.lockedBy` text.
 */
export function cabinetStatusLabel(rescue: CabinetRescueState, language: Language): string {
  const friend = FRIEND_BY_ACT[rescue.act];
  const es = language === 'es';
  const feminine = friend === 'Maya';
  if (rescue.status === 'locked') {
    const reason = lockReasonText(rescue, language) ?? getFlowStrings(language).arcade.lockedBy(rescue.act);
    return es ? `${friend} \u2014 Bloquead${feminine ? 'a' : 'o'}: ${reason}` : `${friend} \u2014 Locked: ${reason}`;
  }
  if (rescue.status === 'ready') return es ? `${friend} \u2014 A\u00fan sin rescatar` : `${friend} \u2014 Not yet rescued`;
  return es
    ? `Recuerdo recuperado \u2014 ${friend} rescatad${feminine ? 'a' : 'o'}`
    : `Memory recovered \u2014 ${friend} rescued`;
}

/** Cabinet name for the quick win, memory card and world toast. */
export function cabinetName(gameId: string): string {
  return ACT_LINKS.some((link) => link.gameId === gameId) ? gameName(gameId) : gameId;
}
