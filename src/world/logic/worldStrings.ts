// Pure module: Spanish tables and language lookups for the English-only texts owned by src/world.
// English text is never copied for data that already has an English source: the Archive Documents come from
// archiveDocuments.ts and the turntable texts from turntableCatalog.ts. The few English texts that only existed inline
// in a component (capture chip, WebGL fallback, world aria label, INSERT COIN cue, card aria labels) live here as the
// single source; task 5.2 replaces the inline copies with calls into this module.
// Non-ASCII characters are written as \u escapes (a with acute is \u00e1, n with tilde is \u00f1, and so on).
import {
  ARCHIVE_DOCUMENTS,
  ARCHIVE_FOOTER_HINT,
  BOOK_PAGE_HEADINGS,
  BOOK_PAGE_NUMBERS,
  BOOK_STAMP_TEXT,
  CABINET_AWAITING_SERVICE,
  PAGE_LABELS,
  type ArchiveDocument,
  type DocBlock,
  type DocPage,
  type DocSpec,
} from './archiveDocuments';
import {
  TURNTABLE_CARD_TAG,
  TURNTABLE_CARD_TITLE,
  TURNTABLE_FOOTER_HINT,
  TURNTABLE_LINER_NOTE,
  TURNTABLE_STOPPED_LABEL,
  trackBpmLabel,
  turntableStatusText,
} from '../overlay/turntableCatalog';
import { MUSIC_CATALOG, SILENT_TRACK, type MusicCatalogEntry } from '../audio/worldAudio';
import type { FriendId, ReadableId } from '../worldTypes';

export type WorldLanguage = 'en' | 'es';

/**
 * Names, codes and units that stay identical in both languages (game titles, characters, tape handle, units).
 * Used by tests to strip proper nouns before checking that Spanish text contains no English words.
 */
export const WORLD_PROPER_NOUNS: readonly string[] = Object.freeze([
  'SNAKE.EXE',
  'LAST EXIT',
  'DEAD FREQUENCY',
  'TAPE 001',
  'FOR J.',
  'KV-1996',
  'HI-FI',
  'JULIAN',
  'Julian',
  'Maya',
  'Leo',
  'Sam',
  'VHS',
  'VCR',
  'CRT',
  'BPM',
  'MHz',
]);

// ---------------------------------------------------------------------------------------------------------------
// Archive Documents
// ---------------------------------------------------------------------------------------------------------------

/** Spanish text of one block. The highlight flag is taken from the English block at the same index. */
export interface EsBlockText {
  heading: string;
  lines: readonly string[];
}

/** Spanish text of one document. Theme, accent and highlight flags are shared with the English data. */
export interface EsDocumentText {
  tag: string;
  title: string;
  status: string;
  statusLine?: string;
  specs: readonly DocSpec[];
  pages: readonly [readonly EsBlockText[], readonly EsBlockText[]];
}

const CABINET_ONLINE_ES = 'Estado de la m\u00e1quina: en servicio, ranura de monedas activa';
const CABINET_AWAITING_SERVICE_ES = 'Estado de la m\u00e1quina: pendiente de reparaci\u00f3n';

export const PAGE_LABELS_ES: readonly [string, string] = ['[1] RESUMEN Y REGLAS', '[2] REGISTRO DEL T\u00c9CNICO / ANOMAL\u00cdAS'];
export const ARCHIVE_FOOTER_HINT_ES = 'Pulsa 1 / 2 para cambiar de p\u00e1gina \u00b7 E o al\u00e9jate para cerrar';
export const BOOK_PAGE_HEADINGS_ES: readonly [string, string] = ['P\u00c1GINA 01 // RESUMEN Y REGLAS', 'P\u00c1GINA 02 // REGISTRO DEL T\u00c9CNICO / ANOMAL\u00cdAS'];
export const BOOK_PAGE_NUMBERS_ES: readonly [string, string] = ['P\u00c1G. 01', 'P\u00c1G. 02'];
export const BOOK_STAMP_TEXT_ES = 'CLUB DE LA MEMORIA PERDIDA // COPIA DEL ARCHIVO';

