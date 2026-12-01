/**
 * Cabinet-menu-hud task 1.1: close-range targeting of shelves, filing cabinets and pickups.
 *
 * Verified cause (probe over poses 0.2 to 2.0 m straight in front of each target, before the fix):
 *  - Pitch is NOT involved. targeting.ts is yaw-only on the floor plane (eye height 1.6 m vs plank 1.12 m never enters it).
 *  - Line of sight is NOT involved. The support surface is excluded for its own target and nothing else lies in front.
 *  - Aimed exactly at the anchor, every pickup worked from 0.2 to 1.8 m (tapes) or 0.2 to 2.0 m (tokens).
 *  - Cause 1, fixed 20 deg cone around a point anchor: the filing cabinets are 0.5 m wide, so standing in front of one
 *    but not on its centre line puts the anchor off-axis by atan(lateral / distance). At 0.3 m and 0.25 m lateral that is
 *    39.8 deg, over 20 deg; at 0.5 m it is 26.6 deg. The prompt only appeared after stepping back to >= 0.75 m.
 *    Probe before the fix, cabinet edge pose: d0.3 null, d0.5 and nearer wrongly stolen only by the on-top pickup (by design).
 *  - Cause 2, range measured from the anchor: tapes declared range 1.8, so tape-001/002/003 failed at 1.9 and 2.0 m
 *    (the anchor lies up to 0.1 m behind the plank front).
 * Fix: InteractableDef.halfWidth (set on the two filing cabinets only) widens the cone by atan(halfWidth / dist) (capped at
 * 70 deg) and measures range to the nearest edge; tapes declare range 2.0. The couch and the small pickups have no
 * halfWidth, so they stay point targets (no peripheral prompt, collectible caps unchanged).
 */
import { describe, expect, it } from 'vitest';
import { INTERACTABLE_DEFS, STATION_DEFS, TARGETING_OCCLUDERS } from '../layout/roomLayout';
import type { Vec2 } from '../worldTypes';
import { selectInteractionTargetAll } from './targeting';

/** Seeded LCG so every run samples the same poses. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

type Face = '+x' | '-x' | '+z' | '-z';
/** Each target, the side the player approaches from, and ids that may legitimately win instead (an on-top pickup). */
const CASES: ReadonlyArray<{ id: string; face: Face; alsoOk: readonly string[] }> = [
  { id: 'tape-001', face: '+x', alsoOk: [] }, // shelf-a plank 2
  { id: 'tape-002', face: '+x', alsoOk: [] }, // shelf-b plank 2
  { id: 'token-couch', face: '-z', alsoOk: [] }, // shelf-c plank 3
  { id: 'tape-003', face: '+z', alsoOk: [] }, // top of filing-cabinet-b
  { id: 'token-filing-a', face: '+z', alsoOk: [] }, // top of filing-cabinet-a
  { id: 'token-filing-b', face: '-x', alsoOk: [] }, // top of crt-stack
  { id: 'filing-cabinet-a', face: '+z', alsoOk: ['token-filing-a'] }, // the token on top is a collectible and wins by design
  { id: 'filing-cabinet-b', face: '+z', alsoOk: ['tape-003'] },
];
const FACE: Record<Face, { dir: Vec2; yaw: number; lateral: Vec2 }> = {
  '+x': { dir: { x: 1, z: 0 }, yaw: Math.PI / 2, lateral: { x: 0, z: 1 } },
  '-x': { dir: { x: -1, z: 0 }, yaw: -Math.PI / 2, lateral: { x: 0, z: 1 } },
  '+z': { dir: { x: 0, z: 1 }, yaw: 0, lateral: { x: 1, z: 0 } },
  '-z': { dir: { x: 0, z: -1 }, yaw: Math.PI, lateral: { x: 1, z: 0 } },
};
const winner = (pos: Vec2, yaw: number) => {
  const t = selectInteractionTargetAll(pos, yaw, STATION_DEFS, INTERACTABLE_DEFS, TARGETING_OCCLUDERS, undefined, true);
  return t === null ? null : t.type === 'prop' ? t.prop.id : `station:${t.station.id}`;
};
const def = (id: string) => INTERACTABLE_DEFS.find((d) => d.id === id)!;

