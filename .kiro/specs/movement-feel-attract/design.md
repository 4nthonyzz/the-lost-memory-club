# Design Document

## Overview

Four independent changes, applied in order: collision fit, camera-free hand animation, attract-screen menu, movement tuning with memoized overlays. Exact code details are unknown here and are marked "verify in code during task N". Language: TypeScript.

## Architecture

- `src/world/`: `logic/constants.ts`, `logic/collision.ts`, `logic/playerStep.ts`, `controller/usePlayerRig.ts`, `scene/FirstPersonHand.tsx`, `scene/WorldScene.tsx`, `overlay/*`.
- `src/ui/`: `CabinetMenu.tsx`, `CabinetEmblem.tsx`, `ui.css`, `flowStrings.ts`.
- No new cross-module imports. `App.tsx` and `core/contracts.ts` stay unchanged. No new meshes, lights or textures.

## Components and Interfaces

### 1. Colliders and radius (task 1.1)

- Set `PLAYER_RADIUS = 0.21` and update tests that hard-code 0.28 (find with grep).
- Compare each collider with its mesh footprint. Crate colliders are set equal to the mesh footprint. Furniture colliders (reception-desk, abandoned-chair, crt-vhs, couch, crt-stack, speaker, shelves, cabinets) are shrunk only when larger than the mesh, never below it. Verify in code during task 1.1 where mesh sizes are defined (likely `scene/` layout data).
- Write a clearance sweep test: a grid of start points and eight directions run through `stepPlayer` frame by frame. A stall is a position where input moves the player less than a small fraction of the expected step for several consecutive frames, with no visible geometry ahead. The test lists stalls and expects none. Include the doorway and the 8 known stalls near x≈4.70.
- Fix stalls in `collision.ts` (for example corner slide resolution and jamb handling) without letting the player enter visible geometry. Verify in code during task 1.1.
- Camera near plane check: with radius 0.21, assert the camera near distance is smaller than the player's clearance to any collider (`PLAYER_RADIUS` greater than camera near plus margin). Verify the near value in code during task 1.1.

### 2. Camera-free hand animation (task 2.1)

- In `FirstPersonHand.tsx` and `usePlayerRig.ts`, remove writes to `camera.position`, `camera.rotation`, `camera.quaternion` and `camera.lookAt` made for pickup, tape, coin and inspect, including the 0.09 m coin dolly.
- Express the same motion as offsets and rotations of `groupRef` in camera space. Verify in code during task 2.1 how the hand is parented (to the camera or to the scene) and adjust.
- The rig keeps its single per-frame camera placement from the player pose.
- Test: render or drive the hand with a fake camera object whose position, rotation and quaternion are tracked for writes (a Proxy or spies). Run all four animations and assert zero writes. Also add a source guard test that greps the two files for the forbidden camera mutations.

### 3. Attract-screen CabinetMenu (task 3.1)

- `CabinetEmblem.tsx` renders an inline SVG per cabinet:
  - SNAKE.EXE: green grid pattern, a pixel snake built from `rect` segments moved with a CSS keyframe along a path, a red apple with a pulse keyframe, and a pixel banner.
  - LAST EXIT: concentric radar rings with a pulse keyframe and a sweep.
  - DEAD FREQUENCY: a sine `path` whose `d` or offset animates with CSS.
- Prefer CSS keyframes only. If a rAF loop is needed, it is a single loop, cancelled in the effect cleanup and not started under Reduced_Motion. No `setInterval`.
- Reduced_Motion comes from the existing reducedDistortion prop or setting plus `window.matchMedia('(prefers-reduced-motion: reduce)')`. Verify in code during task 3.1 how reducedDistortion reaches the menu. CSS uses a `[data-reduced]` attribute and a `@media (prefers-reduced-motion: reduce)` block that sets `animation: none`.
- `flowStrings.ts` gains EN/ES `hiScore` label (`HI-SCORE`, `PUNTUACIÓN MÁX.`) and score entries: MAYA 9990, LEO 7450, SAM 8200. A code comment states these are fictional attract-mode scores, not player data.
- Keycap indicators: a local `useState` set of pressed keys updated by the existing key handler (keydown adds, keyup removes). CSS `:hover` and `:focus-visible` light them up. START/RETRY/EXIT get a glow `box-shadow` and an `:active` style.
- Existing handlers for Up/Down, W/S, Enter, Space, Esc, the Tab trap and the double-activation guard stay untouched. Write CSS with valid syntax so there are no `[css-syntax-error]` warnings.

### 4. Movement feel and memoization (task 4.1)

- Read current speed, acceleration and friction in `constants.ts` and `playerStep.ts` during task 4.1 and record the old values in a comment table.
- Target: time to full speed about 0.12 s, stopping distance about 0.15 m or less, speed near the current value or slightly higher. Pick numbers consistent with the existing model, then record the new values, time to full speed and stopping distance in code comments and in the Notes section below.
- Wall sticking: ensure velocity is projected onto the wall tangent after collision so the player slides. Verify in code during task 4.1.
- `React.memo` on `InteractionPrompt` and `WorldOverlay`. In `WorldScene.tsx`, wrap callbacks in `useCallback` and objects in `useMemo`, and set overlay state only when the target id changes.