export const ARCHIVE_DOCUMENTS_ES: Readonly<Record<ReadableId, EsDocumentText>> = Object.freeze({
  'manual-snake': {
    tag: 'MANUAL DE LA RECREATIVA // M\u00c1QUINA 01',
    title: 'Manual de SNAKE.EXE',
    status: 'M\u00c1QUINA 01 // JUGABLE',
    specs: [
      { label: 'M\u00c1QUINA', value: '01' },
      { label: 'SOPORTE', value: 'CINTA VHS' },
      { label: 'PELIGRO', value: 'SERPIENTE DE SOMBRA' },
    ],
    pages: [
      [
        {
          heading: 'OBJETIVO',
          lines: [
            'Gu\u00eda a la serpiente de cinta magn\u00e9tica VHS por la pantalla.',
            'Recoge diez fragmentos de cinta para alargar la cinta y recuperar el recuerdo.',
          ],
        },
        {
          heading: 'CONTROLES',
          lines: [
            'Dirige la cabeza con WASD o flechas. Pulsa Intro para empezar.',
            'Pulsa Esc para salir de la m\u00e1quina.',
            'Nunca cruces tu propia cola.',
          ],
        },
        {
          heading: 'ANOMAL\u00cdA DE SOMBRA',
          lines: [
            'AVISO: una serpiente de sombra, hilada con cinta desenrollada, sigue el camino que recorriste antes.',
            'Con el tiempo su rastro se vuelve rojo y mortal. Si toca tu cabeza, la partida termina.',
          ],
        },
      ],
      [
        {
          heading: 'NOTA DEL T\u00c9CNICO',
          lines: ['La pantalla de puntuaci\u00f3n a veces parpadea con un c\u00f3digo breve antes de desvanecerse.'],
        },
        {
          heading: 'C\u00d3DIGO OCULTO',
          lines: ['An\u00f3talo. Puede abrir algo en el archivo.', 'Solo se muestra un instante, as\u00ed que ten un bol\u00edgrafo a mano.'],
        },
        {
          heading: 'ESCUCHA CON ATENCI\u00d3N',
          lines: [
            'Maya es la voz que esta m\u00e1quina intenta borrar de la cinta.',
            'Escucha el aviso del fantasma, el latido tras el noveno fragmento, la est\u00e1tica, la distorsi\u00f3n y la interferencia de se\u00f1al.',
          ],
        },
      ],
    ],
  },
  'manual-maze': {
    tag: 'MANUAL DE LA RECREATIVA // M\u00c1QUINA 02',
    title: 'Manual de LAST EXIT',
    status: 'M\u00c1QUINA 02 // JUGABLE',
    specs: [
      { label: 'M\u00c1QUINA', value: '02' },
      { label: 'FRAGMENTOS', value: '3' },
      { label: 'PELIGRO', value: 'ENTIDAD' },
    ],
    pages: [
      [
        {
          heading: 'OBJETIVO',
          lines: [
            'LAST EXIT es un combate cuerpo a cuerpo contra un rival que copia tu forma de moverte.',
            'Gana el combate para recuperar el recuerdo, una fotograf\u00eda rota en tres fragmentos.',
          ],
        },
        {
          heading: 'CONTROLES',
          lines: [
            'Mu\u00e9vete con A o D, o con las flechas izquierda y derecha. Salta con W o la flecha arriba.',
            'Ataque r\u00e1pido: J, Z o 1. Ataque fuerte: K, X o 2.',
            'Bloqueo: L, C o 3.',
            'Pulsa Esc para salir de la m\u00e1quina.',
          ],
        },
        {
          heading: 'PELIGRO DE LA ENTIDAD',
          lines: [
            'El rival se adapta y refleja tus movimientos durante cuatro fases, hasta terminar en un reflejo.',
            'Un bloqueo o una esquiva baja abre una breve ventana de contraataque. Golpea antes de que se cierre.',
          ],
        },
      ],
      [
        {
          heading: 'REGISTRO DEL T\u00c9CNICO',
          lines: ['La ranura de monedas vuelve a funcionar. La placa se repar\u00f3 despu\u00e9s de que cambiara la sala.'],
        },
        {
          heading: 'ANOMAL\u00cdA',
          lines: ['La figura de la fotograf\u00eda de servicio no coincide con el diagrama de la m\u00e1quina.'],
        },
        {
          heading: 'ESCUCHA CON ATENCI\u00d3N',
          lines: [
            'Leo es el amigo que esta m\u00e1quina copi\u00f3. Su recuerdo es la Cinta 02, 23:41, La llave sobre el mostrador.',
            'Escucha el aviso del ataque enemigo: un ataque BAJO significa saltar. Cuando oigas la se\u00f1al de contraataque listo, golpea.',
          ],
        },
      ],
    ],
    statusLine: CABINET_ONLINE_ES,
  },
  'manual-frequency': {
    tag: 'MANUAL DE LA RECREATIVA // M\u00c1QUINA 03',
    title: 'Manual de DEAD FREQUENCY',
    status: 'M\u00c1QUINA 03 // JUGABLE',
    specs: [
      { label: 'M\u00c1QUINA', value: '03' },
      { label: 'PORTADORA', value: '89.4 MHz' },
      { label: 'MODO', value: 'MEMORIA DE TONOS' },
    ],
    pages: [
      [
        {
          heading: 'OBJETIVO',
          lines: [
            'DEAD FREQUENCY es un juego de radio de cinco rondas. Sintoniza el dial en una emisora y repite el patr\u00f3n de tonos que reproduce.',
            'El patr\u00f3n se alarga en cada ronda. Tres errores terminan la sesi\u00f3n.',
          ],
        },
        {
          heading: 'CONTROLES',
          lines: [
            'Sintoniza: arrastra la perilla con el rat\u00f3n, o pulsa A o D, o las flechas izquierda y derecha.',
            'Mant\u00e9n May\u00fas para pasos grandes. Pulsa W o S, o las flechas arriba y abajo, para el ajuste fino de 0,1 MHz.',
            'Tonos: pulsa 1 a 4 o haz clic en los botones. Retroceso deshace, C borra, R repite, Intro transmite.',
            'Pulsa Esc para salir de la m\u00e1quina.',
          ],
        },
        {
          heading: 'PROTOCOLO DE SINTONIZACI\u00d3N',
          lines: [
            'Gira la perilla hasta que la voz se aclare y mant\u00e9n la se\u00f1al. En las rondas finales se desplaza, as\u00ed que s\u00edguela.',
            'Escucha los silencios entre los tonos, porque los silencios importan.',
            'Portadora de referencia: 89.4 MHz.',
          ],
        },
      ],
      [
        {
          heading: 'ANOMAL\u00cdA DE INGENIER\u00cdA',
          lines: [
            'Aparece una portadora cerca de 89.4 MHz donde no deber\u00eda haber ninguna emisora.',
            'No pudimos rastrear el origen.',
          ],
        },
        {
          heading: 'NOTA DEL T\u00c9CNICO',
          lines: ['Los tonos no se detienen cuando la m\u00e1quina se apaga.'],
        },
        {
          heading: 'ESCUCHA CON ATENCI\u00d3N',
          lines: [
            'Sam es el amigo que esta m\u00e1quina sintoniz\u00f3. Su recuerdo es la Cinta 03, 23:58, El sabotaje, la radio de emergencia.',
            'Escucha la voz de la emisora y los cuatro tonos: latido, campana, pitido y melod\u00eda. La est\u00e1tica se desvanece cuando la se\u00f1al se fija. Un pulso de deriva avisa de que la se\u00f1al se mover\u00e1, y un chasquido significa que se ha desplazado.',
          ],
        },
      ],
    ],
    statusLine: CABINET_ONLINE_ES,
  },
  'desk-notebook': {
    tag: 'REGISTRO DEL T\u00c9CNICO // NOV 1996',
    title: 'Cuaderno de turnos',
    status: 'CUADERNO // TURNO DE NOCHE',
    specs: [
      { label: 'MES', value: 'NOV 1996' },
      { label: 'ENTRADAS', value: '3' },
      { label: 'TURNO', value: 'NOCHE' },
    ],
    pages: [
      [
        {
          heading: '12 NOV, 23:40',
          lines: ['Otra subida de tensi\u00f3n durante el turno tard\u00edo.', 'Todas las m\u00e1quinas parpadearon y las luces bajaron durante una lenta cuenta de tres.'],
        },
        {
          heading: '13 NOV',
          lines: [
            'Esta ma\u00f1ana encontr\u00e9 cintas sin etiqueta en la consola. Nadie las firm\u00f3 como retiradas.',
            'Cerr\u00e9 la m\u00e1quina y dej\u00e9 una nota para el due\u00f1o.',
          ],
        },
        {
          heading: '14 NOV',
          lines: ['Las cintas volvieron a estar en la consola.', '- Encargado del club, turno de noche'],
        },
      ],
      [
        {
          heading: 'NOTA AL MARGEN',
          lines: ['Las subidas de tensi\u00f3n llegan antes de que aparezcan las cintas, nunca despu\u00e9s.'],
        },
        {
          heading: 'PREGUNTA ABIERTA',
          lines: ['\u00bfQui\u00e9n devuelve las cintas a la consola despu\u00e9s de cerrar la m\u00e1quina?'],
        },
        {
          heading: 'AMBAS, EN CUALQUIER ORDEN',
          lines: [
            'Maya dej\u00f3 una caja en el mostrador junto al televisor, marcada FOR J. En el paquete escribi\u00f3 "Para Julian".',
            'ARCHIVE-09 es la cinta alterada por el fuego, la grabaci\u00f3n de Julian de esa noche, de 23:00 a 23:58. Muestra lo que pas\u00f3.',
            'Julian necesita ambas. La caja guarda la cinta que Maya le dej\u00f3, y solo se reproduce como la verdad cuando el archivo la muestra.',
          ],
        },
      ],
    ],
  },
  'cork-board': {
    tag: 'TABL\u00d3N DE PRUEBAS // INFORME DE INCIDENTE',
    title: 'Tabl\u00f3n de investigaci\u00f3n',
    status: 'EXPEDIENTE // SIN RESOLVER',
    specs: [
      { label: 'FOTOS', value: '3' },
      { label: 'HILO', value: 'ROJO' },
      { label: 'AVISO', value: 'SIN FIRMA' },
    ],
    pages: [
      [
        {
          heading: 'POLAROIDS CLAVADAS',
          lines: [
            'El mostrador de recepci\u00f3n despu\u00e9s del cierre, un pasillo borroso y una silla vac\u00eda frente al televisor.',
            'Cada una est\u00e1 fechada con una noche de diferencia.',
          ],
        },
        {
          heading: 'HILO ROJO',
          lines: [
            'Une las tres fotograf\u00edas con una cronolog\u00eda escrita a mano.',
            'La \u00faltima entrada est\u00e1 rodeada dos veces y qued\u00f3 sin terminar.',
          ],
        },
        {
          heading: 'AVISO DE CIERRE',
          lines: [
            '\u00abEl Club de la Memoria Perdida permanece cerrado hasta nuevo aviso. Por favor, devuelvan todas las cintas prestadas.\u00bb',
            'No lleva firma.',
          ],
        },
      ],
      [
        {
          heading: 'NOTAS DEL INVESTIGADOR',
          lines: ['La silla vac\u00eda es el \u00fanico objeto que aparece en todas las fotograf\u00edas.'],
        },
        {
          heading: 'ENTRADA SIN TERMINAR',
          lines: ['Quien rode\u00f3 la \u00faltima entrada de la cronolog\u00eda no termin\u00f3 de escribirla.'],
        },
      ],
    ],
  },
  'poster-shift': {
    tag: 'AVISO DEL ARCHIVO // SE\u00d1AL',
    title: 'La se\u00f1al recuerda',
    status: 'AVISO // ANOMAL\u00cdA DE REBOBINADO',
    specs: [
      { label: 'SOPORTE', value: 'FOLLETO ROTO' },
      { label: 'SE\u00d1AL', value: 'CINTA' },
      { label: 'SALA', value: 'CAMBIADA' },
    ],
    pages: [
      [
        {
          heading: 'AVISO',
          lines: ['Un aviso roto pegado sobre un folleto m\u00e1s antiguo.', 'No estaba aqu\u00ed antes de que cambiara la sala.'],
        },
        {
          heading: 'TEXTO IMPRESO',
          lines: ['POR FAVOR, REBOBINA. LA CINTA TE RECUERDA.'],
        },
      ],
      [
        {
          heading: 'NOTA AL MARGEN',
          lines: ['Cuando la sala cambia, las paredes olvidan d\u00f3nde estaban y la cinta recuerda por ellas.'],
        },
        {
          heading: 'QU\u00c9 BUSCAR',
          lines: ['Busca lo que se a\u00f1adi\u00f3, lo que se movi\u00f3 y lo que falta.', 'La se\u00f1al conserva todo lo que dejas atr\u00e1s.'],
        },
      ],
    ],
  },
  'poster-archive': {
    tag: 'AVISO DEL CLUB // ARCHIVO DE SOCIOS',
    title: 'Aviso del archivo del club',
    status: 'REGISTRO // ARCHIVO 09',
    specs: [
      { label: 'A\u00d1O', value: '1996' },
      { label: 'EQUIPOS', value: '3' },
      { label: 'CIERRE', value: 'MEDIANOCHE' },
    ],
    pages: [
      [
        {
          heading: 'RESULTADOS DEL TORNEO DEL ARCHIVO 09, 1996',
          lines: [
            'Primer puesto: el equipo del Turno de Noche.',
            'Segundo puesto: la Cuadrilla del Rebobinado.',
            'Tercer puesto: un jugador solitario conocido solo como TAPE 001.',
          ],
        },
        {
          heading: 'HORARIO DE CIERRE',
          lines: [
            'El club cierra a medianoche.',
            'Rebobina cada cinta, apaga cada m\u00e1quina y deja las luces encendidas para quien vuelva.',
          ],
        },
      ],
      [
        {
          heading: 'SOCIOS AL CORRIENTE',
          lines: [
            'El Turno de Noche, la Cuadrilla del Rebobinado, los Bibliotecarios de Cintas.',
            'Una l\u00ednea vac\u00eda donde un nombre fue tachado a l\u00e1piz.',
          ],
        },
      ],
    ],
  },
});

