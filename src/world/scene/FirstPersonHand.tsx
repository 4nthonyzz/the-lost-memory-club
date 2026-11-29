import { useEffect, useRef } from 'react';
import { useThree, useFrame } from '@react-three/fiber';
import type { Group } from 'three';

export type HandAction = 'idle' | 'search' | 'vcr' | 'coin';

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
    const targetX = action === 'coin' ? 0.24 : action === 'search' ? 0.12 : 0.03;
    const targetY = action === 'vcr' ? -0.24 : -0.31;
    group.position.set(0.58 + (targetX - 0.58) * eased, -0.62 + (targetY + 0.62) * eased, -0.72 - eased * 0.22);
    group.rotation.set(-0.35 - eased * 0.18, 0.18 - eased * 0.2, 0.2 - eased * 0.42);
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
    </group>
  );
}
