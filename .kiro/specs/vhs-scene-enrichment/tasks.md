# Implementation Plan: VHS Scene Enrichment

## Overview

Tasks run strictly in order. Each step builds on the previous one and ends with wiring (`vhsStory` dispatch, `vhsRenderer` language field, `VhsPlayer` pass-through). All source and test files live in `src/memories/`. Nothing under `src/arcade/`, `src/world/` or `src/core/` is touched. The implementation language is TypeScript with Vitest. Property tests use a seeded mulberry32 PRNG with at least 100 iterations, following `src/core/cabinetStatus.test.ts`. No new dependencies are added.

## Tasks

- [x] 1. Create the test-only recording canvas helper
  - [x] 1.1 Implement `src/memories/sceneTestUtils.ts`
    - Recording 2D context proxy that logs `{ name, args }` for fillRect, strokeRect, fillText, beginPath, moveTo, lineTo, arc, fill, stroke, save, restore, translate, rotate, scale, gradient creation and style setters
    - Capture `font`, `textAlign` and `textBaseline` at each `fillText` call
    - Export `createRecordingContext()`, `fingerprint(calls)` (stable JSON plus string hash), `textCalls(calls)`, a monospace text-bounds estimator and a `mulberry32` PRNG
    - _Requirements: 17.4, 17.5, 17.7, 17.8_
  - [x] 1.2 Write unit tests in `src/memories/sceneTestUtils.test.ts`
    - Same draw sequence gives the same fingerprint, a different sequence gives a different one
    - `fillText` records font and alignment; the bounds estimator is deterministic
    - _Requirements: 17.4, 17.8_

- [x] 2. Implement the Scene Director
  - [x] 2.1 Create `src/memories/sceneDirector.ts`
    - Export `Tape02Beat`, `Tape03Beat`, `ArchiveBeat`, `SceneBeat`, `tape02BeatAt`, `tape03BeatAt`, `archiveBeatAt`, `TAPE02_BEAT_ORDER`, `TAPE03_BEAT_ORDER`, `ARCHIVE_BEAT_ORDER`
    - Internal `safePosition()` maps NaN, ±Infinity and negatives to 0 (a large finite value is not needed because positive Infinity also maps to 0 per Req 1.2)
    - Thresholds: tape-002 19/40, tape-003 20/48, archive-09 13/31/49.5, open-ended final beat
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 2.1, 2.2, 2.3, 6.1, 6.2, 6.3, 10.1, 10.2, 10.3, 10.4_
  - [x] 2.2 Write unit tests in `src/memories/sceneDirector.test.ts`
    - Exact boundaries (for example 18.999/19, 39.999/40, 12.999/13, 49.499/49.5) for all three tapes
    - NaN, -Infinity, Infinity and -5 behave as position 0
    - Positions beyond 60 s return the final beat
    - Clue windows read from the real `memoryCatalog.ts` (frames converted to seconds) lie inside the final beat
    - _Requirements: 1.2, 1.3, 2.4, 6.4, 10.5, 17.1_
  - [ ]* 2.3 Write property test for total coverage and clamping
    - **Property 1: Scene Director total coverage and clamping**
    - **Validates: Requirements 1.1, 1.2, 1.4, 17.2**
  - [ ]* 2.4 Write property test for monotonic beat order
    - **Property 2: Monotonic beat order**
    - **Validates: Requirements 1.1, 17.3**
  - [ ]* 2.5 Write property test for clue windows inside the final beat
    - **Property 3: Clue windows lie inside the final beat**
    - **Validates: Requirements 2.4, 6.4, 10.5**

- [x] 3. Implement the scene string table
  - [x] 3.1 Create `src/memories/sceneStrings.ts`
    - Export `SceneStringKey`, `SCENE_STRINGS` and `sceneString(key, language)`
    - Keys: `noStation`, `clueRecorded` (`CLUE RECORDED` / `PISTA REGISTRADA`), `archiveLive`, `perfectSignal`, `snakeExe`, `lastExit`, `deadFrequency`, `forJ`
    - Invariant strings (`SNAKE.EXE`, `LAST EXIT`, `DEAD FREQUENCY`, `FOR J.`) are identical in en and es; import `Language` from `./i18n`
    - _Requirements: 13.1, 13.4, 13.6_
  - [x] 3.2 Write unit tests in `src/memories/sceneStrings.test.ts`
    - Exact en/es values, `clueRecorded` matches the existing `i18n.ts` pair, invariant strings match across languages
    - _Requirements: 13.4, 13.6, 17.9_
  - [ ]* 3.3 Write property test for translation key parity
    - **Property 8: Translation table key parity**
    - **Validates: Requirements 13.4, 17.9**