function buildSpanishPage(label: string, es: readonly EsBlockText[], en: DocPage): DocPage {
  const blocks: DocBlock[] = es.map((b, i) => {
    const highlight = en.blocks[i]?.highlight;
    return highlight ? { heading: b.heading, lines: b.lines, highlight } : { heading: b.heading, lines: b.lines };
  });
  return { label, blocks };
}

/**
 * The Archive Document in the requested language. 'en' returns the existing English data object unchanged. 'es'
 * returns a document with the same id, theme, accent and highlight flags, and the same pages, blocks and lines.
 */
export function localizeArchiveDocument(id: ReadableId, language: WorldLanguage): ArchiveDocument {
  const en = ARCHIVE_DOCUMENTS[id];
  if (language !== 'es') return en;
  const es = ARCHIVE_DOCUMENTS_ES[id];
  const doc: ArchiveDocument = {
    id,
    tag: es.tag,
    title: es.title,
    theme: en.theme,
    accent: en.accent,
    status: es.status,
    specs: es.specs,
    pages: [buildSpanishPage(PAGE_LABELS_ES[0], es.pages[0], en.pages[0]), buildSpanishPage(PAGE_LABELS_ES[1], es.pages[1], en.pages[1])],
  };
  return es.statusLine !== undefined ? { ...doc, statusLine: es.statusLine } : doc;
}

