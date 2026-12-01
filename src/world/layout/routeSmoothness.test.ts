// gameplay-polish tasks 2.1 - 2.3: the reception desk -> TV/VCR console -> arcade cabinet route is wide and
// snag-free. Covers (a) collider vs visible-mesh fit for the desk, armchair and console, (b) clearance and
// no-stall stepping along the route and past the partition doorways, (c) pickups/anchors vs colliders.
import { describe, expect, it } from 'vitest';
import { PLAYER_RADIUS, WALK_SPEED } from '../logic/constants';
import { moveWithCollision, overlapsAny } from '../logic/collision';
import { EMPTY_HELD_KEYS, reduceHeldKeys } from '../logic/inputState';
import { stepPlayer } from '../logic/playerStep';
import { selectInteractionTargetAll } from '../logic/targeting';
import {
  armchairParts,
  consoleCableParts,
  consoleTapeParts,
  crtTelevisionParts,
  deskParts,
  mediaConsoleParts,
  referenceMonitorParts,
  vcrDeckParts,
  type Part,
} from '../scene/modelDetail';
import { orientedHalfExtents } from '../scene/shelfModel';
import type { Aabb, Vec2 } from '../worldTypes';
import { COLLIDERS, INTERACTABLE_DEFS, PICKUP_PLACEMENT, ROOM, STATION_DEFS, colliderOf, reachableCells } from './roomLayout';

const MARGIN = 2 * PLAYER_RADIUS + 0.2; // required clear diameter along the route (0.62 m at the 0.21 m radius)
const prop = (id: string) => ROOM.props.find((p) => p.id === id)!;

function footprint(parts: readonly Part[]): Aabb {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of parts) {
    if (p.geo === 'plane') continue;
    const h = p.rot ? orientedHalfExtents(p.scale, p.rot) : ([p.scale[0] / 2, p.scale[1] / 2, p.scale[2] / 2] as const);
    minX = Math.min(minX, p.pos[0] - h[0]);
    maxX = Math.max(maxX, p.pos[0] + h[0]);
    minZ = Math.min(minZ, p.pos[2] - h[2]);
    maxZ = Math.max(maxZ, p.pos[2] + h[2]);
  }
  return { minX, maxX, minZ, maxZ };
}

/** Distance from a point to the nearest collider. */
function clearance(x: number, z: number): number {
  let best = Infinity;
  for (const b of COLLIDERS) {
    const cx = Math.min(Math.max(x, b.minX), b.maxX);
    const cz = Math.min(Math.max(z, b.minZ), b.maxZ);
    best = Math.min(best, Math.hypot(x - cx, z - cz));
  }
  return best;
}

describe('task 2.1: the arcade partition pillar is the visible wall, so it is not narrowed', () => {
  const [doorN, doorS] = ROOM.doors;
  const pillar = ROOM.walls.find((w) => w.minZ >= doorN.frames[1].maxZ - 1e-6 && w.maxZ <= doorS.frames[0].minZ + 1e-6)!;

  it('the pillar wall box is the rendered pillar mesh (Room.tsx draws every wall from ROOM.walls) and is 0.5 m wide', () => {
    expect(pillar).toBeDefined();
    expect(pillar.maxZ - pillar.minZ).toBeCloseTo(0.5, 9);
    expect(pillar.minX).toBe(5);
    expect(pillar.maxX).toBe(5.3);
  });

  it('both door jambs sit flush against the pillar, so no see-through slit and no hairline gap exists beside it', () => {
    expect(doorN.frames[1].maxZ).toBeCloseTo(pillar.minZ, 9);
    expect(doorS.frames[0].minZ).toBeCloseTo(pillar.maxZ, 9);
  });

  it('keeps >= 2 * PLAYER_RADIUS + 0.2 of clear diameter from the pillar and jambs everywhere in each opening centre line', () => {
    for (const d of ROOM.doors) {
      const mid = (d.opening.minZ + d.opening.maxZ) / 2;
      for (const x of [4.6, 4.9, 5.15, 5.4, 5.7]) {
        expect(clearance(x, mid) * 2, `${d.id} x=${x}`).toBeGreaterThanOrEqual(MARGIN);
      }
    }
  });
});

