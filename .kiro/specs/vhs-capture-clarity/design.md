# Design Document: VHS Capture Clarity

## Overview

This feature makes the Polaroid-capture moment in `VhsPlayerContent` (`src/memories/VhsPlayer.tsx`) unmistakable, gives honest feedback about what the capture unlocked, and tells the player how to recover a missed anomaly. It also records the result of a CSS-syntax-warning build check.

All logic lives in `src/memories/` (pure helpers + the existing component) and `src/ui/` (string tables only, no new UI component is required there). The only change outside those folders is optional: `src/App.tsx` may pass one additional read-only prop, `canUnlockCabinet`, into the existing `VhsPlayerBoundary` so the player (in `src/memories/`) can decide which confirmation variant to show without importing anything from `src/core/progression.ts` into `src/memories/` beyond what it already imports indirectly through `src/App.tsx`. No file under `src/world/**` is touched. No `GameEvent` payload in `src/core/contracts.ts` changes; the existing `onPhotoCaptured(tapeId, photoId)` callback keeps emitting the single `PHOTO_CAPTURED` event, and `gameReducer` remains the only place that writes `GameState`.

### Why a prop instead of importing progression logic into `memories/`

`src/memories/VhsPlayer.tsx` does not currently import `src/core/progression.ts`. Per the architecture guardrail against unnecessary new cross-module coupling, and because `canUnlockArcade` needs the full `GameState` (which the VHS station does not otherwise receive), the cleanest option is: `App.tsx` (the shell, which already reads `GameState`) computes one boolean — "will the cabinet linked to this tape be unlockable once this photo is stored" — and passes it down as a prop. This keeps `VhsPlayer.tsx` a pure function of its own small view of the world, matches the existing pattern where `App.tsx` already computes `arcadeAwakenedNotice` and other derived text for the memories/ui boundary, and avoids a new dependency edge between modules.

```typescript
// src/memories/VhsPlayer.tsx (extended prop)
export interface VhsPlayerProps {
  // ...existing fields unchanged...
  /**
   * True when capturing this tape's Polaroid would make the next cabinet playable
   * (i.e. canUnlockArcade(state, gameId) is true once the photo is stored).
   * Optional for compatibility with any other embedder; defaults to false (never claims "unlocked").
   */
  willUnlockArcade?: boolean;
  /** Plain-text name of the first missing prerequisite, used only when willUnlockArcade is false. Optional. */
  nextStepHint?: string;
}
```

`App.tsx` computes both values next to where it already builds `deckTape` and passes them alongside the existing props:

```typescript
// src/App.tsx (wiring only, inside the station === 'vhs' render branch)
const link = deckTape ? ACT_LINKS.find((l) => l.tapeId === deckTape.id) : undefined;
const willUnlockArcade = link ? canUnlockArcade(gameReducer(state, { type: 'PHOTO_CAPTURED', tapeId: link.tapeId, photoId: `${link.tapeId}-memory` }), link.gameId) : false;
const nextStepHint = objectiveLine(state, language);
```

This reuses the existing pure `gameReducer` and `canUnlockArcade` to simulate "what would be true after this capture," so the confirmation text is always derived from the real unlock rule and never hardcoded.

## Architecture

```
App.tsx (shell)
  ├─ computes willUnlockArcade, nextStepHint from GameState (read-only)
  └─ passes as props to VhsPlayerBoundary → VhsPlayerContent

src/memories/VhsPlayer.tsx
  ├─ captureState.ts (NEW, pure)      — anomaly window / missed-tape predicates
  ├─ captureCopy.ts (NEW, pure)       — confirmation + missed-message text builder
  └─ i18n.ts (EXTENDED)               — new EN/ES string keys

src/memories/VhsPlayer.css (EXTENDED) — Anomaly_HUD, Capture_Button, Missed_Message styles
                                         + prefers-reduced-motion / .vhs-player--reduced rules
```

No new top-level files are added to `src/ui/`; `src/ui/strings.ts` gains no new keys because the feature's text lives entirely inside the VHS player (memories module), consistent with the existing `capturePrompt`/`captured` strings already in `src/memories/i18n.ts`.

