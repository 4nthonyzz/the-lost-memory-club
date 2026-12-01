/**
 * Rescued-friend figures (rescued-friends task 2.1, upgraded in friend-art-upgrade task 2.1). Pure data: no three.js, React or DOM imports,
 * and no import from src/core, so the triangle estimate, the placement checks and the visibility rules run in plain node tests. The App
 * derives `RescuedFriends` from the completed arcades and hands it down as a prop; this module only knows the three friend ids.
 *
 * Figure style: a retro 1990s voxel person built from axis-aligned box parts in the figure's local frame (x right, y up, z toward the front,
 * the side the figure faces): head, hair or headwear, torso (zip jacket), two sleeves with hands, two jeans legs, two sneakers, and a flat
 * emissive floor ring in the friend's colour. Every face has a cell in the shared Character_Atlas (friendAtlas.ts).
 *
 * Culling: the camera eye is always at least 1.25 m above the floor, so every bottom face is dropped, and so is every face that touches or
 * lies inside another part (torso sides under the arms, leg tops under the torso, inner faces of touching legs and shoes, the head faces
 * covered by hair). Each friend is about 100 triangles. The figure is split into two meshes that share one material: the body (with the
 * ring) and the head (head, hair or headwear), so the head can sway about the neck. That is two draw calls per figure.
 *
 * Footprint: every part stays inside the 0.46 x 0.20 m collider, except the flat floor ring, which is a cosmetic decal 5 mm above the floor.
 */
import type { Aabb, FriendId, FriendTargetDef, RescuedFriends } from '../worldTypes';
import { cellUv } from './friendAtlas';

export const FRIEND_IDS: readonly FriendId[] = Object.freeze(['maya', 'leo', 'sam']);

/** Figure colours (requirement 2.3). */
export const FRIEND_COLOURS: Readonly<Record<FriendId, string>> = Object.freeze({
  maya: '#ff6b9d',
  leo: '#ffb347',
  sam: '#38e8ff',
});

/** BoxGeometry face indices: +x 0, -x 1, +y 2, -y 3, +z 4, -z 5. */
export const FACE_PX = 0;
export const FACE_NX = 1;
export const FACE_PY = 2;
export const FACE_PZ = 4;
export const FACE_NZ = 5;

export type PartKind = 'head' | 'hair' | 'torso' | 'arm' | 'hand' | 'leg' | 'sneaker' | 'ring';
/** `head` parts swing about the neck; `body` parts (and the ring) stay put. */
export type PartGroup = 'body' | 'head';

export interface FriendPart {
  readonly name: string;
  readonly kind: PartKind;
  readonly group: PartGroup;
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
  /** Visible faces in BoxGeometry order with the atlas cell each one shows. All others are never seen and are not generated. */
  readonly faces: readonly { readonly face: number; readonly cell: string }[];
}

/** Heights of the figure in metres. */
const SHOE_TOP = 0.07;
const LEG_TOP = 0.4;
const SLEEVE_BOTTOM = 0.46;
const TORSO_TOP = 0.72;
/** The head swings about this height (the neck). */
export const NECK_Y = TORSO_TOP;
const HEAD_TOP = 0.94;
/** Height of the flat floor ring above the floor. */
export const RING_Y = 0.005;

type V3 = readonly [number, number, number];
const part = (
  name: string,
  kind: PartKind,
  group: PartGroup,
  min: V3,
  max: V3,
  faces: readonly (readonly [number, string])[],
): FriendPart => ({ name, kind, group, min, max, faces: faces.map(([face, cell]) => ({ face, cell })) });

