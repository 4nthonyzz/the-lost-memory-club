# Requirements Document

## Introduction

Tape 01 "The Party That Never Existed" already changes scenery across its timeline. Tape 02, Tape 03 and ARCHIVE-09 still reuse one shared room layout in `src/memories/vhsStory.ts` (`tapeTwo` and `confession`), so each tape looks like a single static backdrop for its full 60 seconds. This feature replaces those visuals with distinct, time-driven scenes drawn procedurally on the existing Canvas 2D VHS screen (480x360).

Current-code facts that ground these requirements (inspected in `src/memories/`):

- `drawStory(ctx, tapeId, t, calm)` in `vhsStory.ts` is the single entry point that draws each tape. `calm` is set from `reducedDistortion`.
- `vhsRenderer.ts` `RenderInput` currently carries no language. Scene text drawn on canvas is therefore not localizable today.
- Tape durations are 60 s for tape-002, tape-003 and archive-09 (`fragments/memoryCatalog.ts`).
- Existing clue windows: tape-002 41-44 s, tape-003 50-54 s, archive-09 50-55 s. Existing subtitle cues in `subtitles.ts` define archive-09 phases at 0.5-12 s, 13-30 s, 31-48 s and 49.5-56 s.
- `src/arcade/` is reserved for a teammate and is out of scope. No external media assets are added.

Planned status: all items below are planned. None are implemented or tested yet.

## Glossary

- **Scene_Renderer**: The canvas drawing code in `src/memories/` (`vhsStory.ts`, `vhsRenderer.ts` and any new scene modules) that paints a tape frame.
- **Scene_Director**: A pure function that maps a tape ID and playback position in seconds to a Scene_Beat identifier.
- **Scene_Beat**: One visually distinct segment of a tape timeline, identified by a stable string ID.
- **Tape_02**: Tape `tape-002`, "23:41 - The Key on the Counter", narrated by Leo.
- **Tape_03**: Tape `tape-003`, "23:50 - The Sabotage", narrated by Sam.
- **ARCHIVE_09**: Tape `archive-09`, "23:00-23:58 - LIVE", narrated by Julian.
- **Clue_Window**: The existing per-tape `clueWindows` frame range in `memoryCatalog.ts`.
- **Capture_Window**: The existing Polaroid capture interval computed by `captureState.ts`.
- **Reduced_Motion_Mode**: The state in which `reducedDistortion` is true, or the browser reports `prefers-reduced-motion: reduce`.
- **Static_Keyframe**: A deterministic frame of a Scene_Beat with no time-varying motion, flashing or strobing.
- **Language**: The `Language` type from `i18n.ts`, with values `en` and `es`.
- **Frame_Fingerprint**: A deterministic hash of the recorded canvas draw-call sequence for one frame, used by tests to compare scenes.
- **Render_Budget**: The existing limits of at most 20,000 triangles, 425 draw calls, 4 lights, 33 textures and 8 MiB texture memory for the 3D scene.

## Requirements

### Requirement 1: Scene selection by tape and timeline

**User Story:** As a player, I want each tape to show different scenes as it plays, so that the tapes do not feel like repeats of one backdrop.

#### Acceptance Criteria

1. THE Scene_Director SHALL return a Scene_Beat identifier as a pure function of tape ID and playback position.
2. WHEN the playback position is negative, NaN or infinite, THE Scene_Director SHALL treat the position as 0.
3. WHEN the playback position exceeds the tape duration, THE Scene_Director SHALL return the final Scene_Beat of that tape.
4. THE Scene_Director SHALL define exactly 3 Scene_Beats for Tape_02, exactly 3 for Tape_03 and exactly 4 for ARCHIVE_09.
5. WHEN the Scene_Renderer draws Tape_02, Tape_03 or ARCHIVE_09, THE Scene_Renderer SHALL draw the scene that belongs to the Scene_Beat returned by the Scene_Director.
6. THE Scene_Renderer SHALL keep drawing Tape 01 with its existing scenes.
7. IF the tape ID is unknown, THEN THE Scene_Renderer SHALL keep the existing fallback behavior and return false from `drawStory`.

