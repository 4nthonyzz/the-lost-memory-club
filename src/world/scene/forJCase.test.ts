/**
 * visual-camera-polish 3.1 part B: the FOR J. evidence case on the reception desk.
 *
 * Old box: one `forJGlow` plane (2 triangles, 1 draw call) hung in front of the desk lip; only the strict runtime count included it (the report total did not).
 * New box: a wooden case with a dark seam band, four dark corner straps, a brass clasp and latch and a cream FOR J. label, drawn into a window of the
 * existing cabinetAndManualDetail atlas that nothing else uses. 96 triangles and 6 draw calls, counted in the report total.
 */
import { describe, expect, it } from 'vitest'
import { SECRET_BOX_ID } from '../../core/contracts'
import { INTERACTABLE_DEFS, PICKUP_PLACEMENT, ROOM, colliderOf } from '../layout/roomLayout'
import { filterVisibleInteractables } from '../logic/interactableVisibility'
import { propPromptText } from '../logic/propState'
import { BEACON_TRIANGLES, FOR_J_CASE_DRAW_CALLS, FOR_J_CASE_TRIANGLES } from './budgetBaseline'
import { CAMERA_MIN_Y, isUndersideHidden } from './floorCull'
import { M3_LIGHT_COUNT } from './Lighting'
import {
  DESK_LAMPS,
  FOR_J_CASE,
  GEOMETRY_TRIANGLES,
  SCENE_TRIANGLE_BUDGET,
  countDrawCalls,
  countTriangles,
  declaredObjects,
  deskParts,
  forJCaseParts,
  partGroupKey,
  partTriangles,
  sceneDetailReport,
  strictWorldTriangleCount,
  type ForJRole,
  type Part,
} from './modelDetail'
import {
  CABINET_DETAIL_HEIGHT,
  CABINET_DETAIL_REGIONS,
  CABINET_DETAIL_WIDTH,
  FOR_J_LABEL_INK,
  FOR_J_LABEL_PAPER,
  FOR_J_LABEL_REGIONS,
  FOR_J_LABEL_TEXT,
  TEXTURE_IDS,
  TEXTURE_MEMORY_BUDGET_BYTES,
  TEXTURE_SPECS,
  detailUvRect,
  drawTexture,
  totalTextureMemoryBytes,
  type UvRect,
} from './proceduralTextures'
import { RecordingContext } from './recordingContext'
import { atlasBoxGeometry, manualGeometries, materials } from './sharedResources'
import readmeSource from '../README.md?raw'
import propsSource from './Props.tsx?raw'

