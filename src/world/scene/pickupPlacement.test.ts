/**
 * Premerge-polish tasks 7.1 to 7.3: grounded pickups. Deterministic checks of PICKUP_PLACEMENT (fast-check is not a dependency).
 * Feature: premerge-polish, Properties 7 to 13.
 */
import { describe, expect, it } from 'vitest';
import { FIRST_TAPE_ID, SECOND_TAPE_ID, SECRET_BOX_ID, THIRD_TAPE_ID } from '../../core/contracts';
import { PLAYER_RADIUS } from '../logic/constants';
import { selectInteractionTargetAll } from '../logic/targeting';
import {
  COLLIDERS,
  colliderOf,
  INTERACTABLE_DEFS,
  PICKUP_PLACEMENT,
  ROOM,
  TAPE_RENDER_HEIGHT,
  TOKEN_RENDER_HEIGHT,
  reachableCells,
  surfaceTopY,
  type PickupId,
} from '../layout/roomLayout';
import type { Aabb } from '../worldTypes';
import { orientedHalfExtents, shelfGeometry, shelfInnerBounds, shelfContents } from './shelfModel';

const EPS = 0.002;
const IDS = Object.keys(PICKUP_PLACEMENT) as PickupId[];
const TAPE_IDS: readonly PickupId[] = [FIRST_TAPE_ID, SECOND_TAPE_ID, THIRD_TAPE_ID];
const prop = (id: string) => ROOM.props.find((p) => p.id === id)!;
const overlaps = (a: Aabb, b: Aabb, margin = 1e-9) =>
  a.minX < b.maxX - margin && a.maxX > b.minX + margin && a.minZ < b.maxZ - margin && a.maxZ > b.minZ + margin;
const within = (inner: Aabb, outer: Aabb) =>
  inner.minX >= outer.minX && inner.maxX <= outer.maxX && inner.minZ >= outer.minZ && inner.maxZ <= outer.maxZ;
const def = (id: string) => INTERACTABLE_DEFS.find((d) => d.id === id)!;
const centre = (b: Aabb) => ({ x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 });

describe('PICKUP_PLACEMENT table', () => {
  it('has exactly the three tapes and the three world tokens', () => {
    expect([...IDS].sort()).toEqual(['tape-001', 'tape-002', 'tape-003', 'token-couch', 'token-filing-a', 'token-filing-b']);
  });

  it('rejects an unknown surface and a bookcase without a plank level', () => {
    expect(() => surfaceTopY('nope')).toThrow();
    expect(() => surfaceTopY('shelf-a')).toThrow();
    expect(() => surfaceTopY('shelf-a', 4)).toThrow();
  });
});

describe('Property 7: every pickup sits flush on its declared surface', () => {
  it('has its bottom on the surface top and its footprint inside the surface footprint', () => {
    const violations: string[] = [];
    for (const id of IDS) {
      const pl = PICKUP_PLACEMENT[id];
      const surface = prop(pl.surfaceId);
      // Independent top: a bookcase plank comes from the shelf model, anything else is elevation + height.
      const top = surface.kind === 'shelf' ? shelfGeometry(surface.box, surface.height).levels[pl.level!].floor : (surface.elevation ?? 0) + surface.height;
      if (Math.abs(pl.bottomY - top) > EPS) violations.push(`${id}: bottom ${pl.bottomY} vs surface top ${top}`);
      const h = TAPE_IDS.includes(id) ? TAPE_RENDER_HEIGHT : TOKEN_RENDER_HEIGHT;
      if (Math.abs(pl.topY - pl.bottomY - h) > 1e-9) violations.push(`${id}: height ${pl.topY - pl.bottomY}`);
      if (!within(pl.box, surface.box)) violations.push(`${id}: footprint outside ${pl.surfaceId}`);
      if (surface.kind === 'shelf') {
        const inner = shelfInnerBounds(surface.box, surface.height);
        if (!within(pl.box, inner)) violations.push(`${id}: footprint outside the inner volume of ${pl.surfaceId}`);
        const lv = shelfGeometry(surface.box, surface.height).levels[pl.level!];
        if (pl.topY > lv.ceil) violations.push(`${id}: top ${pl.topY} above the plank ceiling ${lv.ceil}`);
      }
    }
    expect(violations).toEqual([]);
  });
});

