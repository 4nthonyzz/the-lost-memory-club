# Design Document

## Overview

Four independent, sequential changes, each respecting existing module
boundaries (`world` imports only `core/contracts`; no edits to
`src/arcade/` or `src/core/contracts.ts`; `gameReducer` stays the only state
writer). No new dependencies, no config changes.

## Architecture

See Components and Interfaces below; no new modules or cross-module
boundaries are introduced beyond the typed `activeTapeId` prop threaded
through existing App → WorldScene → Props composition.

## Components and Interfaces

### 0. Cleanup
Delete the six orphaned files and the `.kiro/specs/player-guidance/` folder.
Grep the codebase for any remaining import of each deleted path before
removal is considered complete; fix or remove any dangling import found.

### 1. Pointer-Lock Snap Guard (`src/world/**/useWorldInput.ts`, `usePlayerRig.ts`, `usePointerLock.ts`)
Add a `justLocked` boolean flag set on `pointerlockchange` (when
`document.pointerLockElement` becomes non-null) and cleared after the next
mousemove is consumed (and discarded). All mousemove handling clamps
`movementX`/`movementY` to `[-120, 120]` before being passed downstream,
independent of the `justLocked` flag.

```ts
function onPointerLockChange() {
  if (document.pointerLockElement) justLocked = true;
}

function onMouseMove(e: MouseEvent) {
  const dx = clamp(e.movementX, -120, 120);
  const dy = clamp(e.movementY, -120, 120);
  if (justLocked) {
    justLocked = false;
    return; // discard first post-acquire delta
  }
  applyLook(dx, dy);
}
```

### 2. Active Tape Beacon
- New pure helper in `src/ui/` (e.g. `activeTape.ts`): `getActiveTapeId(tapes, canCollectTape): string | null`, iterating ACT_LINKS order and returning the first id where `canCollectTape(id)` is true.
- `App.tsx` calls the helper each render/update, passes `activeTapeId` through `WorldScene` to `Props` as a typed prop (extend existing prop interfaces; no contract changes).
- `Props.tsx` renders a thin additive-material beam/chevron above the tape whose id matches `activeTapeId`, reusing an existing shared material from `sharedResources` (verify the exact material name in task 2). Pulse animation driven by elapsed time, replaced by a static opacity when `reducedDistortion` or `prefers-reduced-motion` is set.
- The mesh is excluded from the raycast/interaction target list and has no physics collider.
- If triangle budget is exceeded after adding the beacon, apply `floorCull` to hidden floor faces under props first.

### 3. FOR J. Evidence Case (`Props.tsx`, `proceduralTextures.ts`, `modelDetail.ts`)
- Extend the existing box geometry group with: a lid-seam edge (thin inset box or extra edge loop), corner strap meshes (small dark boxes at the four vertical edges), and a gold clasp (small flattened box/cylinder, reusing or extending the metallic material already used elsewhere).
- Add the "FOR J." label by drawing text into unused canvas space of an existing procedural texture atlas in `proceduralTextures.ts`, then UV-mapping the case's top face to that region. No new `THREE.Texture` is created; texture count and memory stay unchanged.
- The outer collider/interaction trigger mesh keeps its original dimensions and position so pickup/interaction logic is unaffected.
- If triangle budget is exceeded, apply `floorCull` to reclaim hidden faces first.

## Data Models

No changes to `GameEvent`, `GameState`, or station identities in
`src/core/contracts.ts`. The only new data shape is the `activeTapeId:
string | null` prop threaded through `App → WorldScene → Props`, and the
pure helper's input/output types local to `src/ui/`.

## Error Handling

- Cleanup: if a grep finds a remaining import of a deleted file, the import is removed/fixed before deletion is considered done; typecheck failure blocks progressing to task 1.
- Pointer-lock: if `pointerlockchange` fires without a subsequent mousemove (lock lost immediately), the `justLocked` flag simply stays true harmlessly until the next real mousemove.
- Beacon: if `activeTapeId` is null (all tapes collected or none collectable), no beacon is rendered — no error state needed, this is the default null case.
- Evidence case: label drawing falls back silently to the existing blank atlas region if the allotted texture space is insufficient (verified at task 3 time against actual atlas layout).

## Testing Strategy

Each feature gets targeted unit tests only; no Correctness Properties
section is included because these are UI/visual/input-handling behaviors
(clamping math, helper id selection, file-removal/import-grep checks,
budget assertions) rather than universal properties over a large input
domain — property-based testing is not a fit here.

- Task 0: a grep-based or import-resolution test confirming no remaining references to deleted files, plus a green typecheck/test run.
- Task 1: unit tests for the clamp function and for the "first mousemove after lock is discarded" behavior, plus a regression test that normal 1:1 look still applies for in-range deltas.
- Task 2: unit tests for `getActiveTapeId` (first collectable tape, null when none), plus a rendering-level check that the beacon is absent once a tape is collected.
- Task 3: a budget assertion test (triangles/textures within limits) and a collider-footprint regression test for the evidence case.