### Requirement 2: Tape 02 beat timing

**User Story:** As a player, I want Tape 02 to progress from the counter to the corridor to the clue, so that the footage tells a sequence.

#### Acceptance Criteria

1. WHEN the playback position of Tape_02 is at least 0 s and less than 19 s, THE Scene_Director SHALL return the beat `tape02-counter`.
2. WHEN the playback position of Tape_02 is at least 19 s and less than 40 s, THE Scene_Director SHALL return the beat `tape02-corridor`.
3. WHEN the playback position of Tape_02 is at least 40 s, THE Scene_Director SHALL return the beat `tape02-anomaly`.
4. THE Scene_Director SHALL ensure the Tape_02 Clue_Window of 41 s to 44 s lies entirely inside `tape02-anomaly`.

### Requirement 3: Tape 02 Beat 1, counter and key

**User Story:** As a player, I want to see the Midnight Rentals reception counter and Maya's key, so that the first beat establishes the place and the key.

#### Acceptance Criteria

1. WHILE the beat is `tape02-counter`, THE Scene_Renderer SHALL draw an angled pixel-art view of the Midnight Rentals reception counter.
2. WHILE the beat is `tape02-counter`, THE Scene_Renderer SHALL draw Maya's brass employee key beside the register.
3. WHILE the beat is `tape02-counter` and Reduced_Motion_Mode is off, THE Scene_Renderer SHALL animate a glint that moves across the key.
4. WHILE the beat is `tape02-counter`, THE Scene_Renderer SHALL draw a glowing CRT monitor on the counter.
5. WHILE the beat is `tape02-counter` and Reduced_Motion_Mode is off, THE Scene_Renderer SHALL modulate the monitor glow over time.

### Requirement 4: Tape 02 Beat 2, generator corridor and smoke

**User Story:** As a player, I want to see the dark corridor and the generator, so that the second beat builds tension before the clue.

#### Acceptance Criteria

1. WHILE the beat is `tape02-corridor`, THE Scene_Renderer SHALL draw a dark back corridor containing a generator unit.
2. WHILE the beat is `tape02-corridor` and Reduced_Motion_Mode is off, THE Scene_Renderer SHALL blink a warning indicator on the generator at a rate no greater than 2 Hz.
3. WHILE the beat is `tape02-corridor` and Reduced_Motion_Mode is off, THE Scene_Renderer SHALL animate pixel smoke plumes rising from the generator area.
4. WHILE the beat is `tape02-corridor`, THE Scene_Renderer SHALL draw Leo reaching toward the generator cable.
5. WHILE the beat is `tape02-corridor` and Reduced_Motion_Mode is off, THE Scene_Renderer SHALL advance Leo's reach from a lowered arm to a fully extended arm across the beat.

### Requirement 5: Tape 02 Beat 3, anomaly and clue

**User Story:** As a player, I want a close-up of the sparking cable with the 23:41 timestamp, so that the clue moment is readable.

#### Acceptance Criteria

1. WHILE the beat is `tape02-anomaly`, THE Scene_Renderer SHALL draw a close-up of an unplugged generator cable with a spark.
2. WHILE the beat is `tape02-anomaly`, THE Scene_Renderer SHALL draw the text `23:41` in the scene.
3. WHILE the beat is `tape02-anomaly` and Reduced_Motion_Mode is off, THE Scene_Renderer SHALL apply horizontal tracking distortion bands to the scene.
4. WHILE the beat is `tape02-anomaly` and the playback position lies inside the Tape_02 Clue_Window, THE Scene_Renderer SHALL draw the label `CLUE RECORDED` in the active Language once the existing clue-reveal value is at least 0.5.

### Requirement 6: Tape 03 beat timing

**User Story:** As a player, I want Tape 03 to move from the radio to the back room to the clue, so that the footage tells a sequence.

#### Acceptance Criteria

