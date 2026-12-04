# Requirements Document

## Introduction

World frame pacing polish is a small, `src/world/`-only change that makes three frame-pacing properties of the 3D world explicit and testable: the render resolution cap, the camera look interpolation on long frames, and the absence of redundant per-frame work in `useFrame` callbacks. It changes no gameplay rule, puzzle timing, tape duration, audio or UI flow. Walking speed, keyboard look turn rate, movement smoothing and collision behaviour stay exactly as they are.

Status of the audit (verified against the code, not assumed): `WorldCanvas.tsx` already passes `dpr={[1, 1.5]}`, `shadows={false}` and `powerPreference: 'high-performance'`; no `new Vector3/Euler/Quaternion/Color` exists inside any `useFrame` body (enforced by `src/world/frameCallbackAllocation.test.ts`); frame time is clamped by `clampDt` with `DT_MAX = 0.1`.

## Glossary

- **World**: the `src/world/` module (scene, controller, logic, overlay).
- **WorldCanvas**: the React Three Fiber `<Canvas>` wrapper in `src/world/scene/WorldCanvas.tsx`.
- **Pixel_Ratio_Cap**: the constant `MAX_DEVICE_PIXEL_RATIO`, the upper bound of the `dpr` range passed to the WorldCanvas.
- **Player_Step**: the pure function `stepPlayerInto` in `src/world/logic/playerStep.ts` that advances position, velocity, rendered look and target look by one frame.
- **Rendered_Look**: the camera yaw and pitch actually shown, damped toward the Target_Look.
- **Target_Look**: the yaw and pitch after mouse and keyboard input, before damping.
- **Look_Alpha**: the exponential smoothing factor `1 - exp(-lambda * dt)` used to damp the Rendered_Look, with lambda `MOUSE_LOOK_LAMBDA` (60) on frames with a mouse delta and `LOOK_SMOOTHING_LAMBDA` (42) otherwise.
- **Look_Dt_Max**: the constant `LOOK_DT_MAX = 0.05` seconds, the largest frame time fed to the Look_Alpha.
- **Dt_Max**: the existing constant `DT_MAX = 0.1` seconds, the largest frame time used for walking, collision substeps, keyboard look angular rate and movement smoothing.
- **Frame_Callback**: a function passed to `useFrame` in `src/world/`.
- **Redundant_Write**: a per-frame assignment to a light, material or object property whose new value equals the value it already holds.
- **Reduced_Motion**: the state in which the reduced-distortion option or the OS reduced-motion preference is active (`reducedMotion` input of Player_Step, `useReducedMotion` in scene components).
- **Render_Budgets**: at most 20,000 triangles, 425 draw calls, 4 lights, 33 textures and 8 MiB of texture memory (currently 19,878 / 415 / 4 / 33 / 8,208,061 B), enforced by `src/world/boundary.test.ts` and the scene budget tests.

## Requirements

### Requirement 1: Explicit pixel ratio cap

**User Story:** As a developer, I want the render resolution cap defined as one documented constant, so that the cap is testable and cannot drift silently.

#### Acceptance Criteria

1. THE World SHALL define Pixel_Ratio_Cap as a documented exported constant with the value 1.5.
2. THE WorldCanvas SHALL pass `[1, MAX_DEVICE_PIXEL_RATIO]` as the `dpr` prop of its `<Canvas>`.
3. THE WorldCanvas SHALL pass `false` as the `shadows` prop of its `<Canvas>`.
4. THE World SHALL contain exactly one `<Canvas>` element that sets a `dpr` prop.
5. THE WorldCanvas SHALL render with the same `dpr`, `shadows` and `gl` values as before this change.

### Requirement 2: Bounded camera look interpolation

**User Story:** As a player, I want a long frame to be unable to snap the camera look to its target in one step, so that a hitch does not produce a visible jump of the view.

#### Acceptance Criteria

1. THE World SHALL define Look_Dt_Max as a documented exported constant with the value 0.05.
2. THE Look_Dt_Max documentation SHALL state that the 0.05 s limit applies to the camera look interpolation only and that exact movement speed is preserved by keeping Dt_Max at 0.1 s for all other uses.
3. WHEN Player_Step computes the Look_Alpha, THE Player_Step SHALL use the frame time clamped to Look_Dt_Max.
4. WHEN the frame time is greater than 0.05 s and not greater than 0.1 s, THE Player_Step SHALL compute the same Look_Alpha as for a frame time of 0.05 s, for both the mouse lambda and the keyboard lambda.
5. WHILE the frame time is not greater than 0.05 s, THE Player_Step SHALL compute the Rendered_Look decay within 1e-9 of the closed form `gap * exp(-lambda * elapsed)` at 30, 60 and 144 frames per second.
6. WHEN the frame time is greater than 0.05 s and not greater than 0.1 s and a movement key is held, THE Player_Step SHALL advance the position and velocity with the same walking displacement, collision substeps and movement smoothing as before this change.
7. WHEN a keyboard look key is held, THE Player_Step SHALL advance the Target_Look by `KEY_LOOK_DEG_PER_SEC` multiplied by the frame time clamped to Dt_Max.
8. WHILE Reduced_Motion is active, THE Player_Step SHALL return a Rendered_Look equal to the Target_Look and the same position and velocity as before this change.
9. WHEN the snap flag is set, THE Player_Step SHALL return a Rendered_Look equal to the Target_Look and a zero starting velocity.
10. WHILE the interaction mode is `inspecting`, THE Player_Step SHALL leave position and Rendered_Look unchanged and set velocity to zero.
11. IF the frame time is not finite or is not greater than zero, THEN THE Player_Step SHALL compute a Look_Alpha of zero.

### Requirement 3: No redundant per-frame work

**User Story:** As a player on modest hardware, I want the world to skip per-frame work whose result does not change, so that frame time is spent only where something moves.

#### Acceptance Criteria

1. THE Frame_Callbacks in `src/world/` SHALL call no React state setter.
2. WHEN a Frame_Callback would assign a value equal to the value the target property already holds and the guard is behaviour-identical, THE Frame_Callback SHALL skip the assignment.
3. THE World SHALL leave a Frame_Callback unchanged where the audit finds no Redundant_Write.
4. THE design document SHALL record, for each audited Frame_Callback in Effects, MemoryShiftDriver, Props, FriendFigures, FirstPersonHand and EndingCinematic, whether a Redundant_Write was found and what changed.
5. WHEN a Redundant_Write guard is added, THE World SHALL produce the same light intensity, material colour, material opacity and emissive intensity values as before this change for every frame time and Reduced_Motion setting.

### Requirement 4: Scope and verification

**User Story:** As a maintainer, I want the change confined and verified, so that no budget, boundary or other module is affected.

#### Acceptance Criteria

1. THE change SHALL modify only files under `src/world/` and `.kiro/specs/world-frame-pacing-polish/`.
2. THE World SHALL keep the Render_Budgets and pass `src/world/boundary.test.ts` after the change.
3. THE World SHALL keep `DT_MAX` at 0.1, `MOUSE_LOOK_LAMBDA` at 60, `LOOK_SMOOTHING_LAMBDA` at 42, `KEY_LOOK_DEG_PER_SEC` at 90 and `WALK_SPEED` at 2.88.
4. WHEN `src/world/` loads a model, texture, audio or video file, THE World SHALL resolve the path relative to the document or through `import.meta.env.BASE_URL`.
5. WHEN the verification task finishes, THE typecheck, the `src/world` test run and a production build with base `/the-lost-memory-club/` SHALL complete without errors.
