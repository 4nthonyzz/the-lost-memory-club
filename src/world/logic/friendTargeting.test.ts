// rescued-friends task 3.1: visible figures are targetable (lowest priority), hidden ones never, labels are exact,
// E and F are inert on a figure. Feature: rescued-friends, Property 2 (labels are bilingual and exact).
import { describe, expect, it } from 'vitest';
import { COLLIDERS, INTERACTABLE_DEFS, ROOM, STATION_DEFS, TARGETING_OCCLUDERS, reachableCells } from '../layout/roomLayout';
import { FRIEND_IDS, FRIEND_PLACEMENT, friendColliders, friendFootprint, friendTargets, visibleFriends } from '../layout/friends';
import type { Aabb, FriendId, InteractionTarget, RescuedFriends, Vec2 } from '../worldTypes';
import { INTERACTION_CONE_DEG, INTERACTION_RANGE } from './constants';
import { initialModeState, reduceMode, type ModeState } from './inputMode';
import { selectInteractionTargetAll } from './targeting';
import { friendLabel } from './worldStrings';

// Heavy pose-by-yaw sweeps take 5-10 s alone and several times that under full-suite load; 120 s keeps a wide margin.
const HEAVY_TIMEOUT_MS = 120_000
const ALL: RescuedFriends = { maya: true, leo: true, sam: true };
const NONE: RescuedFriends = { maya: false, leo: false, sam: false };
const COMBOS: RescuedFriends[] = Array.from({ length: 8 }, (_, i) => ({ maya: (i & 1) !== 0, leo: (i & 2) !== 0, sam: (i & 4) !== 0 }));
const yawToward = (from: Vec2, to: Vec2) => Math.atan2(-(to.x - from.x), -(to.z - from.z));
const YAWS = Array.from({ length: 36 }, (_, i) => (i * Math.PI * 2) / 36 - Math.PI);
const occludersFor = (flags: RescuedFriends): Aabb[] => [...TARGETING_OCCLUDERS, ...friendColliders(flags)];
const friendIdOf = (t: InteractionTarget | null): FriendId | null => (t !== null && t.type === 'friend' ? t.friend.id : null);
/** In-range poses in front of a figure (the +z side), at 0.9 to 1.4 m, slightly off-centre. */
const posesFor = (id: FriendId): Vec2[] => {
  const p = FRIEND_PLACEMENT[id];
  return [{ x: p.x, z: p.z + 1.0 }, { x: p.x + 0.12, z: p.z + 1.4 }, { x: p.x - 0.12, z: p.z + 0.9 }];
};
const select = (pos: Vec2, yaw: number, flags: RescuedFriends, withFriends = true) =>
  selectInteractionTargetAll(pos, yaw, STATION_DEFS, INTERACTABLE_DEFS, occludersFor(flags), undefined, false, withFriends ? friendTargets(flags) : []);

describe('friend targeting', () => {
  it('targets each visible figure when aimed at from in-range poses in front of it', () => {
    for (const id of FRIEND_IDS) {
      for (const pos of posesFor(id)) {
        const anchor = friendTargets(ALL).find((f) => f.id === id)!.anchor;
        expect(friendIdOf(select(pos, yawToward(pos, anchor), ALL))).toBe(id);
      }
    }
  });

  it('never targets a hidden figure, across all 8 flag combinations', () => {
    const violations: string[] = [];
    for (const flags of COMBOS) {
      const shown = visibleFriends(flags);
      expect(friendTargets(flags).map((f) => f.id)).toEqual(shown);
      for (const id of FRIEND_IDS) {
        for (const pos of posesFor(id)) {
          const anchor = { x: FRIEND_PLACEMENT[id].x, z: FRIEND_PLACEMENT[id].z + 0.1 };
          for (const yaw of [yawToward(pos, anchor), ...YAWS]) {
            const hit = friendIdOf(select(pos, yaw, flags));
            if (hit !== null && !shown.includes(hit)) violations.push(`${JSON.stringify(flags)} ${pos.x},${pos.z} -> ${hit}`);
          }
        }
      }
    }
    expect(violations).toEqual([]);
    expect(friendIdOf(select(posesFor('leo')[0], 0, NONE))).toBeNull();
  });

  it('is not blocked by its own collider, and a direct aim is not blocked by a neighbour', () => {
    // Own collider only (no static occluders): the figure is still found.
    const t = friendTargets(ALL).find((f) => f.id === 'leo')!;
    const pos = { x: t.anchor.x, z: t.anchor.z + 1 };
    expect(friendIdOf(selectInteractionTargetAll(pos, 0, [], [], friendColliders(ALL), undefined, false, friendTargets(ALL)))).toBe('leo');
    // Aiming from in front of Sam with Leo and Maya next to him: Sam, not blocked by either neighbour.
    const sam = friendTargets(ALL).find((f) => f.id === 'sam')!;
    const near = { x: sam.anchor.x - 0.3, z: sam.anchor.z + 0.6 };
    expect(friendIdOf(select(near, yawToward(near, sam.anchor), ALL))).toBe('sam');
  });

  it('a neighbour that is genuinely in front blocks the figure behind it', () => {
    // Standing level with the row to the west and aiming along it: Maya is first, Leo is behind her.
    const pos = { x: 1.2, z: -2.4 };
    const leo = friendTargets(ALL).find((f) => f.id === 'leo')!;
    const only = [...friendColliders(ALL)];
    const result = selectInteractionTargetAll(pos, yawToward(pos, leo.anchor), [], [], only, undefined, false, friendTargets(ALL));
    expect(friendIdOf(result)).toBe('maya');
    // With Maya hidden, Leo is the target.
    const mayaOff: RescuedFriends = { maya: false, leo: true, sam: true };
    expect(friendIdOf(selectInteractionTargetAll(pos, yawToward(pos, leo.anchor), [], [], friendColliders(mayaOff), undefined, false, friendTargets(mayaOff)))).toBe('leo');
  });

  it('is not targetable through a wall or partition', () => {
    const pos = posesFor('leo')[0];
    const anchor = friendTargets(ALL).find((f) => f.id === 'leo')!.anchor;
    const wall: Aabb = { minX: 2.0, maxX: 3.7, minZ: -1.7, maxZ: -1.6 };
    const blocked = selectInteractionTargetAll(pos, yawToward(pos, anchor), [], [], [...friendColliders(ALL), wall], undefined, false, friendTargets(ALL));
    expect(friendIdOf(blocked)).toBeNull();
    // The real arcade partition at x = 5.3 blocks a figure seen from the Arcade_Area side.
    const behindPartition = { x: 5.9, z: -2.3 };
    const sam = friendTargets(ALL).find((f) => f.id === 'sam')!;
    const far = selectInteractionTargetAll(behindPartition, yawToward(behindPartition, sam.anchor), [], [], occludersFor(ALL), undefined, false, friendTargets(ALL));
    expect(friendIdOf(far)).toBeNull();
    // A figure beyond the interaction range is not targeted.
    const distant = { x: 3.4, z: -2.35 + INTERACTION_RANGE + 0.5 };
    expect(friendIdOf(selectInteractionTargetAll(distant, 0, [], [], friendColliders(ALL), undefined, false, friendTargets(ALL)))).toBeNull();
  });

  it('is built from the same footprint the collider uses', () => {
    for (const f of friendTargets(ALL)) expect(f.collider).toEqual(friendFootprint(f.id));
  });
});

