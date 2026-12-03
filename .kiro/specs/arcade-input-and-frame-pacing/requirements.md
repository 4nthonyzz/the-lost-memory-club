# Requirements Document

## Introduction

This feature has two parts, both written against the code as it exists on branch `feature/arcade-polish`.

**Feature 1: dual WASD and Arrow Keys input in the three arcade minigames** (`src/arcade/`). The user explicitly authorized edits in `src/arcade/` for this feature only.

**Feature 2: smoother 3D camera look and runtime frame pacing** (`src/world/`, `src/App.tsx`).

### Current State Baseline (read from the code, not assumed)

Status labels follow the product rule: *implemented* means present in code today, *planned* means required by this document and not yet built. Nothing below marked *planned* works yet.

| Area | Current behavior | Source |
|---|---|---|
| SNAKE.EXE keys | Implemented: ArrowUp/Down/Left/Right and Enter (start), bound by `event.code` through `createInputCapture`. Space skips the finale. **WASD is not bound.** | `src/arcade/games/snake/snakeSession.ts` (`SNAKE_KEY_BINDINGS`), `snakeController.ts` (`VIEW_KEY_BINDINGS`) |
| SNAKE.EXE hints | Arrow-only text: `overlay.readyMove`, `status.ready`, `keysPlate` ("MOVE: ARROWS  START: ENTER"), `keysPlateMoveOnly`, `boardLabel`, EN and ES. | `src/arcade/games/snake/snakeText.ts` |
| UNKNOWN OPPONENT keys | Implemented: KeyA left, KeyD right, KeyW jump, KeyJ quick, KeyK heavy, KeyL block, Enter start, Space skips the victory timeline. Esc is not bound. Ctrl/Alt/Meta combos are ignored. **Arrow keys, Z/X/C and 1/2/3 are not bound.** A keyup of any bound key releases its action, even if another key for the same action is still held. | `src/arcade/games/unknownOpponent/unknownOpponentController.ts` (`KEY_ACTIONS`, `onKeyDown`, `onKeyUp`), `controlInput.ts` |
| UNKNOWN OPPONENT mechanics | There is no crouch, stance or guard-hold input. `block` is a separate action (L). A "low dodge" is achieved by jumping. | `engine.ts`, `fighter.ts` |
| UNKNOWN OPPONENT hints | `controlsHint` "A/D move · W jump · J quick · K heavy · L block · Esc exit" (EN and ES); joystick aria label "Joystick: A left, D right, W jump"; panel key labels. | `uoText.ts`, `controlPanelModel.ts` |
| DEAD FREQUENCY keys | Implemented in the controller: ArrowLeft/ArrowRight tune by `tuningStep` (1 unit = 0.1 MHz, `mhzPerUnit` 0.1); Shift (either side) switches to `tuningLargeStep` (10 units = 1.0 MHz); Digit/Numpad 1-4 tones; Backspace undo; KeyC clear; KeyR replay; Enter and NumpadEnter; Space. Implemented in the focused knob only: ArrowUp/ArrowDown (same step as Right/Left, Shift = coarse) and PageUp/PageDown (coarse). **KeyA/KeyD/KeyW/KeyS are not bound**, although `src/ui/flowStrings.ts` already says "Tune with ← → or A D". | `deadFrequencyController.ts` (`DF_KEY_BINDINGS`), `TuningKnob.tsx`, `keyRouting.ts`, `config.ts` |
| DEAD FREQUENCY hints | Top bar `controls`: "Knob: drag or ← → (Shift = big steps) · Tones: 1-4 or pads · ...". Ready screen text mentions only the Left and Right arrow keys. | `dfText.ts`, `DeadFrequencyView.tsx` |
| Escape in arcade | Implemented: the three adapters register no Escape listener. The host (`ArcadeCabinets`) handles Escape through `exitGuardRef`. | `src/arcade/adapters/*`, `src/ui/ArcadeCabinets.tsx` |
| Mouse look | Mouse deltas are clamped per `mousemove` event to ±120 px (`MAX_LOOK_DELTA_PX`), the first `mousemove` after every lock transition is dropped, and the sum per frame is ignored on an axis above 500 px (`MOUSE_DELTA_MAX`). Mouse look is applied **1:1 to both target and rendered look, with no smoothing**. | `usePointerLock.ts`, `look.ts`, `playerStep.ts` |
| Keyboard look | Implemented: I/J/K/L at 90 deg/s. The rendered look follows the target with frame-rate-independent exponential smoothing (`LOOK_SMOOTHING_LAMBDA` = 42, 90% in about 55 ms). Reduced motion sets alpha to 1. | `playerStep.ts`, `smoothing.ts`, `constants.ts` |
| Station pause | Partly implemented: when `App.panelOpen` is true, `inputEnabled` is false, the input mode becomes `inspecting`, `WorldCanvas` switches to `frameloop="demand"`, and `Effects` (`active=false`) stops invalidating. In demand mode no `useFrame` callback runs, so background animation is paused rather than throttled. `panelOpen` covers the VHS and arcade stations, the intro, the zoom transition and the cabinet menu. | `App.tsx` (line 204), `WorldScene.tsx` (line 428), `Effects.tsx` |
| Per-frame allocation | `usePlayerRig` calls the pure `stepPlayer`, which returns new `Look`, `Vec2` and result objects every frame, and `consumeMouseDelta` returns a new `{x, y}` every frame. `EndingCinematic` creates a `target` object literal inside `useFrame`. `TapeBeacon` (`material.color.setScalar`) and `FriendFigure` (scalar writes) allocate nothing today. No `useFrame` callback for lamps exists; lamp factors go through `applyShift` in `MemoryShiftDriver`, which runs per frame only while the shift animates. | `usePlayerRig.ts`, `usePointerLock.ts`, `EndingCinematic.tsx`, `Props.tsx`, `FriendFigures.tsx`, `MemoryShiftDriver.tsx` |
| Re-renders | Camera rotation causes no React render today (asserted for mouse look by `mouseLookPerf.test.ts`). `WorldScene` is not wrapped in `memo`, and `App.tsx` passes `interact`, `handleArcadeInspect` and `handleWorldPropInteract` as function declarations that get a new identity on every App render, so `WorldScene` re-renders on every App render. `WorldOverlay` and `InteractionPrompt` are already `memo`. | `App.tsx` (lines 535, 594, 662, 846), `WorldScene.tsx`, `WorldScene.overlayMemo.test.ts` |
| 3D budgets | Measured by running `tapeBeacon.test.ts`, `pickupVisibility.test.ts`, `src/world/boundary.test.ts` and `src/memories/sceneScope.test.ts` on this branch: 4 files, 67 tests, all pass. Values asserted by those tests: **19,878 triangles** (limit 20,000; strict runtime 19,836), **415 draw calls** (limit 425), **4 lights** (`M3_LIGHT_COUNT`), **33 textures**, **8,208,061 bytes = 7.828 MiB** of texture memory (limit 8 MiB = 8,388,608 bytes). These match the numbers the user expected. | `budgetBaseline.ts`, `modelDetail.ts`, `tapeBeacon.test.ts`, `proceduralTextures.test.ts` |