## Components and Interfaces

### `src/memories/captureState.ts` (new, pure)

```typescript
import { TRANSPORT_FPS, type TapeDefinition } from './restoration/types';

/** Seconds before/after a clue window during which the Polaroid can be taken. Matches existing VhsPlayer constants. */
export const CAPTURE_LEAD = 1;
export const CAPTURE_TAIL = 2.5;

/** True while the Anomaly_Window for the tape's one Polaroid is open and the photo is not yet captured. */
export function isCaptureWindowOpen(tape: TapeDefinition, position: number, photoTaken: boolean): boolean {
  if (photoTaken) return false;
  return tape.clueWindows.some(
    (w) => position >= w.startFrame / TRANSPORT_FPS - CAPTURE_LEAD && position <= w.endFrame / TRANSPORT_FPS + CAPTURE_TAIL,
  );
}

/** True when a finished (stopped) playback should show the Missed_Message: the tape has at least one
 *  clue window (offers a Polaroid), playback reached the end, and the photo was never captured. */
export function shouldShowMissedMessage(tape: TapeDefinition, mode: 'stopped' | 'playing' | 'paused' | 'rewind' | 'ffwd', position: number, photoTaken: boolean): boolean {
  if (photoTaken || tape.clueWindows.length === 0) return false;
  return mode === 'stopped' && position >= tape.duration;
}
```

This factors the existing `captureReady` boolean expression (currently inlined in `VhsPlayer.tsx`) into a named, unit-testable predicate, and adds the symmetric "missed" predicate. `VhsPlayer.tsx` is updated to call these functions instead of repeating the inline expression, so there is a single source of truth for "is the window open."

### `src/memories/captureCopy.ts` (new, pure)

```typescript
import type { Language } from './i18n';

export interface CaptureConfirmation {
  /** First line, always shown. */
  headline: string;
  /** Second line: unlock announcement or the missing-prerequisite hint. Empty string if none. */
  detail: string;
}

/**
 * Builds the two-line confirmation shown after a successful capture.
 * willUnlockArcade must reflect the real canUnlockArcade result computed by the caller (App.tsx);
 * this function never guesses and never claims ARCADE UNLOCKED unless told to.
 */
export function buildCaptureConfirmation(willUnlockArcade: boolean, nextStepHint: string, language: Language): CaptureConfirmation {
  const es = language === 'es';
  if (willUnlockArcade) {
    return { headline: es ? 'POLAROID CAPTURADA' : 'POLAROID CAPTURED', detail: es ? 'RECREATIVA DESBLOQUEADA' : 'ARCADE UNLOCKED' };
  }
  return { headline: es ? 'POLAROID CAPTURADA' : 'POLAROID CAPTURED', detail: nextStepHint };
}
```

### `src/memories/i18n.ts` (extended `PlayerStrings`)

New keys added to both `EN` and `ES` string tables (existing keys are untouched):

```typescript
export interface PlayerStrings {
  // ...existing fields...
  anomalyHud: string;        // 'ANOMALY DETECTED — CAPTURE IT NOW' / 'ANOMALÍA DETECTADA — CAPTÚRALA YA'
  captureButton: string;     // '[SPACE] CAPTURE ANOMALY NOW!' / '[ESPACIO] ¡CAPTURA LA ANOMALÍA YA!'
  missedAnomaly: string;     // 'Anomaly missed — Replay the tape and press [SPACE] during the distortion to capture the Polaroid'
                              // / 'Anomalía perdida — Reproduce la cinta de nuevo y pulsa [ESPACIO] durante la distorsión para capturar la Polaroid'
}
```

### `src/memories/VhsPlayer.tsx` (modified)

