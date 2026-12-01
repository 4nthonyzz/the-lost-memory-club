// Pure module: no imports from React, three.js or the DOM.
// Targeting is 2D on the floor plane. Pitch is ignored. The module has no
// knowledge of lock state: it only reports which Station is targeted.

import type { StationId } from '../../core/contracts';
import type { Aabb, FriendTargetDef, InteractableDef, InteractionTarget, StationDef, StationOrPropTarget, Vec2 } from '../worldTypes';
import { INTERACTION_CONE_DEG, INTERACTION_RANGE } from './constants';

/** Tolerance so values exactly on a boundary stay eligible despite float error. */
const EPS = 1e-9;

function sameBox(a: Aabb, b: Aabb): boolean {
  return a === b || (a.minX === b.minX && a.maxX === b.maxX && a.minZ === b.minZ && a.maxZ === b.maxZ);
}

/**
 * Segment vs axis-aligned box intersection (slab method). The box is closed:
 * touching its boundary counts as an intersection.
 */
export function segmentIntersectsAabb(a: Vec2, b: Vec2, box: Aabb): boolean {
  let tMin = 0;
  let tMax = 1;

  const axes: Array<[number, number, number, number]> = [
    [a.x, b.x - a.x, box.minX, box.maxX],
    [a.z, b.z - a.z, box.minZ, box.maxZ],
  ];

  for (const [origin, delta, lo, hi] of axes) {
    if (delta === 0) {
      if (origin < lo || origin > hi) return false;
      continue;
    }
    let t1 = (lo - origin) / delta;
    let t2 = (hi - origin) / delta;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }
  return true;
}

/**
 * Returns the id of the nearest Station that is within range, inside the view
 * cone, and not occluded by a Collider (the Station's own Collider is ignored
 * for its own test). Ties on distance go to the first Station in list order.
 * Returns null when no Station qualifies.
 */
export function selectInteractionTarget(
  pos: Vec2,
  yaw: number,
  stations: readonly StationDef[],
  colliders: readonly Aabb[],
  range: number = INTERACTION_RANGE,
  coneDeg: number = INTERACTION_CONE_DEG,
): StationId | null {
  return selectInteractionStation(pos, yaw, stations, colliders, range, coneDeg)?.id ?? null;
}

/**
 * Same selection as `selectInteractionTarget`, but returns the winning StationDef. Several entries may share
 * one StationId (three arcade cabinets), so this tells them apart. The nearest eligible entry wins and ties
 * go to the first entry in list order.
 */