## Glossary

- **Arcade_Input_Normalizer**: A new pure module in `src/arcade/shared/` that converts a keyboard event into a navigation direction (`up`, `down`, `left`, `right`) or `none`.
- **Nav_Key**: Any of KeyW, KeyA, KeyS, KeyD, ArrowUp, ArrowLeft, ArrowDown, ArrowRight, or a key value `w`, `a`, `s`, `d` in either letter case.
- **Snake_Game**: SNAKE.EXE, the view and controller under `src/arcade/games/snake/`.
- **Unknown_Opponent_Game**: UNKNOWN OPPONENT (LAST EXIT), under `src/arcade/games/unknownOpponent/`.
- **Dead_Frequency_Game**: DEAD FREQUENCY, under `src/arcade/games/deadFrequency/`.
- **Arcade_Game**: Any one of Snake_Game, Unknown_Opponent_Game and Dead_Frequency_Game.
- **Arcade_Host**: The shell code that hosts an Arcade_Game and handles Escape (`src/ui/ArcadeCabinets.tsx` and the adapters in `src/arcade/adapters/`).
- **Tuning_Unit**: One step of the Dead Frequency tuner on its 0 to 100 scale. One Tuning_Unit equals 0.1 MHz.
- **Player_Rig**: The `usePlayerRig` hook and the `stepPlayer` function that update position and look each frame.
- **Target_Look**: The yaw and pitch that input requests. **Rendered_Look**: The yaw and pitch the camera, movement direction and interaction targeting use.
- **Mouse_Look_Lambda**: A new exponential smoothing rate, in 1/s, for the Rendered_Look to approach the Target_Look after mouse input.
- **World_Scene**: The `WorldScene` component in `src/world/WorldScene.tsx` and its `WorldInteractive` child.
- **App_Shell**: `src/App.tsx`.
- **Station_Overlay**: Any state where `App_Shell.panelOpen` is true: the VHS (TV/VCR) station, the arcade station, the intro, the zoom transition, or the cabinet menu.
- **Frame_Callback**: The function passed to `useFrame` in any file under `src/world/`.
- **Scene_Budget_Suite**: The existing tests that assert triangle, draw-call, light, texture-count and texture-memory limits, plus `src/world/boundary.test.ts` and `src/memories/sceneScope.test.ts`.
- **Reduced_Motion**: The existing reduced-motion setting read by `useReducedMotion` and the `reducedDistortion` option passed to Arcade_Games.

