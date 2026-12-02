/**
 * Pure part declarations for the procedural 1990s models (task 13.6). Every object is a list of
 * primitive Parts (box, plane, cylinder, low-segment cylinder, low-segment sphere) derived only
 * from layout footprints and heights. Nothing here imports three.js at runtime, so the triangle
 * estimate, draw-call estimate and layout checks run in plain node tests.
 *
 * Layout stays the single source of truth: parts decorate footprints and anchors from
 * `roomLayout.ts`. They never create or change Colliders.
 */
import { SECRET_BOX_ID } from '../../core/contracts'
import { ROOM } from '../layout/roomLayout'
import { FRIEND_FIGURE_DRAW_CALLS_ALL, FRIEND_FIGURE_TRIANGLES_ALL } from '../layout/friends'
import { BEACON_DRAW_CALLS, BEACON_TRIANGLES } from './tapeBeacon'
import type { Aabb, ArcadeGameKind } from '../worldTypes'
import { facingFrame } from './assetPlacement'
import {
  BOX_FACE_FRONT,
  CABINET_CARD_M,
  CABINET_DETAIL_REGIONS,
  CABINET_PLAIN_V,
  DESK_DETAIL_ASPECT,
  DESK_DETAIL_TILE_M,
  FOR_J_LABEL_REGIONS,
  TEXTURE_IDS,
  VCR_TILE_ASPECT,
  detailUvRect,
  totalTextureMemoryBytes,
  type UvRect,
} from './proceduralTextures'
import {
  CAMERA_REACH,
  CULLED_FACE_SAVED_TRIANGLES,
  OPEN_BOTTOM_SAVED_TRIANGLES,
  backAgainstWall,
  cullBackFacing,
  cullFloorBottoms,
  cullInvisibleFaces,
  cullLocalBack,
  cullWallFlush,
  removedFacesKey,
  type PartFrame,
} from './floorCull'
import { SHELF_IDS, shelfContents, shelfFrameParts } from './shelfModel'
import type { geometries, materials } from './sharedResources'

export type GeometryKey = keyof typeof geometries
export type MaterialKey = keyof typeof materials
export type Vec3 = readonly [number, number, number]

export interface Part {
  geo: GeometryKey
  mat: MaterialKey
  pos: Vec3
  scale: Vec3
  /** Euler XYZ radians. */
  rot?: Vec3
  /**
   * Wood board with metric UVs (task 19.2): `scale` is the real size, rendered from a cached real-size
   * box geometry (mesh scale 1) so the grain tiles per metre. Boards of equal size share one draw call.
   */
  metric?: boolean
  /**
   * Upholstery box with metric UVs (task 21.1): like `metric`, but without the grain alignment, and the
   * texture repeats once per FABRIC_METRES_PER_REPEAT metres. Real-size geometry, mesh scale 1.
   */
  metricFabric?: boolean
  /**
   * Metric UVs with an explicit tile size (task 21.2): real-size box, mesh scale 1, and the texture repeats
   * once per `metricRepeat` metres (plain, not grain-aligned). Used by the CRT casing, whose tile is one
   * front-face width.
   */
  metricRepeat?: number
  /**
   * Tile height over tile width for a non-square texture used with metricRepeat (task 22.1): the vcrDeck is
   * 256 x 128, so its aspect is 0.5 and a px covers the same metres in both axes. Default 1.
   */
  metricAspect?: number
  /**
   * UV origin shift in metres (task 22.2), added to the in-plane face coordinates (a, b) before dividing by the repeat. Lets a part show a chosen
   * region of a shared tile: a drawer of the filing-cabinet front. Needs metricRepeat.
   */
  metricOffset?: readonly [number, number]
  /**
   * With metricOffset (task 22.2): v range of a plain-steel stripe of the tile. Every face except +-z then shows only that stripe, so
   * the sides, top and thin strips of a cabinet never show cards or seams. Used by the filing cabinets.
   */
  metricPlainV?: readonly [number, number]
  /**
   * Atlas window (task 27.1): real-size box (mesh scale 1) whose `faces` (BoxGeometry face indices, +z = 4) show the UV rectangle
   * `rect` of cabinetAndManualDetail and whose other faces show the flat `plain` rectangle. Zero extra triangles.
   */
  atlas?: { rect: UvRect; faces: readonly number[]; plain: UvRect }
  /**
   * Desk lamp role (task 23.1): `bulb` core, `inner` shade face, `sprite` (a camera-facing glow plane, drawn by Props.tsx
   * with a billboard) or the desk light `pool`. Sprite and pool use a never-drawn material while the lamp is off.
   */
  lampRole?: 'bulb' | 'inner' | 'sprite' | 'pool' | 'cone' | 'shade' | 'liner'
  /**
   * Desk cassette (task 31.2): real-size box (mesh scale 1) from `cassetteBoxGeometry`: the top face shows the vhsShell label strip and reel
   * window, the +z face the spine label sticker, every other face the ribbed stripe. Zero extra triangles.
   */
  cassette?: boolean
  /**
   * Floor-flush box (task 33.1): the bottom face rests on the floor and is never visible, so the renderer uses a cached geometry
   * without the -Y face (10 triangles instead of 12). Only set by `cullFloorBottoms` on a `box` part whose bottom is at y = 0.
   */
  openBottom?: boolean
  /**
   * Record player group (task 33.1): `platter` parts (platter, label, spindle) spin about the spindle axis, `tonearm` parts pivot
   * as one arm pose, `static` parts never move. Lets Props.tsx and task 33.3 address each group separately.
   */
  turntableGroup?: 'static' | 'platter' | 'tonearm'
  /**
   * Wall-flush box (task 34.1): BoxGeometry face indices (+x 0, -x 1, +y 2, -y 3, +z 4, -z 5) that lie exactly on a wall plane (within 1 mm) and
   * point into the wall, so they are never visible. The renderer uses a cached geometry without them (2 triangles less per face).
   */
  culledFaces?: readonly number[]
  /**
   * Back-facing box faces (task 1.1 of rescued-friends): BoxGeometry face indices of side faces whose outward normal points away from every
   * position the camera can take (`CAMERA_REACH`), so the GPU never draws them. Unlike `culledFaces` they need not lie on a wall plane.
   * Set only by `cullBackFacing`; the renderer builds the same cached geometry without them as for `culledFaces`.
   */
  hiddenFaces?: readonly number[]
  /** Hi-Fi table role (task 34.1): lets Props.tsx skip the additive glow disc when the glow texture is missing and tests find each piece. */
  hifiRole?: HifiRole
  /** FOR J. evidence case role (visual-camera-polish 3.1 part B): lets Props.tsx animate the glow and tests find each piece. */
  forJRole?: ForJRole
  /**
   * Per-instance colour (task 35.1): a hex colour multiplied with the (white) material of an instanced part. Parts of one group share a single
   * InstancedMesh and each instance gets its own colour (`setColorAt`), so a rack of LP sleeves is one draw call. Deterministic data, no randomness at render time.
   */
  colour?: string
}

/** Roles of the FOR J. evidence case parts: body, lid seam, lid, four corner straps, clasp plate and latch, the label and its glow rim. */
export type ForJRole = 'body' | 'seam' | 'lid' | 'strap' | 'clasp' | 'latch' | 'label' | 'glow'

/** Roles of the Hi-Fi console parts (tasks 34.1 and 35.1), so Props.tsx can skip glow discs without a glow texture and tests can find each piece. */
export type HifiRole =
  | 'crate'
  | 'sleeve'
  | 'stand'
  | 'jacket'
  | 'led'
  | 'glow'
  | 'frame'
  | 'cover'
  | 'cassette'
  | 'lamp'
  | 'lampGlow'
  | 'rack'
  | 'rackSleeve'
  | 'stack'
  | 'receiver'
  | 'receiverDial'
  | 'receiverDisplay'
  | 'record'
  | 'recordLabel'

/** True when the part is rendered from a cached real-size geometry (mesh scale 1). */
export const isRealSizePart = (p: Part): boolean => Boolean(p.metric || p.metricFabric || p.metricRepeat || p.atlas || p.cassette)

/** Draw-call group of a part: geometry + material, plus the board size and the UV mapping for metric parts. */
export function partGroupKey(p: Part): string {
  const ob = (p.openBottom ? '|open' : '') + ((p.culledFaces && p.culledFaces.length) || (p.hiddenFaces && p.hiddenFaces.length) ? `|cf${removedFacesKey(p)}` : '') + (p.colour ? '|ic' : '')
  if (!isRealSizePart(p)) return `${p.geo}|${p.mat}${ob}`
  const size = p.scale.map((v) => Math.round(v * 1e4)).join(',')
  const aspect = p.metricAspect && p.metricAspect !== 1 ? `|a${p.metricAspect}` : ''
  const offset = p.metricOffset ? `|o${p.metricOffset.map((v) => Math.round(v * 1e4)).join(',')}` : ''
  const atlas = p.atlas ? `|w${p.atlas.rect.u0.toFixed(5)},${p.atlas.rect.v0.toFixed(5)}|f${p.atlas.faces.join('.')}` : ''
  return `${p.geo}|${p.mat}|${size}${aspect}${offset}${atlas}${p.cassette ? '|cassette' : ''}${ob}`
}

/**
 * Box whose +z (front) face shows `region` of cabinetAndManualDetail and whose other faces show the flat `plain` stripe (task 27.1).
 * The cabinet parts are built in a local frame whose front is +z, so +z is the player-facing face after the Faced group rotates it.
 */
const atlasFront = (mat: MaterialKey, pos: Vec3, scale: Vec3, region: 'door' | 'lip' | 'kick', plain: 'plainSteel' | 'plainDark'): Part => ({
  ...bx(mat, pos, scale),
  atlas: { rect: detailUvRect(CABINET_DETAIL_REGIONS[region]), faces: [BOX_FACE_FRONT], plain: detailUvRect(CABINET_DETAIL_REGIONS[plain]) },
})

/** Triangles per shared unit geometry. A test checks these against the real three.js geometries. */
export const GEOMETRY_TRIANGLES: Readonly<Record<GeometryKey, number>> = {
  box: 12,
  plane: 2,
  cylinder: 48, // 12 radial segments: 24 side + 24 caps
  cylinderLow: 32, // 8 radial segments: 16 side + 16 caps
  sphere: 80, // 8 x 6 segments
  cone: 24, // open truncated cone, 12 radial segments, no caps
  collar: 8, // open square tube (4 radial segments, no caps): the banker's lamp brass end caps (25.1)
  disc: 24, // 24-segment circle: lamp halo, desk pool and the table lamp's inner glow (30.1)
  lampCone: 48, // open truncated cone, 24 radial segments, no caps: the volumetric lamp light (30.1)
  platter: 96, // 24 radial segments: 48 side + 48 caps (the 12-inch record player platter, 33.1)
}

export const SCENE_TRIANGLE_BUDGET = 20000
export const MAX_LIGHTS = 4

const HALF_PI = Math.PI / 2

const part = (geo: GeometryKey, mat: MaterialKey, pos: Vec3, scale: Vec3, rot?: Vec3): Part =>
  rot ? { geo, mat, pos, scale, rot } : { geo, mat, pos, scale }
const bx = (mat: MaterialKey, pos: Vec3, scale: Vec3, rot?: Vec3) => part('box', mat, pos, scale, rot)
/**
 * VHS cassette box (task 22.1): real-size box on a vhsShell-mapped material (tapeBlack or tapeBlue). One texture tile spans the
 * cassette length (x), so the reels window, label and flap sit on the top face undistorted and the ribs on the sides.
 */
const tape = (mat: 'tapeBlack' | 'tapeBlue', pos: Vec3, scale: Vec3, rot?: Vec3): Part => ({ ...bx(mat, pos, scale, rot), metricRepeat: scale[0] })
/**
 * Loose desk cassette (task 31.2): a tapeBlack tape whose faces show chosen vhsShell windows (see `cassetteBoxGeometry`). The unused
 * `metricRepeat` keeps the older "one tile per cassette length" assertions valid; the cassette geometry takes precedence.
 */
const deskTape = (pos: Vec3, scale: Vec3, rot?: Vec3): Part => ({ ...tape('tapeBlack', pos, scale, rot), cassette: true })
/** Unrotated wood board with metric UVs (long boards: grain tiles instead of stretching). */
const wd = (mat: 'wood' | 'woodDark', pos: Vec3, scale: Vec3): Part => ({ geo: 'box', mat, pos, scale, metric: true })

function offset(parts: readonly Part[], o: Vec3): Part[] {
  return parts.map((p) => ({ ...p, pos: [p.pos[0] + o[0], p.pos[1] + o[1], p.pos[2] + o[2]] as const }))
}

/** Rotates local parts about the X axis through `pivot` (children must not carry their own rotation). */
function tiltX(parts: readonly Part[], pivot: Vec3, angle: number): Part[] {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  return parts.map((p) => {
    if (p.rot) throw new Error('tiltX children must not rotate')
    const [x, y, z] = p.pos
    return {
      ...p,
      pos: [pivot[0] + x, pivot[1] + y * c - z * s, pivot[2] + y * s + z * c] as const,
      rot: [angle, 0, 0] as const,
    }
  })
}

const centre = (b: Aabb) => ({ cx: (b.minX + b.maxX) / 2, cz: (b.minZ + b.maxZ) / 2, w: b.maxX - b.minX, d: b.maxZ - b.minZ })

// ---------------------------------------------------------------------------------------------
// Media console island: CRT, VCR, tapes and reference monitor (station "crt-vhs"; front faces +z at box.maxZ)
// ---------------------------------------------------------------------------------------------

/** Top of the media console, and the Y where the television casing starts. */
export const CONSOLE_TOP = 0.7
export const CRT_Y0 = CONSOLE_TOP

/** Television footprint on the console: width, x offset from the console centre, and recess from the front face. */
const CRT_W = 0.9
const CRT_DX = 0
const CRT_RECESS = 0.05

/** World (or local) placement of the television in the frame of `box`: centre x and the z of its front face. */
function crtFrame(box: Aabb) {
  const { cx } = centre(box)
  return { cx: cx + CRT_DX, front: box.maxZ - CRT_RECESS, w: CRT_W }
}

/** Fixed emissive CRT screen rectangle. Effects.tsx crtScreenPlacement() adds only a small z nudge. */
export function crtScreenRect(box: Aabb, height: number) {
  const f = crtFrame(box)
  const h = height - CRT_Y0
  return {
    position: [f.cx - 0.05, CRT_Y0 + h / 2, f.front + 0.005] as const,
    scale: [f.w * 0.6, h * 0.7, 1] as const,
  }
}

/** Television shell: real-size box on the crtCasing material, one texture tile per shell width. */
const crtShell = (pos: Vec3, scale: Vec3): Part => ({ ...bx('crtCasing', pos, scale), metricRepeat: scale[0] })

/** `box` is the console footprint; the television sits on top of it, centred on the console. */
export function crtTelevisionParts(box: Aabb, height: number): Part[] {
  const f = crtFrame(box)
  const w = f.w
  const h = height - CRT_Y0
  const cy = CRT_Y0 + h / 2
  const top = CRT_Y0 + h
  const sx = -0.05
  const sw = w * 0.6
  const sh = h * 0.7
  const t = 0.05
  const local: Part[] = [
    // Stepped casing: front shell, narrower middle shell, tapered tube. The two shells use the crtCasing
    // material with metric UVs; one texture tile spans the shell width, so the front face (aspect about
    // 1.41:1) shows the lower 71% of the tile (canvas y 74..256) undistorted.
    crtShell([0, cy, -0.07], [w * 0.94, h, 0.14]),
    crtShell([0, cy, -0.21], [w * 0.84, h * 0.9, 0.14]),
    bx('casingDark', [0, cy - 0.02, -0.38], [w * 0.6, h * 0.66, 0.2]),
    // Raised bezel frame around the screen, so the screen reads as recessed.
    bx('bezel', [sx, cy + sh / 2 + t / 2, 0.015], [sw + 2 * t, t, 0.03]),
    bx('bezel', [sx, cy - sh / 2 - t / 2, 0.015], [sw + 2 * t, t, 0.03]),
    bx('bezel', [sx - sw / 2 - t / 2, cy, 0.015], [t, sh, 0.03]),
    bx('bezel', [sx + sw / 2 + t / 2, cy, 0.015], [t, sh, 0.03]),
    // Fixed emissive screen on the shared crtScreen material (tinted only by Memory_Shift).
    part('plane', 'crtScreen', [sx, cy, 0.005], [sw, sh, 1]),
    // Two knobs, speaker slits, power LED and badge on the right strip.
    part('cylinderLow', 'metal', [0.385, cy + 0.15, 0.012], [0.06, 0.025, 0.06], [HALF_PI, 0, 0]),
    part('cylinderLow', 'metal', [0.385, cy + 0.05, 0.012], [0.06, 0.025, 0.06], [HALF_PI, 0, 0]),
    bx('grille', [0.385, cy - 0.15, 0.003], [0.1, 0.14, 0.006]),
    part('cylinderLow', 'led', [0.4, cy - 0.26, 0.006], [0.02, 0.012, 0.02], [HALF_PI, 0, 0]),
    bx('metal', [sx, cy - 0.28, 0.003], [0.1, 0.014, 0.006]),
    // Antenna stubs.
    part('cylinderLow', 'metal', [0, top + 0.015, -0.3], [0.08, 0.03, 0.08]),
    part('cylinderLow', 'metal', [0.07, top + 0.173, -0.3], [0.012, 0.32, 0.012], [0, 0, -0.45]),
    part('cylinderLow', 'metal', [-0.07, top + 0.173, -0.3], [0.012, 0.32, 0.012], [0, 0, 0.45]),
  ]
  // Task 1.1 (friend-art-upgrade): undersides (all at or below 1.25 m, the lowest camera height) and faces buried in the shells or bezel are never seen.
  return cullInvisibleFaces(offset(local, [f.cx, 0, f.front]), partGroupKey)
}

/** Inner geometry of the console shared by the body, the VCR bay and the tape stacks. */
const CONSOLE_PANEL = 0.04
const SHELF_Y = 0.3
const BAY_RIGHT_DX = 0.25 // x of the divider between the VCR bay and the cabinet, from the console centre

/**
 * Wide 1990s wooden media console: plinth, end panels, top slab, back, a divider that closes a VCR bay on
 * the left (lower shelf at 0.3 m) and a two-door cabinet on the right. Front faces +Z at box.maxZ.
 */
export function mediaConsoleParts(box: Aabb): Part[] {
  const { cx, cz, w, d } = centre(box)
  const f = box.maxZ
  const bodyH = CONSOLE_TOP - 0.02
  const doorW = (w / 2 - BAY_RIGHT_DX - CONSOLE_PANEL) / 2 - 0.01
  const doorX = cx + BAY_RIGHT_DX + CONSOLE_PANEL / 2 + 0.005 + doorW / 2
  // Task 1.1 (friend-art-upgrade): every panel of the console is at or below 0.7 m, so all their undersides are hidden (the plinth bottom is floor-flush).
  return cullInvisibleFaces(cullFloorBottoms([
    bx('woodDark', [cx, 0.04, cz], [w - 0.04, 0.08, d - 0.04]),
    bx('wood', [box.minX + CONSOLE_PANEL / 2, 0.38, cz], [CONSOLE_PANEL, 0.6, d]),
    bx('wood', [box.maxX - CONSOLE_PANEL / 2, 0.38, cz], [CONSOLE_PANEL, 0.6, d]),
    bx('woodDark', [cx, 0.38, box.minZ + 0.01], [w - 0.08, 0.6, 0.02]),
    wd('wood', [cx, bodyH, cz], [w + 0.06, 0.04, d + 0.04]),
    bx('wood', [cx + BAY_RIGHT_DX, 0.38, cz], [CONSOLE_PANEL, 0.6, d - 0.04]),
    // Lower shelf of the VCR bay and the dark bay interior behind it.
    bx('wood', [cx + (BAY_RIGHT_DX - w / 2) / 2, SHELF_Y, cz], [BAY_RIGHT_DX + w / 2 - 2 * CONSOLE_PANEL, 0.03, d - 0.04]),
    // Two cabinet doors with handles.
    bx('woodDark', [doorX, 0.36, f + 0.004], [doorW, 0.56, 0.012]),
    bx('woodDark', [doorX + doorW + 0.02, 0.36, f + 0.004], [doorW, 0.56, 0.012]),
    bx('metal', [doorX + doorW / 2 - 0.04, 0.4, f + 0.016], [0.015, 0.1, 0.015]),
    bx('metal', [doorX + doorW / 2 + 0.06, 0.4, f + 0.016], [0.015, 0.1, 0.015]),
  ]), partGroupKey)
}