- Replaces the inline `captureReady` expression with `isCaptureWindowOpen(tape, state.position, photoTaken)`.
- Adds `missed = shouldShowMissedMessage(tape, state.mode, state.position, photoTaken)` and renders the Missed_Message `role="status"` element when true; clears automatically because `missed` is derived, not stored state — pressing Play again changes `state.mode`/`state.position` and `missed` becomes `false` on the next render (Requirement 3.5).
- Replaces the existing plain `<button className="vhs-capture-prompt">` with the Anomaly_HUD (an `aria-live="polite"` `<div>` showing `strings.anomalyHud`) plus the `<button className="vhs-capture-button">` showing `strings.captureButton`; both render only while `isCaptureWindowOpen(...)` is true, and both disappear in the same render pass once `photoTaken` becomes true or the window predicate turns false (Requirements 1.5, 1.6).
- On successful `capturePhoto()`, builds `buildCaptureConfirmation(props.willUnlockArcade ?? false, props.nextStepHint ?? '', language)` and shows it via the existing `vhs-notice` `role="status"` element (headline + detail on two lines), replacing the old flat `strings.captured` text for the `'photo'` notice kind.
- `setFlash(!reducedDistortion)` is unchanged (already skips the flash under Reduced_Distortion — Requirement 1.10 is already satisfied by existing code and is covered by a regression test).
- Space handling (`handleKeyDown`) is unchanged: it already calls `capturePhoto()` when `captureReady` (now `isCaptureWindowOpen`) is true, and the new button's `onClick` calls the same `capturePhoto` function, satisfying Requirement 1.3/1.4 structurally (one function, two triggers).

### `src/memories/VhsPlayer.css` (extended)

- `.vhs-anomaly-hud`: high-contrast banner (reuses the existing `--vhs-accent` custom property family already used by `.vhs-notice`, but with a stronger warning palette — amber/red on near-black, chosen for ≥7:1 contrast), `animation: vhs-capture-pulse 1.1s ease-in-out infinite`.
- `.vhs-capture-button`: real button, visible `:focus-visible` outline (`outline: 3px solid #fff2c6; outline-offset: 2px`), replaces `.vhs-capture-prompt` (renamed/restyled, same element role).
- `.vhs-missed-message`: same contrast family as `.vhs-notice`, no default animation (static banner, not time-limited like the toast notices).
- `.vhs-player--reduced .vhs-anomaly-hud, .vhs-player--reduced .vhs-capture-button { animation: none; }` and a matching `@media (prefers-reduced-motion: reduce)` block, following the exact pattern already used for `.vhs-notice` at the bottom of the file (lines ~384-392 today).

## Data Models

No changes to `GameState`, `GameEvent`, or any persisted shape in `src/core/contracts.ts`. All new state is either derived (pure functions of existing props/state) or local component state (`notice`, `photoTaken` — both already exist).

## Error Handling

- `buildCaptureConfirmation` and the window/missed predicates are total pure functions with no thrown branches; malformed inputs (e.g. a tape with an empty `clueWindows` array) simply produce `false`/an empty detail line, never an exception.
- If `willUnlockArcade`/`nextStepHint` props are omitted (e.g., a future embedder or a boundary fallback), defaults (`false`, `''`) ensure the component never claims `ARCADE UNLOCKED` incorrectly (fails safe toward the more conservative, honest message).
- The existing `VhsPlayerBoundary` error boundary already catches any render-time throw from `VhsPlayerContent` and shows a safe fallback; no change needed there.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — a formal statement about what the system should do.*

### Property 1: Capture window matches the predicate exactly

For any tape with at least one clue window and any playback position, `isCaptureWindowOpen(tape, position, photoTaken)` returns `true` if and only if `photoTaken` is `false` and `position` falls within `[window.startFrame / FPS - CAPTURE_LEAD, window.endFrame / FPS + CAPTURE_TAIL]` for at least one clue window.

**Validates: Requirements 1.1, 1.5, 1.6**

### Property 2: Capturing always closes the window

For any tape and any position where `isCaptureWindowOpen(tape, position, false)` is `true`, `isCaptureWindowOpen(tape, position, true)` is `false`.

**Validates: Requirements 1.6**

### Property 3: Confirmation claims ARCADE UNLOCKED only when told to

