/**
 * Hidden box face culling (tasks 33.1 and 34.1). Pure data, no three.js.
 *
 * Floor-flush bottoms (33.1): the player camera is always above the floor, so the -Y face of a box that rests on the floor (its bottom at
 * y = 0) is never visible. Such box parts are flagged `openBottom`: the renderer builds them from a cached geometry without the -Y face
 * (10 triangles instead of 12) and the triangle accounting subtracts the two removed triangles. Nothing visible changes.
 *
 * Wall-flush faces (34.1): a face of a box that lies exactly on a wall plane (within 1 mm), inside the wall's extent and its y range, points
 * into that opaque wall. The player is confined inside the room, so the camera is always on the other side of the face plane (the GPU would
 * back-face cull it) and the wall covers it anyway. Such parts carry `culledFaces` (BoxGeometry face indices) and the renderer builds
 * them from a cached geometry without those faces (`culledBoxGeometry` in sharedResources.ts). Only faces within 1 mm of a wall are removed.
 */
import { ROOM } from '../layout/roomLayout'
import { PLAYER_RADIUS } from '../logic/constants'
import type { Aabb, Facing } from '../worldTypes'
import type { Part } from './modelDetail'

/** A box counts as floor-flush when its bottom is within this distance of y = 0 (1 mm). */
export const FLOOR_FLUSH_TOLERANCE = 0.001
/** Triangles removed by dropping the -Y face of a box (and, generally, any one face of a box). */
export const OPEN_BOTTOM_SAVED_TRIANGLES = 2
export const CULLED_FACE_SAVED_TRIANGLES = 2
/** A face counts as wall-flush when its plane is within this distance of the wall plane (1 mm). */
export const WALL_FLUSH_TOLERANCE = 0.001

/** BoxGeometry face indices: +x, -x, +y, -y, +z, -z. */
export const BOX_FACES = Object.freeze({ px: 0, nx: 1, py: 2, ny: 3, pz: 4, nz: 5 })

/** True for an unrotated (or only yaw-rotated) `box` part whose bottom face lies on the floor. */
export function isFloorFlushBox(p: Part): boolean {
  if (p.geo !== 'box') return false
  if (p.rot && (Math.abs(p.rot[0]) > 1e-9 || Math.abs(p.rot[2]) > 1e-9)) return false
  return Math.abs(p.pos[1] - p.scale[1] / 2) <= FLOOR_FLUSH_TOLERANCE
}

/** Flags every floor-flush box of `parts` as `openBottom`. Other parts are returned unchanged (same objects). */
export function cullFloorBottoms(parts: readonly Part[]): Part[] {
  return parts.map((p) => (isFloorFlushBox(p) && !p.openBottom ? { ...p, openBottom: true } : p))
}

/** Every removed face index of a part, sorted and without duplicates: the open bottom (-Y) plus the wall-flush faces. */
export function removedFaces(p: Part): readonly number[] {
  const set = new Set<number>([...(p.culledFaces ?? []), ...(p.hiddenFaces ?? [])])
  if (p.openBottom) set.add(BOX_FACES.ny)
  return [...set].sort((a, b) => a - b)
}

/** Key of a set of removed faces, for caches and draw-call groups ('' for none). */
export const removedFacesKey = (p: Part): string => removedFaces(p).join('.')

/** Axis-aligned world extent of an unrotated box part, or null for any other part (rotated, or not a box). */
function boxExtent(p: Part): { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number } | null {
  if (p.geo !== 'box') return null
  if (p.rot && (Math.abs(p.rot[0]) > 1e-9 || Math.abs(p.rot[1]) > 1e-9 || Math.abs(p.rot[2]) > 1e-9)) return null
  return {
    minX: p.pos[0] - p.scale[0] / 2,
    maxX: p.pos[0] + p.scale[0] / 2,
    minY: p.pos[1] - p.scale[1] / 2,
    maxY: p.pos[1] + p.scale[1] / 2,
    minZ: p.pos[2] - p.scale[2] / 2,
    maxZ: p.pos[2] + p.scale[2] / 2,
  }
}

/**
 * Face indices of a world-frame box part that lie flat against a wall (see the file header). `walls` are the wall Colliders, `height` the room
 * height. A face is wall-flush when its plane is within 1 mm of the room-facing plane of a wall, and the face (its extent along the wall and
 * its y range) lies inside that wall.
 */
