import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, type Group, type Mesh, type MeshStandardMaterial } from 'three'
import { TOKEN_EMISSIVE_BASE, tapePulseScale, tokenEmissiveIntensity, tokenPulseScale, tokenSpinDelta } from './pickupPulse'
import { FIRST_TAPE_ID, SECOND_TAPE_ID, THIRD_TAPE_ID, type WorldTapeId } from '../../core/contracts'
import { AssetModel } from '../assets/AssetModel'
import { ROOM, type PropDef } from '../layout/roomLayout'
import { pickupRenderPosition, tapeRenderScale } from './pickupRender'
import { beaconIntensity, beaconPlacement, beaconTargetId, buildBeaconGeometry, createBeaconMaterial } from './tapeBeacon'
import { visibleWorldTokenIds } from '../logic/interactableVisibility'
import type { Aabb, Facing, RescuedFriends } from '../worldTypes'
import { FriendFigures } from './FriendFigures'
import {
  ARCHIVE_BOX_IDS,
  archiveBoxParts,
  arcadeFloorParts,
  armchairParts,
  couchParts,
  crateParts,
  crtStackParts,
  DESK_LAMPS,
  deskLampParts,
  deskLampPlacement,
  deskParts,
  forJCaseParts,
  type DeskLampKind,
  type Part,
  advancePlatterAngle,
  posterParts,
  hifiTableGroups,
  partFrameOf,
  speakerParts,
  shelfFrameParts,
  shelfContents,
} from './modelDetail'
import { useReducedMotion } from '../controller/useReducedMotion'
import { assetPlacement, facingFrame } from './assetPlacement'
import { backAgainstWall, type PartFrame } from './floorCull'
import { BookMeshes, PartMeshes } from './PartMeshes'
import { ensureSharedTextures, geometries, hasSharedTexture, materials } from './sharedResources'
import { Faced } from './Stations'

function propById(id: string): PropDef {
  const p = ROOM.props.find((q) => q.id === id)
  if (!p) throw new Error(`Missing prop ${id}`)
  return p
}

export function Desk({ box, height }: { box: Aabb; height: number }) {
  const parts = useMemo(() => deskParts(box, height), [box, height])
  return <PartMeshes parts={parts} />
}

/**
 * A round glow disc that always faces the camera (task 30.1): the shared 24-segment unit disc with the shared halo material.
 * Copying the camera quaternion keeps the disc parallel to the screen, so it never reads as a tilted shape; the lampGlow texture is alpha 0
 * from 90 % of its radius outward, so the rim of the disc is invisible. Only the banker lamp has a sprite (the table lamp has none).
 */
function GlowSprite({ part }: { part: Part }) {
  const ref = useRef<Mesh>(null)
  useFrame(({ camera }) => {
    ref.current?.quaternion.copy(camera.quaternion)
  })
  return (
    <mesh
      ref={ref}
      geometry={geometries[part.geo]}
      material={materials[part.mat]}
      position={[part.pos[0], part.pos[1], part.pos[2]]}
      scale={[part.scale[0], part.scale[1], part.scale[2]]}
      renderOrder={2}
    />
  )
}

/**
 * One desk lamp (task 23.1), placed from its layout entry. `on` selects the lit or unlit shared materials per
 * mesh: lit = bulb core, warm inner shade, additive glow sprite and desk light pool; unlit = dark glass, no
 * sprite, no pool. There is no light source; the glow is only meshes, so the two lamps never affect each other.
 */
export function DeskLamp({ id, kind, on = true }: { id: string; kind: DeskLampKind; on?: boolean }) {
  const parts = useMemo(() => {
    const { box, top } = deskLampPlacement(id)
    return deskLampParts(box, kind, on, top)
  }, [id, kind, on])
  const textured = useMemo(() => {
    ensureSharedTextures()
    return hasSharedTexture('lampGlow')
  }, [])
  // Without the glow texture the additive sprite and pool would be flat blobs, so they are skipped.
  const solid = useMemo(() => parts.filter((p) => p.lampRole !== 'sprite' && (textured || p.lampRole !== 'pool')), [parts, textured])
  const sprite = textured ? parts.find((p) => p.lampRole === 'sprite') : undefined
  return (
    <group>
      <PartMeshes parts={solid} />
      {sprite ? <GlowSprite part={sprite} /> : null}
    </group>
  )
}

