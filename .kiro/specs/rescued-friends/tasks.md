# Implementation Plan: Rescued Friends

## Overview

Four sequential slices in TypeScript: reclaim triangles, add flags and figures, add the greeting prompt, clear the cabinet screens. Each slice ships its own tests. Do not modify `src/arcade/`, `src/core/contracts.ts` payloads, `package.json` or `vite.config`.

## Tasks

- [x] 1. Reclaim unseen triangles
  - [x] 1.1 Remove hidden faces and update budget tests
    - In `src/world/scene/modelDetail.ts` / `Props.tsx`, drop rear faces and hidden internal trim on wall-flush filing cabinets, bookshelves and arcade cabinet backs. Verify in code during this task which props are wall-flush and where the faces are.
    - Reclaim 100–150 triangles with no change to silhouette, collider footprint, materials or textures.
    - Update budget assertions to the new numbers; keep colliderFit and modelDetail containment tests green.
    - _Requirements: 1.1, 1.2, 1.3, 5.1_

- [x] 2. Rescued flags and voxel figures
  - [x] 2.1 Derive flags, pass them down and render figures
    - Add `deriveRescuedFlags` in App and pass `RescuedFlags` App → WorldScene → Props. Verify in code during this task the `boundary.test.ts` rule on `src/core/contracts` imports, and that `src/world` imports no peer module.
    - Build the three voxel figures to match the intro cutscene aesthetic (verify in code), colours `#ff6b9d`, `#ffb347`, `#38e8ff`, untextured emissive, no new lights or textures. Place them near the exit door, outside door clearance and every route; verify layout in code. Add colliders only if the player can otherwise walk through them.
    - Disable idle breathing/shimmer under reducedDistortion and `prefers-reduced-motion`.
    - Tests: Property 1 and Property 4, figure triangle cost and total ≤ 20,000, lights = 4, textures = 32, reduced-motion behaviour; exploration and route tests stay green.
    - **Property 1: Flags mirror completed arcades**
    - **Property 4: Figure placement is clear of door and routes**
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 1.3, 5.1_

- [x] 3. Rescued greeting prompt
  - [x] 3.1 Make visible figures targetable with a bilingual chip
    - Add `friendLabel` and register visible figures in the existing target resolver at the lowest priority, with the existing occlusion rules; show the chip through `InteractionPrompt`. E/F is prompt-only and changes no state (documented in design).
    - Tests: Property 2, hidden figures not targetable, occlusion, lamps/stations/pickups keep priority, E/F leaves state unchanged.
    - **Property 2: Labels are bilingual and exact**
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 5.1_

- [x] 4. Cleared cabinet screens
  - [x] 4.1 Switch rescued cabinets to a steady glow
    - Add `cabinetScreenState` and use it in `Props.tsx` to select the cleared glow from existing materials/textures, with no extra draw calls or textures and no flicker under reduced motion. Verify in code during this task how the unstable signal is driven.
    - Tests: Property 3, draw calls ≤ 425, textures = 32, texture memory ≤ 8 MB, reduced-motion no flicker.
    - **Property 3: Cabinet screen follows the flag**
    - _Requirements: 4.1, 4.2, 4.3, 5.1_

- [x] 5. Final verification
  - Run `npm run typecheck`, `npm test` and `npm run build`. Confirm `boundary.test.ts` and all tests pass, all Budgets hold and the build has zero `[css-syntax-error]` warnings. Ask the user if questions arise.
  - _Requirements: 5.2, 5.3_

## Notes

- Property tests use existing dependencies only.
- Report only behaviour covered by tests as working.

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