describe('task 2.1: the sampled desk -> console -> arcade path keeps the clear-diameter margin', () => {
  // Stand-off points: in front of the desk, in front of the console, through the north doorway to the Snake cabinet.
  const ROUTE: readonly Vec2[] = [
    { x: 0, z: 0.75 },
    { x: 0, z: -1.0 },
    { x: 1.4, z: -1.15 },
    { x: 4.2, z: -1.15 },
    { x: 5.15, z: -1.15 },
    { x: 7.6, z: -1.15 },
  ];

  it('stays at least 2 * PLAYER_RADIUS + 0.2 clear of every collider along every 5 cm sample', () => {
    const bad: string[] = [];
    for (let i = 0; i < ROUTE.length - 1; i++) {
      const a = ROUTE[i];
      const b = ROUTE[i + 1];
      const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.05);
      for (let k = 0; k <= n; k++) {
        const x = a.x + ((b.x - a.x) * k) / n;
        const z = a.z + ((b.z - a.z) * k) / n;
        const c = clearance(x, z) * 2;
        if (c < MARGIN) bad.push(`(${x.toFixed(2)}, ${z.toFixed(2)}) diameter ${c.toFixed(3)}`);
      }
    }
    expect(bad).toEqual([]);
  }, 30000);
});

describe('task 2.2: desk, armchair and console colliders fit their visible meshes', () => {
  // The meshes overhang their colliders (desk top 5 cm, console top 3 cm, armchair 0.5 cm): a collider must never be
  // larger than what is drawn by more than 3 cm per side, and never so small that the visible part is more than 6 cm outside.
  const SHRINK_LIMIT = 0.03;
  const OVERHANG_LIMIT = 0.06;
  const consoleParts = (): Part[] => {
    const p = prop('crt-vhs');
    return [
      ...crtTelevisionParts(p.box, p.height),
      ...mediaConsoleParts(p.box),
      ...consoleTapeParts(p.box),
      ...referenceMonitorParts(p.box),
      ...consoleCableParts(p.box),
      ...vcrDeckParts(p.box),
    ];
  };
  const cases: Array<[string, () => Part[]]> = [
    ['reception-desk', () => deskParts(prop('reception-desk').box, prop('reception-desk').height)],
    ['abandoned-chair', () => armchairParts(prop('abandoned-chair').box)],
    ['crt-vhs', consoleParts],
  ];

  it.each(cases)('%s: the collider contains the body of the mesh to within the overhang and is no more than 3 cm larger on any side', (id, parts) => {
    const box = prop(id).box;
    const mesh = footprint(parts());
    // Collider larger than the mesh (positive = wasted collider).
    expect(mesh.minX - box.minX, `${id} -x collider excess`).toBeLessThanOrEqual(SHRINK_LIMIT);
    expect(box.maxX - mesh.maxX, `${id} +x collider excess`).toBeLessThanOrEqual(SHRINK_LIMIT);
    expect(mesh.minZ - box.minZ, `${id} -z collider excess`).toBeLessThanOrEqual(SHRINK_LIMIT);
    expect(box.maxZ - mesh.maxZ, `${id} +z collider excess`).toBeLessThanOrEqual(SHRINK_LIMIT);
    // Mesh sticking out of the collider (positive = visible overhang).
    expect(box.minX - mesh.minX, `${id} -x overhang`).toBeLessThanOrEqual(OVERHANG_LIMIT);
    expect(mesh.maxX - box.maxX, `${id} +x overhang`).toBeLessThanOrEqual(OVERHANG_LIMIT);
    expect(box.minZ - mesh.minZ, `${id} -z overhang`).toBeLessThanOrEqual(OVERHANG_LIMIT);
    expect(mesh.maxZ - box.maxZ, `${id} +z overhang`).toBeLessThanOrEqual(OVERHANG_LIMIT);
  });
});

