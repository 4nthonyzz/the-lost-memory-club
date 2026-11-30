# Requirements Document

## Introduction

This spec covers four pre-merge fixes on branch `feature/vhs-memory-system` of "The Lost Memory Club", plus a final verification gate. Each fix was observed in the code on this branch.

1. A merge conflict (`<<<<<<< HEAD` / `=======` / `>>>>>>> main`) sits in `src/styles.css` and makes the build emit `[css-syntax-error]`.
2. The default language is Spanish (`createDefaultPreferences()` in `src/ui/preferences.ts` returns `language: 'es'`), and several world-owned texts exist only in English (archive manuals and notes, turntable card, capture overlay, WebGL fallback, aria labels, the INSERT COIN cue).
3. VHS tape pickups and arcade-token pickups are drawn at coordinates that do not rest on a surface. For example, Tape 01 is drawn at x -4.30 while `shelf-a` spans x -5.0 to -4.6, and Tape 03 is drawn about 0.16 m above the top of `filing-cabinet-b`.
4. The CRT television and the VCR deck form one `vhs` Station, but the prompt reads "Press F to use the VCR", the E key is deliberately inert on it, and the empty-deck message does not name the next tape.

Constraints that apply to every requirement: `gameReducer` stays the only writer of persistent `GameState`; shared event payloads and `StationId` values in `src/core/contracts.ts` do not change; `src/world/**` does not import `memories`, `ui` or `arcade`; `package.json`, the lock file and `vite.config.ts` are not edited; all `src/world/**` tests, `boundary.test.ts` and the budgets in `modelDetail.test.ts` keep passing; no 3D geometry is added.

## Glossary

- **Game**: The React + TypeScript + Vite + React Three Fiber application in this repository.
- **App_Shell**: `src/App.tsx`, the only place that connects `world`, `memories`, `ui` and `arcade`.
- **World**: The module `src/world/**` (3D room, interaction prompts, targeting, readable cards).
- **Preferences_Store**: `src/ui/preferences.ts` and `src/ui/usePreferences.ts`. They persist language, reduced distortion and mute under the key `lost-memory-club.preferences.v1`. They are separate from `GameState` and from `gameReducer`.
- **Language**: The union `'en' | 'es'`.
- **Explicit_Language_Choice**: A language selected by the player through the ENGLISH or ESPAÑOL buttons on the play screen.
- **Translation_Lookup**: A function or table that returns text for a given Language (for example `getUiStrings`, `getFlowStrings`, `getPlayerStrings`, and the World string tables added by this spec).
- **Readable_Card**: The Archive Document Card or the turntable card opened by pressing E on a manual, note, poster or the record player.
- **Station_Header**: The tag line, title and status text at the top of a Readable_Card or station panel (for example the card `tag` and `title`, or `DECK VCR // KV-1996`).
- **Pickup**: A collectible world prop: a VHS tape (`tape-001`, `tape-002`, `tape-003`), an arcade token (`token-filing-a`, `token-filing-b`, `token-couch`).
- **Support_Surface**: A solid horizontal top face (desk top, console top, cabinet top, shelf plank, crate lid, couch seat) with a footprint and a top height in metres.
- **Pickup_Placement**: The record in `src/world/layout/roomLayout.ts` that names a Pickup, its Support_Surface, its x/z centre and its rendered extents.
- **VHS_Station**: The single Station with `StationId` `'vhs'`, made of the CRT television (badge `KV-1996`) and the VCR deck on the media console `crt-vhs`.
- **Unified_Prompt**: The text `[E] / [F] Use TV & VCR` (Spanish: `[E] / [F] Usar TV y VCR`).
- **Empty_Deck_Message**: The text `No VHS tape inserted — Search the archive shelves for Tape 01` (Spanish equivalent), where `01` is the number of the next collectible tape.
- **Triangle_Budget**: `SCENE_TRIANGLE_BUDGET` = 20000. `strictWorldTriangleCount()` is 19948 on this branch, so 52 triangles remain.
- **Build**: The command `npm run build`.