1. WHEN the playback position of Tape_03 is at least 0 s and less than 20 s, THE Scene_Director SHALL return the beat `tape03-carrier`.
2. WHEN the playback position of Tape_03 is at least 20 s and less than 48 s, THE Scene_Director SHALL return the beat `tape03-bridge`.
3. WHEN the playback position of Tape_03 is at least 48 s, THE Scene_Director SHALL return the beat `tape03-anomaly`.
4. THE Scene_Director SHALL ensure the Tape_03 Clue_Window of 50 s to 54 s lies entirely inside `tape03-anomaly`.

### Requirement 7: Tape 03 Beat 1, 89.4 MHz carrier lock

**User Story:** As a player, I want to watch a radio display sweep and lock onto 89.4 MHz, so that the frequency becomes a memorable detail.

#### Acceptance Criteria

1. WHILE the beat is `tape03-carrier`, THE Scene_Renderer SHALL draw a close-up of a radio or oscilloscope frequency display.
2. WHILE the beat is `tape03-carrier` and Reduced_Motion_Mode is off, THE Scene_Renderer SHALL sweep the displayed frequency and lock it at 89.4 MHz before the beat ends.
3. WHILE the beat is `tape03-carrier` and Reduced_Motion_Mode is off, THE Scene_Renderer SHALL animate waveform spikes on the display.
4. WHILE the beat is `tape03-carrier`, THE Scene_Renderer SHALL draw a `NO STATION` warning badge in the active Language.
5. WHILE the beat is `tape03-carrier` and Reduced_Motion_Mode is on, THE Scene_Renderer SHALL display the locked frequency 89.4 MHz as a Static_Keyframe.

### Requirement 8: Tape 03 Beat 2, bridged generator and emergency call

**User Story:** As a player, I want to see the bridged generator and Sam at the emergency phone, so that the sabotage reads as a physical scene.

#### Acceptance Criteria

1. WHILE the beat is `tape03-bridge`, THE Scene_Renderer SHALL draw a split or cutaway view of a smoky back room.
2. WHILE the beat is `tape03-bridge`, THE Scene_Renderer SHALL draw bridged generator wires in one panel of the view.
3. WHILE the beat is `tape03-bridge` and Reduced_Motion_Mode is off, THE Scene_Renderer SHALL animate arcs along the bridged wires.
4. WHILE the beat is `tape03-bridge`, THE Scene_Renderer SHALL draw Sam's silhouette at an emergency phone or console in the other panel.

### Requirement 9: Tape 03 Beat 3, anomaly and clue

**User Story:** As a player, I want a signal surge that highlights the 89.4 MHz trace and the 23:50 timestamp, so that the clue moment is readable.

#### Acceptance Criteria

1. WHILE the beat is `tape03-anomaly`, THE Scene_Renderer SHALL draw a signal interference surge scene that highlights the untraceable 89.4 MHz trace.
2. WHILE the beat is `tape03-anomaly`, THE Scene_Renderer SHALL draw the text `23:50` in the scene.
3. WHILE the beat is `tape03-anomaly` and the playback position lies inside the Tape_03 Clue_Window, THE Scene_Renderer SHALL draw the label `CLUE RECORDED` in the active Language once the existing clue-reveal value is at least 0.5.

### Requirement 10: ARCHIVE-09 phase timing

**User Story:** As a player, I want ARCHIVE-09 visuals to change with the four subtitle phases, so that the final tape does not sit on one frame.

#### Acceptance Criteria

1. WHEN the playback position of ARCHIVE_09 is at least 0 s and less than 13 s, THE Scene_Director SHALL return the beat `archive-security`.
2. WHEN the playback position of ARCHIVE_09 is at least 13 s and less than 31 s, THE Scene_Director SHALL return the beat `archive-vcr`.
3. WHEN the playback position of ARCHIVE_09 is at least 31 s and less than 49.5 s, THE Scene_Director SHALL return the beat `archive-fire`.
4. WHEN the playback position of ARCHIVE_09 is at least 49.5 s, THE Scene_Director SHALL return the beat `archive-perfect`.
5. THE Scene_Director SHALL ensure the ARCHIVE_09 Clue_Window of 50 s to 55 s lies entirely inside `archive-perfect`.

### Requirement 11: ARCHIVE-09 phases 1 and 2

