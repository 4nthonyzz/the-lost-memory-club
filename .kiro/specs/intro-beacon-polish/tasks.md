# Implementation Plan: Intro Beacon Polish

## Overview

Fix the intro cabinet labels, replace the tape beacon strip with a soft glow and shaft, then verify. Do not touch `src/arcade/`, `src/core/contracts.ts`, `package.json` or `vite.config`.

## Tasks

- [x] 1. Intro labels
  - [x] 1.1 Fix and fit cabinet labels in `src/ui/IntroSequence.tsx`
    - Verify cabinet colours map to Maya green, Leo crimson-amber, Sam cyan; reorder labels or colours consistently
    - Add `CABINET_LABELS` (SNAKE.EXE, LAST EXIT, DEAD FREQUENCY) and `fitLabel` using measureText, with two lines for DEAD FREQUENCY if needed
    - Keep labels identical in EN and ES; update related tests
    - Add property test for Property 1 and an EN/ES identity example test
    - _Requirements: 1.1, 1.2, 1.3, 1.4_

- [x] 2. Soft beacon
  - [x] 2.1 Rebuild the beacon in `src/world/scene/tapeBeacon.ts`, `Props.tsx`, `budgetBaseline.ts`
    - Add `buildGlowGeometry`, `buildShaftGeometry`, `beaconIntensity`; additive, depthWrite false, vertexColors true, no texture, no light
    - Hide the beacon when the tape is collected; keep `src/world` imports within `core/contracts`
    - Update `budgetBaseline.ts` and budget tests (triangles ≤ 20,000, draw calls ≤ 425, lights 4, textures 33)
    - Update `tapeBeacon.test.ts` with property tests for Properties 2-5 and a material flags example test
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 3.1, 3.2, 3.4, 3.5_

- [x] 3. Final verification
  - Run typecheck, `npm test` (baseline 2,036 tests) and build; confirm zero `[css-syntax-error]` warnings. Ask the user if questions arise.
  - _Requirements: 3.3_

## Notes

- No sub-task is optional; tests ship with each change.
- Tasks run sequentially.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["2.1"] },
    { "id": 2, "tasks": ["3"] }
  ]
}
```
