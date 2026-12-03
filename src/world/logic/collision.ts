// Pure module: no imports from React, three.js or the DOM.
// Circle (Player) versus axis-aligned box (Collider) collision on the floor plane.

import type { Aabb, Vec2 } from '../worldTypes';
import { MAX_STEP } from './constants';

/** Penetration tolerance: a circle touching a box exactly is not overlapping. */
const EPS = 1e-9;
/**
 * Push-out passes. Four were not enough in a wedge (a box corner against the face of a second box, such as the gap between the
 * south bookcase's east end and the crates): each pass fixes one box and re-violates the other, and the circle was left overlapping by a
 * millimetre or so every frame. Twelve converge for every wedge in the layout; the loop still stops at the first stable pass.
 */
const RESOLVE_PASSES = 12;
const RELOCATE_GRID = 0.1;
const RELOCATE_MAX_RING = 50;

/**
 * If the circle (p, r) overlaps `box`, returns the nearest non-overlapping
 * point. Otherwise returns `p` unchanged. Touching exactly is not overlap.
 */
export function resolveCircleAabb(p: Vec2, r: number, box: Aabb): Vec2 {
  const cx = Math.min(Math.max(p.x, box.minX), box.maxX);
  const cz = Math.min(Math.max(p.z, box.minZ), box.maxZ);
  const dx = p.x - cx;
  const dz = p.z - cz;
  const d2 = dx * dx + dz * dz;

  if (d2 === 0) {
    // Centre inside (or on the edge of) the box: push out along the axis of least penetration.
    const toMinX = p.x - box.minX;
    const toMaxX = box.maxX - p.x;
    const toMinZ = p.z - box.minZ;
    const toMaxZ = box.maxZ - p.z;
    const m = Math.min(toMinX, toMaxX, toMinZ, toMaxZ);
    if (m === toMinX) return { x: box.minX - r, z: p.z };
    if (m === toMaxX) return { x: box.maxX + r, z: p.z };
    if (m === toMinZ) return { x: p.x, z: box.minZ - r };
    return { x: p.x, z: box.maxZ + r };
  }

  const limit = r - EPS;
  if (limit <= 0 || d2 >= limit * limit) return p;
  const d = Math.sqrt(d2);
  const k = r / d;
  return { x: cx + dx * k, z: cz + dz * k };
}

