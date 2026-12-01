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
 */
export function moveWithCollision(
  pos: Vec2,
  displacement: Vec2,
  r: number,
  boxes: readonly Aabb[],
  bounds: Aabb,
): Vec2 {
  if (!Number.isFinite(displacement.x) || !Number.isFinite(displacement.z)) return pos;
  const len = Math.hypot(displacement.x, displacement.z);
  if (len === 0) return pos;
  const n = Math.max(1, Math.ceil(len / MAX_STEP));
  const sx = displacement.x / n;
  const sz = displacement.z / n;
  let cur = pos;
  for (let i = 0; i < n; i++) {
    cur = settle(cur, { x: cur.x + sx, z: cur.z }, r, boxes, bounds);
    cur = settle(cur, { x: cur.x, z: cur.z + sz }, r, boxes, bounds);
  }
  return cornerSlide(pos, cur, displacement, len, r, boxes, bounds);
}

/**
 * Resolves one axis move. If the push-out cannot find a clear spot (a pinch narrower than the circle) the move is dropped and the
 * circle stays where it was, so a valid circle never ends a step overlapping a box or outside the bounds.
 */
function settle(from: Vec2, to: Vec2, r: number, boxes: readonly Aabb[], bounds: Aabb): Vec2 {
  const next = clampToBounds(resolveAll(to, r, boxes), r, bounds);
  if (isValid(next, r, boxes, bounds) || !isValid(from, r, boxes, bounds)) return next;
  return from;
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
 */
function cornerSlide(
  start: Vec2,
  end: Vec2,
  displacement: Vec2,
  len: number,
  r: number,
  boxes: readonly Aabb[],
  bounds: Aabb,
): Vec2 {
  const moved = Math.hypot(end.x - start.x, end.z - start.z);
  if (moved >= CORNER_MIN_PROGRESS * len) return end;
  let nx = 0;
  let nz = 0;
  let found = false;
  for (const box of boxes) {
    const outsideX = end.x < box.minX || end.x > box.maxX;
    const outsideZ = end.z < box.minZ || end.z > box.maxZ;
    if (!outsideX || !outsideZ) continue; // inside a face span: a flat-face contact, not a corner
    const vx = end.x < box.minX ? box.minX : box.maxX;
    const vz = end.z < box.minZ ? box.minZ : box.maxZ;
    const d = Math.hypot(end.x - vx, end.z - vz);
    if (d > r + 1e-6) continue;
    nx = (end.x - vx) / d;
    nz = (end.z - vz) / d;
    found = true;
    break;
  }
  if (!found) return end;
  const ux = displacement.x / len;
  const uz = displacement.z / len;
  if (ux * nx + uz * nz >= 0) return end; // not driving into the corner
  const cross = nx * uz - nz * ux;
  const side = cross >= 0 ? 1 : -1;
  const amount = CORNER_MIN_PROGRESS * len - moved;
  const nudged = clampToBounds(resolveAll({ x: end.x - nz * side * amount, z: end.z + nx * side * amount }, r, boxes), r, bounds);
  // Keep the nudge only when it gained ground along the step and left the circle clear.
  return overlapsAny(nudged, r, boxes) ? end : nudged;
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