## Assumptions and Open Issues

These conflicts and ambiguities were found while reading the code. Each states the assumption this document makes. Reply to change any of them before design starts.

1. **A1. Layout-dependent keys.** `event.code` is the physical key, `event.key` is the typed character. On AZERTY, physical KeyW types `z` and physical KeyZ types `w`. Assumption: `event.code` is checked first; `event.key` (lower-cased) is used only when `event.code` is not a Nav_Key. Both physical keys then move "up" on AZERTY. Held state is tracked per physical `event.code`, so release is always matched to the press.
2. **A2. Multiple keys for one action.** Today the UO controller releases an action on any keyup of a bound key. With two keys per action (A and ArrowLeft) that would drop movement early while the other key is still down. Assumption: an action stays held until every physical key bound to it is released.
3. **A3. UNKNOWN OPPONENT S and ArrowDown.** The game has no crouch, stance or guard-hold mechanic, and block already has its own keys. Assumption: S and ArrowDown are **not** bound in UNKNOWN OPPONENT and are not `preventDefault`-ed. W and ArrowUp mean jump. Adding a new mechanic is out of scope.
4. **A4. UNKNOWN OPPONENT attack aliases.** Assumption: Z, Digit1, Numpad1 = quick (same as J); X, Digit2, Numpad2 = heavy (same as K); C, Digit3, Numpad3 = block (same as L). These follow the order quick, heavy, block. Digit/Numpad pairs follow the convention of `DF_KEY_BINDINGS`.
5. **A5. J/K/L look versus J/K/L attacks.** The world binds I/J/K/L to camera look on the world wrapper element. The arcade binds J/K/L to attacks on the arcade host element. They do not collide because a Station_Overlay sets `inputEnabled` false, the input mode becomes `inspecting`, and the world clears held keys (`WorldScene.modalKeyReset.test.ts`). Assumption: this holds, and this feature adds regression tests for it instead of new code.
6. **A6. Dead Frequency fine step.** A and D (and Left and Right) already move one Tuning_Unit = 0.1 MHz without Shift, so "fine 0.1 MHz" equals the normal step. Assumption: W/ArrowUp = +1 Tuning_Unit and S/ArrowDown = -1 Tuning_Unit, and Shift does **not** enlarge them. This changes today's focused-knob behavior, where Shift+ArrowUp is a coarse step. Confirm before design.
7. **A7. Dead Frequency help mismatch.** `src/ui/flowStrings.ts` already tells players "Tune with ← → or A D", but KeyA and KeyD are not bound. This feature makes that text true. It is a pre-existing defect, not new behavior.
8. **A8. Mouse look 1:1 is deliberate today.** Existing tests (`playerStep.test.ts`: "applies a mouse delta 1:1 to the rendered and target look for any dt" and "keeps a keyboard-look difference in flight when a mouse delta arrives") and the comments in `constants.ts`, `playerStep.ts` and `usePlayerRig.ts` assert 1:1 mouse look. Feature 2 intentionally reverses that decision, so those tests and comments must be rewritten, not deleted silently.
9. **A9. Interaction targeting lag.** Targeting and movement direction use the Rendered_Look. With smoothing, targeting trails the mouse by at most the settle time in Requirement 6. Assumption: this is acceptable.
10. **A10. "Manual" overlay.** There is no Manual station. `StationId` is `'vhs' | 'arcade'`. The manuals are Archive Document Cards opened inside the world (`propState.openCard`), the player can still walk and look, and the card is not full-screen. Assumption: the pause applies to Station_Overlay states only, and an open card does not pause the world. Confirm if the cards should also be treated as full-screen.
11. **A11. Pause versus throttle.** The user asked to throttle. The code already pauses (demand frame loop) in every Station_Overlay. Assumption: pause satisfies the intent, and this feature locks it with tests instead of adding throttling.
12. **A12. Ambient audio tick.** `Effects` calls `onAudioTick` on every rendered frame, so it does not run while the frame loop is on demand. Assumption: this existing behavior is kept unchanged and is not part of this feature.
13. **A13. Lamps.** No lamp `useFrame` callback exists. Assumption: the "lamps" item in the request is satisfied by the `MemoryShiftDriver` path (Requirement 8).
14. **A14. Per-frame mouse cap.** `applyMouseLook` ignores an axis when the summed delta in one frame exceeds 500 px (`MOUSE_DELTA_MAX`), while the per-event clamp is 120 px. Assumption: this existing behavior is unchanged.
15. **A15. Allocation measurement.** JavaScript engines allocate internally in ways code cannot observe. Assumption: "zero allocation" means no `new` expression and no object or array literal is evaluated per frame inside the audited Frame_Callbacks and the functions they call on the steady-state path, verified by identity-stability tests and a static scan, not by heap sampling.
16. **A16. Files outside `src/arcade/`, `src/world/` and `src/App.tsx`.** Stale control text also exists in `src/ui/flowStrings.ts` (`controls`, `help`, EN and ES) and `src/ui/CabinetMenu.tsx` (which already accepts W/S and arrows). These are outside the authorized scope. Requirement 5.4 covers them as optional and conditional on user approval.
17. **A17. Source-text tests on `App.tsx`.** Several `src/App.*.test.ts` files read `App.tsx` as text and assert patterns (for example `App.lazyWorld.test.ts` requires `./world/WorldScene` to remain a single lazy import). Edits to `App.tsx` must keep those tests passing.