/** VCR on the console's lower shelf: front slot, partly inserted cassette, buttons, display strip, LED. */
export function vcrDeckParts(box: Aabb): Part[] {
  const { cx, cz, w, d } = centre(box)
  const vw = 0.62
  const vcx = cx + (BAY_RIGHT_DX - w / 2) / 2 - 0.08
  const front = cz + d / 2 - 0.06
  const y = SHELF_Y + 0.015 + 0.05
  const zf = front + 0.003
  // Task 1.1 (friend-art-upgrade): the VCR stands at 0.3 to 0.4 m, so every underside is hidden; the rear faces of the cassette and the buttons lie inside the housing.
  return cullInvisibleFaces([
    // Housing on the vcrDeck material: one tile is the VCR width (0.62 m) by half that (the texture is 2:1), so the front
    // face (0.1 m tall) shows the bottom 41 rows with the button labels and the HI-FI STEREO marking undistorted.
    { ...bx('vcrDeck', [vcx, y, front - 0.19], [vw, 0.1, 0.38]), metricRepeat: vw, metricAspect: VCR_TILE_ASPECT },
    bx('bezel', [vcx - 0.12, y + 0.005, zf], [0.28, 0.04, 0.006]),
    tape('tapeBlack', [vcx - 0.12, y + 0.005, front - 0.045], [0.19, 0.026, 0.104]),
    // Task 1.1 (rescued-friends): the label sticker of the inserted cassette (0.1 x 0.002 x 0.03 m, 0.005 m behind the VCR front) lay entirely inside the
    // opaque VCR housing box, so it is gone: nothing of it was ever visible.
    ...[0, 1, 2, 3].map((i) => bx('metal', [vcx + 0.08 + i * 0.045, y - 0.015, zf + 0.002], [0.035, 0.02, 0.01])),
    // Metallic tape slot: a top rail, a bottom rail and a thin flap in front of the dark slot opening.
    bx('tapeSlotMetal', [vcx - 0.12, y + 0.0275, zf + 0.003], [0.3, 0.006, 0.008]),
    bx('tapeSlotMetal', [vcx - 0.12, y - 0.0175, zf + 0.003], [0.3, 0.006, 0.008]),
    bx('tapeSlotMetal', [vcx - 0.12, y + 0.0215, zf + 0.0035], [0.26, 0.007, 0.004]),
    // Timecode window: dark recess with the glowing green readout plane (00:19:96) in front of it.
    bx('bezel', [vcx + 0.22, y + 0.02, zf + 0.002], [0.09, 0.03, 0.008]),
    part('plane', 'timecode', [vcx + 0.22, y + 0.02, zf + 0.0066], [0.08, 0.02, 1]),
    part('cylinderLow', 'led', [vcx + 0.26, y - 0.015, zf + 0.002], [0.015, 0.01, 0.015], [HALF_PI, 0, 0]),
  ], partGroupKey)
}

/** Stacked VHS tapes: one stack on the console top, one on the VCR shelf next to the VCR. */
export function consoleTapeParts(box: Aabb): Part[] {
  const { cx, cz, d } = centre(box)
  const parts: Part[] = []
  const stack = (x: number, z: number, y0: number, n: number, rotY: number) => {
    for (let i = 0; i < n; i++) {
      parts.push(tape(i % 2 ? 'tapeBlue' : 'tapeBlack', [x, y0 + 0.015 + i * 0.03, z], [0.19, 0.03, 0.1], [0, rotY * (i % 2 ? -1 : 1), 0]))
    }
    parts.push(bx('tapeLabel', [x, y0 + 0.03 * n + 0.001, z], [0.1, 0.002, 0.06]))
  }
  stack(cx - 0.66, cz + d / 2 - 0.2, CONSOLE_TOP, 4, 0.12)
  stack(cx + BAY_RIGHT_DX - 0.17, cz + d / 2 - 0.2, SHELF_Y + 0.015, 3, 0.1)
  return parts
}

/** Small secondary reference monitor on the right end of the console top. Own dim screen, not the shared crtScreen. */
export function referenceMonitorParts(box: Aabb): Part[] {
  const { cx, cz, w, d } = centre(box)
  const mx = cx + w / 2 - 0.2
  const mw = 0.34
  const mh = 0.28
  const y0 = CONSOLE_TOP
  const front = cz + d / 2 - 0.12
  // Task 1.1 (friend-art-upgrade): the monitor spans 0.7 to 0.98 m, so its undersides are hidden, and the rear faces of the inner tube and bezel lie inside the housing.
  return cullInvisibleFaces([
    // Housing on the dark molded crtCasing material (same look as the main television); one tile spans the monitor width.
    { ...bx('crtCasing', [mx, y0 + mh / 2, front - 0.1], [mw, mh, 0.2]), metricRepeat: mw },
    bx('casingDark', [mx, y0 + mh / 2 + 0.01, front - 0.26], [mw * 0.6, mh * 0.7, 0.14]),
    bx('bezel', [mx, y0 + mh / 2, front + 0.002], [mw * 0.86, mh * 0.82, 0.006]),
    part('plane', 'smpteScreen', [mx, y0 + mh / 2, front + 0.006], [mw * 0.74, mh * 0.66, 1]),
    part('cylinderLow', 'led', [mx + mw * 0.38, y0 + 0.03, front + 0.003], [0.015, 0.01, 0.015], [HALF_PI, 0, 0]),
  ], partGroupKey)
}

/** Corner-cutting smoothing (one Chaikin pass): keeps the end points and never leaves the control polygon. */
function smoothPath(pts: readonly Vec3[]): Vec3[] {
  const out: Vec3[] = [pts[0]]
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    out.push(
      [0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1], 0.75 * a[2] + 0.25 * b[2]],
      [0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1], 0.25 * a[2] + 0.75 * b[2]],
    )
  }
  out.push(pts[pts.length - 1])
  return out
}

/**
 * One round cable as low-segment cylinders (8 sides) along a smoothed path. A cylinder's axis is Y; Euler XYZ
 * (Rx * Ry * Rz) first tilts it by gamma about Z, then turns it by beta about Y so the axis follows the segment.
 * Each cylinder is a little longer than its segment so bends leave no gaps.
 */
export function cablePathParts(path: readonly Vec3[], mat: MaterialKey, thick: number, smooth = true): Part[] {
  const pts = smooth ? smoothPath(path) : path
  const parts: Part[] = []
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const dz = b[2] - a[2]
    const len = Math.hypot(dx, dy, dz)
    if (len < 1e-6) continue
    const s = Math.hypot(dx, dz) / len
    const gamma = Math.acos(Math.max(-1, Math.min(1, dy / len)))
    const beta = s < 1e-9 ? 0 : Math.atan2(dz / len, -dx / len)
    parts.push(part('cylinderLow', mat, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], [thick, len + thick * 0.5, thick], [0, beta, gamma]))
  }
  return parts
}

/**
 * Coaxial and power cables of the media console (task 19.2): a black VCR to TV coax, a grey TV to reference
 * monitor coax along the console top, a red power cable from the monitor and a black TV power cable. The
 * three that leave the top run over the back edge of the slab and down the back panel, a few centimetres
 * behind it. All stay within 5 cm of the console footprint. Shapes derive from the footprint only.
 * Task 33.1 triangle reclaim: the grey monitor coax along the console top stays smoothed (seen from the front), while the three cables
 * that drop behind the back panel are drawn along their raw control points (4 segments each instead of 9), which saves 15 segments
 * (480 triangles) without touching any other detail.
 */
export function consoleCableParts(box: Aabb): Part[] {
  const { cx } = centre(box)
  const z0 = box.minZ
  const p = (dx: number, y: number, dz: number): Vec3 => [cx + dx, y, z0 + dz]
  return [
    ...cablePathParts([p(-0.15, 0.76, 0.075), p(-0.5, 0.725, 0), p(-0.5, 0.69, -0.03), p(-0.5, 0.2, -0.025), p(-0.45, 0.06, -0.02)], 'cableBlack', 0.018, false),
    ...cablePathParts([p(0.15, 0.77, 0.075), p(0.28, 0.73, 0.1), p(0.45, 0.728, 0.13), p(0.6, 0.77, 0.152)], 'cableGrey', 0.016),
    ...cablePathParts([p(0.77, 0.82, 0.152), p(0.82, 0.725, 0.04), p(0.82, 0.69, -0.03), p(0.82, 0.3, -0.03), p(0.7, 0.04, -0.02)], 'cableRed', 0.018, false),
    ...cablePathParts([p(0, 0.74, 0.075), p(0.05, 0.72, 0), p(0.05, 0.69, -0.03), p(0.05, 0.3, -0.03), p(0.3, 0.04, -0.02)], 'cableBlack', 0.018, false),
  ]
}

export const FILING_DRAWERS = 4

/**
 * Metal filing cabinet, front on +Z (task 18.3): plinth, body, an overhanging top lip, and four drawers.
 * Each drawer face sits behind a raised four-strip frame (so it reads as recessed), with a dark gap
 * outline, a round-bar pull on two posts, a bright label slot and a paper label with an ink line.
 * `variant` 1 uses a warmer grey, so two cabinets side by side do not look identical.
 */
export function filingCabinetParts(box: Aabb, height: number, variant = 0, wallBack = false, frame?: PartFrame): Part[] {
  const { cx, cz, w, d } = centre(box)
  const f = box.maxZ
  const body: MaterialKey = variant === 0 ? 'filingGrey' : 'filingGreyB'
  const face: MaterialKey = variant === 0 ? 'filingDark' : 'filingDarkB'
  const base = 0.06
  const lip = 0.03
  const bodyH = height - lip - base
  // metalCabinet mapping (task 22.2): one tile spans the cabinet body front, so repeat = body width and the aspect makes the tile
  // as tall as the body (the four 64-row bands of the texture are exactly the four drawers: band i spans v i/4..(i+1)/4).
  // A part's metricOffset is its lower-left front corner relative to the body's lower-left front corner, in metres.
  const tileX0 = cx - w / 2
  const aspect = bodyH / w
  const mapped = (mat: MaterialKey, pos: Vec3, scale: Vec3): Part => ({
    ...bx(mat, pos, scale),
    metricRepeat: w,
    metricAspect: aspect,
    metricOffset: [pos[0] - scale[0] / 2 - tileX0, pos[1] - scale[1] / 2 - base],
    metricPlainV: CABINET_PLAIN_V,
  })
  // Thin frame strips show only plain steel: a taller tile (aspect x 6) squeezes the strip into the plain stripe of the texture.
  const STRIP_STRETCH = 6
  const strip = (pos: Vec3, scale: Vec3): Part => ({
    ...bx(body, pos, scale),
    metricRepeat: w,
    metricAspect: aspect * STRIP_STRETCH,
    metricOffset: [0, CABINET_PLAIN_V[0] * STRIP_STRETCH * bodyH],
    metricPlainV: CABINET_PLAIN_V,
  })
  const parts: Part[] = [
    bx('bezel', [cx, base / 2, cz], [w - 0.04, base, d - 0.04]),
    mapped(body, [cx, (height - lip + base) / 2, cz], [w, bodyH, d]),
    // The top lip starts exactly one tile above the body bottom, so it wraps onto the plain bottom rows of the texture.
    mapped(body, [cx, height - lip / 2, cz + 0.005], [w + 0.02, lip, d + 0.03]),
  ]
  const pitch = bodyH / FILING_DRAWERS
  const fw = w - 0.03
  const fh = pitch - 0.012
  const s = 0.012
  for (let i = 0; i < FILING_DRAWERS; i++) {
    const y = base + pitch * (i + 0.5)
    parts.push(
      // Dark gap outline, then the recessed drawer face (shows its band of the tile), then the raised frame strips around it.
      bx('bezel', [cx, y, f + 0.001], [fw, fh, 0.002]),
      mapped(face, [cx, y, f + 0.004], [fw - 2 * s, fh - 2 * s, 0.004]),
      strip([cx, y + fh / 2 - s / 2, f + 0.006], [fw, s, 0.012]),
      strip([cx, y - fh / 2 + s / 2, f + 0.006], [fw, s, 0.012]),
      strip([cx - fw / 2 + s / 2, y, f + 0.006], [s, fh - 2 * s, 0.012]),
      strip([cx + fw / 2 - s / 2, y, f + 0.006], [s, fh - 2 * s, 0.012]),
      // Chrome label slot (kept as geometry) and a typed index card that shows its card cell of the tile. The texture
      // draws the larger chrome frame around them (CABINET_FRAME_M); the old ink line is gone, the typed text replaces it.
      bx('labelSlot', [cx, y + fh * 0.27, f + 0.007], [0.25, 0.075, 0.004]),
      mapped('filingCard', [cx, y + fh * 0.27, f + 0.0095], [CABINET_CARD_M.w, CABINET_CARD_M.h, 0.002]),
      // Pull: horizontal bar on two posts.
      part('cylinderLow', 'metal', [cx, y - fh * 0.14, f + 0.034], [0.02, 0.16, 0.02], [0, 0, HALF_PI]),
      bx('metal', [cx - 0.07, y - fh * 0.14, f + 0.018], [0.012, 0.012, 0.028]),
      bx('metal', [cx + 0.07, y - fh * 0.14, f + 0.018], [0.012, 0.012, 0.028]),
    )
  }
  // Task 34.1: with the back on a wall plane (z -4 for both north cabinets) the local back face of the body is never visible.
  // Task 1.1 (rescued-friends): the plinth back (2 cm in) and the top lip back (1 cm into the wall) are back-facing too. `box` is in world coordinates
  // when `frame` is omitted (reports and tests) and in the prop-local frame placed by `frame` when the renderer passes it; both give the same faces.
  // Task 3.1 part A (visual-camera-polish): the drawer parts, pulls, strips and the body stand at or below 1.31 m with undersides at or below 1.25 m,
  // and the dark drawer faces lie inside their gap outlines, so those faces are never seen either.
  return cullInvisibleFaces(cullBackFacing(cullFloorBottoms(wallBack ? cullLocalBack(parts, box.minZ) : parts), CAMERA_REACH, partGroupKey, frame), partGroupKey)
}

/**
 * Wall-mounted cork bulletin board on the north wall facing +Z (task 18.3): a dark backing, the cork
 * texture plane (pinned cards, Polaroids, notes, red string) and a four-piece wooden frame.
 * Everything stays within 0.075 m of the wall.
 */
export function bulletinBoardParts(): Part[] {
  const p = layoutProp('bulletin-board')
  const el = p.elevation ?? 0
  const { cx, w } = centre(p.box)
  const h = p.height
  const cy = el + h / 2
  const z = p.box.maxZ
  const t = 0.05
  // Task 1.1 (rescued-friends): the backing board stands 1 cm off the north wall and the frame boards sit on it; their back faces point at the wall.
  return cullBackFacing(
    [
      bx('woodDark', [cx, cy, z - 0.02], [w, h, 0.04]),
      part('plane', 'cork', [cx, cy, z + 0.004], [w - 2 * t, h - 2 * t, 1]),
      bx('wood', [cx, el + h - t / 2, z + 0.01], [w, t, 0.03]),
      bx('wood', [cx, el + t / 2, z + 0.01], [w, t, 0.03]),
      bx('wood', [cx - w / 2 + t / 2, cy, z + 0.01], [t, h - 2 * t, 0.03]),
      bx('wood', [cx + w / 2 - t / 2, cy, z + 0.01], [t, h - 2 * t, 0.03]),
    ],
    CAMERA_REACH,
    partGroupKey,
  )
}

export const ARCHIVE_BOX_IDS = ['archive-boxes-nw', 'archive-boxes-ne', 'archive-boxes-sw'] as const

/**
 * Archival tape boxes in a corner (task 18.3): a large cardboard box, a smaller rotated box on top and a
 * third box beside them, each with packing-tape strips and a paper label with an ink line, plus two small
 * tape stacks (on the top box and on the floor). Everything stays inside the layout footprint and height.
 */
export function archiveBoxParts(box: Aabb, height: number): Part[] {
  const { cx, cz, w, d } = centre(box)
  const parts: Part[] = []
  const cardboardBox = (x: number, z: number, y0: number, bw: number, bh: number, bd: number, yaw: number) => {
    const rot: Vec3 | undefined = yaw ? [0, yaw, 0] : undefined
    const cs = Math.cos(yaw)
    const sn = Math.sin(yaw)
    // Local offsets (lx, lz) rotated about Y by the box yaw.
    const at = (lx: number, ly: number, lz: number): Vec3 => [x + lx * cs + lz * sn, y0 + ly, z - lx * sn + lz * cs]
    parts.push(
      // Corrugated cardboard texture (task 22.2): one tile spans the box width, so the label, tape band and stencil keep their
      // proportions. Only the lower half of the tile (v 0..0.5) is visible on the smallest box, where every decal sits.
      { ...bx('cardboard', [x, y0 + bh / 2, z], [bw, bh, bd], rot), metricRepeat: bw },
      bx('cardboardDark', at(0, bh + 0.002, 0), [0.05, 0.004, bd], rot),
      bx('cardboardDark', at(0, bh * 0.5, bd / 2 + 0.001), [0.05, bh, 0.003], rot),
      bx('tapeLabel', at(bw * 0.2, bh * 0.55, bd / 2 + 0.002), [bw * 0.4, bh * 0.28, 0.004], rot),
      bx('bezel', at(bw * 0.2, bh * 0.55, bd / 2 + 0.0045), [bw * 0.28, 0.006, 0.002], rot),
    )
  }
  const bigH = height * 0.5
  const midH = height * 0.3
  const stackH = height - bigH - midH
  cardboardBox(cx - w * 0.18, cz - d * 0.12, 0, w * 0.55, bigH, d * 0.7, 0)
  cardboardBox(cx - w * 0.18, cz - d * 0.12, bigH, w * 0.4, midH, d * 0.5, 0.25)
  cardboardBox(cx + w * 0.26, cz + d * 0.28, 0, w * 0.3, height * 0.34, d * 0.35, -0.3)
  // Two small stacks of loose tapes: one on top of the stack, one on the floor.
  const tapeStack = (x: number, z: number, y0: number, n: number, yaw: number) => {
    for (let i = 0; i < n; i++) parts.push(tape(i % 2 ? 'tapeBlue' : 'tapeBlack', [x, y0 + 0.012 + i * 0.024, z], [0.1, 0.024, 0.052], [0, yaw, 0]))
  }
  tapeStack(cx - w * 0.18, cz - d * 0.12, bigH + midH, Math.max(1, Math.floor(stackH / 0.024)), 0.25)
  tapeStack(cx + w * 0.26, cz - d * 0.25, 0, 2, 0.4)
  // Task 1.1 (rescued-friends): the corner boxes face the room, so their wall-side faces (north or west edge of the camera reach) are back-facing.
  return cullBackFacing(cullFloorBottoms(parts), CAMERA_REACH, partGroupKey)
}

