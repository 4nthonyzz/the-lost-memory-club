# Implementation Plan: Last Exit Rename and Controls

## Overview

Convert the design into incremental file-group edits. Each task touches one coherent group of source files and updates their tests in the same step, so nothing is left asserting stale text. Persisted identifiers (`SHADOW_FIGHT_GAME_ID`, `shadow-fight-001`, file names, CSS classes, save keys) and the protected files (`src/core/contracts.ts`, `package.json`, `package-lock.json`, `vite.config.ts`) are never touched.

## Tasks

- [x] 1. Rename the cabinet in `src/ui/flowStrings.ts` and update its controls text (EN + ES)

  - [x] 1.1 Edit `src/ui/flowStrings.ts` string tables
    - Replace `label.shadow`, `signal.shadow`, `lore.shadow` so they read `LAST EXIT` (collapsing any `LAST EXIT / LAST EXIT` or `LAST EXIT // LAST EXIT` double-up to a single `LAST EXIT`) in both `en` and `es`.
    - Update `arcade.lockedBy` and `cabinetMenu`/status-label branches that currently say `SHADOW FIGHT` to say `LAST EXIT`, in both languages.
    - Rewrite `arcade.help.snake` / `cabinetMenu.controls.snake` to `WASD` or Arrow keys (`WASD` o flechas in `es`).
    - Rewrite `arcade.help.shadow` / `cabinetMenu.controls.shadow` to `A/D` or `←/→` move, `W` or `↑` jump, `J/Z/1` quick, `K/X/2` heavy, `L/C/3` block, in `en` and `es`.
    - Rewrite `arcade.help.dead` / `cabinetMenu.controls.dead` to drag knob, `A/D` or `←/→` tune (`Shift` = big steps), `W/S` or `↑/↓` fine `0.1 MHz`, in `en` and `es`, and fix the stale "Tune with ← → or A D" style text if present.
    - Check `cabinetMenu.compact.shadow` control key list for consistency with the new key set.
    - _Requirements: 1.1, 1.2, 1.5, 1.6, 4.1, 4.2, 4.3, 4.4_

  - [ ]* 1.2 Write property test for Flow_Strings naming and control-token coverage
    - **Property 1: No legacy name leaks into Flow_Strings**
    - **Property 3: Cabinet control text covers every required key token** (for the `help`/`controls` fields)
    - **Validates: Requirements 1.1, 1.2, 1.5, 1.6, 4.1, 4.2, 4.3, 4.4, 6.2**

  - [x] 1.3 Update `src/ui/flowStrings.test.ts` assertions
    - Replace every expectation that matches a legacy `SHADOW FIGHT` spelling or the old control wording with `LAST EXIT` and the new control text, in both languages.
    - _Requirements: 1.1, 4.1, 4.2, 4.3, 6.1_

- [x] 2. Rename the cabinet in `CabinetMenu`/`ArcadeCabinets` consumers and their tests

  - [x] 2.1 Edit comments and update test expectations
    - Review `src/ui/CabinetMenu.tsx` and `src/ui/ArcadeCabinets.tsx`: no string literals to change (they read from `flowStrings.ts`), but update comments in `ArcadeCabinets.tsx` that name `SHADOW FIGHT` to `LAST EXIT` while keeping the quoted game id `shadow-fight-001` and file name `shadowFight.ts` unchanged.
    - Update `src/ui/CabinetMenu.test.ts` and `src/ui/ArcadeCabinets.test.ts` expectations (titles, attract banners, control text, locked/status labels) to the new `LAST EXIT` name and new control strings.
    - Update `src/ui/MemoryUnlockedCard.test.ts` expectations that reference the second game's name.
    - _Requirements: 1.1, 1.6, 3.1, 4.5, 6.1_

  - [ ]* 2.2 Write property test for Cabinet_Menu control-text rendering
    - **Property 5: Cabinet menu renders the Flow_Strings control text it was given**
    - **Validates: Requirements 4.5**

- [-] 3. Checkpoint — run `src/ui` tests
  - Ensure all tests pass, ask the user if questions arise.

- [x] 4. Rename the cabinet in memories content (`memoryCatalog.ts`, `narrativeText.ts`, `shadowFight.ts` doc comment) and their tests

  - [x] 4.1 Edit memories content files and existing tests
    - Set `gameName` to `LAST EXIT` for the second act entry in `src/memories/fragments/memoryCatalog.ts`.
    - Set the `'tape-002:clue'` entry in `src/memories/fragments/narrativeText.ts` to `{ en: 'LAST EXIT', es: 'LAST EXIT' }`.
    - Update the doc comment in `src/memories/minigames/shadowFight.ts` to say `LAST EXIT` where it currently says `SHADOW FIGHT`, keeping every exported symbol name (`ShadowFightState`, `createShadowFight`, `press`, `shadowScore`) unchanged.
    - Update `src/memories/fragments/narrativeEvaluator.test.ts` (`gameName` list) and `src/memories/minigames/minigames.test.ts` (describe block title) to use `LAST EXIT` where they currently assert `SHADOW FIGHT`.
    - _Requirements: 1.3, 1.4, 3.1, 6.1_

  - [x] 4.2 Write unit tests for the memory catalog and narrative text entries
    - Assert the act-2 memory catalog entry's `gameName` equals `LAST EXIT`.
    - Assert `narrativeText['tape-002:clue']` equals `{ en: 'LAST EXIT', es: 'LAST EXIT' }`.
    - _Requirements: 1.3, 1.4_