## Requirements

### Requirement 1: Shared WASD and Arrow Key normalization

**User Story:** As a player, I want WASD and the Arrow Keys to be interchangeable in every arcade game, so that I can use whichever hand position I prefer.

#### Acceptance Criteria

1. WHEN a keyboard event has `code` equal to KeyW, KeyA, KeyS, KeyD, ArrowUp, ArrowLeft, ArrowDown or ArrowRight, THE Arcade_Input_Normalizer SHALL return the direction up, left, down, right, up, left, down or right respectively, regardless of `key`.
2. WHEN a keyboard event has a `code` that is not a Nav_Key and a `key` equal to `w`, `a`, `s` or `d` in either letter case, THE Arcade_Input_Normalizer SHALL return the direction up, left, down or right respectively.
3. WHEN a keyboard event matches no Nav_Key rule, THE Arcade_Input_Normalizer SHALL return `none`.
4. WHEN a keyboard event has Ctrl, Alt or Meta pressed, THE Arcade_Input_Normalizer SHALL return `none`.
5. THE Arcade_Input_Normalizer SHALL be a pure function with no DOM, timer, storage or global access.
6. THE Arcade_Input_Normalizer SHALL reside in `src/arcade/shared/` and import nothing from `src/world/` or `src/memories/`.
7. FOR ALL events with `code` in {KeyW, KeyA, KeyS, KeyD}, THE Arcade_Input_Normalizer SHALL return the same direction as the event with the matching arrow `code` (WASD and Arrow equivalence property).

### Requirement 2: SNAKE.EXE WASD and Arrow Keys

**User Story:** As a player, I want to steer the snake with WASD or the Arrow Keys, so that I am not limited to the arrow cluster.

#### Acceptance Criteria

