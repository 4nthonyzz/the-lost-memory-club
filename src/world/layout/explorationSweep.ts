// Pure test kit (task 1.1 of movement-feel-attract): frame-by-frame `stepPlayer` sweeps that look for stalls,
// overlaps and trapped positions. It is only imported by tests; nothing in the game bundle uses it.
import { WALK_SPEED } from '../logic/constants';
import { overlapsAny } from '../logic/collision';
import { EMPTY_HELD_KEYS, reduceHeldKeys } from '../logic/inputState';
import { stepPlayer } from '../logic/playerStep';
import type { Aabb, Vec2 } from '../worldTypes';

export const SWEEP_DT = 1 / 60;
/** Number of equally spaced headings used by every sweep (15 degrees apart). */
export const HEADINGS = 24;
const FORWARD = reduceHeldKeys(EMPTY_HELD_KEYS, { type: 'down', role: 'forward' });
/** A heading whose best free-direction component is below this fraction of the input is a true head-on contact (about 78 degrees into a face). */
export const HEAD_ON_CAP = 0.2;
/** A frame counts as stalled when the realised speed is under this fraction of (free component * WALK_SPEED). */
export const STALL_FRACTION = 0.35;
/** Consecutive stalled frames needed to record a stall. */
export const STALL_FRAMES = 4;
export const headingVec = (k: number): Vec2 => ({ x: Math.cos((k * 2 * Math.PI) / HEADINGS), z: Math.sin((k * 2 * Math.PI) / HEADINGS) });
/** Yaw whose forward vector (-sin, -cos) points along (dx, dz). */
export const yawFor = (dx: number, dz: number): number => Math.atan2(-dx, -dz);

export interface SweepWorld {
  colliders: readonly Aabb[];
  bounds: Aabb;
  radius: number;
  /** Probe distance (m) of the geometric free-direction test. Default PROBE_DEFAULT. */
  probe?: number;
}

/** Default probe distance (m): about one full-speed frame step (0.048 m). A dead end the player is still creeping into is not a stall. */
export const PROBE_DEFAULT = 0.05;

/**
 * Geometric "how much of heading `d` is still possible here": the largest d . u over 360 unit directions u for which a `probe`-long move
 * (default 5 cm, with a probe circle 2% of the probe smaller than the player) stays inside the bounds and clear of every collider. It depends only on the layout, not on
 * the movement code, so it separates a true head-on contact (a face, a concave corner, a slot narrower than the player: result near 0)
 * from a position where the geometry would let the player keep going.
 */
export function freeComponent(world: SweepWorld, p: Vec2, d: Vec2): number {
  const probe = world.probe ?? PROBE_DEFAULT;
  // The probe circle is smaller than the player, so a direction tangent to a face (grazing by sampling error: 1 degree = 0.017 * probe) counts as free.
  const r = world.radius - probe * 0.02;
  const { bounds } = world;
  const reach = world.radius + probe + 1e-3;
  const near = world.colliders.filter(
    (b) => Math.hypot(Math.max(b.minX - p.x, p.x - b.maxX, 0), Math.max(b.minZ - p.z, p.z - b.maxZ, 0)) <= reach,
  );
  let best = 0;
  for (let k = 0; k < 360; k++) {
    const a = (k * Math.PI) / 180;
    const ux = Math.cos(a);
    const uz = Math.sin(a);
    const q = { x: p.x + ux * probe, z: p.z + uz * probe };
    if (q.x - r < bounds.minX || q.x + r > bounds.maxX || q.z - r < bounds.minZ || q.z + r > bounds.maxZ) continue;
    if (overlapsAny(q, r, near)) continue;
    best = Math.max(best, ux * d.x + uz * d.z);
  }
  return best;
}

export interface StallHit {
  x: number;
  z: number;
  headingDeg: number;
  /** Realised speed over (free component * WALK_SPEED) at the stall. */
  ratio: number;
  free: number;
}

export interface RunResult {
  stall: StallHit | null;
  /** True when the run ended with the player pinned: no progress over the last 10 frames (a legitimate head-on dead end or a stall that was not caught). */
  pinned: boolean;
  overlaps: string[];
  end: Vec2;
  /** Realised progress per frame as a fraction of a full step. */
  progress: number[];
}

/** Holds forward at heading `k` from `start` with the velocity already at full speed; stops early on a stall. */
export function runHeading(world: SweepWorld, start: Vec2, k: number, frames: number, warm = 2): RunResult {
  const dir = headingVec(k);
  const look = { yaw: yawFor(dir.x, dir.z), pitch: 0 };
  let pos = start;
  let vel: Vec2 = { x: dir.x * WALK_SPEED, z: dir.z * WALK_SPEED };
  let streak = 0;
  const overlaps: string[] = [];
  const progress: number[] = [];
  for (let i = 0; i < frames; i++) {
    const r = stepPlayer({
      pos,
      look,
      targetLook: look,
      velocity: vel,
      keys: FORWARD,
      mouseDelta: { x: 0, y: 0 },
      dt: SWEEP_DT,
      mode: 'active',
      colliders: world.colliders,
      bounds: world.bounds,
      radius: world.radius,
    });
    const moved = Math.hypot(r.pos.x - pos.x, r.pos.z - pos.z);
    progress.push(moved / (WALK_SPEED * SWEEP_DT));
    if (overlapsAny(r.pos, world.radius, world.colliders)) overlaps.push(`(${r.pos.x.toFixed(3)}, ${r.pos.z.toFixed(3)}) heading ${k * 15}`);
    if (i >= warm) {
      const speed = moved / SWEEP_DT;
      // Only evaluate the geometry when the player is slow: it is the expensive part.
      const free = speed < STALL_FRACTION * WALK_SPEED ? freeComponent(world, r.pos, dir) : 1;
      if (free >= HEAD_ON_CAP && speed < STALL_FRACTION * free * WALK_SPEED) {
        streak++;
        if (streak >= STALL_FRAMES) {
          return { stall: { x: pos.x, z: pos.z, headingDeg: k * 15, ratio: speed / (free * WALK_SPEED), free }, pinned: false, overlaps, end: r.pos, progress };
        }
      } else {
        streak = 0;
      }
    }
    pos = r.pos;
    vel = r.velocity;
  }
  const tail = progress.slice(-10);
  const pinned = progress.length >= 20 && tail.every((p) => p < 0.05);
  return { stall: null, pinned, overlaps, end: pos, progress };
}