/** Texts around the document body: tab labels, footer hint, book page headings, stamp and card aria labels. */
export interface ArchiveChromeText {
  pageLabels: readonly [string, string];
  footerHint: string;
  bookPageHeadings: readonly [string, string];
  bookPageNumbers: readonly [string, string];
  bookStamp: string;
  cabinetAwaitingService: string;
  /** aria-label of the status pill list. */
  statusAria: string;
  /** aria-label of the page tab list. */
  pagesAria: string;
  /** Heading of the block of live notebook additions appended to the desk notebook. */
  notebookAdditionsHeading: string;
}

const ARCHIVE_CHROME: Readonly<Record<WorldLanguage, ArchiveChromeText>> = {
  en: {
    pageLabels: PAGE_LABELS,
    footerHint: ARCHIVE_FOOTER_HINT,
    bookPageHeadings: BOOK_PAGE_HEADINGS,
    bookPageNumbers: BOOK_PAGE_NUMBERS,
    bookStamp: BOOK_STAMP_TEXT,
    cabinetAwaitingService: CABINET_AWAITING_SERVICE,
    statusAria: 'Document status',
    pagesAria: 'Document pages',
    notebookAdditionsHeading: 'JULIAN // LIVE ADDITIONS',
  },
  es: {
    pageLabels: PAGE_LABELS_ES,
    footerHint: ARCHIVE_FOOTER_HINT_ES,
    bookPageHeadings: BOOK_PAGE_HEADINGS_ES,
    bookPageNumbers: BOOK_PAGE_NUMBERS_ES,
    bookStamp: BOOK_STAMP_TEXT_ES,
    cabinetAwaitingService: CABINET_AWAITING_SERVICE_ES,
    statusAria: 'Estado del documento',
    pagesAria: 'P\u00e1ginas del documento',
    notebookAdditionsHeading: 'JULIAN // A\u00d1ADIDOS EN VIVO',
  },
};