/** Both desk lamps. Each lamp's `on` state comes from the world-local prop state (task 23.2). */
export function DeskLamps({ on = {} }: { on?: Readonly<Record<string, boolean>> }) {
  return (
    <group>
      {DESK_LAMPS.map(({ id, kind }) => (
        <DeskLamp key={id} id={id} kind={kind} on={on[id] ?? true} />
      ))}
    </group>
  )
}

/**
 * Solid wood bookcase (carcass parts and the cardboard tape boxes) plus the books and VHS slipcases as
 * instanced meshes with per-instance colour (task 18.2). Contents are pure seeded data from shelfModel.ts.
 */
export function Shelf({ id, box, height }: { id: string; box: Aabb; height: number }) {
  const { parts, instances } = useMemo(() => {
    const contents = shelfContents(id, box, height)
    return { parts: [...shelfFrameParts(box, height), ...contents.boxParts], instances: contents.instances }
  }, [id, box, height])
  return (
    <group>
      <PartMeshes parts={parts} />
      <BookMeshes instances={instances} />
    </group>
  )
}

export function Armchair({ box }: { box: Aabb }) {
  const parts = useMemo(() => armchairParts(box), [box])
  return <PartMeshes parts={parts} />
}

export function Couch({ box }: { box: Aabb }) {
  const parts = useMemo(() => couchParts(box), [box])
  return <PartMeshes parts={parts} />
}

function HifiTable({ box, playing, track, wallBack, placement, platterRef }: { box: Aabb; playing: boolean; track: number; wallBack: boolean; placement: PartFrame; platterRef?: RefObject<Group | null> }) {
  const groups = useMemo(() => hifiTableGroups(box, { playing, track }, wallBack, placement), [box, playing, track, wallBack, placement])
  const textured = useMemo(() => {
    ensureSharedTextures()
    return hasSharedTexture('lampGlow')
  }, [])
  const solid = useMemo(() => (textured ? groups.static : groups.static.filter((p) => p.hifiRole !== 'glow')), [groups, textured])
  const own = useRef<Group>(null)
  const ref = platterRef ?? own
  const reduced = useReducedMotion()
  useFrame((_, dt) => {
    const g = ref.current
    if (g) g.rotation.y = advancePlatterAngle(g.rotation.y, dt, playing, reduced)
  })
  return (
    <group>
      <PartMeshes parts={solid} />
      <group ref={ref} position={[groups.spindle[0], groups.spindle[1], groups.spindle[2]]}>
        <PartMeshes parts={groups.platter} />
      </group>
      <PartMeshes parts={groups.tonearm} />
    </group>
  )
}

export function RecordPlayer({ box, facing, playing = false, track = 4, platterRef }: { box: Aabb; facing?: Facing; playing?: boolean; track?: number; platterRef?: RefObject<Group | null> }) {
  const wallBack = useMemo(() => backAgainstWall(box, facing, ROOM.walls), [box, facing])
  const placement = useMemo(() => partFrameOf(facingFrame(box, facing)), [box, facing])
  return <Faced box={box} facing={facing}>{(local) => <HifiTable box={local} playing={playing} track={track} wallBack={wallBack} placement={placement} platterRef={platterRef} />}</Faced>
}

export function Loudspeaker({ box, height, facing }: { box: Aabb; height: number; facing?: Facing }) {
  const wallBack = useMemo(() => backAgainstWall(box, facing, ROOM.walls), [box, facing])
  return <Faced box={box} facing={facing}>{(local) => <PartMeshes parts={speakerParts(local, height, wallBack)} />}</Faced>
}

