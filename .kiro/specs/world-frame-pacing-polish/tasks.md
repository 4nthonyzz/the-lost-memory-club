# Implementation Plan: World Frame Pacing Polish

## Overview

Three small changes in `src/world/` followed by a verification pass, done in order. Only `src/world/` and this spec folder may change. Do not touch `src/arcade/`, `src/memories/`, `src/ui/`, `src/core/contracts.ts`, `vite.config.ts`, `package.json` or `package-lock.json`. No gameplay rule, puzzle timing, tape duration, audio or UI-flow change. Render budgets (<= 20,000 triangles, <= 425 draw calls, 4 lights, 33 textures, <= 8 MiB) and `src/world/boundary.test.ts` must keep passing. Language: TypeScript.

## Tasks

- [x] 1. Make the device pixel ratio cap an explicit, tested constant
  - [x] 1.1 Add `src/world/scene/renderSettings.ts` and use it in `WorldCanvas.tsx`
    - Export documented `MAX_DEVICE_PIXEL_RATIO = 1.5` and `WORLD_DPR_RANGE: [number, number] = [1, MAX_DEVICE_PIXEL_RATIO]`
    - Replace `dpr={[1, 1.5]}` with `dpr={WORLD_DPR_RANGE}`; leave `shadows={false}` and `gl` untouched (pure refactor, identical values)
    - _Requirements: 1.1, 1.2, 1.3, 1.5_

  - [x] 1.2 Write `src/world/scene/renderSettings.test.ts`
    - Assert the cap is 1.5 and the range is `[1, 1.5]`
    - Source-scan non-test `src/world/**/*.tsx`: exactly one `<Canvas` with a `dpr` prop (in `WorldCanvas.tsx`, using `WORLD_DPR_RANGE`) and `shadows={false}`
    - Keep `controller/mouseLookPerf.test.ts` passing
    - _Requirements: 1.1, 1.2, 1.3, 1.4_

- [x] 2. Cap the camera look interpolation at 0.05 s while keeping movement on 0.1 s
  - [x] 2.1 Add `LOOK_DT_MAX` and use it only for the look alpha
    - Add documented `LOOK_DT_MAX = 0.05` to `src/world/logic/constants.ts`; the doc comment must state that the user asked for 0.05 on the camera interpolation while preserving exact movement speed, so `DT_MAX = 0.1` stays for walking, collision substeps, keyboard look angular rate (`KEY_LOOK_DEG_PER_SEC * clampDt`) and movement smoothing
    - Add `clampLookDt(dt)` to `src/world/logic/movement.ts` (`clampDt` first, then cap at `LOOK_DT_MAX`)
    - In `src/world/logic/playerStep.ts` change only the `lookAlpha` line to use `clampLookDt(dt)`; add one sentence to the `stepPlayerInto` doc comment
    - Do not change `smoothingAlpha`, `DT_MAX`, any lambda, `WALK_SPEED` or `usePlayerRig.ts`
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.6, 2.7, 4.3_

  - [x] 2.2 Update existing tests that depended on look damping at `dt > 0.05`
    - Review `src/world/logic/mouseSmoothing.test.ts`, `src/world/logic/playerStep.test.ts` and the seeded sweep in `src/world/controller/usePlayerRig.test.ts`; change only expectations for look values at `dt > 0.05`, using the closed form with `min(dt, 0.05)`
    - Keep the "any pause-length dt gives the same result as DT_MAX" test passing
    - _Requirements: 2.3, 2.4, 2.5_

  - [x] 2.3 Add tests for the look clamp
    - Unit test `clampLookDt` (NaN, negative, 0, 0.016, 0.05, 0.1, 5)
    - **Property 1: Look alpha is capped at LOOK_DT_MAX** (seeded sweep; alpha at `dt` in (0.05, 0.1] equals alpha at 0.05 for mouse and keyboard lambdas; invalid `dt` leaves the look unchanged)
    - **Property 2: Look decay is frame-rate independent up to LOOK_DT_MAX** (30, 60, 144 fps within 1e-9)
    - **Property 3: Movement is independent of the look clamp** (walking displacement and velocity at `dt` in (0.05, 0.1] equal the pre-change reference; reduced motion unchanged)
    - **Property 4: Keyboard look rate is unchanged** (`KEY_LOOK_DEG_PER_SEC * clampDt(dt)`, including `dt` 0.1)
    - Example tests: snap and inspecting paths unchanged; constants `DT_MAX` 0.1, `LOOK_DT_MAX` 0.05, `MOUSE_LOOK_LAMBDA` 60, `LOOK_SMOOTHING_LAMBDA` 42, `KEY_LOOK_DEG_PER_SEC` 90, `WALK_SPEED` 2.88
    - **Validates: Requirements 2.1, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.10, 2.11, 4.3**

