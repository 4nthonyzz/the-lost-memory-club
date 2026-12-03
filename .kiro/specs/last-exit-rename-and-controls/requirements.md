# Requirements Document

## Introduction

The second arcade cabinet currently appears to the player under several names: `SHADOW FIGHT`, `LAST EXIT / SHADOW FIGHT`, `LAST EXIT // SHADOW FIGHT`, and (on its own cabinet screen) `UNKNOWN OPPONENT`. This feature makes `LAST EXIT` the single canonical player-visible name in English and Spanish. It also replaces stale control descriptions for the three cabinets (SNAKE.EXE, LAST EXIT, DEAD FREQUENCY) with the controls that are now implemented.

Persisted and contract identifiers are out of scope and stay unchanged: the game id `shadow-fight-001`, the constant `SHADOW_FIGHT_GAME_ID`, file names such as `shadowFight.ts`, CSS class names, and save keys. The files `src/core/contracts.ts`, `package.json`, `package-lock.json` and `vite.config.ts` stay unmodified.

## Glossary

- **Game_Name**: The player-visible title `LAST EXIT` of the second arcade cabinet (game id `shadow-fight-001`).
- **Legacy_Name**: Any of `SHADOW FIGHT`, `Shadow Fight`, `LAST EXIT / SHADOW FIGHT`, `LAST EXIT // SHADOW FIGHT`, and the Spanish equivalents of these, as player-visible text.
- **Visible_Text**: UI strings, objective and notification text, VCR tape labels, evidence cards, transcript and memory text, canvas text, and `aria-label` text.
- **Flow_Strings**: The bilingual string table in `src/ui/flowStrings.ts` (`en` and `es`).
- **Cabinet_Menu**: The pre-game menu rendered by `src/ui/CabinetMenu.tsx`.
- **UO_Text**: The bilingual text table in `src/arcade/games/unknownOpponent/uoText.ts`.
- **UO_Renderer**: The canvas renderer in `src/arcade/games/unknownOpponent/renderer.ts`, including `wrapHint`.
- **Protected_Files**: `src/core/contracts.ts`, `package.json`, `package-lock.json`, `vite.config.ts`.
- **Locked_Identifier**: `shadow-fight-001`, `SHADOW_FIGHT_GAME_ID`, `shadowFight.ts` and its exported symbols, CSS class names, and save keys.

## Requirements

### Requirement 1: Unified cabinet name

**User Story:** As a player, I want the second cabinet to have one name, so that every screen, notification and tape refers to the same game.

#### Acceptance Criteria

1. THE Flow_Strings SHALL contain no Legacy_Name in the `en` table or the `es` table.
2. WHEN a Flow_Strings entry names the second cabinet, THE Flow_Strings SHALL use the Game_Name.
3. THE memory catalog entry for the second act SHALL set `gameName` to the Game_Name.
4. THE narrative text entry `tape-002:clue` SHALL read `LAST EXIT` in both `en` and `es`.
5. IF a replacement would produce the text `LAST EXIT / LAST EXIT` or `LAST EXIT // LAST EXIT`, THEN THE affected module SHALL display a single `LAST EXIT`.
6. WHEN a locked-cabinet message, an auto-power-on notification, or a cabinet status label refers to the second cabinet, THE Flow_Strings SHALL render the Game_Name in both languages.

### Requirement 2: Cabinet screen title

**User Story:** As a player, I want the cabinet screen to be titled LAST EXIT, so that the game I play matches the name I was told.

#### Acceptance Criteria

1. THE UO_Text SHALL set `title` to `LAST EXIT` in `en` and in `es`.
2. WHEN the UO_Renderer draws the ready screen, THE UO_Renderer SHALL draw `LAST EXIT` as the main title.
3. WHEN the cabinet marquee renders, THE marquee SHALL display `LAST EXIT`.
4. THE UO_Text SHALL name the game `Last Exit` (and the Spanish `Última Salida`) in `groupLabel`, `canvasLabel` and `statusReady`, and SHALL contain no `Unknown Opponent` or `Oponente Desconocido` game title in those fields.
5. WHERE no subtitle slot exists in the cabinet layout, THE UO_Text SHALL omit `UNKNOWN OPPONENT` from the title area.

