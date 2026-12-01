/**
 * Rescued-friend figures (rescued-friends task 2.1). Pure data: no three.js, React or DOM imports, and no import from src/core, so the
 * triangle estimate, the placement checks and the visibility rules run in plain node tests. The App derives `RescuedFriends` from the
 * completed arcades and hands it down as a prop; this module only knows the three friend ids.
 *
 * Figure style: a retro voxel person (head cube, torso, arms, legs) built from axis-aligned boxes in the figure's local frame
 * (x right, y up, z toward the front, the side the figure faces). The camera eye is always 1.6 m above the floor, so every bottom face
 * (the floor under the legs, the underside of the torso, arms and head) can never be seen and is left out. The torso side faces are
 * covered by the arms, which are as tall as the torso. Merged into one geometry per figure this is 20 quads (40 triangles) and one draw
 * call. The two legs form one block (a split would add 8 triangles per figure for a notch the player sees only from very close).
 */
import type { Aabb, FriendId, FriendTargetDef, RescuedFriends } from '../worldTypes';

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

export interface FigureBox {
  readonly name: 'legs' | 'torso' | 'armLeft' | 'armRight' | 'head';
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
  /** Visible faces, BoxGeometry order. All others are never seen and are not generated. */
  readonly faces: readonly number[];
}

const LEG_TOP = 0.4;
const TORSO_TOP = 0.72;
const HEAD_TOP = 0.94;

export const FIGURE_BOXES: readonly FigureBox[] = Object.freeze([
  { name: 'legs', min: [-0.1, 0, -0.06], max: [0.1, LEG_TOP, 0.06], faces: [FACE_PX, FACE_NX, FACE_PZ, FACE_NZ] },
  { name: 'torso', min: [-0.15, LEG_TOP, -0.08], max: [0.15, TORSO_TOP, 0.08], faces: [FACE_PY, FACE_PZ, FACE_NZ] },
  { name: 'armLeft', min: [-0.23, LEG_TOP, -0.08], max: [-0.15, TORSO_TOP, 0.08], faces: [FACE_NX, FACE_PY, FACE_PZ, FACE_NZ] },
  { name: 'armRight', min: [0.15, LEG_TOP, -0.08], max: [0.23, TORSO_TOP, 0.08], faces: [FACE_PX, FACE_PY, FACE_PZ, FACE_NZ] },
  { name: 'head', min: [-0.1, TORSO_TOP, -0.1], max: [0.1, HEAD_TOP, 0.1], faces: [FACE_PX, FACE_NX, FACE_PY, FACE_PZ, FACE_NZ] },
]);

export interface FigureMeshData {
  /** xyz per vertex, four vertices per face. */
  readonly positions: readonly number[];
  readonly normals: readonly number[];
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

/** The three leading corners (a, b, c) of a face; the fourth is a + (c - b). Chosen so (b - a) x (c - a) points along the face normal. */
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

/** Merged vertex data of one figure (only the visible faces of FIGURE_BOXES). Pure, so tests can check it without WebGL. */
export function figureMeshData(): FigureMeshData {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  for (const box of FIGURE_BOXES) {
    for (const face of box.faces) {
      const [a, b, c] = faceCorners(face, box.min, box.max);
      const d = [a[0] + c[0] - b[0], a[1] + c[1] - b[1], a[2] + c[2] - b[2]];
      const base = positions.length / 3;
      for (const v of [a, b, c, d]) {
        positions.push(v[0], v[1], v[2]);
        normals.push(...FACE_NORMALS[face]);
      }
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  return { positions, normals, indices };
}

/** Triangles of one figure: two per visible face. */
export const FIGURE_TRIANGLES: number = FIGURE_BOXES.reduce((n, b) => n + b.faces.length * 2, 0);
/** One merged mesh, so one draw call, per figure. */
export const FIGURE_DRAW_CALLS = 1;
/** Height of a figure in metres. */
export const FIGURE_HEIGHT = HEAD_TOP;

/** Half extents of a figure's footprint on the floor (the union of its boxes: arms give the width, the head the depth). */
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
export const FRIEND_FIGURE_TRIANGLES_ALL: number = FIGURE_TRIANGLES * FRIEND_IDS.length;
export const FRIEND_FIGURE_DRAW_CALLS_ALL: number = FIGURE_DRAW_CALLS * FRIEND_IDS.length;

const TAU = Math.PI * 2;
/** Breathing: vertical scale swing of 1.2 % around 1, period about 3.9 s. */
export const BREATH_AMPLITUDE = 0.012;
export const BREATH_RATE = 1.6;
/** Shimmer: emissive intensity swing around the base, period about 5 s. */
export const SHIMMER_BASE = 0.6;
export const SHIMMER_AMPLITUDE = 0.12;
export const SHIMMER_RATE = 1.25;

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
