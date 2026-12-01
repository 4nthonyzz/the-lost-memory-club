/**
 * arcade-loop-fixes 1.1 (Requirement 2.1): token-couch is reached by walking straight up to it from an open area, with the
 * walked corridor crossing no collider (the abandoned-chair included), and it is targeted from 0.2 to 2.0 m.
 */
import { describe, expect, it } from 'vitest';
import { PLAYER_RADIUS } from '../logic/constants';
import { overlapsAny } from '../logic/collision';
import { selectInteractionTargetAll } from '../logic/targeting';
import { COLLIDERS, INTERACTABLE_DEFS, PICKUP_PLACEMENT, ROOM, reachableCells } from './roomLayout';

const chair = ROOM.props.find((p) => p.id === 'abandoned-chair')!.box;
const anchor = INTERACTABLE_DEFS.find((d) => d.id === 'token-couch')!.anchor;
const yawToward = (from: { x: number; z: number }, to: { x: number; z: number }) => Math.atan2(-(to.x - from.x), -(to.z - from.z));

describe('token-couch reachability', () => {
  it('sits flush on shelf-c, west of the armchair with the player width to spare', () => {
    const pl = PICKUP_PLACEMENT['token-couch'];
    expect(pl.surfaceId).toBe('shelf-c');
    expect(pl.box.maxX + PLAYER_RADIUS).toBeLessThan(chair.minX);
  });

  it('is approached along a straight lane from the open floor that crosses no collider and not the armchair', () => {
    const cells = reachableCells(ROOM.start);
    const lane: Array<{ x: number; z: number }> = [];
    // Start in the open floor beside the desk and walk straight south (+z) to the shelf, 0.05 m per step.
    for (let z = 1.5; z <= 3.1 + 1e-9; z += 0.05) lane.push({ x: anchor.x, z });
    expect(cells.some((c) => Math.abs(c.x - lane[0].x) < 0.06 && Math.abs(c.z - lane[0].z) < 0.06)).toBe(true);
    for (const p of lane) {
      expect(overlapsAny(p, PLAYER_RADIUS, COLLIDERS), `collider at ${p.x},${p.z}`).toBe(false);
      expect(overlapsAny(p, PLAYER_RADIUS, [chair]), `chair at ${p.x},${p.z}`).toBe(false);
    }
  });

  it('is targeted from every lane pose between 0.2 m and 2.0 m of the token', () => {
    let checked = 0;
    for (let z = 1.55; z <= 3.12; z += 0.05) {
      const pos = { x: anchor.x, z };
      const d = Math.hypot(pos.x - anchor.x, pos.z - anchor.z);
      if (d < 0.2 || d > 1.98 || overlapsAny(pos, PLAYER_RADIUS, COLLIDERS)) continue;
      const t = selectInteractionTargetAll(pos, yawToward(pos, anchor), ROOM.stations, INTERACTABLE_DEFS, COLLIDERS);
      expect(t?.type === 'prop' ? t.prop.id : null, `pose z=${z.toFixed(2)}`).toBe('token-couch');
      checked++;
    }
    expect(checked).toBeGreaterThan(20);
  });
});
