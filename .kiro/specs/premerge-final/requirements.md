# Requirements Document

## Introduction

Final pre-merge polish for The Lost Memory Club on branch `feature/arcade-mechanics`: lazy-loaded world, quadratic beacon falloff, and three UX fixes. Exact files and field names are verified in code during each task.

## Glossary

- **App**: The React shell in `src/App.tsx`.
- **WorldScene**: The 3D world component in `src/world/WorldScene.tsx`.
- **Beacon**: The tape beacon mesh built in `src/world/scene/tapeBeacon.ts` (glow pool and haze shaft).
- **Objective_Formatter**: A UI-layer function in `src/ui/` that rewrites objective text.
- **Pocket_HUD**: The top-left inventory HUD.
- **Develop_Fade**: The Ending 3 Polaroid fade-in.
- **Budgets**: Computed triangles ≤ 20,000, draw calls ≤ 425, 4 lights, 33 textures, texture memory ≤ 8 MiB.

## Requirements

### Requirement 1: Runtime and bundle

**User Story:** As a player, I want the title screen to load first, so that the game starts quickly.

#### Acceptance Criteria

1. THE App SHALL load WorldScene through `React.lazy` wrapped in `Suspense` with a dark fallback.
2. THE build SHALL emit Three.js and world code in a chunk separate from the main chunk, without changes to `vite.config.ts`.
3. THE Canvas SHALL use `dpr={[1, 1.5]}`, `shadows={false}` and `gl={{ antialias: true, powerPreference: 'high-performance' }}`.
4. WHEN App is rendered with a mocked WorldScene, THE existing tests SHALL pass.

### Requirement 2: Beacon falloff

**User Story:** As a player, I want the beacon to fade smoothly, so that it looks natural.

#### Acceptance Criteria

1. THE Beacon SHALL multiply the vertex colours of the glow pool and haze shaft by `fade * fade`.
2. THE Beacon SHALL keep 40 triangles, 1 draw call, 0 lights and 0 textures.
3. THE Beacon SHALL keep rim and top vertex colours at exactly (0,0,0).

### Requirement 3: UX polish

**User Story:** As a player, I want accurate objective and inventory feedback, so that I know what to do.

#### Acceptance Criteria

1. THE Objective_Formatter SHALL replace the trailing `[E]` with `[F]` on pickup steps (tokens, Tape 1–3, FOR J.) in English and Spanish.
2. THE Objective_Formatter SHALL state in the FOR J. step that picking up FOR J. [F] and playing ARCHIVE-09 [E] each unlock the third ending, in English and Spanish.
3. WHEN the FOR J. box is collected, THE Pocket_HUD SHALL show `FOR J. Box: Collected` or `Caja FOR J.: Recogida` per the active language.
4. THE Develop_Fade SHALL complete in about 2.2 seconds so `ARCHIVE-10: MAYA` is visible immediately.
5. WHILE reducedDistortion or prefers-reduced-motion is active, THE Develop_Fade SHALL not animate.

### Requirement 4: Verification

**User Story:** As a maintainer, I want verified constraints, so that the merge is safe.

#### Acceptance Criteria

1. THE changes SHALL leave `src/arcade/`, `src/memories/`, `package.json`, `package-lock.json`, `vite.config.ts` and `src/core/contracts.ts` unmodified.
2. THE changes SHALL keep all Budgets and zero `[css-syntax-error]` warnings.
3. THE changes SHALL pass typecheck, `npm test` twice and the build.