export function localizeArchiveChrome(language: WorldLanguage): ArchiveChromeText {
  return ARCHIVE_CHROME[language === 'es' ? 'es' : 'en'];
}

// ---------------------------------------------------------------------------------------------------------------
// Turntable card
// ---------------------------------------------------------------------------------------------------------------

export interface TurntableCardText {
  tag: string;
  title: string;
  footerHint: string;
  linerNote: string;
  stoppedLabel: string;
  /** aria-label of the status pill list. */
  statusAria: string;
  /** aria-label of the track list. */
  trackListAria: string;
}

const TURNTABLE_CARD: Readonly<Record<WorldLanguage, TurntableCardText>> = {
  en: {
    tag: TURNTABLE_CARD_TAG,
    title: TURNTABLE_CARD_TITLE,
    footerHint: TURNTABLE_FOOTER_HINT,
    linerNote: TURNTABLE_LINER_NOTE,
    stoppedLabel: TURNTABLE_STOPPED_LABEL,
    statusAria: 'Turntable status',
    trackListAria: 'Track list',
  },
  es: {
    tag: 'HI-FI // TOCADISCOS DE LOS 90',
    title: 'Tocadiscos de los 90',
    footerHint: '[1\u20134] Girar \u00b7 [5] Parar \u00b7 [E / Esc] Cerrar \u00b7 [M] Silenciar',
    linerNote:
      'Nota del archivo: el club cerr\u00f3 a medianoche, pero este disco sigui\u00f3 girando. La funda 5 est\u00e1 en blanco y nadie recuerda qui\u00e9n levanta la aguja.',
    stoppedLabel: 'DETENIDO',
    statusAria: 'Estado del tocadiscos',
    trackListAria: 'Lista de pistas',
  },
};

