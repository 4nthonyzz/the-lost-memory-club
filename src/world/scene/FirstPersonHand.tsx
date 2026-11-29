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

/** Low-poly first-person hand rendered in the scene graph and synchronized to the active camera each frame. */
export function FirstPersonHand({ action, nonce, reducedDistortion = false }: FirstPersonHandProps) {
  const rootRef = useRef<Group | null>(null);
  const handRef = useRef<Group | null>(null);
  const startedRef = useRef(0);
  const camera = useThree((state) => state.camera);

  useEffect(() => {
    startedRef.current = performance.now();
  }, [action, nonce]);

  useFrame(() => {
    const root = rootRef.current;
    const hand = handRef.current;
    if (!root || !hand) return;
    root.position.copy(camera.position);
    root.quaternion.copy(camera.quaternion);
    if (action === 'idle') {
      hand.visible = false;
      return;
    }
    hand.visible = true;
    const progress = reducedDistortion ? 1 : clamp((performance.now() - startedRef.current) / 550);
    const eased = progress * progress * (3 - 2 * progress);
    const movement = action === 'vcr-eject' ? 1 - eased : eased;
    const targetX = action === 'coin' ? 0.16 : action === 'search' ? 0.1 : 0.02;
    const targetY = action === 'vcr' || action === 'vcr-eject' ? -0.28 : -0.32;
    hand.position.set(0.24 + (targetX - 0.24) * movement, -0.2 + (targetY + 0.2) * movement, -0.58 - movement * 0.18);
    hand.rotation.set(-0.22 - movement * 0.22, 0.14 - movement * 0.2, 0.12 - movement * 0.4);
  });

  return (
    <group ref={rootRef} frustumCulled={false}>
      <group ref={handRef} visible={false} frustumCulled={false}>
        <mesh castShadow position={[0, -0.02, 0]} frustumCulled={false}>
          <boxGeometry args={[0.12, 0.32, 0.12]} />
          <meshStandardMaterial color="#24262b" roughness={0.82} />
        </mesh>
        <mesh castShadow position={[0, 0.18, -0.01]} rotation={[0, 0, -0.18]} frustumCulled={false}>
          <sphereGeometry args={[0.11, 6, 4]} />
          <meshStandardMaterial color="#c98268" roughness={0.78} emissive="#351714" emissiveIntensity={0.08} />
        </mesh>
        {[-0.075, -0.025, 0.025, 0.075].map((x) => (
          <mesh key={x} castShadow position={[x, 0.29, -0.04]} rotation={[0, 0, x * -1.6]} frustumCulled={false}>
            <sphereGeometry args={[0.035, 6, 4]} />
            <meshStandardMaterial color="#e3a080" roughness={0.72} />
          </mesh>
        ))}
        <mesh castShadow position={[0.12, 0.17, -0.03]} rotation={[0, 0, -0.8]} frustumCulled={false}>
          <sphereGeometry args={[0.045, 6, 4]} />
          <meshStandardMaterial color="#d08b6d" roughness={0.74} />
        </mesh>
        <mesh position={[0.02, 0.22, -0.2]} visible={action === 'vcr' || action === 'vcr-eject'} frustumCulled={false}>
          <boxGeometry args={[0.16, 0.1, 0.035]} />
          <meshStandardMaterial color="#101214" roughness={0.55} />
        </mesh>
        <mesh position={[0.02, 0.22, -0.222]} visible={action === 'vcr' || action === 'vcr-eject'} frustumCulled={false}>
          <boxGeometry args={[0.1, 0.035, 0.006]} />
          <meshStandardMaterial color="#eee2bd" roughness={0.8} />
        </mesh>
        <mesh position={[0.02, 0.2, -0.24]} visible={action === 'coin'} rotation={[Math.PI / 2, 0, 0]} frustumCulled={false}>
          <cylinderGeometry args={[0.045, 0.045, 0.012, 8]} />
          <meshStandardMaterial color="#d9a83d" metalness={0.85} roughness={0.25} emissive="#ffb347" emissiveIntensity={0.4} />
        </mesh>
      </group>
    </group>
  );
}
