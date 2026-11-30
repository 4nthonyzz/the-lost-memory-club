# Implementation Plan: VHS Capture Clarity

## Overview

Convert the feature design into a series of prompts for a code-generation LLM that will implement each step with incremental progress. Make sure that each prompt builds on the previous prompts, and ends with wiring things together. There should be no hanging or orphaned code that isn't integrated into a previous step. Focus ONLY on tasks that involve writing, modifying, or testing code.

Scope stays inside `src/memories/` and `src/ui/`, with one optional wiring change in `src/App.tsx`. `src/world/**` and `src/core/contracts.ts` are not modified.

## Tasks

- [x] 1. Add pure capture-state and confirmation-copy helpers with EN/ES strings
  - [x] 1.1 Implement the pure helpers and string keys
    - Create `src/memories/captureState.ts` exporting `CAPTURE_LEAD`, `CAPTURE_TAIL`, `isCaptureWindowOpen`, and `shouldShowMissedMessage`, factoring out the window predicate currently inlined in `VhsPlayer.tsx`
    - Create `src/memories/captureCopy.ts` exporting `CaptureConfirmation` and `buildCaptureConfirmation(willUnlockArcade, nextStepHint, language)`
    - Add `anomalyHud`, `captureButton`, `missedAnomaly` keys to `PlayerStrings` in `src/memories/i18n.ts` with complete EN and ES text as specified in the design
    - _Requirements: 1.1, 1.2, 2.1, 2.2, 2.3, 2.4, 3.1, 3.2, 3.7, 5.3_

  - [ ]* 1.2 Write property test for capture window matching
    - **Property 1: Capture window matches the predicate exactly**
    - **Validates: Requirements 1.1, 1.5, 1.6**

  - [ ]* 1.3 Write property test for capture closing the window
    - **Property 2: Capturing always closes the window**
    - **Validates: Requirements 1.6**

  - [ ]* 1.4 Write property test for confirmation unlock claim
    - **Property 3: Confirmation claims ARCADE UNLOCKED only when told to**
    - **Validates: Requirements 2.1, 2.2, 2.4**

  - [ ]* 1.5 Write property test for confirmation hint passthrough
    - **Property 4: Confirmation never fabricates the unlock text when it should show the hint**
    - **Validates: Requirements 2.2, 2.3**

  - [ ]* 1.6 Write property test for the missed-message predicate
    - **Property 5: Missed message is shown exactly for finished, un-captured, Polaroid-bearing tapes**
    - **Validates: Requirements 3.1, 3.3, 3.4, 3.7**

  - [ ]* 1.7 Write property test for missed message staying hidden after capture
    - **Property 6: Missed message is never shown once captured, regardless of replay**
    - **Validates: Requirements 3.3, 3.4**

  - [ ]* 1.8 Write unit tests for boundary examples and string completeness
    - Window lead/tail boundaries, Archive tape never showing the missed message (Property 7 worked example), every new `PlayerStrings` key present in both EN and ES
    - _Requirements: 3.7, 5.3_