const key = (p: Vec2, q: number): string => `${Math.round(p.x / q)},${Math.round(p.z / q)}`;

/** Floor-plane cells (0.05 m) the player can reach from `spawn`: a lookup that tells whether a start position belongs to the walkable area. */
export function walkableLookup(cells: readonly Vec2[], step: number): (p: Vec2) => boolean {
  const set = new Set(cells.map((c) => key(c, step)));
  return (p) => {
    const i = Math.round(p.x / step);
    const j = Math.round(p.z / step);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) if (set.has(`${i + di},${j + dj}`)) return true;
    return false;
  };
}

/** Positions that touch a face or sit in front of it: for every collider face, offsets along the face at several distances. */
export function faceFrontStarts(boxes: readonly Aabb[], r: number): Vec2[] {
  const out: Vec2[] = [];
  const dists = [r + 0.003, r + 0.2, r + 0.6];
  for (const b of boxes) {
    const alongX: number[] = [];
    for (let x = b.minX - 0.3; x <= b.maxX + 0.3 + 1e-9; x += 0.25) alongX.push(x);
    const alongZ: number[] = [];
    for (let z = b.minZ - 0.3; z <= b.maxZ + 0.3 + 1e-9; z += 0.25) alongZ.push(z);
    for (const d of dists) {
      for (const x of alongX) {
        out.push({ x, z: b.minZ - d }, { x, z: b.maxZ + d });
      }
      for (const z of alongZ) {
        out.push({ x: b.minX - d, z }, { x: b.maxX + d, z });
      }
    }
  }
  return out;
}

/** Rings of positions around every box corner, for corner turns. */
export function cornerRingStarts(boxes: readonly Aabb[], r: number, angles = 12): Vec2[] {
  const out: Vec2[] = [];
  for (const b of boxes) {
    for (const c of [
      { x: b.minX, z: b.minZ },
      { x: b.maxX, z: b.minZ },
      { x: b.minX, z: b.maxZ },
      { x: b.maxX, z: b.maxZ },
    ]) {
      for (const rad of [r + 0.003, r + 0.3]) {
        for (let a = 0; a < angles; a++) {
          const t = (a * 2 * Math.PI) / angles;
          out.push({ x: c.x + Math.cos(t) * rad, z: c.z + Math.sin(t) * rad });
        }
      }
    }
  }
  return out;
}

export function isValidStart(world: SweepWorld, p: Vec2): boolean {
  const { bounds, radius: r } = world;
  return (
    p.x - r >= bounds.minX && p.x + r <= bounds.maxX && p.z - r >= bounds.minZ && p.z + r <= bounds.maxZ && !overlapsAny(p, r, world.colliders)
  );
}

export interface SweepReport {
  runs: number;
  frames: number;
  stalls: StallHit[];
  /** End positions of runs that finished pinned (see RunResult.pinned), as { x, z, headingDeg }. */
  pins: StallHit[];
  overlaps: string[];
}

/** Runs every start at every heading; each (start, heading) is one run of `frames` frames. */
export function sweep(world: SweepWorld, starts: readonly Vec2[], frames: number, headingStep = 1): SweepReport {
  const rep: SweepReport = { runs: 0, frames: 0, stalls: [], pins: [], overlaps: [] };
  for (const s of starts) {
    for (let k = 0; k < HEADINGS; k += headingStep) {
      const r = runHeading(world, s, k, frames);
      rep.runs++;
      rep.frames += r.progress.length;
      if (r.stall) rep.stalls.push(r.stall);
      else if (r.pinned) rep.pins.push({ x: r.end.x, z: r.end.z, headingDeg: k * 15, ratio: 0, free: 0 });
      if (r.overlaps.length) rep.overlaps.push(...r.overlaps);
    }
  }
  return rep;
}

/** Groups stall hits into 0.1 m clusters for a readable list. */
export function clusterStalls(stalls: readonly StallHit[]): string[] {
  const m = new Map<string, { n: number; x: number; z: number; heads: Set<number> }>();
  for (const s of stalls) {
    const k = key({ x: s.x, z: s.z }, 0.1);
    const e = m.get(k) ?? { n: 0, x: s.x, z: s.z, heads: new Set<number>() };
    e.n++;
    e.heads.add(s.headingDeg);
    m.set(k, e);
  }
  return [...m.values()].map((e) => `(${e.x.toFixed(2)}, ${e.z.toFixed(2)}) x${e.n} headings ${[...e.heads].sort((a, b) => a - b).join('/')}`);
}
