# Implementation Plan: Gameplay Polish

## Overview

Convert the feature design into a series of prompts for a code-generation LLM that will implement each step with incremental progress. Make sure that each prompt builds on the previous prompts, and ends with wiring things together. There should be no hanging or orphaned code that isn't integrated into a previous step. Focus ONLY on tasks that involve writing, modifying, or testing code.

Order follows the design's dependency ordering: colliders (task 2) land before targeting's occlusion logic (task 3), since targeting references the narrowed partition geometry; the snap-removal (task 1) and the VHS fix (task 4) are independent of each other and of tasks 2-3; the camera/startup changes (task 5) and the material-visibility changes (task 6) are independent of everything else. All test subtasks are required (none are marked optional) per this feature's directive.

## Tasks

- [x] 1. Remove the station/prop interaction snap
  - [x] 1.1 Implement the look-freeze fix and update its existing test
    - Edit `src/world/logic/playerStep.ts`'s `'inspecting'` branch in `stepPlayer` so it returns `look: i.look, targetLook: i.look` (freezing the rendered look) instead of snapping to `startTarget`
    - Update the existing test in `src/world/logic/playerStep.test.ts` ("inspecting freezes immediately with zero velocity and the look on its target") to assert the returned look equals the input `look`, not `targetLook`, and rename it to reflect the new behaviour
    - _Requirements: 1.1, 1.2, 1.3_
  - [x] 1.2 Write property test for interaction never moving the player or changing the rendered look
    - **Property 1: Interaction never moves the player or changes the rendered look**
    - **Validates: Requirements 1.1, 1.2, 1.3**
  - [x] 1.3 Write property test for push-out on close being overlap-only and minimal
    - **Property 2: Push-out on close only resolves an actual overlap, and is minimal**
    - **Validates: Requirements 1.4, 1.5**

- [x] 2. Tighten the arcade-partition pillar collider for a smoother desk-console-arcade route
  - [x] 2.1 Narrow the pillar collider and update its dependent tests
    - In `src/world/layout/roomLayout.ts`, narrow the `WALLS` pillar entry from `box(5, 5.3, -0.25, 0.25)` to `box(5, 5.3, -0.15, 0.15)` (east wall pillar between the two arcade doors)
    - Update any test in `src/world/layout/roomLayout.test.ts` or `src/world/layout/navigation.test.ts` that asserts the pillar's old half-width literal to the new `0.15` value
    - Extend `src/world/layout/navigation.test.ts`'s clearance checks to confirm the pillar's new margin is at least `2 * PLAYER_RADIUS + 0.2` from the nearest point on the sampled desk-to-console-to-arcade path
    - _Requirements: 2.1, 2.3_
  - [x] 2.2 Write unit test confirming the desk, armchair, and console colliders still contain their visible mesh footprints
    - Reuse the existing `modelDetail.test.ts` "sits inside the ... footprint" pattern for `reception-desk`, `abandoned-chair`, and `crt-vhs`
    - _Requirements: 2.2_
  - [x] 2.3 Write unit test confirming every pickup and Interactable_Prop anchor stays outside every Collider footprint and every pickup remains reachable/targetable
    - Extend the existing `pickupPlacement.test.ts`/`navigation.test.ts`/`targeting.test.ts` coverage with the narrowed pillar in place
    - _Requirements: 2.4, 2.5_

- [x] 3. Add line-of-sight occlusion and tighten the aiming cone in targeting
  - [x] 3.1 Implement the partition occluder and the tightened collectible constants
    - In `src/world/layout/roomLayout.ts`, add the exported `ARCADE_PARTITION_OCCLUDER: Aabb` constant and the exported `TARGETING_OCCLUDERS: readonly Aabb[]` array (COLLIDERS plus the occluder), per the design
    - In `src/world/controller/usePlayerRig.ts`, change the `selectInteractionTargetAll` call site to pass `TARGETING_OCCLUDERS` instead of `COLLIDERS`
    - In `src/world/logic/targeting.ts`, tighten `COLLECTIBLE_RANGE_M` to `INTERACTION_RANGE` (2.0) and `COLLECTIBLE_CONE_DEG` to `INTERACTION_CONE_DEG` (35)
    - Update `src/world/logic/targeting.test.ts`'s "collectible detection for F" describe block (the constant-value assertions and the `74`/`76` degree boundary tests) to the new 2.0 m / 35° values and boundary angles
    - _Requirements: 3.1, 3.2, 3.3, 3.4_
  - [x] 3.2 Write property test for partition occlusion
    - **Property 3: Line-of-sight occlusion excludes any target behind the arcade partition**
    - **Validates: Requirements 3.1, 3.2**
  - [x] 3.3 Write property test for the tightened Collectible range/cone ceiling
    - **Property 4: Collectible aiming never exceeds the Station range or cone**
    - **Validates: Requirements 3.3, 3.4**
  - [x] 3.4 Write property test re-verifying desk lamps are never stolen by a farther Collectible
    - **Property 5: A strictly nearer desk lamp always wins over a Collectible**
    - **Validates: Requirements 3.5**
  - [x] 3.5 Write unit test re-verifying the VHS Station is targetable from both the CRT and VCR aim points, and that the turntable, both desk lamps, every pickup, and every arcade Station remain targetable from at least one in-range pose
    - Re-run the existing `InteractionPrompt.test.ts` "Property 14" scenario and the existing per-prop reachable-pose assertions in `targeting.test.ts`/`roomLayout.test.ts` against the updated constants and occluder
    - _Requirements: 3.6, 3.7, 3.8_

