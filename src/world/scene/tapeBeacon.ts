/**
 * visual-camera-polish 2.1: pure placement and pulse maths of the active-tape beacon. No React, three.js or state.
 *
 * The beacon is one open square tube (the shared `collar` geometry, 8 triangles, one draw call) in the shared additive
 * `lampConeTable` material. It is a non-solid, non-interactive decoration: it is not in INTERACTABLE_DEFS, not in any collider
 * list and has no raycast target. It rises from just above the tape; its pulse only scales it (never the shared material).
 *
 * Placement per tape (PICKUP_PLACEMENT):
 *  - tape-001 / tape-002 sit on plank 2 of shelf-a / shelf-b, with only 0.419 m between the tape top and the underside of
 *    plank 3, and books beside them. A 0.8 m beam inside the case would pierce plank 3, so the beam stands just in front of
 *    the shelf face (x = footprint maxX + margin) at the tape's z, from the tape-top level upward.
 *  - tape-003 lies on the top of filing-cabinet-b (y 1.4) with open air above (ceiling at 3 m, bulletin board is beside it),
 *    so the beam stands directly above the tape.
 */
import { PICKUP_PLACEMENT, ROOM, type PickupId } from '../layout/roomLayout';

/** Beam height in metres (within the 0.6 to 1.0 m brief). */
export const BEACON_HEIGHT = 0.8;
/** Side of the square beam section. */
export const BEACON_WIDTH = 0.1;
/** Gap between the tape top and the beam base. */
export const BEACON_LIFT = 0.03;
/** Gap between a shelf front face and the beam edge. */
export const BEACON_SHELF_MARGIN = 0.03;
/** Triangles of the shared `collar` geometry the beam uses. */
export const BEACON_TRIANGLES = 8;
export const BEACON_DRAW_CALLS = 1;

/** Lowest uniform scale the pulse reaches. */
export const BEACON_PULSE_MIN = 0.88;

export interface BeaconPlacement {
  /** Centre of the base of the beam. */
  base: readonly [number, number, number];
  height: number;
  width: number;
  /** True when the beam stands in front of a bookcase face instead of directly above the tape. */
  inFrontOfShelf: boolean;
}

export function beaconPlacement(id: PickupId): BeaconPlacement {
  const pl = PICKUP_PLACEMENT[id];
  const cx = (pl.box.minX + pl.box.maxX) / 2;
  const cz = (pl.box.minZ + pl.box.maxZ) / 2;
  const y = pl.topY + BEACON_LIFT;
  const surface = ROOM.props.find((p) => p.id === pl.surfaceId);
  if (surface?.kind === 'shelf') {
    return { base: [surface.box.maxX + BEACON_SHELF_MARGIN + BEACON_WIDTH / 2, y, cz], height: BEACON_HEIGHT, width: BEACON_WIDTH, inFrontOfShelf: true };
  }
  return { base: [cx, y, cz], height: BEACON_HEIGHT, width: BEACON_WIDTH, inFrontOfShelf: false };
}

/**
 * The tape that gets a beacon right now: the active tape, but only while that tape is also in the world (listed as available), so the
 * beam can never point at a hidden tape. Null renders nothing.
 */
export function beaconTargetId<T extends string>(activeTapeId: T | null | undefined, availableTapes: readonly string[]): T | null {
  return activeTapeId != null && availableTapes.includes(activeTapeId) ? activeTapeId : null;
}

/** Uniform pulse scale in [BEACON_PULSE_MIN, 1]. Reduced motion holds the steady full scale 1. */
export function beaconPulseScale(timeMs: number, reduced: boolean): number {
  if (reduced) return 1;
  return BEACON_PULSE_MIN + (1 - BEACON_PULSE_MIN) * (0.5 + 0.5 * Math.sin(timeMs / 600));
}