## Requirements

### Requirement 1: Resolve the styles.css merge conflict

**User Story:** As a developer merging this branch into main, I want `src/styles.css` free of conflict markers, so that the build is clean and the styles from both sides survive.

#### Acceptance Criteria

1. THE Build SHALL produce zero `[css-syntax-error]` warnings.
2. THE `src/styles.css` file SHALL contain none of the marker lines `<<<<<<< HEAD`, `=======` and `>>>>>>> main`.
3. THE `src/styles.css` file SHALL contain exactly one `.fineprint` rule, and that rule SHALL set `font-size` to `11px` and `color` to `#a4a9bc`.
4. THE `src/styles.css` file SHALL retain every rule that exists only on the HEAD side of the conflict: `.scene-frame`, `.save-row`, `.tape-shelf`, `.tape-shelf__item`, `.tape-shelf__title`, `.tape-shelf__locked`, `.dev-panel`, `.dev-panel .eyebrow`, `.dev-panel__secrets`, `.dev-panel__check`, `.dev-panel__check input`, `footer`, `.journal-slot`, and both `@media` rules (`max-width: 850px` and `max-width: 500px`).
5. THE `.fineprint` rule SHALL keep the `margin-top: 15px` declaration that both sides of the conflict contain.
6. THE `src/styles.css` file SHALL contain balanced curly braces.

### Requirement 2: English strict default

**User Story:** As a first-time player, I want the game to start in English, so that the language never depends on my browser or on an earlier default.

#### Acceptance Criteria

1. THE Preferences_Store SHALL create default preferences with `language` equal to `'en'`.
2. WHEN the Game starts and no Explicit_Language_Choice has been saved, THE Game SHALL render all text in English, whatever `navigator.language` reports.
3. THE Game SHALL contain no read of `navigator.language` or `navigator.languages` for language selection.
4. WHEN the player activates the ESPAÑOL button, THE Preferences_Store SHALL set `language` to `'es'` and record that the choice was explicit.
5. WHEN the player activates the ENGLISH button, THE Preferences_Store SHALL set `language` to `'en'` and record that the choice was explicit.
6. WHEN the Preferences_Store loads a saved record that contains `language: 'es'` and no explicit-choice marker, THE Preferences_Store SHALL use `'en'`.
7. WHEN the Preferences_Store loads a saved record that contains `language: 'es'` together with the explicit-choice marker, THE Preferences_Store SHALL use `'es'`.
8. WHEN the Preferences_Store saves a change to reduced distortion or mute, THE Preferences_Store SHALL leave the saved language and the saved explicit-choice marker unchanged.
9. IF the saved preferences text is malformed or has an unknown version, THEN THE Preferences_Store SHALL return default preferences with `language` equal to `'en'`.
10. THE Preferences_Store SHALL keep `version: 1` and SHALL save only through `savePreferences`, so that no `src/world/**` module reads or writes LocalStorage.
11. WHEN the Language changes, THE Preferences_Store SHALL set `document.documentElement.lang` to the new Language.

### Requirement 3: Complete Spanish with no language mixing

**User Story:** As a Spanish-speaking player who selected ESPAÑOL, I want every visible text during play in Spanish, so that I never see a mix of English and Spanish.

#### Acceptance Criteria

