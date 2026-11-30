/**
 * Premerge-polish task 7.4: pure render placement of the lying-flat pickups (tapes and world tokens).
 * Props.tsx reads every pickup position from here, so a test can compare it to PICKUP_PLACEMENT without WebGL.
 */
import { TAPE_LONG_SIDE, TAPE_RENDER_HEIGHT, TAPE_SHORT_SIDE, TOKEN_RENDER_HEIGHT, PICKUP_PLACEMENT, type PickupId } from '../layout/roomLayout';

export type Vec3 = [number, number, number];

/** Mesh centre: footprint centre in x/z, and the surface top plus half the render height in y (rests flush). */
export function pickupRenderPosition(id: PickupId): Vec3 {
  const pl = PICKUP_PLACEMENT[id];
  const h = id.startsWith('tape-') ? TAPE_RENDER_HEIGHT : TOKEN_RENDER_HEIGHT;
  return [(pl.box.minX + pl.box.maxX) / 2, pl.bottomY + h / 2, (pl.box.minZ + pl.box.maxZ) / 2];
}

/**
 * Box scale for a tape rotated by -90 degrees about X (label face up): world x, then world z, then the
 * thickness. It follows the placement footprint, so the long side lies along whichever axis the table says.
 */
export function tapeRenderScale(id: PickupId): Vec3 {
  const b = PICKUP_PLACEMENT[id].box;
  const sx = b.maxX - b.minX;
  const sz = b.maxZ - b.minZ;
  if (Math.abs(Math.max(sx, sz) - TAPE_LONG_SIDE) > 1e-9 || Math.abs(Math.min(sx, sz) - TAPE_SHORT_SIDE) > 1e-9) {
    throw new Error(`Tape ${id} footprint is not ${TAPE_LONG_SIDE} x ${TAPE_SHORT_SIDE}`);
  }
  return [sx, sz, TAPE_RENDER_HEIGHT];
}
