# Implementation Plan: premerge-polish

## Overview

Four isolated fixes plus a verification checkpoint, in dependency order: the CSS conflict first (independent, unblocks a clean build early), then the i18n default/explicit-choice change, then the World string tables and VHS prompt unification (share `inputMode.ts`/`InteractionPrompt.tsx`), then grounded pickups (isolated to `roomLayout.ts`/`Props.tsx`), then final verification.

## Tasks

- [x] 1. Resolve the styles.css merge conflict
  - Remove the `<<<<<<< HEAD` / `=======` / `>>>>>>> main` marker lines from `src/styles.css`.
  - Keep every HEAD-only rule (`.scene-frame`, `.save-row`, `.tape-shelf*`, `.dev-panel*`, `footer`, `.journal-slot`, both `@media` blocks) and replace the HEAD-side `.fineprint` declaration with the `main`-side values (`font-size: 11px !important; color: #a4a9bc !important; margin-top: 15px;`), keeping exactly one `.fineprint` rule.
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6_

  - [x] 1.1 Write a raw-text test for styles.css
    - New `src/styles.conflict.test.ts` (or similar), importing `src/styles.css` with Vite's `?raw` query like `boundary.test.ts` does.
    - Assert no marker lines, exactly one `.fineprint` rule with the `main` values, every listed HEAD-only selector present, and balanced `{`/`}` counts.
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 1.6_

- [x] 2. Checkpoint — styles.css clean
  - Run `npm run build` and `npm test -- styles.conflict` (or the new test file path); confirm zero `[css-syntax-error]` warnings and the new test passes. Ask the user if questions arise.

- [x] 3. Flip the default language and add the explicit-choice marker
  - [x] 3.1 Update `src/ui/preferences.ts`
    - Add `languageExplicit: boolean` to `Preferences`.
    - Change `createDefaultPreferences` to return `language: 'en', languageExplicit: false`.
    - Change `parsePreferences` to read `languageExplicit` from the saved record and force `language: 'en'` whenever it is not `true`, per the design's explicit-choice rule.
    - _Requirements: 2.1, 2.6, 2.7, 2.9, 2.10_

  - [ ]* 3.2 Write unit and property tests for preferences
    - Unit: `createDefaultPreferences()` is `{ version: 1, language: 'en', languageExplicit: false, ... }`; a pre-existing save with `language: 'es'` and no `languageExplicit` field loads as `'en'`.
    - **Property 1: Locale never overrides an unmade choice** — **Validates: Requirements 2.2, 2.6**
    - **Property 2: Explicit choice round-trips, implicit choice does not** — **Validates: Requirements 2.6, 2.7**
    - **Property 4: Malformed or wrong-version input always falls back to the English default** — **Validates: Requirements 2.9**
    - _Requirements: 2.1, 2.2, 2.6, 2.7, 2.9_

  - [x] 3.3 Update the language-change call site in `src/App.tsx`
    - `onLanguageChange` now calls `updatePreferences({ language: nextLanguage, languageExplicit: true })`.
    - _Requirements: 2.4, 2.5_

  - [ ]* 3.4 Write a property test that a non-language patch preserves language
    - **Property 3: A non-language patch preserves language and its explicit marker** — **Validates: Requirements 2.8**
    - Add a regression example confirming `document.documentElement.lang` still updates on a real language change (Requirement 2.11).
    - _Requirements: 2.8, 2.11_

  - [ ]* 3.5 Write a static source-text test that no file reads navigator.language/navigator.languages
    - Reuse the raw-import + `stripComments` technique from `boundary.test.ts`, scoped to `src/`.
    - _Requirements: 2.3_

- [x] 4. Checkpoint — language default verified
  - Run `npm test -- preferences`; confirm all new and existing preference tests pass. Ask the user if questions arise.

