// Pure module: no imports from React, three.js or the DOM.
import type { Aabb, Vec2 } from '../worldTypes';
import { moveWithCollisionInto } from './collision';
import {
  KEY_LOOK_DEG_PER_SEC,
  LOOK_SMOOTHING_LAMBDA,
  MOVE_ACCEL_LAMBDA,
  MOVE_BRAKE_LAMBDA,
  MOUSE_LOOK_LAMBDA,
  MOUSE_SENSITIVITY,
  MOVE_REST_SPEED,
  PLAYER_RADIUS,
  WALK_SPEED,
} from './constants';
import type { InputMode } from './inputMode';
import type { HeldKeys } from './inputState';
import { clampPitch, validDelta, wrapYaw, type Look } from './look';
import { clampDt, clampLookDt } from './movement';
import { dampAngle, dampScalar, smoothingAlpha } from './smoothing';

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

/** Caller-owned output of stepPlayerInto. Reused across frames; the function only mutates the four objects, never replaces them. */
export interface PlayerStepBuffers {
  pos: Vec2;
  look: Look;
  targetLook: Look;
  velocity: Vec2;
}

/** Scratch displacement handed to moveWithCollisionInto (which does not retain it). */
const DISPLACEMENT: Vec2 = { x: 0, z: 0 };
/** A velocity component is zeroed when collision removed more than this much of the intended displacement. */
const BLOCKED_EPSILON = 1e-6;

/**
 * One frame of look and movement with exponential smoothing.
 * - 'inspecting': frozen. Velocity is 0, the position and the rendered look stay exactly as they were.
 * - Snap rule: a cleared input (snap flag: blur, CLEAR_INPUT, suspension) zeroes the velocity and
 *   puts the rendered look on the target, so nothing glides or drifts. A normal key release decays velocity.
 * - Reduced motion: alpha is 1, identical to the pre-smoothing instantaneous behaviour.
 * - Mouse look moves the target look only. The rendered look follows by damping at MOUSE_LOOK_LAMBDA
 *   (a short, bounded lag), and at LOOK_SMOOTHING_LAMBDA on frames without a mouse delta. The look alpha uses
 *   clampLookDt(dt) (at most LOOK_DT_MAX = 0.05 s) so a hitch cannot snap the view; walking, collision, the keyboard look rate and movement smoothing keep DT_MAX = 0.1 s.
 * - Otherwise the target look takes keyboard input, the rendered look approaches it
 *   (yaw along the shortest arc), the velocity approaches inputVector(rendered yaw) * WALK_SPEED
 *   (rate MOVE_ACCEL_LAMBDA, or MOVE_BRAKE_LAMBDA when braking or reversing), and velocity * dt goes through
 *   moveWithCollisionInto (while coasting with no input, the exact mean velocity of the decay over the frame). After a collision the velocity follows the realised motion (the wall
 *   tangent), so the player slides along walls at the tangential speed without extra friction.
 */
