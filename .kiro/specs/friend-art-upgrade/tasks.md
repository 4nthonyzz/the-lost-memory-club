# Implementation Plan: Friend Art Upgrade

## Overview

Sequential plan on branch `feature/vhs-memory-system`. Each task includes its tests. Do not modify `src/arcade/`, `src/core/contracts.ts`, `package.json` or `vite.config`.

## Tasks

- [x] 1. Reclaim unseen triangles
  - [x] 1.1 Extend hidden-face culling and update tests
    - In `modelDetail.ts` / `floorCull.ts`, drop floor-flush bottom faces and rear or internal faces of `reception-desk`, `couch`, `crt-vhs`, `crt-stack` and wall posters and signage, using the `hiddenFaces` approach.
    - Verify in code that colliders and draw-call groups are unchanged; target 180–220 triangles reclaimed (scene about 19,650–19,700).
    - Update `modelDetail` and `hiddenFaces` tests, including a visibility-preservation property test (Property 1).
    - _Requirements: 1.1, 1.2, 1.3, 5.1_

- [x] 2. Textured voxel characters
  - [x] 2.1 Build multi-part friends with the shared atlas
    - Add pure part definitions in `friends.ts` and merged one-geometry figures in `FriendFigures.tsx` (95–105 triangles each, distinct hair, arms, legs, sneakers, emissive floor ring in `#ff6b9d` / `#ffb347` / `#38e8ff`).
    - Add one procedural pixel-art Character_Atlas in `proceduralTextures.ts` / `sharedResources.ts` (texture count 32 → 33). Verify in code whether the 8 MB limit is MB or MiB and keep a margin.
    - Add idle breathing and head sway, frozen under reducedDistortion and prefers-reduced-motion. Keep colliders and EN/ES prompts unchanged.
    - Update `FriendFigures` and budget tests; add property tests for Properties 2–4; check draw calls ≤ 425 and triangles ≤ 20,000.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.10, 5.2_

- [x] 3. Room textures and rescued screen badge
  - [x] 3.1 Enrich textures and draw the Rescued_Badge
    - Improve wood grain and edge wear, woven carpet, corkboard notes and VHS spine/label detail in `sharedResources.ts` / `proceduralTextures.ts` at unchanged sizes and count.
    - In `cabinetScreen.ts` and the attract texture code, draw the `RESCUED` / `SIGNAL CLEAR` badge and emerald/gold status bar on the existing canvas when rescued (frozen frame). Keep text in English and document this in `src/world/README.md`.
    - Update `cabinetScreen` tests, including Property 5; assert texture count stays 33 and memory stays within budget.
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 5.2_

- [x] 4. Ending Polaroid portraits
  - [x] 4.1 Add pixel-art portraits to the ending screen
    - Verify in code whether `polaroidCount` or rescued arcades drive each slot, then define the locked look.
    - Add pixel-art inline SVG portraits with EN/ES name captions in `EndingScreen.tsx` and `ui.css`; keep keyboard access and zero `[css-syntax-error]` warnings.
    - Add tests for portraits, captions and locked slots (Property 6).
    - _Requirements: 4.1, 4.2, 4.3, 5.2_

- [x] 5. Final verification
  - Run typecheck, `npm test` (baseline 1,881 tests) and build. Confirm budgets, boundary tests and no `src/arcade/` or `contracts.ts` changes. Report any untested behaviour as planned, not working.
  - _Requirements: 5.1, 5.2, 5.3_

## Notes

- Do not commit; no optional tasks.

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