- [x] 5. Add the World string tables and unify the VHS Station prompt
  - [x] 5.1 Create `src/world/logic/worldStrings.ts`
    - Spanish tables and lookup functions for: the seven Archive Documents (`localizeArchiveDocument`), the turntable card texts, the capture overlay text, the WebGL fallback texts, the `WorldScene` aria label, and the INSERT COIN cue — matching the English data's page/block/line structure exactly.
    - _Requirements: 3.3, 3.6, 3.8_

  - [x] 5.2 Wire `language` props through the World components that render the above texts
    - `WorldInspectorCard.tsx` (archive + turntable cards), `CaptureOverlay.tsx`, `WebglFallback.tsx`, `WorldScene.tsx` (aria label), `WorldOverlay.tsx` (INSERT COIN cue) each accept/forward `language` and call into `worldStrings.ts` instead of hard-coded English, with no import outside `src/world` or `src/core/contracts`.
    - Update `WorldScene`/`WorldInteractive`/`Props`/`WorldOverlay` call sites to pass `language` down to these components.
    - _Requirements: 3.1, 3.2, 3.4, 3.5_

  - [ ]* 5.3 Write property tests for the new string tables
    - **Property 5: Translation tables never mix languages** — **Validates: Requirements 3.1, 3.2, 3.7**
    - **Property 6: EN/ES tables are structurally identical** — **Validates: Requirements 3.6**
    - Unit test: proper nouns unchanged in both languages (Requirement 3.8).
    - Example test: changing the `language` prop re-renders the World's visible text without unmount (Requirement 3.4).
    - _Requirements: 3.1, 3.2, 3.4, 3.6, 3.7, 3.8_

  - [x] 5.4 Document diegetic canvas-texture English text
    - Add a short note to `src/world/README.md` (or `docs/`) listing the in-scene canvas textures that intentionally keep English text (ARCADE sign, cabinet marquees, poster artwork) as non-translated diegetic artwork.
    - _Requirements: 3.9_

  - [x] 5.5 Unify the VHS Station prompt text
    - In `src/world/overlay/InteractionPrompt.tsx`, change `PROMPT_TEXT.vhs` to `'[E] / [F] Use TV & VCR'` and the Spanish equivalent to `'[E] / [F] Usar TV y VCR'`.
    - _Requirements: 5.3, 5.4_

  - [x] 5.6 Let E open the VHS Station in `src/world/logic/inputMode.ts`
    - Remove the `if (e.targetIsVhsStation) return none(s);` early return inside the `isE` branch so a VHS Station target falls through to the same Station-opening path used by every other Station. Leave the `isF` branch unchanged.
    - _Requirements: 5.1, 5.2, 5.5, 5.6, 5.7, 5.12, 5.13_

  - [ ]* 5.7 Write property tests for the unified prompt and the E/F behavior
    - **Property 14: The CRT and the VCR resolve to one Station from every eligible pose** — **Validates: Requirements 5.1, 5.2**
    - **Property 15: The unified VHS prompt is constant across language and tape-collection state** — **Validates: Requirements 5.3, 5.4**
    - **Property 16: E and F each open the VHS Station exactly once per press, independently** — **Validates: Requirements 5.5, 5.6, 5.7**
    - Regression check that F remains inert on the arcade Station and E remains inert on collectible props (Requirements 5.12, 5.13), reusing existing `inputMode.prop.test.ts` cases.
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.12, 5.13_

  - [x] 5.8 Update the empty-deck notice text and the App-level test
    - In `src/ui/strings.ts` and `src/ui/flowStrings.ts`, change the `needTape` / `shelf.tapeLocation` copy to the Empty_Deck_Message wording (English and Spanish) naming the next collectible tape's number.
    - _Requirements: 5.8_

  - [ ]* 5.9 Write property tests for the App-level VHS interaction outcomes
    - **Property 17: Opening the VHS Station without a collected tape always names the next tape** — **Validates: Requirements 5.8**
    - **Property 18: Opening the VHS Station with a collected tape always opens the shelf** — **Validates: Requirements 5.9**
    - Example/integration test: collecting a tape then calling `interact('vhs')` opens the shelf listing that tape (Requirement 5.10).
    - _Requirements: 5.8, 5.9, 5.10_

- [x] 6. Checkpoint — VHS Station and i18n strings verified
  - Run `npm test -- inputMode InteractionPrompt worldStrings App.test`; confirm all pass. Ask the user if questions arise.

- [x] 7. Ground VHS tapes and tokens on solid surfaces
  - [x] 7.1 Add `PICKUP_PLACEMENT` to `src/world/layout/roomLayout.ts`
    - Add `surfaceTopY`, `pickupPlacement`, `TAPE_RENDER_HEIGHT`, `TOKEN_RENDER_HEIGHT`, and the `PICKUP_PLACEMENT` table for `tape-001`, `tape-002`, `tape-003`, `token-filing-a`, `token-filing-b`, `token-couch`, each referencing an existing solid prop as its `surfaceId` (`shelf-a`, `shelf-b`, `filing-cabinet-b`, `filing-cabinet-a`, `abandoned-chair`, `couch`).
    - Update `tapeDef`/`tokenDef` in the same file so `INTERACTABLE_DEFS` anchors, colliders and heights are derived from `PICKUP_PLACEMENT` instead of their own inline math.
    - _Requirements: 4.1, 4.2, 4.9_

  - [ ]* 7.2 Write property tests for placement geometry
    - **Property 7: Every pickup sits flush on its declared surface** — **Validates: Requirements 4.3, 4.4**
    - **Property 8: Every pickup's surface is an allowed kind for its role** — **Validates: Requirements 4.5, 4.6**
    - **Property 9: A shelf-mounted tape never overlaps a book or slipcase instance** — **Validates: Requirements 4.7**
    - **Property 10: No two pickups overlap** — **Validates: Requirements 4.8**
    - **Property 11: Interactable wiring traces to the placement table** — **Validates: Requirements 4.9**
    - _Requirements: 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9_

  - [ ]* 7.3 Write property tests for reachability
    - **Property 12: Every pickup is reachable and targetable** — **Validates: Requirements 4.10**
    - **Property 13: A pickup's surface is never itself walkable** — **Validates: Requirements 4.11**
    - _Requirements: 4.10, 4.11_

  - [x] 7.4 Update `src/world/scene/Props.tsx` to render from `PICKUP_PLACEMENT`
    - Delete `TOKEN_POSITIONS` and `TAPE_POSITIONS`; change `WorldTokens`, `WorldTapes`, `PhysicalTape` and `ArcadeToken` to read position from `PICKUP_PLACEMENT[id]`.
    - _Requirements: 4.2_

  - [ ]* 7.5 Verify the triangle/draw-call/light/texture budgets are unchanged
    - Run the existing `modelDetail.test.ts` budget assertions (`strictWorldTriangleCount()` stays at 19948) and the existing `roomLayout.test.ts`, `navigation.test.ts`, `boundary.test.ts` suites; fix any regression caused by the placement change rather than adding new geometry.
    - _Requirements: 4.12, 4.13_

