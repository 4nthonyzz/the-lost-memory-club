/**
 * SNAKE.EXE cabinet presentation model (task 2.18).
 *
 * Pure module: no React, DOM, timers, randomness or storage. It holds the numbers and the small
 * decisions of the arcade cabinet that can be tested without a DOM:
 * - the pixel-board geometry (art pixels per cell and the resulting backing size),
 * - the board size rule (min of the free width and the free height, minus the cabinet chrome),
 * - the joystick tilt, from the held keys or from a pointer offset (4 directions only),
 * - which pointer movement counts as a new turn (an edge, like a key press),
 * - the fixed text of the cabinet.
 *
 * It does not change any game rule. A turn requested by the joystick is only a direction; the
 * engine (`step`) still decides about reversal, the input queue and every other rule, because the
 * view feeds it through the same controller path as the keyboard (`SnakeController.input`).
 */

import { applyKeyDown, applyKeyUp, type HeldKeys } from '../../shared/input';
import type { Dir } from './config';
import { SNAKE_KEY_BINDINGS } from './snakeSession';
import { SNAKE_TEXT } from './snakeText';

// ---------------------------------------------------------------------------
// Pixel board
// ---------------------------------------------------------------------------

/**
 * Art pixels per grid cell. The board canvas is `gridSize * SNAKE_CELL_ART_PX` pixels square
 * (200 x 200 for the default 20-cell grid) and is scaled up by CSS with pixelated rendering.
 * The value is an integer, so every cell covers a whole number of art pixels and the cell
 * positions are the same logical grid as at any other size.
 */
export const SNAKE_CELL_ART_PX = 10;

/** Backing size (art pixels) of the square board canvas. */
export function boardBackingPx(gridSize: number, cellArtPx: number = SNAKE_CELL_ART_PX): number {
  return gridSize * cellArtPx;
}

// ---------------------------------------------------------------------------
// Board size rule
// ---------------------------------------------------------------------------

/** Smallest and largest displayed board side (CSS px). 800 is 4 screen px per art pixel. */
export const BOARD_MIN_PX = 200;
export const BOARD_MAX_PX = 800;

/**
 * Horizontal chrome around the board (CSS px): container padding 2 x 4, cabinet padding
 * 2 x 18, bezel 2 x 12 and screen border 2 x 2. Keep in sync with snakeCabinet.css.
 */
export const CABINET_SIDE_CHROME_PX = 72;

/**
 * Vertical chrome that does not scale with the board (CSS px): container padding, cabinet
 * padding, marquee, bezel, screen border, gaps and the control panel. Keep in sync with
 * snakeCabinet.css. The HUD is separate because it scales with the board width.
 * Breakdown: container 8, cabinet 20, marquee 55 (box 49 + margin 6), bezel 20, screen border 4,
 * control panel 128 (margin 6 + border 4 + padding 10 + stick 108) = 235, plus 5 of slack.
 */
export const CABINET_FIXED_CHROME_PX = 240;

/** HUD canvas height over its width (56 / 400). The HUD scales with the board width. */
export const HUD_HEIGHT_RATIO = 56 / 400;

/** Backing side of the pixel board in art pixels (20 cells x 10). Snapping uses multiples of it. */
export const BOARD_SNAP_UNIT_PX = 200;
/** Smallest side that is snapped to a multiple of the unit. */
export const BOARD_SNAP_MIN_PX = 400;
/** Largest share of the side that snapping may remove (12%). */
export const BOARD_SNAP_MAX_LOSS = 0.12;

/**
 * Snaps a displayed board side down to a whole multiple of 200 (each art pixel then covers a whole
 * number of CSS pixels, so cells have even edges) when the side is at least 400 and the loss is
 * under 12%. Otherwise the exact side is kept, so no space is wasted.
 */
export function snapBoardSidePx(side: number): number {
  if (!Number.isFinite(side) || side < BOARD_SNAP_MIN_PX) return side;
  const snapped = Math.floor(side / BOARD_SNAP_UNIT_PX) * BOARD_SNAP_UNIT_PX;
  return (side - snapped) / side < BOARD_SNAP_MAX_LOSS ? snapped : side;
}

/** Height kept free below the cabinet for the shell controls and the subtitle bar. */
export const SHELL_RESERVE_PX = 80;
/** Smallest free height the sizing ever assumes. */
export const MIN_AVAIL_PX = 320;

/**
 * Free height (px) for the cabinet: the viewport height minus the distance from the page top to
 * the container (measured as if the page were scrolled to the top, so scrolling does not change
 * the size) minus `SHELL_RESERVE_PX`, never below `MIN_AVAIL_PX` and never above the viewport.
 * Invalid numbers fall back to safe values.
 */
export function snakeAvailableHeight(input: {
  viewportHeight: number;
  containerTop: number;
  scrollY: number;
}): number {
  const vh = Number.isFinite(input.viewportHeight) && input.viewportHeight > 0 ? input.viewportHeight : MIN_AVAIL_PX;
  const top = Math.max(
    0,
    (Number.isFinite(input.containerTop) ? input.containerTop : 0) +
      (Number.isFinite(input.scrollY) ? input.scrollY : 0),
  );
  return Math.min(vh, Math.max(MIN_AVAIL_PX, vh - top - SHELL_RESERVE_PX));
}

