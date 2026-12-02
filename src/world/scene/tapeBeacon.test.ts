// @vitest-environment node
/**
 * visual-camera-polish 2.1: the active-tape beacon. Pure placement, pulse, wiring and budget checks (no WebGL).
 * Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7.
 */
import { describe, expect, it } from 'vitest'
import { FIRST_TAPE_ID, SECOND_TAPE_ID, THIRD_TAPE_ID, type WorldTapeId } from '../../core/contracts'
import { INTERACTABLE_DEFS, PICKUP_PLACEMENT, ROOM } from '../layout/roomLayout'
import { shelfPlankLevels } from '../layout/shelfPlanks'
import { BEACON_DRAW_CALLS, BEACON_TRIANGLES as BASELINE_BEACON_TRIANGLES, COMPUTED_DRAW_CALLS, COMPUTED_TRIANGLES } from './budgetBaseline'
import { M3_LIGHT_COUNT } from './Lighting'
import { GEOMETRY_TRIANGLES, SCENE_TRIANGLE_BUDGET, sceneDetailReport } from './modelDetail'
import { TEXTURE_IDS, totalTextureMemoryBytes } from './proceduralTextures'
import { materials } from './sharedResources'
import {
  BEACON_HEIGHT,
  BEACON_PULSE_MIN,
  BEACON_TRIANGLES,
  BEACON_WIDTH,
  beaconPlacement,
  beaconPulseScale,
  beaconTargetId,
} from './tapeBeacon'
import beaconSource from './tapeBeacon.ts?raw'
import layoutSource from '../layout/roomLayout.ts?raw'
import propsSource from './Props.tsx?raw'
import worldSceneSource from '../WorldScene.tsx?raw'

const TAPES: readonly WorldTapeId[] = [FIRST_TAPE_ID, SECOND_TAPE_ID, THIRD_TAPE_ID]
const TIMES = [0, 150, 471, 1000, 2718, 98765]

/** The TapeBeacon component source, from its declaration to the next component. */
const beaconComponent = propsSource.slice(propsSource.indexOf('function TapeBeacon'), propsSource.indexOf('Task 41.3'))

describe('beaconTargetId (renders for the active tape only)', () => {
  it('returns the active tape while it is available', () => {
    expect(beaconTargetId(FIRST_TAPE_ID, [FIRST_TAPE_ID])).toBe(FIRST_TAPE_ID)
    expect(beaconTargetId(SECOND_TAPE_ID, [SECOND_TAPE_ID])).toBe(SECOND_TAPE_ID)
  })

  it('returns null for a null or absent active tape, so nothing is drawn', () => {
    expect(beaconTargetId(null, [FIRST_TAPE_ID])).toBeNull()
    expect(beaconTargetId(undefined, [FIRST_TAPE_ID])).toBeNull()
  })

  it('returns null when the tape is hidden (not available), so the beam never points at it', () => {
    expect(beaconTargetId(SECOND_TAPE_ID, [FIRST_TAPE_ID])).toBeNull()
    expect(beaconTargetId(FIRST_TAPE_ID, [])).toBeNull()
  })
})

describe('placement', () => {
  it.each(TAPES)('%s: the beam rises from just above the tape, 0.6 to 1.0 m tall', (id) => {
    const pl = PICKUP_PLACEMENT[id]
    const b = beaconPlacement(id)
    expect(b.base[1]).toBeGreaterThan(pl.topY)
    expect(b.base[1] - pl.topY).toBeLessThanOrEqual(0.05)
    expect(b.height).toBeGreaterThanOrEqual(0.6)
    expect(b.height).toBeLessThanOrEqual(1.0)
    expect(b.height).toBe(BEACON_HEIGHT)
    expect(b.width).toBe(BEACON_WIDTH)
    // Same z as the tape centre.
    expect(b.base[2]).toBeCloseTo((pl.box.minZ + pl.box.maxZ) / 2, 9)
  })

  it('tape-003 stands directly above the tape on filing-cabinet-b', () => {
    const pl = PICKUP_PLACEMENT[THIRD_TAPE_ID]
    const b = beaconPlacement(THIRD_TAPE_ID)
    expect(b.inFrontOfShelf).toBe(false)
    expect(b.base[0]).toBeCloseTo((pl.box.minX + pl.box.maxX) / 2, 9)
    expect(b.base[0] - b.width / 2).toBeGreaterThanOrEqual(pl.box.minX)
    expect(b.base[0] + b.width / 2).toBeLessThanOrEqual(pl.box.maxX)
  })

  it.each([FIRST_TAPE_ID, SECOND_TAPE_ID] as const)('%s: the plank above is too close for a full beam, so it stands in front of the shelf face', (id) => {
    const pl = PICKUP_PLACEMENT[id]
    const shelf = ROOM.props.find((p) => p.id === pl.surfaceId)!
    const plank = shelfPlankLevels(shelf.height)[pl.level!]
    // Room between the tape top and the underside of the plank above: shorter than the beam.
    expect(plank.ceil - pl.topY).toBeLessThan(BEACON_HEIGHT)
    const b = beaconPlacement(id)
    expect(b.inFrontOfShelf).toBe(true)
    // The beam footprint lies fully outside the bookcase footprint, on the room side (+x), so it cannot pass through any plank, book or cornice.
    expect(b.base[0] - b.width / 2).toBeGreaterThanOrEqual(shelf.box.maxX)
  })

  it.each(TAPES)('%s: the beam volume intersects no solid prop, wall or the ceiling', (id) => {
    const b = beaconPlacement(id)
    const x0 = b.base[0] - b.width / 2
    const x1 = b.base[0] + b.width / 2
    const z0 = b.base[2] - b.width / 2
    const z1 = b.base[2] + b.width / 2
    const y0 = b.base[1]
    const y1 = b.base[1] + b.height
    expect(y1).toBeLessThan(ROOM.height)
    for (const p of ROOM.props) {
      if (p.kind === 'tape') continue
      const py0 = p.elevation ?? 0
      const py1 = py0 + p.height
      const overlaps = x0 < p.box.maxX && x1 > p.box.minX && z0 < p.box.maxZ && z1 > p.box.minZ && y0 < py1 && y1 > py0
      expect(overlaps, `${id} beam intersects ${p.id}`).toBe(false)
    }
    for (const w of ROOM.walls) {
      expect(x0 < w.maxX && x1 > w.minX && z0 < w.maxZ && z1 > w.minZ, `${id} beam intersects a wall`).toBe(false)
    }
  })
})

