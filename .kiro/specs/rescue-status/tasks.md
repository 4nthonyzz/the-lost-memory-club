# Implementation Plan: Rescue Status

## Overview

Convert the feature design into a series of prompts for a code-generation LLM that will implement each step with incremental progress. Make sure that each prompt builds on the previous prompts, and ends with wiring things together. There should be no hanging or orphaned code that isn't integrated into a previous step. Focus ONLY on tasks that involve writing, modifying, or testing code.

One top-level task per requirement area, plus a final verification task. Test sub-tasks are required (not optional with `*`), per the architecture steering rule that tests accompany every feature. No task modifies `src/core/contracts.ts` or `src/core/gameReducer.ts`, and no task adds a cross-peer import between `world`, `arcade`, `memories` and `ui`.

## Tasks

- [x] 1. Add the Friend/story context mapping and surface it in the existing VHS UI
  - [x] 1.1 Add `friendForGame`, `friendForTape` and `tapeFriendLine` to `src/ui/flowStrings.ts`
    - Add the `FriendName` type and `FRIEND_BY_ACT` table, `friendForGame(gameId)`, `friendForTape(tapeId)` and `tapeFriendLine(tapeId, language)` as specified in the design, with complete English and Spanish text for `tapeFriendLine`
    - _Requirements: 1.1, 1.4_
  - [x] 1.2 Render the Friend reference line in the tape shelf and/or memory journal
    - Add the one-line Friend reference to `src/ui/TapeShelf.tsx`'s card (or `src/ui/MemoryJournal.tsx`'s entry, whichever reads most naturally beside the existing title/status line without a new element type or extra interaction step) for each of the three tapes
    - Keep any net-new copy (beyond `tapeFriendLine`) in the existing psychological-horror tone, and reuse existing lore text from `memoryCatalog.ts` where it already names the tape's Friend
    - _Requirements: 1.2, 1.3, 1.5_
  - [x] 1.3 Write a unit test for the fixed Friend/act mapping
    - Assert, for every entry in `ACT_LINKS`, that `friendForGame` and `friendForTape` return Maya/Leo/Sam for acts 1/2/3 respectively (exhaustive over the 3 entries, not sampled)
    - _Requirements: 1.1_
  - [x] 1.4 Write a property test for Friend reference text completeness
    - **Property 2: Friend reference text is non-empty in both languages**
    - **Validates: Requirements 1.4**
  - [x] 1.5 Write a unit test for the rendered Friend reference line
    - Render the updated `TapeShelf` (or `MemoryJournal`) with each of the three tape options and assert the rendered text contains the expected Friend name, in both English and Spanish
    - _Requirements: 1.2, 1.4_

- [x] 2. Add the pure cabinet rescue-status selector in `src/core/`
  - [x] 2.1 Implement `src/core/cabinetStatus.ts`
    - Export `CabinetStatus`, `LockReason`, `CabinetRescueState`, `cabinetStatus(state, gameId)` and `cabinetStatuses(state)` exactly as specified in the design, importing only from `./contracts` and `./progression`
    - Do not modify `contracts.ts` or `gameReducer.ts`; do not read or write LocalStorage from this file
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_
  - [x] 2.2 Write a unit test confirming `cabinetStatus.ts` never touches storage
    - A source-text check (same style as `noLocaleDetection.test.ts`) that `src/core/cabinetStatus.ts` contains no reference to `localStorage`, `sessionStorage` or `indexedDB`
    - _Requirements: 2.1_
  - [x] 2.3 Write a property test for purity and determinism
    - **Property 3: `cabinetStatuses` never mutates its input and is deterministic**
    - **Validates: Requirements 2.1**
  - [x] 2.4 Write a property test for missing-condition lock reasons
    - **Property 4: Missing-condition lock reasons follow `canUnlockArcade`'s own check order**
    - **Validates: Requirements 2.2**
  - [x] 2.5 Write a property test for the previous-cabinet lock reason
    - **Property 5: Previous-cabinet lock reason**
    - **Validates: Requirements 2.3**
  - [x] 2.6 Write a property test tying the selector to `canUnlockArcade`
    - **Property 6: `cabinetStatus`'s locked/ready classification matches `canUnlockArcade`**
    - **Validates: Requirements 2.4, 2.6**
  - [x] 2.7 Write a property test for completed cabinets
    - **Property 7: Completed cabinets are always rescued**
    - **Validates: Requirements 2.5**

