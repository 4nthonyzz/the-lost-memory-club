import type { Language } from '../i18n';
import { ACTS, ARCHIVE_TAPE, ENDINGS, type EndingDefinition, type EndingId } from './memoryCatalog';
import type { ClubAtmosphere, ClubStage, JournalFragment } from './narrativeEvaluator';

export type NarrativeObjective =
  | { kind: 'secret-ending-ready' }
  | { kind: 'choose-ending' }
  | { kind: 'restore-archive' }
  | { kind: 'find-tape'; tapeId: string }
  | { kind: 'play-tape'; tapeId: string }
  | { kind: 'play-game'; tapeId: string; gameName: string }
  | { kind: 'locked' };

export interface LocalizedFragment {
  id: string;
  title: string;
  text: string;
  caption: string;
}

export interface LocalizedEnding {
  id: EndingId;
  title: string;
  choiceLabel: string;
  text: string;
}

export interface LocalizedAtmosphere {
  stage: ClubStage;
  stageLabel: string;
  distortion: number;
  headline: string;
  whispers: readonly string[];
  nextObjective: string;
}

interface CopyPair {
  title: string;
  text: string;
}

export const TAPE_TITLES_ES: Readonly<Record<string, string>> = {
  'tape-001': '23:14 \u2014 La fiesta que nunca existi\u00f3',
  'tape-002': '23:41 \u2014 La llave sobre el mostrador',
  'tape-003': '23:58 \u2014 El sabotaje',
  'archive-09': 'Archivo 09 \u2014 REC \u25cf EN DIRECTO',
};

export const FRAGMENT_COPY_ES: Readonly<Record<string, CopyPair>> = {
  'tape-001:memory': {
    title: TAPE_TITLES_ES['tape-001'] ?? '',
    text: 'La cinta dice 23:14. Maya, Leo y Sam celebran frente a SNAKE.EXE, pero la primera Polaroid revela las ventanas tapiadas, los vasos cubiertos de polvo y una verdad peor: Julian edit\u00f3 grabaciones antiguas de 1997 para fingir que segu\u00edan juntos.',
  },
  'tape-001:clue': {
    title: 'La mentira de SNAKE.EXE',
    text: 'Cada punto que devoras es un recuerdo editado. La pantalla imprime: NO PUEDES GUARDAR A ALGUIEN EN UNA CINTA. Bajo la est\u00e1tica aparece 31-09-98 y la cabina despierta como si acabara de o\u00edrte.',
  },
  'tape-002:memory': {
    title: TAPE_TITLES_ES['tape-002'] ?? '',
    text: 'Maya entra bajo la tormenta para devolver su llave de empleada. Le dice a Julian que el club cerr\u00f3, que los dem\u00e1s se fueron y que tiene que aceptar octubre. En el reflejo de la puerta aparecen faros. Ella deja una cinta marcada FOR J.',
  },
  'tape-002:clue': {
    title: 'El reflejo de LAST EXIT',
    text: 'La cabina corrupta proyecta una silueta que repite tus golpes con retraso. La pregunta aparece en rojo: \u00bfPOR QU\u00c9 SIGUES PELEANDO CON EL \u00daNICO QUE SOBREVIVI\u00d3?',
  },
  'tape-003:memory': {
    title: TAPE_TITLES_ES['tape-003'] ?? '',
    text: 'A las 23:58, Julian arranca los cables del reloj digital y puentea el generador para impedir que el calendario marque 01-10-98. El cortocircuito convierte el local en humo y luz blanca.',
  },
  'tape-003:clue': {
    title: 'La frecuencia de emergencia',
    text: 'La radio de emergencia del 30 de septiembre capta a Maya gritando desde la cabina de enfrente: SAL DEL LOCAL ANTES DE QUE EL HUMO TE ALCANCE. La transmisión se corta antes de decir dónde está.',
  },
  'archive-09:memory': {
    title: 'Archivo 09 · REC EN DIRECTO',
    text: 'El Archivo 09 no es una cinta maestra. Es la cámara del televisor grabándote ahora mismo. Sobre tu hombro, el reloj intenta pasar de las 23:59.',
  },
  'archive-09:truth': {
    title: 'Lo que decía FOR J.',
    text: 'Maya nunca te culpó. Sabía que el incendio fue un accidente y dejó un mensaje para que te perdonaras y vivieras fuera del videoclub. La caja lleva una última etiqueta: ARCHIVE-10: MAYA.',
  },
};

