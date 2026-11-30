# Requirements Document

## Introduction

The Lost Memory Club pairs three VHS tapes with three arcade cabinets through `ACT_LINKS` in `src/core/progression.ts`: Tape 01 (`tape-001`) unlocks `SNAKE.EXE` and is Maya's memory, Tape 02 (`tape-002`) unlocks `LAST EXIT / SHADOW FIGHT` and is Leo's memory, Tape 03 (`tape-003`) unlocks `DEAD FREQUENCY` and is Sam's memory. This mapping is confirmed by `src/memories/storyFlow.ts` (`objectiveLine`, which names Maya/Leo/Sam for acts 1/2/3) and by `src/ui/flowStrings.ts` (`arcade.lockedBy`, which names Maya/Leo/Sam's Polaroids for the same acts). No mismatch with the code's truth was found during analysis; this document and its design use that confirmed mapping throughout.

This feature adds three small, related improvements without changing any persisted field or event payload:

1. **Story context in the existing VHS/archive UI.** Short, reused lines that make the Maya/Leo/Sam/cabinet connection scannable in the tape shelf, memory journal or tape pickup overlay, without a new modal.
2. **Per-cabinet rescue status.** A pure, read-only selector in `src/core/` that derives a `locked` / `ready` / `rescued` status (with a typed lock reason) for each of the three cabinets from existing `GameState`, reusing the existing unlock rule rather than re-deriving it. The status is surfaced in the arcade cabinet list, the arcade inspect/lock flow, and (through an App-supplied string, with no new import) the world's own cabinet prompt. `src/arcade/README.md` gains an integration note for the arcade module owner.
3. **Lamp-prompt and tape-pickup clarity in the 3D world.** `token-filing-b` moves off the reception desk so it can never block either desk lamp's `E` prompt from any reachable, eligible pose, and its pickup text is updated to match its new location. VHS tape pickup feedback is confirmed to already name `[E] / [F] Use TV & VCR` / `[E] / [F] Usar TV y VCR`, and is adjusted only if a gap is found.

## Glossary

- **GameState**: The persistent save shape defined in `src/core/contracts.ts`, written only by `gameReducer`.
- **ACT_LINKS**: The ordered list in `src/core/progression.ts` pairing each tape id, clue id and arcade `gameId` into one of three acts.
- **Cabinet**: One of the three arcade stations identified by a `gameId` (`SNAKE_GAME_ID`, `SHADOW_FIGHT_GAME_ID`, `DEAD_FREQUENCY_GAME_ID`).
- **CabinetStatus**: The derived state of one Cabinet: `'locked'`, `'ready'` or `'rescued'`.
- **CabinetRescueState**: The full derived record for one Cabinet: its `gameId`, friend name, `CabinetStatus`, and (when locked) a typed `LockReason`.
- **LockReason**: One of `'missing-tape'`, `'missing-clue'`, `'missing-polaroid'`, `'previous-cabinet'`, identifying which `canUnlockArcade` condition is unmet.
- **Friend**: The character tied to a Cabinet's act: Maya (act 1), Leo (act 2), Sam (act 3).
- **Rescue_Status_Selector**: The new pure module `src/core/cabinetStatus.ts` exporting `cabinetStatuses` and `cabinetStatus`.
- **token-filing-b**: The world-local collectible token currently placed on the reception desk top, defined in `PICKUP_PLACEMENT` (`src/world/layout/roomLayout.ts`).

## Requirements

### Requirement 1: Story and character context in the existing UI

**User Story:** As a player, I want to understand who Maya, Leo and Sam are and which tape and cabinet belong to each of them, so that the memory-rescue goal of each cabinet is clear without breaking the horror pacing.

#### Acceptance Criteria

1. THE Lost_Memory_Club SHALL associate Tape 01 with Maya and `SNAKE.EXE`, Tape 02 with Leo and `LAST EXIT / SHADOW FIGHT`, and Tape 03 with Sam and `DEAD FREQUENCY`, consistent with `ACT_LINKS` order and the existing `objectiveLine` and `arcade.lockedBy` text.
2. WHEN the tape shelf, the memory journal or the tape pickup overlay renders an item for one of the three tapes, THE Lost_Memory_Club SHALL show a one-line reference to that tape's Friend, reusing existing lore text where an equivalent line already exists.
3. THE Lost_Memory_Club SHALL present the Friend reference as a short, static line, not as a new modal, popup or additional interaction step.
4. THE Lost_Memory_Club SHALL provide the Friend reference line in both English and Spanish, matching the explicit-language behavior already used by `getFlowStrings` and `getPlayerStrings`.
5. WHERE the Friend reference text is net-new copy rather than reused lore, THE Lost_Memory_Club SHALL keep its tone consistent with the existing psychological-horror narration (first person, understated, no jump-scare language).

### Requirement 2: Per-cabinet rescue status

**User Story:** As a player, I want to see whether each cabinet's memory is still missing, ready to attempt, or already rescued, so that I know my progress toward saving Maya, Leo and Sam.

#### Acceptance Criteria

