# Implementation Plan: Cabinet Menu and HUD

## Overview

Four sequential fixes, each with its tests inside the same sub-task. Root-cause investigation happens inside the sub-tasks. Language: TypeScript.

## Tasks

- [x] 1. Close-range targeting
  - [x] 1.1 Verify the cause, fix targeting and add tests
    - Sample real numbers first (pitch cone, yaw-only test, anchor lateral offset, blocked line of sight, range from anchor) and record the confirmed cause in the test file comments.
    - Fix `src/world/logic/targeting.ts` so a prop or collectible straight ahead is targetable from 0.2 m to 2.0 m.
    - Keep `TARGETING_OCCLUDERS` occlusion, desk-lamp priority, and no prompt for the couch at ±30° from mid-room.
    - Add unit and property tests (Properties 1 and 2); keep `src/world/boundary.test.ts` green.
    - _Requirements: 1.1, 1.2, 1.3, 1.4_

- [x] 2. Friend name labels
  - [x] 2.1 Add friend names and reasons to `cabinetStatusLabel`
    - Implement the locked, ready and rescued strings in EN/ES with Maya feminine and Leo/Sam masculine.
    - Implement the four LockReason texts and the Friend_Mapping.
    - Add exact-string unit tests and a property test (Property 3).
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_

- [x] 3. HUD stacks
  - [x] 3.1 Group HUD elements into Top_Stack and Bottom_Stack
    - Update `src/App.tsx`, the world overlay components and the three CSS files so the stacks use flex column, centred, with the specified gap and z-index order.
    - Hide the pointer-lock hint while any Overlay is open.
    - Add tests for hint hiding and any stack markup; the build must show zero `[css-syntax-error]` warnings.
    - _Requirements: 3.1, 3.2, 3.3_

- [x] 4. Cabinet menu
  - [x] 4.1 Add `CabinetMenu` and wire it in App
    - Create `src/ui/CabinetMenu.tsx` with title, friend, label, EN/ES summary (truthful about unimplemented minigames), tokens, Start and Back; focus Start on open, Enter activates, Escape goes Back, reduced distortion tones down CRT effects.
    - In `src/App.tsx`, E on an unlocked cabinet opens the menu; Start runs the existing launch flow with unchanged token spend; Back spends nothing; locked cabinets keep the lock notice.
    - Append a handoff note to `src/arcade/README.md`; leave ARCADE_WON and the arcade boundary unchanged.
    - Add tests, including Property 4.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9_

- [x] 5. Final verification
  - Run typecheck, `npm test` and the production build; confirm all pass, budgets are unchanged and there are no `[css-syntax-error]` warnings. Ask the user if questions arise.
  - _Requirements: 5.1_

## Notes

- Tests are part of each implementation sub-task and are not optional.
- Do not edit `src/core/contracts.ts`, `package.json`, the lock file or `vite.config.ts`.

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