describe('task 2.3: every pickup and anchor stays outside every collider, and every pickup stays reachable and targetable', () => {
  const strictlyInside = (p: Vec2, b: Aabb) => p.x > b.minX + 1e-9 && p.x < b.maxX - 1e-9 && p.z > b.minZ + 1e-9 && p.z < b.maxZ - 1e-9;
  const sameBox = (a: Aabb, b: Aabb) => a.minX === b.minX && a.maxX === b.maxX && a.minZ === b.minZ && a.maxZ === b.maxZ;

  it('no interactable or station anchor lies inside a collider, other than the support surface it rests on', () => {
    const bad: string[] = [];
    for (const d of INTERACTABLE_DEFS) {
      for (const c of COLLIDERS) {
        if (d.collider && sameBox(c, d.collider)) continue; // its own support surface or footprint
        if (strictlyInside(d.anchor, c)) bad.push(`${d.id} inside ${JSON.stringify(c)}`);
      }
    }
    for (const s of STATION_DEFS) {
      // A Station anchor sits on the front face of its footprint, which is a few cm inside its own Collider (the mesh-fit box, movement-feel-attract 1.1).
      for (const c of COLLIDERS) if (!sameBox(c, s.collider) && strictlyInside(s.anchor, c)) bad.push(`${s.id} anchor inside ${JSON.stringify(c)}`);
    }
    expect(bad).toEqual([]);
  });

  it('every pickup rests on its own surface footprint, and the pillar and door frames never contain a pickup', () => {
    for (const [id, pl] of Object.entries(PICKUP_PLACEMENT)) {
      const centre = { x: (pl.box.minX + pl.box.maxX) / 2, z: (pl.box.minZ + pl.box.maxZ) / 2 };
      const inside = COLLIDERS.filter((c) => strictlyInside(centre, c));
      expect(inside.length, id).toBe(1); // only the support surface
      expect(sameBox(inside[0], colliderOf(prop(pl.surfaceId))), id).toBe(true);
    }
  });

  it('a reachable pose within 1.5 m targets each pickup when aimed straight at it', () => {
    const cells = reachableCells(ROOM.start);
    const missing: string[] = [];
    for (const id of Object.keys(PICKUP_PLACEMENT)) {
      const def = INTERACTABLE_DEFS.find((d) => d.id === id)!;
      let hit = false;
      for (const c of cells) {
        if (Math.hypot(c.x - def.anchor.x, c.z - def.anchor.z) > 1.5) continue;
        const yaw = Math.atan2(-(def.anchor.x - c.x), -(def.anchor.z - c.z));
        const t = selectInteractionTargetAll(c, yaw, STATION_DEFS, INTERACTABLE_DEFS, COLLIDERS);
        if (t?.type === 'prop' && t.prop.id === id) {
          hit = true;
          break;
        }
      }
      if (!hit) missing.push(id);
    }
    expect(missing).toEqual([]);
  }, 30000);
});