/** Parts every friend has: legs, sneakers, torso, sleeves, hands (31 faces) and the floor ring (4 faces). */
function bodyParts(): FriendPart[] {
  const parts: FriendPart[] = [
    part('legLeft', 'leg', 'body', [-0.1, SHOE_TOP, -0.06], [0, LEG_TOP, 0.06], [[FACE_NX, 'leg.side'], [FACE_PZ, 'leg.front'], [FACE_NZ, 'leg.back']]),
    part('legRight', 'leg', 'body', [0, SHOE_TOP, -0.06], [0.1, LEG_TOP, 0.06], [[FACE_PX, 'leg.side'], [FACE_PZ, 'leg.front'], [FACE_NZ, 'leg.back']]),
    part('sneakerLeft', 'sneaker', 'body', [-0.105, 0, -0.07], [0, SHOE_TOP, 0.1], [[FACE_NX, 'shoe.side'], [FACE_PY, 'shoe.top'], [FACE_PZ, 'shoe.front'], [FACE_NZ, 'shoe.back']]),
    part('sneakerRight', 'sneaker', 'body', [0, 0, -0.07], [0.105, SHOE_TOP, 0.1], [[FACE_PX, 'shoe.side'], [FACE_PY, 'shoe.top'], [FACE_PZ, 'shoe.front'], [FACE_NZ, 'shoe.back']]),
    part('torso', 'torso', 'body', [-0.15, LEG_TOP, -0.08], [0.15, TORSO_TOP, 0.08], [[FACE_PY, 'torso.top'], [FACE_PZ, 'torso.front'], [FACE_NZ, 'torso.back']]),
    part('armLeft', 'arm', 'body', [-0.23, SLEEVE_BOTTOM, -0.08], [-0.15, TORSO_TOP, 0.08], [[FACE_NX, 'sleeve.side'], [FACE_PY, 'sleeve.top'], [FACE_PZ, 'sleeve.front'], [FACE_NZ, 'sleeve.back']]),
    part('armRight', 'arm', 'body', [0.15, SLEEVE_BOTTOM, -0.08], [0.23, TORSO_TOP, 0.08], [[FACE_PX, 'sleeve.side'], [FACE_PY, 'sleeve.top'], [FACE_PZ, 'sleeve.front'], [FACE_NZ, 'sleeve.back']]),
    part('handLeft', 'hand', 'body', [-0.23, LEG_TOP, -0.08], [-0.15, SLEEVE_BOTTOM, 0.08], [[FACE_NX, 'hand.side'], [FACE_PZ, 'hand.front'], [FACE_NZ, 'hand.back']]),
    part('handRight', 'hand', 'body', [0.15, LEG_TOP, -0.08], [0.23, SLEEVE_BOTTOM, 0.08], [[FACE_PX, 'hand.side'], [FACE_PZ, 'hand.front'], [FACE_NZ, 'hand.back']]),
  ];
  // Floor ring: a flat rectangular frame of four strips, 4 cm wide, facing up, 5 mm above the floor.
  const ringCell = [[FACE_PY, 'ring']] as const;
  parts.push(
    part('ringFront', 'ring', 'body', [-0.25, RING_Y, 0.13], [0.25, RING_Y, 0.17], ringCell),
    part('ringBack', 'ring', 'body', [-0.25, RING_Y, -0.17], [0.25, RING_Y, -0.13], ringCell),
    part('ringLeft', 'ring', 'body', [-0.25, RING_Y, -0.13], [-0.21, RING_Y, 0.13], ringCell),
    part('ringRight', 'ring', 'body', [0.21, RING_Y, -0.13], [0.25, RING_Y, 0.13], ringCell),
  );
  return parts;
}

const HEAD_MIN_Y = TORSO_TOP;
const ALL_SIDES = (cell: string, top: string, front: string, back: string) =>
  [[FACE_PX, cell], [FACE_NX, cell], [FACE_PY, top], [FACE_PZ, front], [FACE_NZ, back]] as const;

