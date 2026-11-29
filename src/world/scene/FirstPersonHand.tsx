import { useEffect, useRef } from 'react';
import { useThree, useFrame } from '@react-three/fiber';
import type { Group } from 'three';

export type HandAction = 'idle' | 'search' | 'vcr' | 'vcr-eject' | 'coin';

interface FirstPersonHandProps {
  action: HandAction;
  nonce: number;
  reducedDistortion?: boolean;
}

function clamp(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** A deliberately small low-poly first-person hand, attached to the active camera. */
export function FirstPersonHand({ action, nonce, reducedDistortion = false }: FirstPersonHandProps) {
  const groupRef = useRef<Group | null>(null);
  const startedRef = useRef(0);
  const camera = useThree((state) => state.camera);

  useEffect(() => {
    const group = groupRef.current;
    if (!group) return undefined;
    camera.add(group);
    return () => {
      camera.remove(group);
    };
  }, [camera]);

  useEffect(() => {
    startedRef.current = performance.now();
  }, [action, nonce]);

  useFrame(() => {
    const group = groupRef.current;
    if (!group) return;
    if (action === 'idle') {
      group.visible = false;
      return;
    }
    group.visible = true;
    const progress = reducedDistortion ? 1 : clamp((performance.now() - startedRef.current) / 550);
    const eased = progress * progress * (3 - 2 * progress);
    const movement = action === 'vcr-eject' ? 1 - eased : eased;
    const start = { x: 0.28, y: -0.24, z: -0.55 };
    const targetX = action === 'coin' ? 0.16 : action === 'search' ? 0.1 : 0.02;
    const targetY = action === 'vcr' || action === 'vcr-eject' ? -0.28 : -0.32;
    group.position.set(start.x + (targetX - start.x) * movement, start.y + (targetY - start.y) * movement, start.z - movement * 0.18);
    group.rotation.set(-0.22 - movement * 0.22, 0.14 - movement * 0.2, 0.12 - movement * 0.4);
  });

  return (
    <group ref={groupRef} visible={false}>
      <mesh castShadow position={[0, -0.02, 0]}>
        <boxGeometry args={[0.12, 0.32, 0.12]} />
        <meshStandardMaterial color="#8b4b3e" roughness={0.8} />
      </mesh>
      <mesh castShadow position={[0, 0.18, -0.01]} rotation={[0, 0, -0.18]}>
        <sphereGeometry args={[0.11, 6, 4]} />
        <meshStandardMaterial color="#c98268" roughness={0.78} />
      </mesh>
      {[-0.075, -0.025, 0.025, 0.075].map((x) => (
        <mesh key={x} castShadow position={[x, 0.29, -0.04]} rotation={[0, 0, x * -1.6]}>
          <sphereGeometry args={[0.035, 6, 4]} />
          <meshStandardMaterial color="#e3a080" roughness={0.72} />
        </mesh>
      ))}
      <mesh castShadow position={[0.12, 0.17, -0.03]} rotation={[0, 0, -0.8]}>
        <sphereGeometry args={[0.045, 6, 4]} />
        <meshStandardMaterial color="#d08b6d" roughness={0.74} />
      </mesh>
      <mesh castShadow position={[0.02, 0.22, -0.2]} visible={action === 'vcr' || action === 'vcr-eject'}>
        <boxGeometry args={[0.16, 0.1, 0.035]} />
        <meshStandardMaterial color="#101214" roughness={0.55} />
      </mesh>
      <mesh position={[0.02, 0.22, -0.222]} visible={action === 'vcr' || action === 'vcr-eject'}>
        <boxGeometry args={[0.1, 0.035, 0.006]} />
        <meshStandardMaterial color="#eee2bd" roughness={0.8} />
      </mesh>
      <mesh position={[0.02, 0.2, -0.24]} visible={action === 'coin'} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.045, 0.045, 0.012, 8]} />
        <meshStandardMaterial color="#d9a83d" metalness={0.85} roughness={0.25} emissive="#ffb347" emissiveIntensity={0.4} />
      </mesh>
    </group>
  );
}