- [x] 4. Checkpoint - Ensure all tests pass
  - Run `npx vitest run src/memories`. Ensure all tests pass, ask the user if questions arise.

- [x] 5. Implement Tape 02 scenes
  - [x] 5.1 Create `src/memories/tape02Scenes.ts`
    - Export the shared `BeatContext` type (`ctx`, `t`, `calm`, `language`) and `drawTape02Counter`, `drawTape02Corridor`, `drawTape02Anomaly`
    - Counter: angled reception counter, brass key beside the register, glowing CRT; key glint and monitor glow animate only when `calm` is false
    - Corridor: dark corridor, generator, warning light at no more than 2 Hz, rising smoke, Leo's arm reaching from lowered to extended; static keyframe when `calm`
    - Anomaly: unplugged cable close-up with spark, `23:41`, tracking bands only when `calm` is false, `CLUE RECORDED` via `sceneString` once `clueReveal >= 0.5` inside the clue window (also when `calm`)
    - Canvas 2D primitives only, no assets, no imports from `../arcade` or `../world`
    - _Requirements: 3.1-3.5, 4.1-4.5, 5.1-5.4, 14.1, 14.3, 14.4, 14.6, 16.3_
  - [x] 5.2 Write unit tests in `src/memories/tape02Scenes.test.ts`
    - Each beat draws its required content (`23:41`, `CLUE RECORDED` / `PISTA REGISTRADA` in the clue window)
    - With `calm` true, two positions in one beat give identical fingerprints
    - With `calm` false, animated beats differ over time
    - Strings stay inside 480x360 in en and es
    - _Requirements: 5.2, 5.4, 13.5, 14.1, 14.2, 14.6, 17.6, 17.7, 17.8_

- [x] 6. Implement Tape 03 scenes
  - [x] 6.1 Create `src/memories/tape03Scenes.ts`
    - Export `drawTape03Carrier`, `drawTape03Bridge`, `drawTape03Anomaly`
    - Carrier: radio/oscilloscope display, frequency sweep locking at `89.4 MHz` before the beat ends, waveform spikes, `NO STATION` badge via `sceneString`; when `calm`, a static keyframe showing the locked `89.4 MHz`
    - Bridge: split cutaway of a smoky back room, bridged wires with arcs only when `calm` is false, Sam's silhouette at an emergency phone
    - Anomaly: interference surge highlighting the 89.4 MHz trace, `23:50`, `CLUE RECORDED` once `clueReveal >= 0.5` inside the clue window (also when `calm`)
    - Flashing elements stay at or below 3 per second
    - _Requirements: 7.1-7.5, 8.1-8.4, 9.1-9.3, 14.1, 14.3, 14.4, 14.6, 16.3_
  - [x] 6.2 Write unit tests in `src/memories/tape03Scenes.test.ts`
    - `89.4` and `MHz` drawn identically in en and es; `NO STATION` / `SIN SEÑAL` badge per language (use the exact `es` value from `sceneStrings.ts`)
    - `23:50` and `CLUE RECORDED` in the clue window for both languages and both motion modes
    - Reduced-motion identity within each beat; bounds check in en and es
    - _Requirements: 7.4, 7.5, 9.2, 9.3, 13.5, 13.6, 14.2, 14.6, 17.6, 17.7, 17.8_