1. WHEN a non-repeated keydown for any Nav_Key occurs while Snake_Game has focus and no browser modifier is held, THE Snake_Game SHALL apply the turn for the normalized direction through the same code path as the existing arrow keys, including the reversal rule and input queue.
2. WHEN Snake_Game handles a Nav_Key keydown, THE Snake_Game SHALL call `preventDefault()` on that event.
3. THE Snake_Game SHALL keep Enter as start, Space as finale skip, and all existing arrow-key behavior unchanged.
4. WHEN Escape is pressed, THE Snake_Game SHALL neither consume nor `preventDefault()` the event, so that the Arcade_Host can exit.
5. WHEN the window blurs or the document becomes hidden, THE Snake_Game SHALL clear its held-key state.
6. WHERE the language is English, THE Snake_Game SHALL show "WASD / ARROWS" in the control hint texts `keysPlate` ("MOVE: WASD / ARROWS  START: ENTER"), `keysPlateMoveOnly`, `overlay.readyMove`, `status.ready` and `boardLabel`.
7. WHERE the language is Spanish, THE Snake_Game SHALL show "WASD / FLECHAS" in the same control hint texts ("MOVER: WASD / FLECHAS  INICIAR: INTRO").
8. THE Snake_Game SHALL display the updated `keysPlate` text without truncation or overflow in the cabinet layout, verified by the existing `hostLayout.test.ts` extended with the new strings.

### Requirement 3: UNKNOWN OPPONENT WASD, Arrow Keys and attack aliases

**User Story:** As a player, I want to move and jump with WASD or the Arrow Keys and to attack with J/K/L, Z/X/C or 1/2/3, so that the controls fit my keyboard.

#### Acceptance Criteria

1. WHEN KeyA or ArrowLeft is pressed, THE Unknown_Opponent_Game SHALL hold the `left` action; WHEN KeyD or ArrowRight is pressed, THE Unknown_Opponent_Game SHALL hold the `right` action.
2. WHEN KeyW or ArrowUp is pressed, THE Unknown_Opponent_Game SHALL hold the `jump` action.
3. WHEN KeyJ, KeyZ, Digit1 or Numpad1 is pressed, THE Unknown_Opponent_Game SHALL hold the `quick` action; WHEN KeyK, KeyX, Digit2 or Numpad2 is pressed, THE Unknown_Opponent_Game SHALL hold the `heavy` action; WHEN KeyL, KeyC, Digit3 or Numpad3 is pressed, THE Unknown_Opponent_Game SHALL hold the `block` action.
4. WHEN a bound key is released, THE Unknown_Opponent_Game SHALL release its action only if no other physical key bound to that action is still held and the pointer source is not holding it.
5. WHEN two keys bound to the same action are pressed in sequence, THE Unknown_Opponent_Game SHALL produce exactly one attack or jump edge in the engine for that action.
6. WHEN an auto-repeat keydown arrives for a key that is not currently held, THE Unknown_Opponent_Game SHALL ignore it, as it does today.
7. WHEN the window blurs, the document becomes hidden, the game pauses, or the run is retried or disposed, THE Unknown_Opponent_Game SHALL release every held action from every key.
8. THE Unknown_Opponent_Game SHALL keep Enter as start, Space as victory skip, and the clickable on-screen joystick and action buttons working with the same OR-merge rule as today.
9. WHEN a bound key is handled and no Ctrl, Alt or Meta is held, THE Unknown_Opponent_Game SHALL call `preventDefault()`; THE Unknown_Opponent_Game SHALL NOT bind or `preventDefault()` KeyS or ArrowDown (Assumption A3).
10. WHEN Escape is pressed, THE Unknown_Opponent_Game SHALL neither consume nor `preventDefault()` the event.
11. THE Unknown_Opponent_Game SHALL update `controlsHint` (EN and ES), the joystick aria label and the panel key labels to list A/D or ←/→ for movement, W or ↑ for jump, and J/Z/1, K/X/2, L/C/3 for quick, heavy and block, within the existing layout.

### Requirement 4: DEAD FREQUENCY WASD, Arrow Keys and fine tuning

**User Story:** As a player, I want to tune the radio with A/D or the Left and Right arrows, and fine-tune with W/S or Up and Down, so that I can lock the signal without the mouse.

#### Acceptance Criteria