/** Head and hair or headwear of each friend (the head group). */
function headParts(id: FriendId): FriendPart[] {
  const headMin: V3 = [-0.085, HEAD_MIN_Y, -0.085];
  const headMax: V3 = [0.085, HEAD_TOP, 0.085];
  switch (id) {
    case 'maya':
      // Shoulder-length dark hair (a cap and a back panel that covers the back of the head) and a pink headband.
      return [
        part('head', 'head', 'head', headMin, headMax, [[FACE_PX, 'head.side'], [FACE_NX, 'head.side'], [FACE_PZ, 'head.front']]),
        part('hairCap', 'hair', 'head', [-0.1, 0.87, -0.1], [0.1, 0.97, 0.1], ALL_SIDES('cap.side', 'cap.top', 'cap.front', 'cap.back')),
        part('hairBack', 'hair', 'head', [-0.1, 0.62, -0.1], [0.1, 0.87, -0.085], [[FACE_PX, 'backHair.side'], [FACE_NX, 'backHair.side'], [FACE_NZ, 'backHair.back']]),
        part('headband', 'hair', 'head', [-0.1, 0.84, -0.085], [0.1, 0.87, 0.1], [[FACE_PX, 'band.side'], [FACE_NX, 'band.side'], [FACE_PZ, 'band.front']]),
      ];
    case 'leo':
      // Tousled hair: a cap and a tuft that sticks up on top.
      return [
        part('head', 'head', 'head', headMin, headMax, [[FACE_PX, 'head.side'], [FACE_NX, 'head.side'], [FACE_PZ, 'head.front'], [FACE_NZ, 'head.back']]),
        part('hairCap', 'hair', 'head', [-0.1, 0.87, -0.1], [0.1, 0.97, 0.1], ALL_SIDES('cap.side', 'cap.top', 'cap.front', 'cap.back')),
        part('hairTuft', 'hair', 'head', [-0.05, 0.97, -0.02], [0.05, 1.02, 0.08], ALL_SIDES('tuft.side', 'tuft.top', 'tuft.front', 'tuft.back')),
      ];
    case 'sam':
      // A knitted beanie: crown and rolled cuff.
      return [
        part('head', 'head', 'head', headMin, headMax, [[FACE_PX, 'head.side'], [FACE_NX, 'head.side'], [FACE_PZ, 'head.front'], [FACE_NZ, 'head.back']]),
        part('beanieCrown', 'hair', 'head', [-0.095, 0.89, -0.095], [0.095, 0.99, 0.095], ALL_SIDES('crown.side', 'crown.top', 'crown.front', 'crown.back')),
        part('beanieCuff', 'hair', 'head', [-0.1, 0.84, -0.1], [0.1, 0.89, 0.1], ALL_SIDES('cuff.side', 'cuff.top', 'cuff.front', 'cuff.back')),
      ];
  }
}

const partsCache = new Map<FriendId, readonly FriendPart[]>();
/** All box parts of one friend (pure data, memoized). */
export function buildFriendParts(id: FriendId): readonly FriendPart[] {
  let parts = partsCache.get(id);
  if (parts === undefined) {
    parts = Object.freeze([...bodyParts(), ...headParts(id)]);
    partsCache.set(id, parts);
  }
  return parts;
}

/** Triangles of one friend: two per visible face of every part. */
export function friendTriangleCount(id: FriendId): number {
  return buildFriendParts(id).reduce((n, p) => n + p.faces.length * 2, 0);
}

export interface FigureMeshData {
  /** xyz per vertex, four vertices per face. */
  readonly positions: readonly number[];
  readonly normals: readonly number[];
  /** uv per vertex, inside the friend's atlas column. */
  readonly uvs: readonly number[];
  /** Counter-clockwise triangles seen from outside. */
  readonly indices: readonly number[];
}

