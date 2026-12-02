/**
 * intro-beacon-polish 2.1: pure geometry, placement and breathing maths of the active-tape beacon. It replaces the hard-edged square
 * tube of visual-camera-polish 2.1 with a soft glow pool on the surface plus a tapered haze shaft above the tape, both in ONE vertex-coloured
 * geometry (one mesh, one draw call, one private additive material, no texture, no light).
 *
 * Every rim vertex (pool rim, shaft top ring) is exactly (0,0,0), so with additive blending the edge adds nothing and no border shows.
 * It is a non-solid, non-interactive decoration: it is not in INTERACTABLE_DEFS, not in any collider list and has no raycast target.
 *
 * Placement per tape (PICKUP_PLACEMENT). Local origin = the point of the support surface under the tape centre:
 *  - tape-001 / tape-002 stand on plank 2 of shelf-a / shelf-b, in a 0.118 to 0.129 m gap between two books, with 0.419 m between the tape
 *    top and the underside of plank 3. The shaft rises straight from the tape inside the bay (top 0.30 m above the tape top, 0.119 m under
 *    plank 3). Its radius stays under the half-gap, so it touches neither neighbouring book. The pool is an ellipse clamped to the gap (z)
 *    and to the plank front edge (x), so it never overlaps a book or hangs off the plank.
 *  - tape-003 lies on the top of filing-cabinet-b (y 1.4) with open air above; the pool is clamped to the cabinet top.
 * The shaft starts 2 mm above the surface, inside the tape box (which writes depth), so its brightest ring is hidden and no bottom edge shows.
 */
import { AdditiveBlending, DoubleSide, MeshBasicMaterial } from 'three';
import { PICKUP_PLACEMENT, ROOM, TAPE_RENDER_HEIGHT, type PickupId } from '../layout/roomLayout';

/** RGB 0-1. */
export type BeaconTint = readonly [number, number, number];

/** Warm amber for all three tapes: the brief asks for a warm centre, and the friend accents (pink, amber, cyan) would not all be warm. */
export const BEACON_TINT: BeaconTint = Object.freeze([1, 0.66, 0.26]) as BeaconTint;

/** Offset of the pool above the surface (avoids z-fighting). */
export const BEACON_POOL_LIFT = 0.0015;
/** Offset of the shaft base above the surface (inside the tape box). */
export const BEACON_SHAFT_LIFT = 0.002;
/** Height of the shaft top above the TOP of the tape (brief: 0.28 to 0.35 m). */
export const BEACON_SHAFT_HEIGHT = 0.3;
export const BEACON_SHAFT_BASE_RADIUS = 0.05;
export const BEACON_SHAFT_TOP_RADIUS = 0.025;
/** Largest pool radius on an open surface. */
export const BEACON_POOL_RADIUS = 0.16;
/** Gap kept between the pool and the edge of the surface. */
export const BEACON_EDGE_MARGIN = 0.005;
/** Half width of the bay between the books beside a shelf tape (the tape itself is 0.055 half-wide; the gaps are 0.118 and 0.129 m). */
export const BEACON_BAY_HALF_Z = 0.056;

export const BEACON_POOL_SEGMENTS = 8;
/** Pool rings besides the centre: an inner ring at BEACON_POOL_INNER_FRACTION of the radius and the rim. */
export const BEACON_POOL_INNER_FRACTION = 0.5;
export const BEACON_SHAFT_SIDES = 4;
/** Shaft bands: base to mid ring, mid ring to top ring. */
export const BEACON_SHAFT_BANDS = 2;
/**
 * Pool: centre fan 8 + inner-to-rim annulus 8 x 2 = 24. Shaft: 4 sides x 2 bands x 2 = 16. Total 40, one merged geometry, one draw call.
 */
export const BEACON_TRIANGLES = BEACON_POOL_SEGMENTS * 3 + BEACON_SHAFT_SIDES * BEACON_SHAFT_BANDS * 2;