1. WHILE the Language is `'es'`, THE Game SHALL render every interaction prompt, Station_Header, objective line, notice, status message, HUD control line, capture overlay text, WebGL fallback text and Readable_Card text in Spanish.
2. WHILE the Language is `'en'`, THE Game SHALL render the same texts in English.
3. THE World SHALL provide a Translation_Lookup for each World-owned text that is currently English-only: the seven archive documents (`manual-snake`, `manual-maze`, `manual-frequency`, `desk-notebook`, `cork-board`, `poster-shift`, `poster-archive`), the page labels, the footer hint, the cabinet status line, the open-book page headings, page numbers and stamp, the turntable card texts, the card aria labels, the capture overlay text, the WebGL fallback texts, the world region aria label and the INSERT COIN cue.
4. WHEN the Language changes, THE App_Shell SHALL pass the new Language to the World, and THE World SHALL re-render its texts in the new Language without a page reload.
5. THE World SHALL receive its Language through props from the App_Shell, and THE World SHALL contain no import from `src/memories`, `src/ui` or `src/arcade`.
6. FOR each Translation_Lookup, THE English table and THE Spanish table SHALL contain the same keys, including nested keys and the same number of lines in each document block.
7. WHILE the Language is `'es'`, THE rendered text of every Readable_Card and every interaction prompt SHALL contain none of the known English-only markers defined in the design.
8. THE Game SHALL leave proper names unchanged in both Languages: `SNAKE.EXE`, `LAST EXIT`, `DEAD FREQUENCY`, `KV-1996`, `ARCHIVE 09`, `FOR J.` and the music track titles.
9. THE Game SHALL document each in-scene canvas texture that contains English text (for example the ARCADE sign, poster artwork and cabinet marquees) as diegetic artwork that is not translated, in `docs/` or in `src/world/README.md`.

### Requirement 4: Ground VHS tapes and tokens on solid surfaces

**User Story:** As a player, I want tapes and tokens to rest on furniture instead of floating, so that the room feels believable and each pickup is easy to find.

#### Acceptance Criteria

1. THE World SHALL define one Pickup_Placement for each of `tape-001`, `tape-002`, `tape-003`, `token-filing-a`, `token-filing-b` and `token-couch`.
2. THE World SHALL render each Pickup at the position derived from its Pickup_Placement, with no separate hard-coded render coordinates.
3. FOR each Pickup_Placement, THE absolute difference between the bottom y of the rendered Pickup extents and the top y of its Support_Surface SHALL be at most 0.002 m.
4. FOR each Pickup_Placement, THE x/z footprint of the rendered Pickup extents SHALL lie fully inside the footprint of its Support_Surface.
5. FOR each tape Pickup_Placement, THE Support_Surface SHALL be an archive desk top, a bookshelf plank or cabinet top, or the media console top.
6. FOR each token Pickup_Placement, THE Support_Surface SHALL be a desk edge, a counter-height top, a shelf ledge, a crate lid or a seat near the arcade doorways.
7. WHEN a tape Pickup_Placement uses a bookshelf plank, THE rendered Pickup extents SHALL not intersect any book, slipcase or box instance produced by `shelfContents` for that shelf.
8. FOR each Pickup_Placement, THE rendered Pickup extents SHALL not intersect the extents of any other Pickup.
9. FOR each Pickup, THE interactable definition SHALL use the Pickup_Placement x/z centre as its anchor, the Support_Surface collider as its own-collider exclusion, and the Pickup top y as its height.
10. FOR each Pickup, THERE SHALL exist a walkable cell reachable from the player start, within `COLLECTIBLE_RANGE_M` of the anchor, from which `selectInteractionTargetAll` returns that Pickup when the player faces the anchor.
11. FOR each Pickup_Placement, THE Support_Surface footprint that carries the Pickup SHALL not lie inside the walkable area, so that no Pickup stands in a cell the player can walk to.
12. THE World SHALL keep `strictWorldTriangleCount()` at or below 19948, the draw-call, light and texture budgets unchanged, and the static layout tests, navigation tests and `boundary.test.ts` passing.
13. WHEN the player collects a Pickup, THE Game SHALL keep the existing event flow (`TAPE_COLLECTED`, `WORLD_TOKEN_COLLECTED`) and token respawn behaviour unchanged.

### Requirement 5: Unified CRT TV and VCR interaction

**User Story:** As a player, I want the television and the VCR to behave as one machine, so that I can use either one with either key and always know what to do next.

#### Acceptance Criteria

