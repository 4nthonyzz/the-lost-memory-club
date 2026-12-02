// @vitest-environment node
/**
 * intro-beacon-polish 2.1: the soft active-tape beacon (glow pool + haze shaft, one merged vertex-coloured geometry, one private additive
 * material). Pure geometry, placement, clearance, material, wiring and budget checks (no WebGL).
 * Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 3.1, 3.2, 3.4, 3.5.
 */
import { describe, expect, it } from 'vitest'
import { AdditiveBlending, DoubleSide } from 'three'
import { FIRST_TAPE_ID, SECOND_TAPE_ID, THIRD_TAPE_ID, type WorldTapeId } from '../../core/contracts'
import { INTERACTABLE_DEFS, PICKUP_PLACEMENT, ROOM, TAPE_RENDER_HEIGHT } from '../layout/roomLayout'
import { shelfPlankLevels } from '../layout/shelfPlanks'
import { BEACON_DRAW_CALLS, BEACON_TRIANGLES as BASELINE_BEACON_TRIANGLES, COMPUTED_DRAW_CALLS, COMPUTED_TRIANGLES, STRICT_RUNTIME_TRIANGLES } from './budgetBaseline'
import { M3_LIGHT_COUNT } from './Lighting'
import { SCENE_TRIANGLE_BUDGET, sceneDetailReport, strictWorldTriangleCount } from './modelDetail'
import { TEXTURE_IDS, totalTextureMemoryBytes } from './proceduralTextures'
import { orientedHalfExtents, shelfContents } from './shelfModel'
import {
  BEACON_INTENSITY_MIN,
  BEACON_POOL_LIFT,
  BEACON_SHAFT_HEIGHT,
  BEACON_TRIANGLES,
  beaconIntensity,
  beaconPlacement,
  beaconTargetId,
  buildBeaconGeometry,
  createBeaconMaterial,
} from './tapeBeacon'
import beaconSource from './tapeBeacon.ts?raw'
import layoutSource from '../layout/roomLayout.ts?raw'
import propsSource from './Props.tsx?raw'
import worldSceneSource from '../WorldScene.tsx?raw'

const TAPES: readonly WorldTapeId[] = [FIRST_TAPE_ID, SECOND_TAPE_ID, THIRD_TAPE_ID]
const TIMES = [0, 150, 471, 1000, 2718, 98765]

/** The TapeBeacon component source, from its declaration to the next component. */
const beaconComponent = propsSource.slice(propsSource.indexOf('function TapeBeacon'), propsSource.indexOf('Task 41.3'))

const vertex = (data: ReturnType<typeof buildBeaconGeometry>, i: number) => ({
  p: [data.positions[i * 3], data.positions[i * 3 + 1], data.positions[i * 3 + 2]] as const,
  c: [data.colors[i * 3], data.colors[i * 3 + 1], data.colors[i * 3 + 2]] as const,
})
const lum = (c: readonly number[]) => c[0] + c[1] + c[2]

describe('beaconTargetId (renders for the active, uncollected tape only)', () => {
  it('returns the active tape while it is available', () => {
    expect(beaconTargetId(FIRST_TAPE_ID, [FIRST_TAPE_ID])).toBe(FIRST_TAPE_ID)
    expect(beaconTargetId(SECOND_TAPE_ID, [SECOND_TAPE_ID])).toBe(SECOND_TAPE_ID)
  })

  it('returns null for a null or absent active tape, so nothing is drawn', () => {
    expect(beaconTargetId(null, [FIRST_TAPE_ID])).toBeNull()
    expect(beaconTargetId(undefined, [FIRST_TAPE_ID])).toBeNull()
  })

  it('returns null once the tape is collected (no longer available)', () => {
    expect(beaconTargetId(SECOND_TAPE_ID, [FIRST_TAPE_ID])).toBeNull()
    expect(beaconTargetId(FIRST_TAPE_ID, [])).toBeNull()
  })

  it('TapeBeacon renders nothing when the id or its geometry is null', () => {
    expect(beaconComponent).toContain('if (placement === null || geometry === null) return null')
  })
})

