import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { Group, Mesh } from 'three';
import { Vector3 } from 'three';

export type HandAction = 'idle' | 'search' | 'tape-pickup' | 'token-pickup' | 'vcr' | 'vcr-eject' | 'coin';

interface FirstPersonHandProps {
  action: HandAction;
  nonce: number;
  reducedDistortion?: boolean;
}

export const HAND_ACTION_DURATION_MS: Readonly<Record<Exclude<HandAction, 'idle'>, number>> = {
  search: 450,
  'tape-pickup': 450,
  'token-pickup': 400,
  vcr: 650,
  'vcr-eject': 650,
  coin: 650,
};

export function easeOutCubic(value: number): number {
  const t = Math.min(1, Math.max(0, value));
  return 1 - (1 - t) ** 3;
}

export function easeInOutQuad(value: number): number {
  const t = Math.min(1, Math.max(0, value));
  return t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2;
}

function clamp(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** Low-poly first-person hand. It follows the camera while the coin action nudges the view toward the lit slot. */
export function FirstPersonHand({ action, nonce, reducedDistortion = false }: FirstPersonHandProps) {
  const rootRef = useRef<Group | null>(null);
  const handRef = useRef<Group | null>(null);
  const coinRef = useRef<Mesh | null>(null);
  const slotRef = useRef<Mesh | null>(null);
  const startedRef = useRef(0);
  const cameraBaseRef = useRef(new Vector3());
  const cameraDirectionRef = useRef(new Vector3());
  const hasCameraBaseRef = useRef(false);
  const camera = useThree((state) => state.camera);

  useEffect(() => {
    startedRef.current = performance.now();
    if (action !== 'idle') {
      cameraBaseRef.current.copy(camera.position);
      hasCameraBaseRef.current = true;
    }
  }, [action, nonce, camera]);

  useFrame(() => {
    const root = rootRef.current;
    const hand = handRef.current;
    const coin = coinRef.current;
    const slot = slotRef.current;
    if (!root || !hand || !coin || !slot) return;

    if (action === 'idle') {
      hand.visible = false;
      slot.visible = false;
      coin.visible = false;
      if (hasCameraBaseRef.current) {
        camera.position.lerp(cameraBaseRef.current, 0.28);
        if (camera.position.distanceToSquared(cameraBaseRef.current) < 0.000001) {
          camera.position.copy(cameraBaseRef.current);
          hasCameraBaseRef.current = false;
        }
      }
      root.position.copy(camera.position);
      root.quaternion.copy(camera.quaternion);
      return;
    }

    hand.visible = true;
    slot.visible = action === 'coin';
    coin.visible = action === 'coin';
    const duration = HAND_ACTION_DURATION_MS[action];
    const progress = reducedDistortion ? 1 : clamp((performance.now() - startedRef.current) / duration);
    const entry = easeOutCubic(progress);
    const movement = action === 'vcr-eject' ? easeInOutQuad(1 - progress) : entry;

    if (action === 'coin' && !reducedDistortion && hasCameraBaseRef.current) {
      camera.getWorldDirection(cameraDirectionRef.current);
      const approach = easeOutCubic(clamp(progress / 0.7));
      camera.position.copy(cameraBaseRef.current).addScaledVector(cameraDirectionRef.current, approach * 0.09);
    }

    const targetX = action === 'coin' ? 0.16 : action === 'search' ? 0.1 : action === 'tape-pickup' ? 0.08 : action === 'token-pickup' ? 0.06 : 0.02;
    const targetY = action === 'vcr' || action === 'vcr-eject' ? -0.28 : -0.32;
    hand.position.set(0.24 + (targetX - 0.24) * movement, -0.2 + (targetY + 0.2) * movement, -0.58 - movement * 0.18);
    hand.rotation.set(-0.22 - movement * 0.22, 0.14 - movement * 0.2, 0.12 - movement * 0.4);

    if (action === 'coin') {
      const fall = easeInOutQuad(clamp((progress - 0.55) / 0.45));
      coin.position.set(0.02 - fall * 0.02, 0.2 - fall * 0.12, -0.24 - fall * 0.26);
      coin.rotation.z = progress * Math.PI * 3;
      coin.scale.setScalar(1 - fall * 0.24);
    } else {
      coin.position.set(0.02, 0.2, -0.24);
      coin.scale.setScalar(1);
    }

    root.position.copy(camera.position);
    root.quaternion.copy(camera.quaternion);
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
        <mesh position={[0.02, 0.22, -0.2]} visible={action === 'vcr' || action === 'vcr-eject' || action === 'tape-pickup'} frustumCulled={false}>
          <boxGeometry args={[0.16, 0.1, 0.035]} />
          <meshStandardMaterial color="#101214" roughness={0.55} />
        </mesh>
        <mesh position={[0.02, 0.22, -0.222]} visible={action === 'vcr' || action === 'vcr-eject' || action === 'tape-pickup'} frustumCulled={false}>
          <boxGeometry args={[0.1, 0.035, 0.006]} />
          <meshStandardMaterial color="#eee2bd" roughness={0.8} />
        </mesh>
        <mesh ref={coinRef} position={[0.02, 0.2, -0.24]} visible={action === 'coin'} rotation={[Math.PI / 2, 0, 0]} frustumCulled={false}>
          <cylinderGeometry args={[0.045, 0.045, 0.012, 8]} />
          <meshStandardMaterial color="#d9a83d" metalness={0.85} roughness={0.25} emissive="#ffb347" emissiveIntensity={0.4} />
        </mesh>
        <mesh ref={slotRef} position={[0.02, 0.08, -0.48]} visible={action === 'coin'} frustumCulled={false}>
          <boxGeometry args={[0.18, 0.032, 0.025]} />
          <meshStandardMaterial color="#ffbd4e" emissive="#ff8c2e" emissiveIntensity={1.4} metalness={0.35} roughness={0.25} />
        </mesh>
      </group>
    </group>
  );
}