describe('Property 1: a target ahead of the player is targetable from 0.2 m to 2.0 m (Requirements 1.1, 1.2, 1.3)', () => {
  /**
   * **Validates: Requirements 1.1, 1.2**
   * Poses face the surface (yaw perpendicular to it), at 0.2..2.0 m from the anchor and anywhere across the object's width.
   */
  it('every sampled pose in front of each shelf, cabinet and pickup selects it', () => {
    const rand = rng(20260);
    const violations: string[] = [];
    for (const c of CASES) {
      const d = def(c.id);
      const f = FACE[c.face];
      const hw = d.halfWidth ?? 0;
      for (let i = 0; i < 400; i++) {
        const dist = 0.2 + rand() * 1.8;
        const lateral = (rand() * 2 - 1) * hw;
        const pos = { x: d.anchor.x + f.dir.x * dist + f.lateral.x * lateral, z: d.anchor.z + f.dir.z * dist + f.lateral.z * lateral };
        const got = winner(pos, f.yaw);
        if (got !== c.id && !c.alsoOk.includes(got ?? '')) violations.push(`${c.id} dist ${dist.toFixed(2)} lat ${lateral.toFixed(2)} -> ${got}`);
      }
    }
    expect(violations).toEqual([]);
  }, 30000);

  /** **Validates: Requirements 1.1** Cause 2: tapes were limited to 1.8 m from the anchor. */
  it('tapes are targetable straight ahead at exactly 0.2 and 2.0 m', () => {
    const violations: string[] = [];
    for (const c of CASES.filter((k) => k.id.startsWith('tape-'))) {
      const d = def(c.id);
      const f = FACE[c.face];
      for (const dist of [0.2, 1.8, 1.9, 2.0]) {
        const got = winner({ x: d.anchor.x + f.dir.x * dist, z: d.anchor.z + f.dir.z * dist }, f.yaw);
        if (got !== c.id) violations.push(`${c.id} at ${dist} -> ${got}`);
      }
    }
    expect(violations).toEqual([]);
  });

  /** **Validates: Requirements 1.1** Cause 1: a cabinet 0.3 m ahead, at its side edge, is 39.8 deg off the anchor (was null). */
  it('a filing cabinet is targetable at 0.3 m from its side edge, where a plain 20 deg cone missed it', () => {
    for (const id of ['filing-cabinet-a', 'filing-cabinet-b']) {
      const d = def(id);
      expect(d.halfWidth).toBe(0.25);
      const pos = { x: d.anchor.x + 0.24, z: d.anchor.z + 0.3 };
      const offAxisDeg = (Math.atan2(0.24, 0.3) * 180) / Math.PI;
      expect(offAxisDeg).toBeGreaterThan(20);
      expect(winner(pos, 0)).not.toBeNull();
    }
  });

  /** **Validates: Requirements 1.3** Widening is bounded: well off to the side of a pickup nothing is targeted. */
  it('does not prompt for a cabinet or pickup when looking well away from it', () => {
    const d = def('filing-cabinet-a');
    // Standing 1.5 m in front, looking 60 deg to the side: far beyond 20 deg + atan(0.25 / 1.5).
    const pos = { x: d.anchor.x, z: d.anchor.z + 1.5 };
    expect(winner(pos, (60 * Math.PI) / 180)).toBeNull();
  });

  /** **Validates: Requirements 1.3** The couch (no halfWidth) must stay silent at +-30 deg from mid-room. */
  it('the couch stays a point target', () => {
    expect(def('couch').halfWidth).toBeUndefined();
    const couch = def('couch');
    const pos = { x: couch.anchor.x, z: couch.anchor.z + 1.9 };
    // Yaw 0 looks along -z; rotate it by +-30 deg.
    for (const deg of [-30, 30]) expect(winner(pos, (deg * Math.PI) / 180)).not.toBe('couch');
  });
});