// ---------------------------------------------------------------------------------------------
// Task 18.3 room dressing: conduit, vents, cable loops, corner posts, wall clock, lamp
// ---------------------------------------------------------------------------------------------

/** Main-room interior box (walls[2] west and walls[3] east segment bound it in x). */
export function mainRoomBox(): Aabb {
  return { minX: ROOM.walls[2].maxX, maxX: ROOM.walls[3].minX, minZ: ROOM.bounds.minZ, maxZ: ROOM.bounds.maxZ }
}

/** Wall-mounted dressing may protrude at most this far from the wall face. */
export const WALL_PROTRUSION_LIMIT = 0.15
const CONDUIT_D = 0.06
const CONDUIT_Y = ROOM.height - 0.2
/** x of the vertical conduit drop to the junction box on the north wall. */
const CONDUIT_DROP_X = 3

/**
 * Overhead metal conduit: a run along the north wall and one along the west wall just under the crown
 * trim, elbow spheres at the corner and at the drop, a vertical drop to a junction box with a status LED,
 * and bracket clamps. Everything hugs the walls (at most 0.09 m out) and never touches a Collider.
 */
export function conduitParts(): Part[] {
  const r = mainRoomBox()
  const zN = r.minZ + 0.06
  const xW = r.minX + 0.06
  const parts: Part[] = []
  // North run, axis along X.
  const nLen = r.maxX - r.minX - 0.24
  parts.push(part('cylinderLow', 'conduit', [(r.minX + r.maxX) / 2, CONDUIT_Y, zN], [CONDUIT_D, nLen, CONDUIT_D], [0, 0, HALF_PI]))
  // West run, axis along Z.
  const wLen = r.maxZ - r.minZ - 0.24
  parts.push(part('cylinderLow', 'conduit', [xW, CONDUIT_Y, (r.minZ + r.maxZ) / 2], [CONDUIT_D, wLen, CONDUIT_D], [HALF_PI, 0, 0]))
  // Elbows.
  parts.push(
    part('sphere', 'conduit', [xW, CONDUIT_Y, zN], [0.08, 0.08, 0.08]),
    part('sphere', 'conduit', [CONDUIT_DROP_X, CONDUIT_Y, zN], [0.08, 0.08, 0.08]),
  )
  // Drop and junction box (cover plate and LED on its front).
  const dropBottom = 1.95
  parts.push(part('cylinderLow', 'conduit', [CONDUIT_DROP_X, (CONDUIT_Y + dropBottom) / 2, zN], [CONDUIT_D, CONDUIT_Y - dropBottom, CONDUIT_D]))
  parts.push(
    bx('metal', [CONDUIT_DROP_X, dropBottom - 0.1, r.minZ + 0.05], [0.2, 0.2, 0.1]),
    bx('conduit', [CONDUIT_DROP_X, dropBottom - 0.1, r.minZ + 0.105], [0.16, 0.16, 0.012]),
    part('cylinderLow', 'led', [CONDUIT_DROP_X + 0.05, dropBottom - 0.05, r.minZ + 0.114], [0.02, 0.01, 0.02], [HALF_PI, 0, 0]),
  )
  // Bracket clamps: straddling the pipe, a little thicker than it.
  for (const x of [-4, -2, 0, 2, 4]) parts.push(bx('metal', [x, CONDUIT_Y, r.minZ + 0.045], [0.04, 0.09, 0.07]))
  for (const z of [-3, -1, 1, 3]) parts.push(bx('metal', [r.minX + 0.045, CONDUIT_Y, z], [0.07, 0.09, 0.04]))
  for (const y of [2.5, 2.15]) parts.push(bx('metal', [CONDUIT_DROP_X, y, r.minZ + 0.045], [0.09, 0.04, 0.07]))
  // Task 34.1: the junction box stands exactly on the north wall plane; its back face points into the wall.
  // Task 1.1 (rescued-friends): the cover plate sits on the junction box front, so its back face (1 mm inside the box) points at the box and the wall.
  return cullBackFacing(cullWallFlush(parts, ROOM.walls, ROOM.height), CAMERA_REACH, partGroupKey)
}

/** Ceiling ventilation grille (louvred box using the grille texture) and a smaller high wall grille on the south wall. */
export function ventilationParts(): Part[] {
  const r = mainRoomBox()
  const y = ROOM.height
  const vx = 0
  const vz = -2.5
  const parts: Part[] = [
    bx('metal', [vx, y - 0.04, vz], [0.9, 0.08, 0.6]),
    bx('grille', [vx, y - 0.083, vz], [0.8, 0.006, 0.5]),
  ]
  // Five angled louvre slats under the grille face.
  for (let i = 0; i < 5; i++) parts.push(bx('metal', [vx, y - 0.092, vz - 0.2 + i * 0.1], [0.78, 0.008, 0.05], [0.5, 0, 0]))
  // High wall grille on the south wall: frame plus textured face, 0.06 m deep at most.
  const wx = -3
  const wy = 2.45
  parts.push(
    bx('metal', [wx, wy, r.maxZ - 0.02], [0.7, 0.4, 0.04]),
    bx('grille', [wx, wy, r.maxZ - 0.05], [0.6, 0.3, 0.02]),
  )
  // Task 34.1: the metal frame of the high wall grille starts exactly on the south wall plane; its back face points into the wall.
  return cullWallFlush(parts, ROOM.walls, ROOM.height)
}

const CABLE_THICK = 0.025

/**
 * A hanging cable loop between two ceiling clamps: `segs` straight box segments along a parabola that
 * sags by `sag` metres at the middle. Segment boxes are oriented with Euler XYZ (pitch about Z first, then yaw about Y).
 */
export function cableLoopParts(a: readonly [number, number], b: readonly [number, number], sag: number, segs = 8): Part[] {
  const y0 = ROOM.height - 0.05
  const pts = Array.from({ length: segs + 1 }, (_, i) => {
    const s = i / segs
    return [a[0] + (b[0] - a[0]) * s, y0 - sag * 4 * s * (1 - s), a[1] + (b[1] - a[1]) * s] as const
  })
  const parts: Part[] = []
  for (let i = 0; i < segs; i++) {
    const [x0, yy0, z0] = pts[i]
    const [x1, yy1, z1] = pts[i + 1]
    const dx = x1 - x0
    const dy = yy1 - yy0
    const dz = z1 - z0
    const len = Math.hypot(dx, dy, dz)
    parts.push(
      bx('plastic', [(x0 + x1) / 2, (yy0 + yy1) / 2, (z0 + z1) / 2], [len, CABLE_THICK, CABLE_THICK], [0, Math.atan2(-dz, dx), Math.atan2(dy, Math.hypot(dx, dz))]),
    )
  }
  for (const p of [a, b]) parts.push(bx('metal', [p[0], ROOM.height - 0.025, p[1]], [0.05, 0.05, 0.05]))
  return parts
}

/** Hanging cable loops: three in the main room and one in the Arcade_Area. */
export function cableLoopsParts(): Part[] {
  return [
    ...cableLoopParts([-4.2, -3], [-2.6, -3], 0.45),
    ...cableLoopParts([4.2, 1], [4.2, 2.8], 0.5),
    ...cableLoopParts([0.7, 0], [2.3, 0], 0.4),
    ...cableLoopParts([6, -1.2], [8.2, -1.2], 0.4),
  ]
}

/** Slim trim posts in the four inner corners of the main room (0.1 m square, from the skirting to the crown). */
export function cornerPostParts(): Part[] {
  const r = mainRoomBox()
  const y0 = SKIRT_H
  const y1 = ROOM.height - CROWN_H
  const post = 0.1
  // Task 34.1: each post stands in a corner with two faces exactly on the wall planes; those faces point into the walls and are culled.
  // Task 3.1 part A (visual-camera-polish): each post starts at the skirting top (below 1.25 m), so its underside is never seen.
  return cullInvisibleFaces(
    cullWallFlush(
      [
        [r.minX + post / 2, r.minZ + post / 2],
        [r.maxX - post / 2, r.minZ + post / 2],
        [r.minX + post / 2, r.maxZ - post / 2],
        [r.maxX - post / 2, r.maxZ - post / 2],
      ].map(([x, z]) => bx('trim', [x, (y0 + y1) / 2, z], [post, y1 - y0, post])),
      ROOM.walls,
      ROOM.height,
    ),
    partGroupKey,
  )
}

/** Round wall clock high on the south wall above shelf-c, facing -Z. 0.05 m deep. */
export function wallClockParts(): Part[] {
  const r = mainRoomBox()
  const x = 3
  const y = 2.45
  const z = r.maxZ - 0.025
  return [
    part('cylinder', 'woodDark', [x, y, z], [0.46, 0.05, 0.46], [HALF_PI, 0, 0]),
    part('cylinder', 'tapeLabel', [x, y, z - 0.0275], [0.4, 0.006, 0.4], [HALF_PI, 0, 0]),
    bx('bezel', [x, y + 0.07, z - 0.034], [0.012, 0.15, 0.004]),
    bx('bezel', [x + 0.035, y - 0.01, z - 0.034], [0.016, 0.1, 0.004], [0, 0, 1.2]),
    part('cylinderLow', 'bezel', [x, y, z - 0.036], [0.03, 0.006, 0.03], [HALF_PI, 0, 0]),
  ]
}

/**
 * Desk lamps (task 23.1): a green-shaded banker's lamp and a cream-shaded table lamp on the reception desk top.
 * Positions come from the layout props `desk-lamp-left` / `desk-lamp-right` (each box is the lamp footprint).
 * Nothing here is a light: the lit look is an emissive bulb core, a warm inner shade face, a camera-facing glow
 * sprite and a light-pool decal on the desk. Lit and unlit states are different shared materials, swapped per part,
 * so one lamp's state never changes the other's.
 */
export type DeskLampKind = 'banker' | 'table'
export const DESK_LAMPS: ReadonlyArray<{ readonly id: string; readonly kind: DeskLampKind }> = [
  { id: 'desk-lamp-left', kind: 'banker' },
  { id: 'desk-lamp-right', kind: 'table' },
]
/** The pool decal floats this far above the desk top (2 mm), with a polygon offset on its material. */
export const LAMP_POOL_LIFT = 0.002

/** Layout footprint and desk-top height of a lamp, from the layout. */
export function deskLampPlacement(id: string): { box: Aabb; top: number } {
  const lamp = layoutProp(id)
  return { box: lamp.box, top: layoutProp('reception-desk').height }
}

/**
 * Materials per lamp kind and state (task 24.1). The lit set is emissive (shade emissive, bulb, additive cone, pool
 * and sprite); the unlit set is dark, and the cone, pool and sprite use the never-drawn `lampGlowOff`
 * (`visible: false`). Each lamp has its own shade, cone and pool materials, so one lamp never mutates the other's.
 */
type LampMaterialSet = Record<Exclude<NonNullable<Part['lampRole']>, 'liner'>, MaterialKey> & { liner?: MaterialKey }
export const LAMP_MATERIALS = {
  banker: {
    on: { bulb: 'bulb', inner: 'lampInnerOn', sprite: 'lampHalo', pool: 'lampPoolBanker', cone: 'lampConeBanker', shade: 'lampGreenShadeOn', liner: 'lampLinerOn' },
    off: { bulb: 'lampBulbOff', inner: 'lampInnerOff', sprite: 'lampGlowOff', pool: 'lampGlowOff', cone: 'lampGlowOff', shade: 'lampGreenShade', liner: 'lampLinerOff' },
  },
  table: {
    on: { bulb: 'bulb', inner: 'lampInnerOn', sprite: 'lampHalo', pool: 'lampPool', cone: 'lampConeTable', shade: 'lampCreamShadeOn' },
    off: { bulb: 'lampBulbOff', inner: 'lampInnerOff', sprite: 'lampGlowOff', pool: 'lampGlowOff', cone: 'lampGlowOff', shade: 'lampCreamShade' },
  },
} as const satisfies Record<DeskLampKind, Record<'on' | 'off', LampMaterialSet>>

/** Largest light-pool radius wanted by the look (24.1). The desk top is only 0.8 m deep, so the fit below caps it at 0.4 m. */
export const LAMP_POOL_RADIUS_WANTED = 0.85
/** Gap kept between the cone bottom and the desk top so the cone never z-fights the pool decal. */
const LAMP_CONE_FLOOR_GAP = 0.004

/**
 * Pool decal placement (30.1): a flat round disc centred directly beneath the shade. The radius is the wanted 0.85 m
 * capped to the distance from the lamp axis to the nearest desk top edge, so the disc stays inside the desk top
 * rectangle without moving its centre away from the lamp (the old quad was shifted inward and looked off-axis).
 */
export function lampPoolPlacement(desk: Aabb, x: number, z: number): { cx: number; cz: number; radius: number } {
  const radius = Math.max(0, Math.min(LAMP_POOL_RADIUS_WANTED, x - desk.minX, desk.maxX - x, z - desk.minZ, desk.maxZ - z))
  return { cx: x, cz: z, radius }
}

/**
 * Shade opening of each lamp, as height above the desk top and radius (30.1). Table: the cream cone shade bottom rim
 * (y 0.22, radius 0.12). Banker: the hood underside between the two skirts (the skirt bottom at y 0.247; the clear
 * opening is half of 0.13 m - 2 x 0.006 m = 0.053 m wide on each side of the axis).
 */
export const LAMP_SHADE_OPENING: Readonly<Record<DeskLampKind, { readonly rimY: number; readonly radius: number }>> = {
  banker: { rimY: 0.247, radius: 0.053 },
  table: { rimY: 0.22, radius: 0.12 },
}
/** The light cone top radius is this fraction of the shade opening radius, so no cone face leaves the shade. */
export const LAMP_CONE_TOP_FRACTION = 0.85
/** Height above the desk top where the cone top starts: inside the shade, above its bottom rim and just below the bulb centre. */
export const LAMP_CONE_TOP_Y: Readonly<Record<DeskLampKind, number>> = { banker: 0.255, table: 0.25 }

/**
 * Open light cone from just inside the shade down to the desk top, built on the shared 24-sided open `lampCone`
 * geometry (48 triangles; top radius 0.25 and bottom radius 0.5 of the scale). Its top radius is 85 % of the shade opening
 * and it starts above the shade rim, so every face is inside the shade where it passes the rim.
 * UV orientation (25.1): CylinderGeometry maps v = 1 to the top ring and v = 0 to the bottom, and a CanvasTexture is
 * flipped (flipY), so canvas row 0 of coneFalloff lands at the top and the fade runs down to the desk. No UV flip is needed.
 */
function lampCone(mat: MaterialKey, kind: DeskLampKind, x: number, z: number, top: number): Part {
  const floorY = top + LAMP_CONE_FLOOR_GAP
  const topY = top + LAMP_CONE_TOP_Y[kind]
  const h = topY - floorY
  const d = (LAMP_SHADE_OPENING[kind].radius * LAMP_CONE_TOP_FRACTION) / 0.25 // the geometry's top radius is 0.25 of the scale
  return { ...part('lampCone', mat, [x, floorY + h / 2, z], [d, h, d]), lampRole: 'cone' }
}

export function deskLampParts(box: Aabb, kind: DeskLampKind, on = true, top: number = layoutProp('reception-desk').height): Part[] {
  const { cx, cz } = centre(box)
  const m = LAMP_MATERIALS[kind][on ? 'on' : 'off']
  const role = (p: Part, lampRole: NonNullable<Part['lampRole']>): Part => ({ ...p, lampRole })
  const desk = layoutProp('reception-desk').box
  if (kind === 'banker') {
    // Shade centre: the shade sits west of the base so the whole lamp stays inside the footprint.
    const sx = cx - 0.04
    const pool = lampPoolPlacement(desk, sx, cz)
    return [
      part('cylinderLow', 'brass', [cx + 0.11, top + 0.01, cz], [0.12, 0.02, 0.12]),
      bx('brass', [cx + 0.11, top + 0.16, cz], [0.02, 0.28, 0.02]),
      bx('brass', [cx + 0.07, top + 0.3, cz], [0.1, 0.014, 0.014]),
      // Low horizontal green glass shade: a roof plus two long side skirts, open at the ends and underneath.
      role(bx(m.shade, [sx, top + 0.31, cz], [0.22, 0.025, 0.13]), 'shade'),
      role(bx(m.shade, [sx, top + 0.272, cz - 0.059], [0.22, 0.05, 0.012]), 'shade'),
      role(bx(m.shade, [sx, top + 0.272, cz + 0.059], [0.22, 0.05, 0.012]), 'shade'),
      role(part('plane', m.inner, [sx, top + 0.2965, cz], [0.2, 0.105, 1], [HALF_PI, 0, 0]), 'inner'),
      // 25.1: warm-white liner just under the hood roof (lit #fff1cc when ON, dark when OFF; swapped per mesh).
      role(part('plane', LAMP_MATERIALS.banker[on ? 'on' : 'off'].liner, [sx, top + 0.2955, cz], [0.17, 0.085, 1], [HALF_PI, 0, 0]), 'liner'),
      // 25.1: two brass end caps (8 triangles each): open square collars sleeved around the hood ends (axis along x).
      ...[-1, 1].map((s) => part('collar', 'brass', [sx + s * 0.1, top + 0.285, cz], [0.085, 0.024, 0.14], [0, 0, HALF_PI])),
      // 30.1 budget: 8-sided low cylinder (32 triangles) instead of the 80-triangle sphere.
      role(part('cylinderLow', m.bulb, [sx, top + 0.262, cz], [0.045, 0.045, 0.045]), 'bulb'),
      // 30.1: round halo (24-segment disc, drawn camera-facing by Props.tsx).
      role(part('disc', m.sprite, [sx, top + 0.27, cz], [0.42, 0.42, 1]), 'sprite'),
      // 30.1: cone from inside the hood (0.255 m up), top radius 85 % of the 0.053 m hood opening, spreading to 0.09 m at the desk.
      lampCone(m.cone, 'banker', sx, cz, top),
      role(part('disc', m.pool, [pool.cx, top + LAMP_POOL_LIFT, pool.cz], [pool.radius * 2, pool.radius * 2, 1], [-HALF_PI, 0, 0]), 'pool'),
    ]
  }
  const pool = lampPoolPlacement(desk, cx, cz)
  return [
    part('cylinderLow', 'brass', [cx, top + 0.012, cz], [0.15, 0.024, 0.15]),
    part('cylinderLow', 'brass', [cx, top + 0.12, cz], [0.045, 0.2, 0.045]),
    // Conical cream shade, open at both ends.
    role(part('cone', m.shade, [cx, top + 0.3, cz], [0.24, 0.16, 0.24]), 'shade'),
    // 30.1: the inner glow was a 0.13 m square whose corners (half-diagonal 0.092 m) stuck out of the 0.074 m shade radius at
    // y 0.372. It is now a 0.12 m disc (radius 0.06 m) that stays inside the shade.
    role(part('disc', m.inner, [cx, top + 0.372, cz], [0.12, 0.12, 1], [HALF_PI, 0, 0]), 'inner'),
    // 30.1 budget: the bulb is an 8-sided low cylinder (32 triangles) instead of the 80-triangle sphere.
    role(part('cylinderLow', m.bulb, [cx, top + 0.27, cz], [0.05, 0.05, 0.05]), 'bulb'),
    // 30.1: no camera-facing halo sprite on the table lamp: the cone, pool, inner glow and emissive shade already read.
    // 30.1: cone from inside the shade (0.25 m up), top radius 85 % of the 0.12 m shade opening, spreading to 0.204 m at the desk.
    lampCone(m.cone, 'table', cx, cz, top),
    role(part('disc', m.pool, [pool.cx, top + LAMP_POOL_LIFT, pool.cz], [pool.radius * 2, pool.radius * 2, 1], [-HALF_PI, 0, 0]), 'pool'),
  ]
}