const FACE_NORMALS: readonly (readonly [number, number, number])[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

/**
 * The three leading corners (a, b, c) of a face; the fourth is a + (c - b). Chosen so (b - a) x (c - a) points along the face normal.
 * Seen from outside, a is bottom-left, b bottom-right, c top-right and d top-left (for the top face, "bottom" is the +z side).
 */
function faceCorners(face: number, lo: readonly number[], hi: readonly number[]): [number[], number[], number[]] {
  const [x0, y0, z0] = lo;
  const [x1, y1, z1] = hi;
  switch (face) {
    case FACE_PX:
      return [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0]];
    case FACE_NX:
      return [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1]];
    case FACE_PY:
      return [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0]];
    case FACE_PZ:
      return [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1]];
    case FACE_NZ:
      return [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0]];
    default:
      throw new Error(`Unsupported figure face ${face}`);
  }
}

const meshCache = new Map<string, FigureMeshData>();

/**
 * Merged vertex data of one friend's group (`body` or `head`). The head group is expressed relative to the neck pivot (y - NECK_Y), so the
 * head mesh can sit at the neck and rotate there. Pure, so tests can check it without WebGL.
 */
export function figureMeshData(id: FriendId, group: PartGroup): FigureMeshData {
  const key = `${id}|${group}`;
  const cached = meshCache.get(key);
  if (cached) return cached;
  const yShift = group === 'head' ? -NECK_Y : 0;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (const p of buildFriendParts(id)) {
    if (p.group !== group) continue;
    for (const { face, cell } of p.faces) {
      const [a, b, c] = faceCorners(face, p.min, p.max);
      const d = [a[0] + c[0] - b[0], a[1] + c[1] - b[1], a[2] + c[2] - b[2]];
      const uv = cellUv(id, cell);
      // +x faces are mirrored so one side cell serves both sides (its right edge is the figure's front).
      const [uL, uR] = face === FACE_PX ? [uv.u1, uv.u0] : [uv.u0, uv.u1];
      const corners: readonly [number[], number, number][] = [
        [a, uL, uv.vBottom],
        [b, uR, uv.vBottom],
        [c, uR, uv.vTop],
        [d, uL, uv.vTop],
      ];
      const base = positions.length / 3;
      for (const [v, u, t] of corners) {
        positions.push(v[0], v[1] + yShift, v[2]);
        normals.push(...FACE_NORMALS[face]);
        uvs.push(u, t);
      }
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const data: FigureMeshData = Object.freeze({ positions, normals, uvs, indices });
  meshCache.set(key, data);
  return data;
}

/** Two meshes (body with ring, and head) per figure, so two draw calls. */
export const FIGURE_DRAW_CALLS = 2;
/** Height of the tallest figure in metres (Leo's tuft). */
export const FIGURE_HEIGHT = Math.max(...FRIEND_IDS.flatMap((id) => buildFriendParts(id).map((p) => p.max[1])));

/** Half extents of a figure's footprint on the floor (the union of its boxes: arms give the width, the head and sneakers the depth). */
export const FIGURE_HALF_X = 0.23;
export const FIGURE_HALF_Z = 0.1;

/**
 * Where each figure stands (floor plane, figure centre) and which way it faces (+z, toward the spawn side of the room).
 * The east wall has no exit door of its own: its two doorways lead to the Arcade_Area and are the only doors, so the figures wait
 * in the north-east of the main room, on the clear floor between the filing-cabinet wall and the north doorway. They stand 0.55 m
 * apart (centre to centre), so the 0.09 m gaps between footprints are narrower than the player (0.42 m).
 */
export const FRIEND_PLACEMENT: Readonly<Record<FriendId, { readonly x: number; readonly z: number }>> = Object.freeze({
  maya: Object.freeze({ x: 2.3, z: -2.45 }),
  leo: Object.freeze({ x: 2.85, z: -2.45 }),
  sam: Object.freeze({ x: 3.4, z: -2.45 }),
});

/** Floor footprint of one figure. It is also its Collider while the figure is shown. */
export function friendFootprint(id: FriendId): Aabb {
  const p = FRIEND_PLACEMENT[id];
  return Object.freeze({ minX: p.x - FIGURE_HALF_X, maxX: p.x + FIGURE_HALF_X, minZ: p.z - FIGURE_HALF_Z, maxZ: p.z + FIGURE_HALF_Z });
}

/** The figures to draw. Absent flags mean nobody is rescued. Result order is FRIEND_IDS order. */
export function visibleFriends(flags: RescuedFriends | null | undefined): FriendId[] {
  if (!flags) return [];
  return FRIEND_IDS.filter((id) => flags[id] === true);
}

/** Solid Colliders of the shown figures only; a hidden figure never blocks the player. */
export function friendColliders(flags: RescuedFriends | null | undefined): Aabb[] {
  return visibleFriends(flags).map(friendFootprint);
}

/** Targeting candidates of the shown figures only (never a hidden one). The anchor is the centre of the front face (+z side). */
export function friendTargets(flags: RescuedFriends | null | undefined): FriendTargetDef[] {
  return visibleFriends(flags).map((id) => {
    const p = FRIEND_PLACEMENT[id];
    return { id, anchor: { x: p.x, z: p.z + FIGURE_HALF_Z }, collider: friendFootprint(id) };
  });
}

/** Worst-case cost with all three figures shown. */
export const FRIEND_FIGURE_TRIANGLES_ALL: number = FRIEND_IDS.reduce((n, id) => n + friendTriangleCount(id), 0);
export const FRIEND_FIGURE_DRAW_CALLS_ALL: number = FIGURE_DRAW_CALLS * FRIEND_IDS.length;

const TAU = Math.PI * 2;
/** Breathing: vertical scale swing of 1.2 % around 1, period about 3.9 s. */
export const BREATH_AMPLITUDE = 0.012;
export const BREATH_RATE = 1.6;
/** Shimmer: emissive intensity swing around the base, period about 5 s. The emissive map is the atlas, so the base is low. */
export const SHIMMER_BASE = 0.35;
export const SHIMMER_AMPLITUDE = 0.08;
export const SHIMMER_RATE = 1.25;
/** Head sway: a slow turn (yaw, about 5 degrees) and a slight tilt (roll, about 1.4 degrees) about the neck. */
export const HEAD_SWAY_AMPLITUDE = 0.09;
export const HEAD_SWAY_RATE = 0.8;
export const HEAD_TILT_AMPLITUDE = 0.025;
export const HEAD_TILT_RATE = 0.55;

/** Per-friend phase offset so the three figures do not move in lockstep. */
export const FRIEND_PHASE: Readonly<Record<FriendId, number>> = Object.freeze({ maya: 0, leo: TAU / 3, sam: (2 * TAU) / 3 });

/** Vertical scale of the figure at `seconds`. Exactly 1 (a static pose) when motion is reduced. */
export function breathScaleY(seconds: number, phase: number, reduced: boolean): number {
  return reduced ? 1 : 1 + BREATH_AMPLITUDE * Math.sin(seconds * BREATH_RATE + phase);
}

/** Emissive intensity of the figure at `seconds`. Exactly SHIMMER_BASE (static) when motion is reduced. */
export function shimmerIntensity(seconds: number, phase: number, reduced: boolean): number {
  return reduced ? SHIMMER_BASE : SHIMMER_BASE + SHIMMER_AMPLITUDE * Math.sin(seconds * SHIMMER_RATE + phase);
}

/** Head yaw (radians) about the neck at `seconds`. Exactly 0 (the rest pose) when motion is reduced. */
export function headSwayYaw(seconds: number, phase: number, reduced: boolean): number {
  return reduced ? 0 : HEAD_SWAY_AMPLITUDE * Math.sin(seconds * HEAD_SWAY_RATE + phase);
}

/** Head roll (radians) about the neck at `seconds`. Exactly 0 (the rest pose) when motion is reduced. */
export function headTiltRoll(seconds: number, phase: number, reduced: boolean): number {
  return reduced ? 0 : HEAD_TILT_AMPLITUDE * Math.sin(seconds * HEAD_TILT_RATE + phase + 1.3);
}