/** Resolves against every box, repeating up to RESOLVE_PASSES (12) passes until stable. */
export function resolveAll(p: Vec2, r: number, boxes: readonly Aabb[]): Vec2 {
  let cur = p;
  for (let pass = 0; pass < RESOLVE_PASSES; pass++) {
    let changed = false;
    for (const box of boxes) {
      const next = resolveCircleAabb(cur, r, box);
      if (next !== cur) {
        cur = next;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return cur;
}

/** Keeps the whole circle inside `bounds`. */
export function clampToBounds(p: Vec2, r: number, bounds: Aabb): Vec2 {
  const x = clampAxis(p.x, bounds.minX + r, bounds.maxX - r);
  const z = clampAxis(p.z, bounds.minZ + r, bounds.maxZ - r);
  return x === p.x && z === p.z ? p : { x, z };
}

function clampAxis(v: number, lo: number, hi: number): number {
  if (lo > hi) return (lo + hi) / 2; // bounds smaller than the circle: centre it
  return Math.min(Math.max(v, lo), hi);
}

/**
 * Moves by `displacement` in substeps of at most MAX_STEP. Each substep moves X,
 * resolves, then moves Z and resolves, which gives wall sliding.
 * Allocating wrapper over `moveWithCollisionInto`; returns `pos` itself when there is no movement.
 */
export function moveWithCollision(
  pos: Vec2,
  displacement: Vec2,
  r: number,
  boxes: readonly Aabb[],
  bounds: Aabb,
): Vec2 {
  if (!Number.isFinite(displacement.x) || !Number.isFinite(displacement.z)) return pos;
  if (Math.hypot(displacement.x, displacement.z) === 0) return pos;
  const out: Vec2 = { x: 0, z: 0 };
  moveWithCollisionInto(pos, displacement, r, boxes, bounds, out);
  return out;
}

/** Scratch positions for the allocation-free path (module-level, never exposed; the function is not re-entrant). */
const CUR: Vec2 = { x: 0, z: 0 };
const NUDGE: Vec2 = { x: 0, z: 0 };

/**
 * Allocation-free `moveWithCollision`: same result, written into `out`. `out` may be the same object as `pos`
 * (or `displacement`); both are read before anything is written. Creates no objects, arrays or closures.
 */
export function moveWithCollisionInto(
  pos: Vec2,
  displacement: Vec2,
  r: number,
  boxes: readonly Aabb[],
  bounds: Aabb,
  out: Vec2,
): void {
  const startX = pos.x;
  const startZ = pos.z;
  const dispX = displacement.x;
  const dispZ = displacement.z;
  if (!Number.isFinite(dispX) || !Number.isFinite(dispZ)) {
    out.x = startX;
    out.z = startZ;
    return;
  }
  const len = Math.hypot(dispX, dispZ);
  if (len === 0) {
    out.x = startX;
    out.z = startZ;
    return;
  }
  const n = Math.max(1, Math.ceil(len / MAX_STEP));
  const sx = dispX / n;
  const sz = dispZ / n;
  CUR.x = startX;
  CUR.z = startZ;
  for (let i = 0; i < n; i++) {
    settleInPlace(CUR, CUR.x + sx, CUR.z, r, boxes, bounds);
    settleInPlace(CUR, CUR.x, CUR.z + sz, r, boxes, bounds);
  }
  cornerSlideInto(startX, startZ, dispX, dispZ, len, r, boxes, bounds, out);
}

/** Pushes the circle at (x, z) out of every box, repeating up to RESOLVE_PASSES passes, in place in `p`. */
function resolveAllInPlace(p: Vec2, x: number, z: number, r: number, boxes: readonly Aabb[]): void {
  p.x = x;
  p.z = z;
  for (let pass = 0; pass < RESOLVE_PASSES; pass++) {
    let changed = false;
    for (let b = 0; b < boxes.length; b++) {
      if (resolveCircleAabbInPlace(p, r, boxes[b])) changed = true;
    }
    if (!changed) break;
  }
}

/** In-place `resolveCircleAabb`: returns true when `p` was moved (the allocating version returns a new object exactly then). */
function resolveCircleAabbInPlace(p: Vec2, r: number, box: Aabb): boolean {
  const px = p.x;
  const pz = p.z;
  const cx = Math.min(Math.max(px, box.minX), box.maxX);
  const cz = Math.min(Math.max(pz, box.minZ), box.maxZ);
  const dx = px - cx;
  const dz = pz - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 === 0) {
    const toMinX = px - box.minX;
    const toMaxX = box.maxX - px;
    const toMinZ = pz - box.minZ;
    const toMaxZ = box.maxZ - pz;
    const m = Math.min(toMinX, toMaxX, toMinZ, toMaxZ);
    if (m === toMinX) p.x = box.minX - r;
    else if (m === toMaxX) p.x = box.maxX + r;
    else if (m === toMinZ) p.z = box.minZ - r;
    else p.z = box.maxZ + r;
    return true;
  }
  const limit = r - EPS;
  if (limit <= 0 || d2 >= limit * limit) return false;
  const k = r / Math.sqrt(d2);
  p.x = cx + dx * k;
  p.z = cz + dz * k;
  return true;
}

/** In-place `clampToBounds`. */
function clampInPlace(p: Vec2, r: number, bounds: Aabb): void {
  p.x = clampAxis(p.x, bounds.minX + r, bounds.maxX - r);
  p.z = clampAxis(p.z, bounds.minZ + r, bounds.maxZ - r);
}

/** Scalar `overlapsAny`: same decision as `resolveCircleAabb(p, r, box) !== p` for any box. */
function overlapsAnyAt(x: number, z: number, r: number, boxes: readonly Aabb[]): boolean {
  const limit = r - EPS;
  for (let b = 0; b < boxes.length; b++) {
    const box = boxes[b];
    const dx = x - Math.min(Math.max(x, box.minX), box.maxX);
    const dz = z - Math.min(Math.max(z, box.minZ), box.maxZ);
    const d2 = dx * dx + dz * dz;
    if (d2 === 0 || (limit > 0 && d2 < limit * limit)) return true;
  }
  return false;
}

function isValidAt(x: number, z: number, r: number, boxes: readonly Aabb[], bounds: Aabb): boolean {
  return (
    x >= bounds.minX + r - EPS &&
    x <= bounds.maxX - r + EPS &&
    z >= bounds.minZ + r - EPS &&
    z <= bounds.maxZ - r + EPS &&
    !overlapsAnyAt(x, z, r, boxes)
  );
}

/**
 * Resolves one axis move of `cur` to (toX, toZ), in place. If the push-out cannot find a clear spot (a pinch narrower than the circle)
 * the move is dropped and the circle stays where it was, so a valid circle never ends a step overlapping a box or outside the bounds.
 */
function settleInPlace(cur: Vec2, toX: number, toZ: number, r: number, boxes: readonly Aabb[], bounds: Aabb): void {
  const fromX = cur.x;
  const fromZ = cur.z;
  resolveAllInPlace(cur, toX, toZ, r, boxes);
  clampInPlace(cur, r, bounds);
  if (isValidAt(cur.x, cur.z, r, boxes, bounds) || !isValidAt(fromX, fromZ, r, boxes, bounds)) return;
  cur.x = fromX;
  cur.z = fromZ;
}

/** When the circle is pushed against a box CORNER and keeps less than this fraction of the intended step, it is nudged around the corner. */
const CORNER_MIN_PROGRESS = 0.4;

/**
 * Corner assist. A circle driven nearly straight at a box corner only keeps the sliver of its step that is
 * tangent to the corner, so it creeps (about 5% of a step when aimed at the corner) and feels caught. If the
 * step ended in contact with exactly a box vertex (not a flat face) and less than CORNER_MIN_PROGRESS of the
 * step survived, add the missing progress along the tangent, on the side the input leans towards. The result
 * goes through the normal resolution again, so it can never end inside a box or outside the bounds, and a
 * flat face, a concave pocket or a zero step is left exactly as it was.
 * The step's end position is in CUR; the result is written to `out`.
 */
function cornerSlideInto(
  startX: number,
  startZ: number,
  dispX: number,
  dispZ: number,
  len: number,
  r: number,
  boxes: readonly Aabb[],
  bounds: Aabb,
  out: Vec2,
): void {
  const endX = CUR.x;
  const endZ = CUR.z;
  const moved = Math.hypot(endX - startX, endZ - startZ);
  if (moved >= CORNER_MIN_PROGRESS * len) {
    out.x = endX;
    out.z = endZ;
    return;
  }
  let nx = 0;
  let nz = 0;
  let found = false;
  for (let b = 0; b < boxes.length; b++) {
    const box = boxes[b];
    const outsideX = endX < box.minX || endX > box.maxX;
    const outsideZ = endZ < box.minZ || endZ > box.maxZ;
    if (!outsideX || !outsideZ) continue; // inside a face span: a flat-face contact, not a corner
    const vx = endX < box.minX ? box.minX : box.maxX;
    const vz = endZ < box.minZ ? box.minZ : box.maxZ;
    const d = Math.hypot(endX - vx, endZ - vz);
    if (d > r + 1e-6) continue;
    nx = (endX - vx) / d;
    nz = (endZ - vz) / d;
    found = true;
    break;
  }
  const ux = dispX / len;
  const uz = dispZ / len;
  if (!found || ux * nx + uz * nz >= 0) {
    // No corner contact, or not driving into the corner.
    out.x = endX;
    out.z = endZ;
    return;
  }
  const cross = nx * uz - nz * ux;
  const side = cross >= 0 ? 1 : -1;
  const amount = CORNER_MIN_PROGRESS * len - moved;
  resolveAllInPlace(NUDGE, endX - nz * side * amount, endZ + nx * side * amount, r, boxes);
  clampInPlace(NUDGE, r, bounds);
  // Keep the nudge only when it left the circle clear.
  if (overlapsAnyAt(NUDGE.x, NUDGE.z, r, boxes)) {
    out.x = endX;
    out.z = endZ;
  } else {
    out.x = NUDGE.x;
    out.z = NUDGE.z;
  }
}
/** True when the circle (p, r) overlaps any box (touching is not overlap). */
export function overlapsAny(p: Vec2, r: number, boxes: readonly Aabb[]): boolean {
  for (const box of boxes) {
    if (resolveCircleAabb(p, r, box) !== p) return true;
  }
  return false;
}

function isValid(p: Vec2, r: number, boxes: readonly Aabb[], bounds: Aabb): boolean {
  return (
    p.x >= bounds.minX + r - EPS &&
    p.x <= bounds.maxX - r + EPS &&
    p.z >= bounds.minZ + r - EPS &&
    p.z <= bounds.maxZ - r + EPS &&
    !overlapsAny(p, r, boxes)
  );
}

/**
 * Returns a valid position near `p`: resolve first; if still invalid, search a
 * 0.1 grid in growing square rings (nearest candidate per ring); else `fallback`.
 */
export function relocateToValid(
  p: Vec2,
  r: number,
  boxes: readonly Aabb[],
  bounds: Aabb,
  fallback: Vec2,
): Vec2 {
  if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) return fallback;
  const resolved = clampToBounds(resolveAll(p, r, boxes), r, bounds);
  if (isValid(resolved, r, boxes, bounds)) return resolved;

  for (let ring = 1; ring <= RELOCATE_MAX_RING; ring++) {
    let best: Vec2 | null = null;
    let bestD = Infinity;
    for (let i = -ring; i <= ring; i++) {
      for (let j = -ring; j <= ring; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
        const c = { x: p.x + i * RELOCATE_GRID, z: p.z + j * RELOCATE_GRID };
        if (!isValid(c, r, boxes, bounds)) continue;
        const d = i * i + j * j;
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
    }
    if (best) return best;
  }
  return fallback;
}
