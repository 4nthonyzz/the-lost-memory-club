# Requirements Document

## Introduction

This feature audits and corrects every in-world readable text in `src/world/` (manuals, notes, the turntable
catalog, prop prompts, `WorldOverlay` control strings, `worldStrings.ts`) so that control explanations match the
real key bindings implemented in `src/arcade`, no text calls LAST EXIT "SHADOW FIGHT" or "UNKNOWN OPPONENT" as a
title, and the narrative around the FOR J. box and ARCHIVE-09 clearly explains why Julian needs both to unlock
"What FOR J. Said". It also updates stale references in `README.md`, `src/world/README.md` and `docs/` and adds a
`--maxWorkers=2` mitigation to the CI test step for a worker-timeout failure reproduced locally. The change is
text-only: no mesh, geometry, texture, light, or shared-contract change, and no 3D performance budget regresses.

## Glossary

- **World_Text**: Any user-visible English or Spanish string owned by `src/world/` (manual pages, notes, turntable
  card, prop prompts, `WorldOverlay` strings, `worldStrings.ts` tables).
- **Manual_Document**: One of the three Archive Document Card entries with id `manual-snake`, `manual-maze` or
  `manual-frequency`, rendered as an open two-page book.
- **Control_Line**: A line of text inside a Manual_Document or `WorldOverlay.controlsLines` that names one or more
  keyboard bindings for a cabinet or for world movement.
- **Cabinet_Binding_Source**: The real key-binding declarations in `src/arcade/games/snake/snakeSession.ts`,
  `src/arcade/games/unknownOpponent/unknownOpponentController.ts` and
  `src/arcade/games/deadFrequency/deadFrequencyController.ts`.
- **Stale_Title_Reference**: The strings "SHADOW FIGHT" or "UNKNOWN OPPONENT" used as a document title, card tag,
  header, or field value, as opposed to descriptive prose (for example "the unknown opponent" in a sentence, or the
  asset-folder name `unknown-opponent/*.wav`).
- **Forbidden_File**: Any of `src/core/contracts.ts`, `package.json`, `package-lock.json`, `vite.config.ts`,
  `src/world/scene/budgetBaseline.ts`, or any mesh/geometry/texture/light source file.
- **Spec_Document**: One of `requirements.md`, `design.md`, `tasks.md` in `.kiro/specs/world-documents-and-ci/`.

## Requirements

### Requirement 1: Stale title references removed

**User Story:** As a player reading an in-world document, I want every cabinet referred to by its current name, so
that the lore never contradicts the cabinet I am looking at.

#### Acceptance Criteria

1. THE World_Text SHALL contain no Stale_Title_Reference in a title, card tag, header, or field value.
2. WHERE a sentence in World_Text describes LAST EXIT's antagonist in prose, THE World_Text SHALL use "unknown
   opponent" or an equivalent description only inside a sentence, never as a header or field value.
3. THE Manual_Document with id `manual-maze` SHALL use the title "LAST EXIT Manual" in English and a Spanish title
   containing "LAST EXIT" in Spanish.
4. IF a desk note or room note in World_Text names the LAST EXIT cabinet, THEN THE World_Text SHALL spell the name
   as "LAST EXIT" in both languages.

### Requirement 2: Control explanations match real bindings

**User Story:** As a player reading a manual or the overlay controls list, I want the listed keys to be the keys
that actually work, so that I am not misled about how to play.

#### Acceptance Criteria

1. THE Manual_Document with id `manual-snake` SHALL state, in both languages, that SNAKE.EXE is steered with WASD
   or the arrow keys.
2. THE Manual_Document with id `manual-maze` SHALL state, in both languages, the Cabinet_Binding_Source bindings for
   LAST EXIT: A/D or Left/Right to move, W or Up to jump, J/Z/1 for a quick attack, K/X/2 for a heavy attack, and
   L/C/3 to block.
3. THE Manual_Document with id `manual-maze` SHALL NOT state that S or Down performs a bound action.
4. THE Manual_Document with id `manual-frequency` SHALL state, in both languages, that the player drags the tuning
   knob or uses A/D or Left/Right to tune, that Shift held with those keys takes larger steps, and that W/S or
   Up/Down fine-tune by 0.1 MHz.
5. THE Manual_Document with id `manual-frequency` SHALL NOT state a frequency fine-tuning step other than 0.1 MHz.
6. THE Control_Line set of every Manual_Document SHALL state that Escape exits the cabinet.
7. THE `WorldOverlay.controlsLines` default English and Spanish tables SHALL list the current world movement and
   interaction bindings (WASD or arrow keys to move, mouse or IJKL to look, E to interact, F to pick up, Space to
   jump, Escape to release the mouse, M to toggle audio) with no removed or renamed binding.
8. THE World_Text SHALL NOT state that an unimplemented control or mechanic is available in a shipped cabinet.

### Requirement 3: Narrative connects cabinets, audio cues and the FOR J. / ARCHIVE-09 dependency

**User Story:** As a player collecting lore, I want the manuals and desk notes to connect each cabinet to the
friend it concerns and to explain why I need both the FOR J. box and ARCHIVE-09, so that the third ending's
requirement makes narrative sense without inventing new mechanics.

#### Acceptance Criteria