describe('no-stall: walking the route with input held never drops to zero speed', () => {
  const DT = 1 / 60;
  const STEP_LEN = WALK_SPEED * DT;

  /** Holds input along `dir` for `frames` frames; returns frames where progress fell under `minRatio` of the expected step. */
  function stalls(start: Vec2, dir: Vec2, frames: number, minRatio: number, stopWhen?: (p: Vec2) => boolean): string[] {
    const len = Math.hypot(dir.x, dir.z);
    const d = { x: (dir.x / len) * STEP_LEN, z: (dir.z / len) * STEP_LEN };
    const out: string[] = [];
    let pos = start;
    for (let i = 0; i < frames; i++) {
      const next = moveWithCollision(pos, d, PLAYER_RADIUS, COLLIDERS, ROOM.bounds);
      const moved = Math.hypot(next.x - pos.x, next.z - pos.z);
      if (moved < STEP_LEN * minRatio) out.push(`frame ${i} at (${pos.x.toFixed(3)}, ${pos.z.toFixed(3)}) moved ${moved.toFixed(4)}`);
      pos = next;
      if (stopWhen?.(pos)) break;
    }
    return out;
  }

  it('walks desk -> console -> doorway -> Snake lane in straight segments at full speed', () => {
    const route: Vec2[] = [
      { x: 0, z: 0.75 },
      { x: 0, z: -1.0 },
      { x: 1.4, z: -1.15 },
      { x: 4.2, z: -1.15 },
      { x: 5.15, z: -1.15 },
      { x: 7.6, z: -1.15 },
    ];
    const bad: string[] = [];
    for (let i = 0; i < route.length - 1; i++) {
      const a = route[i];
      const b = route[i + 1];
      const frames = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / STEP_LEN) - 1;
      bad.push(...stalls(a, { x: b.x - a.x, z: b.z - a.z }, Math.max(frames, 1), 0.95));
    }
    expect(bad).toEqual([]);
  }, 30000);

  it('the same route through the south doorway from the desk side is also stall-free', () => {
    const route: Vec2[] = [
      { x: 0, z: 0.75 },
      { x: 4.2, z: 1.15 },
      { x: 5.15, z: 1.15 },
      { x: 7.6, z: 1.15 },
    ];
    const bad: string[] = [];
    for (let i = 0; i < route.length - 1; i++) {
      const a = route[i];
      const b = route[i + 1];
      const frames = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / STEP_LEN) - 1;
      bad.push(...stalls(a, { x: b.x - a.x, z: b.z - a.z }, Math.max(frames, 1), 0.95));
    }
    expect(bad).toEqual([]);
  }, 30000);

  it('slides diagonally along the desk front, the console faces, the pillar and the arcade walls at the tangential speed (no sticking)', () => {
    const s = Math.SQRT1_2;
    const cases: Array<[string, Vec2, Vec2]> = [
      ['desk front, heading +x into it', { x: -1.0, z: 1.2 - PLAYER_RADIUS - 0.0 }, { x: s, z: s }],
      ['desk front, heading -x into it', { x: 1.0, z: 1.2 - PLAYER_RADIUS }, { x: -s, z: s }],
      ['console south face', { x: -0.6, z: -1.5 + PLAYER_RADIUS }, { x: s, z: -s }],
      ['console south face (-x)', { x: 0.6, z: -1.5 + PLAYER_RADIUS }, { x: -s, z: -s }],
      // Not listed: the 0.15 m deep, 0.5 m wide notch between the two jambs at the pillar. It is narrower than the player, so pressing
      // diagonally into it is a head-on dead end by design (the player backs out), not a sliding case.
      ['arcade north wall', { x: 6.0, z: -2 + PLAYER_RADIUS }, { x: s, z: -s }],
      ['arcade south wall', { x: 6.0, z: 2 - PLAYER_RADIUS }, { x: s, z: s }],
    ];
    const bad: string[] = [];
    for (const [name, start, dir] of cases) {
      // Tangential component of the 45 degree input is 0.707 of the step: progress must stay above ~0.65 of a full step.
      for (const msg of stalls(start, dir, 12, 0.65)) bad.push(`${name}: ${msg}`);
    }
    expect(bad).toEqual([]);
  }, 30000);

  it('drives through each doorway on slanted headings (up to about 17 degrees off axis) without catching a jamb', () => {
    const bad: string[] = [];
    for (const d of ROOM.doors) {
      const mid = (d.opening.minZ + d.opening.maxZ) / 2;
      for (const [dx, dz] of [[1, 0.3], [1, -0.3], [1, 0.15], [1, -0.15]] as const) {
        // Start 0.9 m west of the doorway on the centre line, drive east on a slanted heading until past the frame.
        const len = Math.hypot(dx, dz);
        const frames = 70;
        let pos: Vec2 = { x: 4.1, z: mid };
        for (let i = 0; i < frames && pos.x < 6; i++) {
          const next = moveWithCollision(pos, { x: (dx / len) * STEP_LEN, z: (dz / len) * STEP_LEN }, PLAYER_RADIUS, COLLIDERS, ROOM.bounds);
          if (next.x - pos.x < STEP_LEN * 0.2 && Math.abs(next.z - pos.z) < STEP_LEN * 0.2) {
            bad.push(`${d.id} heading (${dx.toFixed(2)}, ${dz.toFixed(2)}) stalled at (${pos.x.toFixed(2)}, ${pos.z.toFixed(2)})`);
            break;
          }
          pos = next;
        }
      }
    }
    expect(bad).toEqual([]);
  }, 30000);

  it('leaves no hairline gap (0 < gap < 1 cm) between any two colliders, and no collider pair traps a circle in a pocket narrower than the player', () => {
    const gap = (a: Aabb, b: Aabb) => Math.hypot(Math.max(a.minX - b.maxX, b.minX - a.maxX, 0), Math.max(a.minZ - b.maxZ, b.minZ - a.maxZ, 0));
    const hairlines: string[] = [];
    for (let i = 0; i < COLLIDERS.length; i++) {
      for (let j = i + 1; j < COLLIDERS.length; j++) {
        const g = gap(COLLIDERS[i], COLLIDERS[j]);
        if (g > 1e-9 && g < 0.01) hairlines.push(`${i}-${j} gap ${g}`);
      }
    }
    expect(hairlines).toEqual([]);
    // A circle can never sit in the pillar/jamb seam: the cell there is not walkable.
    expect(overlapsAny({ x: 5.15, z: -0.3 }, PLAYER_RADIUS, COLLIDERS)).toBe(true);
  }, 30000);
});