export function Crate({ box, height }: { box: Aabb; height: number }) {
  const parts = useMemo(() => crateParts(box, height), [box, height])
  return <PartMeshes parts={parts} />
}

function Details() {
  const crateA = propById('crate-a')
  const crateB = propById('crate-b')
  const rug = propById('rug')
  const archiveBoxes = useMemo(
    () => ARCHIVE_BOX_IDS.map((id) => ({ id, parts: archiveBoxParts(propById(id).box, propById(id).height) })),
    [],
  )
  const posters = useMemo(posterParts, [])
  return (
    <group>
      <mesh geometry={geometries.plane} material={materials.rugWoven} position={[(rug.box.minX + rug.box.maxX) / 2, rug.elevation ?? 0.01, (rug.box.minZ + rug.box.maxZ) / 2]} rotation={[-Math.PI / 2, 0, 0]} scale={[rug.box.maxX - rug.box.minX, rug.box.maxZ - rug.box.minZ, 1]} />
      {archiveBoxes.map((b) => <PartMeshes key={b.id} parts={b.parts} />)}
      {[crateA, crateB].map((c) => <AssetModel key={c.id} id={c.id} {...assetPlacement(c.box)} fallback={<Crate box={c.box} height={c.height} />} />)}
      <PartMeshes parts={posters} />
    </group>
  )
}

/** A coin lying flat on its support surface; it spins about the vertical axis and pulses sideways only, so it never leaves the surface. */
function ArcadeToken({ position }: { position: [number, number, number] }) {
  const ref = useRef<Group>(null)
  const matRef = useRef<MeshStandardMaterial>(null)
  const reduced = useReducedMotion()
  useFrame((_, delta) => {
    const now = performance.now()
    if (ref.current) {
      ref.current.rotation.y += tokenSpinDelta(delta, reduced)
      const pulse = tokenPulseScale(now, reduced)
      ref.current.scale.set(pulse, 1, pulse)
    }
    if (matRef.current) {
      const emissive = tokenEmissiveIntensity(now, reduced)
      if (matRef.current.emissiveIntensity !== emissive) matRef.current.emissiveIntensity = emissive
    }
  })
  return <group ref={ref} position={position}><mesh castShadow><cylinderGeometry args={[0.045, 0.045, 0.012, 8]} /><meshStandardMaterial ref={matRef} color="#b88a2e" metalness={0.78} roughness={0.32} emissive="#ffc23a" emissiveIntensity={TOKEN_EMISSIVE_BASE} /></mesh></group>
}

function WorldTokens({ collected }: { collected: readonly string[] }) {
  return <group>{visibleWorldTokenIds(collected).map((id) => <ArcadeToken key={id} position={pickupRenderPosition(id)} />)}</group>
}

const TAPE_GLOW_MATERIALS: Readonly<Record<WorldTapeId, keyof typeof materials>> = {
  [FIRST_TAPE_ID]: 'tapeGlowMaya',
  [SECOND_TAPE_ID]: 'tapeGlowLeo',
  [THIRD_TAPE_ID]: 'tapeGlowSam',
}
/**
 * A visible cassette lying flat on its support surface, label face up (premerge-polish 7.4). One shared 12-triangle
 * box carries the emissive label face (local +z, material index 4). The -90 deg X rotation turns +z to world +y and
 * puts the box's local y on world z, so the scale is [world x, world z, thickness] from the PICKUP_PLACEMENT footprint
 * (0.11 x 0.15, 0.035 thick). The active pulse scales x/z only and never lifts the tape off the surface.
 */
