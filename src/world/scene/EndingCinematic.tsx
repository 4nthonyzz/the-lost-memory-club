import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Color, type Mesh, type MeshBasicMaterial } from 'three';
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

// Screen tints, parsed once. Color.set(string) parses a CSS string (regex + temporary strings) on every call.
const SCREEN_COLOR_FOREVER = new Color('#a72d58');
const SCREEN_COLOR_TRUTH = new Color('#f5d48a');
const SCREEN_COLOR_BOOT = new Color('#fffdf0');
const SCREEN_COLOR_COOL = new Color('#d7f8ff');

function CtrScreen({ endingId, startedRef }: { endingId: EndingId; startedRef: { current: number } }) {
  const meshRef = useRef<Mesh | null>(null);
  const materialRef = useRef<MeshBasicMaterial | null>(null);

  useFrame(() => {
    const mesh = meshRef.current;
    const material = materialRef.current;
    if (!mesh || !material) return;
    const progress = Math.min(1, Math.max(0, (performance.now() - startedRef.current) / ENDING_CINEMATIC_MS));
    const shutdown = endingId === 'bittersweet-dawn' ? Math.max(0, (progress - 0.55) / 0.45) : 0;
    const vertical = endingId === 'bittersweet-dawn' ? shutdown < 0.45 ? 1 - shutdown / 0.45 : 0.006 : 1;
    const horizontal = endingId === 'bittersweet-dawn' && shutdown >= 0.72 ? 1 - Math.min(1, (shutdown - 0.72) / 0.28) : 1;
    const opacity = endingId === 'archivists-truth' ? Math.max(0.2, 0.94 - progress * 0.52) : shutdown >= 0.98 ? 0 : 0.92;
    mesh.scale.set(horizontal, vertical, 1);
    if (material.opacity !== opacity) material.opacity = opacity;
    const tint = endingId === 'forever-1998' ? SCREEN_COLOR_FOREVER : endingId === 'archivists-truth' ? SCREEN_COLOR_TRUTH : shutdown < 0.08 ? SCREEN_COLOR_BOOT : SCREEN_COLOR_COOL;
    if (!material.color.equals(tint)) material.color.copy(tint);
  });

  return (
    <mesh ref={meshRef} position={[0, 1.25, -1.48]}>
      <planeGeometry args={[1.28, 0.55]} />
      <meshBasicMaterial ref={materialRef} color="#d7f8ff" transparent opacity={0.92} />
    </mesh>
  );
}

function Interference({ progress }: { progress: number }) {
  const opacity = 0.2 + Math.abs(Math.sin(progress * 38)) * 0.3;
  return (
    <group>
      {[0.98, 1.1, 1.25, 1.4, 1.54].map((y, index) => (
        <mesh key={y} position={[index % 2 === 0 ? -0.02 : 0.02, y, -1.455]} scale={[1, 1, 1]}>
          <planeGeometry args={[1.25, 0.012 + (index % 2) * 0.01]} />
          <meshBasicMaterial color={index % 2 === 0 ? '#ff315c' : '#24d9ff'} transparent opacity={opacity} />
        </mesh>
      ))}
    </group>
  );
}

/** World-space ending beat. Each ending has its own CRT behavior before the member card appears. */
export function EndingCinematic({ endingId, onDone }: EndingCinematicProps) {
  const startedRef = useRef(0);
  const { camera } = useThree((state) => ({ camera: state.camera }));

  useEffect(() => {
    startedRef.current = performance.now();
    const timer = window.setTimeout(onDone, ENDING_CINEMATIC_MS);
    return () => window.clearTimeout(timer);
  }, [endingId, onDone]);

  // Persistent camera target, written in place each frame (no per-frame allocation).
  const targetRef = useRef({ x: 0, y: 1.25, z: -0.95 });

  useFrame(() => {
    const target = targetRef.current;
    target.z = endingId === 'bittersweet-dawn' ? -0.85 : -0.95;
    camera.position.x += (target.x - camera.position.x) * 0.035;
    camera.position.y += (target.y - camera.position.y) * 0.035;
    camera.position.z += (target.z - camera.position.z) * 0.035;
    camera.lookAt(target.x, target.y, target.z - 0.5);
  });

  const ghostStrength = endingId === 'forever-1998' ? 0.95 : 0;
  const warm = endingId !== 'forever-1998';
  return (
    <group>
      <CtrScreen endingId={endingId} startedRef={startedRef} />
      {endingId === 'forever-1998' && <Interference progress={0} />}
      <pointLight position={[0, 2.4, -0.3]} color={endingId === 'archivists-truth' ? '#ffe1a0' : warm ? '#ffd4a0' : '#ff315a'} intensity={endingId === 'bittersweet-dawn' ? 1.8 : 1.1} distance={5} />
      {endingId === 'forever-1998' && <pointLight position={[1.5, 1.8, -0.7]} color="#24d9ff" intensity={1.2} distance={4} />}
      {FRIENDS.map((friend) => (
        <Ghost key={friend.name} {...friend} strength={ghostStrength} />
      ))}
    </group>
  );
}