describe('Property 8: the surface kind is allowed for the role', () => {
  it('puts tapes on shelves, filing cabinets or the media console and tokens on a desk, shelf or cabinet top', () => {
    const tapeKinds = new Set(['shelf', 'furniture', 'station']);
    const tokenKinds = new Set(['desk', 'shelf', 'furniture', 'detail']);
    const violations: string[] = [];
    for (const id of IDS) {
      const surface = prop(PICKUP_PLACEMENT[id].surfaceId);
      const allowed = TAPE_IDS.includes(id) ? tapeKinds : tokenKinds;
      if (!allowed.has(surface.kind)) violations.push(`${id} on ${surface.id} (${surface.kind})`);
      if (!surface.solid) violations.push(`${id}: ${surface.id} is not solid`);
      // The chair seat and the couch have no flat prop top, so no pickup may rest on them.
      if (surface.id === 'abandoned-chair' || surface.id === 'couch') violations.push(`${id} on soft seating ${surface.id}`);
    }
    expect(violations).toEqual([]);
  });
});

describe('Property 9: a shelf-mounted tape never overlaps a book, slipcase or cardboard box', () => {
  it('sits in a gap of its plank', () => {
    const violations: string[] = [];
    for (const id of IDS) {
      const pl = PICKUP_PLACEMENT[id];
      const surface = prop(pl.surfaceId);
      if (surface.kind !== 'shelf') continue;
      const lv = shelfGeometry(surface.box, surface.height).levels[pl.level!];
      const { instances, boxParts } = shelfContents(surface.id, surface.box, surface.height);
      for (const b of instances.filter((i) => i.level === pl.level)) {
        const h = orientedHalfExtents(b.size, b.rot);
        const bb: Aabb = { minX: b.pos[0] - h[0], maxX: b.pos[0] + h[0], minZ: b.pos[2] - h[2], maxZ: b.pos[2] + h[2] };
        if (overlaps(pl.box, bb)) violations.push(`${id} overlaps a ${b.kind} (${b.group})`);
      }
      for (const part of boxParts.filter((q) => q.pos[1] >= lv.floor - 1e-6 && q.pos[1] <= lv.ceil)) {
        const bb: Aabb = { minX: part.pos[0] - part.scale[0] / 2, maxX: part.pos[0] + part.scale[0] / 2, minZ: part.pos[2] - part.scale[2] / 2, maxZ: part.pos[2] + part.scale[2] / 2 };
        if (overlaps(pl.box, bb)) violations.push(`${id} overlaps a cardboard box part`);
      }
    }
    expect(violations).toEqual([]);
  });

  it('keeps the three arcade manuals off tape-002', () => {
    const tape = PICKUP_PLACEMENT[SECOND_TAPE_ID].box;
    for (const d of INTERACTABLE_DEFS.filter((i) => i.kind === 'manual')) expect(overlaps(tape, d.collider!)).toBe(false);
  });
});

describe('Property 10: no two pickups overlap', () => {
  it('keeps every pair of footprints apart, and the FOR J. box too', () => {
    const violations: string[] = [];
    const boxes: Array<[string, Aabb]> = [...IDS.map((id) => [id, PICKUP_PLACEMENT[id].box] as [string, Aabb]), [SECRET_BOX_ID, prop(SECRET_BOX_ID).box]];
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        if (overlaps(boxes[i][1], boxes[j][1])) violations.push(`${boxes[i][0]} x ${boxes[j][0]}`);
      }
    }
    expect(violations).toEqual([]);
  });
});

