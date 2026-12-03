# Implementation Plan: Arcade Input and Frame Pacing

## Overview

The plan is strictly sequential. Pure helpers come first, and each feature's tests sit next to its implementation. All code is TypeScript.

Order of work: `navKeys` helper, then Snake, Unknown Opponent and Dead Frequency input, then mouse-look smoothing, then allocation-free player stepping, then `useFrame` audits, then station pause tests, then `App.tsx`/`WorldScene` memoization, then budget re-verification and final verification.

Decisions applied from the design:

- Property tests are hand-rolled seeded loops (at least 100 iterations, logged seed, `mulberry32`-style PRNG as in `interactionStability.test.ts`). No `fast-check`. `package.json` and `package-lock.json` stay untouched.
- Each property test carries the comment `// Feature: arcade-input-and-frame-pacing, Property N: <title>`.
- Property tests are marked optional with `*`. All unit tests are required.
- No edits to `src/core/contracts.ts`, `src/core/gameReducer.ts`, `package.json`, `package-lock.json`, `vite.config.ts` or `src/ui/`.
- `src/arcade/boundary.test.ts`, `src/world/boundary.test.ts` and `src/memories/sceneScope.test.ts` must keep passing after every task.
- All code, comments, test names and UI text are in English (Spanish only where the requirements call for ES strings).

## Tasks

- [x] 1. Add the shared `navKeys` helper
  - [x] 1.1 Create `src/arcade/shared/navKeys.ts`
    - Export `NavDirection`, `NavKeyEventLike` and `navDirectionFor(event)`.
    - Use two frozen lookup tables: `code` first (KeyW/ArrowUp to up, KeyA/ArrowLeft to left, KeyS/ArrowDown to down, KeyD/ArrowRight to right), then lower-cased `key` (`w`, `a`, `s`, `d`) only when `code` is not a Nav_Key.
    - Return `none` before any lookup when Ctrl, Alt or Meta is set, and for any miss or malformed event.
    - No DOM, timer, storage or global access. No import from `src/world/` or `src/memories/`.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6_

  - [ ]* 1.2 Write property test for WASD and Arrow equivalence
    - **Property 1: WASD and Arrow equivalence (Arcade_Input_Normalizer)**
    - **Validates: Requirements 1.1, 1.7**

  - [ ]* 1.3 Write property test for the `event.key` fallback rule
    - **Property 2: event.key fallback only when code is not a Nav_Key**
    - **Validates: Requirements 1.2, 1.1**

  - [ ]* 1.4 Write property test for modifier handling
    - **Property 3: Ctrl/Alt/Meta forces none**
    - **Validates: Requirements 1.4**

  - [x] 1.5 Write unit tests in `src/arcade/shared/navKeys.test.ts`
    - Cover each of the eight codes, `key` fallback in both letter cases (AZERTY-style mismatched `code`/`key`), unrelated keys returning `none`, and each modifier returning `none`.
    - Add a source-text assertion that `navKeys.ts` has no import from `world` or `memories` and no `document.`, `window.`, `localStorage`, `setTimeout` or `setInterval` tokens.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 5.5, 5.6_

- [x] 2. SNAKE.EXE WASD input and hints
  - [x] 2.1 Bind WASD in Snake
    - Add KeyW/KeyA/KeyS/KeyD to `SNAKE_KEY_BINDINGS` in `src/arcade/games/snake/snakeSession.ts`. They must map to the same direction as the matching arrow and go through the same reversal rule and input queue.
    - Make sure the new keys call `preventDefault()`. Do not change `createInputCapture`, Enter, Space or Escape handling. Check that blur and hidden-document still clear held-key state.
    - Do not change `src/arcade/shared/input.ts`. The `event.key` fallback gap is a documented known gap (design Notes).
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_

  - [x] 2.2 Update Snake hint texts EN and ES
    - In `src/arcade/games/snake/snakeText.ts`, update `keysPlate`, `keysPlateMoveOnly`, `overlay.readyMove`, `status.ready` and `boardLabel`.
    - EN uses "WASD / ARROWS" (for example `keysPlate` "MOVE: WASD / ARROWS  START: ENTER"). ES uses "WASD / FLECHAS" ("MOVER: WASD / FLECHAS  INICIAR: INTRO").
    - _Requirements: 2.6, 2.7, 5.7_

  - [x] 2.3 Write Snake input unit tests
    - Extend `SnakeArcade.test.ts` (or the nearest existing Snake test file): W, A, S and D dispatched as `code`, and separately as lower- and upper-case `key`, give the same engine effect as the matching arrow.
    - Cover the reversal rule via WASD, `preventDefault` on Nav_Keys, Escape not prevented and not forwarded, blur and hidden-document clearing held state, and that Enter, Space and the arrows are unchanged.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 5.1, 5.3_

  - [x] 2.4 Extend `hostLayout.test.ts` with the new Snake strings
    - Assert the longer EN and ES `keysPlate` texts fit the cabinet layout without truncation or overflow.
    - Add golden-text assertions for all five hint strings in both languages.
    - _Requirements: 2.6, 2.7, 2.8_