/**
 * Displayed side (integer CSS px) of the square board:
 * min(container width - side chrome, (free height - fixed chrome) / (1 + HUD ratio), BOARD_MAX_PX),
 * floored to an integer, then snapped to a multiple of 200 when that loses under 12% (see
 * `snapBoardSidePx`), never below BOARD_MIN_PX. The board is always square, so cells are never
 * stretched.
 */
export function snakeBoardSizePx(input: { containerWidthPx: number; availableHeightPx: number }): number {
  const byWidth = input.containerWidthPx - CABINET_SIDE_CHROME_PX;
  const byHeight = (input.availableHeightPx - CABINET_FIXED_CHROME_PX) / (1 + HUD_HEIGHT_RATIO);
  const raw = Math.min(byWidth, byHeight, BOARD_MAX_PX);
  if (!Number.isFinite(raw)) return BOARD_MIN_PX;
  return Math.max(BOARD_MIN_PX, snapBoardSidePx(Math.floor(raw)));
}

// ---------------------------------------------------------------------------
// Joystick
// ---------------------------------------------------------------------------

/** Tilt of the joystick: one of the four directions, or neutral. */
export type StickTilt = Dir | 'neutral';

/** Fraction of the joystick radius inside which the stick counts as neutral. */
export const STICK_DEAD_ZONE = 0.3;

/**
 * Tilt for a pointer offset from the joystick center (`dx` grows to the right, `dy` grows
 * downward, as in screen coordinates). Four directions only: the larger axis wins, and an exact
 * tie goes to the horizontal axis. Non-finite input, a non-positive radius or an offset inside
 * the dead zone give neutral.
 */
export function tiltFromOffset(dx: number, dy: number, radius: number, deadZone: number = STICK_DEAD_ZONE): StickTilt {
  if (![dx, dy, radius, deadZone].every((v) => typeof v === 'number' && Number.isFinite(v))) return 'neutral';
  if (radius <= 0) return 'neutral';
  if (Math.hypot(dx, dy) < Math.max(0, deadZone) * radius || (dx === 0 && dy === 0)) return 'neutral';
  if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 'right' : 'left';
  return dy > 0 ? 'down' : 'up';
}

/** The direction a held key code stands for, taken from the Snake bindings (arrows today). */
export function dirForKeyCode(code: string): Dir | undefined {
  if (!Object.prototype.hasOwnProperty.call(SNAKE_KEY_BINDINGS, code)) return undefined;
  const action = SNAKE_KEY_BINDINGS[code];
  return action === 'start' ? undefined : action;
}

/** Updates the held-key set used only to show the joystick. The game input is not affected. */
export function heldAfterKey(held: HeldKeys, code: string, down: boolean): HeldKeys {
  if (dirForKeyCode(code) === undefined) return held;
  return down ? applyKeyDown(held, code) : applyKeyUp(held, code);
}

/** Tilt shown for the held keys: the most recently pressed direction key still held. */
export function tiltFromHeld(held: HeldKeys): StickTilt {
  for (let i = held.keys.length - 1; i >= 0; i -= 1) {
    const dir = dirForKeyCode(held.keys[i]);
    if (dir !== undefined) return dir;
  }
  return 'neutral';
}

/** Pointer tilt wins while the pointer holds the stick away from neutral; otherwise the keys show. */
export function mergeTilt(pointer: StickTilt, keys: StickTilt): StickTilt {
  return pointer !== 'neutral' ? pointer : keys;
}

/**
 * The turn a pointer movement asks for: the new direction when the tilt changed to a direction,
 * otherwise null. Holding the stick in one direction asks once, like a key press without repeat.
 */
export function turnForTiltChange(prev: StickTilt, next: StickTilt): Dir | null {
  return next !== 'neutral' && next !== prev ? next : null;
}

// ---------------------------------------------------------------------------
// Text and accessible names
// ---------------------------------------------------------------------------

/** English cabinet text, derived from the bilingual table in snakeText.ts. */
export const CABINET_TEXT = Object.freeze({
  marquee: SNAKE_TEXT.en.cabinet.marquee,
  subtitle: SNAKE_TEXT.en.cabinet.subtitle,
  joystickLabel: SNAKE_TEXT.en.cabinet.joystickLabel,
  startLabel: SNAKE_TEXT.en.cabinet.startLabel,
  keysPlate: SNAKE_TEXT.en.cabinet.keysPlate,
});

export interface StickPad {
  readonly dir: Dir;
  /** Accessible name of the direction pad. */
  readonly label: 'Up' | 'Down' | 'Left' | 'Right';
}

export const STICK_PADS: readonly StickPad[] = Object.freeze([
  Object.freeze({ dir: 'up', label: 'Up' }),
  Object.freeze({ dir: 'left', label: 'Left' }),
  Object.freeze({ dir: 'right', label: 'Right' }),
  Object.freeze({ dir: 'down', label: 'Down' }),
] as StickPad[]);