function PhysicalTape({ id, position, active }: { id: WorldTapeId; position: [number, number, number]; active: boolean }) {
  const groupRef = useRef<Group>(null)
  const reduced = useReducedMotion()
  useFrame(() => {
    if (groupRef.current && active) {
      const pulse = tapePulseScale(performance.now(), reduced)
      groupRef.current.scale.set(pulse, 1, pulse)
    }
  })
  const faceMaterials = [
    materials.tapeBlack,
    materials.tapeBlack,
    materials.tapeBlack,
    materials.tapeBlack,
    active ? materials[TAPE_GLOW_MATERIALS[id]] : materials.tapeBlack,
    materials.tapeBlack,
  ]
  return (
    <group ref={groupRef} position={position}>
      <mesh castShadow geometry={geometries.box} rotation={[-Math.PI / 2, 0, 0]} scale={tapeRenderScale(id)} material={faceMaterials} />
    </group>
  )
}

const WORLD_TAPE_IDS: readonly string[] = [FIRST_TAPE_ID, SECOND_TAPE_ID, THIRD_TAPE_ID]

function WorldTapes({ available }: { available: readonly string[] }) {
  const activeId = available[0]
  return <group>{available.map((id) => {
    if (!WORLD_TAPE_IDS.includes(id)) return null
    const tapeId = id as WorldTapeId
    return <PhysicalTape key={tapeId} id={tapeId} position={pickupRenderPosition(tapeId)} active={tapeId === activeId} />
  })}</group>
}
/**
 * intro-beacon-polish 2.1: a soft glow pool on the surface plus a tapered haze shaft above the active tape, merged into ONE vertex-coloured
 * geometry (40 triangles, one draw call) with ONE private additive material (no map, no texture, no light). Every rim vertex is black, so no
 * hard border shows. The geometry is built once per tape and the material once per mount (both memoized and disposed); the breathing sets the
 * private material colour per frame without allocation, and reduced motion holds a steady low glow. It is a plain decoration: no
 * interactable, collider or raycast target, and it is not rendered once `id` is null (no active tape, or the tape was collected).
 */
function TapeBeacon({ id }: { id: WorldTapeId | null }) {
  const reduced = useReducedMotion()
  const material = useMemo(() => createBeaconMaterial(), [])
  const placement = useMemo(() => (id === null ? null : beaconPlacement(id)), [id])
  const geometry = useMemo(() => {
    if (placement === null) return null
    const data = buildBeaconGeometry(placement.spec)
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(data.positions, 3))
    g.setAttribute('color', new BufferAttribute(data.colors, 3))
    g.setIndex(new BufferAttribute(data.indices, 1))
    g.computeBoundingSphere()
    return g
  }, [placement])
  useEffect(() => () => material.dispose(), [material])
  useEffect(() => () => geometry?.dispose(), [geometry])
  useFrame(() => {
    material.color.setScalar(beaconIntensity(performance.now(), reduced))
  })
  if (placement === null || geometry === null) return null
  return (
    <group position={[placement.base[0], placement.base[1], placement.base[2]]} name="tape-beacon">
      <mesh geometry={geometry} material={material} renderOrder={2} raycast={() => null} />
    </group>
  )
}

/**
 * Task 41.3: a very subtle emissive shimmer on the FOR J. glow once the hidden box is available to pick up, so an attentive
 * player notices it without a new material: the existing `forJGlow` material is reused, only its opacity breathes gently
 * (0.86..0.98, a +-0.06 swing around the material's own base opacity) via a slow sine, same technique as the arcade token's
 * idle pulse just above.
 *
 * visual-camera-polish 3.1 part B: the box is now a detailed archival evidence case built by `forJCaseParts()` (wooden body and lid
 * with a dark seam band, four dark corner straps, a brass clasp and latch, and a cream FOR J. label drawn into the free window of
 * the cabinetAndManualDetail atlas). It stands on the desk top inside the desk collider; the interaction anchor, collider and prompt
 * come from the layout and are untouched. The solid parts are static; the only moving thing is the 2-triangle `forJGlow` rim under
 * the label, whose opacity breathes as before (static under reduced motion).
 */
