// Player rig: per-frame movement, mouse look, camera and target evaluation.
// Must be called from a component inside the R3F <Canvas>. All per-frame state
// lives in refs; React is notified only when the interaction target changes.
// Mouse and keyboard look (I/J/K/L) both apply in any lock state; frozen while inspecting.
// Mouse deltas move the target look; the rendered look is damped toward it (MOUSE_LOOK_LAMBDA), not applied 1:1.
import { useCallback, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useReducedMotion } from './useReducedMotion';
import { relocateToValid } from '../logic/collision';
import { EYE_HEIGHT, PLAYER_RADIUS } from '../logic/constants';
import { EMPTY_HELD_KEYS, type HeldKeys } from '../logic/inputState';
import type { InputMode } from '../logic/inputMode';
import type { Look } from '../logic/look';
import { CARD_CLOSE_DISTANCE, shouldCloseCard } from '../logic/propState';
import { stepPlayerInto, type PlayerStepBuffers, type PlayerStepInput } from '../logic/playerStep';
import { selectInteractionTargetAll } from '../logic/targeting';
import { COLLIDERS, INTERACTABLE_DEFS, ROOM, STATION_DEFS, TARGETING_OCCLUDERS } from '../layout/roomLayout';
import type { Aabb, FriendTargetDef, InteractionTarget, InteractableDef, Vec2 } from '../worldTypes';
import type { MouseDelta } from './usePointerLock';

export interface UsePlayerRigOptions {
  heldKeysRef: { current: HeldKeys };
  /** Allocating reader, kept for compatibility. Used only when `readMouseDeltaInto` is absent. */
  consumeMouseDelta?: () => MouseDelta;
  /** Allocation-free reader used by the frame loop: writes the accumulated delta into out, resets it and returns out. */
  readMouseDeltaInto?: (out: MouseDelta) => MouseDelta;
  /** Optional counter bumped when input is cleared (blur, CLEAR_INPUT). A change snaps velocity to 0 and the look to its target. */
  clearEpochRef?: { current: number };
  getMode: () => InputMode;
  /** Called only when the interaction target changes. */
  onTargetChange?: (target: InteractionTarget | null) => void;
  /** True while the Memory_Shift look is on. Props with `requiresShift` (the poster) are targetable only then. */
  memoryShifted?: boolean;
  /** Available world-local props. Omitted for standalone world tests, where the complete layout is targetable. */
  interactables?: readonly InteractableDef[];
  /** Dynamic solid footprints (the shown rescued-friend figures), added to the static Colliders and to the targeting occluders. Omitted means none. */
  extraColliders?: readonly Aabb[];
  /** Targeting candidates of the shown rescued-friend figures (lowest priority). Omitted means none. Keep the array identity stable. */
  friendTargets?: readonly FriendTargetDef[];
  /** Anchor of the prop whose Archive Document Card is open, or null. Read from a ref each frame, no React state. */
  getCardAnchor?: () => Vec2 | null;
  /** Called when the player walks beyond CARD_CLOSE_DISTANCE from the open card's anchor. Must be idempotent. */
  onCardAutoClose?: () => void;
}

export interface PlayerRig {
  /** Latest interaction target. Pass to useWorldInput's `getTarget`. */
  getTarget: () => InteractionTarget | null;
}

/** Targets are equal when they refer to the same Station entry or the same prop entry. */
function sameTarget(a: InteractionTarget | null, b: InteractionTarget | null): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (a.type === 'station' && b.type === 'station') return a.station === b.station;
  if (a.type === 'prop' && b.type === 'prop') return a.prop === b.prop;
  if (a.type === 'friend' && b.type === 'friend') return a.friend === b.friend;
  return false;
}

interface MergedColliders {
  extra: readonly Aabb[] | undefined;
  colliders: readonly Aabb[];
  occluders: readonly Aabb[];
}

/** Builds the collider and occluder lists for a given extras array. Called only when the extras identity changes, never per frame. */
function mergeColliders(extra: readonly Aabb[] | undefined): MergedColliders {
  return extra && extra.length > 0
    ? { extra, colliders: [...COLLIDERS, ...extra], occluders: [...TARGETING_OCCLUDERS, ...extra] }
    : { extra, colliders: COLLIDERS, occluders: TARGETING_OCCLUDERS };
}