// ---------------------------------------------------------------------------------------------
// Arcade cabinets (task 20.1): stations "arcade-snake", "arcade-maze", "arcade-frequency".
// One shared builder, parameterised per game. Front faces +z at box.maxZ in the local frame.
// ---------------------------------------------------------------------------------------------

export const ARCADE_BUTTON_MATERIALS = ['btnRed', 'btnYellow', 'btnGreen', 'btnBlue', 'btnWhite', 'btnOrange'] as const

/** Layout prop ids of the three cabinets, in the same order as the StationDefs, and the game each one is themed for. */
export const ARCADE_CABINET_IDS = ['arcade-snake', 'arcade-maze', 'arcade-frequency'] as const
export type ArcadeCabinetId = (typeof ARCADE_CABINET_IDS)[number]
export const ARCADE_CABINET_GAMES: Readonly<Record<ArcadeCabinetId, ArcadeGameKind>> = {
  'arcade-snake': 'snake',
  'arcade-maze': 'maze',
  'arcade-frequency': 'frequency',
}

/** Per-game materials: screen face, lit marquee and the coloured side T-molding (green, crimson, amber). */
export interface ArcadeCabinetStyle {
  screen: MaterialKey
  marquee: MaterialKey
  molding: MaterialKey
}
export const ARCADE_CABINET_STYLES: Readonly<Record<ArcadeGameKind, ArcadeCabinetStyle>> = {
  snake: { screen: 'arcadeScreenSnake', marquee: 'marqueeSnake', molding: 'moldingSnake' },
  maze: { screen: 'arcadeScreenMaze', marquee: 'marqueeMaze', molding: 'moldingMaze' },
  frequency: { screen: 'arcadeScreenFrequency', marquee: 'marqueeFrequency', molding: 'moldingFrequency' },
}

/** Control deck layout: two joysticks and three buttons per player (x across the deck, z toward the player). */
const DECK_STICK_X = [-0.33, 0.33] as const
const DECK_BUTTON_X = [-0.19, -0.12, -0.05, 0.05, 0.12, 0.19] as const
const DECK_BUTTON_Z = [0.07, 0.0, 0.07, 0.07, 0.0, 0.07] as const

/**
 * Cabinet parts in a local frame: `box` is the footprint with its front at `box.maxZ` (+Z).
 * The cabinets face -X in the world, so callers pass `facingFrame(...).local` and rotate the group.
 *
 * Silhouette: a stepped, sculpted side wing with coloured T-molding strips, a tilted recessed CRT bezel under a
 * visor, an upper speaker grille bar, a tilted marquee, an angled control deck with two ball-top joysticks and
 * six buttons (each in a dark inset ring), a coin door with two glowing '25c' slots, flanking grilles and a kick plate.
 */
export function arcadeCabinetParts(box: Aabb, height: number, game: ArcadeGameKind = 'snake', frame?: PartFrame): Part[] {
  const style = ARCADE_CABINET_STYLES[game]
  const { cx, w, d } = centre(box)
  const lowerH = 0.95
  const upperH = height - lowerH
  const colD = d - 0.25
  const screenY = 1.33
  const sw = 0.7
  const sh = 0.38
  const t = 0.04
  const zc = -0.25 // front face of the upper column

  const stick = (x: number, ball: MaterialKey): Part[] => [
    part('cylinderLow', 'bezel', [x, 0.041, 0.05], [0.1, 0.012, 0.1]), // dark inset ring
    part('cylinderLow', 'metal', [x, 0.047, 0.05], [0.05, 0.012, 0.05]), // base plate
    part('cylinderLow', 'metal', [x, 0.1, 0.05], [0.015, 0.12, 0.015]), // shaft
    part('sphere', ball, [x, 0.17, 0.05], [0.07, 0.07, 0.07]), // ball top
  ]
  const deck: Part[] = [
    // Deck: the front lip (+z, 1.0 x 0.07 m) carries the MOVE / ACTION / 1P START legends; the top and the other faces stay plain dark.
    atlasFront('deckPlate', [0, 0, 0], [w, 0.07, 0.44], 'lip', 'plainDark'),
    ...stick(DECK_STICK_X[0], 'btnRed'),
    ...stick(DECK_STICK_X[1], 'btnBlue'),
    // Concave-looking buttons: a coloured cap sunk into a wider, darker ring.
    ...ARCADE_BUTTON_MATERIALS.flatMap((m, i): Part[] => [
      part('cylinderLow', 'bezel', [DECK_BUTTON_X[i], 0.041, DECK_BUTTON_Z[i]], [0.08, 0.012, 0.08]),
      part('cylinder', m, [DECK_BUTTON_X[i], 0.05, DECK_BUTTON_Z[i]], [0.055, 0.02, 0.055]),
    ]),
  ]
  // The marquee texture (task 20.2) is 4:1, so the lit plane keeps that ratio.
  const mw = Math.min(w * 0.9, 0.8)
  const marquee: Part[] = [
    bx('cabinet', [0, 0, 0], [w, 0.22, 0.1]),
    part('plane', style.marquee, [0, 0, 0.051], [mw, mw / 4, 1]),
  ]
  // Recessed CRT: the screen plane sits behind four raised bezel strips and under a visor with two cheeks. The whole
  // assembly leans back by 0.1 rad about its centre.
  const crt: Part[] = [
    part('plane', style.screen, [0, 0, 0.003], [sw, sh, 1]),
    bx('bezel', [0, sh / 2 + t / 2, 0.015], [sw + 2 * t, t, 0.03]),
    bx('bezel', [0, -sh / 2 - t / 2, 0.015], [sw + 2 * t, t, 0.03]),
    bx('bezel', [-sw / 2 - t / 2, 0, 0.015], [t, sh, 0.03]),
    bx('bezel', [sw / 2 + t / 2, 0, 0.015], [t, sh, 0.03]),
    bx('cabinet', [0, sh / 2 + t + 0.015, 0.05], [sw + 2 * t + 0.14, 0.03, 0.1]),
    bx('cabinet', [-(sw / 2 + t + 0.035), 0, 0.04], [0.03, sh + 2 * t, 0.08]),
    bx('cabinet', [sw / 2 + t + 0.035, 0, 0.04], [0.03, sh + 2 * t, 0.08]),
  ]
  /**
   * Sculpted side panel: a full-depth lower wing and an upper wing in three steps that taper toward the
   * back, framed by five coloured T-molding strips. `th` is the wing thickness.
   */
  const side = (sign: 1 | -1): Part[] => {
    const th = 0.03
    const xw = sign * (w / 2 + th / 2)
    const xm = sign * (w / 2 + th + 0.007)
    const stepH = upperH / 3
    const topDepth = colD - 0.15
    const out: Part[] = [bx('cabinet', [xw, 0.5, -d / 2], [th, 0.9, d - 0.02])]
    for (let i = 0; i < 3; i++) {
      const depth = colD - 0.05 * (i + 1)
      out.push(bx('cabinet', [xw, lowerH + stepH * (i + 0.5), -0.25 - depth / 2], [th, stepH - 0.012, depth]))
    }
    out.push(
      bx(style.molding, [xm, 0.94, -d / 2], [0.014, 0.025, d - 0.02]),
      bx(style.molding, [xm, 0.07, -d / 2], [0.014, 0.025, d - 0.02]),
      bx(style.molding, [xm, 0.5, -0.025], [0.014, 0.88, 0.025]),
      bx(style.molding, [xm, lowerH + upperH / 2, zc - 0.015], [0.014, upperH - 0.02, 0.025]),
      bx(style.molding, [xm, height - 0.012, -0.25 - topDepth / 2], [0.014, 0.025, topDepth]),
    )
    return out
  }
  const slot = (x: number): Part[] => [
    bx('bezel', [x, 0.52, 0.01], [0.06, 0.11, 0.012]),
    bx('coinGlow', [x, 0.52, 0.017], [0.012, 0.06, 0.012]), // glowing coin slot
    bx('coinGlow', [x, 0.45, 0.017], [0.04, 0.012, 0.012]), // lit '25c' label bar
  ]
  const local: Part[] = [
    bx('cabinet', [0, lowerH / 2, -d / 2], [w, lowerH, d]),
    bx('cabinet', [0, lowerH + upperH / 2, -(0.25 + colD / 2)], [w, upperH, colD]),
    ...tiltX(crt, [0, screenY, zc + 0.03], -0.1),
    // Upper speaker grille bar between the deck and the screen.
    bx('grille', [0, 1.075, zc + 0.012], [sw, 0.06, 0.024]),
    ...tiltX(deck, [0, 1.0, -0.22], 0.2),
    ...tiltX(marquee, [0, 1.68, -0.2], 0.25),
    ...side(1),
    ...side(-1),
    // Coin door with two glowing slots, flanking louvered speaker grilles and the kick plate.
    atlasFront('cabinetPanel', [0, 0.48, 0.004], [0.26, 0.34, 0.012], 'door', 'plainSteel'),
    ...slot(-0.07),
    ...slot(0.07),
    bx('grille', [-0.3, 0.5, 0.004], [0.2, 0.3, 0.008]),
    bx('grille', [0.3, 0.5, 0.004], [0.2, 0.3, 0.008]),
    atlasFront('cabinetPanel', [0, 0.075, 0.004], [w * 0.98, 0.13, 0.012], 'kick', 'plainSteel'),
  ]
  // Task 1.1 (rescued-friends): with the world `frame` of the cabinet, its back (local -z, world +x) is 0.1 m from the east wall and 0.01 m beyond
  // the furthest the camera can be, so the back face of the body is back-facing and never drawn.
  const placed = cullFloorBottoms(offset(local, [cx, 0, box.maxZ]))
  return frame ? cullBackFacing(placed, CAMERA_REACH, partGroupKey, frame) : placed
}


// ---------------------------------------------------------------------------------------------
// Arcade_Area dressing (task 15.6): CRT stack, ARCADE sign, floor runner and cable runs.
// All visual only. Colliders for the solid pieces come from the layout props.
// ---------------------------------------------------------------------------------------------

const layoutProp = (id: string) => {
  const p = ROOM.props.find((q) => q.id === id)
  if (!p) throw new Error(`Missing prop ${id}`)
  return p
}

/** Three stacked, powered-down CRT monitors on a low wooden base. `box` is a local footprint (front at +Z). */
export function crtStackParts(box: Aabb, height: number): Part[] {
  const { cx, cz, w, d } = centre(box)
  const baseH = 0.2
  const h = (height - baseH) / 3
  const mw = w * 0.9
  const md = d * 0.9
  const front = cz + md / 2
  // Slightly crooked stacking, fixed offsets (no randomness).
  const shifts = [0.02, -0.03, 0.01] as const
  const parts: Part[] = [bx('woodDark', [cx, baseH / 2, cz], [w, baseH, d])]
  shifts.forEach((s, i) => {
    const y = baseH + h * (i + 0.5)
    parts.push(
      // Same dark molded crtCasing look as the television and reference monitor: one tile per monitor width (task 22.2).
      { ...bx('crtCasing', [cx + s, y, cz], [mw, h, md]), metricRepeat: mw },
      bx('bezel', [cx + s, y, front + 0.003], [mw * 0.8, h * 0.82, 0.006]),
      part('plane', 'screenOff', [cx + s, y, front + 0.0065], [mw * 0.68, h * 0.66, 1]),
    )
  })
  // Task 1.1 (friend-art-upgrade): the stack tops out below 1.25 m, so every underside is hidden; each bezel back lies inside its monitor housing.
  return cullInvisibleFaces(cullFloorBottoms(parts), partGroupKey)
}

/** Stroke lettering for the sign. Since task 15.7 the sign shows a textured face; these boxes are the fallback when no canvas exists. */
export const ARCADE_SIGN_TEXT = 'ARCADE'
const GLYPH_W = 0.26
const GLYPH_H = 0.34
const GLYPH_GAP = 0.1
const STROKE = 0.05
const LETTER_DEPTH = 0.03

interface Stroke {
  /** Centre across the letter (0 = left edge) and up from its bottom, plus size. */
  z: number
  y: number
  dz: number
  dy: number
  /** Rotation about X for diagonals; the box length then runs along dy. */
  rot?: number
}

function glyphStrokes(ch: string): Stroke[] {
  const W = GLYPH_W
  const H = GLYPH_H
  const t = STROKE
  const left: Stroke = { z: t / 2, y: H / 2, dz: t, dy: H }
  const right: Stroke = { z: W - t / 2, y: H / 2, dz: t, dy: H }
  const top: Stroke = { z: W / 2, y: H - t / 2, dz: W, dy: t }
  const mid: Stroke = { z: W / 2, y: H / 2, dz: W, dy: t }
  const bottom: Stroke = { z: W / 2, y: t / 2, dz: W, dy: t }
  switch (ch) {
    case 'A':
      return [left, right, top, mid]
    case 'C':
      return [left, top, bottom]
    case 'D':
      return [left, top, bottom, { ...right, y: H / 2, dy: H - 2 * t }]
    case 'E':
      return [left, top, mid, bottom]
    case 'R': {
      // Leg from the middle bar down to the bottom right corner.
      const sz = W * 0.35
      const sy = H / 2
      const ez = W - t / 2
      const ey = 0.02
      const len = Math.hypot(ez - sz, ey - sy)
      return [
        left,
        top,
        mid,
        { z: W - t / 2, y: (H * 3) / 4 - t / 4, dz: t, dy: H / 2 - t / 2 },
        { z: (sz + ez) / 2, y: (sy + ey) / 2, dz: t, dy: len, rot: Math.atan2(ez - sz, ey - sy) },
      ]
    }
    default:
      throw new Error(`No glyph for ${ch}`)
  }
}

/** Sign lettering as emissive box strokes, reading left to right for a viewer facing east (increasing z). */
export function arcadeSignLetterParts(): Part[] {
  const sign = layoutProp('arcade-sign')
  const el = sign.elevation ?? 0
  const x = sign.box.minX - 0.02
  const total = ARCADE_SIGN_TEXT.length * GLYPH_W + (ARCADE_SIGN_TEXT.length - 1) * GLYPH_GAP
  const zStart = (sign.box.minZ + sign.box.maxZ) / 2 - total / 2
  const yBottom = el + sign.height / 2 - GLYPH_H / 2
  const parts: Part[] = []
  ;[...ARCADE_SIGN_TEXT].forEach((ch, i) => {
    const z0 = zStart + i * (GLYPH_W + GLYPH_GAP)
    for (const s of glyphStrokes(ch)) {
      const size: Vec3 = [LETTER_DEPTH, s.dy, s.dz]
      parts.push(bx('signText', [x, yBottom + s.y, z0 + s.z], size, s.rot === undefined ? undefined : [s.rot, 0, 0]))
    }
  })
  return parts
}

/**
 * Sign body: dark backing box on the lintel and pillar faces, a glowing face plane and two trim strips.
 * Only the lettering is meant to be swapped for a texture later. No light source.
 */
export function arcadeSignBodyParts(): Part[] {
  const sign = layoutProp('arcade-sign')
  const el = sign.elevation ?? 0
  const len = sign.box.maxZ - sign.box.minZ
  const zc = (sign.box.minZ + sign.box.maxZ) / 2
  const faceX = sign.box.minX - 0.003
  return [
    bx('signBack', [(sign.box.minX + sign.box.maxX) / 2, el + sign.height / 2, zc], [sign.box.maxX - sign.box.minX, sign.height, len]),
    part('plane', 'signGlow', [faceX, el + sign.height / 2, zc], [len - 0.1, sign.height - 0.08, 1], [0, -HALF_PI, 0]),
    // Textured lettering face (4:1, matches drawSignFace). Emissive basic material, no light.
    part('plane', 'signFace', [faceX - 0.004, el + sign.height / 2, zc], [(sign.height - 0.08) * 4, sign.height - 0.08, 1], [0, -HALF_PI, 0]),
    bx('signText', [faceX - 0.012, el + sign.height - 0.05, zc], [0.02, 0.02, len - 0.16]),
    bx('signText', [faceX - 0.012, el + 0.05, zc], [0.02, 0.02, len - 0.16]),
  ]
}

export function arcadeSignParts(): Part[] {
  return [...arcadeSignBodyParts(), ...arcadeSignLetterParts()]
}

/** Poster plane aspect (width / height), matching the 256 x 512 poster textures. */
export const POSTER_ASPECT = 0.5
const POSTER_CENTRE_Y = 1.7
const POSTER_FRAME = 0.05

/**
 * The two framed posters (task 15.7): textured plane plus a four-piece wooden frame whose front stands
 * 3 mm proud of the poster. Positions come from the poster props; the north wall posters face +z.
 */
export function posterParts(): Part[] {
  const specs = [
    ['poster-north', 'posterSunset'],
    ['poster-arcade-area', 'posterReel'],
  ] as const
  const t = POSTER_FRAME
  const parts: Part[] = []
  for (const [id, mat] of specs) {
    const p = layoutProp(id)
    const cx = (p.box.minX + p.box.maxX) / 2
    const z = p.box.maxZ + 0.005
    const h = p.height
    const w = h * POSTER_ASPECT
    const zf = z - 0.012
    parts.push(
      part('plane', mat, [cx, POSTER_CENTRE_Y, z], [w, h, 1]),
      bx('woodDark', [cx, POSTER_CENTRE_Y + h / 2 + t / 2, zf], [w + 2 * t, t, 0.03]),
      bx('woodDark', [cx, POSTER_CENTRE_Y - h / 2 - t / 2, zf], [w + 2 * t, t, 0.03]),
      bx('woodDark', [cx - w / 2 - t / 2, POSTER_CENTRE_Y, zf], [t, h, 0.03]),
      bx('woodDark', [cx + w / 2 + t / 2, POSTER_CENTRE_Y, zf], [t, h, 0.03]),
    )
  }
  return parts
}