- [x] 8. Checkpoint — grounded pickups verified
  - Run `npm test -- roomLayout navigation modelDetail Props`; confirm all pass, including the unchanged triangle budget. Ask the user if questions arise.

- [x] 9. Final verification
  - Run `npm run typecheck`, `npm test`, and `npm run build`; confirm zero typecheck errors, every test passing (the pre-existing 1,408 plus the tests added in this spec), and zero build errors/CSS warnings.
  - Confirm `package.json`, `package-lock.json`, `vite.config.ts` and `src/core/contracts.ts` are unchanged (diff check).
  - Update any touched README/docs text to describe only behavior covered by passing tests, marking unverified visual checks as not verified visually.
  - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6_

- [x] 10. Move token-filing-b clear of the left desk lamp
  - [x] 10.1 Relocate token-filing-b and verify targeting
    - In `src/world/layout/roomLayout.ts`, move `token-filing-b` in `PICKUP_PLACEMENT` from the reception-desk front-left edge (-0.92, 1.30) to a clear right-front area of the `reception-desk` top around x = 0.85, z = 1.30, flush at the desk top (y = 1.00), clear of both desk lamps' footprints and the `FOR J.` (`julian-maya-box`) footprint, and still on the desk footprint.
    - Aiming at `desk-lamp-left` from every eligible pose always targets the lamp (`[E] Turn on/off desk lamp`), never the token; the token stays reachable/targetable from a walkable pose.
    - Keep `token-filing-a` on `filing-cabinet-a` top (y = 1.40), reachable from the front aisle; verify its reaching pose is not on the carpet corner.
    - Revert any targeting.test.ts filter added in task 7.1 that excluded tokens only because token-filing-b was stealing the left lamp, if it is no longer needed.
    - Update token-filing-b pickup/search text in `src/ui/flowStrings.ts` (EN/ES) only if it mentions the left side.
    - Tests: lamp-priority property test; token-filing-b clear of lamps and box; token-filing-a reach pose off the carpet; `pickupPlacement.test.ts` and `pickupRender.test.ts` pass; triangle budget 19,988 / 20,000 unchanged.
    - Run `npm run typecheck` and `npm test` (≥1,490 tests).
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8_

## Notes

- Tasks marked with `*` are optional in the sense that they can be skipped for a faster MVP pass, but this project's architecture guardrails require tests with each feature — treat them as required implementation work, not deferrable polish.
- No task touches `package.json`, `package-lock.json`, `vite.config.ts` or `src/core/contracts.ts`.
- No task adds 3D geometry; task 7 only repositions existing meshes.
- Work is not committed as part of this plan; commits remain the user's decision.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["2"] },
    { "id": 2, "tasks": ["3.1"] },
    { "id": 3, "tasks": ["3.2", "3.3", "3.5"] },
    { "id": 4, "tasks": ["3.4"] },
    { "id": 5, "tasks": ["4"] },
    { "id": 6, "tasks": ["5.1"] },
    { "id": 7, "tasks": ["5.2", "5.5", "5.6", "5.8"] },
    { "id": 8, "tasks": ["5.3", "5.4", "5.7", "5.9"] },
    { "id": 9, "tasks": ["6"] },
    { "id": 10, "tasks": ["7.1"] },
    { "id": 11, "tasks": ["7.2", "7.3", "7.4"] },
    { "id": 12, "tasks": ["7.5"] },
    { "id": 13, "tasks": ["8"] },
    { "id": 14, "tasks": ["9"] },
    { "id": 15, "tasks": ["10.1"] }
  ]
}
```
