# Design Document

## Overview

Language: TypeScript. Two independent edits. Intro labels move into a pure helper exported from `src/ui/IntroSequence.tsx`. The beacon becomes two vertex-coloured additive meshes built by pure functions in `src/world/scene/tapeBeacon.ts`.

## Architecture

`src/ui` owns the intro; `src/world` owns the beacon and imports only `core/contracts`. The two changes share no code.

## Components and Interfaces

- **Intro labels**: `CABINET_LABELS = ['SNAKE.EXE','LAST EXIT','DEAD FREQUENCY']` replaces the `index === 1 ? 'SNAKE.EXE' : 'MIDNIGHT'` branch near line 52. Task 1.1 first verifies cabinet colours map to Maya green, Leo crimson-amber, Sam cyan, then reorders labels or colours to match.
- **fitLabel(measure, text, maxWidth, baseSize)**: shrinks the font until `measure(text) <= maxWidth`; if still too wide at the minimum size, DEAD FREQUENCY splits into two lines.
- **buildGlowGeometry(radius, tint)**: triangle fan of 16 segments (16 triangles). Centre vertex colour is tint, rim vertices (0,0,0).
- **buildShaftGeometry(tint)**: cone frustum of 12 sides (24 triangles, open ends). Base colour is tint at a small radius, top ring at height 0.32 m is (0,0,0) with a wider radius.
- **beaconIntensity(t, reduced)**: returns a constant when reduced, else 0.75 + 0.25·sin(t·1.6).
- **Material**: `MeshBasicMaterial({ vertexColors: true, blending: AdditiveBlending, depthWrite: false, transparent: true })`, no map, no light. Intensity is applied through material opacity.
- **Wiring**: `Props.tsx` renders the beacon only while the tape is uncollected. `budgetBaseline.ts` records 40 triangles and 2 draw calls for the two meshes, minus the removed strip (at most 417 draw calls).

## Data Models

`type BeaconTint = [number, number, number]` (RGB 0-1). Geometry attributes: `position` and `color` Float32Arrays. No persisted state.

## Error Handling

Unknown cabinet index falls back to an empty label. A missing tint falls back to amber.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system.*

### Property 1: Labels fit the cabinet

For any cabinet index 0-2 and any cabinet width of at least 120 px, the fitted label width is at most the cabinet width, and the label text equals the fixed order entry.

**Validates: Requirements 1.1, 1.3, 1.4**

### Property 2: Glow fades to black

For any tint and radius, the glow centre colour equals the tint and every rim vertex colour is (0,0,0).

**Validates: Requirements 2.1**

### Property 3: Shaft fades before the plank

For any tint, every shaft vertex at height at least 0.28 m and at most 0.35 m is (0,0,0), and no vertex exceeds 0.35 m.

**Validates: Requirements 2.2**

### Property 4: Breathing is steady under reduced motion

For any time t, beaconIntensity(t, true) is constant; for any t, beaconIntensity(t, false) lies in [0.5, 1].

**Validates: Requirements 2.4, 2.5**

### Property 5: Collected tape hides beacon

For any world state where the active tape is collected, the beacon visibility predicate is false.

**Validates: Requirements 2.6**

## Testing Strategy

Property tests (fast-check, 100+ runs) for Properties 1-5, tagged `Feature: intro-beacon-polish, Property N`. Example tests cover the material flags, the 154-triangle headroom, the budget baseline and EN/ES label identity.
