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
import { EYE_HEIGHT, PLAYER_RADIUS } from '../logic/constants'
import {
  CAMERA_MIN_Y,
  CAMERA_REACH,
  OPAQUE_OCCLUDER_MATERIALS,
  cameraReach,
  cullBackFacing,
  cullInvisibleFaces,
  enclosedFaces,
  invisibleFaces,
  isBackFacing,
  isFaceInsideBox,
  isUndersideHidden,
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
import {
  COMPUTED_DRAW_CALLS,
  COMPUTED_TRIANGLES,
  FRIEND_ART_1_1_FACES,
  FRIEND_ART_1_1_TRIANGLES,
  SCENE_BASE_TRIANGLES,
  SCENE_DETAIL_TRIANGLES,
  SCENE_DRAW_CALLS,
  SCENE_TRIANGLES,
  STRICT_RUNTIME_TRIANGLES,
  VISUAL_CAMERA_3_1A_FACES,
  VISUAL_CAMERA_3_1A_FACES_PER_OBJECT,
  VISUAL_CAMERA_3_1A_TRIANGLES,
} from './budgetBaseline'
import cinematicSource from './EndingCinematic.tsx?raw'
import rigSource from '../controller/usePlayerRig.ts?raw'

const worldSources = import.meta.glob(['../**/*.ts', '../**/*.tsx', '!../**/*.test.ts', '!../**/*.test.tsx'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>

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

/**
 * Task 1.1 of friend-art-upgrade: faces removed because no camera can see them, other than the back-facing side faces above. Undersides (-Y) at or below the lowest
 * camera height (CAMERA_MIN_Y) and faces completely inside another opaque box of the same object. The floor-flush skirting bottoms of `trim` are `openBottom`, not `hiddenFaces`.
 */
const INVISIBLE_FACES_PER_OBJECT: Readonly<Record<string, number>> = {
  'crt-television': 16,
  'vcr-deck': 16,
  'media-console': 12,
  'reference-monitor': 5,
  'crt-stack': 9,
  desk: 20,
  couch: 7,
}
const TRIM_SKIRTING_BOTTOMS = 13
const INVISIBLE_FACES = Object.values(INVISIBLE_FACES_PER_OBJECT).reduce((a, b) => a + b, 0)

/** True when the box `q` is opaque for a camera outside it: not transparent or additive, full opacity, no alpha test, single front side. */
const isOpaqueBox = (q: Part): boolean => {
  const m = materials[q.mat] as unknown as { transparent: boolean; opacity: number; alphaTest: number; side: number; visible: boolean }
  return isAxisBox(q) && !m.transparent && m.opacity === 1 && m.alphaTest === 0 && m.side === FrontSide && m.visible
}

/** The opaque box of `parts` that completely contains face `f` of `p` (pushed 0.1 mm outward), or undefined. */
const enclosingBox = (parts: readonly Part[], p: Part, f: number): Part | undefined => parts.find((q) => q !== p && isOpaqueBox(q) && isFaceInsideBox(p, f, q))

/** Why the removed face `f` of `p` can never be seen: 'back' (side face pointing away from the camera reach), 'under' (underside below the lowest eye) or 'enclosed'. */
function whyHidden(o: { name: string; parts: Part[] }, p: Part, f: number): 'back' | 'under' | 'enclosed' | 'visible' {
  if ([0, 1, 4, 5].includes(f) && isBackFacing(p, f, CAMERA_REACH, frameOf(o.name))) return 'back'
  if (isUndersideHidden(p, f)) return 'under'
  if (enclosingBox(o.parts, p, f)) return 'enclosed'
  return 'visible'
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

  it('budgets: 19,878 triangles (detail 19,206 + base 242 + friend figures 294 + tape beacon 40 + FOR J. case 96), 415 draw calls, 33 textures, texture memory under 8 MiB, 4 lights, strict runtime count 19,836', () => {
    const report = sceneDetailReport()
    expect(report.totalTriangles).toBe(COMPUTED_TRIANGLES) // 19,984 before friend-art-upgrade 1.1 (friends 3 x 40, task 2.1 of rescued-friends); 19,788 before friend-art-upgrade 2.1 (friends 3 x 98 now)
    expect(report.totalTriangles).toBe(19878) // 19,846 before intro-beacon-polish 2.1 (the beacon grew from 8 to 40 triangles), 19,750 before visual-camera-polish 3.1 part B (the FOR J. case)
    expect(report.totalTriangles).toBeLessThanOrEqual(20000)
    expect(report.totalTriangles).toBeLessThanOrEqual(SCENE_TRIANGLE_BUDGET)
    expect(20000 - report.totalTriangles).toBeGreaterThanOrEqual(120) // intro-beacon-polish 2.1: the new beacon used 32 of the 154 triangles that were left, 122 remain
    expect(report.totalTriangles).toBeLessThanOrEqual(19950) // the part B target: margin under the cap
    expect(report.detailTriangles).toBe(SCENE_DETAIL_TRIANGLES)
    expect(report.detailTriangles).toBe(19206) // 19,426 before visual-camera-polish 3.1 part A, 19,622 before friend-art-upgrade 1.1
    expect(report.baseTriangles).toBe(SCENE_BASE_TRIANGLES)
    expect(report.totalTriangles - report.friendTriangles - report.beaconTriangles - report.forJCaseTriangles).toBe(SCENE_TRIANGLES) // the scene before the friends: 19,448 (19,668 before 3.1 part A, 19,864 before friend-art-upgrade 1.1)
    expect(SCENE_TRIANGLES).toBe(19448)
    expect(SCENE_TRIANGLES).toBeLessThanOrEqual(19700) // requirement 1.2 of rescued-friends: at most 19,700 before the friends (19,650 was its floor, not a target any more)
    expect(FRIEND_ART_1_1_TRIANGLES).toBe(-196) // requirement 1.1: 180 to 220 triangles reclaimed
    expect(strictWorldTriangleCount()).toBe(STRICT_RUNTIME_TRIANGLES)
    expect(report.totalDrawCalls).toBe(COMPUTED_DRAW_CALLS)
    expect(report.totalDrawCalls - report.friendDrawCalls - report.beaconDrawCalls - report.forJCaseDrawCalls).toBe(SCENE_DRAW_CALLS) // friend-art-upgrade 1.1 splits no group: 402, as before
    expect(report.totalDrawCalls).toBeLessThanOrEqual(425)
    expect(report.totalDrawCalls).toBe(415) // 409 before the FOR J. case (visual-camera-polish 3.1 part B, 6 draw calls), 408 before the active-tape beacon (2.1), 405 before friend-art-upgrade 2.1: the head of each friend is a second mesh
    expect(report.textureCount).toBe(33) // 32 + the Character_Atlas
    expect(report.textureMemoryBytes).toBeLessThanOrEqual(8 * 1048576)
    expect(MAX_LIGHTS).toBe(4)
    expect(lightingSource.match(/<pointLight /g)?.length).toBe(3)
    expect(lightingSource.match(/<ambientLight /g)?.length).toBe(1)
  })

  it('removes exactly 56 back-facing faces (112 triangles) and 85 invisible faces (170 triangles) from the listed objects, 13 floor-flush skirting bottoms from the trim, and nothing from any other object', () => {
    let back = 0
    let invisible = 0
    for (const o of objects) {
      const n = o.parts.reduce((k, p) => k + (p.hiddenFaces?.length ?? 0), 0)
      expect(n, o.name).toBe((HIDDEN_FACES_PER_OBJECT[o.name] ?? 0) + (INVISIBLE_FACES_PER_OBJECT[o.name] ?? 0) + (VISUAL_CAMERA_3_1A_FACES_PER_OBJECT[o.name] ?? 0))
      back += HIDDEN_FACES_PER_OBJECT[o.name] ?? 0
      invisible += INVISIBLE_FACES_PER_OBJECT[o.name] ?? 0
    }
    expect(back).toBe(56)
    expect(back * 2).toBe(112)
    expect(invisible).toBe(INVISIBLE_FACES)
    expect(invisible).toBe(85)
    expect(invisible * 2).toBe(170)
    expect(objects.find((o) => o.name === 'trim')!.parts.filter((p) => p.openBottom).length).toBe(TRIM_SKIRTING_BOTTOMS)
    // Friend-art-upgrade 1.1 removes 98 faces in all: 85 hidden faces and 13 open bottoms, 196 triangles (requirement 1.1: 180 to 220).
    expect(invisible + TRIM_SKIRTING_BOTTOMS).toBe(FRIEND_ART_1_1_FACES)
    expect((invisible + TRIM_SKIRTING_BOTTOMS) * 2).toBe(-FRIEND_ART_1_1_TRIANGLES)
    expect(-FRIEND_ART_1_1_TRIANGLES).toBeGreaterThanOrEqual(180)
    expect(-FRIEND_ART_1_1_TRIANGLES).toBeLessThanOrEqual(220)
  })

  it('every removed face is back-facing from the whole camera reach, below the lowest camera height, or enclosed in an opaque box, on an unrotated single-sided box', () => {
    expect(CAMERA_REACH).toEqual(cameraReach(ROOM.bounds, PLAYER_RADIUS))
    expect(CAMERA_REACH).toEqual({ minX: -4.79, maxX: 9.09, minZ: -3.79, maxZ: 3.79 })
    const why = { back: 0, under: 0, enclosed: 0 }
    for (const o of objects) {
      const frame = frameOf(o.name)
      for (const p of o.parts) {
        for (const f of p.hiddenFaces ?? []) {
          const where = `${o.name} ${p.mat} face ${f} at ${p.pos.join(',')}`
          expect(p.geo, where).toBe('box')
          expect(isAxisBox(p), where).toBe(true)
          expect(materials[p.mat].side, where).toBe(FrontSide)
          // Not already counted as a floor or wall face.
          expect(p.culledFaces ?? [], where).not.toContain(f)
          const kind = whyHidden(o, p, f)
          expect(kind, where).not.toBe('visible')
          if (kind === 'visible') continue
          why[kind]++
          if (kind === 'back') {
            expect([0, 1, 4, 5], where).toContain(f)
            expect(isBackFacing(p, f, CAMERA_REACH, frame), where).toBe(true)
          }
        }
      }
    }
    expect(why).toEqual({ back: 56, under: expect.any(Number), enclosed: expect.any(Number) })
    expect(why.under + why.enclosed).toBe(INVISIBLE_FACES + VISUAL_CAMERA_3_1A_FACES)
    console.info(`[friend-art 1.1] hidden faces by reason: ${JSON.stringify(why)}`)
  })

  it('the lowest camera height is the one the code uses: walking eye 1.6 m plus a jump of 0 to 0.28 m, and the ending cinematic eases down to 1.25 m and no lower', () => {
    expect(CAMERA_MIN_Y).toBe(1.25)
    // Walking: camera.position.set(x, EYE_HEIGHT + vertical, z) with vertical clamped to [0, 0.28], so never below EYE_HEIGHT (1.6 m); there is no crouch.
    expect(rigSource).toMatch(/camera\.position\.set\(pos\.x, EYE_HEIGHT \+ verticalRef\.current, pos\.z\)/)
    expect(rigSource).toMatch(/Math\.max\(0, Math\.min\(0\.28, verticalRef\.current/)
    expect(EYE_HEIGHT).toBeGreaterThanOrEqual(CAMERA_MIN_Y)
    expect(rigSource).not.toMatch(/crouch/i)
    // Ending: the camera approaches the target y by a fraction per frame, so it stays between 1.6 m and the 1.25 m target.
    expect(cinematicSource).toMatch(/useRef\(\{ x: 0, y: 1\.25, z: -0\.95 \}\)/)
    expect(cinematicSource).not.toMatch(/const target = \{/)
    expect(cinematicSource).toMatch(/camera\.position\.y \+= \(target\.y - camera\.position\.y\) \* 0\.035/)
    // Nothing else in the world module moves the camera.
    const movers = Object.entries(worldSources)
      .filter(([, src]) => /\bcamera\.position\.(set|copy|lerp|add|sub|[xyz]\s*[-+*/]?=(?!=))/.test(src))
      .map(([file]) => file)
      .sort()
    expect(movers).toEqual(['../controller/usePlayerRig.ts', './EndingCinematic.tsx'])
  })

  it('the occluder materials are opaque and single-sided in the real materials', () => {
    for (const key of OPAQUE_OCCLUDER_MATERIALS) {
      const m = materials[key as keyof typeof materials] as unknown as { transparent: boolean; opacity: number; alphaTest: number; side: number; visible: boolean }
      expect(m, key).toBeDefined()
      expect(m.transparent, key).toBe(false)
      expect(m.opacity, key).toBe(1)
      expect(m.alphaTest, key).toBe(0)
      expect(m.side, key).toBe(FrontSide)
      expect(m.visible, key).toBe(true)
    }
  })

  it('property: from sampled camera positions in the reach (y from the lowest camera height up to a jump), every removed face is back-facing or hidden behind an opaque box the camera is outside of', () => {
    // Deterministic sampling (no random state): a fixed linear congruential generator.
    let s = 12345
    const next = () => {
      s = (s * 1664525 + 1013904223) % 4294967296
      return s / 4294967296
    }
    const cams = Array.from({ length: 300 }, () => ({
      x: CAMERA_REACH.minX + next() * (CAMERA_REACH.maxX - CAMERA_REACH.minX),
      y: CAMERA_MIN_Y + next() * (1.88 - CAMERA_MIN_Y),
      z: CAMERA_REACH.minZ + next() * (CAMERA_REACH.maxZ - CAMERA_REACH.minZ),
    }))
    // The corners of the reach and the lowest height are the extremes of the region: test them too.
    for (const x of [CAMERA_REACH.minX, CAMERA_REACH.maxX]) for (const z of [CAMERA_REACH.minZ, CAMERA_REACH.maxZ]) for (const y of [CAMERA_MIN_Y, 1.88]) cams.push({ x, y, z })
    const outside = (b: Box, c: { x: number; y: number; z: number }) => c.x < b.minX || c.x > b.maxX || c.y < b.minY || c.y > b.maxY || c.z < b.minZ || c.z > b.maxZ
    let frontFacingChecks = 0
    for (const o of objects) {
      if (frameOf(o.name)) continue // prop-local frames are covered by the back-facing proof above
      for (const p of o.parts) {
        for (const f of p.hiddenFaces ?? []) {
          const b = localBox(p)
          const normal: [number, number, number] = [f === 0 ? 1 : f === 1 ? -1 : 0, f === 2 ? 1 : f === 3 ? -1 : 0, f === 4 ? 1 : f === 5 ? -1 : 0]
          const plane = f === 0 ? b.maxX : f === 1 ? b.minX : f === 2 ? b.maxY : f === 3 ? b.minY : f === 4 ? b.maxZ : b.minZ
          const axisOf = f >> 1
          const occ = enclosingBox(o.parts, p, f)
          for (const c of cams) {
            const coord = axisOf === 0 ? c.x : axisOf === 1 ? c.y : c.z
            const front = (coord - plane) * normal[axisOf] > 1e-9
            if (!front) continue
            // The camera is on the outward side of the face plane: the face must be buried in an opaque box that the camera is outside of.
            frontFacingChecks++
            expect(occ, `${o.name} ${p.mat} face ${f} seen from ${JSON.stringify(c)}`).toBeDefined()
            expect(outside(localBox(occ!), c), `${o.name} ${p.mat} face ${f}: camera inside the occluder`).toBe(true)
          }
        }
      }
    }
    // Faces buried in a box do face the camera in some samples, so the enclosed branch is exercised.
    expect(frontFacingChecks).toBeGreaterThan(0)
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
          if (whyHidden(o, p, f) !== 'back') continue // undersides and enclosed faces are proven by whyHidden, not by a gap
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
    // 178 triangles before the label went, 166 after it, minus the 16 hidden faces of friend-art-upgrade 1.1 (32 triangles).
    expect(countTriangles(parts)).toBe(178 - 12 - INVISIBLE_FACES_PER_OBJECT['vcr-deck'] * 2)
  })

  it('the visible (drawn) bounding box of every edited object equals the bounding box of its full, unculled parts', () => {
    const edited = [...Object.keys(HIDDEN_FACES_PER_OBJECT), ...Object.keys(INVISIBLE_FACES_PER_OBJECT), ...Object.keys(VISUAL_CAMERA_3_1A_FACES_PER_OBJECT), 'trim']
    for (const name of [...new Set([...edited, 'vcr-deck'])]) {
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

  it('isUndersideHidden / isFaceInsideBox / enclosedFaces: decide undersides and buried faces, and ignore rotated parts, non-boxes and faces that touch the outside', () => {
    const box = (pos: Part['pos'], scale: Part['scale'], mat: Part['mat'] = 'wood', rot?: Part['rot']): Part => ({ geo: 'box', mat, pos, scale, ...(rot ? { rot } : {}) })
    // Underside: bottom at 1.25 m or below, -Y face only, unrotated boxes only.
    expect(isUndersideHidden(box([0, 1.05, 0], [1, 0.4, 1]), 3)).toBe(true) // bottom at 0.85
    expect(isUndersideHidden(box([0, 1.45, 0], [1, 0.4, 1]), 3)).toBe(true) // bottom at exactly 1.25
    expect(isUndersideHidden(box([0, 1.5, 0], [1, 0.4, 1]), 3)).toBe(false) // bottom at 1.3: a player can look up at it
    expect(isUndersideHidden(box([0, 0.5, 0], [1, 0.4, 1]), 2)).toBe(false) // the top face is never an underside
    expect(isUndersideHidden(box([0, 0.5, 0], [1, 0.4, 1], 'wood', [0.2, 0, 0]), 3)).toBe(false)
    expect(isUndersideHidden({ ...box([0, 0.5, 0], [1, 0.4, 1]), geo: 'cylinderLow' }, 3)).toBe(false)
    // Buried face: the face pushed 0.1 mm outward must lie inside the other box.
    const big = box([0, 0.5, 0], [2, 1, 2])
    const inner = box([0, 0.5, 0], [0.5, 0.5, 0.5])
    for (const f of [0, 1, 2, 3, 4, 5]) expect(isFaceInsideBox(inner, f, big), `face ${f}`).toBe(true)
    const touching = box([0, 0.5 + 0.5 - 0.25, 0], [0.5, 0.5, 0.5]) // its top (+Y) lies on the top of `big`: visible
    expect(isFaceInsideBox(touching, 2, big)).toBe(false)
    expect(isFaceInsideBox(touching, 3, big)).toBe(true)
    const wide = box([0, 0.5, 0], [3, 0.5, 0.5]) // sticks out of `big` along x: its +x and -x faces are outside
    expect(isFaceInsideBox(wide, 0, big)).toBe(false)
    expect(isFaceInsideBox(wide, 4, big)).toBe(false) // the +z face spans beyond big's x range
    expect(isFaceInsideBox(inner, 3, { ...big, rot: [0, 0.3, 0] })).toBe(false)
    // enclosedFaces uses opaque boxes only.
    expect(enclosedFaces(inner, [big, inner])).toEqual([0, 1, 2, 3, 4, 5])
    expect(enclosedFaces(inner, [{ ...big, mat: 'hifiDustCover' }, inner])).toEqual([])
    expect(enclosedFaces(inner, [inner])).toEqual([])
  })

  it('cullInvisibleFaces: removes a face only when every part of a draw-call group can drop it, never splits a group and keeps positions and sizes', () => {
    const box = (y: number, mat: Part['mat'], sy = 0.2): Part => ({ geo: 'box', mat, pos: [0, y, 0], scale: [0.4, sy, 0.4] })
    const keyOf = (p: Part) => `${p.geo}|${p.mat}`
    // Three woodDark boxes: two low (bottoms at 0.4 and 0.9) and one high (bottom at 1.4). The group keeps its bottoms, so nothing changes.
    const mixed = [box(0.5, 'woodDark'), box(1.0, 'woodDark'), box(1.5, 'woodDark')]
    const none = cullInvisibleFaces(mixed, keyOf)
    expect(none.map((p) => p.hiddenFaces)).toEqual([undefined, undefined, undefined])
    expect(none).toEqual(mixed)
    // Without the high one both low boxes lose the -Y face together.
    const low = cullInvisibleFaces(mixed.slice(0, 2), keyOf)
    expect(low.map((p) => p.hiddenFaces)).toEqual([[3], [3]])
    expect(new Set(low.map(keyOf)).size).toBe(1)
    for (let i = 0; i < low.length; i++) {
      expect(low[i].pos).toBe(mixed[i].pos)
      expect(low[i].scale).toBe(mixed[i].scale)
    }
    // A face that is already removed is not added again; an already open bottom stays the only removal.
    expect(cullInvisibleFaces([{ ...box(0.5, 'wood'), openBottom: true }], keyOf)[0].hiddenFaces).toBeUndefined()
  })
})

/**
 * Task 3.1 part A of visual-camera-polish: 110 more invisible faces (220 triangles) reclaimed so the detailed FOR J. case of part B fits under 20,000.
 * The faces are undersides at or below the lowest camera height (1.25 m) and, outside the shelves, faces buried in an opaque box of the same object.
 * Colliders, footprints and every part's position and size are untouched; the visible bounding box and the draw-call groups are checked by the tests above
 * (these objects are part of the `edited` list there).
 */
describe('task 3.1 part A (visual-camera-polish): invisible-face reclaim', () => {
  const objects = declaredObjects()
  const byName = (name: string) => objects.find((o) => o.name === name)!
  const olderFaces = (name: string) => (HIDDEN_FACES_PER_OBJECT[name] ?? 0) + (INVISIBLE_FACES_PER_OBJECT[name] ?? 0)
  const removedCount = (name: string) => byName(name).parts.reduce((n, p) => n + (p.hiddenFaces?.length ?? 0), 0)

  it('removes 110 faces (220 triangles) from nine objects: filing cabinets 32 each, crates 12 and 10, armchair 8, shelves 4 each, corner posts 4', () => {
    expect(VISUAL_CAMERA_3_1A_FACES_PER_OBJECT).toEqual({
      'filing-cabinet-a': 32,
      'filing-cabinet-b': 32,
      'corner-posts': 4,
      armchair: 8,
      'crate-a': 12,
      'crate-b': 10,
      'shelf-a': 4,
      'shelf-b': 4,
      'shelf-c': 4,
    })
    expect(Object.values(VISUAL_CAMERA_3_1A_FACES_PER_OBJECT).reduce((a, b) => a + b, 0)).toBe(110)
    expect(VISUAL_CAMERA_3_1A_FACES).toBe(110)
    expect(VISUAL_CAMERA_3_1A_TRIANGLES).toBe(-220)
    for (const [name, n] of Object.entries(VISUAL_CAMERA_3_1A_FACES_PER_OBJECT)) expect(removedCount(name) - olderFaces(name), name).toBe(n)
  })

  it('each object loses exactly 2 triangles per removed face and nothing else: parts, positions and sizes are the same as with every face restored', () => {
    let saved = 0
    for (const name of Object.keys(VISUAL_CAMERA_3_1A_FACES_PER_OBJECT)) {
      const o = byName(name)
      const full = o.parts.map(restored)
      o.parts.forEach((p, i) => {
        expect(p.pos).toEqual(full[i].pos)
        expect(p.scale).toEqual(full[i].scale)
        expect(p.mat).toBe(full[i].mat)
      })
      const removed = o.parts.reduce((n, p) => n + removedFaces(p).length, 0)
      expect(countTriangles(full) - countTriangles(o.parts), name).toBe(removed * 2)
      if (!name.startsWith('shelf-')) expect(sceneDetailReport().objects.find((q) => q.name === name)!.triangles, name).toBe(countTriangles(o.parts)) // a shelf report also counts its books
      saved += (removedCount(name) - olderFaces(name)) * 2
    }
    expect(saved).toBe(-VISUAL_CAMERA_3_1A_TRIANGLES)
  })

  it('every removed face of these objects is an underside at or below 1.25 m or buried in an opaque box, and the shelves lose undersides only', () => {
    for (const name of Object.keys(VISUAL_CAMERA_3_1A_FACES_PER_OBJECT)) {
      const o = byName(name)
      for (const p of o.parts) {
        for (const f of p.hiddenFaces ?? []) {
          const kind = whyHidden(o, p, f)
          expect(kind, `${name} ${p.mat} face ${f}`).not.toBe('visible')
        }
      }
    }
    // The shelf panels are taller than the eye, so a camera could stand inside them if colliders were ignored: only undersides are removed there.
    for (const name of ['shelf-a', 'shelf-b', 'shelf-c']) {
      const o = byName(name)
      for (const p of o.parts) for (const f of p.hiddenFaces ?? []) expect(whyHidden(o, p, f), `${name} ${p.mat} face ${f}`).not.toBe('enclosed')
      const undersides = o.parts.reduce((n, p) => n + (p.hiddenFaces ?? []).filter((f) => isUndersideHidden(p, f)).length, 0)
      expect(undersides, name).toBe(4)
    }
    // The corner posts, crates and armchair lose their undersides (all start below 1.25 m); the filing cabinets also lose the dark drawer faces buried in their gap outlines.
    for (const name of ['corner-posts', 'crate-a', 'crate-b']) {
      const o = byName(name)
      const undersides = o.parts.reduce((n, p) => n + (p.hiddenFaces ?? []).filter((f) => isUndersideHidden(p, f)).length, 0)
      expect(undersides - olderFaces(name), name).toBe(VISUAL_CAMERA_3_1A_FACES_PER_OBJECT[name])
    }
  })

  it('a second cull finds nothing more to remove in these objects: no visible face is left that the cull rule could drop', () => {
    for (const name of ['filing-cabinet-a', 'filing-cabinet-b', 'corner-posts', 'armchair', 'crate-a', 'crate-b']) {
      const o = byName(name)
      const again = cullInvisibleFaces(o.parts, partGroupKey)
      expect(again.map((p) => removedFaces(p).join('.')), name).toEqual(o.parts.map((p) => removedFaces(p).join('.')))
    }
    // The shelf frame is culled with its own metric-board group key, and a face stays when another board of the same group cannot drop it: that is
    // proven by the group tests above (no group is split, every part of a group has the same removed faces), so the shelves are not repeated here.
  })

  it('undersidesOnly: skips buried faces and keeps undersides, so a face inside a tall box stays drawn', () => {
    const box = (pos: Part['pos'], scale: Part['scale'], mat: Part['mat'] = 'wood'): Part => ({ geo: 'box', mat, pos, scale })
    const big = box([0, 1.5, 0], [2, 2, 2]) // top at 2.5 m: a camera could stand inside it
    const inner = box([0, 1.5, 0], [0.5, 0.5, 0.5]) // bottom at 1.25 m
    expect(invisibleFaces(inner, [big, inner])).toEqual([0, 1, 2, 3, 4, 5])
    expect(invisibleFaces(inner, [big, inner], true)).toEqual([3])
    const keyOf = (p: Part) => p.mat
    const tall = { ...big, mat: 'woodDark' as const }
    // Both bottoms are at or below 1.25 m, so each loses its underside; the inner box keeps its other five faces.
    expect(cullInvisibleFaces([tall, inner], keyOf, true).map((p) => p.hiddenFaces)).toEqual([[3], [3]])
    expect(cullInvisibleFaces([tall, inner], keyOf).map((p) => p.hiddenFaces)).toEqual([[3], [0, 1, 2, 3, 4, 5]])
  })
})