1. THE Rescue_Status_Selector SHALL derive a CabinetRescueState for each of the three Cabinets purely from an existing GameState, without reading or writing LocalStorage and without adding any field to GameState or any new GameEvent.
2. WHEN a Cabinet's tape has not been collected, its clue has not been discovered, or its Polaroid has not been captured in the given GameState, THE Rescue_Status_Selector SHALL report that Cabinet's CabinetStatus as `'locked'` with the LockReason that names the first unmet condition, in the same order `canUnlockArcade` checks them.
3. WHEN a Cabinet's previous Cabinet in act order has not been completed in the given GameState, THE Rescue_Status_Selector SHALL report that Cabinet's CabinetStatus as `'locked'` with LockReason `'previous-cabinet'`, provided its own tape, clue and Polaroid conditions are already met.
4. WHEN every condition `canUnlockArcade` checks for a Cabinet is satisfied in the given GameState and that Cabinet's `gameId` is not in `completedArcades`, THE Rescue_Status_Selector SHALL report that Cabinet's CabinetStatus as `'ready'`.
5. WHEN a Cabinet's `gameId` is already present in `completedArcades` in the given GameState, THE Rescue_Status_Selector SHALL report that Cabinet's CabinetStatus as `'rescued'`.
6. THE Rescue_Status_Selector SHALL classify a Cabinet as `'locked'` or `'ready'` identically to what `canUnlockArcade` reports for that GameState and `gameId`, with no divergent or duplicated unlock rule.
7. THE Lost_Memory_Club SHALL provide localized label text for each CabinetStatus: a locked cabinet shows its existing lock-reason copy, a ready cabinet shows "Not yet rescued" / "Aún sin rescatar", and a rescued cabinet shows "Memory recovered — <Friend> rescued" with the Friend's name substituted, in both English and Spanish.
8. THE ArcadeCabinets component SHALL display the CabinetStatus label for each of the three cabinet list items.
9. WHEN the player inspects or attempts to interact with an arcade station, THE Lost_Memory_Club SHALL make the shown lock or readiness explanation consistent with that Cabinet's CabinetRescueState from the Rescue_Status_Selector.
10. WHERE the world-local cabinet interaction prompt names a Cabinet's rescue status, THE WorldScene component SHALL receive that status text as a string prop supplied by the App shell, and SHALL NOT import `src/core/cabinetStatus.ts`, `src/ui/` or `src/arcade/` to compute it itself.
11. THE Lost_Memory_Club SHALL document the Rescue_Status_Selector's exported API and its read-only, derived nature in `src/arcade/README.md`, for the arcade module's own developer to consume without altering `src/core/` rules.

### Requirement 3: Lamp focus and tape-to-VCR guidance

**User Story:** As a player, I want the desk lamps and the collectible token to never compete for the same `E` prompt, and I want a clear reminder to take a picked-up tape to the TV and VCR, so that interacting with world objects feels precise and the next step is always obvious.

#### Acceptance Criteria

1. THE Lost_Memory_Club SHALL place `token-filing-b` on a surface other than the reception desk, flush on that surface's top, clear of every lamp, station and other interactable, and reachable from a walkable cell.
2. THE Lost_Memory_Club SHALL keep `token-filing-b` and every other collectible at least their currently required minimum separation apart, and clear of every other collectible's own footprint.
3. FOR any reachable player pose within `desk-lamp-left`'s or `desk-lamp-right`'s eligible targeting distance and cone where that lamp is the target in the absence of any token, THE targeting logic SHALL still resolve that lamp as the target once `token-filing-b` is relocated.
4. THE Lost_Memory_Club SHALL keep `token-filing-b` targetable by `F` from at least one walkable, reachable pose after relocation.
5. WHERE the `targeting.test.ts` exclusion of `token` kind from the "does not steal the arcade stations…" pick filter becomes unnecessary after the relocation, THE test suite SHALL remove that exclusion; WHERE it remains necessary, THE test suite SHALL keep it and record why.
6. THE Lost_Memory_Club SHALL update `token-filing-b`'s English and Spanish pickup/search feedback text in `src/ui/flowStrings.ts` to describe its new surface instead of the reception desk.
7. WHEN a player picks up a VHS tape (`tape-001`, `tape-002` or `tape-003`), THE Lost_Memory_Club SHALL show feedback text that names the TV and VCR action, in the form `[E] / [F] Use TV & VCR` in English and `[E] / [F] Usar TV y VCR` in Spanish, matching the unified VHS station prompt text already defined in `src/world/overlay/InteractionPrompt.tsx`.

### Requirement 4: Verification

**User Story:** As a developer on this project, I want this feature to leave the whole test suite, the type check and the production build clean, so that nothing else in the game regresses.

#### Acceptance Criteria

1. WHEN `npm run typecheck` is run after this feature is implemented, THE Lost_Memory_Club SHALL report zero errors.
2. WHEN `npm test` is run after this feature is implemented, THE Lost_Memory_Club SHALL report all tests passing, with a total test count of at least 1,495.
3. WHEN `npm run build` is run after this feature is implemented, THE Lost_Memory_Club SHALL complete with zero errors and zero `[css-syntax-error]` warnings.
4. THE Lost_Memory_Club SHALL keep `src/world/boundary.test.ts` passing, meaning no file under `src/world/` imports from `src/arcade/`, `src/memories/`, `src/ui/`, or from `src/core/` other than `src/core/contracts.ts`.
5. THE Lost_Memory_Club SHALL keep the existing `src/world/scene/modelDetail.test.ts` triangle and draw-call budgets passing unchanged (19,988 triangles, 403 draw calls, 4 lights, 32 textures).
