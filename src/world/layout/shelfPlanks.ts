/**
 * Bookcase plank heights (premerge-polish task 7.1). Pure arithmetic with no imports, so both the layout
 * (pickup placement) and the shelf model (carcass and books) read one definition and neither imports the other.
 * `shelfModel.ts` re-exports the constants and builds its levels from `shelfPlankLevels`.
 */

export const SHELF_LEVELS = 4
export const SHELF_BOARD_T = 0.03
export const SHELF_TOP_T = 0.035
/** Stepped cornice on top: fillet 0.035 + crown 0.04 + cap 0.035. */
export const SHELF_CORNICE_H = 0.11
/** Top of the lowest board. */
export const SHELF_FLOOR0 = 0.15

export interface PlankLevel {
  /** Y of the board top that books (and pickups) stand on. */
  floor: number
  /** Y of the underside of the board (or top panel) above. */
  ceil: number
}

/** The four plank levels of a bookcase of the given total height, bottom to top. */
export function shelfPlankLevels(height: number): PlankLevel[] {
  const bodyTop = height - SHELF_CORNICE_H
  const topUnder = bodyTop - SHELF_TOP_T
  const pitch = (topUnder + SHELF_BOARD_T - SHELF_FLOOR0) / SHELF_LEVELS
  const levels: PlankLevel[] = []
  for (let i = 0; i < SHELF_LEVELS; i++) {
    const floor = SHELF_FLOOR0 + i * pitch
    levels.push({ floor, ceil: floor + pitch - SHELF_BOARD_T })
  }
  return levels
}
