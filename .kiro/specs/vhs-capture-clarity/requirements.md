# Requirements Document

## Introduction

During VHS playback in The Lost Memory Club, the player can take one Polaroid per act tape while the anomaly (clue) window plays. Today the only cue is a small pill button, and nothing tells the player when the Polaroid was missed or what the capture achieved. This feature makes the capture unmistakable ("scare me, then make it easy"): a prominent pulsing prompt plus a clickable `[SPACE] CAPTURE ANOMALY NOW!` button on the CRT overlay, an honest confirmation after capture, and a recovery message when a tape ends without its Polaroid. It also records a build check for CSS syntax warnings.

Scope: `src/memories/` and `src/ui/`. A single optional prop is passed from `src/App.tsx` (the only wiring change). `src/world/**` and the shared event payloads in `src/core/contracts.ts` are not modified. Status of every item below is **planned** until its tasks are completed and tested.

## Glossary

- **VHS_Player**: The `VhsPlayerContent` React component in `src/memories/VhsPlayer.tsx` that renders the CRT screen, OSD and controls.
- **CRT_Overlay**: The `.vhs-screen` area of the VHS_Player on which prompts and notices are drawn.
- **Act_Tape**: One of the three tapes listed in `ACT_LINKS` (`src/core/progression.ts`). Each Act_Tape offers exactly one Polaroid.
- **Anomaly_Window**: The span of playback time during which the Polaroid can be taken for an Act_Tape. It opens when the clue for that tape is detected (clue window start plus 0.4 s) and closes 2.5 s after the clue window end.
- **Capture_Action**: Taking the Polaroid. It is triggered either by pressing Space or by activating the Capture_Button, and both run the same function.
- **Capture_Button**: The real `<button>` labelled `[SPACE] CAPTURE ANOMALY NOW!` shown on the CRT_Overlay during the Anomaly_Window.
- **Anomaly_HUD**: The high-contrast pulsing banner shown on the CRT_Overlay together with the Capture_Button.
- **Capture_Confirmation**: The notice shown on the CRT_Overlay after a successful Capture_Action.
- **Missed_Message**: The recovery message shown when an Act_Tape finishes without its Polaroid captured.
- **Game_State**: The persistent `GameState` defined in `src/core/contracts.ts`.
- **Arcade_Unlockable**: The condition `canUnlockArcade(state, gameId)` from `src/core/progression.ts` is true for the cabinet linked to the tape.
- **Objective_Hint**: The one-line next-step text produced by `objectiveLine` in `src/memories/storyFlow.ts` and shown by `src/App.tsx`.
- **Reduced_Distortion**: The player preference `reducedDistortion`, or the operating-system setting `prefers-reduced-motion: reduce`.
- **Build_Check**: Running `npm run build` and reading its output for `[css-syntax-error]` warnings.

## Requirements

### Requirement 1: Unmistakable anomaly capture prompt

**User Story:** As a player, I want an unmistakable prompt and button while the Polaroid can be taken, so that I never miss the anomaly because I did not notice it.

#### Acceptance Criteria

1. WHILE an Act_Tape is playing, the Anomaly_Window is active, and the Polaroid for that tape is not captured, THE VHS_Player SHALL show the Anomaly_HUD and the Capture_Button on the CRT_Overlay.
2. THE Capture_Button SHALL be a `<button type="button">` whose visible text is `[SPACE] CAPTURE ANOMALY NOW!` in English and `[ESPACIO] ¡CAPTURA LA ANOMALÍA YA!` in Spanish.
3. WHEN the player activates the Capture_Button by click, Enter or Space while it has focus, THE VHS_Player SHALL run the same Capture_Action as pressing Space during the Anomaly_Window.
4. WHEN the player presses Space during the Anomaly_Window, THE VHS_Player SHALL run the Capture_Action and SHALL NOT toggle playback.
5. WHEN the Anomaly_Window ends, THE VHS_Player SHALL remove the Anomaly_HUD and the Capture_Button within one rendered frame.
6. WHEN the Capture_Action succeeds, THE VHS_Player SHALL remove the Anomaly_HUD and the Capture_Button within one rendered frame.
7. WHEN the Anomaly_HUD appears, THE VHS_Player SHALL announce its text through an `aria-live` region.
8. WHEN the Capture_Button receives keyboard focus, THE VHS_Player SHALL display a visible focus indicator with a contrast ratio of at least 3:1 against the adjacent background.
9. WHILE Reduced_Distortion is active, THE Anomaly_HUD SHALL display without pulsing, glitch or flicker animation and SHALL keep the same text and contrast.
10. WHILE Reduced_Distortion is active, THE Capture_Action SHALL skip the full-screen flash.
11. THE Anomaly_HUD text and Capture_Button text SHALL have a contrast ratio of at least 7:1 against their background.

### Requirement 2: Capture confirmation and next step

**User Story:** As a player, I want clear feedback after I take the Polaroid, so that I know what it did and what to do next.

