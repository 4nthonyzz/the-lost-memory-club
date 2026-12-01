/**
 * Task 1.1 of rescued-friends: hidden-face reclaim. Every removed face is proven invisible geometrically, every edited prop keeps its visible
 * bounding box, no draw-call group is split and the budgets hold.
 *
 * Criterion for a removed side face (`hiddenFaces`): the camera can only stand inside CAMERA_REACH (room bounds minus the 0.21 m player radius),
 * so a face whose outward normal points away from that region, with its plane on or beyond the region's edge, is back-facing from every camera
 * position and is never drawn (the material is single-sided). That holds whatever stands in front of the face, so gaps and doorways cannot expose it.
 * The test also measures the distance from each such face to the nearest wall or other part along its outward normal.
 */
import { describe, expect, it } from 'vitest'
import { FrontSide, Object3D, Vector3 } from 'three'
import { ROOM } from '../layout/roomLayout'
import { PLAYER_RADIUS } from '../logic/constants'
import {
  CAMERA_REACH,
  cameraReach,
  cullBackFacing,
  isBackFacing,
  removedFaces,
  sideFaceInWorld,
  type CameraReach,
  type PartFrame,
} from './floorCull'
import {
  MAX_LIGHTS,
  SCENE_TRIANGLE_BUDGET,
  countDrawCalls,
  countTriangles,
  declaredObjects,
  filingCabinetParts,
  orientedHalfExtents,
  partGroupKey,
  propBackAgainstWall,
  propPlacement,
  sceneDetailReport,
  strictWorldTriangleCount,
  vcrDeckParts,
  type Part,
} from './modelDetail'
import { materials } from './sharedResources'

const lightingSource = (import.meta.glob('./Lighting.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)['./Lighting.tsx']

/** Objects built in a prop-local frame (the others are in world coordinates) and the layout prop that places them. */
const LOCAL_FRAME_PROP: Readonly<Record<string, string>> = {
  'arcade-snake': 'arcade-snake',
  'arcade-maze': 'arcade-maze',
  'arcade-frequency': 'arcade-frequency',
  'record-player': 'record-player',
}

interface Box {
  minX: number
  maxX: number
  minY: number
  maxY: number
  minZ: number
  maxZ: number
}

const frameOf = (name: string): PartFrame | undefined => (LOCAL_FRAME_PROP[name] ? propPlacement(LOCAL_FRAME_PROP[name]) : undefined)

/** Local axis-aligned box of an unrotated part. */
const localBox = (p: Part): Box => ({
  minX: p.pos[0] - p.scale[0] / 2,
  maxX: p.pos[0] + p.scale[0] / 2,
  minY: p.pos[1] - p.scale[1] / 2,
  maxY: p.pos[1] + p.scale[1] / 2,
  minZ: p.pos[2] - p.scale[2] / 2,
  maxZ: p.pos[2] + p.scale[2] / 2,
})

/** Same box in the world, for a frame that is a multiple of a quarter turn (Three's Y rotation: x' = x c + z s, z' = -x s + z c). */
function toWorld(b: Box, frame?: PartFrame): Box {
  if (!frame) return b
  const c = Math.round(Math.cos(frame.yaw))
  const s = Math.round(Math.sin(frame.yaw))
  const a = [b.minX * c + b.minZ * s + frame.x, -b.minX * s + b.minZ * c + frame.z]
  const d = [b.maxX * c + b.maxZ * s + frame.x, -b.maxX * s + b.maxZ * c + frame.z]
  return { minX: Math.min(a[0], d[0]), maxX: Math.max(a[0], d[0]), minY: b.minY, maxY: b.maxY, minZ: Math.min(a[1], d[1]), maxZ: Math.max(a[1], d[1]) }
}

const isAxisBox = (p: Part) => p.geo === 'box' && !(p.rot && p.rot.some((a) => Math.abs(a) > 1e-9))

/** The part with every face its builder has removed restored. */
const restored = (p: Part): Part => ({ ...p, openBottom: undefined, culledFaces: undefined, hiddenFaces: undefined })

/** The 4 corner points of a BoxGeometry face (+x 0, -x 1, +y 2, -y 3, +z 4, -z 5) of a box. */
function faceCorners(b: Box, face: number): Array<[number, number, number]> {
  const xs = [b.minX, b.maxX]
  const ys = [b.minY, b.maxY]
  const zs = [b.minZ, b.maxZ]
  const out: Array<[number, number, number]> = []
  if (face === 0 || face === 1) for (const y of ys) for (const z of zs) out.push([face === 0 ? b.maxX : b.minX, y, z])
  if (face === 2 || face === 3) for (const x of xs) for (const z of zs) out.push([x, face === 2 ? b.maxY : b.minY, z])
  if (face === 4 || face === 5) for (const x of xs) for (const y of ys) out.push([x, y, face === 4 ? b.maxZ : b.minZ])
  return out
}

/** Bounding box of what is drawn: the remaining faces of axis-aligned boxes plus the full extents of every other part. */
function drawnBounds(parts: readonly Part[]): Box {
  const b: Box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity }
  const add = (x: number, y: number, z: number) => {
    b.minX = Math.min(b.minX, x)
    b.maxX = Math.max(b.maxX, x)
    b.minY = Math.min(b.minY, y)
    b.maxY = Math.max(b.maxY, y)
    b.minZ = Math.min(b.minZ, z)
    b.maxZ = Math.max(b.maxZ, z)
  }
  for (const p of parts) {
    if (isAxisBox(p)) {
      const gone = new Set(removedFaces(p))
      const e = localBox(p)
      for (let f = 0; f < 6; f++) if (!gone.has(f)) for (const c of faceCorners(e, f)) add(...c)
    } else {
      const size: [number, number, number] = p.geo === 'plane' || p.geo === 'disc' ? [p.scale[0], p.scale[1], 0] : [p.scale[0], p.scale[1], p.scale[2]]
      const h = orientedHalfExtents(size, p.rot ?? [0, 0, 0])
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) add(p.pos[0] + sx * h[0], p.pos[1] + sy * h[1], p.pos[2] + sz * h[2])
    }
  }
  return b
}

