// Pure module: world-local state of the interactable props (desk lamps and readable props).
// Session-only: it lives in React state inside the world, is never persisted and is not part of GameState.
import { FIRST_TAPE_ID, SECOND_TAPE_ID, SECRET_BOX_ID, THIRD_TAPE_ID } from '../../core/contracts';
import { READABLE_COUNT, isReadableId, type CardPage } from './archiveDocuments';
import { MUSIC_CATALOG } from '../audio/worldAudio';
import { friendLine } from './worldStrings';
import type { FriendId, InteractableDef, InteractionTarget, LampId, PropInteractableId, ReadableId, SearchId, TokenId, TurntableId, Vec2 } from '../worldTypes';


export interface WorldMessage {
  text: string;
  /**
   * The prop or rescued friend that produced the message. The message is cleared when the target is no
   * longer this prop or friend. Friend ids ('maya', 'leo', 'sam') never collide with prop ids.
   */
  id: PropInteractableId | FriendId;
}

export function isFriendId(id: string): id is FriendId {
  return id === 'maya' || id === 'leo' || id === 'sam';
}

export interface PropState {
  lampOn: Readonly<Record<LampId, boolean>>;
  /** Short status pill (lamps). Readable props use the card instead. */
  message: WorldMessage | null;
  /**
   * The prop whose card is open, or null. A readable id opens an Archive Document Card; 'record-player' opens the turntable
   * catalog card (task 33.3), which is not a document and never counts as read.
   */
  openCard: ReadableId | TurntableId | null;
  /** The visible page of the open document card. Always 1 when no card is open, when a card opens and on the turntable card. */
  cardPage: CardPage;
  /** Distinct readable props opened this session. Not persisted. */
  read: ReadonlySet<ReadableId>;
}

export const LAMP_IDS: readonly LampId[] = ['desk-lamp-left', 'desk-lamp-right'];

/** Status pill texts of the two lamps. */
export const LAMP_MESSAGES: Readonly<Record<LampId, { on: string; off: string }>> = {
  'desk-lamp-left': { on: "Banker's lamp switched ON", off: "Banker's lamp switched OFF" },
  'desk-lamp-right': { on: 'Table lamp switched ON', off: 'Table lamp switched OFF' },
};

/** The card closes when the player walks farther than this from the open prop's anchor, in metres. */
export const CARD_CLOSE_DISTANCE = 2.6;

/** Total number of readable props, the denominator of the notes counter. */
export const READABLE_TOTAL = READABLE_COUNT;

export function initialPropState(): PropState {
  return {
    lampOn: { 'desk-lamp-left': true, 'desk-lamp-right': true },
    message: null,
    openCard: null,
    cardPage: 1,
    read: new Set<ReadableId>(),
  };
}

/** True when the open card is the turntable catalog card (not an Archive Document Card). */
export function isTurntableCard(id: ReadableId | TurntableId | null): id is TurntableId {
  return id === 'record-player';
}

export function isLampId(id: PropInteractableId): id is LampId {
  return id === 'desk-lamp-left' || id === 'desk-lamp-right';
}

export function isSearchId(id: PropInteractableId): id is SearchId {
  return id === 'filing-cabinet-a' || id === 'filing-cabinet-b' || id === 'couch';
}

export function isTokenId(id: PropInteractableId): id is TokenId {
  return id.startsWith('token-');
}

/**
 * True for a world-local prop whose kind is a pickup: a tape, a token or the FOR J. box (task 40.2). The
 * dedicated F pickup key only ever acts on these; every other kind ('lamp', 'manual', 'note', 'turntable',
 * 'search') leaves F inert.
 */
export function isCollectibleKind(kind: InteractableDef['kind']): boolean {
  return kind === 'tape' || kind === 'token' || kind === 'box';
}

/**
 * Applies one E press on a prop. One action per press:
 *  - a card is open: the card closes and nothing else happens (also on a lamp);
 *  - a lamp: it toggles and a status pill is shown;
 *  - a readable prop: its card opens and it counts as read;
 *  - the record player: the turntable catalog card opens (it does not count as read).
 */
export function reducePropInteract(s: PropState, id: PropInteractableId): PropState {
  if (s.openCard !== null) return { ...s, openCard: null, cardPage: 1 };
  // The record player opens the turntable catalog card. It is not a readable: the read set is untouched.
  if (id === 'record-player') return { ...s, message: null, openCard: id, cardPage: 1 };
  if (isLampId(id)) {
    const on = !s.lampOn[id];
    return {
      ...s,
      lampOn: { ...s.lampOn, [id]: on },
      message: { id, text: on ? LAMP_MESSAGES[id].on : LAMP_MESSAGES[id].off },
    };
  }
  if (isSearchId(id) || isTokenId(id) || id === FIRST_TAPE_ID || id === SECOND_TAPE_ID || id === THIRD_TAPE_ID || id === SECRET_BOX_ID) return { ...s, message: null };
  const read = s.read.has(id) ? s.read : new Set<ReadableId>([...s.read, id]);
  return { ...s, message: null, openCard: id, cardPage: 1, read };
}

