# Implementation Plan: Premerge Final

## Overview

Four sequential steps. Do not touch `src/arcade/`, `src/memories/`, `package.json`, `package-lock.json`, `vite.config.ts` or `src/core/contracts.ts`. Do not commit.

## Tasks

- [x] 1. Runtime and bundle
  - [x] 1.1 Lazy-load WorldScene and tune the Canvas
    - Record chunk sizes from a build before changes.
    - Use `React.lazy` + `Suspense` with a dark fallback in `src/App.tsx`.
    - Verify in code that no other static import (world types/constants, three) pulls world into the main chunk; fix any found.
    - Verify and set Canvas props in `src/world/scene/WorldCanvas.tsx`: `dpr={[1, 1.5]}`, `shadows={false}`, `gl={{ antialias: true, powerPreference: 'high-performance' }}`; keep near/FOV.
    - Keep tests with a mocked WorldScene working; add or update tests.
    - Build and record chunk sizes after.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 4.1, 4.2_

- [x] 2. Beacon falloff
  - [x] 2.1 Apply quadratic falloff in `src/world/scene/tapeBeacon.ts`
    - Multiply glow and haze vertex colours by `fade * fade`.
    - Update tests: 40 triangles, 1 draw call, no lights/textures, rim and top exactly (0,0,0), Property 1.
    - _Requirements: 2.1, 2.2, 2.3, 4.2_

- [x] 3. UX polish
  - [x] 3.1 Objective formatter, HUD line and faster Develop_Fade
    - Add `src/ui/` formatter (EN/ES); verify real step numbers and the third-ending condition before writing the FOR J. wording. Leave `storyFlow.ts` untouched.
    - Add the `FOR J. Box: Collected` / `Caja FOR J.: Recogida` line after verifying the real state field.
    - Locate the Develop_Fade (must be in `src/ui` or App, not `src/memories`); set about 2.2 s; honour reducedDistortion and prefers-reduced-motion.
    - Add tests, including Property 2; zero `[css-syntax-error]` warnings.
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 4.1, 4.2_

- [x] 4. Final verification
  - Run typecheck, `npm test` twice and the build. Confirm budgets and report chunk sizes before and after. Ask the user if questions arise.
  - _Requirements: 4.1, 4.2, 4.3_

## Notes

- Do not claim untested behaviour in reports.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["2.1"] },
    { "id": 2, "tasks": ["3.1"] },
    { "id": 3, "tasks": ["4"] }
  ]
}
```
