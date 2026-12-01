# Implementation Plan: Arcade Loop Fixes

## Overview

Four sequential fixes, each with its tests in the same sub-task. Verify root causes in code before changing behaviour.

## Tasks

- [x] 1. Token placement and single pickup
  - [x] 1.1 Relocate `token-couch` and enforce single pickup
    - Move `token-couch` in `src/world/layout/roomLayout.ts` PICKUP_PLACEMENT to an unobstructed surface with a straight approach, and update EN/ES text in `src/ui/flowStrings.ts` if wording changes
    - Verify the duplicate-pickup cause in code, then guard the reducer (source of truth) plus world/App targeting
    - Add tests: reachability, single-pickup (Property 1, Property 3); keep `pickupPlacement` and `tokenFilingB` tests green
    - _Requirements: 1.4, 1.6, 1.8, 1.9, 1.10, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 6.1_

- [x] 2. Capture order unlock
  - [x] 2.1 Make cabinet unlock independent of capture order
    - Verify the cause in `src/core/gameReducer.ts` and `progression.ts`, then fix so the second of clue or Polaroid unlocks the cabinet
    - Add tests including Property 2 and the `PHOTO_CAPTURED` before `CLUE_FOUND` example
    - _Requirements: 1.4, 1.5, 1.8, 3.1, 3.2, 3.3, 6.1_

- [x] 3. Corridor colliders and input reset
  - [x] 3.1 Trim collider padding and reset held keys on modal close
    - Reduce padding for desk, couch and walkway in `roomLayout.ts` without mesh changes
    - Add a no-stall route test through desk, TV/VCR, couch and shelves
    - Reset held movement keys when CabinetMenu, ArcadeCabinets, VhsPlayer or EndingScreen closes, via an App-provided signal; add tests
    - _Requirements: 1.6, 1.8, 1.9, 1.10, 4.1, 4.2, 4.3, 4.4_

- [x] 4. CRT CabinetMenu and retry flow
  - [x] 4.1 Redesign CabinetMenu and route losses and Retry to it
    - Rebuild `src/ui/CabinetMenu.tsx` and `src/ui/ui.css` with per-cabinet themes, SVG emblems, START/RETRY and EXIT buttons, rescue badge, objective/controls and token count, EN/ES, reduced-distortion handling
    - Add keyboard navigation (Up/Down/W/S, Enter, Escape) and click
    - Update `ArcadeCabinets.tsx` and `App.tsx` so a loss or Retry returns to the menu in Retry state; keep token spend, `ARCADE_WON`, `ARCADE_FAILED` unchanged
    - Add tests including Property 4 and loss/retry flow; confirm zero `[css-syntax-error]` warnings
    - _Requirements: 1.1, 1.2, 1.3, 1.7, 1.8, 1.11, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.10, 5.11, 6.1_

- [x] 5. Final verification
  - Run `npm run typecheck`, `npm test` and `npm run build`; confirm zero errors, zero CSS warnings, `boundary.test.ts` and budgets green. Ask the user if questions arise.
  - _Requirements: 1.9, 1.11, 6.2_

## Notes

- All implementation sub-tasks include their tests and are required.
- Do not change `src/core/contracts.ts` payloads, `package.json`, the lock file or `vite.config.ts`.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["2.1"] },
    { "id": 2, "tasks": ["3.1"] },
    { "id": 3, "tasks": ["4.1"] },
    { "id": 4, "tasks": ["5"] }
  ]
}
```