- [x] 2. Wire the capture UI, confirmation and missed-message overlay into VhsPlayer
  - [x] 2.1 Implement the overlay elements and styles
    - In `src/memories/VhsPlayer.tsx`, add optional `willUnlockArcade?: boolean` and `nextStepHint?: string` props to `VhsPlayerProps`, replace the inline `captureReady` expression with `isCaptureWindowOpen`, compute a `missed` flag with `shouldShowMissedMessage`, and replace the old `.vhs-capture-prompt` button with the Anomaly_HUD (`aria-live="polite"`) plus a real `.vhs-capture-button` showing `strings.captureButton`, both wired to the existing `capturePhoto` function for both click and Space
    - Build the two-line capture confirmation with `buildCaptureConfirmation` and render it in the existing `role="status"` notice element; render the Missed_Message in its own `role="status"` element when `missed` is true
    - Update `src/memories/VhsPlayer.css` to add `.vhs-anomaly-hud`, `.vhs-capture-button` (with `:focus-visible` outline), and `.vhs-missed-message` styles, plus `.vhs-player--reduced` and `@media (prefers-reduced-motion: reduce)` rules that remove their animations, following the existing `.vhs-notice` pattern
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 1.11, 2.5, 2.6, 2.7, 2.8, 2.9, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 5.2_

  - [ ]* 2.2 Write component tests for the capture prompt and button
    - Button renders only during the open window, disappears on capture or window end, click and Space both trigger exactly one `onPhotoCaptured` call, `aria-live` text matches `anomalyHud`
    - _Requirements: 1.1, 1.3, 1.4, 1.5, 1.6, 1.7, 2.7_

  - [ ]* 2.3 Write component tests for the capture confirmation
    - Confirmation shows `ARCADE UNLOCKED` text when `willUnlockArcade` is true and the hint text otherwise, announced via `role="status"`
    - _Requirements: 2.1, 2.2, 2.4, 2.5, 2.6, 2.8_

  - [ ]* 2.4 Write component tests for the missed-message overlay
    - Message appears at tape end without a captured photo, stays hidden if already captured (including on replay), disappears when playback restarts
    - _Requirements: 3.1, 3.3, 3.4, 3.5, 3.6_

  - [ ]* 2.5 Write component tests for reduced-distortion behavior
    - `.vhs-player--reduced` modifier class present on the HUD, button and missed-message elements; capture flash skipped when reduced
    - _Requirements: 1.9, 1.10, 2.9, 3.8_

- [x] 3. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 4. Wire App.tsx to supply the unlock/hint props and check the production build for CSS syntax warnings
  - [x] 4.1 Wire the props and run the CSS syntax warning check
    - In `src/App.tsx`, inside the `station === 'vhs' && deckTape` render branch, compute `willUnlockArcade` by looking up the `ACT_LINKS` entry for `deckTape.id` and running the existing `canUnlockArcade` against the state produced by simulating the `PHOTO_CAPTURED` event with `gameReducer`, compute `nextStepHint` with the existing `objectiveLine(state, language)`, and pass both as new props to `VhsPlayerBoundary`
    - Run `npm run build`, capture any `[css-syntax-error]` warnings and their source files; fix any found in `src/memories/` or `src/ui/` stylesheets using valid 6-digit hex colours, report (without editing) any found outside those folders, and if none are found record that the build is already clean
    - _Requirements: 2.1, 2.2, 2.4, 2.5, 4.1, 4.2, 4.3, 4.4, 4.5, 5.2_

  - [ ]* 4.2 Write a unit test for the App-level unlock computation
    - Verify `willUnlockArcade` is true only when capturing the current tape's photo would satisfy `canUnlockArcade` for its linked cabinet
    - _Requirements: 2.1, 2.4_

- [x] 5. Final checkpoint - Ensure all tests pass
  - Run `npm run typecheck`, `npm test`, and `npm run build`; ensure all tests pass (at least 1,377) and the build reports zero `[css-syntax-error]` warnings from `src/memories/` or `src/ui/`; ask the user if questions arise
  - _Requirements: 5.4, 5.5, 5.6_

## Notes

- Tasks marked with `*` are optional test sub-tasks; core implementation tasks are never marked optional.
- No task touches `src/world/**` or changes any `GameEvent` payload in `src/core/contracts.ts`.
- Do not commit changes as part of this task execution.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3", "1.4", "1.5", "1.6", "1.7", "1.8", "2.1"] },
    { "id": 2, "tasks": ["2.2", "2.3", "2.4", "2.5"] },
    { "id": 3, "tasks": ["3"] },
    { "id": 4, "tasks": ["4.1"] },
    { "id": 5, "tasks": ["4.2"] },
    { "id": 6, "tasks": ["5"] }
  ]
}
```
