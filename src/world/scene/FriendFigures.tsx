/**
 * Rescued-friend voxel figures (friend-art-upgrade task 2.1). Each figure is two meshes sharing one material: the body (legs, sneakers,
 * torso, arms, hands and the emissive floor ring, about 80 triangles) and the head (head, hair or headwear, about 20 triangles), so the head can
 * sway about the neck. That is two draw calls per shown figure. The material shows the shared Character_Atlas (one pixel-art texture for the
 * three friends) as colour and as emissive map, so the figure stays readable in the dim room and the ring glows in the friend's colour.
 * No lights are added. Idle: a slight breathing scale, a head sway and tilt, and an emissive shimmer, all written into existing objects each
 * frame (no allocation). Under reduced distortion or the OS reduced-motion preference the figure holds the rest pose.
 */
import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BufferGeometry, Float32BufferAttribute, MeshStandardMaterial, type Group } from 'three'
import { useReducedMotion } from '../controller/useReducedMotion'
import {
  FRIEND_COLOURS,
  FRIEND_PHASE,
  FRIEND_PLACEMENT,
  NECK_Y,
  SHIMMER_BASE,
  breathScaleY,
  figureMeshData,
  headSwayYaw,
  headTiltRoll,
  shimmerIntensity,
  visibleFriends,
  type PartGroup,
} from '../layout/friends'
import type { FriendId, RescuedFriends } from '../worldTypes'
import { getSharedTexture } from './sharedResources'

const geometryCache = new Map<string, BufferGeometry>()
/** The indexed geometry of one friend's `body` or `head` group, built on first use and shared by every use of that figure. */
export function friendGeometry(id: FriendId, group: PartGroup): BufferGeometry {
  const key = `${id}|${group}`
  let g = geometryCache.get(key)
  if (g === undefined) {
    const data = figureMeshData(id, group)
    g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(data.positions as number[], 3))
    g.setAttribute('normal', new Float32BufferAttribute(data.normals as number[], 3))
    g.setAttribute('uv', new Float32BufferAttribute(data.uvs as number[], 2))
    g.setIndex(data.indices as number[])
    g.computeBoundingSphere()
    geometryCache.set(key, g)
  }
  return g
}

const materialCache = new Map<FriendId, MeshStandardMaterial>()
/**
 * The memoized material of one friend. With the atlas available the colour and the emissive map are the atlas (white multipliers); without a
 * canvas it falls back to the flat friend colour, as the old figures did. The texture is re-attached after the shared textures are disposed.
 */
export function friendMaterial(id: FriendId): MeshStandardMaterial {
  let m = materialCache.get(id)
  if (m === undefined) {
    m = new MeshStandardMaterial({ color: FRIEND_COLOURS[id], emissive: FRIEND_COLOURS[id], emissiveIntensity: SHIMMER_BASE, roughness: 0.9, metalness: 0 })
    materialCache.set(id, m)
  }
  const atlas = getSharedTexture('friendAtlas')
  if (atlas !== null && m.map !== atlas) {
    m.map = atlas
    m.emissiveMap = atlas
    m.color.set('#ffffff')
    m.emissive.set('#ffffff')
    m.needsUpdate = true
  } else if (atlas === null && m.map !== null) {
    m.map = null
    m.emissiveMap = null
    m.color.set(FRIEND_COLOURS[id])
    m.emissive.set(FRIEND_COLOURS[id])
    m.needsUpdate = true
  }
  return m
}

function FriendFigure({ id, reduced }: { id: FriendId; reduced: boolean }) {
  const groupRef = useRef<Group>(null)
  const headRef = useRef<Group>(null)
  const material = friendMaterial(id)
  const place = FRIEND_PLACEMENT[id]
  const phase = FRIEND_PHASE[id]
  useFrame((state) => {
    const t = state.clock.elapsedTime
    const g = groupRef.current
    if (g) g.scale.y = breathScaleY(t, phase, reduced)
    const head = headRef.current
    if (head) {
      head.rotation.y = headSwayYaw(t, phase, reduced)
      head.rotation.z = headTiltRoll(t, phase, reduced)
    }
    const shimmer = shimmerIntensity(t, phase, reduced)
    if (material.emissiveIntensity !== shimmer) material.emissiveIntensity = shimmer
  })
  return (
    <group ref={groupRef} position={[place.x, 0, place.z]} userData={{ friend: id }}>
      <mesh geometry={friendGeometry(id, 'body')} material={material} />
      <group ref={headRef} position={[0, NECK_Y, 0]}>
        <mesh geometry={friendGeometry(id, 'head')} material={material} />
      </group>
    </group>
  )
}

/** Draws the rescued friends. Absent flags draw nothing. */
export function FriendFigures({ rescued, reducedDistortion = false }: { rescued?: RescuedFriends; reducedDistortion?: boolean }) {
  const reduced = useReducedMotion(reducedDistortion)
  return (
    <group>
      {visibleFriends(rescued).map((id) => (
        <FriendFigure key={id} id={id} reduced={reduced} />
      ))}
    </group>
  )
}
