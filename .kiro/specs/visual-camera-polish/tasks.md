# Implementation Plan: Visual & Camera Polish

## Overview

Sequential cleanup, input-hardening, and two visual upgrades on
`feature/arcade-mechanics`, each gated by typecheck/tests before the next
task starts.

## Tasks

- [x] 0. Cleanup orphaned player-guidance files
  - [x] 0.1 Delete `src/world/audio/homingCue.test.ts`, `src/App.guidance.test.ts`, `src/ui/guidanceNotices.ts`, `src/ui/objectiveHints.ts`, `src/ui/objectiveHints.test.ts`, `src/ui/guidanceTargets.ts`, and `.kiro/specs/player-guidance/`
    - Verify in code during task 0 that nothing else imports any deleted file; remove/fix any dangling import found
    - Confirm no audio cue, pulse boost, or onboarding notice remains
    - Run typecheck and `npm test`; both must be green before proceeding
    - _Requirements: 0.1, 0.2, 0.3, 0.4, 0.5_

- [x] 1. Harden pointer-lock camera input against snaps
  - [x] 1.1 Update `useWorldInput.ts` / `usePlayerRig.ts` (and `usePointerLock.ts` if relevant) to discard the first mousemove after `pointerlockchange` acquires lock and clamp movementX/movementY to [-120, 120]
    - Verify in code during task 1 which hook owns the raw mousemove listener before editing
    - Write a unit test for the acquisition-spike discard behavior
    - Write a unit test for movementX/movementY clamping at the ±120 boundary
    - Write a regression test confirming normal look remains 1:1 for in-range deltas
    - _Requirements: 1.1, 1.2, 1.3_

- [x] 2. Add vertical beacon above the active uncollected VHS tape
  - [x] 2.1 Implement `getActiveTapeId` helper in `src/ui/`, thread `activeTapeId` App → WorldScene → Props, and render the beacon in `Props.tsx`
    - Verify in code during task 2 the exact ACT_LINKS ordering and `canCollectTape` signature before implementing the helper
    - Verify in code during task 2 which existing `sharedResources` material (e.g. lamp cone or glow) is reused for the beam/chevron
    - Implement steady (non-pulsing) rendering when `reducedDistortion` or `prefers-reduced-motion` is active
    - Exclude the beacon mesh from interaction targets and colliders
    - If triangle budget is exceeded, apply `floorCull` to reclaim hidden faces before accepting the change
    - Write a unit test for `getActiveTapeId` (first collectable tape in order, null when none)
    - Write a test confirming the beacon disappears once its tape is collected
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7_

- [x] 3. Upgrade the "FOR J." box to a detailed evidence case
  - [x] 3.1 Extend the box geometry and texture in `Props.tsx` / `proceduralTextures.ts` / `modelDetail.ts`
    - Verify in code during task 3 the current box's collider footprint and interaction target so they are preserved exactly
    - Verify in code during task 3 an unused region of an existing procedural texture atlas before drawing the "FOR J." label into it
    - Add lid-seam, corner straps/trim, and metallic gold clasp geometry reusing existing materials where possible
    - Keep texture count at 33 and texture memory at or below 8 MiB (no new textures)
    - If triangle budget is exceeded, apply `floorCull` to reclaim hidden faces before accepting the change
    - Write a unit/budget test asserting texture count/memory are unchanged and triangle count stays ≤ 20,000
    - Write a regression test confirming the collider footprint and interaction target are unchanged
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_

- [x] 4. Final verification
  - Run typecheck; confirm zero errors
  - Run `npm test` twice; confirm zero failures on each run
  - Run the production build; confirm it completes successfully with zero `[css-syntax-error]` warnings
  - Confirm final budgets: triangles ≤ 20,000, draw calls ≤ 425, lights ≤ 4 (no new lights), textures ≤ 33 (no new textures), texture memory ≤ 8 MiB
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5_

## Notes

- No sub-task is marked optional (`*`); every test listed is required.
- Tasks run strictly sequentially: 0.1 → 1.1 → 2.1 → 3.1 → 4.
- `src/arcade/` is not touched by any task; `src/core/contracts.ts` is not modified.
- Any text added to UI during tasks 2–3 must be available in English and Spanish per project product principles.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["0.1"] },
    { "id": 1, "tasks": ["1.1"] },
    { "id": 2, "tasks": ["2.1"] },
    { "id": 3, "tasks": ["3.1"] },
    { "id": 4, "tasks": ["4"] }
  ]
}
```