- [x] 3. UNKNOWN OPPONENT keys and multi-key release
  - [x] 3.1 Extend `KEY_ACTIONS` and add multi-key release tracking
    - In `unknownOpponentController.ts`, add ArrowLeft to left, ArrowRight to right, ArrowUp to jump, KeyZ/Digit1/Numpad1 to quick, KeyX/Digit2/Numpad2 to heavy, KeyC/Digit3/Numpad3 to block.
    - Do not bind KeyS or ArrowDown, and do not `preventDefault` them.
    - Add the per-controller `keyboardHeldCodes: Map<ControlAction, Set<string>>` with `pressKeyboard` and `releaseKeyboard` helpers. An action is released from the keyboard source only when its set is empty. Ignore auto-repeat for keys not currently held, and keep the pointer OR-merge unchanged.
    - Clear the map in `releaseAll()` (blur, hidden document, pause, retry, dispose).
    - Keep Enter, Space and the Ctrl/Alt/Meta ignore rule. Do not consume or `preventDefault` Escape.
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10_

  - [x] 3.2 Update Unknown Opponent hint texts EN and ES
    - Update `controlsHint` in `uoText.ts` (A/D or ←/→ move, W or ↑ jump, J/Z/1 quick, K/X/2 heavy, L/C/3 block).
    - Update the joystick aria label and the key labels in `controlPanelModel.ts`, within the existing layout.
    - _Requirements: 3.11, 5.7_

  - [ ]* 3.3 Write property test for multi-key hold and release
    - **Property 4: Multi-key action hold is the OR of its bound physical keys and the pointer source**
    - **Validates: Requirements 3.4, 3.5, 3.7**

  - [x] 3.4 Write Unknown Opponent input unit tests
    - Cover every new code mapping (including Digit and Numpad variants).
    - Cover W, A and D as `code` and as `key` in both cases, and S and ArrowDown having no effect and not being `preventDefault`-ed.
    - Cover A held plus ArrowLeft held, then one released, leaving left held, and then both released.
    - Cover exactly one rising edge for two keys pressed in sequence, ignored auto-repeat, blur, hidden-document, pause, retry and dispose releasing everything, and the pointer holding an action while a key is released.
    - Cover Escape not consumed, the Ctrl/Alt/Meta ignore rule, and golden EN and ES hint text.
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 3.11, 5.1, 5.3_

