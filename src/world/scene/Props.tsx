import { useMemo, useRef, type RefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import type { Group, Mesh } from 'three'
import { FIRST_TAPE_ID, SECOND_TAPE_ID, THIRD_TAPE_ID, type WorldTapeId } from '../../core/contracts'
import { AssetModel } from '../assets/AssetModel'
import { ROOM, type PropDef } from '../layout/roomLayout'
import type { Aabb, Facing } from '../worldTypes'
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
  type DeskLampKind,
  type Part,
  advancePlatterAngle,
  posterParts,
  hifiTableGroups,
  speakerParts,
  shelfFrameParts,
  shelfContents,
} from './modelDetail'
import { useReducedMotion } from '../controller/useReducedMotion'
import { assetPlacement } from './assetPlacement'
import { backAgainstWall } from './floorCull'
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

function HifiTable({ box, playing, track, wallBack, platterRef }: { box: Aabb; playing: boolean; track: number; wallBack: boolean; platterRef?: RefObject<Group | null> }) {
  const groups = useMemo(() => hifiTableGroups(box, { playing, track }, wallBack), [box, playing, track, wallBack])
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
  return <Faced box={box} facing={facing}>{(local) => <HifiTable box={local} playing={playing} track={track} wallBack={wallBack} platterRef={platterRef} />}</Faced>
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

function ArcadeToken({ position }: { position: [number, number, number] }) {
  const ref = useRef<Group>(null)
  useFrame((_, delta) => {
    if (ref.current) {
      ref.current.rotation.y += delta * 0.8
      const pulse = 1 + Math.sin(performance.now() / 360) * 0.035
      ref.current.scale.setScalar(pulse)
    }
  })
  return <group ref={ref} position={position}><mesh castShadow rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.045, 0.045, 0.012, 8]} /><meshStandardMaterial color="#9d762d" metalness={0.78} roughness={0.32} emissive="#6d4d17" emissiveIntensity={0.2} /></mesh></group>
}

const TOKEN_POSITIONS: Readonly<Record<string, [number, number, number]>> = {
  'token-filing-a': [-3.25, 1.54, -3.34],
  // Task 38.1: moved from filing-cabinet-b's top (where it sat on Tape 03's exact spot) to the seat of the
  // abandoned chair in the south-east corner (chair box x 2.9..3.5, z 1.9..2.5, height 0.9).
  'token-filing-b': [3.2, 1.0, 2.2],
  'token-couch': [-3, 0.64, 2.52],
}

function WorldTokens({ collected }: { collected: readonly string[] }) {
  return <group>{Object.entries(TOKEN_POSITIONS).map(([id, position]) => collected.includes(id) ? null : <ArcadeToken key={id} position={position} />)}</group>
}

const TAPE_GLOW_MATERIALS: Readonly<Record<WorldTapeId, keyof typeof materials>> = {
  [FIRST_TAPE_ID]: 'tapeGlowMaya',
  [SECOND_TAPE_ID]: 'tapeGlowLeo',
  [THIRD_TAPE_ID]: 'tapeGlowSam',
}
const TAPE_POSITIONS: Readonly<Record<WorldTapeId, [number, number, number]>> = {
  [FIRST_TAPE_ID]: [-4.30, 1.38, -1.535],
  [SECOND_TAPE_ID]: [-4.30, 1.38, 1.365],
  [THIRD_TAPE_ID]: [-1.25, 1.58, -3.30],
}

/**
 * A visible cassette resting flat on the shelf lip, label face up, like a real VHS laid on its back
 * (task 36.1: it previously stood on end like a book, rotated only around Y). One shared 12-triangle box
 * carries the emissive label face. The box geometry's local +z face (the label, material index 4 in the
 * standard BoxGeometry group order [+x,-x,+y,-y,+z,-z]) is turned to face world +y by the +90 deg X
 * rotation, applied after the existing Y yaw that keeps the tape's long axis aligned along the shelf run.
 */