1. WHEN KeyA or ArrowLeft is pressed during the tuning phase, THE Dead_Frequency_Game SHALL lower the tuner by `tuningStep` (1 Tuning_Unit, 0.1 MHz); WHEN KeyD or ArrowRight is pressed, THE Dead_Frequency_Game SHALL raise the tuner by `tuningStep`.
2. WHILE either Shift key is held, THE Dead_Frequency_Game SHALL change the A, D, ArrowLeft and ArrowRight step to `tuningLargeStep` (10 Tuning_Units, 1.0 MHz).
3. WHEN KeyW or ArrowUp is pressed during the tuning phase, THE Dead_Frequency_Game SHALL raise the tuner by exactly 1 Tuning_Unit (0.1 MHz); WHEN KeyS or ArrowDown is pressed, THE Dead_Frequency_Game SHALL lower the tuner by exactly 1 Tuning_Unit, and Shift SHALL NOT change those steps (Assumption A6).
4. WHEN the tuning knob has focus and an ArrowUp or ArrowDown keydown occurs, THE Dead_Frequency_Game SHALL apply exactly one step for that keydown.
5. WHEN KeyA, KeyD, KeyW or KeyS is pressed while the tuning knob has focus, THE Dead_Frequency_Game SHALL apply exactly one step for that keydown.
6. WHEN an auto-repeat tuning keydown arrives, THE Dead_Frequency_Game SHALL apply a further step, as it does today for the arrow keys.
7. IF a tuning key is pressed outside the tuning phase or while the game is paused, THEN THE Dead_Frequency_Game SHALL leave the tuner unchanged.
8. THE Dead_Frequency_Game SHALL keep mouse knob dragging, PageUp, PageDown, Digit/Numpad 1-4, Backspace, C, R, Enter and Space behavior unchanged.
9. WHEN a Nav_Key is handled and no Ctrl, Alt or Meta is held, THE Dead_Frequency_Game SHALL call `preventDefault()`.
10. WHEN Escape is pressed, THE Dead_Frequency_Game SHALL neither consume nor `preventDefault()` the event.
11. WHERE the language is English, THE Dead_Frequency_Game SHALL update the top control bar hint (`dfText.controls`) to start with "Knob: drag, A/D, or ← → (Shift = big steps) · W/S or ↑ ↓ = fine 0.1 MHz", followed by the existing tone and edit hints.
12. WHERE the language is Spanish, THE Dead_Frequency_Game SHALL show the Spanish equivalent of Criterion 11 in `dfText.controls`.
13. THE Dead_Frequency_Game SHALL update the English and Spanish ready-screen how-to lines in `DeadFrequencyView.tsx` to mention A/D and W/S in addition to the arrow keys.

### Requirement 5: Arcade input verification and shared constraints

**User Story:** As a maintainer, I want unit tests for every new binding and unchanged architecture boundaries, so that the input changes can be trusted and later changes do not regress them.

#### Acceptance Criteria

1. THE test suite in `src/arcade/` SHALL include, for each Arcade_Game, a test that dispatches W, A, S and D (as `code` and, separately, as lower- and upper-case `key`) and asserts the same effect as the corresponding arrow key; for Unknown_Opponent_Game the test SHALL assert W, A, D only and SHALL assert S has no effect (Assumption A3).
2. THE test suite SHALL include a property-based test for the WASD and Arrow equivalence property of Requirement 1.7 and a test that any sequence of key presses and releases ending with every key released leaves no held action (no stuck keys).
3. THE test suite SHALL include a test for each Arcade_Game that Escape is not `preventDefault()`-ed and not forwarded as a gameplay action.
4. WHERE the user also authorizes `src/ui/`, THE Arcade_Host texts in `src/ui/flowStrings.ts` (`controls` and `help` for snake, shadow and dead, EN and ES) SHALL list the same keys as Requirements 2, 3 and 4.
5. THE changes under `src/arcade/` SHALL keep `src/arcade/boundary.test.ts` passing and SHALL NOT import from `src/world/` or `src/memories/`.
6. THE changes SHALL NOT write persistent state, SHALL NOT call `localStorage`, and SHALL NOT touch `src/core/gameReducer.ts` or `src/core/contracts.ts`.
7. THE new and changed user-visible texts SHALL exist in both English and Spanish, and all code, comments and test names SHALL be in English.

### Requirement 6: Smooth mouse look

**User Story:** As a player, I want mouse look to glide without micro-stutter and without feeling sluggish, so that camera motion feels polished.

#### Acceptance Criteria