describe('geometry (pure builder)', () => {
  it.each(TAPES)('%s: pool rim and shaft top ring are exactly (0,0,0); the pool centre and shaft base are non-zero and warm', (id) => {
    const data = buildBeaconGeometry(beaconPlacement(id).spec)
    for (let i = data.poolRimStart; i < data.poolRimStart + data.poolRimCount; i++) expect(vertex(data, i).c).toEqual([0, 0, 0])
    const vertexCount = data.positions.length / 3
    for (let i = data.shaftTopStart; i < vertexCount; i++) expect(vertex(data, i).c).toEqual([0, 0, 0])
    for (const i of [0, data.shaftBaseStart]) {
      const c = vertex(data, i).c
      expect(lum(c)).toBeGreaterThan(0)
      expect(c[0]).toBeGreaterThanOrEqual(c[1]) // warm: red >= green >= blue
      expect(c[1]).toBeGreaterThanOrEqual(c[2])
      expect(c[0]).toBeGreaterThan(c[2])
    }
  })

  it.each(TAPES)('%s: colour never rises with distance from the pool centre or with height up the shaft', (id) => {
    const spec = beaconPlacement(id).spec
    const data = buildBeaconGeometry(spec)
    const pool = Array.from({ length: data.shaftBaseStart }, (_, i) => vertex(data, i))
    const dist = (v: (typeof pool)[number]) => Math.hypot(v.p[0] / spec.poolRadiusX, v.p[2] / spec.poolRadiusZ)
    const byDist = [...pool].sort((a, b) => dist(a) - dist(b))
    for (let i = 1; i < byDist.length; i++) expect(lum(byDist[i].c)).toBeLessThanOrEqual(lum(byDist[i - 1].c) + 1e-9)
    expect(lum(byDist[0].c)).toBeGreaterThan(lum(byDist[byDist.length - 1].c))
    const vertexCount = data.positions.length / 3
    const shaft = Array.from({ length: vertexCount - data.shaftBaseStart }, (_, i) => vertex(data, data.shaftBaseStart + i))
    const byY = [...shaft].sort((a, b) => a.p[1] - b.p[1])
    for (let i = 1; i < byY.length; i++) expect(lum(byY[i].c)).toBeLessThanOrEqual(lum(byY[i - 1].c) + 1e-9)
    expect(lum(byY[0].c)).toBeGreaterThan(0)
  })

  it.each(TAPES)('%s: the shaft top is 0.28 to 0.35 m above the tape top; the shaft is wider at the base; the pool sits 1 to 2 mm above the surface', (id) => {
    const spec = beaconPlacement(id).spec
    const data = buildBeaconGeometry(spec)
    const vertexCount = data.positions.length / 3
    const topY = Math.max(...Array.from({ length: vertexCount }, (_, i) => vertex(data, i).p[1]))
    const above = topY - TAPE_RENDER_HEIGHT
    expect(above).toBeGreaterThanOrEqual(0.28)
    expect(above).toBeLessThanOrEqual(0.35)
    expect(above).toBeCloseTo(BEACON_SHAFT_HEIGHT, 6) // float32 positions
    for (let i = data.shaftTopStart; i < vertexCount; i++) expect(vertex(data, i).p[1]).toBeCloseTo(topY, 6)
    expect(spec.shaftBaseRadius).toBeGreaterThan(spec.shaftTopRadius)
    for (let i = 0; i < data.shaftBaseStart; i++) {
      expect(vertex(data, i).p[1]).toBeGreaterThanOrEqual(0.001)
      expect(vertex(data, i).p[1]).toBeLessThanOrEqual(0.002)
    }
    expect(BEACON_POOL_LIFT).toBeGreaterThanOrEqual(0.001)
  })

  it.each(TAPES)('%s: colour follows (1 - t)^2 of the normalized distance (pool) and height (shaft) at every ring vertex, with intermediate rings', (id) => {
    const spec = beaconPlacement(id).spec
    const data = buildBeaconGeometry(spec)
    const [tr, tg, tb] = spec.tint
    const expectFade = (i: number, t: number) => {
      const k = (1 - t) ** 2
      const c = vertex(data, i).c
      expect(c[0]).toBeCloseTo(tr * k, 5)
      expect(c[1]).toBeCloseTo(tg * k, 5)
      expect(c[2]).toBeCloseTo(tb * k, 5)
    }
    // Pool: normalized distance from the centre (elliptical radius).
    const poolFades = new Set<string>()
    for (let i = 0; i < data.shaftBaseStart; i++) {
      const p = vertex(data, i).p
      const t = Math.hypot(p[0] / spec.poolRadiusX, p[2] / spec.poolRadiusZ)
      expectFade(i, t)
      poolFades.add(t.toFixed(3))
    }
    expect([...poolFades].filter((t) => t !== '0.000' && t !== '1.000').length).toBeGreaterThanOrEqual(1)
    // Shaft: normalized height between the base ring and the top ring.
    const baseY = vertex(data, data.shaftBaseStart).p[1]
    const topY = vertex(data, data.shaftTopStart).p[1]
    const shaftFades = new Set<string>()
    for (let i = data.shaftBaseStart; i < data.positions.length / 3; i++) {
      const t = (vertex(data, i).p[1] - baseY) / (topY - baseY)
      expectFade(i, t)
      shaftFades.add(t.toFixed(3))
    }
    expect([...shaftFades].filter((t) => t !== '0.000' && t !== '1.000').length).toBeGreaterThanOrEqual(1)
    // The mid rings are visibly darker than a linear fade would be.
    expect(vertex(data, data.shaftMidStart).c[0]).toBeLessThan(tr * 0.5)
    expect(vertex(data, data.poolInnerStart).c[0]).toBeLessThan(tr * 0.5)
  })

  it('is low-poly and merged: 24 pool + 16 shaft triangles (8 pool segments, 2 pool rings; 4 shaft sides, 3 shaft rings), valid indices, every vertex used', () => {
    const data = buildBeaconGeometry(beaconPlacement(FIRST_TAPE_ID).spec)
    expect(data.indices.length / 3).toBe(40)
    expect(BEACON_TRIANGLES).toBe(40)
    const vertexCount = data.positions.length / 3
    expect(vertexCount).toBe(1 + 2 * 8 + 3 * 4)
    expect(new Set(data.indices).size).toBe(vertexCount)
    for (const i of data.indices) expect(i).toBeLessThan(vertexCount)
    expect(data.colors.length).toBe(data.positions.length)
  })
})