function PhysicalTape({ id, position, active }: { id: WorldTapeId; position: [number, number, number]; active: boolean }) {
  const groupRef = useRef<Group>(null)
  useFrame(() => {
    if (groupRef.current && active) groupRef.current.scale.setScalar(1 + Math.sin(performance.now() / 330) * 0.025)
  })
  const westShelf = id !== THIRD_TAPE_ID
  const faceMaterials = [
    materials.tapeBlack,
    materials.tapeBlack,
    materials.tapeBlack,
    materials.tapeBlack,
    active ? materials[TAPE_GLOW_MATERIALS[id]] : materials.tapeBlack,
    materials.tapeBlack,
  ]
  return (
    <group ref={groupRef} position={position} rotation={[Math.PI / 2, westShelf ? Math.PI / 2 : 0, 0]}>
      <mesh castShadow geometry={geometries.box} scale={[0.12, 0.16, 0.035]} material={faceMaterials} />
    </group>
  )
}

function WorldTapes({ available }: { available: readonly string[] }) {
  const activeId = available[0]
  return <group>{available.map((id) => {
    if (!(id in TAPE_POSITIONS)) return null
    const tapeId = id as WorldTapeId
    return <PhysicalTape key={tapeId} id={tapeId} position={TAPE_POSITIONS[tapeId]} active={tapeId === activeId} />
  })}</group>
}

/**
 * Task 41.3: a very subtle emissive shimmer on the FOR J. glow plane once the hidden box is available to
 * pick up, so an attentive player notices it without a new material or any extra geometry/triangles: the
 * existing single plane and its existing `forJGlow` material are reused, only its opacity breathes gently
 * (0.86..0.98, a +-0.06 swing around the material's own base opacity) via a slow sine, same technique as
 * the arcade token's idle pulse just above.
 */
function ForJBox({ visible }: { visible: boolean }) {
  const meshRef = useRef<Mesh>(null)
  const reduced = useReducedMotion()
  useFrame(() => {
    const mesh = meshRef.current
    if (!mesh || reduced) return
    const material = mesh.material as { opacity: number }
    material.opacity = 0.92 + Math.sin(performance.now() / 900) * 0.06
  })
  if (!visible) return null
  return (
    <group position={[0, 1.06, 1.13]}>
      <mesh ref={meshRef} geometry={geometries.plane} rotation={[0, Math.PI, 0]} scale={[0.65, 0.3, 1]} material={materials.forJGlow} />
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

export function Props({ lampOn, turntablePlaying = false, turntableTrack = 4, collectedWorldTokens = [], availableWorldTapes = [], availableWorldBox = false }: { lampOn?: Readonly<Record<string, boolean>>; turntablePlaying?: boolean; turntableTrack?: number; collectedWorldTokens?: readonly string[]; availableWorldTapes?: readonly string[]; availableWorldBox?: boolean } = {}) {
  const desk = propById('reception-desk')
  const chair = propById('abandoned-chair')
  const couch = propById('couch')
  const recordPlayer = propById('record-player')
  const loudspeaker = propById('loudspeaker')
  return <group><WorldTokens collected={collectedWorldTokens} /><WorldTapes available={availableWorldTapes} /><ForJBox visible={availableWorldBox} /><ShiftDressing /><Desk box={desk.box} height={desk.height} /><DeskLamps on={lampOn} />{(['shelf-a', 'shelf-b', 'shelf-c'] as const).map((id) => { const s = propById(id); return <AssetModel key={id} id={id} {...assetPlacement(s.box)} fallback={<Shelf id={id} box={s.box} height={s.height} />} /> })}<AssetModel id="armchair" {...assetPlacement(chair.box)} fallback={<Armchair box={chair.box} />} /><AssetModel id="couch" {...assetPlacement(couch.box)} fallback={<Couch box={couch.box} />} /><RecordPlayer box={recordPlayer.box} facing={recordPlayer.facing} playing={turntablePlaying} track={turntableTrack} /><Loudspeaker box={loudspeaker.box} height={loudspeaker.height} facing={loudspeaker.facing} /><Details /><ArcadeAreaDressing /></group>
}