1. WHEN the Player_Rig receives a mouse delta and Reduced_Motion is off, THE Player_Rig SHALL add the delta to the Target_Look only and SHALL move the Rendered_Look toward the Target_Look with factor `1 - exp(-Mouse_Look_Lambda * dt)`, using `dampAngle` for yaw and `dampScalar` for pitch.
2. THE Mouse_Look_Lambda SHALL be a named exported constant in `src/world/logic/constants.ts` with a value from 46 to 92 (the Rendered_Look covers 90% of a step in 25 ms to 50 ms).
3. FOR ALL frame times dt of 1/30, 1/60 and 1/144 s, a constant Target_Look with no new input SHALL reduce the remaining yaw and pitch gap to the initial gap times `exp(-Mouse_Look_Lambda * t)` within 1e-9 rad after `t` seconds (frame-rate independence).
4. WHEN no input arrives for 0.5 s, THE Player_Rig SHALL bring the Rendered_Look to the Target_Look within 1e-3 rad.
5. WHILE Reduced_Motion is on, THE Player_Rig SHALL set the Rendered_Look equal to the Target_Look on every frame (alpha 1).
6. THE Player_Rig SHALL keep the per-event ±120 px clamp (`clampLookComponent`), the drop of the first `mousemove` after each lock transition, and the 500 px per-frame validity limit unchanged.
7. WHEN input is cleared (blur, pointer-lock change, `CLEAR_INPUT`, `clearEpoch` change), THE Player_Rig SHALL set the Rendered_Look equal to the Target_Look and SHALL NOT glide afterwards.
8. WHILE the input mode is `inspecting`, THE Player_Rig SHALL leave both the Rendered_Look and the Target_Look unchanged and SHALL NOT consume mouse deltas.
9. THE keyboard look keys I, J, K and L SHALL keep `KEY_LOOK_DEG_PER_SEC` = 90 and `LOOK_SMOOTHING_LAMBDA` = 42, and keyboard-only `stepPlayer` results SHALL equal the pre-change results for the same inputs (golden test).
10. WHEN mouse and keyboard look are active in the same frame, THE Player_Rig SHALL apply both to the Target_Look and keep the keyboard difference in flight, as it does today.
11. THE change SHALL update the tests, source comments and documentation that state "mouse look is 1:1" (Assumption A8), including `playerStep.test.ts`, `constants.ts`, `playerStep.ts` and `usePlayerRig.ts`.
12. THE camera SHALL never receive roll: `camera.rotation.z` SHALL remain 0.

### Requirement 7: Zero per-frame allocation in the camera and player path

**User Story:** As a player, I want steady frame times, so that garbage collection pauses never cause visible stutter during look and walk.

#### Acceptance Criteria

1. WHILE the world runs in steady state, THE Player_Rig SHALL perform each frame's look, velocity and position update without creating new `Look`, `Vec2`, mouse-delta or step-result objects (Assumption A15).
2. THE Player_Rig SHALL reuse the same persistent position, look, target look, velocity and mouse-delta objects across frames, verified by an object-identity test over at least 600 simulated frames.
3. THE pointer-lock module SHALL provide a way to read the accumulated mouse delta into a caller-owned object without allocating, and SHALL keep the existing allocating `consumeMouseDelta` behavior for current callers and tests.
4. THE pure `stepPlayer` function SHALL keep its current inputs and outputs so that existing callers and tests pass, and the allocation-free path SHALL produce results equal to `stepPlayer` for the same inputs, verified by a differential test over randomized inputs.
5. THE `EndingCinematic` Frame_Callback SHALL NOT create the `target` object literal per frame.
6. THE `TapeBeacon`, `FriendFigure`, `ArcadeToken`, `PhysicalTape` and `ForJBox` Frame_Callbacks SHALL continue to evaluate no `new` expression and no object or array literal.
7. THE test suite SHALL include a static scan over `src/world/` that fails when a Frame_Callback body contains a `new` expression or an object or array literal, and the scan SHALL list any exception in an explicit allow-list with a written reason.
8. WHILE the `MemoryShiftDriver` animates a shift, THE `MemoryShiftDriver` Frame_Callback and `applyShift` SHALL NOT create new color, palette or vector objects per frame, or each such allocation SHALL appear in the allow-list of Criterion 7 with a reason (Assumption A13).

### Requirement 8: Pause background animation during Station_Overlays