/** Closes the card (E on nothing, Esc, pointer lock lost, distance, station opened, inspecting). Same state when none is open. */
export function reduceCloseCard(s: PropState): PropState {
  return s.openCard === null ? s : { ...s, openCard: null, cardPage: 1 };
}

/** CARD_PAGE: shows page 1 or 2 of the open card. Same state when no card is open or the page is already shown. The read set is untouched. */
export function reduceCardPage(s: PropState, page: CardPage): PropState {
  if (s.openCard === null || isTurntableCard(s.openCard) || s.cardPage === page) return s;
  return { ...s, cardPage: page };
}

/** True when the player is farther than `maxDist` from the anchor of the open card's prop. */
export function shouldCloseCard(playerPos: Vec2, anchor: Vec2, maxDist: number = CARD_CLOSE_DISTANCE): boolean {
  return Math.hypot(anchor.x - playerPos.x, anchor.z - playerPos.z) > maxDist;
}

/** Clears the message unless the current target is the prop that produced it. Returns the same state when unchanged. */
export function reduceTargetChange(s: PropState, target: InteractionTarget | null): PropState {
  if (s.message === null) return s;
  if (target?.type === 'prop' && target.prop.id === s.message.id) return s;
  if (target?.type === 'friend' && target.friend.id === s.message.id) return s;
  return { ...s, message: null };
}

/**
 * Applies one E press on a rescued-friend figure: the friend's line becomes the world message (English text,
 * localized at render time like the lamp messages). Nothing else changes: no card, no lamp, no read set.
 * Every fresh press sets a new message object, so a second press shows the line again.
 */
export function reduceFriendInteract(s: PropState, id: FriendId): PropState {
  return { ...s, message: { id, text: friendLine(id, 'en') } };
}

export function turntablePromptText(track: number | null, language: 'en' | 'es' = 'en'): string {
  const title = track === null ? undefined : MUSIC_CATALOG[track]?.title;
  if (language === 'es') return title ? `Pulsa E para usar el tocadiscos de los 90 · Reproduciendo: ${title}` : 'Pulsa E para usar el tocadiscos de los 90';
  return title ? `Press E to use 1990s Turntable · Now playing: ${title}` : 'Press E to use 1990s Turntable';
}

/** Prompt text for a prop target given the current lamp state and, for the turntable, the playing track (null = none). */
export function propPromptText(id: PropInteractableId, lampOn: Readonly<Record<LampId, boolean>>, playingTrack: number | null = null, language: 'en' | 'es' = 'en'): string {
  if (id === 'record-player') return turntablePromptText(playingTrack, language);
  if (isLampId(id)) {
    if (language === 'es') return lampOn[id] ? 'Pulsa E para apagar la lámpara de escritorio' : 'Pulsa E para encender la lámpara de escritorio';
    return lampOn[id] ? 'Press E to turn off desk lamp' : 'Press E to turn on desk lamp';
  }
  if (id === 'filing-cabinet-a' || id === 'filing-cabinet-b') return language === 'es' ? 'Pulsa E para buscar en el archivador' : 'Press E to search the filing cabinet';
  if (id === 'couch') return language === 'es' ? 'Pulsa E para buscar entre los cojines' : 'Press E to search between the cushions';
  // Every collectible (a token, a tape or the FOR J. box) is F-only (task 43): E never picks one up, so
  // the prompt names only F.
  if (isTokenId(id)) return language === 'es' ? '[F] Recoger ficha' : '[F] Pick up token';
  if (id === FIRST_TAPE_ID || id === SECOND_TAPE_ID || id === THIRD_TAPE_ID) {
    const number = id.slice(-2);
    return language === 'es' ? `[F] Recoger Cinta ${number}` : `[F] Pick up Tape ${number}`;
  }
  if (id === SECRET_BOX_ID) return language === 'es' ? '[F] Recoger caja FOR J.' : '[F] Pick up FOR J. box';
  if (!isReadableId(id)) return '';
  if (language === 'es') {
    switch (id) {
      case 'manual-snake': return 'Pulsa E para leer: Manual de SNAKE.EXE';
      case 'manual-maze': return 'Pulsa E para leer: Manual de LAST EXIT';
      case 'manual-frequency': return 'Pulsa E para leer: Manual de DEAD FREQUENCY';
      case 'desk-notebook': return 'Pulsa E para leer: Cuaderno de turnos';
      case 'cork-board': return 'Pulsa E para examinar: Tablón de investigación';
      case 'poster-shift': return "Pulsa E para inspeccionar: Cartel «La señal recuerda»";
      case 'poster-archive': return 'Pulsa E para leer: Aviso del archivo del club';
    }
  }
  switch (id) {
    case 'manual-snake': return 'Press E to read: SNAKE.EXE Manual';
    case 'manual-maze': return 'Press E to read: LAST EXIT Manual';
    case 'manual-frequency': return 'Press E to read: DEAD FREQUENCY Manual';
    case 'desk-notebook': return 'Press E to read: Shift Log Notebook';
    case 'cork-board': return 'Press E to examine: Investigation Pinboard';
    case 'poster-shift': return "Press E to inspect: 'The Signal Remembers' Poster";
    case 'poster-archive': return 'Press E to read: Club Archive Notice';
  }
}
