# Design Document

## Overview

Five small changes, all in TypeScript/React/Three.js. No new modules cross boundaries: `src/world` imports only `core/contracts` from core; `src/ui` renders the ending; `src/arcade` is untouched. Details (file layout, exact numbers, current drivers) are verified in code during each task.

## Architecture

- Triangle reclaim: extend the `hiddenFaces` rule in `modelDetail.ts` / `floorCull.ts` so faces whose normals point away from every reachable camera position, or lie flush at y = 0, are dropped. Colliders and draw-call groups are unaffected.
- Friends: `friends.ts` holds pure part definitions (box parts with size, offset, UV rect, colour). `FriendFigures.tsx` merges parts of one friend into one geometry with one material using the Character_Atlas. The floor ring is merged into the same geometry if material settings allow; otherwise it is a documented second draw call within the 425 budget.
- Atlas: one procedural pixel-art `CanvasTexture` (e.g. 256×128, nearest filtering) added in `proceduralTextures.ts` and exposed through `sharedResources.ts`.
- Room textures: redraw existing canvases at unchanged sizes.
- Cabinet screen: `cabinetScreen.ts` adds a pure draw function for the badge and status bar on the existing canvas when rescued. Badge text stays English, like other diegetic canvas text in `src/world/README.md`; task 3 records this in the README.
- Ending: portraits are pure SVG components built from pixel rect lists in `src/ui`, with a locked style for unrescued slots.

## Components and Interfaces

- `buildFriendParts(id): FriendPart[]` (pure), `friendTriangleCount(id): number`.
- `drawRescuedBadge(ctx, w, h): void` (pure canvas draw).
- `FriendPortrait({ id, lang })` SVG component; slot state comes from existing props, confirmed in task 4.

## Data Models

`FriendPart { name, size, position, uvRect, tint }`. No persistent state changes and no new events.

## Error Handling

- Missing canvas 2D context: skip drawing and keep the previous texture.
- Unknown friend id: render no figure or portrait.

## Correctness Properties

*A property is a characteristic that should hold across all valid executions of a system.*

### Property 1: Culling preserves visibility

For any model and any camera position within camera reach, the set of faces visible before culling is a subset of the faces kept after culling.

**Validates: Requirements 1.1, 1.3**

### Property 2: Friend triangle bounds

For any friend id, the triangle count of its parts is between 95 and 105 and the sum over all three is at most 20,000 minus the scene count.

**Validates: Requirements 2.2, 2.10**

### Property 3: Atlas UVs are in range

For any friend part, every UV coordinate lies within [0, 1].

**Validates: Requirements 2.5**

### Property 4: Reduced motion freezes pose

For any time value, when reduced motion is set, the computed pose equals the rest pose.

**Validates: Requirements 2.7, 2.8**

### Property 5: Badge only when rescued

For any set of rescued friends, the Cabinet_Screen draws the Rescued_Badge exactly for the rescued friends.

**Validates: Requirements 3.3**

### Property 6: Slot state matches rescue

For any rescued subset and language, each Polaroid_Slot shows a portrait with a caption in that language exactly when its friend is rescued, and the locked look otherwise.

**Validates: Requirements 4.1, 4.2, 4.3**

## Testing Strategy

Unit and example tests for textures, budgets (triangles, draw calls, lights, texture count and memory) and CSS. Property tests (minimum 100 runs, tagged **Feature: friend-art-upgrade, Property N**) for Properties 1–6 where they fit. Final run: typecheck, `npm test`, build.