export const FRAGMENT_CAPTIONS: Readonly<Record<string, Record<Language, string>>> = {
  'tape-001:memory': { en: '23:14 · THE PARTY THAT NEVER EXISTED', es: '23:14 · LA FIESTA QUE NUNCA EXISTIÓ' },
  'tape-001:clue': { en: 'SNAKE.EXE · EDITED MEMORY', es: 'SNAKE.EXE · RECUERDO EDITADO' },
  'tape-002:memory': { en: '23:41 · THE KEY ON THE COUNTER', es: '23:41 · LA LLAVE SOBRE EL MOSTRADOR' },
  'tape-002:clue': { en: 'LAST EXIT // SHADOW FIGHT', es: 'LAST EXIT // SHADOW FIGHT' },
  'tape-003:memory': { en: '23:58 · THE SABOTAGE', es: '23:58 · EL SABOTAJE' },
  'tape-003:clue': { en: 'DEAD FREQUENCY · EMERGENCY', es: 'DEAD FREQUENCY · EMERGENCIA' },
  'archive-09:memory': { en: 'ARCHIVE 09 · REC LIVE', es: 'ARCHIVO 09 · REC EN DIRECTO' },
  'archive-09:truth': { en: 'FOR J. · MAYA', es: 'FOR J. · MAYA' },
};

export const ENDINGS_ES: Readonly<Record<EndingId, Omit<LocalizedEnding, 'id'>>> = {
  'bittersweet-dawn': {
    title: '1 de Octubre',
    choiceLabel: 'Apagar el televisor y abrir la puerta',
    text: 'Apagas el televisor. Al abrir la puerta, el amanecer es real: 1 de octubre de 1998, aire fr\u00edo, ning\u00fan ne\u00f3n y ninguna voz llam\u00e1ndote por tu nombre. Cruzas antes de que el reloj pueda inventar otro d\u00eda.',
  },
  'forever-1998': {
    title: '31-09-98 Eterno',
    choiceLabel: 'Pulsar PLAY otra vez',
    text: 'Pulsas PLAY. Los neones regresan, pero tus amigos son siluetas de est\u00e1tica con sonrisas congeladas. La cinta no tiene otro lugar donde ponerlos. T\u00fa tampoco.',
  },
  'archivists-truth': {
    title: 'Lo que dec\u00eda FOR J.',
    choiceLabel: 'Escuchar el mensaje de FOR J.',
    text: 'Maya nunca te culp\u00f3. Su voz atraviesa la cinta final sin distorsi\u00f3n: sal del videoclub, perd\u00f3nate y vive donde el calendario avance. La caja lleva una \u00faltima etiqueta: ARCHIVE-10: MAYA.',
  },
};

export const STAGE_COPY_ES: Readonly<Record<ClubStage, { label: string; headline: string; whispers: readonly string[] }>> = {
  dormant: {
    label: 'Dormido',
    headline: 'Las cintas esperan a la persona que las grab\u00f3.',
    whispers: ['El ne\u00f3n zumba bajo las tablas del suelo.', 'Una etiqueta de la estanter\u00eda est\u00e1 escrita con tu letra.'],
  },
  stirring: {
    label: 'Despertando',
    headline: 'El club ha empezado a corregir tus recuerdos.',
    whispers: ['Una cinta se rebobina cuando le das la espalda.', 'La CRT est\u00e1 caliente, aunque el enchufe ha desaparecido.'],
  },
  watching: {
    label: 'Observando',
    headline: 'Las pantallas no muestran el pasado. Te observan recordarlo.',
    whispers: ['Cada reflejo llega medio segundo tarde.', 'Alguien se r\u00ede desde dentro de la videograbadora cerrada.'],
  },
  shifted: {
    label: 'Incendiado',
    headline: 'El incendio sigue ocurriendo en alg\u00fan lugar de las paredes.',
    whispers: ['El plano del local termina donde empieza el humo.', 'Un cuarto juego de huellas se detiene frente al televisor.'],
  },
  'archive-open': {
    label: 'ARCHIVE-09 en directo',
    headline: 'ARCHIVE 09 est\u00e1 en directo. La c\u00e1mara te ha encontrado.',
    whispers: ['La puerta principal se abre a la misma habitaci\u00f3n.', 'Maya espera dentro de la cinta marcada FOR J.'],
  },
};