**User Story:** As a player, I want the hidden 3D room to stop working while a full-screen station is open, so that the TV, VCR and arcade games run smoothly.

#### Acceptance Criteria

1. WHILE a Station_Overlay is active, THE World_Scene SHALL render the canvas with `frameloop="demand"`.
2. WHILE a Station_Overlay is active, THE World_Scene SHALL execute no Frame_Callback other than frames explicitly requested by `invalidate()` for a state change (Assumption A11).
3. WHILE a Station_Overlay is active, THE `Effects` component SHALL NOT call `invalidate()` from its Frame_Callback.
4. WHEN a Station_Overlay closes, THE World_Scene SHALL resume the `always` frame loop and the first resumed frame SHALL move no object by more than `DT_MAX` (0.1 s) of animation, so that no catch-up jump occurs.
5. WHEN a Station_Overlay closes, THE Player_Rig SHALL snap the Rendered_Look to the Target_Look and zero velocity (existing `snap` behavior), verified by a test.
6. WHILE an Archive Document Card is open inside the world, THE World_Scene SHALL keep the frame loop running, because the card is not a Station_Overlay (Assumption A10).
7. THE `onAudioTick` behavior of `Effects` SHALL remain as it is today (Assumption A12).
8. THE test suite SHALL include a test that mounts the world with mocked `@react-three/fiber`, sets `inputEnabled` to false, and asserts the canvas receives `frameloop="demand"` and that a counting Frame_Callback is not invoked without `invalidate()`.

### Requirement 9: Stable props and no unneeded re-renders

**User Story:** As a player, I want the React layer to stay idle while I look around, so that the camera never competes with React rendering.

#### Acceptance Criteria

1. WHILE the player rotates the camera with the mouse or with I, J, K and L, THE World_Scene SHALL NOT re-render, verified by a render-count test that extends `mouseLookPerf.test.ts` to keyboard look.
2. WHEN `App_Shell` re-renders with no change in any world-relevant prop value, THE World_Scene SHALL NOT re-render.
3. THE App_Shell SHALL pass `onInspect`, `onArcadeInspect` and `onWorldPropInteract` to the World_Scene with stable identities across renders (for example `useCallback` or a latest-callback ref) while calling the current handler logic.
4. THE World_Scene export SHALL be wrapped so that an unchanged prop set skips rendering.
5. THE `WorldInteractive` component SHALL compute the `lampsOn` count with a memoized or constant-time expression instead of evaluating `DESK_LAMPS.map(...)` on every render.
6. THE App_Shell SHALL keep `./world/WorldScene` as a single lazy import and SHALL keep every existing `src/App.*.test.ts` passing (Assumption A17).
7. WHEN the world-relevant props change, THE World_Scene SHALL re-render and show the new state, verified by a test.

### Requirement 10: 3D budgets and architectural guardrails stay unchanged

**User Story:** As a maintainer, I want the performance budgets and the module boundaries to hold, so that the polish work cannot regress the scene.

#### Acceptance Criteria

1. THE change SHALL keep the scene at 19,878 triangles (limit 20,000; strict runtime 19,836), 415 draw calls (limit 425), 4 lights, 33 textures and 8,208,061 bytes of texture memory (limit 8 MiB = 8,388,608 bytes), as measured by the Scene_Budget_Suite.
2. THE change SHALL NOT edit `budgetBaseline.ts` constants, and SHALL NOT add, remove or change any mesh, geometry, light, texture or material.
3. THE change SHALL keep every test in the Scene_Budget_Suite, `src/world/boundary.test.ts` and `src/memories/sceneScope.test.ts` passing.
4. THE change SHALL add no direct import between `src/world/` and `src/arcade/`; THE App_Shell and `src/core/` SHALL remain the only integration points.
5. THE change SHALL NOT modify `src/core/contracts.ts`, `package.json`, `package-lock.json` or `vite.config.ts`.
6. THE change SHALL add no external asset, font, image, audio file or dependency, and `docs/THIRD_PARTY_ASSETS.md` SHALL need no new entry.
7. WHEN the change is complete, THE project SHALL pass `npm run typecheck`, `npm test` and `npm run build` with zero errors and zero `[css-syntax-error]` warnings in the build output.
8. THE documentation of this feature SHALL label each item as planned, prototype or tested, and SHALL NOT state that an unimplemented item works.