/** Floor runner decal (plane, no collider) and flat cable runs (boxes, no collider). */
export function arcadeFloorParts(): Part[] {
  const mid = (b: Aabb) => [(b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2] as const
  const runner = layoutProp('arcade-runner').box
  const [rx, rz] = mid(runner)
  const parts: Part[] = [
    part('plane', 'runner', [rx, 0.011, rz], [runner.maxX - runner.minX, runner.maxZ - runner.minZ, 1], [-HALF_PI, 0, 0]),
  ]
  for (const id of ['arcade-cable-a', 'arcade-cable-b']) {
    const p = layoutProp(id)
    const [cx, cz] = mid(p.box)
    parts.push(bx('plastic', [cx, p.height / 2, cz], [p.box.maxX - p.box.minX, p.height, p.box.maxZ - p.box.minZ]))
  }
  return parts
}

/** Task 25.2: floor glow decal size (m, square), distance west of each cabinet anchor, and heights. */
export const ARCADE_GLOW_SIZE = 0.9
export const ARCADE_GLOW_OFFSET_X = 0.6
/** Above the runner decal (y 0.011) so the maze glow is not hidden, and well above the floor. */
export const ARCADE_GLOW_Y = 0.014
export const ARCADE_RUNNER_Y = 0.011
const ARCADE_GLOW_MATERIALS = { snake: 'arcadeGlowSnake', maze: 'arcadeGlowMaze', frequency: 'arcadeGlowFrequency' } as const satisfies Record<ArcadeGameKind, MaterialKey>

/**
 * Three subtle additive floor glows (2 triangles each, no light, no collider) west of the cabinet fronts, tinted with
 * each cabinet colour. Positions derive from the arcade Station anchors. Static: Memory_Shift and reduced motion do not change them.
 */
export function arcadeFloorGlowParts(): Part[] {
  return ROOM.stations
    .filter((s) => s.id === 'arcade' && s.arcadeGame)
    .map((s) =>
      part('plane', ARCADE_GLOW_MATERIALS[s.arcadeGame!], [s.anchor.x - ARCADE_GLOW_OFFSET_X, ARCADE_GLOW_Y, s.anchor.z], [ARCADE_GLOW_SIZE, ARCADE_GLOW_SIZE, 1], [-HALF_PI, 0, 0]),
    )
}

// ---------------------------------------------------------------------------------------------
// Bookcases: carcass parts, books and slipcases live in shelfModel.ts (task 18.2)
// ---------------------------------------------------------------------------------------------

export * from './shelfModel'

// ---------------------------------------------------------------------------------------------
// Furniture
// ---------------------------------------------------------------------------------------------

/** Armchair upholstery box (task 22.1): real-size geometry with metric fabric UVs, like the couch. */
const fa = (mat: 'armchairBody' | 'armchairCushion', pos: Vec3, scale: Vec3, rot?: Vec3): Part => ({ ...bx(mat, pos, scale, rot), metricFabric: true })

export function armchairParts(box: Aabb): Part[] {
  const { cx, cz, w, d } = centre(box)
  const parts: Part[] = []
  const leg = 0.05
  for (const lx of [box.minX + leg / 2, box.maxX - leg / 2]) {
    for (const lz of [box.minZ + leg / 2, box.maxZ - leg / 2]) parts.push(part('cylinderLow', 'woodDark', [lx, 0.06, lz], [leg, 0.12, leg]))
  }
  parts.push(
    fa('armchairBody', [cx, 0.21, cz], [w, 0.18, d]),
    fa('armchairCushion', [cx, 0.36, cz - 0.04], [w - 0.2, 0.12, d - 0.15]),
    // Back shell and tilted back cushion (back on the +z side).
    fa('armchairBody', [cx, 0.58, box.maxZ - 0.07], [w - 0.04, 0.6, 0.14]),
    fa('armchairCushion', [cx, 0.6, box.maxZ - 0.17], [w - 0.24, 0.36, 0.1], [0.15, 0, 0]),
    fa('armchairBody', [box.minX + 0.05, 0.41, cz], [0.1, 0.22, d - 0.04]),
    fa('armchairBody', [box.maxX - 0.05, 0.41, cz], [0.1, 0.22, d - 0.04]),
    // Rolled arm tops (axis along z), rolled back top (axis along x) and a throw pillow on the seat.
    part('cylinderLow', 'armchairBody', [box.minX + 0.05, 0.53, cz], [0.11, d - 0.04, 0.11], [HALF_PI, 0, 0]),
    part('cylinderLow', 'armchairBody', [box.maxX - 0.05, 0.53, cz], [0.11, d - 0.04, 0.11], [HALF_PI, 0, 0]),
    part('cylinderLow', 'armchairBody', [cx, 0.88, box.maxZ - 0.07], [0.1, w - 0.04, 0.1], [0, 0, HALF_PI]),
    bx('rugLight', [cx + 0.14, 0.5, cz + 0.02], [0.2, 0.16, 0.06], [-0.5, 0.2, 0.1]),
  )
  // Task 3.1 part A (visual-camera-polish): every underside is below 1.25 m, and the seat cushion sits inside the seat body, so those faces are never seen.
  return cullInvisibleFaces(parts, partGroupKey)
}

/** Top of the seat cushions, and the lean of the back cushions about the couch's length (x) axis. */
export const COUCH_SEAT_TOP = 0.42
export const COUCH_BACK_TILT = 0.12
/** Size of the throw pillow (x, y, z) and the contact gaps used when it is placed. */
export const COUCH_PILLOW_SIZE: Vec3 = [0.29, 0.3, 0.08]
export const COUCH_PILLOW_GAP = 0.0015

/** Upholstery box: real-size geometry with metric UVs, so the corduroy wales keep their size on every part. */
const fb = (mat: MaterialKey, pos: Vec3, scale: Vec3, rot?: Vec3): Part => ({ ...bx(mat, pos, scale, rot), metricFabric: true })

/**
 * Couch (task 21.1). Front faces -z, backrest on the +z side. Fixes over the first version:
 * - The cyan throw pillow no longer cuts through the backrest and seat. It stands in the left seat corner,
 *   leaning with the same tilt as the back cushions: its rear face is parallel to the back cushion front face
 *   (1.5 mm gap), its lowest edge rests 1 mm above the seat top and its left face touches the armrest by 1.5 mm.
 * - The two dark "worn patch" boxes are removed. The one on the middle seat cushion was a hard-edged dark
 *   rectangle lying 4 mm above the cushion top, the one on the back cushion was buried inside the backrest.
 * - Roll cylinders stop 2 mm short of the faces they sit against, so no cap is coplanar with a box face.
 */
export function couchParts(box: Aabb): Part[] {
  const { cx, cz, w, d } = centre(box)
  const parts: Part[] = []
  for (const lx of [box.minX + 0.08, box.maxX - 0.08]) {
    for (const lz of [box.minZ + 0.08, box.maxZ - 0.08]) parts.push(part('cylinderLow', 'woodDark', [lx, 0.04, lz], [0.07, 0.08, 0.07]))
  }
  parts.push(
    fb('couchBody', [cx, 0.18, cz], [w, 0.2, d]),
    // Backrest on the +z side.
    fb('couchBody', [cx, 0.555, box.maxZ - 0.1], [w - 0.4, 0.55, 0.2]),
    // Arms with rolled tops (rolls are 4 mm shorter than the arms).
    fb('couchBody', [box.minX + 0.1, 0.45, cz], [0.2, 0.34, d]),
    fb('couchBody', [box.maxX - 0.1, 0.45, cz], [0.2, 0.34, d]),
    part('cylinder', 'couchBody', [box.minX + 0.1, 0.62, cz], [0.2, d - 0.004, 0.2], [HALF_PI, 0, 0]),
    part('cylinder', 'couchBody', [box.maxX - 0.1, 0.62, cz], [0.2, d - 0.004, 0.2], [HALF_PI, 0, 0]),
    // Rolled top along the backrest.
    part('cylinderLow', 'couchBody', [cx, 0.84, box.maxZ - 0.1], [0.16, w - 0.404, 0.16], [0, 0, HALF_PI]),
  )
  const inner = w - 0.4
  const sw = inner / 3 - 0.01
  const sd = d - 0.24
  const seatZ = box.minZ + 0.02 + sd / 2
  const backZ = box.maxZ - 0.26
  const backY = 0.62
  const backD = 0.12
  for (let i = 0; i < 3; i++) {
    const x = box.minX + 0.2 + (i + 0.5) * (inner / 3)
    parts.push(
      fb('couchCushion', [x, 0.35, seatZ], [sw, 0.14, sd]),
      fb('couchCushion', [x, backY, backZ], [sw, 0.4, backD], [COUCH_BACK_TILT, 0, 0]),
    )
  }
  // Throw pillow in the left seat corner. Rotation about x by the back-cushion tilt; position solved from the
  // seat top (lowest edge), the armrest inner face (x) and the back cushion front plane (parallel rear face).
  const th = COUCH_BACK_TILT
  const s = Math.sin(th)
  const c = Math.cos(th)
  const [pw, ph, pd] = COUCH_PILLOW_SIZE
  const py = COUCH_SEAT_TOP + 0.001 + (ph / 2) * c + (pd / 2) * s
  const frontY = backY + (backD / 2) * s
  const frontZ = backZ - (backD / 2) * c
  const pz = frontZ + ((py - frontY) * s - (pd / 2 + COUCH_PILLOW_GAP)) / c
  const px = box.minX + 0.2 + COUCH_PILLOW_GAP + pw / 2
  parts.push(fb('couchPillow', [px, py, pz], COUCH_PILLOW_SIZE, [th, 0, 0]))
  // Task 1.1 (friend-art-upgrade): the seat, backrest, arms and seat cushions all have their undersides at or below 0.5 m, so those faces are never seen.
  return cullInvisibleFaces(parts, partGroupKey)
}

/** Ribbed crate: dark core, two slat rings per level that stick out on all four faces, lid, corner posts. */
export function crateParts(box: Aabb, height: number): Part[] {
  const { cx, cz, w, d } = centre(box)
  const parts: Part[] = [bx('woodDark', [cx, height / 2, cz], [w - 0.02, height - 0.02, d - 0.02])]
  const levels = Math.max(2, Math.floor(height / 0.15))
  const pitch = (height - 0.06) / levels
  for (let i = 0; i < levels; i++) {
    const y = 0.03 + pitch * (i + 0.5)
    const sh = pitch * 0.6
    parts.push(bx('crateWood', [cx, y, cz], [w + 0.02, sh, d - 0.02]), bx('crateWood', [cx, y, cz], [w - 0.02, sh, d + 0.02]))
  }
  parts.push(bx('crateSlat', [cx, height - 0.012, cz], [w, 0.024, d]))
  // Diagonal brace on the front face and hand-hold slots on both end faces.
  const brace = Math.hypot(w, height) * 0.8
  parts.push(
    bx('crateSlat', [cx, height / 2, box.maxZ + 0.016], [0.045, brace, 0.012], [0, 0, -Math.atan2(w, height)]),
    bx('bezel', [box.minX - 0.012, height * 0.62, cz], [0.012, 0.05, d * 0.4]),
    bx('bezel', [box.maxX + 0.012, height * 0.62, cz], [0.012, 0.05, d * 0.4]),
  )
  // Shipping-label panel (task 22.2): the crates stay wood-slatted and show the cardboard texture only on this 0.3 x 0.2 m panel on
  // the room-facing (-X) side, below the hand-hold. One tile spans the panel width, so the shipping label, the tape band and the
  // lower stencil text keep their proportions; the panel shows v 0..0.67 of the tile. It sticks out 0.016 m from the box side.
  const panelW = 0.3
  parts.push({ ...bx('crate', [box.minX - 0.014, height * 0.32, cz], [0.004, 0.2, panelW]), metricRepeat: panelW })
  const post = 0.05
  for (const px of [box.minX + post / 2 - 0.006, box.maxX - post / 2 + 0.006]) {
    for (const pz of [box.minZ + post / 2 - 0.006, box.maxZ - post / 2 + 0.006]) {
      parts.push(bx('crateSlat', [px, (height - 0.03) / 2, pz], [post, height - 0.03, post]))
    }
  }
  // Task 3.1 part A (visual-camera-polish): the crates are lower than 1.25 m, so every underside (slat rings, label panel, hand-holds) is never seen.
  return cullInvisibleFaces(cullFloorBottoms(parts), partGroupKey)
}

/** Desk clutter heights in metres (task 22.2 part B). */
export const MUG_BODY_H = 0.089
export const MUG_RIM_H = 0.006
/** Task 26.1: thickness of the coffee surface disc on the rim and of the stain disc on the desk top. */
export const MUG_COFFEE_H = 0.0012
export const MUG_STAIN_H = 0.001
export const NOTE_COVER_H = 0.006
export const NOTE_PAGE_H = 0.01
/**
 * Notepad centre relative to the desk centre (task 25.1). Matches the desk-notebook anchor in roomLayout.ts. The guest book (rug part)
 * moved 0.12 m toward the back so the rotated pad (footprint about 0.2 x 0.24 m) does not overlap it; the pencil moved with the pad.
 */
export const NOTE_DX = -0.58
export const NOTE_DZ = 0.02
/** Task 31.2: x offset from the desk centre of the loose cassette in front of the archive box (was 0.75). */
export const DESK_CASSETTE_DX = 0.82

/** Reception desk (front on the +z side; the two lamps are `deskLampParts`): panelled front, drawers, bell, book and archive box. */
export function deskParts(box: Aabb, height: number): Part[] {
  const { cx, cz, w, d } = centre(box)
  const top = height
  const f = box.maxZ
  // Task 1.1 (friend-art-upgrade): the desk top is at 0.9 m or less, so every underside is hidden; the cabinet top and the rear of the front panels lie inside the top slab and the body.
  return cullInvisibleFaces(cullFloorBottoms([
    wd('woodDark', [cx, (height - 0.06) / 2, cz], [w, height - 0.06, d]),
    wd('wood', [cx, top - 0.03, cz], [w + 0.1, 0.06, d + 0.1]),
    // Front: knee-space recess, drawer bank on the left, cabinet door on the right.
    bx('bezel', [cx, 0.45, f + 0.002], [1.1, 0.7, 0.004]),
    bx('wood', [cx - 1.0, 0.7, f + 0.006], [0.6, 0.22, 0.012]),
    bx('wood', [cx - 1.0, 0.4, f + 0.006], [0.6, 0.22, 0.012]),
    bx('wood', [cx + 1.0, 0.5, f + 0.006], [0.6, 0.7, 0.012]),
    bx('metal', [cx - 1.0, 0.7, f + 0.018], [0.14, 0.02, 0.02]),
    bx('metal', [cx - 1.0, 0.4, f + 0.018], [0.14, 0.02, 0.02]),
    bx('metal', [cx + 0.8, 0.5, f + 0.018], [0.02, 0.14, 0.02]),
    // Service bell and guest book.
    part('cylinderLow', 'metal', [cx + 0.1, top + 0.01, cz + 0.15], [0.1, 0.02, 0.1]),
    part('sphere', 'metal', [cx + 0.1, top + 0.03, cz + 0.15], [0.07, 0.04, 0.07]),
    bx('rug', [cx - 0.6, top + 0.015, cz - 0.22], [0.28, 0.03, 0.2]),
    bx('tapeLabel', [cx - 0.6, top + 0.032, cz - 0.22], [0.25, 0.004, 0.17]),
    // Archive box with upright tapes.
    { ...bx('crate', [cx + 0.5, top + 0.1, cz], [0.4, 0.2, 0.3]), metricRepeat: 0.4 },
    bx('crateSlat', [cx + 0.5, top + 0.2, cz + 0.14], [0.42, 0.02, 0.02]),
    bx('spineA', [cx + 0.4, top + 0.22, cz], [0.03, 0.19, 0.1]),
    bx('spineB', [cx + 0.45, top + 0.22, cz], [0.03, 0.19, 0.1]),
    bx('spineC', [cx + 0.5, top + 0.22, cz], [0.03, 0.19, 0.1]),
    bx('spineA', [cx + 0.55, top + 0.22, cz], [0.03, 0.19, 0.1]),
    // Coffee mug (low-segment cylinder with a handle), a notepad with a pencil and a loose tape.
    // Mug (task 22.2 part B): body 0.089 m tall plus a lighter ceramic rim ring 0.006 m tall on top (total 0.095 m, as before).
    part('cylinderLow', 'mug', [cx + 0.95, top + MUG_BODY_H / 2, cz - 0.1], [0.08, MUG_BODY_H, 0.08]),
    part('cylinderLow', 'mugRim', [cx + 0.95, top + MUG_BODY_H + MUG_RIM_H / 2, cz - 0.1], [0.084, MUG_RIM_H, 0.084]),
    bx('mug', [cx + 0.95 + 0.048, top + 0.04, cz - 0.1], [0.014, 0.05, 0.016]),
    // Task 26.1: a dark coffee surface resting on the glazed rim (the lighter rim reads as the highlight), and a translucent
    // coffee ring stain on the desk top beside the mug. Both are flat 8-sided discs (32 triangles each) and touch no other part.
    part('cylinderLow', 'coffee', [cx + 0.95, top + MUG_BODY_H + MUG_RIM_H + MUG_COFFEE_H / 2, cz - 0.1], [0.07, MUG_COFFEE_H, 0.07]),
    part('cylinderLow', 'coffeeStain', [cx + 0.95 - 0.02, top + MUG_STAIN_H / 2, cz - 0.1 + 0.095], [0.085, MUG_STAIN_H, 0.085]),
    // Notepad (task 22.2 part B): a grain-textured cover under a ruled page block (deskDetail cells), both rotated 0.25 rad;
    // the spiral strip rests on the page along its top edge. One tile of deskDetail spans DESK_DETAIL_TILE_M metres.
    {
      ...bx('notebookCover', [cx + NOTE_DX, top + NOTE_COVER_H / 2, cz + NOTE_DZ], [0.15, NOTE_COVER_H, 0.21], [0, 0.25, 0]),
      metricRepeat: DESK_DETAIL_TILE_M,
      metricAspect: DESK_DETAIL_ASPECT,
    },
    {
      ...bx('paper', [cx + NOTE_DX, top + NOTE_COVER_H + NOTE_PAGE_H / 2, cz + NOTE_DZ], [0.14, NOTE_PAGE_H, 0.2], [0, 0.25, 0]),
      metricRepeat: DESK_DETAIL_TILE_M,
      metricAspect: DESK_DETAIL_ASPECT,
      metricOffset: [DESK_DETAIL_TILE_M / 2, 0],
    },
    bx('metal', [cx + NOTE_DX - 0.0243, top + NOTE_COVER_H + NOTE_PAGE_H + 0.003, cz + NOTE_DZ - 0.095], [0.15, 0.006, 0.008], [0, 0.25, 0]),
    part('cylinderLow', 'spineC', [cx + NOTE_DX + 0.25, top + 0.006, cz + NOTE_DZ + 0.2], [0.01, 0.16, 0.01], [0, 0.5, HALF_PI]),
    // Task 31.2: moved from cx + 0.75 to cx + 0.82 so the rotated cassette clears the archive box (its back corner used to poke 0.01 m into it).
    deskTape([cx + DESK_CASSETTE_DX, top + 0.015, cz + 0.2], [0.19, 0.03, 0.1], [0, -0.5, 0]),
    // Two loose tapes with labels.
    deskTape([cx - 0.2, top + 0.015, cz + 0.05], [0.19, 0.03, 0.1]),
    deskTape([cx - 0.2, top + 0.045, cz + 0.05], [0.19, 0.03, 0.1]),
    bx('tapeLabel', [cx - 0.2, top + 0.0605, cz + 0.05], [0.1, 0.002, 0.06]),
  ]), partGroupKey)
}

// ---------------------------------------------------------------------------------------------
// FOR J. evidence case (visual-camera-polish 3.1 part B)
// ---------------------------------------------------------------------------------------------

/**
 * Dimensions in metres of the FOR J. evidence case that stands on the reception desk top. Footprint 0.30 x 0.20 m, 0.116 m tall without the corner
 * straps (0.118 with them). The label is 0.168 x 0.108 m (56 x 36 px of the cabinetAndManualDetail atlas at 3 mm per px).
 */
export const FOR_J_CASE = Object.freeze({
  width: 0.3,
  depth: 0.2,
  bodyH: 0.068,
  seamH: 0.008,
  /** The seam band is wider than the body and the lid by this much on every side, so it reads as a dark gasket line. */
  seamOutset: 0.002,
  lidH: 0.04,
  strapSize: 0.024,
  strapH: 0.118,
  /** Each corner strap sticks out of the two outer faces of its corner by this much. */
  strapOutset: 0.003,
  clasp: Object.freeze({ w: 0.036, h: 0.052, d: 0.008, y: 0.056, embed: 0.002 }),
  latch: Object.freeze({ w: 0.02, h: 0.02, d: 0.01, y: 0.036 }),
  labelW: 0.168,
  labelD: 0.108,
  labelH: 0.002,
  /** The glow rim extends this far past the label on every side. */
  glowMargin: 0.008,
  /** The glow plane floats this far above the lid top, under the label. */
  glowLift: 0.0005,
})

/**
 * The FOR J. case (replaces the single flat `forJGlow` plane that hung in front of the desk lip). Cheap boxes only, drawn in six groups:
 *  - `body` (woodDark, metric grain) and `lid` (wood, metric grain) with a dark `seam` band between them, a hair wider than both;
 *  - four dark `strap`s on the vertical corner edges, the same `trim` material and cull set as the seam, so the five share one draw call;
 *  - a brass `clasp` plate across the seam on the front (-z, the player side) and a brass `latch` tab below it, one draw call;
 *  - the `label`: a 2 mm box on `cabinetPanel` whose top face shows the FOR J. window of cabinetAndManualDetail (rotated half a turn about y
 *    so the text reads upright from the front, where the player stands); its flat edges sample the cream `plain` swatch;
 *  - the `glow` rim: one 2-triangle plane in the shared `forJGlow` material under the label, slightly larger, so a thin cream rim frames it.
 * The case rests on the desk top (bottom at the desk height) inside the desk Collider. Removed faces are only ones no camera can see: the bottoms
 * (all at or below CAMERA_MIN_Y = 1.25), the body top and the lid bottom (both covered by the wider seam band), and the back of the clasp and latch
 * (inside or flush with the case front). 96 triangles, 6 draw calls.
 */
export function forJCaseParts(): Part[] {
  const desk = ROOM.props.find((p) => p.id === 'reception-desk')
  const target = ROOM.props.find((p) => p.id === SECRET_BOX_ID)
  if (!desk || !target) throw new Error('Missing desk or FOR J. prop')
  const k = FOR_J_CASE
  const TOP = 2
  const BOTTOM = 3
  const BACK = 4
  const x = (target.box.minX + target.box.maxX) / 2
  const y0 = desk.height
  const front = desk.box.minZ - 0.01
  const z = front + k.depth / 2
  const bodyTop = y0 + k.bodyH
  const lidBottom = bodyTop + k.seamH
  const lidTop = lidBottom + k.lidH
  const tag = (role: ForJRole, p: Part, hidden?: readonly number[]): Part => ({ ...p, forJRole: role, ...(hidden ? { hiddenFaces: hidden } : {}) })
  const parts: Part[] = [
    tag('body', wd('woodDark', [x, y0 + k.bodyH / 2, z], [k.width, k.bodyH, k.depth]), [TOP, BOTTOM]),
    tag('seam', bx('trim', [x, bodyTop + k.seamH / 2, z], [k.width + 2 * k.seamOutset, k.seamH, k.depth + 2 * k.seamOutset]), [BOTTOM]),
    tag('lid', wd('wood', [x, lidBottom + k.lidH / 2, z], [k.width, k.lidH, k.depth]), [BOTTOM]),
  ]
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const px = x + sx * (k.width / 2 + k.strapOutset - k.strapSize / 2)
      const pz = z + sz * (k.depth / 2 + k.strapOutset - k.strapSize / 2)
      parts.push(tag('strap', bx('trim', [px, y0 + k.strapH / 2, pz], [k.strapSize, k.strapH, k.strapSize]), [BOTTOM]))
    }
  }
  const cl = k.clasp
  const la = k.latch
  parts.push(
    tag('clasp', bx('brass', [x, y0 + cl.y + cl.h / 2, front - cl.d / 2 + cl.embed], [cl.w, cl.h, cl.d]), [BOTTOM, BACK]),
    tag('latch', bx('brass', [x, y0 + la.y + la.h / 2, front - la.d / 2], [la.w, la.h, la.d]), [BOTTOM, BACK]),
    tag('label', {
      ...bx('cabinetPanel', [x, lidTop + k.labelH / 2, z], [k.labelW, k.labelH, k.labelD], [0, Math.PI, 0]),
      atlas: { rect: detailUvRect(FOR_J_LABEL_REGIONS.label), faces: [TOP], plain: detailUvRect(FOR_J_LABEL_REGIONS.plain) },
    }, [BOTTOM]),
    tag('glow', part('plane', 'forJGlow', [x, lidTop + k.glowLift, z], [k.labelW + 2 * k.glowMargin, k.labelD + 2 * k.glowMargin, 1], [-HALF_PI, 0, 0])),
  )
  return parts
}