// arcade-loop-fixes 3.1: the rig (stepPlayer, with velocity smoothing), not just moveWithCollision, must not stall on the routes between the
// reception desk, the TV/VCR console, the shelves (shelf-a/b west, shelf-c south) and the couch. Before the fix stepPlayer zeroed BOTH velocity
// components when a box corner pushed the circle sideways, which cut the speed to about a third on every corner contact.
describe('arcade-loop-fixes 3.1: stepPlayer routes and corner slides between desk, TV/VCR, shelves and couch', () => {
  const DT = 1 / 60;
  const STEP = WALK_SPEED * DT;
  const FORWARD = reduceHeldKeys(EMPTY_HELD_KEYS, { type: 'down', role: 'forward' });
  /** Yaw whose forward vector (-sin, -cos) points along (dx, dz). */
  const yawFor = (dx: number, dz: number) => Math.atan2(-dx, -dz);

  /** Holds forward at `heading` for `frames` frames from `start` at full speed; returns per-frame progress as a fraction of a full step. */
  function walk(start: Vec2, heading: Vec2, frames: number, velocity: Vec2 | undefined = undefined) {
    const len = Math.hypot(heading.x, heading.z);
    const dir = { x: heading.x / len, z: heading.z / len };
    const look = { yaw: yawFor(dir.x, dir.z), pitch: 0 };
    let pos = start;
    let vel = velocity ?? { x: dir.x * WALK_SPEED, z: dir.z * WALK_SPEED };
    const ratios: number[] = [];
    const path: Vec2[] = [];
    for (let i = 0; i < frames; i++) {
      const r = stepPlayer({ pos, look, targetLook: look, velocity: vel, keys: FORWARD, mouseDelta: { x: 0, y: 0 }, dt: DT, mode: 'active', colliders: COLLIDERS, bounds: ROOM.bounds });
      ratios.push(Math.hypot(r.pos.x - pos.x, r.pos.z - pos.z) / STEP);
      pos = r.pos;
      vel = r.velocity;
      path.push(pos);
    }
    return { pos, vel, ratios, path };
  }

  it('walks desk -> TV/VCR -> shelf-a/b gap -> couch front -> couch east end -> desk -> shelf-c token approach without a stall', () => {
    const route: Vec2[] = [
      { x: 0, z: 0.75 }, // in front of the desk
      { x: 0, z: -0.95 }, // in front of the TV/VCR console
      { x: -4.2, z: -0.95 }, // along the console and shelf-a faces
      { x: -4.2, z: 0 }, // the 0.8 m gap between shelf-a and shelf-b
      { x: -4.25, z: 2.35 }, // along shelf-b, between it and the couch
      { x: -3.0, z: 2.3 }, // in front of the couch
      { x: -1.8, z: 2.3 }, // past the couch east end
      { x: -1.8, z: 0.75 }, // up the lane between the couch and the desk end
      { x: 2.35, z: 0.75 }, // along the desk front
      { x: 2.35, z: 3.1 }, // south along x 2.35 to the token-couch shelf
    ];
    const bad: string[] = [];
    let pos = route[0];
    let vel: Vec2 | undefined;
    for (let i = 1; i < route.length; i++) {
      const goal = route[i];
      const seg = { x: goal.x - pos.x, z: goal.z - pos.z };
      const frames = Math.ceil(Math.hypot(seg.x, seg.z) / STEP) - 1;
      const w = walk(pos, seg, Math.max(frames, 1), vel);
      // The first 14 frames after a turn ramp the velocity to the new heading (the look is held fixed per leg).
      w.ratios.slice(14).forEach((r, k) => {
        if (r < 0.9) bad.push(`leg ${i} frame ${k + 14} moved ${r.toFixed(2)} of a step`);
      });
      // Each leg aims from where the previous one ended, so it can trail the waypoint by the smoothing lag.
      if (Math.hypot(w.pos.x - goal.x, w.pos.z - goal.z) > 0.25) bad.push(`leg ${i} ended at (${w.pos.x.toFixed(2)}, ${w.pos.z.toFixed(2)}), goal (${goal.x}, ${goal.z})`);
      pos = w.pos;
      vel = w.vel;
    }
    expect(bad).toEqual([]);
  }, 30000);

  it('keeps >= 0.6 of a step while sliding diagonally along the desk, couch, console, shelf and chair faces', () => {
    const s = Math.SQRT1_2;
    const r = PLAYER_RADIUS;
    const cases: Array<[string, Vec2, Vec2]> = [
      ['desk front +x', { x: -1.0, z: 1.2 - r }, { x: s, z: s }],
      ['desk front -x', { x: 1.0, z: 1.2 - r }, { x: -s, z: s }],
      ['console south face', { x: -0.6, z: -1.5 + r }, { x: s, z: -s }],
      ['couch front', { x: -3.7, z: 2.6 - r }, { x: s, z: s }],
      ['couch east end, heading north', { x: -2.1 + r, z: 3.2 }, { x: s, z: -s }],
      ['shelf-a east face, heading north', { x: -4.6 + r, z: -0.5 }, { x: s, z: -s }],
      ['shelf-b east face, heading south', { x: -4.6 + r, z: 0.6 }, { x: s, z: s }],
      ['shelf-c north face +x', { x: 2.1, z: 3.4 - r }, { x: s, z: s }],
      ['abandoned-chair west face', { x: 2.9 - r, z: 2.0 }, { x: -s, z: s }],
    ];
    const bad: string[] = [];
    for (const [name, start, dir] of cases) {
      const w = walk(start, dir, 14);
      w.ratios.slice(3).forEach((v, k) => {
        if (v < 0.6) bad.push(`${name}: frame ${k + 3} moved ${v.toFixed(2)} of a step`);
      });
    }
    expect(bad).toEqual([]);
  }, 30000);

  it('turns around the convex corners of the desk, couch, shelves, console and chair without losing most of its speed', () => {
    const ids = ['reception-desk', 'couch', 'shelf-a', 'shelf-b', 'shelf-c', 'crt-vhs', 'abandoned-chair'];
    const bad: string[] = [];
    let runs = 0;
    for (const id of ids) {
      const b = prop(id).box;
      const corners: Vec2[] = [
        { x: b.minX, z: b.minZ },
        { x: b.maxX, z: b.minZ },
        { x: b.minX, z: b.maxZ },
        { x: b.maxX, z: b.maxZ },
      ];
      for (const c of corners) {
        const out = { x: c.x === b.minX ? -1 : 1, z: c.z === b.minZ ? -1 : 1 }; // the diagonal that points away from the box
        const outLen = Math.hypot(out.x, out.z);
        for (const offDeg of [-20, -10, 10, 20]) {
          const a = (offDeg * Math.PI) / 180;
          // Head for the corner from outside along its diagonal, rotated by offDeg (so 25 to 35 degrees off the nearer face normal), starting 0.9 m out.
          const base = { x: -out.x / outLen, z: -out.z / outLen };
          const dir = { x: base.x * Math.cos(a) - base.z * Math.sin(a), z: base.x * Math.sin(a) + base.z * Math.cos(a) };
          const start = { x: c.x - dir.x * 0.9, z: c.z - dir.z * 0.9 };
          if (overlapsAny(start, PLAYER_RADIUS, COLLIDERS)) continue;
          const w = walk(start, dir, 40);
          runs++;
          // A run that comes near a second collider or a wall ends in a concave pocket, which legitimately stops a diagonal heading.
          // Only runs that touch this one box are judged: past the first 8 frames the player must keep at least 15% of a step.
          const touchesOther = w.path.some((p) =>
            COLLIDERS.some((o) => o !== b && Math.hypot(Math.max(o.minX - p.x, p.x - o.maxX, 0), Math.max(o.minZ - p.z, p.z - o.maxZ, 0)) < PLAYER_RADIUS + 0.03),
          );
          if (touchesOther) continue;
          const min = Math.min(...w.ratios.slice(8));
          if (min < 0.15) bad.push(`${id} corner (${c.x}, ${c.z}) off ${offDeg} deg: min ${min.toFixed(2)} of a step`);
        }
      }
    }
    expect(runs).toBeGreaterThan(40);
    expect(bad).toEqual([]);
  }, 30000);

  it('after a corner contact the player is not left with a velocity near 0 while input is held', () => {
    // Desk west end corner (-1.5, 1.2), approached 30 degrees off head-on: the rig must slide past it.
    const w = walk({ x: -2.0, z: 0.55 }, { x: 0.6, z: 0.8 }, 40);
    expect(Math.hypot(w.vel.x, w.vel.z)).toBeGreaterThan(0.5 * WALK_SPEED);
    expect(overlapsAny(w.pos, PLAYER_RADIUS, COLLIDERS)).toBe(false);
  });
});
