/**
 * Rescued-friend voxel figures (rescued-friends task 2.1). One shared merged geometry (40 triangles), one shared untextured emissive
 * material per friend, one draw call per shown figure, no lights and no textures. Idle: a slight breathing scale and an emissive
 * shimmer, written into existing objects each frame (no allocation). Under reduced distortion or the OS reduced-motion preference
 * the figure holds a static pose.
 */
import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BufferGeometry, Float32BufferAttribute, MeshStandardMaterial, type Group } from 'three'
import { useReducedMotion } from '../controller/useReducedMotion'
import {
  FRIEND_COLOURS,
  FRIEND_PHASE,
  FRIEND_PLACEMENT,
  SHIMMER_BASE,
  breathScaleY,
  figureMeshData,
  shimmerIntensity,
  visibleFriends,
} from '../layout/friends'
import type { FriendId, RescuedFriends } from '../worldTypes'

let sharedGeometry: BufferGeometry | null = null
/** The one geometry shared by all figures, built on first use. */
export function friendFigureGeometry(): BufferGeometry {
  if (sharedGeometry === null) {
    const data = figureMeshData()
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(data.positions as number[], 3))
    g.setAttribute('normal', new Float32BufferAttribute(data.normals as number[], 3))
    g.setIndex(data.indices as number[])
    g.computeBoundingSphere()
    sharedGeometry = g
  }
  return sharedGeometry
}

const materialCache = new Map<FriendId, MeshStandardMaterial>()
/** The memoized material of one friend: untextured, colour and emissive both set to the friend's colour. */
export function friendMaterial(id: FriendId): MeshStandardMaterial {
  let m = materialCache.get(id)
  if (m === undefined) {
    m = new MeshStandardMaterial({ color: FRIEND_COLOURS[id], emissive: FRIEND_COLOURS[id], emissiveIntensity: SHIMMER_BASE, roughness: 0.85, metalness: 0 })
    materialCache.set(id, m)
  }
  return m
}

function FriendFigure({ id, reduced }: { id: FriendId; reduced: boolean }) {
  const groupRef = useRef<Group>(null)
  const material = friendMaterial(id)
  const place = FRIEND_PLACEMENT[id]
  const phase = FRIEND_PHASE[id]
  useFrame((state) => {
    const t = state.clock.elapsedTime
    const g = groupRef.current
    if (g) g.scale.y = breathScaleY(t, phase, reduced)
    material.emissiveIntensity = shimmerIntensity(t, phase, reduced)
  })
  return (
    <group ref={groupRef} position={[place.x, 0, place.z]} userData={{ friend: id }}>
      <mesh geometry={friendFigureGeometry()} material={material} />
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