const sources = import.meta.glob(['../**/*.ts', '../**/*.tsx'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>

const prop = (id: string) => {
  const p = ROOM.props.find((q) => q.id === id)
  if (!p) throw new Error(id)
  return p
}
const byRole = (parts: readonly Part[], role: ForJRole) => parts.filter((p) => p.forJRole === role)
const only = (parts: readonly Part[], role: ForJRole): Part => {
  const found = byRole(parts, role)
  expect(found, role).toHaveLength(1)
  return found[0]
}

// ---------------------------------------------------------------------------------------------
// Pixel and UV bookkeeping of the cabinetAndManualDetail atlas (256 x 128)
// ---------------------------------------------------------------------------------------------

type Px = readonly [number, number, number, number]
const uvToPx = (u: UvRect): Px => [u.u0 * CABINET_DETAIL_WIDTH, (1 - u.v1) * CABINET_DETAIL_HEIGHT, u.u1 * CABINET_DETAIL_WIDTH, (1 - u.v0) * CABINET_DETAIL_HEIGHT]
/** True when the two pixel boxes are closer than `gap` px (a negative result of the gap test means they overlap or nearly touch). */
const closerThan = (a: Px, b: Px, gap: number): boolean => !(a[2] + gap <= b[0] || b[2] + gap <= a[0] || a[3] + gap <= b[1] || b[3] + gap <= a[1])
const inside = (a: Px, b: Px): boolean => a[0] >= b[0] && a[1] >= b[1] && a[2] <= b[2] && a[3] <= b[3]

const LABEL_UV = detailUvRect(FOR_J_LABEL_REGIONS.label)
const PLAIN_UV = detailUvRect(FOR_J_LABEL_REGIONS.plain)
const LABEL_PX = uvToPx(LABEL_UV)
const PLAIN_PX = uvToPx(PLAIN_UV)
/** The label and swatch pixel rectangles without the half-pixel UV inset: the area the drawing code may paint. */
const LABEL_PX_OUTER: Px = FOR_J_LABEL_REGIONS.label
const PLAIN_PX_OUTER: Px = FOR_J_LABEL_REGIONS.plain
/** The part of the left half that no window samples: right of the coin door (x 66) and above the deck lip (y 88). */
const FREE_WINDOW: Px = [66, 0, 128, 88]
/** Materials bound to cabinetAndManualDetail (see TEXTURE_BINDINGS in sharedResources.ts). */
const ATLAS_MATERIALS = ['cabinetPanel', 'deckPlate', 'manualBook'] as const

function uvPixelBoxesOf(g: { getAttribute(name: 'uv'): { count: number; getX(i: number): number; getY(i: number): number } }): Px[] {
  const uv = g.getAttribute('uv')
  const out: Px[] = []
  for (let f = 0; f < uv.count / 4; f++) {
    let u0 = Infinity
    let u1 = -Infinity
    let v0 = Infinity
    let v1 = -Infinity
    for (let i = f * 4; i < f * 4 + 4; i++) {
      u0 = Math.min(u0, uv.getX(i))
      u1 = Math.max(u1, uv.getX(i))
      v0 = Math.min(v0, uv.getY(i))
      v1 = Math.max(v1, uv.getY(i))
    }
    out.push(uvToPx({ u0, u1, v0, v1 }))
  }
  return out
}

const drawAtlas = (seed?: number): RecordingContext => {
  const ctx = new RecordingContext()
  drawTexture('cabinetAndManualDetail', ctx, seed)
  return ctx
}

// ---------------------------------------------------------------------------------------------

describe('FOR J. case: parts, materials and exact cost', () => {
  const parts = forJCaseParts()

  it('has a body, a lid seam band, a lid, four corner straps, a brass clasp and latch, the label and its glow rim', () => {
    expect(byRole(parts, 'body')).toHaveLength(1)
    expect(byRole(parts, 'seam')).toHaveLength(1)
    expect(byRole(parts, 'lid')).toHaveLength(1)
    expect(byRole(parts, 'strap')).toHaveLength(4)
    expect(byRole(parts, 'clasp')).toHaveLength(1)
    expect(byRole(parts, 'latch')).toHaveLength(1)
    expect(byRole(parts, 'label')).toHaveLength(1)
    expect(byRole(parts, 'glow')).toHaveLength(1)
    expect(parts).toHaveLength(11)
    // The seam sits between the body and the lid, and is a hair wider than both (a dark gasket line).
    const body = only(parts, 'body')
    const seam = only(parts, 'seam')
    const lid = only(parts, 'lid')
    expect(seam.pos[1] - seam.scale[1] / 2).toBeCloseTo(body.pos[1] + body.scale[1] / 2, 9)
    expect(seam.pos[1] + seam.scale[1] / 2).toBeCloseTo(lid.pos[1] - lid.scale[1] / 2, 9)
    expect(seam.scale[0]).toBeGreaterThan(body.scale[0])
    expect(seam.scale[2]).toBeGreaterThan(lid.scale[2])
    // The four straps stand on the four vertical corner edges.
    const xs = new Set(byRole(parts, 'strap').map((p) => Math.sign(p.pos[0] - body.pos[0])))
    const zs = new Set(byRole(parts, 'strap').map((p) => Math.sign(p.pos[2] - body.pos[2])))
    expect([...xs].sort()).toEqual([-1, 1])
    expect([...zs].sort()).toEqual([-1, 1])
  })

  it('reuses existing materials only: dark trim for seam and straps, brass for the clasp, the atlas material for the label, forJGlow for the rim', () => {
    expect(only(parts, 'body').mat).toBe('woodDark')
    expect(only(parts, 'lid').mat).toBe('wood')
    expect(only(parts, 'seam').mat).toBe('trim')
    for (const s of byRole(parts, 'strap')) expect(s.mat).toBe('trim')
    expect(only(parts, 'clasp').mat).toBe('brass')
    expect(only(parts, 'latch').mat).toBe('brass')
    expect(only(parts, 'label').mat).toBe('cabinetPanel')
    expect(only(parts, 'glow').mat).toBe('forJGlow')
    expect([...new Set(parts.map((p) => p.mat))].sort()).toEqual(['brass', 'cabinetPanel', 'forJGlow', 'trim', 'wood', 'woodDark'])
    for (const p of parts) expect(materials[p.mat], p.mat).toBeDefined()
  })

  it('costs exactly 96 triangles: body 8, seam 10, lid 10, straps 4 x 10, clasp 8, latch 8, label 10, glow 2', () => {
    expect(partTriangles(only(parts, 'body'))).toBe(8)
    expect(partTriangles(only(parts, 'seam'))).toBe(10)
    expect(partTriangles(only(parts, 'lid'))).toBe(10)
    for (const s of byRole(parts, 'strap')) expect(partTriangles(s)).toBe(10)
    expect(partTriangles(only(parts, 'clasp'))).toBe(8)
    expect(partTriangles(only(parts, 'latch'))).toBe(8)
    expect(partTriangles(only(parts, 'label'))).toBe(10)
    expect(partTriangles(only(parts, 'glow'))).toBe(GEOMETRY_TRIANGLES.plane)
    expect(countTriangles(parts)).toBe(96)
    expect(FOR_J_CASE_TRIANGLES).toBe(96)
    expect(sceneDetailReport().forJCaseTriangles).toBe(96)
  })

  it('costs 6 draw calls: body, lid, one dark trim group (seam and straps), one brass group (clasp and latch), label, glow', () => {
    expect(countDrawCalls(parts)).toBe(6)
    expect(FOR_J_CASE_DRAW_CALLS).toBe(6)
    expect(sceneDetailReport().forJCaseDrawCalls).toBe(6)
    expect(partGroupKey(only(parts, 'seam'))).toBe(partGroupKey(byRole(parts, 'strap')[0]))
    expect(partGroupKey(only(parts, 'clasp'))).toBe(partGroupKey(only(parts, 'latch')))
    expect(new Set(byRole(parts, 'strap').map(partGroupKey)).size).toBe(1)
  })

  it('replaces the old 2-triangle, 1-draw-call glow plane: +94 strict triangles, +6 draw calls over the old 409', () => {
    const OLD_TRIANGLES = GEOMETRY_TRIANGLES.plane
    // intro-beacon-polish 2.1: the beacon grew from 8 to 40 triangles after these baselines were taken, so they are shifted by that difference.
    const BEACON_GROWTH = BEACON_TRIANGLES - 8
    const OLD_STRICT = 19710 + BEACON_GROWTH
    const OLD_COMPUTED = 19750 + BEACON_GROWTH
    expect(OLD_TRIANGLES).toBe(2)
    const report = sceneDetailReport()
    expect(report.totalTriangles - OLD_COMPUTED).toBe(96)
    expect(strictWorldTriangleCount() - OLD_STRICT).toBe(96 - OLD_TRIANGLES)
    expect(report.totalDrawCalls - 409).toBe(6)
  })

  it('removes only faces no camera can see: bottoms resting on the desk, the body top and lid bottom under the wider seam, the clasp backs against the case front', () => {
    const body = only(parts, 'body')
    const seam = only(parts, 'seam')
    const lid = only(parts, 'lid')
    const faces = (p: Part) => [...(p.hiddenFaces ?? [])].sort()
    expect(faces(body)).toEqual([2, 3])
    expect(faces(seam)).toEqual([3])
    expect(faces(lid)).toEqual([3])
    for (const s of byRole(parts, 'strap')) expect(faces(s)).toEqual([3])
    expect(faces(only(parts, 'clasp'))).toEqual([3, 4])
    expect(faces(only(parts, 'latch'))).toEqual([3, 4])
    expect(faces(only(parts, 'label'))).toEqual([3])
    expect(faces(only(parts, 'glow'))).toEqual([])
    // Every removed -Y face is an underside at or below the lowest camera height (1.25 m), so the camera is always above it.
    for (const p of parts) {
      if (!p.hiddenFaces?.includes(3)) continue
      expect(p.pos[1] - p.scale[1] / 2, p.forJRole).toBeLessThanOrEqual(CAMERA_MIN_Y)
      // The label is turned about y (still level), so the shared helper, which only accepts unrotated boxes, does not apply to it.
      if (!p.rot) expect(isUndersideHidden(p, 3), p.forJRole).toBe(true)
    }
    const desk = prop('reception-desk')
    expect(desk.height).toBeLessThan(CAMERA_MIN_Y)
    // Body top: fully covered by the seam above it (a larger footprint resting on it).
    expect(seam.pos[1] - seam.scale[1] / 2).toBeCloseTo(body.pos[1] + body.scale[1] / 2, 9)
    expect(Math.abs(seam.pos[0] - body.pos[0]) + body.scale[0] / 2).toBeLessThanOrEqual(seam.scale[0] / 2 + 1e-9)
    expect(Math.abs(seam.pos[2] - body.pos[2]) + body.scale[2] / 2).toBeLessThanOrEqual(seam.scale[2] / 2 + 1e-9)
    // Lid bottom: covered by the seam below it.
    expect(Math.abs(seam.pos[0] - lid.pos[0]) + lid.scale[0] / 2).toBeLessThanOrEqual(seam.scale[0] / 2 + 1e-9)
    expect(Math.abs(seam.pos[2] - lid.pos[2]) + lid.scale[2] / 2).toBeLessThanOrEqual(seam.scale[2] / 2 + 1e-9)
    // Clasp and latch backs (+z faces) are inside the case or flush with its front face (-z side), inside its width and height.
    const front = body.pos[2] - body.scale[2] / 2
    for (const role of ['clasp', 'latch'] as const) {
      const p = only(parts, role)
      expect(p.pos[2] + p.scale[2] / 2, role).toBeGreaterThanOrEqual(front - 1e-9)
      expect(Math.abs(p.pos[0] - body.pos[0]) + p.scale[0] / 2, role).toBeLessThanOrEqual(body.scale[0] / 2)
      expect(p.pos[1] - p.scale[1] / 2, role).toBeGreaterThanOrEqual(body.pos[1] - body.scale[1] / 2 - 1e-9)
      expect(p.pos[1] + p.scale[1] / 2, role).toBeLessThanOrEqual(lid.pos[1] + lid.scale[1] / 2)
    }
  })
})

describe('FOR J. case: placement on the desk, inside the collider, with the interaction untouched', () => {
  const parts = forJCaseParts()
  const solid = parts.filter((p) => p.forJRole !== 'glow')
  const extent = (list: readonly Part[]) => ({
    minX: Math.min(...list.map((p) => p.pos[0] - p.scale[0] / 2)),
    maxX: Math.max(...list.map((p) => p.pos[0] + p.scale[0] / 2)),
    minY: Math.min(...list.map((p) => p.pos[1] - p.scale[1] / 2)),
    maxY: Math.max(...list.map((p) => p.pos[1] + p.scale[1] / 2)),
    minZ: Math.min(...list.map((p) => p.pos[2] - p.scale[2] / 2)),
    maxZ: Math.max(...list.map((p) => p.pos[2] + p.scale[2] / 2)),
  })
  const desk = prop('reception-desk')
  const box = prop(SECRET_BOX_ID)

  it('keeps the FOR J. footprint, height, elevation, facing and non-solid flag exactly as before', () => {
    expect(box.box).toEqual({ minX: -0.38, maxX: 0.38, minZ: 1.02, maxZ: 1.25 })
    expect(box.height).toBe(0.28)
    expect(box.elevation).toBe(1.0)
    expect(box.facing).toBe('-z')
    expect(box.solid).toBe(false)
  })

  it('keeps the interaction target: anchor, collider, range, height, cone, prompt and visibility rules', () => {
    const defs = INTERACTABLE_DEFS.filter((d) => d.id === SECRET_BOX_ID)
    expect(defs).toHaveLength(1)
    const def = defs[0]
    expect(def.kind).toBe('box')
    expect(def.anchor.x).toBeCloseTo(0, 12)
    expect(def.anchor.z).toBeCloseTo(0.98, 12)
    expect(def.range).toBe(1.8)
    expect(def.height).toBe(0.28)
    expect(def.coneDeg).toBe(70)
    expect(def.collider).toEqual({ minX: -1.55, maxX: 1.55, minZ: 1.15, maxZ: 2.05 })
    expect(def.collider).toEqual(colliderOf(desk))
    expect(propPromptText(SECRET_BOX_ID, { 'desk-lamp-left': true, 'desk-lamp-right': true })).toBe('[F] Pick up FOR J. box')
    expect(propPromptText(SECRET_BOX_ID, { 'desk-lamp-left': true, 'desk-lamp-right': true }, null, 'es')).toBe('[F] Recoger caja FOR J.')
    expect(filterVisibleInteractables([def], { boxAvailable: false })).toEqual([])
    expect(filterVisibleInteractables([def], { boxAvailable: true })).toEqual([def])
    // The case is a decoration: it adds no collider and no interactable.
    expect(INTERACTABLE_DEFS.filter((d) => d.kind === 'box')).toHaveLength(1)
  })

  it('stands flush on the desk top: its lowest part bottom is exactly the desk top height', () => {
    const slab = deskParts(desk.box, desk.height).find((p) => p.mat === 'wood' && Math.abs(p.scale[1] - 0.06) < 1e-9)!
    const deskTop = slab.pos[1] + slab.scale[1] / 2
    expect(deskTop).toBeCloseTo(desk.height, 12)
    expect(extent(solid).minY).toBeCloseTo(deskTop, 12)
    for (const role of ['body', 'strap'] as const) for (const p of byRole(parts, role)) expect(p.pos[1] - p.scale[1] / 2, role).toBeCloseTo(deskTop, 12)
    expect(only(parts, 'body').scale).toEqual([FOR_J_CASE.width, FOR_J_CASE.bodyH, FOR_J_CASE.depth])
    // And it is a case, not a tower: about 12 cm tall.
    expect(extent(solid).maxY - deskTop).toBeLessThan(0.13)
  })

  it('sits inside the desk collider and the desk top slab, and overlaps the unchanged FOR J. footprint and anchor line', () => {
    const e = extent(solid)
    const collider = colliderOf(desk)
    expect(e.minX).toBeGreaterThanOrEqual(collider.minX)
    expect(e.maxX).toBeLessThanOrEqual(collider.maxX)
    expect(e.minZ).toBeGreaterThanOrEqual(collider.minZ)
    expect(e.maxZ).toBeLessThanOrEqual(collider.maxZ)
    const slab = deskParts(desk.box, desk.height).find((p) => p.mat === 'wood' && Math.abs(p.scale[1] - 0.06) < 1e-9)!
    expect(e.minX).toBeGreaterThanOrEqual(slab.pos[0] - slab.scale[0] / 2)
    expect(e.maxX).toBeLessThanOrEqual(slab.pos[0] + slab.scale[0] / 2)
    expect(e.minZ).toBeGreaterThanOrEqual(slab.pos[2] - slab.scale[2] / 2)
    expect(e.maxZ).toBeLessThanOrEqual(slab.pos[2] + slab.scale[2] / 2)
    // It is centred on the FOR J. footprint in x and reaches into it in z (the footprint extends 0.1 m past the desk lip toward the player).
    expect((e.minX + e.maxX) / 2).toBeCloseTo((box.box.minX + box.box.maxX) / 2, 9)
    expect(e.minX).toBeGreaterThanOrEqual(box.box.minX)
    expect(e.maxX).toBeLessThanOrEqual(box.box.maxX)
    expect(e.minZ).toBeLessThan(box.box.maxZ)
    expect(e.maxZ).toBeGreaterThan(box.box.minZ)
  })

  it('does not overlap anything else standing on the desk top, the desk lamps or any pickup placement', () => {
    const e = extent(solid)
    const top = desk.height
    const clash = (cx: number, cz: number, half: number) => cx + half > e.minX && cx - half < e.maxX && cz + half > e.minZ && cz - half < e.maxZ
    const onDesk = deskParts(desk.box, desk.height).filter((p) => p.pos[1] - p.scale[1] / 2 >= top - 1e-6)
    expect(onDesk.length).toBeGreaterThan(10)
    for (const p of onDesk) expect(clash(p.pos[0], p.pos[2], Math.hypot(p.scale[0], p.scale[2]) / 2), `${p.mat} at ${p.pos.join(',')}`).toBe(false)
    for (const lamp of DESK_LAMPS) {
      const b = prop(lamp.id).box
      expect(clash((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2, Math.max(b.maxX - b.minX, b.maxZ - b.minZ) / 2), lamp.id).toBe(false)
    }
    for (const [id, pl] of Object.entries(PICKUP_PLACEMENT)) {
      const b = pl.box
      expect(clash((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2, Math.max(b.maxX - b.minX, b.maxZ - b.minZ) / 2), id).toBe(false)
    }
  })

  it('puts the clasp on the front (-z, the player side) and the label on top, rotated so the text reads upright from the front', () => {
    const body = only(parts, 'body')
    const clasp = only(parts, 'clasp')
    expect(clasp.pos[2]).toBeLessThan(body.pos[2] - body.scale[2] / 2 + 1e-9)
    expect(clasp.pos[1]).toBeGreaterThan(body.pos[1] + body.scale[1] / 2 - 0.03) // across the seam
    const label = only(parts, 'label')
    const lid = only(parts, 'lid')
    expect(label.pos[1] - label.scale[1] / 2).toBeCloseTo(lid.pos[1] + lid.scale[1] / 2, 9)
    expect(label.rot?.[1]).toBeCloseTo(Math.PI, 9)
    expect(label.scale[0]).toBeLessThan(lid.scale[0])
    expect(label.scale[2]).toBeLessThan(lid.scale[2])
  })
})

describe('FOR J. case: the label window of the cabinetAndManualDetail atlas', () => {
  const parts = forJCaseParts()
  const label = only(parts, 'label')

  it('maps the label top face onto the new window and its edges onto the flat cream swatch', () => {
    expect(label.atlas).toBeDefined()
    expect(label.atlas!.rect).toEqual(LABEL_UV)
    expect(label.atlas!.plain).toEqual(PLAIN_UV)
    expect(label.atlas!.faces).toEqual([2])
    const g = atlasBoxGeometry(label.scale[0], label.scale[1], label.scale[2], label.atlas!.rect, label.atlas!.faces, label.atlas!.plain)
    const faces = uvPixelBoxesOf(g)
    expect(faces).toHaveLength(6)
    faces.forEach((px, face) => {
      if (face === 2) {
        for (let i = 0; i < 4; i++) expect(px[i]).toBeCloseTo(LABEL_PX[i], 6)
      } else {
        for (let i = 0; i < 4; i++) expect(px[i]).toBeCloseTo(PLAIN_PX[i], 6)
      }
    })
    // The label window is 56 x 36 px and maps 1:1 (3 mm per px) onto the 0.168 x 0.108 m label.
    expect(FOR_J_LABEL_REGIONS.label[2] - FOR_J_LABEL_REGIONS.label[0]).toBe(56)
    expect(FOR_J_LABEL_REGIONS.label[3] - FOR_J_LABEL_REGIONS.label[1]).toBe(36)
    expect((FOR_J_LABEL_REGIONS.label[2] - FOR_J_LABEL_REGIONS.label[0]) * 0.003).toBeCloseTo(label.scale[0], 9)
    expect((FOR_J_LABEL_REGIONS.label[3] - FOR_J_LABEL_REGIONS.label[1]) * 0.003).toBeCloseTo(label.scale[2], 9)
  })

  it('lies in the part of the left half no window samples: right of the coin door, above the deck lip, clear of the right half', () => {
    expect(inside(LABEL_PX, FREE_WINDOW)).toBe(true)
    expect(inside(PLAIN_PX, FREE_WINDOW)).toBe(true)
    expect(closerThan(LABEL_PX, PLAIN_PX, 2)).toBe(false)
  })

  it('has no other user: every window of every mesh using the atlas stays at least 2 px away from the label and the swatch', () => {
    // 1. Every declared part on an atlas material is an atlas window (a plain unit box would show the whole texture).
    const windows: Array<{ who: string; px: Px }> = []
    for (const o of declaredObjects()) {
      for (const p of o.parts) {
        if (!(ATLAS_MATERIALS as readonly string[]).includes(p.mat)) continue
        expect(p.atlas, `${o.name}: ${p.mat} without atlas window`).toBeDefined()
        windows.push({ who: `${o.name} ${p.mat} rect`, px: uvToPx(p.atlas!.rect) }, { who: `${o.name} ${p.mat} plain`, px: uvToPx(p.atlas!.plain) })
      }
    }
    expect(windows).toHaveLength(18) // three cabinets x (door, kick, lip) x (rect, plain)
    // 2. The three arcade manuals use their own geometries; every face of each is inside one window.
    for (const [id, g] of Object.entries(manualGeometries)) uvPixelBoxesOf(g).forEach((px, face) => windows.push({ who: `${id} face ${face}`, px }))
    // 3. The other parts of the case itself never touch the atlas.
    for (const p of parts) if (p.forJRole !== 'label') expect((ATLAS_MATERIALS as readonly string[]).includes(p.mat), p.forJRole).toBe(false)
    for (const w of windows) {
      expect(closerThan(w.px, LABEL_PX, 2), `${w.who} vs label`).toBe(false)
      expect(closerThan(w.px, PLAIN_PX, 2), `${w.who} vs swatch`).toBe(false)
    }
    // 4. The named cabinet windows, spelled out.
    const R = CABINET_DETAIL_REGIONS
    for (const r of [R.door, R.lip, R.kick, R.plainSteel, R.plainDark, ...R.strips, ...R.covers, ...R.plains]) {
      expect(closerThan(uvToPx(detailUvRect(r)), LABEL_PX, 2)).toBe(false)
      expect(closerThan(uvToPx(detailUvRect(r)), PLAIN_PX, 2)).toBe(false)
    }
  })

  it('is referenced by no source file other than the known users of the three atlas materials', () => {
    const users = Object.entries(sources)
      .filter(([file]) => !/\.test\.tsx?$/.test(file))
      .filter(([, text]) => /\b(cabinetPanel|deckPlate|manualBook)\b/.test(text))
      .map(([file]) => file.split('/').pop()!)
      .sort()
    expect(users).toEqual(['PartMeshes.tsx', 'modelDetail.ts', 'sharedResources.ts'])
    // And the textures bound to the atlas are only these three materials (the TEXTURE_BINDINGS lines of sharedResources.ts).
    const shared = Object.entries(sources).find(([file]) => file.endsWith('/sharedResources.ts'))![1]
    const bound = [...shared.matchAll(/material: '(\w+)', texture: 'cabinetAndManualDetail'/g)].map((m) => m[1]).sort()
    expect(bound).toEqual(['cabinetPanel', 'deckPlate', 'manualBook'])
  })

  it('paints nothing in the free window except the label, the swatch and the flat ground, in every drawing call of the atlas', () => {
    const ctx = drawAtlas()
    let font = ''
    let checked = 0
    const boxes: Array<{ op: string; box: Px }> = []
    for (const c of ctx.calls) {
      const a = c.args as number[]
      if (c.op === 'set font') font = String(c.args[0])
      else if (c.op === 'fillRect' || c.op === 'strokeRect') boxes.push({ op: c.op, box: [a[0], a[1], a[0] + a[2], a[1] + a[3]] })
      else if (c.op === 'arc') boxes.push({ op: c.op, box: [a[0] - a[2], a[1] - a[2], a[0] + a[2], a[1] + a[2]] })
      else if (c.op === 'moveTo' || c.op === 'lineTo') boxes.push({ op: c.op, box: [a[0], a[1], a[0], a[1]] })
      else if (c.op === 'fillText') {
        const px = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 8)
        const half = (String(c.args[0]).length * px * 0.62) / 2
        boxes.push({ op: c.op, box: [a[1] - half, a[2] - px / 2, a[1] + half, a[2] + px / 2] })
      }
    }
    for (const { op, box } of boxes) {
      const overlapsWindow = box[0] < FREE_WINDOW[2] && box[2] > FREE_WINDOW[0] && box[1] < FREE_WINDOW[3] && box[3] > FREE_WINDOW[1]
      if (!overlapsWindow) continue
      checked++
      const isGround = op === 'fillRect' && box[0] === 0 && box[1] === 0 && box[2] === CABINET_DETAIL_WIDTH / 2 && box[3] === CABINET_DETAIL_HEIGHT
      expect(isGround || inside(box, LABEL_PX_OUTER) || inside(box, PLAIN_PX_OUTER), `${op} ${box.join(',')}`).toBe(true)
    }
    // The ground fill plus the label (paper, highlight, border, two rules, text) and the swatch.
    expect(checked).toBeGreaterThanOrEqual(8)
  })
})

describe('FOR J. case: the label art', () => {
  it('draws "FOR J." once with fillText, inside the label window, bold and large, deterministically and without random input', () => {
    const real = Math.random
    Math.random = () => {
      throw new Error('Math.random is not allowed in texture drawing')
    }
    let a: RecordingContext
    let b: RecordingContext
    try {
      a = drawAtlas()
      b = drawAtlas()
    } finally {
      Math.random = real
    }
    expect(a.hash()).toBe(b.hash())
    expect(a.log).toEqual(b.log)
    expect(FOR_J_LABEL_TEXT).toBe('FOR J.')
    const texts = a.calls.filter((c) => c.op === 'fillText' && c.args[0] === 'FOR J.')
    expect(texts).toHaveLength(1)
    const [, x, y] = texts[0].args as [string, number, number]
    const [x0, y0, x1, y1] = FOR_J_LABEL_REGIONS.label
    expect(x > x0 && x < x1 && y > y0 && y < y1).toBe(true)
    // The font set just before the text call: bold monospace of at least 14 px.
    const idx = a.calls.indexOf(texts[0])
    const fontCall = [...a.calls.slice(0, idx)].reverse().find((c) => c.op === 'set font')!
    const m = /^bold (\d+)px monospace$/.exec(String(fontCall.args[0]))
    expect(m).not.toBeNull()
    expect(Number(m![1])).toBeGreaterThanOrEqual(14)
    // Six monospace glyphs (0.6 em advance) fit between the two 2 px borders (52 px).
    expect(6 * Number(m![1]) * 0.6).toBeLessThanOrEqual(x1 - x0 - 4)
    // The label colours are set before the text (dark ink on cream paper).
    const fills = a.calls.filter((c) => c.op === 'set fillStyle').map((c) => String(c.args[0]))
    expect(fills).toContain(FOR_J_LABEL_PAPER)
    expect(fills).toContain(FOR_J_LABEL_INK)
    // A different seed changes the (seeded) brushed streaks of the cabinet door, but not the label drawing.
    const other = drawAtlas(TEXTURE_SPECS.cabinetAndManualDetail.seed + 1)
    expect(other.calls.filter((c) => c.op === 'fillText' && c.args[0] === 'FOR J.')).toHaveLength(1)
  })

  it('is high contrast: dark ink on cream paper, at least 12:1 (WCAG), well above the 4.5:1 text minimum', () => {
    const lin = (v: number) => {
      const s = v / 255
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    }
    const lum = (hex: string) => {
      const n = parseInt(hex.slice(1), 16)
      return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255)
    }
    const hi = Math.max(lum(FOR_J_LABEL_PAPER), lum(FOR_J_LABEL_INK))
    const lo = Math.min(lum(FOR_J_LABEL_PAPER), lum(FOR_J_LABEL_INK))
    expect((hi + 0.05) / (lo + 0.05)).toBeGreaterThanOrEqual(12)
  })

  it('keeps the atlas size, filter and the texture budget: 256 x 128 mipmapped, 33 textures, 8,208,061 bytes', () => {
    expect(TEXTURE_SPECS.cabinetAndManualDetail).toMatchObject({ width: 256, height: 128, filter: 'mipmap', wrap: 'clamp' })
    expect(TEXTURE_IDS).toHaveLength(33)
    expect(totalTextureMemoryBytes()).toBe(8208061)
    expect(totalTextureMemoryBytes()).toBeLessThanOrEqual(TEXTURE_MEMORY_BUDGET_BYTES)
    const report = sceneDetailReport()
    expect(report.textureCount).toBe(33)
    expect(report.textureMemoryBytes).toBe(8208061)
  })

  it('is documented in the world README diegetic text table', () => {
    expect(readmeSource).toMatch(/\| `cabinetAndManualDetail` \(FOR J\. case label\) \| FOR J\./)
  })
})

describe('FOR J. case: budgets and wiring', () => {
  it('keeps triangles at 19,878 (at most 20,000 and at most 19,950; 19,846 before the intro-beacon-polish 2.1 beacon), draw calls at 415 (at most 425), 4 lights and 33 textures', () => {
    const report = sceneDetailReport()
    expect(report.totalTriangles).toBe(19878)
    expect(report.totalTriangles).toBeLessThanOrEqual(SCENE_TRIANGLE_BUDGET)
    expect(report.totalTriangles).toBeLessThanOrEqual(19950)
    expect(report.totalDrawCalls).toBe(415)
    expect(report.totalDrawCalls).toBeLessThanOrEqual(425)
    expect(strictWorldTriangleCount()).toBe(19836)
    expect(strictWorldTriangleCount()).toBeLessThanOrEqual(SCENE_TRIANGLE_BUDGET)
    expect(M3_LIGHT_COUNT).toBe(4)
    expect(report.textureCount).toBe(33)
    expect(report.detailTriangles).toBe(19206) // the declared objects are unchanged; the case is counted like the friends and the beacon
  })

  it('renders the case only when the box is available, keeps the breathing glow on forJGlow and holds it static under reduced motion', () => {
    const start = propsSource.indexOf('function ForJBox')
    const component = propsSource.slice(start, propsSource.indexOf('function ShiftDressing'))
    expect(component).toContain('forJCaseParts()')
    expect(component).toContain('if (!visible) return null')
    expect(component).toContain('<PartMeshes parts={solid} />')
    expect(component).toContain('materials.forJGlow')
    expect(component).toContain('if (!mesh || reduced) return')
    expect(component).toContain('0.92 + Math.sin(performance.now() / 900) * 0.06')
    expect(propsSource).toContain('<ForJBox visible={availableWorldBox} />')
    expect(materials.forJGlow.opacity).toBeGreaterThan(0.9)
  })
})