**User Story:** As a player, I want to see the dark arcade monitor and then the VCR with Julian ghosted in the glass, so that the reveal builds.

#### Acceptance Criteria

1. WHILE the beat is `archive-security`, THE Scene_Renderer SHALL draw a security-monitor view of a darkened arcade row.
2. WHILE the beat is `archive-security`, THE Scene_Renderer SHALL draw three glowing screens labelled `SNAKE.EXE`, `LAST EXIT` and `DEAD FREQUENCY`.
3. WHILE the beat is `archive-security`, THE Scene_Renderer SHALL draw the text `ARCHIVE-09 REC LIVE`.
4. WHILE the beat is `archive-security` and Reduced_Motion_Mode is off, THE Scene_Renderer SHALL draw moving scanline flicker.
5. WHILE the beat is `archive-vcr`, THE Scene_Renderer SHALL draw a close-up of a VCR deck with two magnetic tape reels and a glowing tape ribbon.
6. WHILE the beat is `archive-vcr` and Reduced_Motion_Mode is off, THE Scene_Renderer SHALL rotate both reels.
7. WHILE the beat is `archive-vcr`, THE Scene_Renderer SHALL draw Julian's silhouette ghosted inside the CRT glass.

### Requirement 12: ARCHIVE-09 phases 3 and 4

**User Story:** As a player, I want warm firelight and then a clean perfect-signal close-up, so that the tape ends with calm after the fire.

#### Acceptance Criteria

1. WHILE the beat is `archive-fire`, THE Scene_Renderer SHALL draw the storefront shutter lit by an amber glow.
2. WHILE the beat is `archive-fire` and Reduced_Motion_Mode is off, THE Scene_Renderer SHALL animate rising pixel embers and smoke.
3. WHILE the beat is `archive-fire` and Reduced_Motion_Mode is off, THE Scene_Renderer SHALL advance the on-screen timecode with a forward glitch between 23:51 and 23:55.
4. WHILE the beat is `archive-perfect`, THE Scene_Renderer SHALL draw the text `100% TRACKING // PERFECT SIGNAL`.
5. WHILE the beat is `archive-perfect`, THE Scene_Renderer SHALL draw a close-up of the `FOR J.` archival case on the reception desk under a desk lamp.
6. WHILE the beat is `archive-perfect`, THE Scene_Renderer SHALL draw the scene without noise bands or scanline flicker.

### Requirement 13: Language support

**User Story:** As a Spanish-speaking player, I want scene text in my language, so that the tapes are understandable in both languages.

#### Acceptance Criteria

1. THE `RenderInput` interface SHALL accept a `language` field of type Language.
2. WHERE the `language` field is omitted, THE Scene_Renderer SHALL use `en`.
3. WHEN the `language` field changes during playback, THE Scene_Renderer SHALL draw the next frame with text for the new Language without restarting playback.
4. THE Scene_Renderer SHALL source every translatable scene string from a single table that has an `en` and an `es` entry for each key.
5. THE Scene_Renderer SHALL draw each scene string within the 480x360 canvas bounds in both Languages.
6. THE Scene_Renderer SHALL draw the unit `MHz`, the frequency `89.4`, timestamps and the file names `SNAKE.EXE`, `LAST EXIT`, `DEAD FREQUENCY` and `FOR J.` identically in both Languages.

### Requirement 14: Reduced distortion and reduced motion

**User Story:** As a player sensitive to motion, I want crisp static scenes with no strobing, so that I can watch the tapes comfortably.

#### Acceptance Criteria

1. WHILE Reduced_Motion_Mode is on, THE Scene_Renderer SHALL draw each Scene_Beat as a Static_Keyframe that depends only on the Scene_Beat and Language.
2. WHILE Reduced_Motion_Mode is on, THE Scene_Renderer SHALL produce an identical Frame_Fingerprint for any two playback positions inside the same Scene_Beat.
3. WHILE Reduced_Motion_Mode is on, THE Scene_Renderer SHALL omit full-frame flashes, blinking elements and tracking distortion bands from the new scenes.
4. WHILE Reduced_Motion_Mode is off, THE Scene_Renderer SHALL keep every flashing element in the new scenes at or below 3 flashes per second.
5. WHEN the browser reports `prefers-reduced-motion: reduce`, THE VhsPlayer SHALL pass `reducedDistortion` as true to the Scene_Renderer.
6. WHILE Reduced_Motion_Mode is on, THE Scene_Renderer SHALL still draw the `CLUE RECORDED` label for the existing clue-reveal conditions.

