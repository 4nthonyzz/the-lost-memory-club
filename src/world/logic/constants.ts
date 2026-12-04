// Pure module: no imports from React, three.js or the DOM.
//
// All values below are INITIAL values, approved for the first implementation
// and to be validated in testing. They may change after testing.

/** Walking speed in world units per second (2.5 * 1.15 = 2.875, rounded to 2.88). */
export const WALK_SPEED = 2.88;
/** Radius of the Player's circular footprint, in world units. Narrowed from 0.35 m to 0.28 m (task 36.1) and then to 0.21 m
 * (movement-feel-attract 1.1), so the player (diameter 0.42 m) fits the 0.5 m notch between the door jambs and the pillar, and the
 * 0.45-0.56 m gaps beside furniture, instead of catching on the jamb corners. Every Collider stays solid. */
export const PLAYER_RADIUS = 0.21;
/** Camera vertical field of view, in degrees (WorldCanvas). Unchanged. */
export const CAMERA_FOV_DEG = 70;
/**
 * Camera near plane, in metres (WorldCanvas). Lowered from 0.1 m to 0.06 m with the 0.21 m player radius: the farthest corner of the
 * near-plane rectangle is near * sqrt(1 + (tan(fov/2) * aspect)^2 + tan(fov/2)^2) from the eye, which for a 32:9 window is 0.06 * 2.77 = 0.17 m,
 * under the 0.21 m a player can stand from any wall or furniture face. At 0.1 m the same corner would sit at 0.28 m and clip a wall.
 */
export const CAMERA_NEAR = 0.06;
/** Maximum Player-to-Station distance for targeting, in world units. */
export const INTERACTION_RANGE = 2.0;
/**
 * Maximum angle (half-angle) between camera forward and the direction to a target, in degrees. Tightened from 35 to 20
 * (gameplay-polish 3.4) so peripheral props only prompt when the crosshair is near them. Also the cap for collectibles.
 */
export const INTERACTION_CONE_DEG = 20;
/** Camera pitch is clamped to +/- this many degrees. */
export const PITCH_LIMIT_DEG = 80;
/** Keyboard look angular speed, degrees per second. */
export const KEY_LOOK_DEG_PER_SEC = 90;
/** Mouse look sensitivity, radians per pixel. */
export const MOUSE_SENSITIVITY = 0.0022;
/** Mouse deltas with a magnitude above this many pixels are ignored. */
export const MOUSE_DELTA_MAX = 500;
/** Per-event cap on raw movementX/movementY, in pixels. Absorbs device reconnect and wake spikes. */
export const MAX_LOOK_DELTA_PX = 120;
/** Maximum frame time used for movement, in seconds. */
export const DT_MAX = 0.1;
/**
 * Largest frame time (s) fed to the CAMERA LOOK smoothing alpha: mouse-look damping at MOUSE_LOOK_LAMBDA and
 * keyboard-look damping at LOOK_SMOOTHING_LAMBDA. With DT_MAX = 0.1 a 100 ms hitch gave alpha = 1 - exp(-6) = 0.9975 at lambda 60,
 * which snapped the rendered look onto the target in one frame. At 0.05 the same frame gives 1 - exp(-3) = 0.950 at lambda 60 and
 * 1 - exp(-2.1) = 0.878 at lambda 42, so the last 5% to 12% of the gap closes on the next frame instead of jumping.
 *
 * Scope: the look interpolation only. The user asked for 0.05 on the camera interpolation while preserving exact movement speed,
 * so DT_MAX stays 0.1 for walking, collision substeps, the keyboard look angular rate (KEY_LOOK_DEG_PER_SEC * clampDt) and the
 * movement smoothing alpha. Walk speed, turn rate and collision behaviour are therefore unchanged.
 *
 * Trade-off: for frame times in (0.05, 0.1] the look decay is no longer exactly frame-rate independent (it lags real time).
 * The exact (1e-9) frame-rate independence of the look damping holds for dt up to 0.05, which covers 30, 60 and 144 fps.
 */