export function wallFlushFaces(p: Part, walls: readonly Aabb[], height: number): number[] {
  const e = boxExtent(p)
  if (!e) return []
  const tol = WALL_FLUSH_TOLERANCE
  if (e.minY < -tol || e.maxY > height + tol) return []
  const out = new Set<number>()
  for (const w of walls) {
    const withinX = e.minX >= w.minX - tol && e.maxX <= w.maxX + tol
    const withinZ = e.minZ >= w.minZ - tol && e.maxZ <= w.maxZ + tol
    if (withinX && Math.abs(e.minZ - w.maxZ) <= tol) out.add(BOX_FACES.nz) // wall on the -z side, face looks into it
    if (withinX && Math.abs(e.maxZ - w.minZ) <= tol) out.add(BOX_FACES.pz) // wall on the +z side
    if (withinZ && Math.abs(e.minX - w.maxX) <= tol) out.add(BOX_FACES.nx)
    if (withinZ && Math.abs(e.maxX - w.minX) <= tol) out.add(BOX_FACES.px)
  }
  return [...out].sort((a, b) => a - b)
}

/** Flags the wall-flush faces of every world-frame box of `parts` as `culledFaces`. Other parts are returned unchanged (same objects). */
export function cullWallFlush(parts: readonly Part[], walls: readonly Aabb[], height: number): Part[] {
  return parts.map((p) => {
    const faces = wallFlushFaces(p, walls, height).filter((f) => !(p.culledFaces ?? []).includes(f))
    return faces.length ? { ...p, culledFaces: [...(p.culledFaces ?? []), ...faces].sort((a, b) => a - b) } : p
  })
}

/**
 * True when the back of a prop footprint (the side opposite its front, `facing` defaults to '+z') lies exactly on a wall plane (within 1 mm)
 * and inside that wall's extent. Parts built in the prop's local frame (front toward +z) then drop their local back (-z) face.
 */
export function backAgainstWall(box: Aabb, facing: Facing | undefined, walls: readonly Aabb[]): boolean {
  const tol = WALL_FLUSH_TOLERANCE
  return walls.some((w) => {
    const withinX = box.minX >= w.minX - tol && box.maxX <= w.maxX + tol
    const withinZ = box.minZ >= w.minZ - tol && box.maxZ <= w.maxZ + tol
    switch (facing ?? '+z') {
      case '+z':
        return withinX && Math.abs(box.minZ - w.maxZ) <= tol
      case '-z':
        return withinX && Math.abs(box.maxZ - w.minZ) <= tol
      case '+x':
        return withinZ && Math.abs(box.minX - w.maxX) <= tol
      case '-x':
        return withinZ && Math.abs(box.maxX - w.minX) <= tol
    }
  })
}

/**
 * Flags the local back (-Z) face of every unrotated local-frame box whose back lies at `backZ` (the prop's local minZ, within 1 mm). Used by
 * builders whose parts are in a prop-local frame (front toward +z) when `backAgainstWall` is true for the prop.
 */
export function cullLocalBack(parts: readonly Part[], backZ: number): Part[] {
  return parts.map((p) => {
    const e = boxExtent(p)
    if (!e || Math.abs(e.minZ - backZ) > WALL_FLUSH_TOLERANCE || (p.culledFaces ?? []).includes(BOX_FACES.nz)) return p
    return { ...p, culledFaces: [...(p.culledFaces ?? []), BOX_FACES.nz].sort((a, b) => a - b) }
  })
}

// ---------------------------------------------------------------------------------------------
// Back-facing faces (task 1.1 of rescued-friends)
// ---------------------------------------------------------------------------------------------

/**
 * Region of x/z positions the camera can ever take while walking: the room bounds shrunk by the player radius (the controller clamps the
 * player circle inside the bounds, and the camera sits on the player's x/z). The ending cinematic stays inside it as well.
 */