const HIDDEN_FACES_PER_OBJECT: Readonly<Record<string, number>> = {
  'shelf-a': 11,
  'shelf-b': 11,
  'shelf-c': 11,
  'record-player': 6,
  'bulletin-board': 5,
  'filing-cabinet-a': 2,
  'filing-cabinet-b': 2,
  'archive-boxes-nw': 2,
  'archive-boxes-ne': 1,
  'archive-boxes-sw': 1,
  'arcade-snake': 1,
  'arcade-maze': 1,
  'arcade-frequency': 1,
  conduit: 1,
}

/** Opaque surfaces that can stand in front of a back-facing face: the walls, the door frames and the other boxes of the same object. */
function nearestOpaqueGap(name: string, all: readonly Part[], p: Part, face: number, frame?: PartFrame): number {
  const f = sideFaceInWorld(p, face, frame)!
  const self = toWorld(localBox(p), frame)
  const solids: Box[] = [...ROOM.walls, ...ROOM.doors.flatMap((d) => d.frames)].map((w) => ({ minX: w.minX, maxX: w.maxX, minY: 0, maxY: ROOM.height, minZ: w.minZ, maxZ: w.maxZ }))
  for (const q of all) if (q !== p && isAxisBox(q) && q.mat !== 'hifiDustCover') solids.push(toWorld(localBox(q), frame))
  const axis = f.axis === 'x' ? (['minX', 'maxX'] as const) : (['minZ', 'maxZ'] as const)
  const across = f.axis === 'x' ? (['minZ', 'maxZ'] as const) : (['minX', 'maxX'] as const)
  let best = Infinity
  for (const s of solids) {
    // The solid must overlap the face across the other horizontal axis and in height, and lie on the outward side of the face plane (or contain it).
    const overlapAcross = s[across[0]] < self[across[1]] - 1e-6 && s[across[1]] > self[across[0]] + 1e-6
    const overlapY = s.minY < self.maxY - 1e-6 && s.maxY > self.minY + 1e-6
    if (!overlapAcross || !overlapY) continue
    const lo = s[axis[0]]
    const hi = s[axis[1]]
    const gap = f.sign > 0 ? Math.max(0, lo - f.plane) : Math.max(0, f.plane - hi)
    const contains = lo - 1e-6 <= f.plane && f.plane <= hi + 1e-6 && !(f.sign > 0 ? Math.abs(hi - f.plane) < 1e-6 : Math.abs(lo - f.plane) < 1e-6)
    if (f.sign > 0 ? hi > f.plane + 1e-6 : lo < f.plane - 1e-6) best = Math.min(best, contains ? 0 : gap)
  }
  void name
  return best
}