export const STAGE_LABELS_EN: Readonly<Record<ClubStage, string>> = {
  dormant: 'Dormant',
  stirring: 'Stirring',
  watching: 'Watching',
  shifted: 'Shifted',
  'archive-open': 'Archive open',
};

export function tapeTitle(tapeId: string, language: Language): string {
  if (language === 'es') return TAPE_TITLES_ES[tapeId] ?? tapeId;
  if (tapeId === ARCHIVE_TAPE.id) return ARCHIVE_TAPE.title;
  return ACTS.find((act) => act.tape.id === tapeId)?.tape.title ?? tapeId;
}

export function describeObjective(objective: NarrativeObjective, language: Language): string {
  const spanish = language === 'es';
  switch (objective.kind) {
    case 'secret-ending-ready':
      return spanish ? 'El \u00faltimo fotograma est\u00e1 listo. Escucha FOR J. y decide si sales.' : 'The last frame is ready. Listen to FOR J. and decide whether you leave.';
    case 'choose-ending':
      return spanish
        ? 'Elige: apagar el televisor, volver a pulsar PLAY o escuchar lo que dec\u00eda FOR J.'
        : 'Choose: turn off the television, press PLAY again, or listen to what FOR J. said.';
    case 'restore-archive':
      return spanish ? 'Restaura el Archivo 09 en el CRT.' : 'Restore Archive 09 at the CRT.';
    case 'find-tape':
      return spanish ? `Encuentra la cinta "${tapeTitle(objective.tapeId, language)}".` : `Find the tape "${tapeTitle(objective.tapeId, language)}".`;
    case 'play-tape':
      return spanish
        ? `Reproduce "${tapeTitle(objective.tapeId, language)}" y pausa cuando la imagen se delate.`
        : `Play "${tapeTitle(objective.tapeId, language)}" and pause when the picture betrays itself.`;
    case 'play-game':
      return spanish ? `Juega a ${objective.gameName} en la m\u00e1quina recreativa.` : `Play ${objective.gameName} at the arcade.`;
    case 'locked':
      return spanish ? 'Termina primero el recuerdo anterior.' : 'Finish the previous memory first.';
  }
}

export function localizeFragment(fragment: JournalFragment, language: Language): LocalizedFragment {
  const caption = FRAGMENT_CAPTIONS[fragment.id]?.[language] ?? '';
  const spanish = language === 'es' ? FRAGMENT_COPY_ES[fragment.id] : undefined;
  return { id: fragment.id, title: spanish?.title ?? fragment.title, text: spanish?.text ?? fragment.text, caption };
}

export function localizeEnding(ending: EndingDefinition, language: Language): LocalizedEnding {
  if (language === 'es') return { id: ending.id, ...ENDINGS_ES[ending.id] };
  return { id: ending.id, title: ending.title, choiceLabel: ending.choiceLabel, text: ending.text };
}

export function localizeEndings(ids: readonly EndingId[], language: Language): LocalizedEnding[] {
  return ENDINGS.filter((ending) => ids.includes(ending.id)).map((ending) => localizeEnding(ending, language));
}

export function localizeAtmosphere(atmosphere: ClubAtmosphere, language: Language): LocalizedAtmosphere {
  const spanish = language === 'es' ? STAGE_COPY_ES[atmosphere.stage] : undefined;
  return {
    stage: atmosphere.stage,
    stageLabel: spanish?.label ?? STAGE_LABELS_EN[atmosphere.stage],
    distortion: atmosphere.distortion,
    headline: spanish?.headline ?? atmosphere.headline,
    whispers: spanish?.whispers ?? atmosphere.whispers,
    nextObjective: describeObjective(atmosphere.objective, language),
  };
}
