# Implementation Plan: World Documents and CI Mitigation

## Overview

Convert the audited, corrected World_Text into concrete edits across the English source
(`archiveDocuments.ts`), the Spanish source (`worldStrings.ts`), the overlay default controls
(`WorldOverlay.tsx`), documentation, and CI, each paired with its test update, ending in a full
verification pass. All work is text-only: no mesh, geometry, texture-pixel-output, light, or
Forbidden_File change.

## Tasks

- [x] 1. Audit current text and confirm real key bindings
  - Re-read `src/arcade/games/unknownOpponent/unknownOpponentController.ts` and
    `src/arcade/games/deadFrequency/deadFrequencyController.ts` binding tables and
    `src/arcade/games/snake/snakeSession.ts` to record the exact key tokens for each cabinet.
  - Re-read `src/world/logic/archiveDocuments.ts`, `src/world/logic/worldStrings.ts`,
    `src/world/logic/propState.ts`, `src/world/overlay/WorldOverlay.tsx`,
    `src/world/overlay/turntableCatalog.ts` and record every line that needs a title fix,
    a control-binding fix, or a narrative addition, mapped to Requirements 1-3.
  - _Requirements: 1.1, 1.3, 1.4, 2.1, 2.2, 2.4, 2.6, 2.7_

- [x] 2. Fix LAST EXIT control text and title references in the English source
  - [x] 2.1 Update `manual-maze` in `archiveDocuments.ts`: replace the `CONTROLS` block lines with
    the real LAST EXIT bindings (A/D or Left/Right move, W or Up jump, J/Z/1 quick, K/X/2 heavy,
    L/C/3 block, Escape to exit); confirm the title stays "LAST EXIT Manual" and no field uses
    "SHADOW FIGHT" or "UNKNOWN OPPONENT".
    - _Requirements: 1.1, 1.3, 2.2, 2.3, 2.6_
  - [ ]* 2.2 Extend `src/world/logic/archiveDocuments.test.ts` with example assertions for the new
    `manual-maze` controls text (required key tokens present, S/Down absent, Escape present) and a
    title-ban check for `manual-maze`.
    - _Requirements: 2.2, 2.3, 2.6, 4.5, 4.6_

- [x] 3. Fix LAST EXIT control text and title references in the Spanish source
  - [x] 3.1 Update `ARCHIVE_DOCUMENTS_ES['manual-maze']` in `worldStrings.ts` to mirror the new
    English `CONTROLS` block with the Spanish key-token convention ("flechas", "Mayús", "Esc"),
    keeping the same block/line count as the English page.
    - _Requirements: 1.4, 2.2, 2.3, 2.6, 4.1_
  - [x]* 3.2 Extend `src/world/logic/worldStrings.test.ts` with example assertions mirroring task
    2.2 for the Spanish text, and confirm the existing structural-parity tests (Property 6) still
    pass unmodified against the edited tables.
    - _Requirements: 2.2, 2.3, 2.6, 4.1, 4.3, 4.6_

- [x] 4. Fix DEAD FREQUENCY tuning control text in English and Spanish
  - [x] 4.1 Update `manual-frequency` `CONTROLS` block in `archiveDocuments.ts`: state drag-the-knob,
    A/D or Left/Right to tune, Shift for larger steps, W/S or Up/Down fine-tune by 0.1 MHz, and
    Escape to exit; remove any other implied fine-tuning step.
    - _Requirements: 2.4, 2.5, 2.6_
  - [x] 4.2 Update `ARCHIVE_DOCUMENTS_ES['manual-frequency']` in `worldStrings.ts` to mirror task 4.1
    with the Spanish key-token convention, same block/line count as English.
    - _Requirements: 2.4, 2.5, 2.6, 4.1_
  - [x]* 4.3 Extend `archiveDocuments.test.ts` and `worldStrings.test.ts` with example assertions for
    the new `manual-frequency` controls text (required tokens present, no other MHz step value, both
    languages), reusing the title-ban check from task 2.2's pattern.
    - _Requirements: 2.4, 2.5, 2.6, 4.5, 4.6_

- [x] 5. Confirm SNAKE.EXE control text is accurate and add the required Escape line
  - [x] 5.1 Confirm `manual-snake` `CONTROLS` block in `archiveDocuments.ts` and its Spanish
    counterpart in `worldStrings.ts` state WASD-or-arrow-keys and add an Escape-to-exit line if
    missing, in both languages.
    - _Requirements: 2.1, 2.6_
  - [x]* 5.2 Extend `archiveDocuments.test.ts`/`worldStrings.test.ts` with an example assertion for
    the `manual-snake` controls text (WASD and Arrow keys / WASD and flechas, Escape present).
    - _Requirements: 2.1, 2.6, 4.6_