describe('task 1.1: back-facing face cull of the rescued-friends triangle reclaim', () => {
  const objects = declaredObjects()

  it('budgets: 19,984 triangles (detail 19,622 + base 242 + friend figures 120), 405 draw calls, 32 textures, texture memory under 8 MB, 4 lights, strict runtime count 19,944', () => {
    const report = sceneDetailReport()
    expect(report.totalTriangles).toBe(19864 + 120) // task 2.1 of rescued-friends adds the three friend figures (3 x 40)
    expect(report.totalTriangles).toBeLessThanOrEqual(20000)
    expect(report.totalTriangles).toBeLessThanOrEqual(SCENE_TRIANGLE_BUDGET)
    expect(report.detailTriangles).toBe(19622)
    expect(report.baseTriangles).toBe(242)
    expect(report.totalTriangles - report.friendTriangles).toBe(19988 - 124) // task 1.1 alone: 19,864
    expect(strictWorldTriangleCount()).toBe(19824 + 120)
    expect(report.totalDrawCalls).toBe(402 + 3)
    expect(report.totalDrawCalls - report.friendDrawCalls).toBeLessThanOrEqual(403) // task 1.1 alone: not above the count before it
    expect(report.totalDrawCalls).toBeLessThanOrEqual(425)
    expect(report.textureCount).toBe(32)
    expect(report.textureMemoryBytes).toBeLessThanOrEqual(8 * 1048576)
    expect(MAX_LIGHTS).toBe(4)
    expect(lightingSource.match(/<pointLight /g)?.length).toBe(3)
    expect(lightingSource.match(/<ambientLight /g)?.length).toBe(1)
  })

  it('removes exactly 56 faces (112 triangles) from the listed objects and nothing from any other object', () => {
    let total = 0
    for (const o of objects) {
      const n = o.parts.reduce((k, p) => k + (p.hiddenFaces?.length ?? 0), 0)
      expect(n, o.name).toBe(HIDDEN_FACES_PER_OBJECT[o.name] ?? 0)
      total += n
    }
    expect(total).toBe(56)
    expect(total * 2).toBe(112)
  })

  it('every removed face is back-facing from the whole camera reach, on an unrotated single-sided opaque-or-blended box', () => {
    expect(CAMERA_REACH).toEqual(cameraReach(ROOM.bounds, PLAYER_RADIUS))
    expect(CAMERA_REACH).toEqual({ minX: -4.79, maxX: 9.09, minZ: -3.79, maxZ: 3.79 })
    for (const o of objects) {
      const frame = frameOf(o.name)
      for (const p of o.parts) {
        for (const f of p.hiddenFaces ?? []) {
          const where = `${o.name} ${p.mat} face ${f} at ${p.pos.join(',')}`
          expect(p.geo, where).toBe('box')
          expect(isAxisBox(p), where).toBe(true)
          expect([0, 1, 4, 5], where).toContain(f)
          expect(materials[p.mat].side, where).toBe(FrontSide)
          expect(isBackFacing(p, f, CAMERA_REACH, frame), where).toBe(true)
          // Not already counted as a floor or wall face.
          expect(p.culledFaces ?? [], where).not.toContain(f)
        }
      }
    }
  })

  it('every removed face has a wall or another opaque part behind it: 39 of 56 within 1 cm, the other 17 (plinth, shelf corner, archive, arcade, console) within 0.13 m', () => {
    const gaps: string[] = []
    let worst = 0
    let near = 0
    let far = 0
    for (const o of objects) {
      const frame = frameOf(o.name)
      for (const p of o.parts) {
        for (const f of p.hiddenFaces ?? []) {
          const gap = nearestOpaqueGap(o.name, o.parts, p, f, frame)
          gaps.push(`${o.name}/${p.mat}/f${f}=${gap.toFixed(3)}`)
          expect(Number.isFinite(gap), `${o.name} ${p.mat} face ${f} has a wall or part behind it`).toBe(true)
          expect(gap, `${o.name} ${p.mat} face ${f}`).toBeLessThanOrEqual(0.13)
          worst = Math.max(worst, gap)
          if (gap <= 0.011) near++
          else far++
        }
      }
    }
    console.info(`[1.1] gaps (m): ${gaps.join(' ')} worst ${worst.toFixed(3)}`)
    expect(near).toBe(39)
    expect(far).toBe(17)
  })

  it('the cassette label sticker removed from the VCR lay entirely inside the opaque VCR housing, so nothing visible changed', () => {
    const parts = vcrDeckParts(ROOM.props.find((q) => q.id === 'crt-vhs')!.box)
    expect(parts.some((p) => p.mat === 'tapeLabel')).toBe(false)
    const housing = parts[0]
    expect(housing.mat).toBe('vcrDeck')
    // Rebuild the removed box from the old builder values: 0.12 m left of the housing centre, 0.0185 m above its axis, 0.02 m behind the front, 0.1 x 0.002 x 0.03 m.
    const front = housing.pos[2] + housing.scale[2] / 2
    const label: Box = {
      minX: housing.pos[0] - 0.12 - 0.05,
      maxX: housing.pos[0] - 0.12 + 0.05,
      minY: housing.pos[1] + 0.0185 - 0.001,
      maxY: housing.pos[1] + 0.0185 + 0.001,
      minZ: front - 0.02 - 0.015,
      maxZ: front - 0.02 + 0.015,
    }
    const h = localBox(housing)
    for (const axis of ['X', 'Y', 'Z'] as const) {
      expect(label[`min${axis}`]).toBeGreaterThan(h[`min${axis}`] + 0.004)
      expect(label[`max${axis}`]).toBeLessThan(h[`max${axis}`] - 0.004)
    }
    expect(countTriangles(parts)).toBe(178 - 12)
  })

  it('the visible (drawn) bounding box of every edited object equals the bounding box of its full, unculled parts', () => {
    const edited = Object.keys(HIDDEN_FACES_PER_OBJECT)
    for (const name of [...edited, 'vcr-deck']) {
      const o = objects.find((q) => q.name === name)!
      const before = drawnBounds(o.parts.map(restored))
      const after = drawnBounds(o.parts)
      for (const k of Object.keys(before) as Array<keyof Box>) expect(after[k], `${name} ${k}`).toBeCloseTo(before[k], 9)
    }
  })

  it('no draw-call group is split: every edited object has no more groups than the same parts with the removed faces restored', () => {
    for (const o of objects) {
      const withFaces = countDrawCalls(o.parts)
      const without = countDrawCalls(o.parts.map((p) => ({ ...p, hiddenFaces: undefined })))
      expect(withFaces, o.name).toBeLessThanOrEqual(without)
    }
  })

  it('every part of one draw-call group has the same removed faces after the cull', () => {
    for (const o of objects) {
      const byKey = new Map<string, string>()
      for (const p of o.parts) {
        const key = partGroupKey(p)
        const faces = removedFaces(p).join('.')
        if (byKey.has(key)) expect(byKey.get(key), `${o.name} ${key}`).toBe(faces)
        else byKey.set(key, faces)
      }
    }
  })

  it('builds the same faces in the renderer frame (prop-local box plus placement) as in the report (world box) for the filing cabinets', () => {
    for (const [id, variant] of [['filing-cabinet-a', 0], ['filing-cabinet-b', 1]] as const) {
      const p = ROOM.props.find((q) => q.id === id)!
      const world = objects.find((o) => o.name === id)!.parts
      const frame = propPlacement(id)
      const local = { minX: -(p.box.maxX - p.box.minX) / 2, maxX: (p.box.maxX - p.box.minX) / 2, minZ: -(p.box.maxZ - p.box.minZ) / 2, maxZ: (p.box.maxZ - p.box.minZ) / 2 }
      // The renderer passes the same wallBack flag; facing is +z, so the local frame is the world frame shifted by the footprint centre.
      const built = filingCabinetParts(local, p.height, variant, propBackAgainstWall(id), frame)
      expect(countTriangles(built)).toBe(countTriangles(world))
      expect(built.map((q) => removedFaces(q).join('.'))).toEqual(world.map((q) => removedFaces(q).join('.')))
    }
  })

  it('sideFaceInWorld agrees with Three.js for every quarter-turn yaw (the convention the cull relies on)', () => {
    const p: Part = { geo: 'box', mat: 'wood', pos: [0.3, 0.5, -0.2], scale: [0.4, 0.2, 0.6] }
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const frame: PartFrame = { x: 2, z: -1, yaw }
      const group = new Object3D()
      group.position.set(frame.x, 0, frame.z)
      group.rotation.y = yaw
      group.updateMatrixWorld(true)
      const centres: Record<number, [number, number, number]> = {
        0: [0.5, 0.5, -0.2],
        1: [0.1, 0.5, -0.2],
        4: [0.3, 0.5, 0.1],
        5: [0.3, 0.5, -0.5],
      }
      for (const f of [0, 1, 4, 5]) {
        const w = group.localToWorld(new Vector3(...centres[f]))
        const got = sideFaceInWorld(p, f, frame)!
        expect(got.axis === 'x' ? w.x : w.z, `yaw ${yaw} face ${f}`).toBeCloseTo(got.plane, 9)
        // The outward normal in the world: local normal rotated by the group.
        const n = new Vector3(f === 0 ? 1 : f === 1 ? -1 : 0, 0, f === 4 ? 1 : f === 5 ? -1 : 0).transformDirection(group.matrixWorld)
        expect(got.axis === 'x' ? Math.sign(n.x) : Math.sign(n.z), `yaw ${yaw} face ${f} normal`).toBe(got.sign)
        expect(got.axis === 'x' ? Math.abs(n.x) : Math.abs(n.z)).toBeCloseTo(1, 9)
      }
    }
  })

  it('cullBackFacing: removes only faces back-facing on every part of a draw-call group, ignores rotated parts and non-boxes, handles a quarter-turn frame', () => {
    const reach: CameraReach = { minX: -4, maxX: 4, minZ: -3, maxZ: 3 }
    const box = (z: number, mat: Part['mat'] = 'wood', rot?: Part['rot']): Part => ({ geo: 'box', mat, pos: [0, 0.5, z], scale: [1, 1, 0.2], ...(rot ? { rot } : {}) })
    const keyOf = (p: Part) => `${p.geo}|${p.mat}`
    // Two parts of one group: the north faces (-z) at z = -3.1 and -3.0 are both at or beyond the reach edge (-3): both culled.
    const both = cullBackFacing([box(-3.1), box(-3.2)], reach, keyOf)
    expect(both.map((p) => p.hiddenFaces)).toEqual([[5], [5]])
    // One of the two stands inside the reach: nothing is removed from either, so the group is not split.
    const mixed = cullBackFacing([box(-3.1), box(-1)], reach, keyOf)
    expect(mixed.map((p) => p.hiddenFaces)).toEqual([undefined, undefined])
    // Different groups are decided separately.
    const split = cullBackFacing([box(-3.1), box(-1, 'woodDark')], reach, keyOf)
    expect(split.map((p) => p.hiddenFaces)).toEqual([[5], undefined])
    // Rotated parts and non-boxes are never touched.
    expect(cullBackFacing([box(-3.1, 'wood', [0, 0.3, 0])], reach, keyOf)[0].hiddenFaces).toBeUndefined()
    expect(cullBackFacing([{ ...box(-3.1), geo: 'cylinderLow' }], reach, keyOf)[0].hiddenFaces).toBeUndefined()
    // Top and bottom faces are never handled here.
    expect(cullBackFacing([box(-3.1)], reach, keyOf)[0].hiddenFaces).not.toContain(2)
    // A face already removed is not added again.
    expect(cullBackFacing([{ ...box(-3.1), culledFaces: [5] }], reach, keyOf)[0].hiddenFaces).toBeUndefined()
    // Quarter-turn frame: facing -x (yaw -pi/2) at x = 3.8: the local back (-z) of a part at local z = -0.2 is world +x at 3.8 + 0.3 = 4.1 >= 4.
    const frame: PartFrame = { x: 3.8, z: 0, yaw: -Math.PI / 2 }
    expect(cullBackFacing([box(-0.2)], reach, keyOf, frame)[0].hiddenFaces).toEqual([5])
    // The front (+z) of the same part is world -x, nowhere near the edge.
    expect(isBackFacing(box(-0.2), 4, reach, frame)).toBe(false)
    // A frame that is not a quarter turn is ignored.
    expect(cullBackFacing([box(-0.2)], reach, keyOf, { x: 3.8, z: 0, yaw: 0.4 })[0].hiddenFaces).toBeUndefined()
  })
})