1. THE Manual_Document with id `manual-snake` SHALL contain text connecting SNAKE.EXE to Maya.
2. THE Manual_Document with id `manual-maze` SHALL contain text connecting LAST EXIT to Leo.
3. THE Manual_Document with id `manual-frequency` SHALL contain text connecting DEAD FREQUENCY to Sam and to the
   89.4 MHz carrier.
4. THE World_Text for each Manual_Document SHALL contain a line hinting that listening carefully to the cabinet's
   audio matters, grounded only in audio cues the cabinet's controller actually implements.
5. THE World_Text in the desk or counter notes near the TV SHALL explain that Julian needs both the FOR J. box
   and the restored ARCHIVE-09 tape to unlock the "What FOR J. Said" ending.
6. THE World_Text SHALL NOT contradict the existing canon of Midnight Rentals 1997-1998, the September 30 fire, the
   23:00-23:58 tape timeline, or the identity of tapes 01, 02, 03 and ARCHIVE-09.
7. THE World_Text SHALL NOT introduce a new ending, a new mechanic, or a new named character beyond Julian, Maya,
   Leo and Sam.

### Requirement 4: English/Spanish parity and existing test contracts preserved

**User Story:** As a maintainer, I want the English and Spanish World_Text to stay parallel and the existing
source-text tests to keep passing, so that the localization and card-layout guarantees are not broken.

#### Acceptance Criteria

1. FOR every Control_Line added or changed in English, THE corresponding Spanish Control_Line SHALL contain the
   same key tokens translated consistently (for example "WASD o flechas" for "WASD or Arrow keys").
2. THE updated World_Text SHALL keep every existing readable id (`manual-snake`, `manual-maze`, `manual-frequency`,
   `desk-notebook`, `cork-board`, `poster-shift`, `poster-archive`), prop id, and file name unchanged.
3. THE updated World_Text SHALL stay within the existing Archive Document Card page, block and line-count
   structure validated by `src/world/logic/archiveDocuments.test.ts` and `src/world/logic/worldStrings.test.ts`.
4. THE updated World_Text SHALL NOT change any procedural-texture pixel count, draw call, triangle, light, or
   texture-memory value recorded in `src/world/scene/proceduralTextures.ts`, `src/world/scene/cabinetScreen.ts`, or
   any other mesh/geometry/texture source.
5. THE project test suite SHALL include a test asserting that no World_Text contains "SHADOW FIGHT" or "UNKNOWN
   OPPONENT" used as a title.
6. THE project test suite SHALL include a test asserting that each Manual_Document's Control_Line set contains the
   required key tokens from Requirement 2 in both English and Spanish.
7. THE project test suite SHALL include a test asserting English/Spanish key-token parity for every updated
   Control_Line.
8. THE project test suite SHALL include a test asserting that the FOR J. and ARCHIVE-09 dependency explanation
   from Requirement 3.5 is present in both English and Spanish.

### Requirement 5: Documentation and CI updated without changing provenance facts

**User Story:** As a contributor reading project documentation, I want the README and docs to describe the current
controls and camera behavior, and I want CI to stop failing on worker timeouts, so that the documentation is
accurate and the pipeline is usable.

#### Acceptance Criteria

1. THE README.md, `src/world/README.md`, and `docs/` files SHALL NOT describe LAST EXIT as "SHADOW FIGHT" in a
   table, heading, or control description.
2. THE README.md, `src/world/README.md`, and `docs/` files SHALL NOT describe the current mouse-look camera as
   applying a 1:1 delta or as unsmoothed, where the shipped behavior is damped look.
3. WHERE `docs/THIRD_PARTY_ASSETS.md` lists the `unknown-opponent/*.wav` asset folder path, THE docs/THIRD_PARTY_ASSETS.md
   file SHALL keep that path unchanged and SHALL NOT alter any license or provenance fact, and MAY add "LAST EXIT"
   alongside "UNKNOWN OPPONENT" in the game-name column.
4. THE `.github/workflows/ci.yml` `npm test` step SHALL be changed to run `npm test -- --maxWorkers=2` and no other
   line of that file SHALL change.
5. THE design or task documentation produced by this feature SHALL state that the `--maxWorkers=2` change is a
   mitigation for a worker-timeout failure reproduced locally on a clean HEAD, and SHALL NOT claim the timeout is
   fully resolved.

### Requirement 6: No forbidden file or budget change

**User Story:** As a maintainer enforcing architectural guardrails, I want this feature to touch only text and
documentation, so that shared contracts, build configuration, and performance budgets stay intact.

#### Acceptance Criteria

1. THE implementation of this feature SHALL NOT modify any Forbidden_File.
2. THE implementation of this feature SHALL NOT modify any `.ts`/`.tsx` file that defines a mesh, geometry,
   texture-drawing routine's pixel output, or light in `src/world/scene/`, except to pass through unchanged
   book/label text already drawn from a World_Text string.
3. WHEN the final verification task runs `git status`, THE repository SHALL show no change to `contracts.ts`,
   `package.json`, `package-lock.json`, `vite.config.ts`, `budgetBaseline.ts`, or any mesh/geometry/texture/light
   file.
4. WHEN the final verification task runs the 3D budget tests (`tapeBeacon.test.ts`, `pickupVisibility.test.ts`,
   `proceduralTextures.test.ts`, `src/world/boundary.test.ts`), THE test suite SHALL report all of them passing.