- [x] 6. Enrich manual narrative: cabinet-to-friend links and audio-cue hints
  - [x] 6.1 Add or extend a block in `manual-snake` (English, `archiveDocuments.ts`) connecting
    SNAKE.EXE to Maya and hinting at listening to the cabinet's audio cues, grounded only in the real
    cues from `src/arcade/games/snake/audioCues.ts`; mirror in Spanish in `worldStrings.ts` with the
    same block/line shape.
    - _Requirements: 3.1, 3.4_
  - [x] 6.2 Add or extend a block in `manual-maze` (English) connecting LAST EXIT to Leo and hinting
    at listening to the cabinet's audio cues, grounded only in the real cues from
    `src/arcade/games/unknownOpponent/audioCues.ts`; mirror in Spanish with the same block/line shape.
    - _Requirements: 3.2, 3.4_
  - [x] 6.3 Add or extend a block in `manual-frequency` (English) connecting DEAD FREQUENCY to Sam
    and the 89.4 MHz carrier (already present) and hinting at listening to the gaps/tones, grounded
    only in the real cues from `src/arcade/games/deadFrequency/audioCues.ts`; mirror in Spanish with
    the same block/line shape.
    - _Requirements: 3.3, 3.4_
  - [x]* 6.4 Extend `archiveDocuments.test.ts`/`worldStrings.test.ts` with example assertions that
    each manual's text contains its friend's name and a listening-hint token, in both languages.
    - _Requirements: 3.1, 3.2, 3.3, 3.4_

- [x] 7. Explain the FOR J. box and ARCHIVE-09 dependency near the TV/desk notes
  - [x] 7.1 Add or extend a sentence in `desk-notebook` (or the most relevant existing counter note)
    in `archiveDocuments.ts` explaining that Julian needs both the FOR J. box and the restored
    ARCHIVE-09 tape to unlock "What FOR J. Said", consistent with `core/progression.ts` and
    `memoryCatalog.ts`; mirror in Spanish in `worldStrings.ts` with the same block/line shape.
    - _Requirements: 3.5, 3.6, 3.7_
  - [x]* 7.2 Extend `archiveDocuments.test.ts`/`worldStrings.test.ts` with an example assertion that
    the note's text contains "FOR J.", an ARCHIVE-09 reference, and a "both" token, in both
    languages.
    - _Requirements: 3.5, 4.8_

- [x] 8. Add the cross-cutting title-ban and key-token-parity tests
  - [x] 8.1 Create `src/world/logic/worldTextAudit.test.ts` implementing Property 1 (no stale
    cabinet title in any label-role field, any readable id, either language) using `it.each` over
    `READABLE_IDS` and `['en', 'es']`.
    - **Property 1: No stale cabinet title in a label field**
    - **Validates: Requirements 1.1, 1.2, 1.4, 4.5**
  - [x] 8.2 In the same file, implement Property 2 (English/Spanish control-key token parity) over a
    declared table of (English, Spanish) `CONTROLS` line pairs for the three manuals.
    - **Property 2: English/Spanish control-key token parity**
    - **Validates: Requirements 2.1, 2.2, 2.4, 2.6, 4.1, 4.6, 4.7**

- [x] 9. Confirm `WorldOverlay.tsx` default controls list is still accurate
  - [x] 9.1 Re-check `DEFAULT_WORLD_HUD.controlsLines` and `DEFAULT_WORLD_HUD_ES.controlsLines`
    against the shipped world bindings; edit only if a binding is missing, renamed, or stale (none
    expected, but verify rather than assume).
    - _Requirements: 2.7_
  - [x]* 9.2 Confirm `src/App.hudStacks.test.ts` and `src/world/overlay/hudStacks.test.ts` still pass
    unmodified against the (possibly unchanged) controls lines.
    - _Requirements: 2.7, 4.5_

- [x] 10. Checkpoint - world text tests pass
  - Ensure all `src/world` tests pass, ask the user if questions arise.

- [x] 11. Update README.md and src/world/README.md
  - [x] 11.1 Scan `README.md` and `src/world/README.md` for any current-tense "SHADOW FIGHT" naming
    or an unsmoothed/1:1 mouse-look claim describing *current* behavior, and correct only those
    passages; leave the `src/world/README.md` "Task 31" historical narration of superseded behavior
    unchanged, and leave the README.md "Controls Quick Reference" `W A S D` / Arrow Keys line
    unchanged.
    - _Requirements: 5.1, 5.2_
  - [x]* 11.2 Add or extend a raw-text test (alongside `worldTextAudit.test.ts` or a new small docs
    test) asserting `README.md` and `src/world/README.md` contain no case-insensitive "SHADOW FIGHT"
    match.
    - _Requirements: 5.1, 4.5_