// ---------------------------------------------------------------------------------------------
// Record player (task 33.1): walnut audio console with a Hi-Fi turntable. Station-free, world interactable "record-player".
// Front faces +z at box.maxZ. Three addressable groups: static (console, plinth, controls, cradle), platter (spins about the
// spindle axis) and tonearm (two poses). Task 33.3 spins the platter and switches the pose; nothing here animates.
// ---------------------------------------------------------------------------------------------

/** BoxGeometry face index of the +y (upward) face. */
const BOX_FACE_TOP = 2

export interface TurntableState {
  /** True while a track plays: the tonearm sits on the record and the display shows its emerald tone. */
  playing: boolean
}

/** 12-inch record: 0.30 m diameter. */
export const TURNTABLE_PLATTER_DIAMETER = 0.3
/** Height of the console body top slab above the floor, and the plinth, deck plate and record tops. */
export const TURNTABLE_CABINET_TOP = 0.62
const TT_FOOT_H = 0.012
const TT_PLINTH_H = 0.05
const TT_DECK_T = 0.004
const TT_RECORD_T = 0.012
/** Top of the brushed steel deck plate: the surface everything on the turntable rests on. */
export const TURNTABLE_DECK_Y = TURNTABLE_CABINET_TOP + TT_FOOT_H + TT_PLINTH_H + TT_DECK_T
/** Height of the tonearm tube above the floor and the tube length from the pivot to the headshell. */
const TT_ARM_Y = TURNTABLE_DECK_Y + 0.026
const TT_ARM_TUBE = 0.27
/** Tonearm yaw about the pivot post, measured from +x toward +z in the floor plane: parked on the cradle, and on the record groove. */
export const TURNTABLE_ARM_ANGLE = Object.freeze({ stopped: (125 * Math.PI) / 180, playing: (157.5 * Math.PI) / 180 })
/** Platter speed: a 12-inch LP turns at 33 1/3 RPM. */
export const TURNTABLE_RPM = 100 / 3
/** The same speed in radians per second (about 3.49). */
export const TURNTABLE_SPIN_RAD_PER_SEC = (TURNTABLE_RPM * 2 * Math.PI) / 60

/**
 * Platter angle after `dt` seconds (task 33.3). It advances only while a track plays and motion is allowed; stopped or under reduced
 * motion the angle is returned unchanged (the platter simply stays where it is). `dt` is clamped to `maxDt` so a long stall never jumps.
 */
export function advancePlatterAngle(angle: number, dt: number, playing: boolean, reducedMotion: boolean, maxDt = 0.1): number {
  if (!playing || reducedMotion || !(dt > 0)) return angle
  return (angle + TURNTABLE_SPIN_RAD_PER_SEC * Math.min(dt, maxDt)) % (2 * Math.PI)
}

/** Distance from the pivot to the stylus along the arm, in metres. */
const TT_STYLUS_T = 0.3

/** Fixed points of the turntable in world coordinates, derived from the console footprint. */
export function turntableLayout(box: Aabb) {
  const { cx, cz, w, d } = centre(box)
  const pz = cz + 0.01 // plinth centre z
  return {
    /** Platter axis at deck height: the centre the platter group spins about. */
    spindle: [cx - 0.12, TURNTABLE_DECK_Y, pz] as Vec3,
    /** Tonearm base post at deck height. */
    pivot: [cx + 0.28, TURNTABLE_DECK_Y, pz - 0.145] as Vec3,
    cx,
    cz,
    pz,
    w,
    d,
  }
}

/** Stylus position (x, z) of the tonearm in a pose: used by tests to check it rests on the cradle side or on the record. */
export function turntableStylusXZ(box: Aabb, state: TurntableState): readonly [number, number] {
  const { pivot } = turntableLayout(box)
  const a = state.playing ? TURNTABLE_ARM_ANGLE.playing : TURNTABLE_ARM_ANGLE.stopped
  return [pivot[0] + TT_STYLUS_T * Math.cos(a), pivot[2] + TT_STYLUS_T * Math.sin(a)]
}

/**
 * The record player in three groups. `platter` parts are LOCAL to the spindle (the group is placed at `spindle` and rotated about y),
 * `static` and `tonearm` parts are in world coordinates. `turntableParts` merges them into world coordinates for counting and tests.
 */
export function turntableGroups(box: Aabb, state: TurntableState = { playing: false }) {
  const asm = turntableAssembly(box, state)
  const tag = (g: NonNullable<Part['turntableGroup']>, parts: Part[]): Part[] => parts.map((p) => ({ ...p, turntableGroup: g }))
  const { cx, cz, w, d } = asm.L
  const top = TURNTABLE_CABINET_TOP

  // Walnut console: kick plinth, two side panels, back, top slab, a middle shelf and four LP sleeves in the lower bay.
  const cabinet: Part[] = [
    wd('woodDark', [cx, 0.03, cz + 0.01], [w - 0.04, 0.06, d - 0.06]),
    wd('woodDark', [box.minX + 0.02, 0.32, cz], [0.04, 0.52, d]),
    wd('woodDark', [box.maxX - 0.02, 0.32, cz], [0.04, 0.52, d]),
    wd('woodDark', [cx, 0.32, box.minZ + 0.01], [w - 0.08, 0.52, 0.02]),
    wd('woodDark', [cx, top - 0.02, cz], [w, 0.04, d]),
    wd('woodDark', [cx, 0.4, box.minZ + 0.02 + (d - 0.06) / 2], [w - 0.08, 0.02, d - 0.06]),
  ]
  const sleeveMats = ['spineA', 'spineB', 'spineC', 'cardboardDark'] as const
  sleeveMats.forEach((m, i) =>
    cabinet.push(bx(m, [box.minX + 0.06 + i * 0.022, 0.215, box.minZ + 0.185], [0.018, 0.31, 0.31], i === 3 ? [0, 0, 0.14] : undefined)),
  )

  return {
    static: tag('static', cullFloorBottoms([...cabinet, ...asm.feet, ...asm.controls, asm.cradle])),
    platter: tag('platter', asm.platter),
    tonearm: tag('tonearm', asm.tonearm),
    spindle: asm.L.spindle,
    pivot: asm.L.pivot,
  }
}

/**
 * The turntable assembly on top of a console or table top at `TURNTABLE_CABINET_TOP` (task 34.1 split it out of `turntableGroups` unchanged): isolation feet,
 * plinth, brushed steel deck, display, pitch slider and power button, cradle, tonearm in its pose and the 24-segment platter group (local to the spindle).
 * `box` is the footprint the assembly is sized to (the whole console in 33.1, the left 0.9 m of the Hi-Fi table in 34.1). Parts are untagged.
 */
function turntableAssembly(box: Aabb, state: TurntableState) {
  const L = turntableLayout(box)
  const { cx, pz, w, d } = L
  const top = TURNTABLE_CABINET_TOP
  const plinthW = w - 0.06
  const plinthD = d - 0.05
  const plinthY0 = top + TT_FOOT_H
  const deckY = TURNTABLE_DECK_Y

  // Isolation feet, plinth, deck plate and controls.
  const feet = ([-1, 1] as const).flatMap((sx) =>
    ([-1, 1] as const).map((sz) => bx('bezel', [cx + sx * (plinthW / 2 - 0.04), top + TT_FOOT_H / 2, pz + sz * (plinthD / 2 - 0.04)], [0.03, TT_FOOT_H, 0.03])),
  )
  const steel = { rect: FIXTURE_STEEL_UV, faces: [BOX_FACE_TOP], plain: FIXTURE_STEEL_UV }
  // Task 35.1: the pitch slider and power button sit 0.02 m inside the deck edge, so a narrower section (0.8 m) keeps them on the deck; for the 0.9 m and wider sections this is the old 0.37.
  const sliderX = cx + Math.min(0.37, (w - 0.1) / 2 - 0.02)
  const controls: Part[] = [
    wd('woodDark', [cx, plinthY0 + TT_PLINTH_H / 2, pz], [plinthW, TT_PLINTH_H, plinthD]),
    { ...bx('fixtureHousing', [cx, deckY - TT_DECK_T / 2, pz], [w - 0.1, TT_DECK_T, d - 0.09]), atlas: steel },
    // Track-indicator display: dark bezel with an emissive window (basic material, no light), amber idle and emerald while playing.
    bx('bezel', [cx + 0.24, deckY + 0.003, pz + 0.145], [0.1, 0.006, 0.04]),
    bx(state.playing ? 'trackDisplayOn' : 'trackDisplay', [cx + 0.24, deckY + 0.0075, pz + 0.145], [0.08, 0.003, 0.026]),
    // Pitch slider (silver knob in a dark slot) and the round power button.
    bx('bezel', [sliderX, deckY + 0.0015, pz], [0.012, 0.003, 0.1]),
    bx('labelSlot', [sliderX, deckY + 0.007, pz + 0.02], [0.022, 0.008, 0.012]),
    part('cylinderLow', 'metal', [sliderX, deckY + 0.006, pz + 0.16], [0.026, 0.012, 0.026]),
  ]

  // Tonearm in the chosen pose, pivoting about the base post. dir = (cos a, sin a) in (x, z); a box along local x is rotated by -a about y.
  const a = state.playing ? TURNTABLE_ARM_ANGLE.playing : TURNTABLE_ARM_ANGLE.stopped
  const [px, , pvz] = L.pivot
  const along = (t: number, y: number): Vec3 => [px + t * Math.cos(a), y, pvz + t * Math.sin(a)]
  const armRot: Vec3 = [0, -a, 0]
  const tonearm: Part[] = [
    part('cylinderLow', 'tapeSlotMetal', [px, deckY + 0.011, pvz], [0.04, 0.022, 0.04]),
    bx('tapeSlotMetal', along(TT_ARM_TUBE / 2, TT_ARM_Y), [TT_ARM_TUBE, 0.008, 0.008], armRot),
    bx('tapeSlotMetal', along(-0.025, TT_ARM_Y), [0.05, 0.007, 0.007], armRot),
    bx('metal', along(-0.065, TT_ARM_Y), [0.03, 0.022, 0.022], armRot),
    // Headshell (angled 15 degrees off the arm) and the cartridge under it, whose stylus touches the record in the playing pose.
    bx('tapeSlotMetal', along(TT_ARM_TUBE + 0.02, TT_ARM_Y + 0.001), [0.04, 0.006, 0.016], [0, -a - 0.26, 0]),
    bx('bezel', along(TT_STYLUS_T, TT_ARM_Y - 0.008), [0.016, 0.012, 0.012], armRot),
  ]
  // Cradle: a small post that holds the arm tube in the stopped pose, centred under the tube at that pose.
  const rest = TURNTABLE_ARM_ANGLE.stopped
  const cradle = bx('metal', [px + (TT_ARM_TUBE) * Math.cos(rest), deckY + 0.011, pvz + TT_ARM_TUBE * Math.sin(rest)], [0.014, 0.022, 0.014])

  // Platter group, local to the spindle axis: 0.30 m vinyl, a thin coloured label disc on top and the spindle.
  const platter: Part[] = [
    part('platter', 'vinyl', [0, TT_RECORD_T / 2, 0], [TURNTABLE_PLATTER_DIAMETER, TT_RECORD_T, TURNTABLE_PLATTER_DIAMETER]),
    part('disc', 'recordLabel', [0, TT_RECORD_T + 0.002, 0], [0.1, 0.1, 1], [-HALF_PI, 0, 0]),
    part('cylinderLow', 'metal', [0, TT_RECORD_T + 0.01, 0], [0.006, 0.016, 0.006]),
  ]

  return { L, feet, controls, cradle, platter, tonearm }
}

/** Whole record player in world coordinates (platter at rest, angle 0). `box` is the console footprint, front at +z. */
export function turntableParts(box: Aabb, state: TurntableState = { playing: false }): Part[] {
  const g = turntableGroups(box, state)
  return [...g.static, ...offset(g.platter, g.spindle), ...g.tonearm]
}

// ---------------------------------------------------------------------------------------------
// Two-tier Hi-Fi console (task 35.1; it replaces the single-tier listening table of 34.1, same prop id 'record-player', footprint, anchor and
// line-of-sight box). Four steel corner posts carry a walnut top slab and a lower shelf. Top tier, left to right as the player sees it: the turntable
// assembly under an open clear acrylic dust cover, the NOW PLAYING jacket stand, two scattered cassettes and a small brass desk lamp.
// Lower tier: a wire LP rack, a silver stereo receiver on a short stack of records, and a wooden crate of vertical records. Warm LED accent bar and
// additive tabletop glow as in 34.1. Parts are built in the prop-local frame (footprint centred on the origin, front toward +z) and placed with Faced.
// In the local frame +x is the player's right. Nothing here is a light and no part uses a new texture.
// ---------------------------------------------------------------------------------------------

export interface HifiState extends TurntableState {
  /** Selected catalog track: 0..3 are the four records, anything else (4 = STOP, or none yet) shows the neutral jacket. */
  track: number
}

/** The four record colours (#16a34a, #e11d48, #38bdf8, #f59e0b) in catalog order, and the neutral jacket for STOP. */
export const NOW_PLAYING_COLOURS = Object.freeze(['#16a34a', '#e11d48', '#38bdf8', '#f59e0b'] as const)
export const NOW_PLAYING_NEUTRAL = '#3a3d46'
export const HIFI_SLEEVE_MATERIALS = Object.freeze(['sleeveGreen', 'sleeveRose', 'sleeveSky', 'sleeveAmber'] as const)

const isRecordTrack = (track: number): boolean => Number.isInteger(track) && track >= 0 && track < NOW_PLAYING_COLOURS.length

/** Colour of the NOW PLAYING jacket: the track colour for tracks 0..3, a neutral dark grey for STOP (4) and for anything else. */
export function nowPlayingColour(track: number): string {
  return isRecordTrack(track) ? NOW_PLAYING_COLOURS[track] : NOW_PLAYING_NEUTRAL
}

/** Shared flat-colour material of the jacket for a track (one material per colour; STOP uses the neutral one). */
export function nowPlayingMaterial(track: number): MaterialKey {
  return isRecordTrack(track) ? HIFI_SLEEVE_MATERIALS[track] : 'sleeveNeutral'
}