export interface CameraReach {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

export const cameraReach = (bounds: Aabb, radius: number): CameraReach => ({
  minX: bounds.minX + radius,
  maxX: bounds.maxX - radius,
  minZ: bounds.minZ + radius,
  maxZ: bounds.maxZ - radius,
})

/** The camera reach of the room (bounds x -5..9.3, z -4..4, minus the 0.21 m player radius). */
export const CAMERA_REACH: CameraReach = cameraReach(ROOM.bounds, PLAYER_RADIUS)

/** Placement of a prop-local frame in the world: footprint centre (x, z) and the group's Y rotation, a multiple of a quarter turn. */
export interface PartFrame {
  x: number
  z: number
  yaw: number
}

/** Local (x, z) outward normals of the BoxGeometry side faces +x, -x, +z, -z. Faces +y and -y are not handled here. */
const SIDE_FACE_NORMALS: Readonly<Record<number, readonly [number, number]>> = Object.freeze({ 0: [1, 0], 1: [-1, 0], 4: [0, 1], 5: [0, -1] })

/** World-frame outward normal and plane coordinate of a side face of an unrotated box part, or null for a rotated part or a top/bottom face. */
export function sideFaceInWorld(p: Part, face: number, frame?: PartFrame): { axis: 'x' | 'z'; sign: 1 | -1; plane: number } | null {
  const n = SIDE_FACE_NORMALS[face]
  if (!n || p.geo !== 'box') return null
  if (p.rot && (Math.abs(p.rot[0]) > 1e-9 || Math.abs(p.rot[1]) > 1e-9 || Math.abs(p.rot[2]) > 1e-9)) return null
  const c = Math.round(Math.cos(frame?.yaw ?? 0))
  const s = Math.round(Math.sin(frame?.yaw ?? 0))
  if (Math.abs(Math.cos(frame?.yaw ?? 0) - c) > 1e-6 || Math.abs(Math.sin(frame?.yaw ?? 0) - s) > 1e-6) return null // not a quarter turn
  // Local face centre, then Three's Y rotation (x' = x c + z s, z' = -x s + z c) and the frame position.
  const fx = p.pos[0] + n[0] * (p.scale[0] / 2)
  const fz = p.pos[2] + n[1] * (p.scale[2] / 2)
  const wx = fx * c + fz * s + (frame?.x ?? 0)
  const wz = -fx * s + fz * c + (frame?.z ?? 0)
  const nx = n[0] * c + n[1] * s
  const nz = -n[0] * s + n[1] * c
  return Math.abs(nx) > 0.5 ? { axis: 'x', sign: nx > 0 ? 1 : -1, plane: wx } : { axis: 'z', sign: nz > 0 ? 1 : -1, plane: wz }
}

/**
 * True when no camera position inside `reach` can see the front of the face: the camera is always on or behind the face plane, so the face is
 * back-facing (the GPU culls it; every material of a box part is single-sided) and it can never be seen, whatever lies in front of it.
 */
export function isBackFacing(p: Part, face: number, reach: CameraReach, frame?: PartFrame): boolean {
  const f = sideFaceInWorld(p, face, frame)
  if (!f) return false
  const eps = 1e-6
  if (f.axis === 'x') return f.sign > 0 ? f.plane >= reach.maxX - eps : f.plane <= reach.minX + eps
  return f.sign > 0 ? f.plane >= reach.maxZ - eps : f.plane <= reach.minZ + eps
}

/** Side-face indices (BoxGeometry order) of a box part that no camera can see, not counting faces that are already removed. */
export function backFacingFaces(p: Part, reach: CameraReach, frame?: PartFrame): number[] {
  const have = new Set(removedFaces(p))
  return [0, 1, 4, 5].filter((f) => !have.has(f) && isBackFacing(p, f, reach, frame))
}

// ---------------------------------------------------------------------------------------------
// Undersides and enclosed faces (task 1.1 of friend-art-upgrade)
// ---------------------------------------------------------------------------------------------

/**
 * Lowest height the camera ever has. While walking the eye is EYE_HEIGHT (1.6 m) plus a jump of 0 to 0.28 m, so never below 1.6 m. The ending
 * cinematic (EndingCinematic.tsx) eases the camera from there toward y = 1.25 and never goes lower. A test reads both sources, so this constant
 * cannot drift from them. There is no crouch.
 */
export const CAMERA_MIN_Y = 1.25

/**
 * Materials that are opaque (not transparent, not additive, opacity 1) and single-sided, so a box of one of them hides everything inside it from
 * a camera outside. A test checks each entry against the real `materials`. Only boxes of these materials count as occluders of an enclosed face.
 */
export const OPAQUE_OCCLUDER_MATERIALS: ReadonlySet<string> = new Set([
  'crtCasing',
  'casingDark',
  'bezel',
  'metal',
  'wood',
  'woodDark',
  'vcrDeck',
  'tapeBlack',
  'armchairBody',
  'armchairCushion',
  'couchBody',
  'couchCushion',
])

const isAxisBox = (p: Part): boolean => p.geo === 'box' && !(p.rot && p.rot.some((a) => Math.abs(a) > 1e-9))

/** True for the -Y face of an unrotated box whose bottom plane is at or below the lowest camera height: the camera is always above it, so it is back-facing. */
export function isUndersideHidden(p: Part, face: number): boolean {
  return face === BOX_FACES.ny && isAxisBox(p) && p.pos[1] - p.scale[1] / 2 <= CAMERA_MIN_Y + 1e-9
}

/** True when the face of `p`, pushed 0.1 mm along its outward normal, lies completely inside the closed box `q` (both unrotated boxes in one frame). */
export function isFaceInsideBox(p: Part, face: number, q: Part, depth = 1e-4): boolean {
  if (!isAxisBox(p) || !isAxisBox(q)) return false
  const e = 1e-9
  const axis = face >> 1
  const out = face % 2 === 0 ? 1 : -1
  for (let a = 0; a < 3; a++) {
    // On its own axis the face is a single plane (pushed out by `depth`); on the two other axes it spans the whole part.
    let lo = p.pos[a] - p.scale[a] / 2
    let hi = p.pos[a] + p.scale[a] / 2
    if (a === axis) lo = hi = out > 0 ? hi + depth : lo - depth
    if (lo < q.pos[a] - q.scale[a] / 2 - e || hi > q.pos[a] + q.scale[a] / 2 + e) return false
  }
  return true
}

/** Face indices (0 to 5) of the box `p` that lie completely inside one opaque box of `others` (a different part). */
export function enclosedFaces(p: Part, others: readonly Part[]): number[] {
  if (!isAxisBox(p)) return []
  const occluders = others.filter((q) => q !== p && isAxisBox(q) && OPAQUE_OCCLUDER_MATERIALS.has(q.mat))
  return [0, 1, 2, 3, 4, 5].filter((f) => occluders.some((q) => isFaceInsideBox(p, f, q)))
}

/** Faces of `p` that no camera can see, other than the side faces handled by `backFacingFaces`: undersides above the floor and enclosed faces. Not counting removed faces. */
export function invisibleFaces(p: Part, others: readonly Part[], undersidesOnly = false): number[] {
  const have = new Set(removedFaces(p))
  // `undersidesOnly` skips the enclosed faces: for tall occluders (shelf panels) the camera could stand inside the box if colliders were ignored,
  // and from inside a box its own faces are back-facing, so the proof by enclosure would not hold without the colliders.
  const enclosed = new Set(undersidesOnly ? [] : enclosedFaces(p, others))
  return [0, 1, 2, 3, 4, 5].filter((f) => !have.has(f) && (isUndersideHidden(p, f) || enclosed.has(f)))
}

/**
 * Removes the undersides (at or below `CAMERA_MIN_Y`) and the faces enclosed in another opaque box of `parts`, without splitting any draw-call
 * group: like `cullBackFacing`, a face is removed only when it is removable on every part of the group (`keyOf`), so every part of the group ends
 * up with the same removed set.
 */
export function cullInvisibleFaces(parts: readonly Part[], keyOf: (p: Part) => string, undersidesOnly = false): Part[] {
  const byKey = new Map<string, number[]>()
  parts.forEach((p, i) => {
    const key = keyOf(p)
    byKey.set(key, [...(byKey.get(key) ?? []), i])
  })
  const extra = new Map<number, number[]>()
  for (const idx of byKey.values()) {
    let common: number[] | null = null
    for (const i of idx) {
      const own = invisibleFaces(parts[i], parts, undersidesOnly)
      common = common === null ? own : common.filter((f) => own.includes(f))
    }
    if (common && common.length) for (const i of idx) extra.set(i, common)
  }
  return parts.map((p, i) => {
    const add = extra.get(i)
    return add ? { ...p, hiddenFaces: [...new Set([...(p.hiddenFaces ?? []), ...add])].sort((a, b) => a - b) } : p
  })
}

/**
 * Removes the back-facing side faces of `parts` without splitting any draw-call group. `keyOf` is the draw-call group key of a part (partGroupKey):
 * the parts that share a key currently share a mesh, so a face is removed only when it is back-facing on every part of that key. Every part of the
 * key then gets the same removed set and the group count stays the same (it can only drop, if two keys become equal).
 */
export function cullBackFacing(parts: readonly Part[], reach: CameraReach, keyOf: (p: Part) => string, frame?: PartFrame): Part[] {
  const byKey = new Map<string, number[]>()
  parts.forEach((p, i) => {
    const key = keyOf(p)
    byKey.set(key, [...(byKey.get(key) ?? []), i])
  })
  const extra = new Map<number, number[]>()
  for (const idx of byKey.values()) {
    let common: number[] | null = null
    for (const i of idx) {
      const own = backFacingFaces(parts[i], reach, frame)
      common = common === null ? own : common.filter((f) => own.includes(f))
    }
    if (common && common.length) for (const i of idx) extra.set(i, common)
  }
  return parts.map((p, i) => {
    const add = extra.get(i)
    return add ? { ...p, hiddenFaces: [...new Set([...(p.hiddenFaces ?? []), ...add])].sort((a, b) => a - b) } : p
  })
}