- [x] 3. Checkpoint — ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 4. Add localized status labels and wire them into the arcade UI
  - [x] 4.1 Add `cabinetStatusLabel` to `src/ui/flowStrings.ts`
    - Implement `cabinetStatusLabel(rescue, language)` exactly as specified in the design, reusing the existing `arcade.lockedBy(act)` copy for `'locked'` and adding the new `'ready'` ("Not yet rescued" / "Aún sin rescatar") and `'rescued'` ("Memory recovered — <Friend> rescued" / Spanish equivalent) text
    - _Requirements: 2.7_
  - [x] 4.2 Wire `cabinetStatuses` and `cabinetStatusLabel` into `ArcadeCabinets.tsx` and `App.tsx`
    - In `App.tsx`, compute `const rescueStatuses = cabinetStatuses(state)` once per render and pass it to `ArcadeCabinets` as a new `statuses` prop
    - In `ArcadeCabinets.tsx`, replace the inline `status` computation with a lookup into `statuses` and `cabinetStatusLabel`, keeping the rendered text byte-identical to the current `lockedBy`/`done`/`ready` copy for existing scenarios
    - Keep the arcade inspect/lock flow in `App.tsx` (`handleArcadeInspect`, `interact`) consistent with the same `cabinetStatus` result when explaining why a station cannot be used yet
    - _Requirements: 2.7, 2.8, 2.9_
  - [x] 4.3 Write a property test for status label completeness and the rescued Friend name
    - **Property 8: Status labels are non-empty, and a rescued label names the right Friend**
    - **Validates: Requirements 2.7**
  - [x] 4.4 Write unit tests for the updated `ArcadeCabinets` rendering
    - Render a locked, a ready and a rescued cabinet and assert each shows its expected status label text
    - _Requirements: 2.8_
  - [x] 4.5 Write a unit test for inspect/lock consistency
    - Seed a `GameState` where one cabinet is locked by a missing tape and another by an uncompleted previous cabinet; assert the `App`-level lock notice text and the `ArcadeCabinets` list status text agree for both
    - _Requirements: 2.9_

- [x] 5. Supply the world-local cabinet prompt with an App-computed status string, and document the API for `src/arcade/`
  - [x] 5.1 Pass a rescue-status string from `App.tsx` into `WorldScene` without a new `world` import
    - Add an optional string prop to `WorldSceneProps` (or extend the existing `hudStrings`-style prop) that `App.tsx` fills in using `cabinetStatusLabel`/`cabinetStatus`, following the same pattern already used for `notebookLines` and `hudStrings`
    - Confirm `src/world/WorldScene.tsx` and every file under `src/world/` still import nothing from `src/core/cabinetStatus.ts`, `src/ui/` or `src/arcade/`
    - _Requirements: 2.10_
  - [x] 5.2 Add the integration section to `src/arcade/README.md`
    - Append a clearly marked section describing `cabinetStatuses`/`cabinetStatus`'s exported API, that it is derived and read-only, and how `src/arcade/` code may call it without importing or duplicating any rule from `src/core/progression.ts`
    - _Requirements: 2.11_
  - [x] 5.3 Write a unit test extending the import-boundary scan
    - Extend or add a source-text check (same pattern as `src/world/boundary.test.ts`) confirming no file under `src/world/` imports `cabinetStatus`
    - _Requirements: 2.10_