- [x] 4. DEAD FREQUENCY keys, fine tuning and hints
  - [x] 4.1 Extend `DF_KEY_BINDINGS` and controller handling
    - In `deadFrequencyController.ts`, bind KeyA to tuneDown and KeyD to tuneUp (Shift selects `tuningLargeStep`, as for the arrows).
    - Add the `DfKeyAction` members `tuneFineUp` and `tuneFineDown` for KeyW/ArrowUp and KeyS/ArrowDown. Each moves exactly 1 Tuning_Unit and ignores Shift.
    - Ignore tuning keys outside the tuning phase and while paused. Call `preventDefault()` for Nav_Keys without Ctrl/Alt/Meta. Do not consume Escape. Keep the other bindings unchanged.
    - _Requirements: 4.1, 4.2, 4.3, 4.6, 4.7, 4.8, 4.9, 4.10_

  - [x] 4.2 Extend `keyRouting.ts` and `TuningKnob.tsx`
    - Add KeyA, KeyD, KeyW and KeyS to `KNOB_OWNED_KEYS` so a focused knob is not double-handled.
    - In `TuningKnob.handleKeyDown`, make KeyA/KeyD behave like ArrowLeft/ArrowRight (Shift gives the coarse step). KeyW/KeyS and ArrowUp/ArrowDown give exactly one fine step and ignore Shift (this changes today's Shift+ArrowUp coarse step per Assumption A6).
    - Apply exactly one step per keydown, and leave PageUp, PageDown and dragging unchanged.
    - _Requirements: 4.3, 4.4, 4.5, 4.8_

  - [x] 4.3 Update Dead Frequency texts EN and ES
    - In `dfText.ts`, set `controls` (EN) to start with "Knob: drag, A/D, or ← → (Shift = big steps) · W/S or ↑ ↓ = fine 0.1 MHz", followed by the existing tone and edit hints. Add the Spanish equivalent.
    - Update the EN and ES ready-screen how-to lines in `DeadFrequencyView.tsx` to mention A/D and W/S in addition to the arrows.
    - _Requirements: 4.11, 4.12, 4.13, 5.7_

  - [ ]* 4.4 Write property test for tuning step and Shift selection
    - **Property 5: Tuning step and Shift coarse/fine selection**
    - **Validates: Requirements 4.1, 4.2**

  - [ ]* 4.5 Write property test for the fixed fine step
    - **Property 6: Fine step is exactly one unit regardless of Shift**
    - **Validates: Requirements 4.3**

  - [x] 4.6 Write Dead Frequency input unit tests
    - Controller tests: A/D/W/S as `code` and as `key` in both cases match the arrow effects, Shift effects, clamping at 0 and 100, ignored outside the tuning phase and while paused, auto-repeat applying further steps, and Escape not consumed.
    - Focused-knob tests (`TuningKnob`/`knobModel`): exactly one step per keydown for A, D, W, S, ArrowUp and ArrowDown, and Shift not enlarging W/S or ArrowUp/ArrowDown.
    - Also cover the unchanged bindings (PageUp, PageDown, Digit/Numpad 1-4, Backspace, C, R, Enter, Space) and golden EN and ES `controls` and ready-screen texts.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.10, 4.11, 4.12, 4.13, 5.1, 5.3_

- [x] 5. Checkpoint - arcade input complete
  - Ensure all tests pass, including `src/arcade/boundary.test.ts` and the existing `hostLayout.test.ts`. Ask the user if questions arise.

- [x] 6. Mouse-look smoothing in `playerStep.ts`
  - [x] 6.1 Add `MOUSE_LOOK_LAMBDA` and smooth the mouse path
    - Export `MOUSE_LOOK_LAMBDA = 60` from `src/world/logic/constants.ts` with a doc comment (90% settle in about 38 ms; allowed range 46 to 92).
    - In `playerStep.ts`, apply the mouse delta to the Target_Look only and stop advancing the rendered start look by the mouse delta.
    - Select the damping lambda per frame: `MOUSE_LOOK_LAMBDA` when a nonzero mouse delta arrived, otherwise `LOOK_SMOOTHING_LAMBDA`. Reduced motion keeps alpha 1.
    - Keep the per-event ±120 px clamp, the drop of the first `mousemove` after a lock change, the 500 px per-frame limit, the snap behavior, inspecting freeze, `KEY_LOOK_DEG_PER_SEC` = 90 and `LOOK_SMOOTHING_LAMBDA` = 42.
    - Keep roll at 0 (`camera.rotation.z` stays 0).
    - _Requirements: 6.1, 6.2, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 6.12_

  - [x] 6.2 Rewrite the tests and comments that assert 1:1 mouse look
    - Rewrite in `playerStep.test.ts`: "applies a mouse delta 1:1 to the rendered and target look for any dt" and "keeps a keyboard-look difference in flight when a mouse delta arrives". The new versions assert target-only update with damped rendered look, and both contributions in one frame.
    - Update the 1:1 statements in comments in `constants.ts`, `playerStep.ts` and `usePlayerRig.ts`, and any documentation that says "mouse look is 1:1". Search `src/world/` and `docs/` for other mentions.
    - Do not delete tests silently. Every removed assertion needs a replacement.
    - _Requirements: 6.11_

  - [ ]* 6.3 Write property test for mouse-look decay
    - **Property 7: Mouse look decays the Rendered_Look toward the Target_Look at MOUSE_LOOK_LAMBDA**
    - **Validates: Requirements 6.1, 6.2**

  - [ ]* 6.4 Write property test for 0.5 s convergence
    - **Property 8: 0.5 s with no further input converges within 1e-3 rad**
    - **Validates: Requirements 6.4**

  - [ ]* 6.5 Write property test for reduced motion
    - **Property 9: Reduced motion sets Rendered_Look equal to Target_Look every frame**
    - **Validates: Requirements 6.5**

  - [ ]* 6.6 Write golden differential property test for keyboard-only steps
    - **Property 10: Keyboard-only steps are unchanged by the mouse-smoothing change**
    - Use a frozen pre-change reference copy kept inline in the test file.
    - **Validates: Requirements 6.9**

  - [ ]* 6.7 Write property test for same-frame keyboard and mouse look
    - **Property 11: Keyboard contribution survives a same-frame mouse delta**
    - **Validates: Requirements 6.10**

  - [ ]* 6.8 Write property test for the input-clear snap
    - **Property 12: Input-clear snap is immediate and glide-free**
    - **Validates: Requirements 6.7**

  - [ ]* 6.9 Write property test for inspecting mode
    - **Property 13: Inspecting mode freezes both looks and ignores mouse input**
    - **Validates: Requirements 6.8**

  - [x] 6.10 Write mouse-smoothing unit tests
    - In `playerStep.test.ts`: `MOUSE_LOOK_LAMBDA` is within 46 to 92, and one concrete step at dt 1/30, 1/60 and 1/144 matches the `exp(-lambda t)` gap within 1e-9 rad after the same elapsed time.
    - Also: a 0.5 s settle within 1e-3 rad, reduced motion giving an equal rendered and target look, snap on clear, the 120 px per-event clamp and 500 px per-frame limit unchanged, and a golden keyboard-only sequence.
    - Check `KEY_LOOK_DEG_PER_SEC` = 90 and `LOOK_SMOOTHING_LAMBDA` = 42, and `camera.rotation.z` staying 0 where the existing rig tests allow.
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 6.12_

- [x] 7. Allocation-free `stepPlayerInto`
  - [x] 7.1 Add `PlayerStepBuffers` and `stepPlayerInto`
    - In `playerStep.ts`, add the `PlayerStepBuffers` interface and `stepPlayerInto(i, out)`. It writes `pos`, `look`, `targetLook` and `velocity` into caller-owned objects and tolerates aliasing between `out` and the inputs.
    - Make `stepPlayer` a thin wrapper that allocates fresh buffers and calls `stepPlayerInto`, with an unchanged signature and result shape. Reuse the existing guards (`clampDt`, `validDelta`, `wrapYaw`, `clampPitch`).
    - No object, array or `new` expression inside the steady-state path of `stepPlayerInto`.
    - _Requirements: 7.1, 7.4_

  - [ ]* 7.2 Write property test for `stepPlayerInto` versus `stepPlayer`
    - **Property 15: stepPlayerInto matches stepPlayer**
    - **Validates: Requirements 7.4**

  - [x] 7.3 Write `stepPlayerInto` unit tests
    - Deep-equal results against `stepPlayer` for fixed scenarios (idle, walk, keyboard look, mouse look, snap, inspecting, reduced motion).
    - Check aliasing safety (`out` is the same object as `i.pos`, `i.look` and the others) and that no buffer object is replaced.
    - _Requirements: 7.1, 7.4_

- [x] 8. Allocation-free pointer-lock delta reader
  - [x] 8.1 Add `readMouseDeltaInto` to `usePointerLock.ts`
    - Extend `PointerLockApi` with `readMouseDeltaInto(out)`, which writes the accumulated delta into `out` and resets the accumulator without allocating.
    - Keep `consumeMouseDelta`, `mouseDeltaRef` and `clearMouseDelta` behavior unchanged.
    - _Requirements: 7.3_

  - [ ]* 8.2 Write property test for reader equivalence
    - **Property 17: Allocation-free mouse-delta read matches the allocating read**
    - **Validates: Requirements 7.3**

  - [x] 8.3 Write `readMouseDeltaInto` unit tests in `usePointerLock.test.ts`
    - Cover equal values to `consumeMouseDelta` for the same accumulated state, accumulator reset after read, the same `out` object returned and filled each time, and the existing `consumeMouseDelta` tests passing unchanged.
    - _Requirements: 7.3_

- [x] 9. Allocation-free `usePlayerRig`
  - [x] 9.1 Switch `usePlayerRig` to persistent buffers
    - Hold one persistent `PlayerStepBuffers` in a ref and a persistent zero-delta buffer for the `inspecting` branch.
    - Replace `consumeMouseDelta()` with `readMouseDeltaInto` and `stepPlayer` with `stepPlayerInto` inside `useFrame`. The camera reads the buffer values directly.
    - Preserve the snap, `clearEpoch`, `DT_MAX` clamp and relocation behavior. No `new`, object literal or array literal in the `useFrame` body.
    - _Requirements: 7.1, 7.2, 7.3, 6.7, 6.8, 6.12_

  - [x] 9.2 Write `usePlayerRig` identity-stability unit test
    - Create `src/world/controller/usePlayerRig.test.ts` with mocked `@react-three/fiber` (same style as `WorldScene.overlayMemo.test.ts`).
    - Drive at least 600 frames with a deterministic seeded sequence of dt, held keys and mouse deltas. Assert the `pos`, `look`, `targetLook`, `velocity` and mouse-delta buffer identities never change, and that `camera.rotation.z` is 0 on every frame.
    - _Requirements: 7.1, 7.2, 6.12_

  - [ ]* 9.3 Write property test for buffer reuse
    - **Property 16: usePlayerRig reuses the same buffer objects for at least 600 frames**
    - **Validates: Requirements 7.1, 7.2**

  - [ ]* 9.4 Write property test for no roll
    - **Property 14: No roll, for all inputs**
    - **Validates: Requirements 6.12**

- [x] 10. `useFrame` allocation audits and static scanner
  - [x] 10.1 Remove the per-frame `target` literal in `EndingCinematic.tsx`
    - Replace the `target` object literal inside `useFrame` with a persistent `useRef` object initialized once and written in place (only `z` depends on `endingId`). Keep `camera.lookAt` behavior identical.
    - _Requirements: 7.5_

  - [x] 10.2 Audit the other frame callbacks and fix real allocations
    - Read the `useFrame` bodies of the camera controller, player movement, `TapeBeacon`, `FriendFigures`, `ArcadeToken`, `PhysicalTape`, `ForJBox` (in `Props.tsx`), lamp handling and `MemoryShiftDriver`/`applyShift`, and the other `useFrame` callers under `src/world/`.
    - Change code only where a `new` expression or object/array literal is found per frame. Do not edit meshes, geometry, lights, textures or materials.
    - Leave the `applyShift` to `blendPalette` allocation in place and record it in the scanner allow-list with a written reason (design Notes). The follow-up `blendPaletteInto` is out of scope.
    - _Requirements: 7.6, 7.8, 10.2_

  - [x] 10.3 Create the static allocation scanner test
    - Create `src/world/frameCallbackAllocation.test.ts`, using the TypeScript compiler API already in devDependencies. It parses every `.ts`/`.tsx` file under `src/world/`, finds each `useFrame(callback)` call, and fails on a `NewExpression`, `ObjectLiteralExpression` or `ArrayLiteralExpression` in the callback body.
    - Add the explicit `ALLOWLIST` of `{ file, match, reason }` entries, with the `applyShift`/`blendPalette` entry. Assert every entry has a non-empty reason. Fail loudly on a file that cannot be parsed.
    - _Requirements: 7.5, 7.6, 7.7, 7.8_

  - [x] 10.4 Write scanner fixture and file-specific unit tests
    - Fixtures prove the scanner flags a deliberately bad `useFrame` body, accepts an allow-listed call with a reason, and rejects an allow-list entry with an empty reason.
    - Assert directly that `EndingCinematic.tsx`, `TapeBeacon`, `FriendFigures`, `ArcadeToken`, `PhysicalTape` and `ForJBox` have clean `useFrame` bodies.
    - _Requirements: 7.5, 7.6, 7.7, 7.8_

- [x] 11. Station overlay pause tests
  - [x] 11.1 Write `frameloop="demand"` mount test
    - Mount the world with mocked `@react-three/fiber`, set `inputEnabled` to false, and assert the canvas gets `frameloop="demand"` and a counting Frame_Callback is not invoked without `invalidate()`. Assert `Effects` does not call `invalidate()` when inactive.
    - Assert `onAudioTick` behavior is unchanged. Change source only if a test shows the existing behavior does not match the requirement.
    - _Requirements: 8.1, 8.2, 8.3, 8.7, 8.8_

  - [x] 11.2 Write the Archive Document Card and resume tests
    - Assert an open Archive Document Card keeps `frameloop` at `always`.
    - Assert that on resume the first frame uses `dt` no larger than `DT_MAX` and that the player rig snaps the Rendered_Look to the Target_Look with zero velocity.
    - _Requirements: 8.4, 8.5, 8.6_

  - [ ]* 11.3 Write property test for pause duration bound
    - **Property 18: A pause of any duration never animates more than DT_MAX worth on resume**
    - **Validates: Requirements 8.4**

  - [ ]* 11.4 Write property test for resume snap
    - **Property 19: Resume snaps the look and zeroes velocity for any pre-close state**
    - **Validates: Requirements 8.5**

- [x] 12. `App.tsx` and `WorldScene` memoization
  - [x] 12.1 Stabilize the callbacks passed from `App.tsx`
    - Wrap `interact`, `handleArcadeInspect` and `handleWorldPropInteract` in `useCallback` with the dependencies their bodies read. Behavior is unchanged.
    - Keep `./world/WorldScene` as a single lazy import. Do not break any `src/App.*.test.ts` source-text test.
    - _Requirements: 9.3, 9.6_

  - [x] 12.2 Memoize `WorldScene` and hoist the lamp ids
    - Wrap the exported `WorldScene` in `memo` with the default shallow comparison.
    - Hoist `DESK_LAMPS.map((l) => l.id)` to a module-level `DESK_LAMP_IDS` constant and use it in the `countLampsOn` call in `WorldInteractive`.
    - _Requirements: 9.2, 9.4, 9.5_

  - [x] 12.3 Write memoization unit tests
    - Extend `WorldScene.overlayMemo.test.ts`: an unrelated `App` state change leaves `WorldScene` props referentially stable and skips rendering, and a change of each world-relevant prop re-renders and shows the new value.
    - Re-run every `src/App.*.test.ts` and confirm `App.lazyWorld.test.ts` still passes.
    - _Requirements: 9.2, 9.3, 9.4, 9.5, 9.6, 9.7_

  - [x] 12.4 Extend `mouseLookPerf.test.ts` to keyboard look
    - Assert a deterministic I/J/K/L keydown/keyup sequence in `active` mode causes no render-count increase in `WorldScene`'s mocked children, alongside the existing mouse case.
    - _Requirements: 9.1_

  - [ ]* 12.5 Write property test for no re-render from look input
    - **Property 20: World_Scene never re-renders from look input alone**
    - **Validates: Requirements 9.1**

- [x] 13. Checkpoint - world changes complete
  - Ensure all tests pass, including `src/world/boundary.test.ts`, `src/memories/sceneScope.test.ts` and every `src/App.*.test.ts`. Ask the user if questions arise.

- [x] 14. Scene budget re-verification
  - [x] 14.1 Re-run the Scene_Budget_Suite and assert the budget values
    - Run `tapeBeacon.test.ts`, `pickupVisibility.test.ts`, `proceduralTextures.test.ts`, `src/world/boundary.test.ts` and `src/memories/sceneScope.test.ts`.
    - Confirm the asserted values are unchanged: 19,878 triangles (limit 20,000, strict runtime 19,836), 415 draw calls (limit 425), 4 lights, 33 textures, 8,208,061 bytes of texture memory (limit 8 MiB = 8,388,608 bytes).
    - Confirm `git diff` shows no edit to `budgetBaseline.ts` and no mesh, geometry, light, texture, material, asset or dependency change. Fix the cause in the changed code if any value moved. Never edit the baseline.
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.6_

- [x] 15. Final verification
  - [x] 15.1 Run `npm run typecheck`
    - Run it from the repo root and fix any errors in the files this feature changed.
    - _Requirements: 10.7_

  - [x] 15.2 Run `npm test` with a long timeout
    - Run it in single-run mode (no watch) with a timeout of at least 1,800,000 ms. Fix every failure in code this feature touched.
    - _Requirements: 10.3, 10.7_

  - [x] 15.3 Run `npm run build`
    - Confirm zero errors and zero `[css-syntax-error]` warnings in the output.
    - _Requirements: 10.7_

  - [x] 15.4 Check `git status` for forbidden edits
    - Confirm `git status` shows no changes to `src/core/contracts.ts`, `package.json`, `package-lock.json`, `vite.config.ts` or anything under `src/ui/`, and no changes to `src/core/gameReducer.ts`.
    - Confirm `src/arcade/boundary.test.ts`, `src/world/boundary.test.ts` and `src/memories/sceneScope.test.ts` pass, and that no direct `src/world/` and `src/arcade/` import was added.
    - _Requirements: 5.5, 5.6, 10.4, 10.5, 10.6, 10.8_

## Notes

- Tasks marked with `*` are optional property tests (hand-rolled seeded loops, at least 100 iterations, no new dependency). All unit tests are required.
- Tasks are strictly sequential, in task-number order. Each task assumes every earlier task is complete.
- Status labels: items stay *planned* until their tests pass. Do not describe an item as working in docs or UI before then.
- Known gap, not fixed here: Snake's `createInputCapture` routing does not read `event.key`, so the AZERTY fallback is covered only at the `navDirectionFor` level (design Notes).
- Follow-ups outside scope: `src/ui/flowStrings.ts` help text, and a `blendPaletteInto` helper to remove the `applyShift` allocation.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3"] },
    { "id": 3, "tasks": ["1.4"] },
    { "id": 4, "tasks": ["1.5"] },
    { "id": 5, "tasks": ["2.1"] },
    { "id": 6, "tasks": ["2.2"] },
    { "id": 7, "tasks": ["2.3"] },
    { "id": 8, "tasks": ["2.4"] },
    { "id": 9, "tasks": ["3.1"] },
    { "id": 10, "tasks": ["3.2"] },
    { "id": 11, "tasks": ["3.3"] },
    { "id": 12, "tasks": ["3.4"] },
    { "id": 13, "tasks": ["4.1"] },
    { "id": 14, "tasks": ["4.2"] },
    { "id": 15, "tasks": ["4.3"] },
    { "id": 16, "tasks": ["4.4"] },
    { "id": 17, "tasks": ["4.5"] },
    { "id": 18, "tasks": ["4.6"] },
    { "id": 19, "tasks": ["5"] },
    { "id": 20, "tasks": ["6.1"] },
    { "id": 21, "tasks": ["6.2"] },
    { "id": 22, "tasks": ["6.3"] },
    { "id": 23, "tasks": ["6.4"] },
    { "id": 24, "tasks": ["6.5"] },
    { "id": 25, "tasks": ["6.6"] },
    { "id": 26, "tasks": ["6.7"] },
    { "id": 27, "tasks": ["6.8"] },
    { "id": 28, "tasks": ["6.9"] },
    { "id": 29, "tasks": ["6.10"] },
    { "id": 30, "tasks": ["7.1"] },
    { "id": 31, "tasks": ["7.2"] },
    { "id": 32, "tasks": ["7.3"] },
    { "id": 33, "tasks": ["8.1"] },
    { "id": 34, "tasks": ["8.2"] },
    { "id": 35, "tasks": ["8.3"] },
    { "id": 36, "tasks": ["9.1"] },
    { "id": 37, "tasks": ["9.2"] },
    { "id": 38, "tasks": ["9.3"] },
    { "id": 39, "tasks": ["9.4"] },
    { "id": 40, "tasks": ["10.1"] },
    { "id": 41, "tasks": ["10.2"] },
    { "id": 42, "tasks": ["10.3"] },
    { "id": 43, "tasks": ["10.4"] },
    { "id": 44, "tasks": ["11.1"] },
    { "id": 45, "tasks": ["11.2"] },
    { "id": 46, "tasks": ["11.3"] },
    { "id": 47, "tasks": ["11.4"] },
    { "id": 48, "tasks": ["12.1"] },
    { "id": 49, "tasks": ["12.2"] },
    { "id": 50, "tasks": ["12.3"] },
    { "id": 51, "tasks": ["12.4"] },
    { "id": 52, "tasks": ["12.5"] },
    { "id": 53, "tasks": ["13"] },
    { "id": 54, "tasks": ["14.1"] },
    { "id": 55, "tasks": ["15.1"] },
    { "id": 56, "tasks": ["15.2"] },
    { "id": 57, "tasks": ["15.3"] },
    { "id": 58, "tasks": ["15.4"] }
  ]
}
```