export const HIFI_TABLE_W = 1.25
export const HIFI_TABLE_D = 0.45
/** Width of the left section the turntable assembly and its dust cover are sized to; the jacket stand, cassettes and lamp share the rest of the top. */
export const HIFI_TURNTABLE_SECTION_W = 0.8
/** The top slab stops this far short of the front of the posts, so the LED bar sits inside the footprint. */
const HIFI_SLAB_FRONT_INSET = 0.012
/** Frame: steel corner post section, top slab and shelf thickness, lower-tier surface height and the steel front lip of the shelf. */
export const HIFI_FRAME = Object.freeze({ post: 0.03, slabT: 0.04, shelfT: 0.02, shelfTop: 0.1, lipH: 0.024, lipD: 0.012 })
/** NOW PLAYING jacket: a 0.20 m square sleeve leaning back 0.30 rad on a small easel. */
export const HIFI_JACKET = Object.freeze({ size: 0.2, thickness: 0.004, lean: -0.3, baseW: 0.24, baseD: 0.09, baseT: 0.012, legW: 0.04, legH: 0.17, legT: 0.008 })
/** The LED bar and the glow disc: 2 mm lift of the disc above the table top. */
export const HIFI_GLOW_LIFT = 0.002
export const HIFI_LED = Object.freeze({ h: 0.014, d: 0.01, inset: 0.1 })
/**
 * Open acrylic dust cover: a thin five-panel lid (top, front and two sides; open at the back and the bottom) hinged on the back of the plinth, `hingeZ` from the
 * footprint centre. Closed it is `width` x `height` x `length`; it is propped open by `open` radians (60 degrees) about the hinge line, so its front edge is raised and the
 * panel stands well above the platter and the tonearm. Hinge brackets of 16 x 30 x 20 mm stand on the plinth top just inside the side panels.
 */
export const HIFI_LID = Object.freeze({ width: 0.75, length: 0.24, height: 0.1, t: 0.003, open: (60 * Math.PI) / 180, hingeZ: -0.1 })
/** Audio cassette size (x, y, z): about 11 x 1.7 x 7 cm. */
export const HIFI_CASSETTE: Vec3 = [0.11, 0.017, 0.07]
/** Wire rack: x centre from the footprint centre, outer width, rod section, rod height and the z of its back and front rods; 12 LP sleeves packed 10.8 mm apart. */
export const HIFI_RACK = Object.freeze({ x: -0.4, w: 0.34, rod: 0.006, h: 0.14, zBack: 0.03, zFront: 0.17, sleeves: 12, size: 0.31, thickness: 0.01, pitch: 0.0108, firstZ: 0.0415 })
/** Silver receiver on a short stack of flat records, x and z of its centre from the footprint centre. */
export const HIFI_RECEIVER = Object.freeze({ x: -0.01, z: 0.035, w: 0.4, d: 0.27, h: 0.08, stack: 2, stackT: 0.008, stackSize: 0.31 })
/** Weathered record crate (right end of the lower tier): 10 vertical records 10.8 mm apart between the back and front boards. */
export const HIFI_RECORD_CRATE = Object.freeze({ x: 0.41, w: 0.34, z0: 0.01, z1: 0.15, board: 0.012, records: 10, size: 0.3, thickness: 0.01, pitch: 0.0108 })

/** Muted LP sleeve colours for the instanced rack, stack and crate records. */
export const HIFI_RECORD_PALETTE = Object.freeze(['#b4523c', '#3c6e8f', '#c9a23c', '#4f7a52', '#7a4a78', '#d8d0bc', '#8a3a3a', '#2f4a6e', '#c27a3a', '#5a5f66'])