### Requirement 15: Preserve capture, anomaly timing and clue triggers

**User Story:** As a player, I want Polaroid capture and clue discovery to work exactly as before, so that the new visuals do not break progress.

#### Acceptance Criteria

1. THE Scene_Renderer SHALL leave unchanged the `clueWindows`, `duration`, anomaly timing and Capture_Window values in `memoryCatalog.ts`, `captureState.ts` and `vhsVisuals.ts`.
2. THE Scene_Renderer SHALL draw using only values passed in `RenderInput` and SHALL NOT dispatch game events or write to LocalStorage.
3. WHEN a Capture_Window is open, THE Scene_Renderer SHALL show the same scene as the Scene_Director returns for that position.
4. IF the canvas drawing code throws for any Scene_Beat, THEN THE Scene_Renderer SHALL show the existing "VHS signal recovering..." fallback and continue running subsequent frames.
5. THE existing tests in `src/memories/captureState.test.ts`, `captureOrder.test.ts`, `VhsPlayer.test.ts` and `vhsVisuals.test.ts` SHALL continue to pass without edits to their expectations.

### Requirement 16: Scope, assets and budgets

**User Story:** As a maintainer, I want the change contained, so that teammates' work and performance budgets are not affected.

#### Acceptance Criteria

1. THE feature SHALL limit source changes to `src/memories/` and the spec folder.
2. THE feature SHALL leave every file under `src/arcade/` unmodified.
3. THE Scene_Renderer SHALL draw every new scene from Canvas 2D primitives and SHALL NOT load image, audio or video assets.
4. THE feature SHALL NOT change the 3D scene, so the Render_Budget continues to pass.
5. THE feature SHALL leave `src/world/boundary.test.ts` and all existing tests passing.
6. WHEN `npm run typecheck`, `npm test` and `npm run build` run, THE project SHALL complete each command with zero errors and zero `[css-syntax-error]` warnings.
7. THE Scene_Renderer SHALL complete each frame draw of a new scene in under 8 ms on a mid-range laptop, measured in a development build.

### Requirement 17: Automated tests

**User Story:** As a maintainer, I want tests that prove scenes differ per tape and over time, so that regressions to a single backdrop are caught.

#### Acceptance Criteria

1. THE test suite SHALL verify that the Scene_Director returns the Scene_Beat IDs and boundaries defined in Requirements 2, 6 and 10.
2. FOR ALL finite playback positions in 0 to 60 s, THE Scene_Director SHALL return a Scene_Beat that belongs to the requested tape (property-based test).
3. FOR ALL playback positions p1 less than or equal to p2, THE Scene_Director SHALL return a beat index for p1 that is less than or equal to the index for p2 (monotonic beat order property).
4. THE test suite SHALL verify, using a recording canvas context, that Frame_Fingerprints differ between each pair of Scene_Beats of the same tape.
5. THE test suite SHALL verify that Frame_Fingerprints of Tape_02, Tape_03 and ARCHIVE_09 differ from each other at the same playback position.
6. THE test suite SHALL verify that each Scene_Beat draws its required text, `CLUE RECORDED` inside each Clue_Window, in both `en` and `es`.
7. THE test suite SHALL verify that, in Reduced_Motion_Mode, Frame_Fingerprints are identical for different positions within one Scene_Beat.
8. THE test suite SHALL verify that no scene string is drawn outside the 480x360 canvas bounds in `en` and `es`.
9. THE test suite SHALL verify that the translation table has the same keys for `en` and `es`.
10. THE test suite SHALL verify that the Tape 01 Frame_Fingerprint is unchanged at representative positions.
