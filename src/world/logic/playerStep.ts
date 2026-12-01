// Pure module: no imports from React, three.js or the DOM.
import type { Aabb, Vec2 } from '../worldTypes';
import { moveWithCollision } from './collision';
import {
  LOOK_SMOOTHING_LAMBDA,
  MOVE_ACCEL_LAMBDA,
  MOVE_BRAKE_LAMBDA,
  MOVE_REST_SPEED,
  PLAYER_RADIUS,
  WALK_SPEED,
} from './constants';
import type { InputMode } from './inputMode';
import type { HeldKeys } from './inputState';
import { toLookKeys, toMovementInput } from './inputState';
import { applyKeyboardLook, applyMouseLook, type Look } from './look';
import { clampDt, inputVector, stepMovement } from './movement';
import { dampAngle, dampScalar, dampVec2, smoothingAlpha } from './smoothing';

export interface PlayerStepInput {
  pos: Vec2;
  /** RENDERED look (what the camera shows and what movement and targeting use). */
  look: Look;
  /** TARGET look (after mouse and keyboard input). Defaults to `look` when absent. */
  targetLook?: Look;
  /** Current velocity in world units per second. Defaults to zero. */
  velocity?: Vec2;
  /** True: no smoothing (alpha 1), identical to the pre-smoothing behaviour. */
  reducedMotion?: boolean;
  /** True on the frame after input was cleared (CLEAR_INPUT / blur): velocity starts at 0 and the rendered look starts at the target. */
  snap?: boolean;
  keys: HeldKeys;
  mouseDelta: { x: number; y: number };
  dt: number;
  mode: InputMode;
  colliders: readonly Aabb[];
  bounds: Aabb;
  radius?: number;
}

export interface PlayerStepResult {
  pos: Vec2;
  /** Rendered look. */
  look: Look;
  /** Target look. */
  targetLook: Look;
  velocity: Vec2;
}

const ZERO: Vec2 = { x: 0, z: 0 };
/** A velocity component is zeroed when collision removed more than this much of the intended displacement. */
const BLOCKED_EPSILON = 1e-6;

/**
 * One frame of look and movement with exponential smoothing.
 * - 'inspecting': frozen. Velocity is 0, the position and the rendered look stay exactly as they were.
 * - Snap rule: a cleared input (snap flag: blur, CLEAR_INPUT, suspension) zeroes the velocity and
 *   puts the rendered look on the target, so nothing glides or drifts. A normal key release decays velocity.
 * - Reduced motion: alpha is 1, identical to the pre-smoothing instantaneous behaviour.
 * - Mouse look applies 1:1 to both the target and the rendered look (no lag).
 * - Otherwise the target look takes keyboard input, the rendered look approaches it
 *   (yaw along the shortest arc), the velocity approaches inputVector(rendered yaw) * WALK_SPEED
 *   (rate MOVE_ACCEL_LAMBDA, or MOVE_BRAKE_LAMBDA when braking or reversing), and velocity * dt goes through
 *   moveWithCollision (while coasting with no input, the exact mean velocity of the decay over the frame). After a collision the velocity follows the realised motion (the wall
 *   tangent), so the player slides along walls at the tangential speed without extra friction.
 */