function ForJBox({ visible }: { visible: boolean }) {
  const meshRef = useRef<Mesh>(null)
  const reduced = useReducedMotion()
  const { solid, glow } = useMemo(() => {
    const all = forJCaseParts()
    return { solid: all.filter((p) => p.forJRole !== 'glow'), glow: all.find((p) => p.forJRole === 'glow') }
  }, [])
  useFrame(() => {
    const mesh = meshRef.current
    if (!mesh || reduced) return
    const material = mesh.material as { opacity: number }
    material.opacity = 0.92 + Math.sin(performance.now() / 900) * 0.06
  })
  if (!visible) return null
  return (
    <group>
      <PartMeshes parts={solid} />
      {glow ? (
        <mesh
          ref={meshRef}
          geometry={geometries[glow.geo]}
          material={materials.forJGlow}
          position={[glow.pos[0], glow.pos[1], glow.pos[2]]}
          rotation={glow.rot ? [glow.rot[0], glow.rot[1], glow.rot[2]] : undefined}
          scale={[glow.scale[0], glow.scale[1], glow.scale[2]]}
          raycast={() => null}
        />
      ) : null}
    </group>
  )
}

function ShiftDressing() {
  return <group><mesh geometry={geometries.plane} material={materials.shiftPoster} position={[-0.3, 1.7, -3.94]} scale={[0.6, 1.2, 1]} /><mesh geometry={geometries.plane} material={materials.shiftPlaque} position={[0.8, 1.7, 3.99]} rotation={[0, Math.PI, 0]} scale={[0.6, 0.3, 1]} /></group>
}

function CrtStack({ box, height }: { box: Aabb; height: number }) { const parts = useMemo(() => crtStackParts(box, height), [box, height]); return <PartMeshes parts={parts} /> }
function ArcadeAreaDressing() {
  const stack = propById('crt-stack')
  const floor = useMemo(arcadeFloorParts, [])
  return <group><Faced box={stack.box} facing={stack.facing}>{(local) => <CrtStack box={local} height={stack.height} />}</Faced><PartMeshes parts={floor} /></group>
}

export function Props({ lampOn, turntablePlaying = false, turntableTrack = 4, collectedWorldTokens = [], availableWorldTapes = [], availableWorldBox = false, activeTapeId = null, rescuedFriends, reducedDistortion = false }: { activeTapeId?: WorldTapeId | null; lampOn?: Readonly<Record<string, boolean>>; turntablePlaying?: boolean; turntableTrack?: number; collectedWorldTokens?: readonly string[]; availableWorldTapes?: readonly string[]; availableWorldBox?: boolean; rescuedFriends?: RescuedFriends; reducedDistortion?: boolean } = {}) {
  const desk = propById('reception-desk')
  const chair = propById('abandoned-chair')
  const couch = propById('couch')
  const recordPlayer = propById('record-player')
  const loudspeaker = propById('loudspeaker')
  return <group><WorldTokens collected={collectedWorldTokens} /><WorldTapes available={availableWorldTapes} /><TapeBeacon id={beaconTargetId(activeTapeId, availableWorldTapes)} /><ForJBox visible={availableWorldBox} /><ShiftDressing /><Desk box={desk.box} height={desk.height} /><DeskLamps on={lampOn} />{(['shelf-a', 'shelf-b', 'shelf-c'] as const).map((id) => { const s = propById(id); return <AssetModel key={id} id={id} {...assetPlacement(s.box)} fallback={<Shelf id={id} box={s.box} height={s.height} />} /> })}<AssetModel id="armchair" {...assetPlacement(chair.box)} fallback={<Armchair box={chair.box} />} /><AssetModel id="couch" {...assetPlacement(couch.box)} fallback={<Couch box={couch.box} />} /><RecordPlayer box={recordPlayer.box} facing={recordPlayer.facing} playing={turntablePlaying} track={turntableTrack} /><Loudspeaker box={loudspeaker.box} height={loudspeaker.height} facing={loudspeaker.facing} /><Details /><ArcadeAreaDressing /><FriendFigures rescued={rescuedFriends} reducedDistortion={reducedDistortion} /></group>
}