1. WHEN the player faces the CRT television within interaction range and view cone, THE World SHALL target the VHS_Station.
2. WHEN the player faces the VCR deck within interaction range and view cone, THE World SHALL target the VHS_Station.
3. WHILE the VHS_Station is targeted, THE World SHALL show the Unified_Prompt in English, and the Spanish Unified_Prompt while the Language is `'es'`.
4. THE Unified_Prompt SHALL be the same text before and after the player collects a tape.
5. WHEN the player presses E while the VHS_Station is targeted and the mode is not `'inspecting'`, THE World SHALL call `onInspect('vhs')`.
6. WHEN the player presses F while the VHS_Station is targeted and the mode is not `'inspecting'`, THE World SHALL call `onInspect('vhs')`.
7. WHEN the player presses and holds E or F, THE World SHALL call `onInspect('vhs')` once per key press.
8. WHEN `onInspect('vhs')` is called and no tape has been collected, THE App_Shell SHALL show the Empty_Deck_Message in the status line, in the current Language, with the number of the next collectible tape.
9. WHEN `onInspect('vhs')` is called and at least one tape has been collected, THE App_Shell SHALL open the tape shelf so that the player can insert and play a collected tape without another interaction.
10. WHEN the player collects a tape, THE next `onInspect('vhs')` call SHALL open the tape shelf with that tape listed.
11. THE Game SHALL keep the `StationId` values `'vhs'` and `'arcade'` and the existing `GameEvent` payloads unchanged.
12. WHEN the player presses E while the arcade cabinet is targeted, THE World SHALL keep the existing arcade behaviour, and F SHALL stay inert on the arcade cabinet.
13. WHEN the player presses E or F while a collectible Pickup is targeted, THE World SHALL keep the existing behaviour: F collects the Pickup and E has no effect.

### Requirement 6: Final verification

**User Story:** As a release owner, I want a single gate that proves all four fixes, so that the branch is safe to merge.

#### Acceptance Criteria

1. WHEN `npm run typecheck` is run, THE Game SHALL report zero errors.
2. WHEN `npm test` is run, THE Game SHALL pass every test, with at least the 1,408 tests that exist before this spec plus the tests added by this spec.
3. WHEN `npm run build` is run, THE Build SHALL finish with zero errors and zero `[css-syntax-error]` warnings.
4. THE `package.json`, `package-lock.json` and `vite.config.ts` files SHALL remain unchanged.
5. THE spec work SHALL leave `src/core/contracts.ts` unchanged.
6. THE documentation SHALL describe each behaviour as implemented only after its tests pass, and SHALL mark unverified visual checks as not verified visually.

### Requirement 7: Keep token-filing-b clear of the left desk lamp

**User Story:** As a player, I want the lamp on the reception desk to respond to my aim instead of a token stealing the prompt, so that the desk lamp is always easy to use and each token is still easy to find.

#### Acceptance Criteria

1. THE World SHALL place `token-filing-b` on the `reception-desk` top at approximately x = 0.85, z = 1.30, flush at the desk top (y = 1.00), fully inside the `reception-desk` footprint.
2. THE rendered `token-filing-b` extents SHALL not intersect the footprint of either desk lamp or the `FOR J.` (`julian-maya-box`) footprint.
3. WHEN the player aims at `desk-lamp-left` from any eligible pose, THE World SHALL target the lamp (`[E] Turn on/off desk lamp`) and never `token-filing-b`.
4. FOR `token-filing-b`, THERE SHALL exist a walkable pose from which `selectInteractionTargetAll` returns that token.
5. THE World SHALL keep `token-filing-a` on the `filing-cabinet-a` top (y = 1.40), and a reaching pose for it SHALL exist in the front aisle and not on the carpet corner.
6. THE pickup text for `token-filing-b` in `src/ui/flowStrings.ts` SHALL not refer to the left side of the desk.
7. THE World SHALL keep `strictWorldTriangleCount()` at 19,988 of the 20,000 budget, and `pickupPlacement.test.ts`, `pickupRender.test.ts` and the existing Requirement 4 criteria SHALL keep passing.
8. WHEN `npm run typecheck` and `npm test` are run, THE Game SHALL report zero type errors and pass at least 1,490 tests.