- [x] 4. Fix VHS Space-to-capture after Replay or scrubbing
  - [x] 4.1 Implement the widened constants, the corrected capture guard, and the auto-resume effect
    - In `src/memories/captureState.ts`, widen `CAPTURE_LEAD` from 1 to 1.5 and `CAPTURE_TAIL` from 2.5 to 3.5
    - In `src/memories/VhsPlayer.tsx`, change `capturePhoto`'s guard from `photoTakenRef.current` to `photoTaken` (the state), keeping `photoTakenRef.current = true` as the synchronous same-tick double-fire guard only
    - In `src/memories/VhsPlayer.tsx`, add the new `useEffect` that dispatches `{ type: 'PLAY' }` on the rising edge of `captureReady` while `state.mode === 'paused'`, per the design
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.6, 4.7_
  - [x] 4.2 Write property test for capture succeeding on every open-window frame regardless of play state
    - **Property 6: Capturing is possible on every frame the window is open, regardless of play state**
    - **Validates: Requirements 4.1, 4.2, 4.5, 4.6**
  - [x] 4.3 Write property test for Space never toggling playback in-window and always toggling it out-of-window
    - **Property 7: Space never toggles playback while the window is open, and always toggles it while closed**
    - **Validates: Requirements 4.2, 4.4**
  - [x] 4.4 Write unit test for Space capturing immediately after a Replay action and immediately after a timeline scrub into the window, both while playing and while paused, with auto-resume verified for the paused-scrub case
    - _Requirements: 4.3, 4.7_

- [x] 5. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 6. Smooth the initial camera and startup overlay
  - [x] 6.1 Collapse the controls hint by default
    - In `src/world/overlay/ControlsHint.tsx`, change the initial `useState(true)` to `useState(false)` so the hint starts collapsed
    - _Requirements: 5.3, 5.4_
  - [x] 6.2 Write unit test for the `WorldCanvas` `dpr` prop value
    - Assert the rendered `Canvas` receives `dpr={[1, 1.5]}`
    - _Requirements: 5.1_
  - [x] 6.3 Write property test for mouse-look causing no React re-render while active
    - **Property 8: Mouse-look movement never triggers a React re-render while active**
    - **Validates: Requirements 5.2**
  - [x] 6.4 Write unit test for `ControlsHint`'s initial collapsed state and its keyboard-operable toggle
    - Assert the body is hidden on first render, the toggle is a real `<button>`, and clicking/activating it reveals the unmodified `controlsLines` text
    - _Requirements: 5.3, 5.4_

- [x] 7. Raise tape and token visibility with material-only changes
  - [x] 7.1 Implement the raised intensities, widened pulses, and reduced-motion guards
    - In `src/world/scene/sharedResources.ts`, raise `tapeGlowMaya`/`tapeGlowLeo`/`tapeGlowSam` opacity from 0.92 to 0.98
    - In `src/world/scene/Props.tsx`, raise `ArcadeToken`'s `emissiveIntensity` from 0.2 to 0.45 and widen its pulse amplitude from 0.035 to 0.05; widen `PhysicalTape`'s pulse amplitude from 0.025 to 0.04
    - In `src/world/scene/Props.tsx`, add a `useReducedMotion()` read to `PhysicalTape` and `ArcadeToken`, each skipping its pulse/rotation animation and holding a static highlight when reduced motion is on, matching the existing `ForJBox`/`RecordPlayer` pattern
    - _Requirements: 6.1, 6.2, 6.3, 6.4_
  - [x] 7.2 Write unit test for the raised emissive intensity/opacity thresholds
    - Assert `materials.tapeGlowMaya/Leo/Sam.opacity` and the `ArcadeToken` material's `emissiveIntensity` exceed their pre-feature values
    - _Requirements: 6.1_
  - [x] 7.3 Write unit test for the reduced-motion static highlight
    - Assert `PhysicalTape` and `ArcadeToken` hold a non-pulsing scale/rotation and keep the raised base intensity when `useReducedMotion()` reports true
    - _Requirements: 6.2, 6.3_
  - [x] 7.4 Write unit test (regression) confirming the scene budgets are unchanged
    - Assert `sceneDetailReport().totalTriangles`, `totalDrawCalls`, `M3_LIGHT_COUNT`, `report.textureCount`, and `report.textureMemoryBytes` match their pre-feature values, and that `pickupPlacement.test.ts`/`pickupRender.test.ts` still pass unmodified
    - _Requirements: 6.4, 6.5_

- [x] 8. Final checkpoint - Ensure all tests pass
  - Run `npm run typecheck`, `npm test`, and `npm run build`; ensure all three exit cleanly with zero errors and no CSS-syntax warning, and ask the user if questions arise.
  - _Requirements: 7.1, 7.2, 7.3_

## Notes

- Every test subtask above is required (none are marked optional with `*`), per this feature's directive.
- Tasks 1, 2, 3, 4, 6, and 7 touch disjoint files except where noted (`usePlayerRig.ts` is touched only by task 3.1; `roomLayout.ts` is touched by both task 2.1 and task 3.1 but at different, non-overlapping literals/exports, so they are scheduled in separate waves to avoid merge conflicts).
- No task in this plan modifies `package.json`, `package-lock.json`, `vite.config.ts`, or any file under `src/core/`.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "6.1", "7.1"] },
    { "id": 1, "tasks": ["1.2", "1.3", "6.2", "6.3", "6.4", "7.2", "7.3", "7.4"] },
    { "id": 2, "tasks": ["2.1"] },
    { "id": 3, "tasks": ["2.2", "2.3"] },
    { "id": 4, "tasks": ["3.1"] },
    { "id": 5, "tasks": ["3.2", "3.3", "3.4", "3.5"] },
    { "id": 6, "tasks": ["4.1"] },
    { "id": 7, "tasks": ["4.2", "4.3", "4.4"] },
    { "id": 8, "tasks": ["5"] },
    { "id": 9, "tasks": ["8"] }
  ]
}
```
