/** R3F Canvas with the M1 render settings. The camera is driven by the player rig rendered as a child. */
import { useEffect, type CSSProperties, type ReactNode } from 'react'
import { Canvas } from '@react-three/fiber'
import { CAMERA_FOV_DEG, CAMERA_NEAR } from '../logic/constants'
import { WORLD_DPR_RANGE } from './renderSettings'
import { disposeSharedResources } from './sharedResources'

export interface WorldCanvasProps {
  children?: ReactNode
  className?: string
  style?: CSSProperties
  /** 'demand' renders only on invalidate(); used while a panel is open. Default 'always'. */
  frameloop?: 'always' | 'demand'
}

export function WorldCanvas({ children, className, style, frameloop = 'always' }: WorldCanvasProps) {
  useEffect(() => disposeSharedResources, [])
  return (
    <Canvas
      frameloop={frameloop}
      className={className}
      style={style}
      dpr={WORLD_DPR_RANGE}
      shadows={false}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      camera={{ fov: CAMERA_FOV_DEG, near: CAMERA_NEAR, far: 50, position: [0, 1.6, 3] }}
    >
      {children}
    </Canvas>
  )
}