- [x] 6. Relocate `token-filing-b` off the reception desk and update its pickup text
  - [x] 6.1 Move `token-filing-b`'s `PICKUP_PLACEMENT` entry in `src/world/layout/roomLayout.ts`
    - Add `CRT_STACK` to the `PICKUP_SURFACES` list and change `token-filing-b`'s entry to rest on `crt-stack`'s top at the chosen coordinates, flush on the surface, inside its footprint, clear of every other prop and collectible
    - Re-run the geometric placement analysis for `token-couch`; only change its coordinates if needed to clear the right desk lamp once `token-filing-b` moves (see design notes), keeping it on `shelf-c` level 3 either way
    - _Requirements: 3.1, 3.2_
  - [x] 6.2 Update `token-filing-b`'s EN/ES feedback text in `src/ui/flowStrings.ts`
    - Change `world.searchFeedback['token-filing-b']` in both language tables to describe the new surface instead of "the front edge of the reception desk" / "el borde delantero del mostrador de recepción"
    - _Requirements: 3.6_
  - [x] 6.3 Update `tokenFilingB.test.ts` for the new placement
    - Replace the `(0.85, 1.30)` / `reception-desk` assertions with the new surface and coordinates; update the lamp-priority tests to cover both `desk-lamp-left` and `desk-lamp-right` with zero stolen poses, removing the explanatory comment about the right lamp exclusion since it no longer applies
    - _Requirements: 3.3, 3.4_
  - [x] 6.4 Resolve the `token` exclusion in `targeting.test.ts`'s arcade-station pick filter
    - Determine whether the "does not steal the arcade stations…" test's `kind !== 'token'` exclusion is still needed after relocation; remove it if unnecessary, or keep it with an updated comment explaining why it still applies
    - _Requirements: 3.5_
  - [x] 6.5 Write a property test for desk-lamp protection after relocation
    - **Property 9: Relocating `token-filing-b` never lets a token steal a desk lamp from an eligible pose**
    - **Validates: Requirements 3.3**
  - [x] 6.6 Write a property test for continued reachability of `token-filing-b`
    - **Property 10: `token-filing-b` stays reachable and targetable after relocation**
    - **Validates: Requirements 3.4**
  - [x] 6.7 Verify and, if needed, correct the VHS tape-pickup-to-TV guidance text
    - Confirm `InteractionPrompt.tsx`'s `vhs` prompt and `flowStrings.ts`'s `world.tapePickup` texts already name `[E] / [F] Use TV & VCR` / `[E] / [F] Usar TV y VCR` together with the tape pickup flow; make a minimal text correction only if a gap is found
    - _Requirements: 3.7_
  - [x] 6.8 Write a property test for tape-pickup TV/VCR guidance
    - **Property 11: Tape pickup feedback always names the TV/VCR action**
    - **Validates: Requirements 3.7**

- [x] 7. Final checkpoint — ensure all tests pass
  - Run `npm run typecheck`, `npm test`, and `npm run build`; ensure all tests pass (at least 1,495) and the build reports zero errors and zero `[css-syntax-error]` warnings; confirm `src/world/boundary.test.ts` and `src/world/scene/modelDetail.test.ts`'s triangle/draw-call budgets are unchanged; ask the user if questions arise
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5_

## Notes

- Core implementation tasks are never marked optional; every test sub-task listed above is required, not `*`-marked, per the architecture steering rule to add tests with each feature.
- No task touches `src/core/contracts.ts`, `src/core/gameReducer.ts`, `package.json` or `vite.config.*`.
- Do not commit changes as part of this task execution.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2.1", "6.1"] },
    { "id": 1, "tasks": ["1.2", "1.3", "1.4", "2.2", "2.3", "2.4", "2.5", "2.6", "2.7", "6.2", "6.3", "6.4", "6.5", "6.6", "6.7", "6.8"] },
    { "id": 2, "tasks": ["1.5"] },
    { "id": 3, "tasks": ["3"] },
    { "id": 4, "tasks": ["4.1"] },
    { "id": 5, "tasks": ["4.2"] },
    { "id": 6, "tasks": ["4.3", "4.4", "4.5", "5.1"] },
    { "id": 7, "tasks": ["5.2", "5.3"] },
    { "id": 8, "tasks": ["7"] }
  ]
}
```
