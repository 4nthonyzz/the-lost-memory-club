# Design Document

## Overview

Four targeted fixes plus one UI redesign. Exact causes are unconfirmed, so each section names the suspected cause and says where it is verified. Language: TypeScript (React, Vitest, fast-check where already used).

## Architecture

- `src/core`: reducer and progression rules change. No contract changes.
- `src/world`: layout data changes only (placements, collider padding). No new meshes.
- `src/ui`: `CabinetMenu.tsx`, `ui.css`, `flowStrings.ts`, `ArcadeCabinets.tsx`.
- `src/App.tsx`: wires events, retry state and key reset. It is the only integration point between peer modules.

## Components and Interfaces

### 1. Token placement and single pickup (Req 2)

- In `roomLayout.ts` PICKUP_PLACEMENT, move `token-couch` onto an open clear surface or shelf edge with a straight walkable approach. Verify the chosen spot in code during task 1 by checking collider rectangles, including `abandoned-chair`.
- Duplicate pickup: verify in code during task 1 whether the cause is a missing "already collected" guard in the reducer, a world mesh that stays targetable, or an App handler that fires twice. Expected fix:
  - Reducer: a collect event for an already-collected token returns the same state (identity). The counter derives from a set of collected ids, so it cannot exceed the number of unique tokens.
  - World/App: hide collected tokens and filter them from targeting using the existing collected-ids state.
- Update EN/ES `token-couch` text in `flowStrings.ts` only if the location wording changes.

### 2. Capture order unlock (Req 3)

- Verify in code during task 2 how `PHOTO_CAPTURED` and `CLUE_FOUND` are handled in `gameReducer.ts` and `progression.ts`. Suspected causes: the photo is rejected when the clue is not yet found, or the unlock is evaluated on one event only.
- Expected fix: both handlers record their fact unconditionally (when valid for the tape), then call one shared pure function `isCabinetUnlocked(state, tape)`, that returns true when clue and Polaroid are both present. Unlock is applied after either event. If the App gates photo capture, relax the gate during this task.

### 3. Corridor colliders and input reset (Req 4)

- Reduce padding values for the reception desk, couch and walkway colliders in `roomLayout.ts`. Colliders must still cover visible meshes within the `routeSmoothness` tolerance. Verify the current padding and tolerance in code during task 3.
- Add a no-stall route test through desk, TV/VCR, couch and shelves using the existing route test helpers.
- Input reset: verify in code during task 3 where held keys are stored (likely a keys ref or store in world input). Expose a reset through the App shell and call it from an effect when any Modal closes. Because `world` cannot import `ui`, the App passes a reset signal (for example an incrementing counter prop) to the world.

### 4. CRT CabinetMenu and retry flow (Req 5)

- `CabinetMenu.tsx` receives props: cabinet id, `retry: boolean`, rescue status, token count, language, reduced distortion, `onStart`, `onExit`. It imports no arcade, world or memories code.
- Visuals: CSS variables per cabinet theme (phosphor green; crimson/amber; cyan/amber), scanline and flicker via CSS animation, inline SVG pixel emblems (snake; labyrinth with shadow figure; oscilloscope waveform).
- Keyboard: a `selectedIndex` state over two buttons. Up/W and Down/S move selection, Enter activates, Escape calls `onExit`. Click activates directly. Buttons are real `<button>` elements with focus styling.
- Reduced distortion: a class on the root disables the flicker and scanline animations.
- Retry flow: in `ArcadeCabinets.tsx` and `App.tsx`, a loss or Retry click sets a per-cabinet `lastRunLost` state and returns to the CabinetMenu with `retry = true`. Verify in code during task 4 where the loss path currently restarts gameplay. Token spend, `ARCADE_WON` and `ARCADE_FAILED` stay as is. Any retry state is UI-local and not persisted.
- Strings: add EN/ES keys to the existing UI strings module.

## Data Models

No new persistent fields are planned. If task 1 needs one, it must be versioned and loaded safely from malformed LocalStorage.

## Error Handling

- Duplicate or unknown token ids in collect events return unchanged state.
- Events for unknown tapes leave state unchanged.
- Missing cabinet theme data falls back to the SNAKE.EXE theme.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system. Properties bridge human-readable specs and machine-verifiable guarantees.*

### Property 1: Token counter counts unique tokens

For any sequence of token collect events, including repeats, the token counter equals the number of distinct token ids collected, and never exceeds 3.

**Validates: Requirements 2.5, 2.6**

### Property 2: Capture order independence

For any tape, applying `CLUE_FOUND` then `PHOTO_CAPTURED` and applying `PHOTO_CAPTURED` then `CLUE_FOUND` yield the same unlock state, with the linked cabinet unlocked.

**Validates: Requirements 3.1, 3.2, 3.3**

### Property 3: Collected tokens are not targetable

For any set of collected token ids, the interactable list contains none of those ids.

**Validates: Requirements 2.4**

### Property 4: Menu selection stays in range

For any sequence of Up, Down, W and S key presses, the selected button index stays within the two buttons, and Enter activates the button at that index.

**Validates: Requirements 5.6, 5.7**

## Testing Strategy

- Property tests (at least 100 runs, tagged `Feature: arcade-loop-fixes, Property N`) for Properties 1 to 4 where the logic is pure.
- Example tests: `token-couch` reachability against colliders, no-stall route, key reset on modal close, CabinetMenu loss shows RETRY, Escape triggers EXIT, EN/ES strings present, reduced-distortion class removes animation.
- Regression: existing tests, `boundary.test.ts`, budget tests, `npm run typecheck`, `npm test`, `npm run build` with zero CSS warnings.