#### Acceptance Criteria

1. WHEN the Capture_Action succeeds AND Arcade_Unlockable is true for the cabinet of that tape, THE VHS_Player SHALL show the Capture_Confirmation text `POLAROID CAPTURED — ARCADE UNLOCKED` in English and `POLAROID CAPTURADA — RECREATIVA DESBLOQUEADA` in Spanish.
2. WHEN the Capture_Action succeeds AND Arcade_Unlockable is false for the cabinet of that tape, THE VHS_Player SHALL show the Capture_Confirmation text `POLAROID CAPTURED` followed by a second line naming the first missing prerequisite.
3. THE VHS_Player SHALL derive the prerequisite named in the second line of Requirement 2.2 from `canUnlockArcade` inputs: the previous cabinet not yet won, or the tape or clue missing.
4. THE VHS_Player SHALL display the text `ARCADE UNLOCKED` only when Arcade_Unlockable is true after the Polaroid is stored in Game_State.
5. WHEN the Capture_Action succeeds, THE Objective_Hint SHALL update to the next step without any player input.
6. WHEN the Capture_Action succeeds AND Arcade_Unlockable is true, THE Capture_Confirmation SHALL include the Objective_Hint text for the next step.
7. WHEN the Capture_Action succeeds, THE VHS_Player SHALL emit exactly one `PHOTO_CAPTURED` event through the existing `onPhotoCaptured` callback and SHALL NOT write persistent state directly.
8. WHEN the Capture_Confirmation is shown, THE VHS_Player SHALL announce it through a `role="status"` region.
9. WHILE Reduced_Distortion is active, THE Capture_Confirmation SHALL display without entry animation.

### Requirement 3: Missed anomaly recovery message

**User Story:** As a player who missed the anomaly, I want a clear message telling me how to retry, so that I do not get stuck.

#### Acceptance Criteria

1. WHEN an Act_Tape finishes playing AND the Polaroid for that tape is not captured, THE VHS_Player SHALL show the Missed_Message `Anomaly missed — Replay the tape and press [SPACE] during the distortion to capture the Polaroid` on the CRT_Overlay.
2. THE VHS_Player SHALL provide the Missed_Message in Spanish as `Anomalía perdida — Reproduce la cinta de nuevo y pulsa [ESPACIO] durante la distorsión para capturar la Polaroid`.
3. IF the Polaroid for the Act_Tape is already captured, THEN THE VHS_Player SHALL NOT show the Missed_Message, including on a replay of that tape.
4. IF the Polaroid for the Act_Tape was captured during the current playback, THEN THE VHS_Player SHALL NOT show the Missed_Message at the end of that playback.
5. WHEN the player restarts playback after the Missed_Message is shown, THE VHS_Player SHALL remove the Missed_Message.
6. THE VHS_Player SHALL announce the Missed_Message through a `role="status"` region.
7. THE VHS_Player SHALL NOT show the Missed_Message for a tape that offers no Polaroid, including the Archive tape.
8. THE Missed_Message SHALL have a contrast ratio of at least 7:1 against its background and SHALL be shown without animation while Reduced_Distortion is active.

### Requirement 4: CSS syntax warning check

**User Story:** As a developer, I want the production build free of CSS syntax warnings from our own folders, so that real problems are not hidden by noise.

#### Acceptance Criteria

1. WHEN the Build_Check runs, THE build SHALL be inspected for `[css-syntax-error]` warnings and each warning SHALL be recorded with its source file.
2. IF a `[css-syntax-error]` warning originates in `src/memories/` or `src/ui/`, THEN THE developer SHALL fix the stylesheet so the warning no longer appears, using valid 6-digit hex colours where a malformed hex is the cause.
3. IF no `[css-syntax-error]` warning appears, THEN THE developer SHALL record that the build is clean and make no stylesheet change.
4. IF a `[css-syntax-error]` warning originates outside `src/memories/` and `src/ui/`, THEN THE developer SHALL report the file and warning text and SHALL NOT edit that file.
5. THE developer SHALL NOT modify any file under `src/world/**`.

### Requirement 5: Tests and verification

**User Story:** As a maintainer, I want the change covered by tests and verified end to end, so that regressions are caught.

#### Acceptance Criteria

1. THE feature SHALL ship with automated tests for the capture-state logic, the Capture_Confirmation variants, the Missed_Message conditions and the VHS_Player overlay behaviour.
2. THE feature SHALL leave `src/core/contracts.ts` and all `GameEvent` payloads unchanged.
3. THE feature SHALL keep every EN and ES string pair in `src/memories/i18n.ts` complete (same keys in both languages).
4. WHEN `npm run typecheck` runs, THE project SHALL report zero errors.
5. WHEN `npm test` runs, THE project SHALL pass all tests, with at least 1,377 passing.
6. WHEN `npm run build` runs, THE project SHALL complete with zero `[css-syntax-error]` warnings attributable to `src/memories/` or `src/ui/`.