describe('pulse', () => {
  it('is steady at scale 1 under reduced motion at every time', () => {
    for (const t of TIMES) expect(beaconPulseScale(t, true)).toBe(1)
  })

  it('breathes between the minimum and 1 otherwise', () => {
    const values = TIMES.map((t) => beaconPulseScale(t, false))
    for (const v of values) {
      expect(v).toBeGreaterThanOrEqual(BEACON_PULSE_MIN - 1e-9)
      expect(v).toBeLessThanOrEqual(1 + 1e-9)
    }
    expect(new Set(values.map((v) => v.toFixed(4))).size).toBeGreaterThan(1)
  })

  it('TapeBeacon reads useReducedMotion, pulses by group scale only and allocates nothing per frame', () => {
    expect(beaconComponent).toContain('useReducedMotion()')
    expect(beaconComponent).toContain('beaconPulseScale(performance.now(), reduced)')
    expect(beaconComponent).toContain('scale.setScalar(')
    const frame = beaconComponent.slice(beaconComponent.indexOf('useFrame'), beaconComponent.indexOf('if (placement === null)'))
    expect(frame).not.toMatch(/new\s+\w+|\[.*\]|\{.*:/s)
  })
})

describe('reuse, no new lights or textures', () => {
  it('reuses the shared lampConeTable material (additive, transparent, no depth write) and the shared collar geometry', () => {
    expect(beaconComponent).toContain('materials.lampConeTable')
    expect(beaconComponent).toContain('geometries.collar')
    const m = materials.lampConeTable
    expect(m.transparent).toBe(true)
    expect(m.blending).toBe(2) // AdditiveBlending
    expect(m.depthWrite).toBe(false)
  })

  it('never writes the shared material (the pulse is scale only)', () => {
    expect(beaconComponent).not.toMatch(/opacity|\.color|material\.|new Mesh\w*Material|meshBasicMaterial/i)
  })

  it('adds no light, texture or material in the beacon code', () => {
    for (const src of [beaconSource, beaconComponent]) {
      expect(src).not.toMatch(/pointLight|spotLight|directionalLight|ambientLight|hemisphereLight/)
      expect(src).not.toMatch(/CanvasTexture|TextureLoader|new\s+\w*Texture|\.clone\(\)|new\s+Mesh\w*Material/)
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

  it('is a transparent, depth-write-free draw (never writes depth, so it cannot occlude anything)', () => {
    expect(materials.lampConeTable.depthWrite).toBe(false)
  })
})

describe('budget', () => {
  it('costs one 8-triangle tube and one draw call, counted in the report', () => {
    expect(BEACON_TRIANGLES).toBe(GEOMETRY_TRIANGLES.collar)
    expect(BEACON_TRIANGLES).toBe(8)
    expect(BASELINE_BEACON_TRIANGLES).toBe(BEACON_TRIANGLES)
    expect(BEACON_DRAW_CALLS).toBe(1)
    const report = sceneDetailReport()
    expect(report.beaconTriangles).toBe(8)
    expect(report.beaconDrawCalls).toBe(1)
  })

  it('totals 19,846 triangles (at most 20,000; 19,750 before visual-camera-polish 3.1 part B, the FOR J. case, 19,970 before part A) and 415 draw calls (at most 425)', () => {
    const report = sceneDetailReport()
    expect(report.totalTriangles).toBe(19846)
    expect(report.totalTriangles).toBe(COMPUTED_TRIANGLES)
    expect(report.totalTriangles).toBeLessThanOrEqual(SCENE_TRIANGLE_BUDGET)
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