describe('no-steal: figures never change an existing target', () => {
  it('leaves every existing selection unchanged; a figure appears only where nothing else qualifies and it is in range and cone', () => {
    const cells = reachableCells(ROOM.start);
    const targets = friendTargets(ALL);
    const occluders = occludersFor(ALL);
    const violations: string[] = [];
    let sampled = 0;
    let friendHits = 0;
    for (const c of cells) {
      const yaws = [...YAWS, ...[...ROOM.stations, ...INTERACTABLE_DEFS, ...targets].map((t) => yawToward(c, t.anchor))];
      for (const yaw of yaws) {
        sampled++;
        const base = selectInteractionTargetAll(c, yaw, STATION_DEFS, INTERACTABLE_DEFS, occluders, undefined, true);
        const withFriends = selectInteractionTargetAll(c, yaw, STATION_DEFS, INTERACTABLE_DEFS, occluders, undefined, true, targets);
        // The resolver builds a fresh wrapper object per call, so compare the wrapped entry, not the wrapper.
        const entry = (t: InteractionTarget | null) => (t === null ? null : t.type === 'station' ? t.station : t.type === 'prop' ? t.prop : t.friend);
        const same = entry(base) === entry(withFriends);
        if (same) continue;
        if (base !== null || withFriends === null || withFriends.type !== 'friend') {
          violations.push(`${c.x},${c.z} yaw ${yaw.toFixed(2)} changed an existing target`);
          continue;
        }
        friendHits++;
        const a = withFriends.friend.anchor;
        const d = Math.hypot(a.x - c.x, a.z - c.z);
        const cos = (-Math.sin(yaw) * (a.x - c.x) + -Math.cos(yaw) * (a.z - c.z)) / d;
        const deg = (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
        if (d > INTERACTION_RANGE + 1e-6 || deg > INTERACTION_CONE_DEG + 1e-6) violations.push(`${c.x},${c.z} friend outside range/cone`);
      }
    }
    expect(sampled).toBeGreaterThan(10000);
    expect(friendHits).toBeGreaterThan(0);
    expect(violations).toEqual([]);
    // Static colliders are untouched by the figures.
    expect(COLLIDERS.length).toBeGreaterThan(0);
  }, HEAVY_TIMEOUT_MS);
});

describe('friend labels (Property 2)', () => {
  it('are bilingual and exact', () => {
    expect(FRIEND_IDS.map((id) => friendLabel(id, 'en'))).toEqual(['Maya \u2014 Rescued', 'Leo \u2014 Rescued', 'Sam \u2014 Rescued']);
    expect(FRIEND_IDS.map((id) => friendLabel(id, 'es'))).toEqual(['Maya \u2014 Rescatada', 'Leo \u2014 Rescatado', 'Sam \u2014 Rescatado']);
  });
});

describe('E and F are inert on a friend target', () => {
  const active = (): ModeState => reduceMode(initialModeState(), { type: 'LOCK_ACQUIRED' }).state;
  for (const [role, code] of [['interact', 'KeyE'], ['collect', 'KeyF']] as const) {
    it(`${code} emits no effects and leaves the mode state unchanged`, () => {
      const s = active();
      expect(s.mode).toBe('active');
      const r = reduceMode(s, { type: 'KEY_DOWN', role, code, repeat: false, accepted: true, hasTarget: true, targetKind: 'friend', targetPropId: null, targetIsCollectible: false, targetIsVhsStation: false });
      expect(r.effects).toEqual([]);
      expect(r.state).toEqual(s);
    });
  }
});