describe('placement and clearance (per tape)', () => {
  /** World AABB of the whole beacon geometry for a tape. */
  const bounds = (id: WorldTapeId) => {
    const pl = beaconPlacement(id)
    const data = buildBeaconGeometry(pl.spec)
    const b = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity }
    for (let i = 0; i < data.positions.length / 3; i++) {
      const [x, y, z] = vertex(data, i).p
      b.minX = Math.min(b.minX, pl.base[0] + x)
      b.maxX = Math.max(b.maxX, pl.base[0] + x)
      b.minY = Math.min(b.minY, pl.base[1] + y)
      b.maxY = Math.max(b.maxY, pl.base[1] + y)
      b.minZ = Math.min(b.minZ, pl.base[2] + z)
      b.maxZ = Math.max(b.maxZ, pl.base[2] + z)
    }
    return b
  }
  const overlaps = (a: ReturnType<typeof bounds>, o: ReturnType<typeof bounds>) =>
    a.minX < o.maxX && a.maxX > o.minX && a.minY < o.maxY && a.maxY > o.minY && a.minZ < o.maxZ && a.maxZ > o.minZ

  it.each(TAPES)('%s: stands on the tape centre, on the tape surface, inside the footprint of that surface', (id) => {
    const pl = PICKUP_PLACEMENT[id]
    const b = beaconPlacement(id)
    expect(b.base[0]).toBeCloseTo((pl.box.minX + pl.box.maxX) / 2, 9)
    expect(b.base[2]).toBeCloseTo((pl.box.minZ + pl.box.maxZ) / 2, 9)
    expect(b.base[1]).toBe(pl.bottomY)
    const surface = ROOM.props.find((p) => p.id === pl.surfaceId)!
    const w = bounds(id)
    expect(w.minX).toBeGreaterThanOrEqual(surface.box.minX)
    expect(w.maxX).toBeLessThanOrEqual(surface.box.maxX)
    expect(w.minZ).toBeGreaterThanOrEqual(surface.box.minZ)
    expect(w.maxZ).toBeLessThanOrEqual(surface.box.maxZ)
  })

  it.each([FIRST_TAPE_ID, SECOND_TAPE_ID] as const)('%s: the shaft stays inside the bookcase bay, under the plank above, and touches no book or other pickup', (id) => {
    const pl = PICKUP_PLACEMENT[id]
    const shelf = ROOM.props.find((p) => p.id === pl.surfaceId)!
    expect(beaconPlacement(id).inBay).toBe(true)
    const plank = shelfPlankLevels(shelf.height)[pl.level!]
    const w = bounds(id)
    // Clearance to the underside of the plank above: at least 0.1 m.
    expect(plank.ceil - w.maxY).toBeGreaterThanOrEqual(0.1)
    // Books and slipcases of this bookcase (the real, seeded contents).
    for (const book of shelfContents(shelf.id, shelf.box, shelf.height).instances) {
      const h = orientedHalfExtents(book.size, book.rot)
      const bb = {
        minX: book.pos[0] - h[0], maxX: book.pos[0] + h[0], minY: book.pos[1] - h[1], maxY: book.pos[1] + h[1], minZ: book.pos[2] - h[2], maxZ: book.pos[2] + h[2],
      }
      expect(overlaps(w, bb), `${id} beacon intersects a ${book.group} book at ${book.pos.map((n) => n.toFixed(3)).join(',')}`).toBe(false)
    }
    // Other pickups on the same surface.
    for (const other of Object.values(PICKUP_PLACEMENT)) {
      if (other.id === id) continue
      const ob = { minX: other.box.minX, maxX: other.box.maxX, minY: other.bottomY, maxY: other.topY, minZ: other.box.minZ, maxZ: other.box.maxZ }
      expect(overlaps(w, ob), `${id} beacon intersects ${other.id}`).toBe(false)
    }
  })

  it('tape-003 stands directly above the tape on filing-cabinet-b with open air above and no neighbour touched', () => {
    const id = THIRD_TAPE_ID
    expect(beaconPlacement(id).inBay).toBe(false)
    const w = bounds(id)
    expect(w.maxY).toBeLessThan(ROOM.height)
    for (const p of ROOM.props) {
      if (p.kind === 'tape' || p.id === 'filing-cabinet-b') continue
      const o = { minX: p.box.minX, maxX: p.box.maxX, minY: p.elevation ?? 0, maxY: (p.elevation ?? 0) + p.height, minZ: p.box.minZ, maxZ: p.box.maxZ }
      expect(overlaps(w, o), `${id} beacon intersects ${p.id}`).toBe(false)
    }
    for (const wall of ROOM.walls) {
      expect(w.minX < wall.maxX && w.maxX > wall.minX && w.minZ < wall.maxZ && w.maxZ > wall.minZ, 'beacon intersects a wall').toBe(false)
    }
    for (const other of Object.values(PICKUP_PLACEMENT)) {
      if (other.id === id) continue
      const ob = { minX: other.box.minX, maxX: other.box.maxX, minY: other.bottomY, maxY: other.topY, minZ: other.box.minZ, maxZ: other.box.maxZ }
      expect(overlaps(w, ob), `${id} beacon intersects ${other.id}`).toBe(false)
    }
  })
})