export function localizeTurntableCard(language: WorldLanguage): TurntableCardText {
  return TURNTABLE_CARD[language === 'es' ? 'es' : 'en'];
}

/** Spanish titles in MUSIC_CATALOG order. The track number, year and the CRT acronym are kept. */
export const TRACK_TITLES_ES: readonly string[] = Object.freeze([
  '01 // ALQUILER DE MEDIANOCHE (1994)',
  '02 // VEST\u00cdBULO RECREATIVO DE NE\u00d3N (1996)',
  '03 // LLUVIA EN EL CRISTAL DEL CRT (1997)',
  '04 // EST\u00c1TICA Y LUZ DE ESTRELLAS (1998)',
  '05 // DETENER TOCADISCOS (SILENCIO)',
]);

const SILENT_LABEL_ES = 'SILENCIO';
const NOW_PLAYING_ES = 'REPRODUCIENDO';

/** Title of a catalog track ('' for an invalid index). English comes from MUSIC_CATALOG. */
export function localizeTrackTitle(index: number, language: WorldLanguage): string {
  if (language === 'es') return TRACK_TITLES_ES[index] ?? '';
  return MUSIC_CATALOG[index]?.title ?? '';
}

/** BPM text of a catalog row: "78 BPM", or SILENT / SILENCIO for the stop entry. */
export function localizeTrackBpmLabel(entry: MusicCatalogEntry, language: WorldLanguage): string {
  if (language === 'es') return entry.bpm > 0 ? `${entry.bpm} BPM` : SILENT_LABEL_ES;
  return trackBpmLabel(entry);
}