For any boolean `willUnlockArcade` and any hint string, `buildCaptureConfirmation(willUnlockArcade, hint, language).detail` contains `ARCADE UNLOCKED` (or `RECREATIVA DESBLOQUEADA`) if and only if `willUnlockArcade` is `true`.

**Validates: Requirements 2.1, 2.2, 2.4**

### Property 4: Confirmation never fabricates the unlock text when it should show the hint

For any `hint` string that does not itself contain `ARCADE UNLOCKED` and any `willUnlockArcade = false`, `buildCaptureConfirmation(false, hint, language).detail === hint`.

**Validates: Requirements 2.2, 2.3**

### Property 5: Missed message is shown exactly for finished, un-captured, Polaroid-bearing tapes

For any tape, transport mode, position and `photoTaken` flag, `shouldShowMissedMessage(tape, mode, position, photoTaken)` is `true` if and only if `photoTaken` is `false`, `tape.clueWindows.length > 0`, `mode === 'stopped'`, and `position >= tape.duration`.

**Validates: Requirements 3.1, 3.3, 3.4, 3.7**

### Property 6: Missed message is never shown once captured, regardless of replay

For any tape and any sequence of transport states, once `photoTaken` becomes `true`, `shouldShowMissedMessage(tape, mode, position, true)` is `false` for every subsequent `mode`/`position` pair, including after the tape is replayed to its end again.

**Validates: Requirements 3.3, 3.4**

### Property 7: Archive tape (no clue windows) never shows the missed message

For the Archive tape definition, which has one clue window reserved for perfect tracking and offers no Polaroid (`photoIdForTape` is not applicable), `shouldShowMissedMessage` returns `false` for every reachable `(mode, position)` pair when `photoTaken` is `false`. *(Tested as a worked example against the real `ARCHIVE_TAPE` fixture rather than as a property, since it is one fixed tape, not a universally quantified input — see Testing Strategy.)*

**Validates: Requirements 3.7**

## Testing Strategy

**Unit tests** (`src/memories/captureState.test.ts`, `src/memories/captureCopy.test.ts`):
- Specific examples: window just before/after lead and tail boundaries, `photoTaken` true suppressing the window, Archive tape never showing the missed message (Requirement 3.7 worked example), EN/ES string pairs present for all new `PlayerStrings` keys.

**Property tests** (same files, using a lightweight generator over synthetic `TapeDefinition` fixtures — no new dependency is introduced; generation is done with plain `Math.random`-seeded loops consistent with the project's existing test style, 100+ iterations per property):
- Properties 1, 2, 5, 6 above.
- Property 3 and 4 generate random boolean/string combinations.

**Component tests** (`src/memories/VhsPlayer.test.tsx`, new, following the existing `@vitest-environment jsdom` + `@testing-library/react` pattern used by `src/ui/*.test.ts`):
- Capture_Button renders only during the window and disappears after capture or window end.
- Clicking the Capture_Button and pressing Space both call `onPhotoCaptured` exactly once per window (Requirement 2.7).
- `aria-live` region and `role="status"` regions are present with the expected text (Requirements 1.7, 2.8, 3.6).
- `.vhs-player--reduced` class suppresses the flash and is present on the HUD/button/message elements (Requirements 1.9, 1.10, 2.9, 3.8 — animation itself is CSS and is not asserted in jsdom; presence of the modifier class is asserted instead, same approach as the existing `vhs-player--reduced` tests).
- Confirmation shows `ARCADE UNLOCKED` / the missing-prerequisite hint depending on the `willUnlockArcade` prop (Requirements 2.1–2.6).
- Missed_Message appears at tape end without a captured photo and disappears on replay (Requirements 3.1, 3.5).

**Integration/smoke check** (manual task step, not a test file): run `npm run build` and inspect output for `[css-syntax-error]` warnings; fix any found in `src/memories/` or `src/ui/`, report (without editing) any found elsewhere, and record "clean, no change" if none are found (Requirement 4).

**Verification commands**: `npm run typecheck`, `npm test` (≥1,377 passing), `npm run build` (Requirement 5).