describe('material', () => {
  it('is additive, transparent, depthWrite false, vertexColors true, with no map', () => {
    const m = createBeaconMaterial()
    expect(m.type).toBe('MeshBasicMaterial')
    expect(m.blending).toBe(AdditiveBlending)
    expect(m.transparent).toBe(true)
    expect(m.depthWrite).toBe(false)
    expect(m.vertexColors).toBe(true)
    expect(m.map).toBeNull()
    expect(m.side).toBe(DoubleSide)
    m.dispose()
  })

  it('each call returns a new private instance; the component memoizes it once and disposes it on unmount', () => {
    const a = createBeaconMaterial()
    const b = createBeaconMaterial()
    expect(a).not.toBe(b)
    a.dispose()
    b.dispose()
    expect(beaconComponent).toContain('useMemo(() => createBeaconMaterial(), [])')
    expect(beaconComponent).toContain('material.dispose()')
    expect(beaconComponent).toContain('geometry?.dispose()')
  })

  it('the geometry is built in a memo (once per tape), never inside the frame loop', () => {
    expect(beaconComponent).toMatch(/useMemo\(\(\) => \{[\s\S]*buildBeaconGeometry\(placement\.spec\)/)
    const frame = beaconComponent.slice(beaconComponent.indexOf('useFrame'), beaconComponent.indexOf('if (placement === null'))
    expect(frame).not.toContain('buildBeaconGeometry')
  })

  it('does not share or touch the shared lampConeTable material or the collar geometry', () => {
    for (const src of [beaconSource, beaconComponent]) {
      expect(src).not.toMatch(/lampConeTable|geometries\.collar|materials\./)
    }
  })
})

describe('breathing', () => {
  it('is steady under reduced motion at every time, and low', () => {
    const steady = beaconIntensity(0, true)
    for (const t of TIMES) expect(beaconIntensity(t, true)).toBe(steady)
    expect(steady).toBeLessThan(1)
    expect(steady).toBeGreaterThan(0)
  })

  it('breathes within [0.5, 1] otherwise', () => {
    const values = TIMES.map((t) => beaconIntensity(t, false))
    for (const v of values) {
      expect(v).toBeGreaterThanOrEqual(BEACON_INTENSITY_MIN - 1e-9)
      expect(v).toBeLessThanOrEqual(1 + 1e-9)
    }
    expect(new Set(values.map((v) => v.toFixed(4))).size).toBeGreaterThan(1)
  })

  it('TapeBeacon reads useReducedMotion and sets the private material colour per frame without allocating', () => {
    expect(beaconComponent).toContain('useReducedMotion()')
    expect(beaconComponent).toContain('material.color.setScalar(beaconIntensity(performance.now(), reduced))')
    const frame = beaconComponent.slice(beaconComponent.indexOf('useFrame'), beaconComponent.indexOf('if (placement === null'))
    expect(frame).not.toMatch(/new\s+\w+|\[.*\]|\{.*:/s)
  })
})

describe('no new lights or textures', () => {
  it('adds no light, texture or map in the beacon code', () => {
    for (const src of [beaconSource, beaconComponent]) {
      expect(src).not.toMatch(/pointLight|spotLight|directionalLight|ambientLight|hemisphereLight/)
      expect(src).not.toMatch(/CanvasTexture|TextureLoader|new\s+\w*Texture|\.clone\(\)|map:|\.map\s*=/)
    }
    expect(M3_LIGHT_COUNT).toBe(4)
    expect(TEXTURE_IDS).toHaveLength(33)
    expect(totalTextureMemoryBytes()).toBe(8208061)
    expect(sceneDetailReport().textureCount).toBe(33)
  })
})

describe('not targetable, not a collider, not an occluder', () => {
  it('has no raycast target, and the layout, interactables and colliders know nothing of it', () => {
    expect(beaconComponent).toContain('raycast={() => null}')
    expect(layoutSource).not.toMatch(/beacon/i)
    expect(INTERACTABLE_DEFS.some((d) => /beacon/i.test(d.id))).toBe(false)
    expect(ROOM.props.some((p) => /beacon/i.test(p.id))).toBe(false)
    expect(beaconSource).not.toMatch(/import[^;]*(COLLIDERS|INTERACTABLE_DEFS|colliderOf)/)
  })

  it('never writes depth (transparent, depthWrite false), so it cannot occlude anything', () => {
    const m = createBeaconMaterial()
    expect(m.depthWrite).toBe(false)
    m.dispose()
  })
})

describe('budget', () => {
  it('costs 40 triangles in one merged draw call, counted in the report', () => {
    expect(BASELINE_BEACON_TRIANGLES).toBe(BEACON_TRIANGLES)
    expect(BEACON_TRIANGLES).toBe(40)
    expect(BEACON_DRAW_CALLS).toBe(1)
    const report = sceneDetailReport()
    expect(report.beaconTriangles).toBe(BEACON_TRIANGLES)
    expect(report.beaconDrawCalls).toBe(1)
  })

  it('totals 19,878 triangles (at most 20,000; 19,846 with the old 8-triangle tube) and 415 draw calls (at most 425)', () => {
    const report = sceneDetailReport()
    expect(report.totalTriangles).toBe(19878)
    expect(report.totalTriangles).toBe(COMPUTED_TRIANGLES)
    expect(report.totalTriangles).toBeLessThanOrEqual(SCENE_TRIANGLE_BUDGET)
    expect(strictWorldTriangleCount()).toBe(19836)
    expect(strictWorldTriangleCount()).toBe(STRICT_RUNTIME_TRIANGLES)
    expect(report.totalDrawCalls).toBe(415)
    expect(report.totalDrawCalls).toBe(COMPUTED_DRAW_CALLS)
    expect(report.totalDrawCalls).toBeLessThanOrEqual(425)
    expect(report.textureMemoryBytes).toBeLessThanOrEqual(8 * 1048576)
  })
})

describe('wiring', () => {
  it('Props takes a typed activeTapeId and renders the beacon only for the available active tape', () => {
    expect(propsSource).toMatch(/activeTapeId\?: WorldTapeId \| null/)
    expect(propsSource).toContain('<TapeBeacon id={beaconTargetId(activeTapeId, availableWorldTapes)} />')
  })

  it('WorldScene declares the typed prop and passes it down to Props', () => {
    expect(worldSceneSource).toMatch(/activeTapeId\?: WorldTapeId \| null/)
    expect(worldSceneSource).toContain('activeTapeId={activeTapeId} handAction')
    expect(worldSceneSource).toContain('activeTapeId={activeTapeId ?? null}')
  })
})