- [x] 3. Audit per-frame work in `src/world` frame callbacks and fix real redundant writes
  - [x] 3.1 Audit and guard
    - Read every `useFrame` body in `Effects.tsx`, `MemoryShiftDriver.tsx`, `Props.tsx`, `FriendFigures.tsx`, `FirstPersonHand.tsx` (including `updateHandFrame`) and `EndingCinematic.tsx`
    - Confirm no React state setter runs in a callback; if one is found, move the value to a ref
    - Add an equality guard only for a write that repeats the same value and is behaviour-identical (candidates in design.md: `Effects` light intensity and noise opacity under reduced motion, `FriendFigure` and `ArcadeToken` emissive intensity, `TapeBeacon` colour); make no change where the audit finds none
    - Update the audit table in `design.md` with the confirmed findings and what changed
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5_

  - [x] 3.2 Add `src/world/frameCallbackState.test.ts`
    - Scanner in the style of `frameCallbackAllocation.test.ts`: fail on a `set[A-Z]...(` state setter call inside a `useFrame(...)` body in non-test `src/world` files
    - Add small example tests for any guarded write (same value with the guard as without, for reduced and non-reduced settings)
    - _Requirements: 3.1, 3.2, 3.5_

- [x] 4. Verification
  - [x] 4.1 Run the checks and report
    - `npm run typecheck`
    - `npx vitest run src/world --no-file-parallelism`, including `boundary.test.ts`, `tapeBeacon.test.ts`, `pickupVisibility.test.ts` and `proceduralTextures.test.ts`; confirm budgets still read 19,878 or fewer triangles, 415 or fewer draw calls, 4 lights, 33 textures
    - `npx vite build --base=/the-lost-memory-club/ --outDir <temp dir outside the repo or under a git-ignored path>`, then delete that directory
    - Grep non-test `src/world` code for asset loads (`fetch(`, `new Audio(`, `TextureLoader`, `useGLTF`, string literals starting with `/models`, `/textures`, `/audio`, `/videos`); confirm relative paths or `import.meta.env.BASE_URL`; note that `assetManifest` `/models/...` paths are unused because the manifest is empty, and do not change them
    - `git diff --stat`: confirm every changed path is under `src/world/` or `.kiro/specs/world-frame-pacing-polish/`
    - _Requirements: 4.1, 4.2, 4.4, 4.5_

## Notes

- Tests are required, not optional, because each task changes behaviour that the budgets and movement feel depend on.
- Tasks run in order; each builds on the previous one.
- The new look clamp trades exact frame-rate independence for `dt` in (0.05, 0.1] for a smoother recovery after a hitch; this is documented in the `LOOK_DT_MAX` comment.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["2.1"] },
    { "id": 3, "tasks": ["2.2"] },
    { "id": 4, "tasks": ["2.3"] },
    { "id": 5, "tasks": ["3.1"] },
    { "id": 6, "tasks": ["3.2"] },
    { "id": 7, "tasks": ["4.1"] }
  ]
}
```