export function selectInteractionStation(
  pos: Vec2,
  yaw: number,
  stations: readonly StationDef[],
  colliders: readonly Aabb[],
  range: number = INTERACTION_RANGE,
  coneDeg: number = INTERACTION_CONE_DEG,
): StationDef | null {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const cosCone = Math.cos((coneDeg * Math.PI) / 180);

  let best: StationDef | null = null;
  let bestDist = Infinity;

  for (const station of stations) {
    const dx = station.anchor.x - pos.x;
    const dz = station.anchor.z - pos.z;
    const dist = Math.hypot(dx, dz);

    if (!(dist <= range + EPS)) continue;

    // A Station at (almost) the player's position counts as inside the cone.
    if (dist > EPS) {
      const cosAngle = (fx * dx + fz * dz) / dist;
      if (cosAngle < cosCone - EPS) continue;
    }

    let blocked = false;
    for (const box of colliders) {
      if (sameBox(box, station.collider)) continue;
      if (segmentIntersectsAabb(pos, station.anchor, box)) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;

    if (dist < bestDist) {
      bestDist = dist;
      best = station;
    }
  }
  return best;
}

/**
 * Combined targeting: Stations (range INTERACTION_RANGE) and world-local props (each prop's own range, 2.2 m)
 * share the same view cone and line-of-sight rules. A target's own Collider is ignored for its own test; props
 * without a Collider are never occluded by themselves. The nearest eligible target wins. On equal distance the
 * earlier entry wins, and Stations come before props. Returns null when nothing qualifies.
 * A prop with requiresShift (the Memory_Shift poster, invisible at t = 0) is excluded unless memoryShifted is true.
 */
export function selectInteractionTargetAll(
  pos: Vec2,
  yaw: number,
  stations: readonly StationDef[],
  props: readonly InteractableDef[],
  colliders: readonly Aabb[],
  coneDeg: number | undefined,
  memoryShifted: boolean | undefined,
  friends: readonly FriendTargetDef[] | undefined,
): InteractionTarget | null;
// Without friend candidates the result is only a Station or a prop. Listed last so `ReturnType<typeof selectInteractionTargetAll>` is this narrower type.
export function selectInteractionTargetAll(
  pos: Vec2,
  yaw: number,
  stations: readonly StationDef[],
  props: readonly InteractableDef[],
  colliders: readonly Aabb[],
  coneDeg?: number,
  memoryShifted?: boolean,
): StationOrPropTarget | null;
export function selectInteractionTargetAll(
  pos: Vec2,
  yaw: number,
  stations: readonly StationDef[],
  props: readonly InteractableDef[],
  colliders: readonly Aabb[],
  coneDeg: number = INTERACTION_CONE_DEG,
  memoryShifted = false,
  friends: readonly FriendTargetDef[] = [],
): InteractionTarget | null {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);

  const distanceIfEligible = (anchor: Vec2, range: number, own: Aabb | undefined, localConeDeg = coneDeg, halfWidth = 0): number | null => {
    const dx = anchor.x - pos.x;
    const dz = anchor.z - pos.z;
    const dist = Math.hypot(dx, dz);
    // Range is measured to the object's nearest edge (halfWidth is 0 for point targets).
    if (!(dist - halfWidth <= range + EPS)) return null;
    if (dist > EPS) {
      // Close to a wide object the anchor is far off-axis even while the object fills the view: widen the cone by
      // the angle the half-width subtends at this distance. Point targets (halfWidth 0) are unchanged.
      const widened = halfWidth > 0 ? Math.min(localConeDeg + (Math.atan(halfWidth / dist) * 180) / Math.PI, MAX_WIDENED_CONE_DEG) : localConeDeg;
      const cosAngle = (fx * dx + fz * dz) / dist;
      if (cosAngle < Math.cos((Math.max(widened, localConeDeg) * Math.PI) / 180) - EPS) return null;
    }
    for (const box of colliders) {
      if (own && sameBox(box, own)) continue;
      if (segmentIntersectsAabb(pos, anchor, box)) return null;
    }
    return dist;
  };

  let best: InteractionTarget | null = null;
  let bestDist = Infinity;
  for (const station of stations) {
    const d = distanceIfEligible(station.anchor, INTERACTION_RANGE, station.collider);
    if (d !== null && d < bestDist) {
      bestDist = d;
      best = { type: 'station', station };
    }
  }
  const orderedProps = [...props].sort((a, b) => ((a.kind === 'token' || a.kind === 'tape' || a.kind === 'box' ? -1 : 0) - (b.kind === 'token' || b.kind === 'tape' || b.kind === 'box' ? -1 : 0)));
  let nearestLampDist = Infinity;
  for (const prop of props) {
    if (prop.kind !== 'lamp') continue;
    const dl = distanceIfEligible(prop.anchor, prop.range, prop.collider, prop.coneDeg ?? coneDeg, prop.halfWidth);
    if (dl !== null && dl < nearestLampDist) nearestLampDist = dl;
  }
  for (const prop of orderedProps) {
    if (prop.requiresShift && !memoryShifted) continue;
    // A collectible (token, tape or FOR J. box) is detected within its own declared range/cone, capped at
    // COLLECTIBLE_RANGE_M / COLLECTIBLE_CONE_DEG (the Station values).
    const isCollectible = prop.kind === 'token' || prop.kind === 'tape' || prop.kind === 'box';
    // Gameplay-polish 3.3/3.4: the collectible constants are now a CEILING (min), not a floor (max), so a declared
    // 70 deg cone or 2.2 m range can never reach further than a Station does.
    const effectiveRange = isCollectible ? Math.min(prop.range, COLLECTIBLE_RANGE_M) : prop.range;
    const effectiveCone = isCollectible ? Math.min(prop.coneDeg ?? coneDeg, COLLECTIBLE_CONE_DEG) : (prop.coneDeg ?? coneDeg);
    const d = distanceIfEligible(prop.anchor, effectiveRange, prop.collider, effectiveCone, prop.halfWidth);
    if (d === null) continue;
    if (isCollectible) {
      // A strictly nearer eligible lamp keeps priority over the collectible (gameplay-polish 3.5); otherwise the
      // collectible wins over everything else, as before.
      if (d > nearestLampDist) continue;
      bestDist = -1;
      best = { type: 'prop', prop };
      break;
    }
    if (d < bestDist) {
      bestDist = d;
      best = { type: 'prop', prop };
    }
  }
  // Rescued-friend figures have the lowest priority: they are considered only when no Station or prop qualified,
  // so a figure never steals a lamp, station, turntable, pickup or any other prop. Each figure's own collider is
  // skipped for its own test (sameBox), so neither itself nor an unrelated neighbour blocks a direct aim; a
  // neighbour still blocks when it is genuinely between the player and the target.
  if (best === null) {
    for (const friend of friends) {
      const d = distanceIfEligible(friend.anchor, INTERACTION_RANGE, friend.collider);
      if (d !== null && d < bestDist) {
        bestDist = d;
        best = { type: 'friend', friend };
      }
    }
  }
  return best;
}

/** Upper bound for a cone widened by an object's angular half-width, in degrees. */
const MAX_WIDENED_CONE_DEG = 70;

/** Proximity range floor for F on a collectible (a token, a tape or the FOR J. box), in metres. Equals the Station range (gameplay-polish 3.3). */
export const COLLECTIBLE_RANGE_M = INTERACTION_RANGE;
/** View cone floor (half-angle off the look direction) for F on a collectible, in degrees. Equals the Station cone (gameplay-polish 3.4). */
export const COLLECTIBLE_CONE_DEG = INTERACTION_CONE_DEG;