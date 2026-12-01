import { describe, expect, it } from 'vitest';
import handSource from './FirstPersonHand.tsx?raw';
import rigSource from '../controller/usePlayerRig.ts?raw';
import { Euler, Group, Mesh, PerspectiveCamera, Quaternion } from 'three';
import {
  COIN_HAND_REACH_M,
  HAND_ACTION_DURATION_MS,
  easeInOutQuad,
  easeOutCubic,
  updateHandFrame,
  type HandAction,
} from './FirstPersonHand';

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

describe('camera immutability: source guards (Property 3)', () => {
  const cameraWrite = /\bcamera\s*\.\s*(position|rotation|quaternion|up|lookAt|fov|zoom|near|far|matrix|updateProjectionMatrix|updateMatrix)\b/;

  it('FirstPersonHand.tsx never references a camera write', () => {
    const code = stripComments(handSource);
    expect(code).not.toMatch(/camera\.position\.(set|copy|lerp|add|addScaledVector|x\s*[+\-*/]?=|y\s*[+\-*/]?=|z\s*[+\-*/]?=)/);
    expect(code).not.toMatch(/camera\.rotation\.(set|copy|x\s*=|y\s*=|z\s*=)/);
    expect(code).not.toMatch(/camera\.quaternion\.(set|copy|slerp|multiply)/);
    expect(code).not.toMatch(/camera\.lookAt|camera\.updateProjectionMatrix|camera\.fov|camera\.zoom|camera\.up\b/);
    expect(code).not.toMatch(/camera\.(position|rotation|quaternion)\s*=[^=]/);
  });

  it('usePlayerRig.ts writes the camera only at the single pose-placement site', () => {
    const lines = stripComments(rigSource)
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => cameraWrite.test(line));
    expect(lines).toEqual([
      "camera.rotation.order = 'YXZ';",
      'camera.position.set(pos.x, EYE_HEIGHT + verticalRef.current, pos.z);',
      'camera.rotation.set(lookRef.current.pitch, lookRef.current.yaw, 0);',
    ]);
  });
});

function makeRig() {
  const camera = new PerspectiveCamera(70, 1.5, 0.05, 50);
  camera.position.set(1.25, 1.6, -3.5);
  camera.rotation.order = 'YXZ';
  camera.rotation.set(-0.2, 0.9, 0);
  camera.updateMatrixWorld(true);
  const parts = { root: new Group(), hand: new Group(), coin: new Mesh(), slot: new Mesh() };
  return { camera, parts };
}

function handSnapshot(hand: Group): string {
  return [hand.position.x, hand.position.y, hand.position.z, hand.rotation.x, hand.rotation.y, hand.rotation.z].join(',');
}

const ANIMATED_ACTIONS: readonly Exclude<HandAction, 'idle'>[] = ['token-pickup', 'tape-pickup', 'vcr', 'vcr-eject', 'coin', 'search'];

describe('camera immutability: behaviour (Property 3)', () => {
  for (const reduced of [false, true]) {
    for (const action of ANIMATED_ACTIONS) {
      it(`${action}${reduced ? ' (reduced distortion)' : ''} leaves the camera bit-identical every frame`, () => {
        const { camera, parts } = makeRig();
        const before = {
          p: [camera.position.x, camera.position.y, camera.position.z],
          q: [camera.quaternion.x, camera.quaternion.y, camera.quaternion.z, camera.quaternion.w],
          r: [camera.rotation.x, camera.rotation.y, camera.rotation.z],
          fov: camera.fov,
          zoom: camera.zoom,
        };
        const initialHand = handSnapshot(parts.hand);
        const seenHand = new Set<string>();
        const duration = HAND_ACTION_DURATION_MS[action];
        for (let ms = 0; ms <= duration + 100; ms += 1000 / 60) {
          updateHandFrame(camera, parts, action, ms, reduced);
          expect([camera.position.x, camera.position.y, camera.position.z]).toStrictEqual(before.p);
          expect([camera.quaternion.x, camera.quaternion.y, camera.quaternion.z, camera.quaternion.w]).toStrictEqual(before.q);
          expect([camera.rotation.x, camera.rotation.y, camera.rotation.z]).toStrictEqual(before.r);
          expect(camera.fov).toBe(before.fov);
          expect(camera.zoom).toBe(before.zoom);
          seenHand.add(handSnapshot(parts.hand));
        }
        expect(handSnapshot(parts.hand)).not.toBe(initialHand);
        if (!reduced) expect(seenHand.size).toBeGreaterThan(10);
        else expect(seenHand.size).toBe(1);
      });
    }
  }

  it('the root group follows the camera pose and idle also leaves the camera untouched', () => {
    const { camera, parts } = makeRig();
    const pos = camera.position.clone();
    const quat = new Quaternion().copy(camera.quaternion);
    updateHandFrame(camera, parts, 'idle', 0, false);
    expect(parts.hand.visible).toBe(false);
    expect(parts.root.position.equals(pos)).toBe(true);
    expect(parts.root.quaternion.equals(quat)).toBe(true);
    expect(camera.position.equals(pos)).toBe(true);
    expect(camera.quaternion.equals(quat)).toBe(true);
  });

  it('moves the former 0.09 m coin dolly into the hand group, and skips it under reduced distortion', () => {
    const full = makeRig();
    const reducedRig = makeRig();
    const zFinal = (rig: ReturnType<typeof makeRig>, reduced: boolean) => {
      updateHandFrame(rig.camera, rig.parts, 'coin', HAND_ACTION_DURATION_MS.coin, reduced);
      return rig.parts.hand.position.z;
    };
    const reducedZ = zFinal(reducedRig, true);
    const fullZ = zFinal(full, false);
    expect(reducedZ).toBeCloseTo(-0.76, 6);
    expect(fullZ).toBeCloseTo(-0.76 - COIN_HAND_REACH_M, 6);
    expect(COIN_HAND_REACH_M).toBe(0.09);
    expect(new Euler().copy(full.parts.hand.rotation).z).toBeCloseTo(reducedRig.parts.hand.rotation.z, 9);
  });
});

describe('first-person hand motion', () => {
  it('uses agile action durations for coin, cassette and shelf pickup', () => {
    expect(HAND_ACTION_DURATION_MS.coin).toBe(650);
    expect(HAND_ACTION_DURATION_MS.vcr).toBe(650);
    expect(HAND_ACTION_DURATION_MS['tape-pickup']).toBe(450);
    expect(HAND_ACTION_DURATION_MS['vcr-eject']).toBe(650);
  });

  it('keeps the entry and retreat curves bounded and smooth at the ends', () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5);
    expect(easeInOutQuad(0)).toBe(0);
    expect(easeInOutQuad(1)).toBe(1);
    expect(easeInOutQuad(0.25)).toBeLessThan(0.25);
    expect(easeInOutQuad(0.75)).toBeGreaterThan(0.75);
  });
});