describe('Property 11: interactable wiring traces to the placement table', () => {
  it('derives each anchor, collider and height from PICKUP_PLACEMENT and the TAPE props from the same table', () => {
    const violations: string[] = [];
    for (const id of IDS) {
      const pl = PICKUP_PLACEMENT[id];
      const d = def(id);
      const c = centre(pl.box);
      if (d.anchor.x !== c.x || d.anchor.z !== c.z) violations.push(`${id}: anchor ${JSON.stringify(d.anchor)}`);
      if (d.collider !== colliderOf(prop(pl.surfaceId))) violations.push(`${id}: collider is not the surface Collider`);
      if (d.height !== pl.topY) violations.push(`${id}: height ${d.height} vs ${pl.topY}`);
      if (TAPE_IDS.includes(id)) {
        const p = prop(id);
        if (p.box !== pl.box || p.elevation !== pl.bottomY || p.height !== TAPE_RENDER_HEIGHT) violations.push(`${id}: prop is not derived from the table`);
      }
    }
    expect(violations).toEqual([]);
  });
});

describe('Property 12: every pickup is reachable and targetable from a walkable pose', () => {
  it('can be aimed at from some reachable cell', () => {
    const cells = reachableCells(ROOM.start);
    const failures: string[] = [];
    for (const id of IDS) {
      const anchor = def(id).anchor;
      let found = false;
      for (const c of cells) {
        if (Math.hypot(c.x - anchor.x, c.z - anchor.z) > 1.8) continue;
        const yaw = Math.atan2(-(anchor.x - c.x), -(anchor.z - c.z));
        const t = selectInteractionTargetAll(c, yaw, ROOM.stations, INTERACTABLE_DEFS, COLLIDERS);
        if (t?.type === 'prop' && t.prop.id === id) {
          found = true;
          break;
        }
      }
      if (!found) failures.push(id);
    }
    expect(failures).toEqual([]);
  }, 30000);

  it('is reachable from a pose about 1 m away, in front of the surface (not only point blank)', () => {
    const cells = reachableCells(ROOM.start);
    const failures: string[] = [];
    for (const id of IDS) {
      const anchor = def(id).anchor;
      const ok = cells.some((c) => {
        const d = Math.hypot(c.x - anchor.x, c.z - anchor.z);
        if (d < 0.6 || d > 1.6) return false;
        const yaw = Math.atan2(-(anchor.x - c.x), -(anchor.z - c.z));
        const t = selectInteractionTargetAll(c, yaw, ROOM.stations, INTERACTABLE_DEFS, COLLIDERS);
        return t?.type === 'prop' && t.prop.id === id;
      });
      if (!ok) failures.push(id);
    }
    expect(failures).toEqual([]);
  }, 30000);
});

describe('Property 13: a pickup surface is never walkable', () => {
  it('is a Collider and no reachable cell touches it', () => {
    const cells = reachableCells(ROOM.start);
    const violations: string[] = [];
    for (const id of IDS) {
      const surface = prop(PICKUP_PLACEMENT[id].surfaceId);
      const sb = colliderOf(surface);
      if (!COLLIDERS.includes(sb)) violations.push(`${id}: ${surface.id} is not a Collider`);
      for (const c of cells) {
        const gap = Math.hypot(Math.max(sb.minX - c.x, 0, c.x - sb.maxX), Math.max(sb.minZ - c.z, 0, c.z - sb.maxZ));
        if (gap < PLAYER_RADIUS - 1e-9) {
          violations.push(`${id}: cell ${c.x},${c.z} is ${gap} m from ${surface.id}`);
          break;
        }
      }
    }
    expect(violations).toEqual([]);
  }, 30000);

  it('does not put any pickup anchor inside a Collider other than its own surface', () => {
    const violations: string[] = [];
    for (const id of IDS) {
      const surface = prop(PICKUP_PLACEMENT[id].surfaceId);
      const a = def(id).anchor;
      for (const c of COLLIDERS) {
        if (c === colliderOf(surface)) continue;
        if (a.x > c.minX && a.x < c.maxX && a.z > c.minZ && a.z < c.maxZ) violations.push(`${id} inside a foreign collider`);
      }
    }
    expect(violations).toEqual([]);
  });
});
