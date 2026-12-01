# Implementation Plan: Movement Feel and Attract Screen

## Overview

Four sequential code changes followed by a final verification. Root-cause investigation happens inside each task. Tests are part of each sub-task.

## Tasks

- [x] 1. Player radius and colliders
  - [x] 1.1 Reduce the radius, fit colliders, and eliminate stalls
    - Set `PLAYER_RADIUS` to 0.21 in `src/world/logic/constants.ts` and update tests referencing 0.28
    - Fit crate colliders exactly to mesh footprints; shrink oversized furniture colliders to mesh size, never below
    - Check doorway transitions; fix the 8 known stalls near x≈4.70 and any other stalls in `collision.ts`
    - Add frame-by-frame `stepPlayer` sweep tests over aisles, shelf fronts, cabinet fronts and corners (Properties 1 and 2)
    - Verify the camera near plane does not clip at the new radius
    - Keep all colliders solid, meshes and Budgets untouched, `src/world/boundary.test.ts` green
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 5.5, 5.6, 5.7, 5.8_

- [x] 2. Camera-free hand animation
  - [x] 2.1 Animate only the hand group
    - Remove camera position, rotation, quaternion and lookAt mutations for hand animations in `FirstPersonHand.tsx` and `usePlayerRig.ts`, including the 0.09 m coin dolly
    - Reproduce the motion on `groupRef` relative to the camera
    - Add tests proving no camera writes for pickup, tape, coin and inspect (Property 3), plus a source guard
    - _Requirements: 2.1, 2.2, 2.3, 5.8_

- [x] 3. Attract-screen CabinetMenu
  - [x] 3.1 Build animated previews, keycaps and glowing buttons
    - Implement SNAKE.EXE, LAST EXIT and DEAD FREQUENCY previews in `CabinetEmblem.tsx` with CSS and inline SVG
    - Add EN/ES HI-SCORE strings and the fictional-score comment in `flowStrings.ts`
    - Add keycap and hover/focus lighting and CRT glow and press states for START/RETRY/EXIT in `CabinetMenu.tsx` and `ui.css`
    - Pause animation under reducedDistortion and prefers-reduced-motion; use no `setInterval`
    - Keep existing key handling, Tab trap and double-activation guard; add render, reduced-motion and key-flow tests (Property 4)
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 3.11, 3.12, 5.1, 5.2, 5.3, 5.6, 5.8, 5.9_

- [x] 4. Movement feel and memoized overlays
  - [x] 4.1 Tune movement constants and memoize overlays
    - Tune speed, acceleration and friction in `constants.ts` and `playerStep.ts`; document old and new values, time to full speed and stopping distance
    - Make the player slide along walls instead of sticking
    - Wrap `InteractionPrompt` and `WorldOverlay` in `React.memo` and stabilize props and callbacks in `WorldScene.tsx`
    - Add tests for the constants, speed ramp and stopping bounds (Property 5), and for no re-render when the target is unchanged
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 5.4, 5.5, 5.8_

- [x] 5. Final verification
  - Run `npm run typecheck`, `npm test` and `npm run build`; confirm zero errors, zero `[css-syntax-error]` warnings, `src/world/boundary.test.ts` green, Budgets unchanged, and no changes to `package.json`, the lock file or `vite.config.ts`
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 5.7, 5.9, 5.10_

## Notes

- Property-based tests use `fast-check` only if already installed; otherwise seeded loops
- Do not commit as part of this plan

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