- [x] 5. Rename the cabinet screen title and update controls text in `src/arcade/games/unknownOpponent/uoText.ts`

  - [x] 5.1 Edit `uoText.ts` string tables
    - Set `title` to `LAST EXIT` in both `EN` and `ES` tables.
    - Rewrite `statusReady` and `canvasLabel` (EN + ES) to list `WASD`/Arrows-style movement and `J/Z/1`, `K/X/2`, `L/C/3` for quick/heavy/block, keeping `groupLabel` naming the game after `LAST EXIT` without the bare `UNKNOWN OPPONENT`/`OPONENTE DESCONOCIDO` title.
    - Leave `controlsHint`, `joystick`, and `buttons.*.aria` as-is if they already list the correct keys; otherwise align their wording with the new `statusReady`/`canvasLabel` key set.
    - _Requirements: 2.1, 2.4, 5.1, 5.2_

  - [ ]* 5.2 Write unit tests for the `uoText` title
    - Assert `uoText('en').title === 'LAST EXIT'` and `uoText('es').title === 'LAST EXIT'`.
    - **Validates: Requirements 2.1**

  - [ ]* 5.3 Write property tests for `uoText` naming and key-token agreement
    - **Property 2: No legacy title leaks into UO_Text**
    - **Property 4: `statusReady` and `canvasLabel` key sets agree**
    - **Validates: Requirements 2.4, 5.1, 5.2**

- [x] 6. Update the `UnknownOpponentArcade`/`ArcadeCabinet`/renderer marquee and controls-hint rendering, checking canvas width

  - [x] 6.1 Edit `ArcadeCabinet.tsx` comment and `renderer.ts` hint, update existing tests
    - Confirm `ArcadeCabinet.tsx` renders `tx.title` as the only header text (no separate subtitle node to add); update its comment block that names `UNKNOWN OPPONENT` to `LAST EXIT` where it describes the visible marquee.
    - If `CONTROLS_HINT` in `src/arcade/games/unknownOpponent/renderer.ts` needs to match the new key wording, update it and re-check `wrapHint` output at the production canvas width (`600 - 24` px, `14px` font) still fits without overlapping the title or the "Press Enter" line.
    - Update `src/arcade/games/unknownOpponent/renderer.test.ts` (`'UNKNOWN OPPONENT'` ready-screen assertion, `CONTROLS_HINT` wrap assertions) and `src/arcade/games/unknownOpponent/lastExitIntegration.test.ts` / `lifecycle.test.ts` references to the old title if present.
    - _Requirements: 2.2, 2.3, 2.5, 5.3, 5.4_

  - [x] 6.2 Write unit tests for the renderer title and hint wrapping
    - Assert the ready-screen draw includes `LAST EXIT` as a `fillText` op, for `en` and `es`.
    - Assert `wrapHint` applied to the new `en`/`es` controls hint at the production width produces lines that fit the width budget, and that the ready-screen render keeps the title, hint lines, and "Press Enter" line at distinct increasing y-coordinates.
    - _Requirements: 2.2, 2.3, 5.3, 5.4_

- [~] 7. Checkpoint — run `src/arcade/games/unknownOpponent` and `src/memories` tests
  - Ensure all tests pass, ask the user if questions arise.

- [x] 8. Update `src/world` test fixtures and docs/README naming
  - Update `src/world/layout/navigation.test.ts` and `src/world/overlay/InteractionPrompt.test.ts` fixture names from `SHADOW FIGHT` to `LAST EXIT`.
  - Update `src/arcade/README.md` prose naming the game `SHADOW FIGHT` to `LAST EXIT`, keeping the quoted game id `shadow-fight-001`, the `SHADOW_FIGHT_GAME_ID` constant name, and the `shadowFight.ts` file name unchanged in the table and prose.
  - _Requirements: 1.6, 3.2, 3.3, 6.1_

- [~] 9. Final checkpoint — full verification gate
  - Run `npm run typecheck` and confirm zero errors.
  - Run `npx vitest run src/ui src/arcade/games/unknownOpponent --no-file-parallelism` and confirm all pass (note: pre-existing heavy engine property-test `onTaskUpdate` worker timeout noise, if any, is not a regression to chase).
  - Run `npx vitest run src/memories src/world --no-file-parallelism` and confirm all pass.
  - Run `npm run build` and confirm zero errors and zero `[css-syntax-error]` warnings.
  - Run `git status` and confirm `src/core/contracts.ts`, `package.json`, `package-lock.json`, and `vite.config.ts` show no changes.
  - Run a final case-insensitive search for `shadow fight` across `src/` and confirm every remaining match is one of: the game id `shadow-fight-001`, the constant `SHADOW_FIGHT_GAME_ID`, the file name `shadowFight.ts` (and its import paths), or a comment/doc line that quotes one of those identifiers; list any such remaining matches.
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for faster MVP.
- Every task references the specific requirement clauses it satisfies for traceability.
- Checkpoints (tasks 3, 7, 9) give incremental validation points before moving to the next file group.
- Property tests (Properties 1 to 5 in the design) are implemented as exhaustive enumeration over the small, fixed domains (languages, cabinet kinds, table leaves) described in the design's Testing Strategy, not random sampling.
- Unit tests cover exact fixed values (titles, single catalog entries, single narrative entries) that a property test would not add coverage for.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "4.1", "5.1", "8"] },
    { "id": 1, "tasks": ["1.2", "1.3", "4.2", "5.2", "5.3"] },
    { "id": 2, "tasks": ["2.1"] },
    { "id": 3, "tasks": ["2.2"] },
    { "id": 4, "tasks": ["3"] },
    { "id": 5, "tasks": ["6.1"] },
    { "id": 6, "tasks": ["6.2"] },
    { "id": 7, "tasks": ["7"] },
    { "id": 8, "tasks": ["9"] }
  ]
}
```