export const LOOK_DT_MAX = 0.05;
/** Maximum distance per collision substep, in world units. */
export const MAX_STEP = 0.1;
/** Constant camera eye height above the floor, in world units. */
export const EYE_HEIGHT = 1.6;
/** Look smoothing rate (1/s) for the exponential approach of the rendered look to the target (used on frames without a mouse delta; frames with a mouse delta use MOUSE_LOOK_LAMBDA). Initial value, validated in testing. */
export const LOOK_SMOOTHING_LAMBDA = 42;
/**
 * Damping rate (1/s) of the rendered look toward the target look on frames where a nonzero mouse delta arrived.
 * 90% of a gap settles in ln(10) / 60, about 38 ms. Allowed range 46 to 92 (arcade-input-and-frame-pacing R6).
 */
export const MOUSE_LOOK_LAMBDA = 60;
/**
 * Movement feel (movement-feel-attract 4.1; replaces the single MOVE_SMOOTHING_LAMBDA = 28). The velocity approaches the target velocity
 * exponentially, v' = target + (v - target) * exp(-lambda * dt), which is exact for any dt. There are TWO rates: one to speed up and a
 * faster one to brake. For a first-order lag, time to 90% is ln(10) / lambda and the stop distance from full speed is WALK_SPEED / lambda.
 *
 * Measured with `stepPlayer` at 30 / 60 / 144 Hz (src/world/logic/movementFeel.test.ts checks the bounds):
 *
 * | value                            | old (one rate 28, rest 1e-4)      | new (accel 23, brake 30, rest 0.01) |
 * |----------------------------------|-----------------------------------|-------------------------------------|
 * | WALK_SPEED                       | 2.88 m/s                          | 2.88 m/s (unchanged)                |
 * | time to 90% of full speed        | 0.086 / 0.083 / 0.082 s           | 0.100 / 0.100 / 0.100 s             |
 * | time to 99% of full speed        | 0.165 s                           | 0.200 s                             |
 * | stop: time to under 5% speed     | 0.110 / 0.108 / 0.107 s           | 0.100 s                             |
 * | stop: time to exactly 0          | 0.400 / 0.383 / 0.368 s           | 0.200 / 0.200 / 0.194 s             |
 * | stop distance from full speed    | 0.062 / 0.081 / 0.093 m (33% gap) | 0.096 / 0.096 / 0.096 m (<0.2% gap) |
 * | reversal: velocity crosses zero  | 0.033 / 0.033 / 0.028 s           | 0.033 / 0.033 / 0.028 s             |
 * | reversal: 90% the other way      | 0.133 / 0.117 / 0.111 s           | 0.133 / 0.133 / 0.125 s             |
 * | diagonal speed                   | 2.88 m/s (normalized)             | 2.88 m/s (unchanged)                |
 * | 45 degree wall slide             | 0.707 of full speed               | 0.707 of full speed (unchanged)     |
 *
 * Why not slower acceleration (the 0.12 s first proposed): accel 20 (0.115 s to 90%) failed the stall sweeps in exploration.test.ts and
 * routeSmoothness.test.ts. Sliding round a box corner, collision removes part of the velocity every frame and the ramp rebuilds it, so a
 * slower ramp holds the player at a lower speed on corners, which feels like sticking. 23 is the slowest rate that keeps every sweep clean
 * (22 left one near-head-on couch corner at 0.349 of the expected speed, against the 0.35 stall threshold).
 *
 * The old stop distance depended on the frame rate because the position was integrated with the end-of-frame velocity. While coasting
 * (no input) the rig now integrates the exact mean velocity of the decay over the frame (see `playerStep.ts`).
 */
/** Rate (1/s) at which the velocity approaches the target while accelerating or turning: 90% of full speed after ln(10) / 23 = 0.100 s. */
export const MOVE_ACCEL_LAMBDA = 23;
/** Rate (1/s) at which the velocity approaches the target while braking (no input, or input opposing the motion): stop distance WALK_SPEED / 30 = 0.096 m. */
export const MOVE_BRAKE_LAMBDA = 30;
/** Below this speed (m/s, 0.35% of WALK_SPEED) with no input held, the velocity is set to exactly 0. */
export const MOVE_REST_SPEED = 0.01;