- [x] 7. Implement ARCHIVE-09 scenes
  - [x] 7.1 Create `src/memories/archiveScenes.ts`
    - Export `drawArchiveSecurity`, `drawArchiveVcr`, `drawArchiveFire`, `drawArchivePerfect`
    - Security: darkened arcade row, three screens `SNAKE.EXE`, `LAST EXIT`, `DEAD FREQUENCY`, `ARCHIVE-09 REC LIVE` via `sceneString`, moving scanline flicker only when `calm` is false
    - VCR: deck with two reels and glowing ribbon, reels rotate only when `calm` is false, Julian's silhouette ghosted in the CRT glass
    - Fire: shutter with amber glow, embers and smoke and a forward timecode glitch between `23:51` and `23:55` only when `calm` is false
    - Perfect: `100% TRACKING // PERFECT SIGNAL` via `sceneString`, `FOR J.` case under a desk lamp, no noise bands or scanline flicker in any mode, `CLUE RECORDED` once `clueReveal >= 0.5` inside the clue window
    - _Requirements: 11.1-11.7, 12.1-12.6, 14.1, 14.3, 14.4, 14.6, 16.3_
  - [x] 7.2 Write unit tests in `src/memories/archiveScenes.test.ts`
    - Required literals per beat (`SNAKE.EXE`, `LAST EXIT`, `DEAD FREQUENCY`, `ARCHIVE-09 REC LIVE`, `100% TRACKING // PERFECT SIGNAL`, `FOR J.`)
    - `archive-perfect` fingerprints are identical across positions even with `calm` false for noise/scanline elements (no noise or scanline draw calls)
    - `CLUE RECORDED` in the clue window in both languages; reduced-motion identity; bounds check
    - _Requirements: 11.2, 11.3, 12.4, 12.5, 12.6, 13.5, 13.6, 14.2, 14.6, 17.6, 17.7, 17.8_

- [x] 8. Checkpoint - Ensure all tests pass
  - Run `npx vitest run src/memories`. Ensure all tests pass, ask the user if questions arise.

- [x] 9. Wire the scenes into `vhsStory.ts`
  - [x] 9.1 Replace `tapeTwo()` and `confession()` with dispatchers in `src/memories/vhsStory.ts`
    - `tapeTwo`, a new `tapeThree` and a new `archiveNine` call `sceneDirector` and switch to the matching beat draw function
    - Remove the `archive: boolean` flag of `confession()`
    - `drawStory(ctx, tapeId, t, calm, language: Language = 'en')` forwards `language`; `tapeOne(ctx, t, calm)` call and unknown-tape `return false` stay unchanged
    - Remove dead code left behind by the old shared scene only if it is unused
    - _Requirements: 1.5, 1.6, 1.7, 13.2, 15.2_
  - [x] 9.2 Extend `src/memories/vhsStory.test.ts` (or create it if missing)
    - Tape 01 fingerprint regression at representative positions: capture the fingerprints against the unmodified `tapeOne` (record them before touching the file and hard-code them)
    - Unknown tape ID returns `false`
    - Tape 02, 03 and archive-09 fingerprints differ from each other at the same positions
    - Fingerprints differ between each pair of beats of the same tape (via `drawStory`)
    - `language` omitted equals `'en'`
    - _Requirements: 1.5, 1.6, 1.7, 13.2, 17.4, 17.5, 17.10_
  - [ ]* 9.3 Write property test for fingerprint distinctness
    - **Property 4: Frame fingerprints differ across beats and across tapes**
    - **Validates: Requirements 1.5, 17.4, 17.5**
  - [ ]* 9.4 Write property test for reduced-motion static keyframes
    - **Property 5: Reduced motion yields a Static_Keyframe per beat**
    - **Validates: Requirements 14.1, 14.2, 17.7**
  - [ ]* 9.5 Write property test for on-canvas text bounds
    - **Property 6: On-canvas text stays within bounds in both languages**
    - **Validates: Requirements 13.5, 17.8**
  - [ ]* 9.6 Write property test for the CLUE RECORDED label
    - **Property 7: CLUE RECORDED appears in both languages inside the clue window once revealed**
    - **Validates: Requirements 5.4, 9.3, 14.6, 17.6**

- [x] 10. Add the language field to `vhsRenderer.ts`
  - [x] 10.1 Edit `src/memories/vhsRenderer.ts`
    - Add `language?: Language` to `RenderInput` (import type from `./i18n`)
    - `createVhsRenderer(...).draw(input)` reads `input.language ?? 'en'` once per frame and passes it through `drawScene` into `drawStory`
    - Do not change the jitter, chromatic split, band shift, noise or flicker pipeline or the existing try/catch fallback
    - _Requirements: 13.1, 13.2, 13.3, 15.4_
  - [x] 10.2 Extend `src/memories/vhsRenderer.test.ts` (or the existing renderer test file)
    - Omitted `language` renders the same as `'en'`
    - Changing `language` between two `draw` calls changes drawn text without recreating the renderer
    - A throwing beat draw still shows the "VHS signal recovering..." fallback and the next frame draws normally
    - _Requirements: 13.2, 13.3, 15.4_