/** The status pill text: the title of the playing track, or the stopped label. */
export function localizeTurntableStatus(playingTrack: number | null, language: WorldLanguage): string {
  if (language !== 'es') return turntableStatusText(playingTrack);
  if (playingTrack === null || playingTrack === SILENT_TRACK) return TURNTABLE_CARD.es.stoppedLabel;
  return `${NOW_PLAYING_ES}: ${TRACK_TITLES_ES[playingTrack] ?? TURNTABLE_CARD.es.stoppedLabel}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Capture overlay, WebGL fallback, world aria label, INSERT COIN cue
// ---------------------------------------------------------------------------------------------------------------

const CAPTURE_TEXT: Readonly<Record<WorldLanguage, string>> = {
  en: 'Click to look around \u00b7 Esc releases the mouse',
  es: 'Haz clic para mirar alrededor \u00b7 Esc suelta el rat\u00f3n',
};

export function localizeCaptureText(language: WorldLanguage): string {
  return CAPTURE_TEXT[language === 'es' ? 'es' : 'en'];
}

export interface WebglFallbackText {
  groupLabel: string;
  body: string;
  inspectTv: string;
  useArcade: string;
}

const WEBGL_FALLBACK: Readonly<Record<WorldLanguage, WebglFallbackText>> = {
  en: {
    groupLabel: '3D view unavailable',
    body: 'The 3D view is unavailable in this browser. You can still open the stations with the buttons below. Status messages appear in the status line at the bottom of the screen.',
    inspectTv: 'Inspect the CRT television',
    useArcade: 'Use the arcade cabinet',
  },
  es: {
    groupLabel: 'Vista 3D no disponible',
    body: 'La vista 3D no est\u00e1 disponible en este navegador. Aun as\u00ed puedes abrir las estaciones con los botones de abajo. Los mensajes de estado aparecen en la l\u00ednea de estado de la parte inferior de la pantalla.',
    inspectTv: 'Inspeccionar el televisor CRT',
    useArcade: 'Usar la recreativa',
  },
};

export function localizeWebglFallback(language: WorldLanguage): WebglFallbackText {
  return WEBGL_FALLBACK[language === 'es' ? 'es' : 'en'];
}

const WORLD_LABEL: Readonly<Record<WorldLanguage, string>> = {
  en:
    'First-person 3D archive room. Click the scene to capture the mouse. ' +
    'Move with W A S D, look with the mouse, press E to interact with furniture, notes and the arcade cabinet, ' +
    'and press F to pick up tokens, VHS tapes or the FOR J. box and to use the VCR. ' +
    'Press Escape to release the mouse. Station messages, including why a station cannot be used yet, ' +
    'appear in the status line at the bottom of the screen.',
  es:
    'Sala de archivo 3D en primera persona. Haz clic en la escena para capturar el rat\u00f3n. ' +
    'Mu\u00e9vete con W A S D, mira con el rat\u00f3n, pulsa E para interactuar con muebles, notas y la recreativa, ' +
    'y pulsa F para recoger fichas, cintas VHS o la caja FOR J. y para usar el VCR. ' +
    'Pulsa Escape para soltar el rat\u00f3n. Los mensajes de las estaciones, incluido el motivo por el que a\u00fan no se puede usar una estaci\u00f3n, ' +
    'aparecen en la l\u00ednea de estado de la parte inferior de la pantalla.',
};

/** aria-label of the world wrapper (WorldScene). */
export function localizeWorldLabel(language: WorldLanguage): string {
  return WORLD_LABEL[language === 'es' ? 'es' : 'en'];
}

const INSERT_COIN: Readonly<Record<WorldLanguage, string>> = {
  en: '\u25c9 INSERT COIN',
  es: '\u25c9 INSERTAR MONEDA',
};

/** Text of the hand cue shown while the player inserts a coin. */
export function localizeInsertCoin(language: WorldLanguage): string {
  return INSERT_COIN[language === 'es' ? 'es' : 'en'];
}

// ---------------------------------------------------------------------------------------------------------------
// Rescued-friend figures (rescued-friends task 3.1)
// ---------------------------------------------------------------------------------------------------------------

/**
 * Prompt chip of a shown friend figure. Maya is feminine in Spanish; Leo and Sam are masculine. \u2014 is an em dash.
 * The [E] hint is a suffix here (friend-dialogue 1.1), unlike the prop prompts that put the key first.
 */
const FRIEND_LABELS: Readonly<Record<WorldLanguage, Readonly<Record<FriendId, string>>>> = {
  en: {
    maya: 'Maya \u2014 Rescued [E]',
    leo: 'Leo \u2014 Rescued [E]',
    sam: 'Sam \u2014 Rescued [E]',
  },
  es: {
    maya: 'Maya \u2014 Rescatada [E]',
    leo: 'Leo \u2014 Rescatado [E]',
    sam: 'Sam \u2014 Rescatado [E]',
  },
};

/** Text of the prompt chip for a friend figure. E shows the friend's line (friendLine); F does nothing. */
export function friendLabel(id: FriendId, language: WorldLanguage): string {
  return FRIEND_LABELS[language === 'es' ? 'es' : 'en'][id];
}

/**
 * One short line per friend, shown through the world message pill when E is pressed on the figure.
 * Lore sources (all read-only):
 *  - Maya: SNAKE.EXE tape 23:14 and its clue (memoryCatalog), Maya's cabinet voice line "You cannot lock me inside a tape, Julian" (flowStrings).
 *  - Leo: tape 23:41 "The Key on the Counter" (memoryCatalog, subtitles), Leo's token text "He tried to disconnect the generator when he saw the smoke" (flowStrings).
 *  - Sam: DEAD FREQUENCY manual, carrier 89.4 MHz "where no station should be" (archiveDocuments), Sam's emergency call
 *    caption and "Julian bridged the generator" (flowStrings, memoryCatalog tape 23:58).
 */
const FRIEND_LINES: Readonly<Record<WorldLanguage, Readonly<Record<FriendId, string>>>> = {
  en: {
    maya: 'SNAKE.EXE wanted to keep me inside the tape. You cannot lock me in there, Julian.',
    leo: 'The key stayed on the counter. I went for the generator cable when I saw the smoke.',
    sam: 'My call went out on 89.4 MHz, where no station should be. The generator kept it alive.',
  },
  es: {
    maya: 'SNAKE.EXE quer\u00eda dejarme dentro de la cinta. No puedes encerrarme ah\u00ed, Julian.',
    leo: 'La llave se qued\u00f3 en el mostrador. Fui a por el cable del generador cuando vi el humo.',
    sam: 'Mi llamada sali\u00f3 a 89.4 MHz, donde no deber\u00eda haber ninguna emisora. El generador la mantuvo viva.',
  },
};

/** The line a friend says on E, in the given language (Spanish only for 'es', English otherwise). */
export function friendLine(id: FriendId, language: WorldLanguage): string {
  return FRIEND_LINES[language === 'es' ? 'es' : 'en'][id];
}
