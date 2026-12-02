# Design Document

## Overview

Four small, sequential changes in TypeScript. Verification of real names and values happens in code during each task. `src/world` imports only `core/contracts` from core; gameReducer remains the only state writer.

## Architecture

- **Bundle**: `App.tsx` uses `const WorldScene = lazy(() => import('./world/WorldScene'))` inside `Suspense` with a dark fallback `div`. Any other static import of world or three in the main chunk is removed or redirected.
- **Canvas**: `WorldCanvas.tsx` props set to the required values; near/FOV unchanged.
- **Beacon**: `tapeBeacon.ts` scales glow and haze vertex colours by `fade * fade`. Rim and top stay (0,0,0).
- **UX**: `src/ui/objectiveText.ts` exports `formatObjective(text, step, lang)`. App calls it; `storyFlow.ts` is untouched. Pocket HUD reads the collected-secrets state. Develop_Fade duration lives in UI/App CSS or styles, not `src/memories`.

## Components and Interfaces

```ts
export function formatObjective(text: string, step: number, lang: 'en' | 'es'): string;
```

## Data Models

No new persistent state and no contract changes. HUD line derives from existing state.

## Error Handling

- IF the lazy import fails, THEN the Suspense fallback remains and the error surfaces through the existing error handling.
- Objective text without a trailing `[E]` is returned unchanged.

## Correctness Properties

### Property 1: Beacon vertex colours follow quadratic falloff

For any beacon vertex with fade value f in [0,1], the glow and haze colour SHALL equal the base colour times f*f, and rim and top vertices SHALL equal (0,0,0).

**Validates: Requirements 2.1, 2.3**

### Property 2: Objective formatting is idempotent and scoped

For any objective text and language, formatting twice SHALL equal formatting once, and non-pickup steps SHALL remain unchanged.

**Validates: Requirements 3.1, 3.2**

## Testing Strategy

- Unit tests with each change; property tests (min 100 iterations, fast-check if already present, otherwise seeded loops) for Properties 1 and 2.
- Existing geometry budget tests guard triangles, draw calls and lights.
- Typecheck, `npm test` twice, and build with chunk sizes reported.