- [x] 12. Update docs/THIRD_PARTY_ASSETS.md game-name column
  - [x] 12.1 In `docs/THIRD_PARTY_ASSETS.md`, update rows whose "Game" column reads `UNKNOWN
    OPPONENT` for a LAST EXIT asset to `LAST EXIT (UNKNOWN OPPONENT)`, keeping every asset path,
    license (`CC0 1.0`), source URL and uploader name byte-for-byte unchanged.
    - _Requirements: 5.3_
  - [x]* 12.2 Add a raw-text test asserting the asset path strings (e.g.
    `unknown-opponent/heartbeat.wav`), the CC0 1.0 license text, and the source URLs in
    `docs/THIRD_PARTY_ASSETS.md` are unchanged from their current values.
    - _Requirements: 5.3_

- [x] 13. Apply the CI worker-timeout mitigation
  - [x] 13.1 In `.github/workflows/ci.yml`, change the line `- run: npm test` to
    `- run: npm test -- --maxWorkers=2`, verifying by direct read that no other line in the file
    changes.
    - _Requirements: 5.4_
  - [x] 13.2 Note in this tasks file (see Notes below) that `--maxWorkers=2` is a mitigation for a
    worker-timeout failure reproduced locally on a clean HEAD, not a confirmed full fix.
    - _Requirements: 5.5_

- [x] 14. Final verification
  - Run `npm run typecheck` and confirm zero errors.
  - Run `npx vitest run src/world --no-file-parallelism` and confirm all tests pass, including
    `tapeBeacon.test.ts`, `pickupVisibility.test.ts`, `proceduralTextures.test.ts`,
    `src/world/boundary.test.ts` and the new `worldTextAudit.test.ts`.
  - Run `npx vitest run src/ui src/memories --no-file-parallelism` and confirm all tests pass
    (shared-string regression check).
  - Run `npm run build` and confirm zero errors and zero `[css-syntax-error]` warnings.
  - Run `git status` and confirm no change to `src/core/contracts.ts`, `package.json`,
    `package-lock.json`, `vite.config.ts`, `src/world/scene/budgetBaseline.ts`, or any
    mesh/geometry/texture/light source file.
  - _Requirements: 4.4, 6.1, 6.2, 6.3, 6.4_

## Notes

- Tasks marked with `*` are optional test-authoring sub-tasks and can be skipped for a faster pass,
  but every non-optional task already pairs its edit with the matching test task per the
  architecture guardrail that every feature adds tests.
- `--maxWorkers=2` (task 13) is a mitigation, not a confirmed fix: the same `[vitest-worker]:
  Timeout calling "onTaskUpdate"` failure was reproduced locally on a clean HEAD before this change,
  so CI may still fail intermittently after this mitigation; do not report the timeout as resolved.
  The flag targets the 2-vCPU GitHub runner. Locally, the error reproduced with the long-running
  arcade engine property tests (`src/arcade/games/deadFrequency/engine.test.ts` and
  `src/arcade/games/unknownOpponent/engine.runs.test.ts`), which block the worker event loop for
  roughly 60-130 s so the worker cannot answer `onTaskUpdate`. The mitigation is untested on
  GitHub's runner and may not fully remove the error.
- No task in this plan touches `src/core/contracts.ts`, `package.json`, `package-lock.json`,
  `vite.config.ts`, `src/world/scene/budgetBaseline.ts`, or any mesh/geometry/texture/light file.

## Task Dependency Graph

Tasks 2.1, 4.1, 5.1, 6.1, 6.2, 6.3 and 7.1 all write to the same file (`archiveDocuments.ts`), so each
must be its own wave relative to the others; the same applies to their Spanish counterparts in
`worldStrings.ts` (3.1, 4.2 plus the Spanish half of 5.1/6.1/6.2/6.3/7.1). Documentation and CI edits
touch disjoint files and can run in parallel with each other and with the English/Spanish edit chain.

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1", "9.1", "11.1", "12.1", "13.1"] },
    { "id": 2, "tasks": ["3.1", "4.1"] },
    { "id": 3, "tasks": ["4.2", "5.1"] },
    { "id": 4, "tasks": ["6.1"] },
    { "id": 5, "tasks": ["6.2"] },
    { "id": 6, "tasks": ["6.3"] },
    { "id": 7, "tasks": ["7.1"] },
    { "id": 8, "tasks": ["2.2", "3.2", "4.3", "5.2", "6.4", "7.2", "9.2", "11.2", "12.2", "13.2"] },
    { "id": 9, "tasks": ["8.1", "8.2"] },
    { "id": 10, "tasks": ["10"] },
    { "id": 11, "tasks": ["14"] }
  ]
}
```