- [x] 11. Pass `language` through `VhsPlayer.tsx`
  - [x] 11.1 Edit `src/memories/VhsPlayer.tsx`
    - Add `language` to the object passed to `renderer.draw({...})` in the render loop; no new prop or state
    - Keep `reducedDistortion` flowing into `computeVisualParams` unchanged
    - _Requirements: 13.1, 13.3, 14.5, 15.5_
  - [x] 11.2 Extend `src/memories/VhsPlayer.test.ts`
    - Without changing existing expectations, assert that the renderer receives the current `language` and that a language change reaches the next draw call
    - Assert that `reducedDistortion` true reaches the renderer params unchanged
    - _Requirements: 13.3, 14.5, 15.5_

- [x] 12. Add the `[F]` hint regression test
  - [x] 12.1 Add a regression test to `src/memories/VhsPlayer.test.ts`
    - Render a caller-supplied `nextStepHint` ending in `[F]` and assert it appears unchanged
    - Assert that a pickup-phrased hint never renders the literal `[E]`
    - No production code change is expected, because `VhsPlayer.tsx` draws the hint verbatim; if the test exposes a hardcoded `[E]` in `src/memories/`, fix it there
    - _Requirements: 15.5_

- [x] 13. Add the scope guard test
  - [x] 13.1 Create `src/memories/sceneScope.test.ts`
    - Read the source of `sceneDirector.ts`, `sceneStrings.ts`, `tape02Scenes.ts`, `tape03Scenes.ts`, `archiveScenes.ts`, `vhsStory.ts` and `vhsRenderer.ts` and assert none contains `from '../arcade` or `from '../world'`
    - Assert the new scene files contain no image, audio or video loading (`new Image`, `new Audio`, `fetch(`, `.mp4`, `.png`)
    - _Requirements: 15.2, 16.1, 16.2, 16.3, 16.5_

- [x] 14. Final verification
  - Run in order and fix any failure inside `src/memories/` only: `npx vitest run src/memories`, `npm run typecheck`, `npm test`, `npm run build`
  - Confirm each command exits with zero errors and that the build output has zero `[css-syntax-error]` warnings
  - Confirm `git status` shows no change under `src/arcade/`, `src/world/` or `src/core/`
  - _Requirements: 15.5, 16.1, 16.2, 16.4, 16.5, 16.6_

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP. All unit tests are required.
- Property tests use a seeded PRNG with at least 100 iterations and a comment tag such as `// Feature: vhs-scene-enrichment, Property N`.
- The 8 ms frame budget (Req 16.7) is a manual measurement in a development build and is not asserted in CI.
- Browser `prefers-reduced-motion` is read upstream of `VhsPlayer` (outside `src/memories/`). Task 11 only guarantees the `reducedDistortion` boolean reaches the scenes.
- Tape 01 fingerprints in 9.2 must be captured before `vhsStory.ts` is edited.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["2.1"] },
    { "id": 3, "tasks": ["2.2"] },
    { "id": 4, "tasks": ["2.3"] },
    { "id": 5, "tasks": ["2.4"] },
    { "id": 6, "tasks": ["2.5"] },
    { "id": 7, "tasks": ["3.1"] },
    { "id": 8, "tasks": ["3.2"] },
    { "id": 9, "tasks": ["3.3"] },
    { "id": 10, "tasks": ["4"] },
    { "id": 11, "tasks": ["5.1"] },
    { "id": 12, "tasks": ["5.2"] },
    { "id": 13, "tasks": ["6.1"] },
    { "id": 14, "tasks": ["6.2"] },
    { "id": 15, "tasks": ["7.1"] },
    { "id": 16, "tasks": ["7.2"] },
    { "id": 17, "tasks": ["8"] },
    { "id": 18, "tasks": ["9.1"] },
    { "id": 19, "tasks": ["9.2"] },
    { "id": 20, "tasks": ["9.3"] },
    { "id": 21, "tasks": ["9.4"] },
    { "id": 22, "tasks": ["9.5"] },
    { "id": 23, "tasks": ["9.6"] },
    { "id": 24, "tasks": ["10.1"] },
    { "id": 25, "tasks": ["10.2"] },
    { "id": 26, "tasks": ["11.1"] },
    { "id": 27, "tasks": ["11.2"] },
    { "id": 28, "tasks": ["12.1"] },
    { "id": 29, "tasks": ["13.1"] },
    { "id": 30, "tasks": ["14"] }
  ]
}
```