/** Quadratic falloff: 1 at the centre / base, 0 at the rim / top, soft in between. `t` is the normalized distance or height in [0, 1]. */
export function beaconFade(t: number): number {
  const f = 1 - Math.min(1, Math.max(0, t));
  return f * f;
}
export const BEACON_DRAW_CALLS = 1;

/** Material opacity and the breathing range of the (private) material colour. */
export const BEACON_OPACITY = 0.5;
export const BEACON_INTENSITY_MIN = 0.5;
export const BEACON_INTENSITY_REDUCED = 0.6;

export interface BeaconSpec {
  tint: BeaconTint;
  poolRadiusX: number;
  poolRadiusZ: number;
  shaftBaseRadius: number;
  shaftTopRadius: number;
  /** Height of the shaft top ring above the surface (tape thickness plus BEACON_SHAFT_HEIGHT). */
  shaftTopY: number;
}

export interface BeaconGeometryData {
  /** xyz per vertex, in the beacon's local frame (origin on the surface under the tape centre). */
  positions: Float32Array;
  /** rgb per vertex. */
  colors: Float32Array;
  indices: Uint16Array;
  /**
   * Vertex 0 is the pool centre, then the pool inner ring (poolRimCount vertices), the pool rim (poolRimCount), the shaft base ring,
   * the shaft mid ring and the shaft top ring (BEACON_SHAFT_SIDES vertices each).
   */
  poolRimCount: number;
  poolInnerStart: number;
  poolRimStart: number;
  shaftBaseStart: number;
  shaftMidStart: number;
  shaftTopStart: number;
}

/** Pure builder: no three.js, no WebGL. */
export function buildBeaconGeometry(spec: BeaconSpec): BeaconGeometryData {
  const n = BEACON_POOL_SEGMENTS;
  const s = BEACON_SHAFT_SIDES;
  const vertexCount = 1 + 2 * n + 3 * s;
  const positions = new Float32Array(vertexCount * 3);
  const colors = new Float32Array(vertexCount * 3);
  const indices = new Uint16Array(BEACON_TRIANGLES * 3);
  const put = (i: number, x: number, y: number, z: number, k: number) => {
    positions.set([x, y, z], i * 3);
    colors.set([spec.tint[0] * k, spec.tint[1] * k, spec.tint[2] * k], i * 3);
  };
  // Pool: centre, inner ring and rim. Colour is beaconFade(normalized distance): warm centre, 0.25 at half radius, exactly black rim.
  put(0, 0, BEACON_POOL_LIFT, 0, beaconFade(0));
  const innerStart = 1;
  const rimStart = 1 + n;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    put(innerStart + i, ca * spec.poolRadiusX * BEACON_POOL_INNER_FRACTION, BEACON_POOL_LIFT, sa * spec.poolRadiusZ * BEACON_POOL_INNER_FRACTION, beaconFade(BEACON_POOL_INNER_FRACTION));
    put(rimStart + i, ca * spec.poolRadiusX, BEACON_POOL_LIFT, sa * spec.poolRadiusZ, beaconFade(1));
  }
  let t = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    indices.set([0, innerStart + i, innerStart + j], t);
    indices.set([innerStart + i, rimStart + i, rimStart + j], t + 3);
    indices.set([innerStart + i, rimStart + j, innerStart + j], t + 6);
    t += 9;
  }
  // Shaft: open frustum, three rings (warm base hidden inside the tape, mid, black top), quadratic falloff with height.
  const baseStart = rimStart + n;
  const midStart = baseStart + s;
  const topStart = midStart + s;
  const midFraction = 0.5;
  const midRadius = spec.shaftBaseRadius + (spec.shaftTopRadius - spec.shaftBaseRadius) * midFraction;
  const midY = BEACON_SHAFT_LIFT + (spec.shaftTopY - BEACON_SHAFT_LIFT) * midFraction;
  for (let i = 0; i < s; i++) {
    const a = (i / s) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    put(baseStart + i, ca * spec.shaftBaseRadius, BEACON_SHAFT_LIFT, sa * spec.shaftBaseRadius, beaconFade(0));
    put(midStart + i, ca * midRadius, midY, sa * midRadius, beaconFade(midFraction));
    put(topStart + i, ca * spec.shaftTopRadius, spec.shaftTopY, sa * spec.shaftTopRadius, beaconFade(1));
  }
  for (let i = 0; i < s; i++) {
    const j = (i + 1) % s;
    for (const lo of [baseStart, midStart]) {
      const hi = lo + s;
      indices.set([lo + i, lo + j, hi + j], t);
      indices.set([lo + i, hi + j, hi + i], t + 3);
      t += 6;
    }
  }
  return {
    positions,
    colors,
    indices,
    poolRimCount: n,
    poolInnerStart: innerStart,
    poolRimStart: rimStart,
    shaftBaseStart: baseStart,
    shaftMidStart: midStart,
    shaftTopStart: topStart,
  };
}

