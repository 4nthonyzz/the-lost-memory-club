import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { EndingId } from '../../core/contracts';

export const ENDING_CINEMATIC_MS = 2800;

interface EndingCinematicProps {
  endingId: EndingId;
  onDone: () => void;
}

const FRIENDS = [
  { name: 'MAYA', position: [-0.8, 0.95, -1.05] as [number, number, number], color: '#65e9ef' },
  { name: 'LEO', position: [0, 1, -0.82] as [number, number, number], color: '#ffb45c' },
  { name: 'SAM', position: [0.8, 0.95, -1.05] as [number, number, number], color: '#72e5a0' },
];

function Ghost({ name, position, color, strength }: { name: string; position: [number, number, number]; color: string; strength: number }) {
  return (
    <group position={position} scale={[1, 0.9 + strength * 0.2, 1]} userData={{ friend: name }}>
      <mesh position={[0, 0.48, 0]}>
        <sphereGeometry args={[0.18 + strength * 0.02, 8, 6]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.9 + strength} transparent opacity={0.34 + strength * 0.14} depthWrite={false} />
      </mesh>
      <mesh position={[0, 0.13, 0]}>
        <coneGeometry args={[0.31 + strength * 0.04, 0.7, 7]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.8 + strength} transparent opacity={0.22 + strength * 0.12} depthWrite={false} />
      </mesh>
      <mesh position={[-0.065, 0.51, -0.16]}>
        <sphereGeometry args={[0.025 + strength * 0.006, 6, 4]} />
        <meshBasicMaterial color="#fff7c7" transparent opacity={0.65 + strength * 0.1} />
      </mesh>
      <mesh position={[0.065, 0.51, -0.16]}>
        <sphereGeometry args={[0.025 + strength * 0.006, 6, 4]} />
        <meshBasicMaterial color="#fff7c7" transparent opacity={0.65 + strength * 0.1} />
      </mesh>
    </group>
  );
}

function CtrScreen({ progress }: { progress: number }) {
  const shutdown = Math.max(0, (progress - 0.55) / 0.45);
  const vertical = shutdown < 0.45 ? 1 - shutdown / 0.45 : 0.006;
  const horizontal = shutdown < 0.72 ? 1 : 1 - Math.min(1, (shutdown - 0.72) / 0.28);
  return (
    <mesh position={[0, 1.25, -1.48]} scale={[horizontal, vertical, 1]}>
      <planeGeometry args={[1.28, 0.55]} />
      <meshBasicMaterial color={shutdown < 0.08 ? '#fffdf0' : '#d7f8ff'} transparent opacity={shutdown >= 0.98 ? 0 : 0.92} />
    </mesh>
  );
}

/** World-space ending beat. No HTML panel is used while the room physically reacts. */
export function EndingCinematic({ endingId, onDone }: EndingCinematicProps) {
  const startedRef = useRef(0);
  const { camera } = useThree((state) => ({ camera: state.camera }));

  useEffect(() => {
    startedRef.current = performance.now();
    const timer = window.setTimeout(onDone, ENDING_CINEMATIC_MS);
    return () => window.clearTimeout(timer);
  }, [endingId, onDone]);

  useFrame(() => {
    const progress = Math.min(1, (performance.now() - startedRef.current) / ENDING_CINEMATIC_MS);
    const target = endingId === 'bittersweet-dawn' ? { x: 0, y: 1.25, z: -0.85 } : { x: 0, y: 1.25, z: -0.95 };
    camera.position.x += (target.x - camera.position.x) * 0.035;
    camera.position.y += (target.y - camera.position.y) * 0.035;
    camera.position.z += (target.z - camera.position.z) * 0.035;
    camera.lookAt(target.x, target.y, target.z - 0.5);
    void progress;
  });

  const ghostStrength = endingId === 'forever-1998' ? 0.95 : endingId === 'archivists-truth' ? 0.58 : 0;
  const warm = endingId !== 'forever-1998';
  return (
    <group>
      <CtrScreen progress={Math.min(1, (performance.now() - startedRef.current) / ENDING_CINEMATIC_MS)} />
      <pointLight position={[0, 2.4, -0.3]} color={warm ? '#ffd4a0' : '#ff315a'} intensity={endingId === 'bittersweet-dawn' ? 1.8 : 0.9} distance={5} />
      {endingId === 'forever-1998' && <pointLight position={[1.5, 1.8, -0.7]} color="#24d9ff" intensity={1.2} distance={4} />}
      {FRIENDS.map((friend) => (
        <Ghost key={friend.name} {...friend} strength={ghostStrength} />
      ))}
    </group>
  );
}
