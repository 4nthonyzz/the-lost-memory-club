# Design Document

## Overview

Language: TypeScript (React, React Three Fiber). App derives `RescuedFlags` from `completedArcades` and passes it down as a prop. World renders figures, resolves targeting and switches cabinet screens from that prop only. Layout, door clearance, route data and the exact targeting code are verified in code during each task.

## Architecture

- `src/App.tsx`: pure helper `deriveRescuedFlags(completedArcades)`; passes `rescued` to WorldScene.
- `src/world/` (no imports from `ui`, `memories`, `arcade`, `core/cabinetStatus` or `core/progression`; existing `core/contracts` imports allowed by `boundary.test.ts`, rule verified in task 2):
  - `scene/modelDetail.ts`, `Props.tsx`: hidden-face reclaim, figure builder, cabinet screen state.
  - A small pure module for friend metadata (id, colour, EN/ES label) and figure placement.
- `src/arcade/` is untouched. `gameReducer` is untouched; no events are added.

## Components and Interfaces

```ts
export interface RescuedFlags { maya: boolean; leo: boolean; sam: boolean }
export type FriendId = keyof RescuedFlags;

export function deriveRescuedFlags(completed: readonly string[]): RescuedFlags;
export function friendLabel(id: FriendId, lang: "en" | "es"): string;
export function visibleFriends(flags: RescuedFlags): FriendId[];
export function cabinetScreenState(flags: RescuedFlags, id: FriendId): "cleared" | "unstable";
```

- Figures: merged voxel boxes per friend, one mesh each, `meshBasicMaterial`/emissive with the fixed colour, no textures or lights. Idle breathing and shimmer run only when Reduced_Motion is off.
- Targeting: figures join the existing target resolver at the lowest priority, use the existing occlusion check and are skipped when the flag is false. E/F on a figure takes the prompt-only path (chosen: no greeting message, so no new state or copy).
- Colliders: added only if the existing collision test shows the player can pass through a figure.
- Cabinet screens: the cleared state reuses an existing material and texture instance, with flicker driven off.

## Data Models

- `RescuedFlags` is derived state only. Nothing new is persisted, so no LocalStorage or version change.
- Friend metadata is a constant table: id, arcade id, colour, EN/ES label, figure position.

## Error Handling

Unknown ids in `completedArcades` are ignored. Missing or malformed flags default to all false.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Flags mirror completed arcades

For any list of arcade ids, `deriveRescuedFlags` sets maya, leo and sam true exactly when `snake-001`, `shadow-fight-001` and `dead-frequency-001` are in the list, and `visibleFriends` returns exactly the true ones.

**Validates: Requirements 2.1, 2.3, 3.2**

### Property 2: Labels are bilingual and exact

For any friend id and language, `friendLabel` returns the specified string for that pair (`Maya — Rescued`, `Leo — Rescatado`, and so on).

**Validates: Requirements 3.1**

### Property 3: Cabinet screen follows the flag

For any flags and friend id, `cabinetScreenState` is `cleared` exactly when that friend's flag is true.

**Validates: Requirements 4.1**

### Property 4: Figure placement is clear of door and routes

For any friend id, the figure footprint does not intersect the door clearance or any route.

**Validates: Requirements 2.4**

## Testing Strategy

- Property tests (fast-check if already a dependency, otherwise exhaustive/enumerated generators; no package changes), 100 iterations, tagged `Feature: rescued-friends, Property N`.
- Unit tests: triangle reclaim count and new budget assertions, colliderFit and modelDetail containment, figure triangle cost, light and texture counts, reduced-motion disables animation, E/F leaves state unchanged, lamp/station/pickup priority, occlusion.
- Final run: `npm run typecheck`, `npm test`, `npm run build`.