export interface BeaconPlacement {
  /** Point of the support surface under the tape centre: the origin of the beacon geometry. */
  base: readonly [number, number, number];
  spec: BeaconSpec;
  /** True when the tape stands in a bookcase bay. */
  inBay: boolean;
}

export function beaconPlacement(id: PickupId): BeaconPlacement {
  const pl = PICKUP_PLACEMENT[id];
  const cx = (pl.box.minX + pl.box.maxX) / 2;
  const cz = (pl.box.minZ + pl.box.maxZ) / 2;
  const surface = ROOM.props.find((p) => p.id === pl.surfaceId);
  if (!surface) throw new Error(`Missing beacon surface ${pl.surfaceId}`);
  const inBay = surface.kind === 'shelf';
  const room = (c: number, lo: number, hi: number) => Math.min(c - lo, hi - c) - BEACON_EDGE_MARGIN;
  const poolRadiusX = Math.min(BEACON_POOL_RADIUS, room(cx, surface.box.minX, surface.box.maxX));
  const poolRadiusZ = Math.min(BEACON_POOL_RADIUS, room(cz, surface.box.minZ, surface.box.maxZ), inBay ? BEACON_BAY_HALF_Z : Infinity);
  return {
    base: [cx, pl.bottomY, cz],
    inBay,
    spec: {
      tint: BEACON_TINT,
      poolRadiusX,
      poolRadiusZ,
      shaftBaseRadius: BEACON_SHAFT_BASE_RADIUS,
      shaftTopRadius: BEACON_SHAFT_TOP_RADIUS,
      shaftTopY: TAPE_RENDER_HEIGHT + BEACON_SHAFT_HEIGHT,
    },
  };
}

/**
 * The tape that gets a beacon right now: the active tape, but only while that tape is also in the world (listed as available), so the
 * beam can never point at a hidden tape. Null (no active tape, or the tape was collected) renders nothing.
 */
export function beaconTargetId<T extends string>(activeTapeId: T | null | undefined, availableTapes: readonly string[]): T | null {
  return activeTapeId != null && availableTapes.includes(activeTapeId) ? activeTapeId : null;
}

/** Breathing factor of the material colour in [BEACON_INTENSITY_MIN, 1] (time in ms). Reduced motion holds a steady low glow. */
export function beaconIntensity(timeMs: number, reduced: boolean): number {
  if (reduced) return BEACON_INTENSITY_REDUCED;
  return 0.75 + 0.25 * Math.sin(timeMs / 625);
}

/** The one private material of the beacon (additive, vertex colours, no map). The caller memoizes it and disposes it on unmount. */
export function createBeaconMaterial(): MeshBasicMaterial {
  return new MeshBasicMaterial({
    vertexColors: true,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
    opacity: BEACON_OPACITY,
    side: DoubleSide,
  });
}
