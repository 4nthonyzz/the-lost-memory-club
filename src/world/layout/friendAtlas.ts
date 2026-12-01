/**
 * Character_Atlas layout (friend-art-upgrade task 2.1). Pure data: no three.js, React, DOM or src/core imports.
 *
 * One 256 x 128 pixel-art canvas holds the three friends side by side. Each friend owns a 80 x 128 column (x 0..79, 80..159, 160..239; the last
 * 16 columns stay empty). Inside its column every face of every figure part has a named cell. The cells are packed by a deterministic
 * first-fit shelf packer, so the layout used by the geometry UVs (friends.ts) and by the painter (friendAtlasArt.ts) is the same data.
 *
 * Cell orientation: u runs left to right and v bottom to top, as seen from outside the face (canvas y grows downward). Side cells (`*.side`)
 * are drawn with the figure's front (+z) on the right; the +x faces are mirrored in friends.ts so the same cell serves both sides.
 */
import type { FriendId } from '../worldTypes';

export const ATLAS_WIDTH = 256;
export const ATLAS_HEIGHT = 128;
export const ATLAS_COLUMN_WIDTH = 80;

/** Column index of each friend. */
export const ATLAS_COLUMN: Readonly<Record<FriendId, number>> = Object.freeze({ maya: 0, leo: 1, sam: 2 });

export interface CellDef {
  readonly key: string;
  readonly w: number;
  readonly h: number;
}

/** A packed cell in absolute atlas pixels (x, y from the canvas top-left). */
export interface CellRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

const c = (key: string, w: number, h: number): CellDef => ({ key, w, h });

/** Cells every friend has: head, jacket, jeans and sneakers (1 px is about 1 cm vertically). */
const COMMON_CELLS: readonly CellDef[] = [
  c('head.front', 20, 24),
  c('head.side', 20, 24),
  c('head.back', 20, 24),
  c('torso.front', 28, 30),
  c('torso.back', 28, 30),
  c('torso.top', 28, 14),
  c('sleeve.front', 8, 26),
  c('sleeve.side', 14, 26),
  c('sleeve.back', 8, 26),
  c('sleeve.top', 8, 14),
  c('hand.front', 8, 6),
  c('hand.side', 14, 6),
  c('hand.back', 8, 6),
  c('leg.front', 10, 30),
  c('leg.side', 12, 30),
  c('leg.back', 10, 30),
  c('shoe.front', 10, 8),
  c('shoe.side', 16, 8),
  c('shoe.back', 10, 8),
  c('shoe.top', 10, 16),
  c('ring', 2, 2),
];

/** Cells of the hair and headwear parts, different for each friend. */
const EXTRA_CELLS: Readonly<Record<FriendId, readonly CellDef[]>> = Object.freeze({
  maya: [
    c('cap.front', 24, 10),
    c('cap.side', 24, 10),
    c('cap.back', 24, 10),
    c('cap.top', 24, 24),
    c('backHair.back', 24, 20),
    c('backHair.side', 3, 20),
    c('band.front', 24, 3),
    c('band.side', 24, 3),
  ],
  leo: [
    c('cap.front', 24, 10),
    c('cap.side', 24, 10),
    c('cap.back', 24, 10),
    c('cap.top', 24, 24),
    c('tuft.front', 8, 5),
    c('tuft.side', 7, 5),
    c('tuft.back', 8, 5),
    c('tuft.top', 8, 7),
  ],
  sam: [
    c('crown.front', 24, 10),
    c('crown.side', 24, 10),
    c('crown.back', 24, 10),
    c('crown.top', 24, 24),
    c('cuff.front', 24, 5),
    c('cuff.side', 24, 5),
    c('cuff.back', 24, 5),
    c('cuff.top', 24, 2),
  ],
});

/** Deterministic first-fit shelf packing inside a `width` x `height` area. Throws when the cells do not fit. */
export function packCells(cells: readonly CellDef[], width: number, height: number): Record<string, CellRect> {
  const sorted = [...cells].sort((a, b) => b.h - a.h || b.w - a.w || (a.key < b.key ? -1 : 1));
  const shelves: { y: number; h: number; used: number }[] = [];
  const out: Record<string, CellRect> = {};
  let nextY = 0;
  for (const cell of sorted) {
    let shelf = shelves.find((s) => s.h >= cell.h && s.used + cell.w <= width);
    if (!shelf) {
      if (nextY + cell.h > height) throw new Error(`Character atlas column overflow at cell ${cell.key}`);
      shelf = { y: nextY, h: cell.h, used: 0 };
      shelves.push(shelf);
      nextY += cell.h;
    }
    out[cell.key] = { x: shelf.used, y: shelf.y, w: cell.w, h: cell.h };
    shelf.used += cell.w;
  }
  return out;
}

function buildCells(id: FriendId): Readonly<Record<string, CellRect>> {
  const local = packCells([...COMMON_CELLS, ...EXTRA_CELLS[id]], ATLAS_COLUMN_WIDTH, ATLAS_HEIGHT);
  const ox = ATLAS_COLUMN[id] * ATLAS_COLUMN_WIDTH;
  const out: Record<string, CellRect> = {};
  for (const [key, r] of Object.entries(local)) out[key] = Object.freeze({ x: r.x + ox, y: r.y, w: r.w, h: r.h });
  return Object.freeze(out);
}

/** Packed cells per friend, in absolute atlas pixels. */
export const FRIEND_CELLS: Readonly<Record<FriendId, Readonly<Record<string, CellRect>>>> = Object.freeze({
  maya: buildCells('maya'),
  leo: buildCells('leo'),
  sam: buildCells('sam'),
});

/** The atlas pixel region (x0, x1 exclusive, full height) that belongs to one friend. */
export function friendRegion(id: FriendId): { x0: number; x1: number; y0: number; y1: number } {
  const x0 = ATLAS_COLUMN[id] * ATLAS_COLUMN_WIDTH;
  return { x0, x1: x0 + ATLAS_COLUMN_WIDTH, y0: 0, y1: ATLAS_HEIGHT };
}

/** UV window of a cell (texture v grows upward; the canvas is flipped on upload). Inset by 0.01 px so nearest sampling never reads a neighbour. */
export interface CellUv {
  readonly u0: number;
  readonly u1: number;
  /** v at the cell bottom edge. */
  readonly vBottom: number;
  /** v at the cell top edge. */
  readonly vTop: number;
}

const INSET_PX = 0.01;

export function cellUv(id: FriendId, key: string): CellUv {
  const r = FRIEND_CELLS[id][key];
  if (!r) throw new Error(`Unknown atlas cell ${key} for ${id}`);
  return {
    u0: (r.x + INSET_PX) / ATLAS_WIDTH,
    u1: (r.x + r.w - INSET_PX) / ATLAS_WIDTH,
    vBottom: 1 - (r.y + r.h - INSET_PX) / ATLAS_HEIGHT,
    vTop: 1 - (r.y + INSET_PX) / ATLAS_HEIGHT,
  };
}