/** Small deterministic generator (mulberry32): the same seed always gives the same sequence in [0, 1). */
function seededRandom(seed: number): () => number {
  let a = seed | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** `count` palette colours from `seed`, never the same colour twice in a row. Pure and deterministic. */
export function hifiRecordColours(count: number, seed: number): string[] {
  const rnd = seededRandom(seed)
  const out: string[] = []
  for (let i = 0; i < count; i++) {
    let c = HIFI_RECORD_PALETTE[Math.floor(rnd() * HIFI_RECORD_PALETTE.length)]
    if (c === out[i - 1]) c = HIFI_RECORD_PALETTE[(HIFI_RECORD_PALETTE.indexOf(c) + 1) % HIFI_RECORD_PALETTE.length]
    out.push(c)
  }
  return out
}

/** A thin flat sleeve of `size` standing on `baseY`, bottom edge at local z `contactZ`, leaning about x by `lean`. It rests exactly on `baseY`. */
function leaningSleeve(mat: MaterialKey, role: HifiRole, x: number, contactZ: number, baseY: number, size: number, thickness: number, lean: number): Part {
  const c = Math.cos(lean)
  const s = Math.sin(lean)
  const y = baseY + (size / 2) * c + (thickness / 2) * Math.abs(s)
  const z = contactZ + (size / 2) * s
  const p = bx(mat, [x, y, z], [size, size, thickness], lean === 0 ? undefined : [lean, 0, 0])
  return { ...p, hifiRole: role }
}

/** An instanced record or sleeve: a box on the white `sleeveTint` material with its own colour (one InstancedMesh for all of them). */
const tinted = (role: HifiRole, pos: Vec3, scale: Vec3, colour: string, rot?: Vec3): Part => ({ ...bx('sleeveTint', pos, scale, rot), colour, hifiRole: role })

/**
 * The two-tier console in three groups like `turntableGroups` (`static`, `platter` local to the spindle, `tonearm`), in the prop-local frame. `box` is the local
 * footprint (1.25 x 0.45 m, front at +z). `wallBack` drops the back (-z) faces of the posts and the top slab when the prop's back lies on a wall plane.
 */
export function hifiTableGroups(box: Aabb, state: HifiState = { playing: false, track: 4 }, wallBack = false, placement?: PartFrame) {
  const { cx, cz, w, d } = centre(box)
  const top = TURNTABLE_CABINET_TOP
  const F = HIFI_FRAME
  const LS = F.shelfTop
  const front = box.maxZ
  const tag = (g: NonNullable<Part['turntableGroup']>, parts: Part[]): Part[] => parts.map((p) => ({ ...p, turntableGroup: g }))
  const role = (r: HifiRole, parts: Part[]): Part[] => parts.map((p) => ({ ...p, hifiRole: r }))
  const steelAtlas = { rect: FIXTURE_STEEL_UV, faces: [BOX_FACE_TOP], plain: FIXTURE_STEEL_UV }
  const steel = (pos: Vec3, scale: Vec3): Part => ({ ...bx('fixtureHousing', pos, scale), atlas: steelAtlas })

  // The turntable assembly (33.1) on the left 0.8 m of the top.
  const ttBox: Aabb = { minX: box.minX + 0.025, maxX: box.minX + 0.025 + HIFI_TURNTABLE_SECTION_W, minZ: box.minZ, maxZ: box.maxZ }
  const asm = turntableAssembly(ttBox, state)

  // Frame: four steel corner posts, the walnut top slab (12 mm short of the front), the walnut lower shelf and its steel front lip.
  const slabD = d - HIFI_SLAB_FRONT_INSET
  const postH = top - F.slabT
  const shelfBack = box.minZ + F.post
  const shelfFront = front - F.lipD
  let frame: Part[] = role('frame', [
    ...([-1, 1] as const).flatMap((sx) =>
      ([-1, 1] as const).map((sz) => steel([cx + sx * (w / 2 - F.post / 2), postH / 2, cz + sz * (d / 2 - F.post / 2)], [F.post, postH, F.post])),
    ),
    wd('woodDark', [cx, top - F.slabT / 2, cz - HIFI_SLAB_FRONT_INSET / 2], [w, F.slabT, slabD]),
    wd('woodDark', [cx, LS - F.shelfT / 2, (shelfBack + shelfFront) / 2], [w - 2 * F.post, F.shelfT, shelfFront - shelfBack]),
    steel([cx, LS - F.lipH / 2, front - F.lipD / 2], [w - 2 * F.post, F.lipH, F.lipD]),
  ])
  if (wallBack) frame = cullLocalBack(frame, box.minZ)

  // Front LED accent bar: on the front face of the top slab, 2 mm embedded and 8 mm proud, inside the footprint. Two materials, swapped per state.
  const led: Part = {
    ...bx(state.playing ? 'hifiLedOn' : 'hifiLedOff', [cx, top - 0.02, front - HIFI_SLAB_FRONT_INSET - 0.002 + HIFI_LED.d / 2], [w - 2 * HIFI_LED.inset, HIFI_LED.h, HIFI_LED.d]),
    hifiRole: 'led',
  }

  // Open dust cover: closed panels in a frame at the hinge line, rotated about x so that the front edge rises by `open`.
  const Lid = HIFI_LID
  const hingeY = top + TT_FOOT_H + TT_PLINTH_H
  const hingeZ = cz + Lid.hingeZ
  const panel = (pos: Vec3, scale: Vec3): Part => bx('hifiDustCover', pos, scale)
  const closedLid: Part[] = [
    panel([0, Lid.height, Lid.length / 2], [Lid.width - 2 * Lid.t, Lid.t, Lid.length]),
    panel([0, Lid.height / 2, Lid.length - Lid.t / 2], [Lid.width - 2 * Lid.t, Lid.height, Lid.t]),
    ...([-1, 1] as const).map((s) => panel([s * (Lid.width / 2 - Lid.t / 2), Lid.height / 2, Lid.length / 2], [Lid.t, Lid.height, Lid.length])),
  ]
  const brackets = ([-1, 1] as const).map((s) => bx('metal', [asm.L.cx + s * 0.362, hingeY + 0.015, hingeZ], [0.016, 0.03, 0.02]))
  const cover = role('cover', [...tiltX(closedLid, [asm.L.cx, hingeY, hingeZ], -Lid.open), ...brackets])

  // NOW PLAYING jacket stand to the right of the turntable: base plate, a back leg and the leaning jacket in the active track colour.
  const J = HIFI_JACKET
  const standCx = ttBox.maxX + 0.16
  const baseZ0 = cz - J.baseD / 2
  const jacketTop = top + J.baseT
  const contactZ = baseZ0 + J.baseD - 0.02
  const legBottomZ = contactZ - 0.065
  const legTopZ = contactZ + (J.size - 0.03) * Math.sin(J.lean) - 0.004
  const legLean = Math.atan2(legTopZ - legBottomZ, J.legH)
  const stand: Part[] = role('stand', [
    bx('woodDark', [standCx, top + J.baseT / 2, cz], [J.baseW, J.baseT, J.baseD]),
    bx('woodDark', [standCx, jacketTop + (J.legH / 2) * Math.cos(legLean) + (J.legT / 2) * Math.abs(Math.sin(legLean)), legBottomZ + (J.legH / 2) * Math.sin(legLean)], [J.legW, J.legH, J.legT], [legLean, 0, 0]),
  ])
  const jacket = leaningSleeve(nowPlayingMaterial(state.track), 'jacket', standCx, contactZ, jacketTop, J.size, J.thickness, J.lean)

  // Two scattered audio cassettes (the vhsShell-mapped cassette box) lying on the top.
  const [cw, ch, cd] = HIFI_CASSETTE
  const cassette = (mat: 'tapeBlack' | 'tapeBlue', x: number, y0: number, z: number, yaw: number): Part => ({
    ...bx(mat, [x, y0 + ch / 2, z], [cw, ch, cd], [0, yaw, 0]),
    metricRepeat: cw,
    cassette: true,
    hifiRole: 'cassette',
  })
  const cassettes: Part[] = [
    cassette('tapeBlack', cx + 0.3, top, cz + 0.15, 0.25),
    cassette('tapeBlue', cx + 0.44, top, cz + 0.16, -0.35),
  ]

  // Small brass desk lamp (base, stem, dark shade, emissive amber bulb). No light: the bulb is a MeshBasicMaterial.
  const lampX = cx + 0.505
  const lampZ = cz - 0.13
  const lamp: Part[] = role('lamp', [
    part('cylinderLow', 'brass', [lampX, top + 0.006, lampZ], [0.07, 0.012, 0.07]),
    bx('brass', [lampX, top + 0.077, lampZ], [0.01, 0.13, 0.01]),
    part('cone', 'hifiLampShade', [lampX, top + 0.16, lampZ], [0.11, 0.06, 0.11]),
    bx('hifiLampBulb', [lampX, top + 0.15, lampZ], [0.025, 0.025, 0.025]),
  ])

  // Lower tier, left: wire basket rack (six thin steel rods) holding 12 tightly packed LP sleeves in seeded colours.
  const R = HIFI_RACK
  const rackCx = cx + R.x
  const rod = (pos: Vec3, scale: Vec3): Part => bx('metal', pos, scale)
  const rack: Part[] = role('rack', [
    ...([-1, 1] as const).flatMap((sx) => [R.zBack, R.zFront].map((z) => rod([rackCx + sx * (R.w / 2 - R.rod / 2), LS + R.h / 2, cz + z], [R.rod, R.h, R.rod]))),
    ...[R.zBack, R.zFront].map((z) => rod([rackCx, LS + R.h - R.rod / 2, cz + z], [R.w - 2 * R.rod, R.rod, R.rod])),
  ])
  const rackColours = hifiRecordColours(R.sleeves, 3501)
  const rackSleeves: Part[] = rackColours.map((c, i) => tinted('rackSleeve', [rackCx, LS + R.size / 2, cz + R.firstZ + i * R.pitch], [R.size, R.size, R.thickness], c))

  // Lower tier, centre: silver 1990s receiver on a short stack of flat records. The dial and the display are bright while a track plays and dim while stopped.
  const X = HIFI_RECEIVER
  const rx = cx + X.x
  const rz = cz + X.z
  const stackColours = hifiRecordColours(X.stack, 3502)
  const stackYaw = [0.05, -0.04]
  const stack: Part[] = stackColours.map((c, i) => tinted('stack', [rx, LS + X.stackT * (i + 0.5), rz - 0.005], [X.stackSize, X.stackT, X.stackSize], c, [0, stackYaw[i % 2], 0]))
  const y0 = LS + X.stack * X.stackT
  const zf = rz + X.d / 2
  const dialX = rx - 0.07
  const dialY = y0 + 0.052
  const dial: Part[] = role('receiverDial', [
    bx(state.playing ? 'receiverDialOn' : 'receiverDialOff', [dialX, dialY, zf + 0.0045], [0.115, 0.026, 0.002]),
    bx('bezel', [dialX - 0.02, dialY, zf + 0.0058], [0.0025, 0.022, 0.0016], [0, 0, 0.35]),
    bx('bezel', [dialX + 0.015, dialY, zf + 0.0058], [0.0025, 0.022, 0.0016], [0, 0, -0.2]),
  ])
  const display: Part[] = role('receiverDisplay', [bx(state.playing ? 'receiverDisplayOn' : 'receiverDisplayOff', [rx + 0.09, y0 + 0.057, zf + 0.002], [0.12, 0.014, 0.004])])
  const receiver: Part[] = role('receiver', [
    steel([rx, y0 + X.h / 2, rz], [X.w, X.h, X.d]),
    bx('bezel', [dialX, dialY, zf + 0.002], [0.13, 0.034, 0.004]),
    ...[0, 1].map((i) => bx('bezel', [rx - 0.14 + i * 0.024, y0 + 0.016, zf + 0.004], [0.016, 0.012, 0.008])),
  ])

  // Lower tier, right: weathered wooden crate (back and front slats, two end boards) of 10 tightly packed vertical records with a paper label on each top edge.
  const K = HIFI_RECORD_CRATE
  const crateCx = cx + K.x
  const z0 = cz + K.z0
  const z1 = cz + K.z1
  const inner0 = z0 + K.board
  const inner1 = z1 - K.board
  const crateBoards: Part[] = role('crate', [
    bx('crateSlat', [crateCx, LS + 0.07, z0 + K.board / 2], [K.w, 0.14, K.board]),
    bx('crateSlat', [crateCx, LS + 0.06, z1 - K.board / 2], [K.w, 0.12, K.board]),
    bx('crateWood', [crateCx - K.w / 2 + K.board / 2, LS + 0.065, (inner0 + inner1) / 2], [K.board, 0.13, inner1 - inner0]),
    bx('crateWood', [crateCx + K.w / 2 - K.board / 2, LS + 0.065, (inner0 + inner1) / 2], [K.board, 0.13, inner1 - inner0]),
  ])
  const crateColours = hifiRecordColours(K.records, 3503)
  const records: Part[] = crateColours.map((c, i) => tinted('record', [crateCx, LS + K.size / 2, inner0 + 0.0085 + i * K.pitch], [K.size, K.size, K.thickness], c))
  const labels: Part[] = records.map((r, i) => ({
    ...part('plane', 'tapeLabel', [crateCx + ((i % 3) - 1) * 0.02, LS + K.size + 0.0008, r.pos[2]], [0.1, K.thickness * 0.8, 1], [-HALF_PI, 0, 0]),
    hifiRole: 'recordLabel' as const,
  }))

  // Additive glow on the table top: a 24-segment disc scaled to an ellipse, 2 mm above the slab, entirely inside the slab rectangle.
  const glow: Part = {
    ...part('disc', state.playing ? 'hifiGlowOn' : 'hifiGlowOff', [cx, top + HIFI_GLOW_LIFT, cz - HIFI_SLAB_FRONT_INSET / 2], [w - 0.05, slabD - 0.03, 1], [-HALF_PI, 0, 0]),
    hifiRole: 'glow',
  }

  // Task 1.1 (rescued-friends): with the world `placement` of the prop (back on the south wall plane), the shelf boards, the table lamp and the receiver
  // that stand 3 to 9 cm in front of the wall are back-facing too. Only the static group is touched; the platter and tonearm move.
  const statics = cullFloorBottoms([...frame, led, ...asm.feet, ...asm.controls, asm.cradle, ...cover, ...stand, jacket, ...cassettes, ...lamp, ...rack, ...rackSleeves, ...stack, ...receiver, ...dial, ...display, ...crateBoards, ...records, ...labels, glow])
  return {
    static: tag('static', placement ? cullBackFacing(statics, CAMERA_REACH, partGroupKey, placement) : statics),
    platter: tag('platter', asm.platter),
    tonearm: tag('tonearm', asm.tonearm),
    spindle: asm.L.spindle,
    pivot: asm.L.pivot,
  }
}

/** Whole Hi-Fi console in prop-local coordinates (platter at rest, angle 0). */
export function hifiTableParts(box: Aabb, state: HifiState = { playing: false, track: 4 }, wallBack = false, placement?: PartFrame): Part[] {
  const g = hifiTableGroups(box, state, wallBack, placement)
  return [...g.static, ...offset(g.platter, g.spindle), ...g.tonearm]
}

/**
 * Floor loudspeaker (task 35.1): a wood-grained 3-way tower beside the console on the couch side. Built in the prop-local frame (front toward +z):
 * a woodDark cabinet with metric UVs (open bottom, wall-flush back), then woofer, midrange and tweeter as steel surrounds with dark cones, and a small dark port.
 * The drivers stand 12 mm proud of the cabinet front, inside the footprint. `height` is the prop height.
 */
export const SPEAKER_RELIEF = 0.012
export function speakerParts(box: Aabb, height: number, wallBack = false): Part[] {
  const { cx, w } = centre(box)
  const cabFront = box.maxZ - SPEAKER_RELIEF
  let cabinet: Part[] = [wd('woodDark', [cx, height / 2, (cabFront + box.minZ) / 2], [w, height, cabFront - box.minZ])]
  if (wallBack) cabinet = cullLocalBack(cabinet, box.minZ)
  const driver = (y: number, dia: number): Part[] => [
    part('cylinderLow', 'metal', [cx, y, cabFront + 0.005], [dia, 0.01, dia], [HALF_PI, 0, 0]),
    part('disc', 'plastic', [cx, y, cabFront + 0.0105], [dia * 0.78, dia * 0.78, 1]),
  ]
  const tweeter: Part[] = [
    part('disc', 'metal', [cx, 0.84, cabFront + 0.0102], [0.05, 0.05, 1]),
    part('disc', 'plastic', [cx, 0.84, cabFront + 0.0106], [0.03, 0.03, 1]),
  ]
  return cullFloorBottoms([...cabinet, ...driver(0.38, 0.2), ...driver(0.68, 0.11), ...tweeter, bx('bezel', [cx, 0.12, cabFront + 0.004], [0.07, 0.07, 0.008])])
}

/** World placement (footprint centre and yaw) of a prop-local frame, for the back-facing face cull of the builders that take a `PartFrame`. */
export const partFrameOf = (f: { position: readonly number[]; rotationY: number }): PartFrame => ({ x: f.position[0], z: f.position[2], yaw: f.rotationY })

const placementCache = new Map<string, PartFrame>()
/** Cached `PartFrame` of a layout prop (stable object identity, so React memo dependencies do not change between renders). */
export function propPlacement(id: string): PartFrame {
  let f = placementCache.get(id)
  if (!f) {
    const p = layoutProp(id)
    f = Object.freeze(partFrameOf(facingFrame(p.box, p.facing)))
    placementCache.set(id, f)
  }
  return f
}

/** Layout placement of the loudspeaker: the world prop, its frame (local footprint, yaw) and whether its back lies on a wall plane. */
export function speakerPlacement() {
  const p = layoutProp('loudspeaker')
  const frame = facingFrame(p.box, p.facing)
  return { prop: p, frame, local: frame.local, wallBack: backAgainstWall(p.box, p.facing, ROOM.walls) }
}


/** Layout placement of the Hi-Fi table: the world prop, its frame (local footprint, yaw) and whether its back lies on a wall plane. */
export function hifiTablePlacement() {
  const p = layoutProp('record-player')
  const frame = facingFrame(p.box, p.facing)
  return { prop: p, frame, local: frame.local, wallBack: backAgainstWall(p.box, p.facing, ROOM.walls) }
}

/** True when the back of the named layout prop lies on a wall plane (so its builder may drop the local back faces). */
export function propBackAgainstWall(id: string): boolean {
  const p = layoutProp(id)
  return backAgainstWall(p.box, p.facing, ROOM.walls)
}

// ---------------------------------------------------------------------------------------------
// Room dressing: ceiling fluorescent fixtures, skirting and ceiling trim
// ---------------------------------------------------------------------------------------------

export const FIXTURE_LENGTH = 1.2
export const FIXTURE_WIDTH = 0.22
/** The bloom strip hangs this far below the ceiling: 8 mm under the tube bottom (tube bottom is 0.072 m down). */
export const CEILING_BLOOM_DROP = 0.08
/** BoxGeometry face index of the -y (downward) face, the one the room sees on a ceiling fixture. */
const BOX_FACE_BOTTOM = 3
/** Task 31.2: the plain brushed-steel stripe of metalCabinet (rows 238..251), inset one texel (1/256) from every edge. */
export const FIXTURE_STEEL_UV: UvRect = Object.freeze({
  u0: 1 / 256,
  u1: 1 - 1 / 256,
  v0: CABINET_PLAIN_V[0] + 1 / 256,
  v1: CABINET_PLAIN_V[1] - 1 / 256,
})

/** Ceiling fixture centres, derived from the main-room and arcade-area extents in the layout. */
export function fixtureCentres(): Array<readonly [number, number]> {
  const b = ROOM.bounds
  // Walls: [0] north, [2] west, [3] east segment of the main room, [6] Arcade_Area north.
  const mainMinX = ROOM.walls[2].maxX
  const mainMaxX = ROOM.walls[3].minX
  const arcadeMinX = ROOM.walls[3].maxX
  const mx = (mainMinX + mainMaxX) / 2
  const dx = (mainMaxX - mainMinX) / 4
  const dz = (b.maxZ - b.minZ) / 4
  const mz = (b.minZ + b.maxZ) / 2
  const ax = (arcadeMinX + b.maxX) / 2
  return [
    [mx - dx, mz - dz],
    [mx + dx, mz - dz],
    [mx - dx, mz + dz],
    [mx + dx, mz + dz],
    [ax, mz],
  ]
}

/** Housings are metal; the tube is an emissive box on a MeshBasicMaterial. Neither is a light. */
export function ceilingFixtureParts(cx: number, cz: number): Part[] {
  const y = ROOM.height
  const steel = { rect: FIXTURE_STEEL_UV, faces: [BOX_FACE_BOTTOM], plain: FIXTURE_STEEL_UV }
  return [
    // Task 31.2: steel housing (its 5 cm end margins are the end caps) and the diffuser tube both sample the brushed-steel stripe of metalCabinet.
    { ...bx('fixtureHousing', [cx, y - 0.03, cz], [FIXTURE_LENGTH, 0.06, FIXTURE_WIDTH]), atlas: steel },
    { ...bx('fluorescent', [cx, y - 0.066, cz], [FIXTURE_LENGTH - 0.1, 0.012, FIXTURE_WIDTH - 0.08]), atlas: steel },
    // Task 24.1: faint additive bloom strip just below the tube (2 triangles), facing down. Room.tsx skips it without the glow texture.
    part('plane', 'ceilingBloom', [cx, y - CEILING_BLOOM_DROP, cz], [FIXTURE_LENGTH + 0.5, FIXTURE_WIDTH + 0.5, 1], [HALF_PI, 0, 0]),
  ]
}

const SKIRT_H = 0.12
const CROWN_H = 0.1

/** Skirting around every wall and door jamb, crown trim around every wall (both follow layout boxes). */
export function trimParts(): Part[] {
  const parts: Part[] = []
  const grow = (b: Aabb, g: number) => ({
    pos: [(b.minX + b.maxX) / 2, 0, (b.minZ + b.maxZ) / 2] as const,
    size: [b.maxX - b.minX + 2 * g, b.maxZ - b.minZ + 2 * g] as const,
  })
  for (const wall of ROOM.walls) {
    const s = grow(wall, 0.02)
    parts.push(bx('skirting', [s.pos[0], SKIRT_H / 2, s.pos[2]], [s.size[0], SKIRT_H, s.size[1]]))
    const c = grow(wall, 0.03)
    parts.push(bx('trim', [c.pos[0], ROOM.height - CROWN_H / 2, c.pos[2]], [c.size[0], CROWN_H, c.size[1]]))
  }
  for (const door of ROOM.doors) {
    for (const frame of door.frames) {
      const s = grow(frame, 0.02)
      parts.push(bx('skirting', [s.pos[0], SKIRT_H / 2, s.pos[2]], [s.size[0], SKIRT_H, s.size[1]]))
    }
  }
  // Task 1.1 (friend-art-upgrade): every skirting box stands on the floor (bottom at y = 0), so its -Y face is never seen. The crown trim hangs at the ceiling and is not flush.
  return cullFloorBottoms(parts)
}

/** Thickness of door-detail plates: they protrude this far from the frame or wall face they sit on (limit 0.02 m). */
export const DOOR_DETAIL_T = 0.01
export const DOOR_DETAIL_LIMIT = 0.02

/**
 * East doorway detail (task 22.2 part B). The doorways have no leaves, so nothing may enter an opening: every
 * part is a thin plate on the outside of a jamb or of the pillar wall between the doors, never on the faces
 * that look into an opening. Per side of the pillar (west x = pillar.minX, east x = pillar.maxX): a dark
 * wood panel inset and a metal kickplate just above the skirting. Plus a kickplate on the room-side face of
 * each outer jamb. Visual only: no Colliders.
 */
export function doorDetailParts(): Part[] {
  const [first, second] = ROOM.doors
  const outerNorth = first.frames[0]
  const outerSouth = second.frames[1]
  const lo = first.frames[1].maxZ
  const hi = second.frames[0].minZ
  const pillar = ROOM.walls.find((w) => w.minZ >= lo - 1e-6 && w.maxZ <= hi + 1e-6)
  if (!pillar) throw new Error('Missing pillar wall between the east doors')
  const t = DOOR_DETAIL_T
  const kickY = SKIRT_H + 0.09
  const parts: Part[] = []
  const pcz = (pillar.minZ + pillar.maxZ) / 2
  const pw = pillar.maxZ - pillar.minZ
  for (const x of [pillar.minX - t / 2, pillar.maxX + t / 2]) {
    parts.push(wd('woodDark', [x, 1.15, pcz], [t, 1.5, pw * 0.78]), bx('metal', [x, kickY, pcz], [t, 0.18, pw - 0.04]))
  }
  for (const f of [outerNorth, outerSouth]) {
    parts.push(bx('metal', [f.minX - t / 2, kickY, (f.minZ + f.maxZ) / 2], [t, 0.18, f.maxZ - f.minZ - 0.02]))
  }
  // Task 34.1: each plate lies on a pillar face or a jamb face and its back face is exactly on that solid's plane (walls and door frames are opaque).
  return cullWallFlush(parts, [...ROOM.walls, ...ROOM.doors.flatMap((d) => d.frames)], ROOM.height)
}

// ---------------------------------------------------------------------------------------------
// Counting helpers (pure)
// ---------------------------------------------------------------------------------------------

/** Triangles of one part: its shared geometry, minus the two faces of the culled -Y face of a floor-flush box (33.1). */
export const partTriangles = (p: Part): number =>
  GEOMETRY_TRIANGLES[p.geo] -
  (p.openBottom ? OPEN_BOTTOM_SAVED_TRIANGLES : 0) -
  (p.culledFaces?.length ?? 0) * CULLED_FACE_SAVED_TRIANGLES -
  (p.hiddenFaces?.length ?? 0) * CULLED_FACE_SAVED_TRIANGLES

export function countTriangles(parts: readonly Part[]): number {
  return parts.reduce((n, p) => n + partTriangles(p), 0)
}

/** Draw calls after grouping by geometry + material (one InstancedMesh or Mesh per group). */
export function countDrawCalls(parts: readonly Part[]): number {
  return new Set(parts.map(partGroupKey)).size
}

export interface SceneDetailReport {
  objects: ReadonlyArray<{ name: string; triangles: number; drawCalls: number }>
  /** Triangles of the declared decorative parts, tapes included. Floor, ceiling, wall and door blocks add `baseTriangles`. */
  detailTriangles: number
  baseTriangles: number
  baseDrawCalls: number
  /** Worst case of the rescued-friend figures (task 2.1 of rescued-friends): all three shown. Included in the totals, not in `detailTriangles`. */
  friendTriangles: number
  friendDrawCalls: number
  /** The active-tape beacon (visual-camera-polish 2.1): one tube is shown at a time, so the worst case is one. Included in the totals, not in `detailTriangles`. */
  beaconTriangles: number
  beaconDrawCalls: number
  /** The FOR J. evidence case (visual-camera-polish 3.1 part B), counted in its worst case (visible). Included in the totals, not in `detailTriangles`. */
  forJCaseTriangles: number
  forJCaseDrawCalls: number
  totalTriangles: number
  totalDrawCalls: number
  /** VHS slipcase instances on the bookcases. */
  tapeCount: number
  /** Book instances on the bookcases (rows, leaning books and stacks). */
  bookCount: number
  leaningCount: number
  /** Procedural canvas textures (task 15.7) and their estimated GPU memory in bytes. */
  textureCount: number
  textureMemoryBytes: number
}

/** Every declared object, built from the layout. Order matches the component tree. */
export function declaredObjects(): Array<{ name: string; parts: Part[]; extraTriangles?: number; extraDrawCalls?: number }> {
  const prop = (id: string) => {
    const p = ROOM.props.find((q) => q.id === id)
    if (!p) throw new Error(`Missing prop ${id}`)
    return p
  }
  const crt = prop('crt-vhs')
  const stack = prop('crt-stack')
  const objects: Array<{ name: string; parts: Part[]; extraTriangles?: number; extraDrawCalls?: number }> = [
    { name: 'crt-television', parts: crtTelevisionParts(crt.box, crt.height) },
    { name: 'vcr-deck', parts: vcrDeckParts(crt.box) },
    { name: 'media-console', parts: mediaConsoleParts(crt.box) },
    { name: 'console-tapes', parts: consoleTapeParts(crt.box) },
    { name: 'reference-monitor', parts: referenceMonitorParts(crt.box) },
    { name: 'console-cables', parts: consoleCableParts(crt.box) },
    { name: 'filing-cabinet-a', parts: filingCabinetParts(prop('filing-cabinet-a').box, prop('filing-cabinet-a').height, 0, propBackAgainstWall('filing-cabinet-a')) },
    { name: 'filing-cabinet-b', parts: filingCabinetParts(prop('filing-cabinet-b').box, prop('filing-cabinet-b').height, 1, propBackAgainstWall('filing-cabinet-b')) },
    { name: 'conduit', parts: conduitParts() },
    { name: 'ventilation', parts: ventilationParts() },
    { name: 'cable-loops', parts: cableLoopsParts() },
    { name: 'corner-posts', parts: cornerPostParts() },
    { name: 'wall-clock', parts: wallClockParts() },
    ...DESK_LAMPS.map(({ id, kind }) => ({ name: id, parts: deskLampParts(prop(id).box, kind, true, prop('reception-desk').height) })),
    { name: 'bulletin-board', parts: bulletinBoardParts() },
    ...ARCHIVE_BOX_IDS.map((id) => ({ name: id, parts: archiveBoxParts(prop(id).box, prop(id).height) })),
    ...ARCADE_CABINET_IDS.map((id) => {
      const c = prop(id)
      const frame = facingFrame(c.box, c.facing)
      return { name: id, parts: arcadeCabinetParts(frame.local, c.height, ARCADE_CABINET_GAMES[id], partFrameOf(frame)) }
    }),
    { name: 'crt-stack', parts: crtStackParts(facingFrame(stack.box, stack.facing).local, stack.height) },
    { name: 'arcade-sign', parts: arcadeSignParts() },
    { name: 'arcade-floor', parts: arcadeFloorParts() },
    { name: 'arcade-floor-glow', parts: arcadeFloorGlowParts() },
    { name: 'posters', parts: posterParts() },
    { name: 'desk', parts: deskParts(prop('reception-desk').box, prop('reception-desk').height) },
    { name: 'armchair', parts: armchairParts(prop('abandoned-chair').box) },
    { name: 'couch', parts: couchParts(prop('couch').box) },
    { name: 'record-player', parts: hifiTableParts(hifiTablePlacement().local, { playing: false, track: 4 }, hifiTablePlacement().wallBack, partFrameOf(hifiTablePlacement().frame)) },
    { name: 'loudspeaker', parts: speakerParts(speakerPlacement().local, speakerPlacement().prop.height, speakerPlacement().wallBack) },
    { name: 'crate-a', parts: crateParts(prop('crate-a').box, prop('crate-a').height) },
    { name: 'crate-b', parts: crateParts(prop('crate-b').box, prop('crate-b').height) },
    { name: 'trim', parts: trimParts() },
    { name: 'door-detail', parts: doorDetailParts() },
    ...fixtureCentres().map(([x, z], i) => ({ name: `fixture-${i}`, parts: ceilingFixtureParts(x, z) })),
  ]
  for (const id of SHELF_IDS) {
    const p = prop(id)
    const contents = shelfContents(id, p.box, p.height)
    // Books and slipcases: one InstancedMesh per spine variant in use, all on the shared 12-triangle unit box.
    objects.push({
      name: id,
      parts: [...shelfFrameParts(p.box, p.height), ...contents.boxParts],
      extraTriangles: contents.instances.length * GEOMETRY_TRIANGLES.box,
      // Task 27.1: each arcade manual has its own geometry (its spine strip), so it is its own draw call, outside the variant groups.
      extraDrawCalls: new Set(contents.instances.filter((b) => !b.manualId).map((b) => b.variant)).size + contents.instances.filter((b) => b.manualId).length,
    })
  }
  return objects
}

/** Base room meshes that Room.tsx and Props.tsx still draw as plain boxes/planes (no instancing). */
function baseRoomCounts() {
  const frames = ROOM.doors.reduce((n, d) => n + d.frames.length, 0)
  const doorBlocks = frames + ROOM.doors.length // jambs + lintel
  const boxes = ROOM.walls.length + doorBlocks + 3 /* tape stack */ + 1 /* cable */
  // planes: floor, ceiling, thresholds, rug, 2 shift overlays (framed posters are declared parts)
  const planes = 2 + ROOM.doors.length + 1 + 2
  return { boxes, planes }
}

export function baseRoomTriangles(): number {
  const { boxes, planes } = baseRoomCounts()
  return boxes * GEOMETRY_TRIANGLES.box + planes * GEOMETRY_TRIANGLES.plane
}

export function baseRoomDrawCalls(): number {
  const { boxes, planes } = baseRoomCounts()
  return boxes + planes
}

export function sceneDetailReport(): SceneDetailReport {
  const objects = declaredObjects().map((o) => ({
    name: o.name,
    triangles: countTriangles(o.parts) + (o.extraTriangles ?? 0),
    drawCalls: countDrawCalls(o.parts) + (o.extraDrawCalls ?? 0),
  }))
  const detailTriangles = objects.reduce((n, o) => n + o.triangles, 0)
  const baseTriangles = baseRoomTriangles()
  const all = SHELF_IDS.flatMap((id) => {
    const p = ROOM.props.find((q) => q.id === id)
    return p ? shelfContents(id, p.box, p.height).instances : []
  })
  const tapeCount = all.filter((b) => b.kind === 'slipcase').length
  const bookCount = all.length - tapeCount
  const leaningCount = all.filter((b) => b.group === 'lean').length
  const forJCase = forJCaseParts()
  const forJCaseTriangles = countTriangles(forJCase)
  const forJCaseDrawCalls = countDrawCalls(forJCase)
  return {
    objects,
    detailTriangles,
    baseTriangles,
    baseDrawCalls: baseRoomDrawCalls(),
    friendTriangles: FRIEND_FIGURE_TRIANGLES_ALL,
    friendDrawCalls: FRIEND_FIGURE_DRAW_CALLS_ALL,
    beaconTriangles: BEACON_TRIANGLES,
    beaconDrawCalls: BEACON_DRAW_CALLS,
    forJCaseTriangles,
    forJCaseDrawCalls,
    totalTriangles: detailTriangles + baseTriangles + FRIEND_FIGURE_TRIANGLES_ALL + BEACON_TRIANGLES + forJCaseTriangles,
    totalDrawCalls: baseRoomDrawCalls() + objects.reduce((n, o) => n + o.drawCalls, 0) + FRIEND_FIGURE_DRAW_CALLS_ALL + BEACON_DRAW_CALLS + forJCaseDrawCalls,
    tapeCount,
    bookCount,
    leaningCount,
    textureCount: TEXTURE_IDS.length,
    textureMemoryBytes: totalTextureMemoryBytes(),
  }
}

export const PHYSICAL_TAPE_TRIANGLES = GEOMETRY_TRIANGLES.box
/**
 * Extra triangles of the physical FOR J. box on top of the report total. It was the single 2-triangle `forJGlow` plane, a JSX-only mesh the report
 * did not count. Since visual-camera-polish 3.1 part B the evidence case (glow rim included) is part of the report total
 * (`forJCaseTriangles`), so nothing is added here any more and the strict count does not count the case twice.
 */
export const PHYSICAL_FOR_J_BOX_TRIANGLES = 0
/** The JSX world removes the old three-box tape stack, cable block and three arcade glow decals. */
export const REMOVED_SECONDARY_DECOR_TRIANGLES = 3 * GEOMETRY_TRIANGLES.box + GEOMETRY_TRIANGLES.box + 3 * GEOMETRY_TRIANGLES.plane
/** Strict runtime budget: declared legacy detail minus removed JSX decor plus visible physical tape/box meshes. */
export function strictWorldTriangleCount(): number {
  return sceneDetailReport().totalTriangles - REMOVED_SECONDARY_DECOR_TRIANGLES + PHYSICAL_TAPE_TRIANGLES + PHYSICAL_FOR_J_BOX_TRIANGLES
}