## Data Models

No new persistent state and no contract changes. New constants are numeric exports in `constants.ts`. Attract data is a static `const` in `flowStrings.ts`.

## Error Handling

- If `matchMedia` is unavailable, the menu treats motion as allowed unless reducedDistortion is set.
- If a collider fit cannot be proven against the mesh, the task keeps the existing collider and reports the case.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system. Properties bridge human-readable specifications and machine-verifiable guarantees.*

### Property 1: Colliders stay solid

For any reachable start position and any input direction, running `stepPlayer` for any number of frames leaves the player outside every Collider expanded by Player_Radius minus a small epsilon.

**Validates: Requirements 1.2, 1.4, 1.8**

### Property 2: No stalls in free space

For any grid start position in the main room or arcade room and any of eight input directions, WHEN the next position is free of geometry, `stepPlayer` advances the player by at least the minimum progress threshold per frame.

**Validates: Requirements 1.5, 1.6, 1.7**

### Property 3: Hand animation never writes the camera

For any hand animation kind (pickup, tape, coin, inspect) and any progress value from 0 to 1, driving `FirstPersonHand` leaves camera position, rotation and quaternion unchanged.

**Validates: Requirements 2.1, 2.2**

### Property 4: Menu input keeps flow semantics

For any sequence of the supported keys (Up, Down, W, S, Enter, Space, Esc), the menu selection stays within the available options and a single activation emits one action.

**Validates: Requirements 3.12**

### Property 5: Movement stops and starts within bounds

For any input direction held from rest, speed reaches full speed within the documented time. For any released input at full speed, the stopping distance does not exceed the documented value.

**Validates: Requirements 4.1**

## Testing Strategy

- Property tests with `fast-check` if already installed (verify in the repository during task 1.1; no package changes are allowed). Otherwise use deterministic seeded loops with at least 100 samples for Properties 1 to 5. Tag format: **Feature: movement-feel-attract, Property N**.
- Unit tests: 0.21 radius constant, crate and furniture fit, doorway pass, the 8 jamb positions, hand source guard, menu render for each cabinet in EN and ES, Reduced_Motion static state, keycap lighting, no `setInterval` in menu sources, memoization (render counts unchanged when the target is unchanged), import boundary (`src/world/boundary.test.ts`).
- Final gate: `npm run typecheck`, `npm test`, `npm run build`, with Budgets unchanged.

## Notes

### Task 4.1 measured movement values

Measured with `stepPlayer` simulations at 30 / 60 / 144 Hz. These replace the estimated targets above (about 0.12 s to full speed, about 0.15 m stop). The bounds are checked in `src/world/logic/movementFeel.test.ts`.

| Value | Old: one rate `MOVE_SMOOTHING_LAMBDA` 28, rest threshold 1e-4 m/s | New: `MOVE_ACCEL_LAMBDA` 23, `MOVE_BRAKE_LAMBDA` 30, `MOVE_REST_SPEED` 0.01 m/s |
|---|---|---|
| `WALK_SPEED` | 2.88 m/s | 2.88 m/s (unchanged) |
| Time to 90% of full speed | 0.086 / 0.083 / 0.082 s | 0.100 s at every rate |
| Time to 99% of full speed | 0.165 s | 0.200 s |
| Stop: time to under 5% speed | 0.110 / 0.108 / 0.107 s | 0.100 s |
| Stop: time to exactly 0 | 0.400 / 0.383 / 0.368 s | 0.200 / 0.200 / 0.194 s |
| Stop distance from full speed | 0.062 / 0.081 / 0.093 m (33% spread) | 0.096 m at every rate (under 0.2% spread) |
| Reversal: velocity crosses zero | 0.033 / 0.033 / 0.028 s | 0.033 / 0.033 / 0.028 s |
| Reversal: 90% the other way | 0.133 / 0.117 / 0.111 s | 0.133 / 0.133 / 0.125 s |
| Diagonal speed | 2.88 m/s (normalized) | 2.88 m/s |
| 45 degree wall slide | 0.707 of full speed | 0.707 of full speed |

- Integration: while coasting (no input) the position uses the exact mean velocity of the decay over the frame, which removed the frame-rate dependence of the stop distance. With input held the end-of-frame velocity is integrated as before.
- Wall sliding: the velocity-after-collision rule from arcade-loop-fixes 3.1 (follow the realised motion, capped at the pre-collision speed) already keeps the tangential component with no extra loss, so it is unchanged.
- Acceleration was not slowed to 0.12 s: accel 20 (0.115 s to 90%) failed the stall sweeps in `exploration.test.ts` and `routeSmoothness.test.ts`, because a slower ramp rebuilds less of the speed collision removes at box corners each frame. 23 is the slowest rate that keeps every sweep clean; 22 left one near-head-on couch corner at 0.349 of the expected speed against the 0.35 stall threshold.
- Overlays: `InteractionPrompt` and `WorldOverlay` are wrapped in `React.memo`. `WorldOverlay`'s default `hudStrings` and `notebookLines` are module constants instead of per-render objects. App memoizes `cabinetStatusLines`, `notebookLines` and the world `hudStrings`, which it rebuilt on every render.