export function stepPlayerInto(i: PlayerStepInput, out: PlayerStepBuffers): void {
  // Read every input into locals first: `out` may alias i.pos / i.look / i.targetLook / i.velocity, and nothing is written until the end.
  const ipx = i.pos.x;
  const ipz = i.pos.z;
  const ilYaw = i.look.yaw;
  const ilPitch = i.look.pitch;
  if (i.mode === 'inspecting') {
    // Freeze the rendered look where it is (no snap to the target) and hold the target there too,
    // so resuming never produces a catch-up motion.
    out.pos.x = ipx;
    out.pos.z = ipz;
    out.look.yaw = ilYaw;
    out.look.pitch = ilPitch;
    out.targetLook.yaw = ilYaw;
    out.targetLook.pitch = ilPitch;
    out.velocity.x = 0;
    out.velocity.z = 0;
    return;
  }

  const tl = i.targetLook;
  let tYaw = tl === undefined ? ilYaw : tl.yaw;
  let tPitch = tl === undefined ? ilPitch : tl.pitch;
  const snap = i.snap === true;
  const renderedYaw = snap ? tYaw : ilYaw;
  const renderedPitch = snap ? tPitch : ilPitch;
  const iv = i.velocity;
  const startVx = snap || iv === undefined ? 0 : iv.x;
  const startVz = snap || iv === undefined ? 0 : iv.z;

  const dt = clampDt(i.dt);
  const reduced = i.reducedMotion === true;

  const mdx = i.mouseDelta.x;
  const mdy = i.mouseDelta.y;
  const hasMouse = mdx !== 0 || mdy !== 0;
  if (hasMouse) {
    // The mouse delta moves the target look only. The rendered look follows it by damping (MOUSE_LOOK_LAMBDA below).
    // Same arithmetic as applyMouseLook: an axis with a non-finite or oversized delta is ignored.
    const ny = validDelta(mdx) ? tYaw - mdx * MOUSE_SENSITIVITY : tYaw;
    const np = validDelta(mdy) ? tPitch - mdy * MOUSE_SENSITIVITY : tPitch;
    tYaw = wrapYaw(ny);
    tPitch = clampPitch(np);
  }

  const roles = i.keys.roles;
  const yawDir = (roles.has('yawLeft') ? 1 : 0) - (roles.has('yawRight') ? 1 : 0);
  const pitchDir = (roles.has('pitchUp') ? 1 : 0) - (roles.has('pitchDown') ? 1 : 0);
  if (dt > 0 && (roles.has('yawLeft') || roles.has('yawRight') || roles.has('pitchUp') || roles.has('pitchDown'))) {
    // Same arithmetic as applyKeyboardLook.
    const lookStep = ((KEY_LOOK_DEG_PER_SEC * Math.PI) / 180) * clampDt(dt);
    tYaw = wrapYaw(tYaw + yawDir * lookStep);
    tPitch = clampPitch(tPitch + pitchDir * lookStep);
  }

  const lookAlpha = reduced ? 1 : smoothingAlpha(hasMouse ? MOUSE_LOOK_LAMBDA : LOOK_SMOOTHING_LAMBDA, clampLookDt(dt));
  const lYaw = reduced ? tYaw : dampAngle(renderedYaw, tYaw, lookAlpha);
  const lPitch = reduced ? tPitch : dampScalar(renderedPitch, tPitch, lookAlpha);

  // Same arithmetic as inputVector(toMovementInput(keys), look.yaw), without the intermediate objects.
  const fwd = (roles.has('forward') ? 1 : 0) - (roles.has('backward') ? 1 : 0);
  const side = (roles.has('right') ? 1 : 0) - (roles.has('left') ? 1 : 0);
  const moving = roles.has('forward') || roles.has('backward') || roles.has('left') || roles.has('right');
  let dirX = 0;
  let dirZ = 0;
  if (fwd !== 0 || side !== 0) {
    const len = Math.hypot(fwd, side);
    const f = fwd / len;
    const s = side / len;
    const sin = Math.sin(lYaw);
    const cos = Math.cos(lYaw);
    dirX = f * -sin + s * cos;
    dirZ = f * -cos + s * -sin;
  }
  const targetVx = moving ? dirX * WALK_SPEED : 0;
  const targetVz = moving ? dirZ * WALK_SPEED : 0;
  // Braking (no input, or input against the motion) uses the faster rate; speeding up and turning use the slower one.
  const braking = !moving || startVx * targetVx + startVz * targetVz < 0;
  const moveLambda = braking ? MOVE_BRAKE_LAMBDA : MOVE_ACCEL_LAMBDA;
  const moveAlpha = reduced ? 1 : smoothingAlpha(moveLambda, dt);
  let vx = reduced ? targetVx : dampScalar(startVx, targetVx, moveAlpha);
  let vz = reduced ? targetVz : dampScalar(startVz, targetVz, moveAlpha);
  // Coasting to a stop (no input) integrates the exact mean velocity of the exponential decay over the frame, v0 * alpha / (lambda * dt),
  // so the stop distance is WALK_SPEED / MOVE_BRAKE_LAMBDA at every frame rate (the end-of-frame velocity gave 0.062 m at 30 Hz and
  // 0.093 m at 144 Hz). With input held the end-of-frame velocity is integrated as before: it keeps the collision and corner-slide
  // behaviour the stall sweeps verify, and its frame-rate error while walking is under 2% of the distance.
  const coastK = !reduced && !moving && dt > 0 && moveAlpha > 0 ? moveAlpha / (moveLambda * dt) : 0;
  const stepVx = coastK > 0 ? startVx * coastK : vx;
  const stepVz = coastK > 0 ? startVz * coastK : vz;
  // Settle tiny residual velocity so the player comes to a true stop.
  if (!reduced && !moving && Math.hypot(vx, vz) < MOVE_REST_SPEED) {
    vx = 0;
    vz = 0;
  }

  let px = ipx;
  let pz = ipz;
  if (dt > 0 && (vx !== 0 || vz !== 0 || stepVx !== 0 || stepVz !== 0)) {
    let dispX: number;
    let dispZ: number;
    if (reduced) {
      // Same arithmetic as stepMovement(pos, yaw, input, dt): pos + inputVector * WALK_SPEED * clampDt(dt), as a displacement.
      const k = WALK_SPEED * clampDt(dt);
      dispX = ipx + dirX * k - ipx;
      dispZ = ipz + dirZ * k - ipz;
    } else {
      dispX = stepVx * dt;
      dispZ = stepVz * dt;
    }
    DISPLACEMENT.x = dispX;
    DISPLACEMENT.z = dispZ;
    // moveWithCollisionInto reads its input position before writing, so writing straight into out.pos is safe even when it aliases i.pos.
    moveWithCollisionInto(i.pos, DISPLACEMENT, i.radius ?? PLAYER_RADIUS, i.colliders, i.bounds, out.pos);
    px = out.pos.x;
    pz = out.pos.z;
    const dx = px - ipx;
    const dz = pz - ipz;
    if (Math.abs(dispX - dx) > BLOCKED_EPSILON || Math.abs(dispZ - dz) > BLOCKED_EPSILON) {
      // Collision changed the motion. Follow the realised motion instead of zeroing each blocked axis: on a flat
      // face this is the same (the into-wall component is 0, the tangential one is unchanged), but at a box
      // corner the circle slides around it and both axes differ from the intent. Zeroing both there threw away
      // about 65% of the speed every frame, which felt like catching on the corner (arcade-loop-fixes 3.1).
      // No friction is added: 45 degrees into a flat wall keeps exactly the tangential cos 45 of full speed.
      let rx = dx / dt;
      let rz = dz / dt;
      if (Math.abs(rx) < BLOCKED_EPSILON) rx = 0;
      if (Math.abs(rz) < BLOCKED_EPSILON) rz = 0;
      const had = Math.hypot(vx, vz);
      const now = Math.hypot(rx, rz);
      const k = now > had && now > 0 ? had / now : 1;
      vx = rx * k;
      vz = rz * k;
    }
  }

  out.pos.x = px;
  out.pos.z = pz;
  out.look.yaw = lYaw;
  out.look.pitch = lPitch;
  out.targetLook.yaw = tYaw;
  out.targetLook.pitch = tPitch;
  out.velocity.x = vx;
  out.velocity.z = vz;
}

/**
 * Allocating wrapper over `stepPlayerInto`: same inputs, same result shape. The returned objects are fresh.
 * (The position and velocity are copied, so the result never aliases the input.)
 */
export function stepPlayer(i: PlayerStepInput): PlayerStepResult {
  const out: PlayerStepBuffers = { pos: { x: 0, z: 0 }, look: { yaw: 0, pitch: 0 }, targetLook: { yaw: 0, pitch: 0 }, velocity: { x: 0, z: 0 } };
  stepPlayerInto(i, out);
  return out;
}