export function stepPlayer(i: PlayerStepInput): PlayerStepResult {
  const startTarget = i.targetLook ?? i.look;
  const startLook = i.snap ? startTarget : i.look;
  const startVelocity = i.snap ? ZERO : (i.velocity ?? ZERO);
  if (i.mode === 'inspecting') {
    // Freeze the rendered look where it is (no snap to the target) and hold the target there too,
    // so resuming never produces a catch-up motion.
    return { pos: i.pos, look: i.look, targetLook: i.look, velocity: ZERO };
  }

  const dt = clampDt(i.dt);
  const reduced = i.reducedMotion === true;
  let target = startTarget;
  let renderedStart = startLook;

  if (i.mouseDelta.x !== 0 || i.mouseDelta.y !== 0) {
    // Mouse look is 1:1: the same delta goes to BOTH the target and the rendered look, so aiming has no
    // smoothing lag. Any keyboard-driven target/rendered difference in flight is preserved (each look is
    // clamped and wrapped on its own; yaw damping takes the shortest arc).
    target = applyMouseLook(target, i.mouseDelta.x, i.mouseDelta.y);
    renderedStart = applyMouseLook(renderedStart, i.mouseDelta.x, i.mouseDelta.y);
  }

  const lk = toLookKeys(i.keys);
  if (dt > 0 && (lk.yawLeft || lk.yawRight || lk.pitchUp || lk.pitchDown)) {
    target = applyKeyboardLook(target, lk, dt);
  }

  const lookAlpha = reduced ? 1 : smoothingAlpha(LOOK_SMOOTHING_LAMBDA, dt);
  const look: Look = reduced
    ? target
    : { yaw: dampAngle(renderedStart.yaw, target.yaw, lookAlpha), pitch: dampScalar(renderedStart.pitch, target.pitch, lookAlpha) };

  const input = toMovementInput(i.keys);
  const moving = input.forward || input.backward || input.left || input.right;
  const targetVelocity = moving ? scale(inputVector(input, look.yaw), WALK_SPEED) : ZERO;
  // Braking (no input, or input against the motion) uses the faster rate; speeding up and turning use the slower one.
  const braking = !moving || startVelocity.x * targetVelocity.x + startVelocity.z * targetVelocity.z < 0;
  const moveLambda = braking ? MOVE_BRAKE_LAMBDA : MOVE_ACCEL_LAMBDA;
  const moveAlpha = reduced ? 1 : smoothingAlpha(moveLambda, dt);
  let velocity = reduced ? targetVelocity : dampVec2(startVelocity, targetVelocity, moveAlpha);
  // Coasting to a stop (no input) integrates the exact mean velocity of the exponential decay over the frame, v0 * alpha / (lambda * dt),
  // so the stop distance is WALK_SPEED / MOVE_BRAKE_LAMBDA at every frame rate (the end-of-frame velocity gave 0.062 m at 30 Hz and
  // 0.093 m at 144 Hz). With input held the end-of-frame velocity is integrated as before: it keeps the collision and corner-slide
  // behaviour the stall sweeps verify, and its frame-rate error while walking is under 2% of the distance.
  const coastK = !reduced && !moving && dt > 0 && moveAlpha > 0 ? moveAlpha / (moveLambda * dt) : 0;
  const stepVelocity: Vec2 = coastK > 0 ? { x: startVelocity.x * coastK, z: startVelocity.z * coastK } : velocity;
  // Settle tiny residual velocity so the player comes to a true stop.
  if (!reduced && !moving && Math.hypot(velocity.x, velocity.z) < MOVE_REST_SPEED) velocity = ZERO;

  let pos = i.pos;
  if (dt > 0 && (velocity.x !== 0 || velocity.z !== 0 || stepVelocity.x !== 0 || stepVelocity.z !== 0)) {
    let displacement: Vec2;
    if (reduced) {
      const next = stepMovement(pos, look.yaw, input, dt);
      displacement = { x: next.x - pos.x, z: next.z - pos.z };
    } else {
      displacement = { x: stepVelocity.x * dt, z: stepVelocity.z * dt };
    }
    pos = moveWithCollision(pos, displacement, i.radius ?? PLAYER_RADIUS, i.colliders, i.bounds);
    const dx = pos.x - i.pos.x;
    const dz = pos.z - i.pos.z;
    if (Math.abs(displacement.x - dx) > BLOCKED_EPSILON || Math.abs(displacement.z - dz) > BLOCKED_EPSILON) {
      // Collision changed the motion. Follow the realised motion instead of zeroing each blocked axis: on a flat
      // face this is the same (the into-wall component is 0, the tangential one is unchanged), but at a box
      // corner the circle slides around it and both axes differ from the intent. Zeroing both there threw away
      // about 65% of the speed every frame, which felt like catching on the corner (arcade-loop-fixes 3.1).
      // No friction is added: 45 degrees into a flat wall keeps exactly the tangential cos 45 of full speed.
      let rx = dx / dt;
      let rz = dz / dt;
      if (Math.abs(rx) < BLOCKED_EPSILON) rx = 0;
      if (Math.abs(rz) < BLOCKED_EPSILON) rz = 0;
      const had = Math.hypot(velocity.x, velocity.z);
      const now = Math.hypot(rx, rz);
      const k = now > had && now > 0 ? had / now : 1;
      velocity = { x: rx * k, z: rz * k };
    }
  }

  return { pos, look, targetLook: target, velocity };
}

function scale(v: Vec2, k: number): Vec2 {
  return { x: v.x * k, z: v.z * k };
}