export function usePlayerRig(options: UsePlayerRigOptions): PlayerRig {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const posRef = useRef<Vec2 | null>(null);
  if (posRef.current === null) {
    // relocateToValid may return ROOM.start itself (frozen), so copy into a mutable object that stepPlayerInto can write.
    const start = relocateToValid(ROOM.start, PLAYER_RADIUS, COLLIDERS, ROOM.bounds, ROOM.start);
    posRef.current = { x: start.x, z: start.z };
  }
  // lookRef is the RENDERED look (camera, movement direction, targeting). targetLookRef takes the raw input.
  // These four objects are mutated in place by stepPlayerInto every frame and never replaced.
  const lookRef = useRef<Look>({ yaw: ROOM.startYaw, pitch: 0 });
  const targetLookRef = useRef<Look>({ yaw: ROOM.startYaw, pitch: 0 });
  const velocityRef = useRef<Vec2>({ x: 0, z: 0 });
  const buffersRef = useRef<PlayerStepBuffers | null>(null);
  if (buffersRef.current === null) {
    buffersRef.current = { pos: posRef.current, look: lookRef.current, targetLook: targetLookRef.current, velocity: velocityRef.current };
  }
  // Persistent mouse-delta buffer, zero delta for 'inspecting', and the reusable step input (mutated each frame).
  const mouseBufRef = useRef<MouseDelta>({ x: 0, y: 0 });
  const zeroDeltaRef = useRef<MouseDelta>({ x: 0, y: 0 });
  const stepInputRef = useRef<PlayerStepInput | null>(null);
  if (stepInputRef.current === null) {
    stepInputRef.current = {
      pos: posRef.current,
      look: lookRef.current,
      targetLook: targetLookRef.current,
      velocity: velocityRef.current,
      reducedMotion: false,
      snap: false,
      keys: EMPTY_HELD_KEYS,
      mouseDelta: zeroDeltaRef.current,
      dt: 0,
      mode: 'active' as InputMode,
      colliders: COLLIDERS,
      bounds: ROOM.bounds,
    };
  }
  const verticalRef = useRef(0);
  const verticalVelocityRef = useRef(0);
  const jumpHeldRef = useRef(false);
  const reducedMotion = useReducedMotion();
  const reducedRef = useRef(reducedMotion);
  const seenEpochRef = useRef(0);
  reducedRef.current = reducedMotion;
  const targetRef = useRef<InteractionTarget | null>(null);

  const getTarget = useCallback((): InteractionTarget | null => targetRef.current, []);

  // Static lists plus the dynamic extras, rebuilt only when the extras array changes (never per frame).
  const mergedRef = useRef<MergedColliders>({ extra: undefined, colliders: COLLIDERS, occluders: TARGETING_OCCLUDERS });

  useFrame((state, delta) => {
    const { heldKeysRef, consumeMouseDelta, readMouseDeltaInto, clearEpochRef, getMode, onTargetChange, memoryShifted, interactables, extraColliders, friendTargets, getCardAnchor, onCardAutoClose } = optionsRef.current;
    if (mergedRef.current.extra !== extraColliders) mergedRef.current = mergeColliders(extraColliders);
    const merged = mergedRef.current;
    const camera = state.camera;
    const buffers = buffersRef.current as PlayerStepBuffers;
    const pos = buffers.pos;
    const input = stepInputRef.current as PlayerStepInput;

    const mode = getMode();
    const epoch = clearEpochRef?.current ?? 0;
    const snap = epoch !== seenEpochRef.current;
    seenEpochRef.current = epoch;

    // Mouse delta is read into a persistent buffer. In 'inspecting' it is not consumed and a zero delta is used.
    let mouseDelta = zeroDeltaRef.current;
    if (mode !== 'inspecting') {
      if (readMouseDeltaInto !== undefined) {
        mouseDelta = readMouseDeltaInto(mouseBufRef.current);
      } else if (consumeMouseDelta !== undefined) {
        // Legacy reader (allocates inside the caller-provided function); copy into the persistent buffer.
        const d = consumeMouseDelta();
        mouseBufRef.current.x = d.x;
        mouseBufRef.current.y = d.y;
        mouseDelta = mouseBufRef.current;
      }
    }

    // In 'inspecting' stepPlayerInto freezes: zero velocity, the rendered look and target look freeze at their current values.
    input.reducedMotion = reducedRef.current;
    input.snap = snap;
    input.keys = heldKeysRef.current;
    input.mouseDelta = mouseDelta;
    input.dt = delta;
    input.mode = mode;
    input.colliders = merged.colliders;
    stepPlayerInto(input, buffers);
    const jumpHeld = heldKeysRef.current.roles.has('jump');
    if (snap || mode === 'inspecting') {
      verticalRef.current = 0;
      verticalVelocityRef.current = 0;
    }
    if (mode !== 'inspecting' && jumpHeld && !jumpHeldRef.current && verticalRef.current <= 0.001) verticalVelocityRef.current = 2.6;
    if (mode !== 'inspecting') {
      verticalRef.current = Math.max(0, Math.min(0.28, verticalRef.current + verticalVelocityRef.current * delta));
      verticalVelocityRef.current -= 12 * delta;
      if (verticalRef.current <= 0) {
        verticalRef.current = 0;
        verticalVelocityRef.current = 0;
      }
    }
    jumpHeldRef.current = jumpHeld;

    if (mode !== 'inspecting') {
      const target = selectInteractionTargetAll(pos, buffers.look.yaw, STATION_DEFS, interactables ?? INTERACTABLE_DEFS, merged.occluders, undefined, memoryShifted === true, friendTargets);
      if (!sameTarget(target, targetRef.current)) {
        targetRef.current = target;
        onTargetChange?.(target);
      }

      // Walking away closes an open card. Only reads a ref; the callback clears the anchor so it fires once.
      const cardAnchor = getCardAnchor?.() ?? null;
      if (cardAnchor !== null && shouldCloseCard(pos, cardAnchor, CARD_CLOSE_DISTANCE)) onCardAutoClose?.();
    }

    // No roll (Requirement 10.5): order YXZ, rotation.z is always 0.
    camera.rotation.order = 'YXZ';
    camera.position.set(pos.x, EYE_HEIGHT + verticalRef.current, pos.z);
    camera.rotation.set(buffers.look.pitch, buffers.look.yaw, 0);
  });

  return { getTarget };
}