### Requirement 3: Developer-facing naming consistency

**User Story:** As a developer, I want comments and docs to use the canonical name, so that the code base does not contradict the game.

#### Acceptance Criteria

1. THE comments in `src/ui/ArcadeCabinets.tsx` and `src/memories/minigames/shadowFight.ts` SHALL name the second game `LAST EXIT` where they now name `SHADOW FIGHT`.
2. THE document `src/arcade/README.md` SHALL name the second game `LAST EXIT` where it names `SHADOW FIGHT`, and SHALL keep the Locked_Identifier values unchanged.
3. WHEN a developer-facing comment states that `shadow-fight-001` is the game id, THE comment SHALL keep the id text unchanged.

### Requirement 4: Accurate control text

**User Story:** As a player, I want each cabinet to show the controls that work, so that I do not try keys that do nothing.

#### Acceptance Criteria

1. THE Flow_Strings SHALL describe SNAKE.EXE steering as `WASD` or the Arrow keys in `en`, and as `WASD` o flechas in `es`, in both `help.snake` and `controls.snake`.
2. THE Flow_Strings SHALL describe LAST EXIT controls in `en` as `A/D` or `←/→` move, `W` or `↑` jump, `J/Z/1` quick, `K/X/2` heavy, `L/C/3` block, and SHALL provide the equivalent Spanish text in `es`, in both `help.shadow` and `controls.shadow`.
3. THE Flow_Strings SHALL describe DEAD FREQUENCY controls in `en` as drag the knob, `A/D` or `←/→` tune with `Shift` for big steps, and `W/S` or `↑/↓` for fine `0.1 MHz` steps, and SHALL provide the equivalent Spanish text in `es`, in both `help.dead` and `controls.dead`.
4. THE Flow_Strings SHALL contain no control text that omits keys listed in criteria 1 to 3 for the same cabinet.
5. WHEN the Cabinet_Menu renders for a cabinet kind, THE Cabinet_Menu SHALL display the control text of that kind from the Flow_Strings in the active language.

### Requirement 5: Accessible status and canvas labels

**User Story:** As a player using a screen reader, I want the LAST EXIT status and canvas labels to list the current controls, so that I know how to play.

#### Acceptance Criteria

1. THE UO_Text `statusReady` SHALL list movement as `WASD / Arrows` style keys, and SHALL list `J/Z/1`, `K/X/2` and `L/C/3` for quick, heavy and block, in `en` and `es`.
2. THE UO_Text `canvasLabel` SHALL list the same keys as `statusReady`, in `en` and `es`.
3. WHEN the UO_Renderer wraps the controls hint on a 600 px canvas, THE UO_Renderer SHALL draw every line within the canvas width minus 24 px using `wrapHint`.
4. IF the new `controlsHint` text is longer than before, THEN THE UO_Renderer SHALL draw the ready screen without overlapping the title or the `Press Enter to start` line.

### Requirement 6: Regression coverage

**User Story:** As a maintainer, I want tests that lock the new names and controls, so that stale text cannot come back.

#### Acceptance Criteria

1. THE test suites under `src/ui`, `src/memories`, `src/world` and `src/arcade/games/unknownOpponent` SHALL assert the Game_Name and the new control text instead of the Legacy_Name and the old control text.
2. THE test suite for Flow_Strings SHALL assert, for every key in the `en` and `es` tables, that no string contains a Legacy_Name.
3. WHEN a case-insensitive search for `shadow fight` runs over `src/`, THE search SHALL return only Locked_Identifier matches and developer comments that quote a Locked_Identifier.
4. THE Protected_Files SHALL show no change in `git status`.
5. THE project SHALL pass `npm run typecheck` and `npm run build` with zero errors and zero `[css-syntax-error]` warnings.
