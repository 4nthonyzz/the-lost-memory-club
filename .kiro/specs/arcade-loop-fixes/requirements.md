# Requirements Document

## Introduction

This spec fixes four defects in the Core Memory Loop of "The Lost Memory Club" (branch `feature/vhs-memory-system`) and redesigns the cabinet menu as a retro CRT title screen. The fixes are: the unreachable `token-couch` and duplicate token pickup, cabinet unlock when the Polaroid is captured before the clue, corridor snagging and stuck movement keys after modals, and a Retry flow that returns to the menu. Root causes are verified in code during the implementation tasks.

## Glossary

- **Game**: The Lost Memory Club React/TypeScript application.
- **Reducer**: `gameReducer` in `src/core/gameReducer.ts`, the only writer of persistent GameState.
- **Layout**: `src/world/layout/roomLayout.ts`, which defines pickup placements and colliders.
- **Token**: A collectible (`token-filing-a`, `token-filing-b`, `token-couch`) that increments the token counter.
- **Clue**: The event `CLUE_FOUND` recorded for a VHS tape.
- **Polaroid**: The photo recorded by `PHOTO_CAPTURED` for a VHS tape.
- **Cabinet**: An arcade cabinet linked to a tape: SNAKE.EXE (Maya), LAST EXIT (Leo), DEAD FREQUENCY (Sam).
- **CabinetMenu**: The `src/ui/CabinetMenu.tsx` title screen shown before a Cabinet run.
- **Modal**: One of CabinetMenu, ArcadeCabinets, VhsPlayer, EndingScreen.
- **Reduced_Distortion**: The existing accessibility option that limits flicker and scanline effects.
- **Budgets**: 19,988 of 20,000 triangles, 403 draw calls, 4 lights, 32 textures.

## Requirements

### Requirement 1: Global constraints

**User Story:** As a maintainer, I want every change to respect project guardrails, so that the MVP stays stable.

#### Acceptance Criteria

1. THE Game SHALL provide all new UI text in English and Spanish, with English as the default.
2. THE Game SHALL make every new or changed control operable by keyboard.
3. WHILE Reduced_Distortion is enabled, THE Game SHALL disable flicker and scanline animation in every new or changed visual.
4. THE Reducer SHALL remain the only writer of persistent GameState.
5. THE Game SHALL keep the `src/core/contracts.ts` event payloads and the `ARCADE_WON` contract unchanged.
6. THE `src/world` module SHALL import nothing from `src/ui`, `src/memories`, `src/arcade` or `src/core/cabinetStatus`.
7. THE `src/ui` module SHALL import nothing from `src/arcade`, `src/world` or `src/memories`.
8. THE Game SHALL include automated tests with each changed feature.
9. THE Game SHALL keep all existing tests, `src/world/boundary.test.ts` and the Budgets passing.
10. THE Game SHALL add no 3D geometry, lights or WebGL textures, and SHALL leave `package.json`, the lock file and `vite.config.ts` unchanged.
11. THE Game SHALL build with zero `[css-syntax-error]` warnings.

### Requirement 2: Token reachability and single pickup

**User Story:** As a player, I want every token to be reachable and collected once, so that the token counter is correct.

#### Acceptance Criteria

1. THE Layout SHALL place `token-couch` flush on an unobstructed surface with a walkable straight approach that does not intersect the `abandoned-chair` collider.
2. WHEN the `token-couch` location wording changes, THE Game SHALL update its English and Spanish text in `src/ui/flowStrings.ts`.
3. THE Layout SHALL keep the existing `pickupPlacement` and `tokenFilingB` lamp-priority tests passing.
4. WHEN a Token is collected, THE Game SHALL remove that Token from the world and exclude it from interaction targeting.
5. IF a collect event arrives for a Token that is already collected, THEN THE Reducer SHALL leave the token counter unchanged.
6. THE Reducer SHALL increment the token counter at most once per Token.

### Requirement 3: Capture order unlock

**User Story:** As a player, I want the cabinet to unlock whichever of clue or Polaroid I get first, so that I never need to replay.

#### Acceptance Criteria

1. WHEN both the Clue and the Polaroid for a tape are recorded, THE Reducer SHALL unlock the linked Cabinet in the same state transition that records the second of them.
2. WHEN `PHOTO_CAPTURED` occurs before `CLUE_FOUND` for a tape, THE Reducer SHALL retain the Polaroid and unlock the Cabinet when `CLUE_FOUND` occurs.
3. WHEN `CLUE_FOUND` occurs before `PHOTO_CAPTURED` for a tape, THE Reducer SHALL unlock the Cabinet when `PHOTO_CAPTURED` occurs.

### Requirement 4: Corridor and input reset

**User Story:** As a player, I want smooth walking and no stuck keys, so that I can move freely after a minigame.

#### Acceptance Criteria

1. THE Layout SHALL reduce non-visual collision padding around the reception desk, couch and main walkway without changing any mesh or triangle count.
2. THE Layout SHALL keep each collider covering its visible mesh within the existing `routeSmoothness` tolerance.
3. WHEN the player walks a route through the desk, TV/VCR, couch and shelves, THE Game SHALL complete the route without a movement stall.
4. WHEN a Modal closes, THE Game SHALL clear all held movement keys.

### Requirement 5: CRT CabinetMenu

**User Story:** As a player, I want a themed arcade title screen for each cabinet, so that starting a run feels like using a real machine.

#### Acceptance Criteria

1. THE CabinetMenu SHALL render using CSS and inline SVG only, with no 3D or WebGL.
2. THE CabinetMenu SHALL show a per-Cabinet theme and emblem: green phosphor with a pixel snake for SNAKE.EXE, crimson and amber with a labyrinth and shadow figure for LAST EXIT, and cyan and amber with an oscilloscope waveform for DEAD FREQUENCY.
3. THE CabinetMenu SHALL show a START button and an EXIT button.
4. IF the previous run on the Cabinet was lost, THEN THE CabinetMenu SHALL label the first button RETRY.
5. THE CabinetMenu SHALL show the friend rescue status badge, an objective and controls summary, and the token count.
6. WHEN the player presses Up, Down, W or S, THE CabinetMenu SHALL move the selection between the buttons.
7. WHEN the player presses Enter, THE CabinetMenu SHALL activate the selected button.
8. WHEN the player clicks a button, THE CabinetMenu SHALL activate that button.
9. WHEN the player presses Escape, THE CabinetMenu SHALL activate EXIT.
10. WHEN the player loses a run or clicks Retry, THE Game SHALL show the CabinetMenu in the Retry state instead of starting gameplay.
11. THE Game SHALL keep token spend, `ARCADE_WON`, `ARCADE_FAILED` and the `src/arcade` boundary unchanged.

### Requirement 6: Verification

**User Story:** As a maintainer, I want proof that the fixes work, so that the submission claims only tested behaviour.

#### Acceptance Criteria

1. THE Game SHALL include tests for single-pickup enforcement, `PHOTO_CAPTURED` before `CLUE_FOUND` unlock, `token-couch` reachability, and CabinetMenu loss/retry with keyboard navigation.
2. WHEN `npm run typecheck`, `npm test` and `npm run build` run, THE Game SHALL finish with zero errors and zero CSS warnings.
