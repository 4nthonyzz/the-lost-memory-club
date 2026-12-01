# Requirements Document

## Introduction

This feature polishes the already-playable 3D world and VHS playback of *The Lost Memory Club* ahead of submission. It removes a position/camera "snap" that currently fires when the player presses E or F on a station or prop, tightens oversized colliders so the reception-desk-to-arcade route has smooth clearance, adds line-of-sight occlusion and a tighter aiming cone to targeting, fixes a VHS Polaroid-capture failure after Replay or timeline scrubbing, smooths the initial camera experience (capped device pixel ratio, ref-only mouse look, a collapsed controls hint), and raises the visibility of VHS tapes and tokens through material changes only. No new meshes, geometry, or lights are introduced, and the triangle/draw-call/light/texture budgets in `src/world/scene/modelDetail.ts` and `src/world/scene/modelDetail.test.ts` are preserved or improved, never exceeded.

All work is read-and-modify against the existing `src/world/**` and `src/memories/**` source: `src/world/WorldScene.tsx`, `src/world/controller/usePlayerRig.ts`, `src/world/controller/useWorldInput.ts`, `src/world/logic/playerStep.ts`, `src/world/logic/inputMode.ts`, `src/world/logic/targeting.ts`, `src/world/logic/collision.ts`, `src/world/logic/constants.ts`, `src/world/layout/roomLayout.ts`, `src/world/scene/Props.tsx`, `src/world/scene/WorldCanvas.tsx`, `src/world/overlay/ControlsHint.tsx`, `src/memories/VhsPlayer.tsx`, `src/memories/captureState.ts`, and `src/memories/keyboardControls.ts`, plus the accompanying test files. No change touches `src/core/contracts.ts`, `package.json`, `package-lock.json`, or `vite.config.ts`.

## Glossary

- **Player**: The first-person actor in `src/world`, represented by a position (x, z), a camera yaw and pitch, and a circular footprint of radius `PLAYER_RADIUS`.
- **Station**: A `StationDef` entry in `src/world/layout/roomLayout.ts` (the VHS console or an arcade cabinet) that opens a modal panel through `onInspect`.
- **Interactable_Prop**: An `InteractableDef` entry in `src/world/layout/roomLayout.ts` (a lamp, note, manual, the turntable, a search spot, a token, a tape, or the FOR J. box).
- **Collectible**: An `Interactable_Prop` whose `kind` is `'token'`, `'tape'`, or `'box'`.
- **Collider**: An `Aabb` entry in the `COLLIDERS` array in `src/world/layout/roomLayout.ts` that blocks Player movement.
- **Targeting_System**: The pure functions in `src/world/logic/targeting.ts` that select the Player's current `InteractionTarget` from position, yaw, Stations, Interactable_Props, and Colliders.
- **Player_Rig**: The `usePlayerRig` hook in `src/world/controller/usePlayerRig.ts` that advances Player position, look, and target each frame.
- **Capture_Window**: The time interval, computed by `isCaptureWindowOpen` in `src/memories/captureState.ts`, during which the VHS_Player accepts a Polaroid capture for the active clue.
- **VHS_Player**: The `VhsPlayerContent` component in `src/memories/VhsPlayer.tsx` that renders tape playback and handles the Space key.
- **Reduced_Distortion_Mode**: The accessibility preference, surfaced as the `reducedDistortion` prop, that reduces camera shake, motion, and flashing effects.
- **Scene_Triangle_Budget**: The constant `SCENE_TRIANGLE_BUDGET` (20,000) and the measured `sceneDetailReport().totalTriangles` in `src/world/scene/modelDetail.ts`.

## Requirements

### Requirement 1: No teleport/snap on station or prop interaction

**User Story:** As a player, I want pressing E or F on a note, the turntable, the TV/VCR, or an arcade cabinet to open its panel without moving me, so that my sense of place in the room is never broken.

#### Acceptance Criteria

1. WHEN the Player presses E or F on any Station or Interactable_Prop, THE Player_Rig SHALL leave the Player's (x, z) position unchanged from the position recorded at the moment of the key press.
2. WHEN the Player presses E or F on any Station or Interactable_Prop, THE Player_Rig SHALL leave the Player's camera yaw and pitch unchanged from the values recorded at the moment of the key press.
3. WHEN a Station panel or an Interactable_Prop card closes and control returns to the world, THE Player_Rig SHALL restore the Player's (x, z) position, camera yaw, and camera pitch to the exact values held at the moment the panel or card opened.
4. IF the Player's circular footprint overlaps a Collider at the moment a Station panel or an Interactable_Prop card closes, THEN THE Player_Rig SHALL move the Player only by the minimal push-out distance needed to clear that Collider, leaving camera yaw and pitch unchanged.
5. WHILE no Collider overlap exists, THE Player_Rig SHALL apply zero push-out displacement when a Station panel or an Interactable_Prop card opens or closes.

### Requirement 2: Smooth, snag-free navigation

**User Story:** As a player, I want to walk from the reception desk to the TV/VCR to the arcade cabinets without catching on invisible furniture edges, so that movement feels physical and predictable.

#### Acceptance Criteria

1. THE room layout in `src/world/layout/roomLayout.ts` SHALL define the reception-desk Collider, the armchair Collider, the VHS/VCR console (`crt-vhs`) Collider, and the arcade partition opening so that a continuous corridor at least `2 * PLAYER_RADIUS + 0.2` metres wide connects a point within interaction range of the reception desk, a point within interaction range of the VHS/VCR console, and a point within interaction range of each arcade cabinet.
2. THE reception-desk Collider, the armchair Collider, and the VHS/VCR console Collider SHALL each contain the visible mesh footprint of the corresponding prop, as derived from `src/world/scene/modelDetail.ts`.
3. WHEN a Player circle of radius `PLAYER_RADIUS` is swept along the deterministic path-sampling route from the reception desk to the VHS/VCR console to the arcade cabinets, THE navigation check SHALL report no Collider overlap anywhere along that route.
4. THE room layout SHALL keep every tape, token, and the FOR J. box pickup reachable and targetable, as defined by the existing `PICKUP_PLACEMENT` and `reachableCells` coverage.
5. THE room layout SHALL keep every pickup's footprint and every Interactable_Prop's anchor outside every Collider's footprint.

### Requirement 3: Line-of-sight and tightened aiming for targeting

**User Story:** As a player, I want the crosshair to only ever highlight things I can actually see and am looking closely at, so that targeting feels precise instead of guessing through walls.

#### Acceptance Criteria

1. WHEN a straight line from the Player's position to a Station's or an Interactable_Prop's anchor crosses the arcade partition Collider or any wall Collider other than the target's own Collider, THE Targeting_System SHALL exclude that Station or Interactable_Prop from selection.
2. THE Targeting_System SHALL reject the `poster-archive` (Club Archive Notice) Interactable_Prop as a target for any Player pose on the main-room side of the arcade partition wall.
3. THE Targeting_System SHALL use an aiming cone no wider than the existing `INTERACTION_CONE_DEG` for every non-Collectible Interactable_Prop.
4. THE Targeting_System SHALL use a Collectible aiming cone no wider than `INTERACTION_CONE_DEG` and a Collectible aiming range no greater than `INTERACTION_RANGE`.
5. WHILE the Player stands within `PROP_INTERACTION_RANGE` of a desk lamp and a Collectible both lie within the Targeting_System's selection radius, THE Targeting_System SHALL select the desk lamp whenever the desk lamp is strictly nearer to the Player than the Collectible.
6. THE Targeting_System SHALL select the VHS Station when the Player aims at the CRT television face or at the VCR deck face from any pose that satisfies the Targeting_System's range, cone, and line-of-sight conditions.
7. THE Targeting_System SHALL keep every pickup (each tape, each token, and the FOR J. box) selectable from at least one Player pose within its interaction range and cone.
8. THE Targeting_System SHALL keep the turntable, both desk lamps, and every arcade Station selectable from at least one Player pose within its interaction range and cone.

### Requirement 4: Reliable Polaroid capture after Replay or scrubbing

**User Story:** As a player, I want Space to capture the Polaroid the instant the anomaly window is open, even after I replay the tape or drag the timeline, so that I never lose the moment to a stale key handler.

#### Acceptance Criteria

1. WHILE the Capture_Window is open and the photo for the active tape has not yet been captured, THE VHS_Player SHALL capture the Polaroid when Space is pressed, regardless of whether playback is currently playing or paused.
2. WHILE the Capture_Window is open, THE VHS_Player SHALL NOT toggle playback in response to Space.
3. WHEN the Player scrubs the timeline to a position inside the Capture_Window while playback is paused, THE VHS_Player SHALL resume playback automatically or SHALL accept an immediate Space capture at that paused position.
4. WHILE the Capture_Window is closed, THE VHS_Player SHALL toggle playback in response to Space.
5. WHEN Space is pressed more than once while the Capture_Window is open for the same clue, THE VHS_Player SHALL record exactly one capture.
6. IF the photo for the active tape has already been captured, THEN THE VHS_Player SHALL NOT capture it again in response to Space.
7. THE VHS_Player SHALL use a `CAPTURE_LEAD` and `CAPTURE_TAIL` wide enough that a Space press immediately after a Replay action or immediately after a timeline scrub into the anomaly window succeeds on the first press.

### Requirement 5: Smooth initial camera and lightweight startup overlay

**User Story:** As a player, I want the first moments in the 3D world to render smoothly and respond to mouse look without stutter, so that the opening impression is polished.

#### Acceptance Criteria

1. THE `WorldCanvas` component SHALL configure the R3F `Canvas` with a `dpr` value equal to `[1, 1.5]`.
2. WHEN pointer-lock mouse movement is reported while the Player_Rig mode is `'active'`, THE mouse-look handling path SHALL update only ref-held values and SHALL NOT call a React state setter.
3. WHEN the world first becomes playable, THE `ControlsHint` component SHALL render in a collapsed (hidden body) state.
4. THE `ControlsHint` component SHALL keep its show/hide toggle keyboard-operable and SHALL NOT remove any existing control-line text from the expanded body.

### Requirement 6: Visible tapes and tokens without new geometry

**User Story:** As a player, I want tapes and tokens on shelves and desks to stand out clearly, so that I do not miss a pickup while exploring.

#### Acceptance Criteria

1. THE physical-tape and arcade-token materials in `src/world/scene/Props.tsx` SHALL use an emissive intensity greater than the intensity value in place before this feature.
2. WHILE Reduced_Distortion_Mode is off, THE active tape's glow face and each arcade token SHALL pulse visibility over time.
3. WHILE Reduced_Distortion_Mode is on, THE active tape's glow face and each arcade token SHALL render a static (non-pulsing) highlight at or above the material's base emissive intensity.
4. THE changes in this requirement SHALL add no new mesh, no new geometry key, and no new light to the scene.
5. THE measured `sceneDetailReport().totalTriangles`, `totalDrawCalls`, light count, texture count, and texture memory SHALL each remain less than or equal to their value before this feature.

### Requirement 7: Verification

**User Story:** As a developer, I want the full test, type-check, and build pipeline to pass cleanly after these changes, so that the build is submission-ready.

#### Acceptance Criteria

1. WHEN `npm run typecheck` is run after this feature's changes, THE command SHALL exit with zero errors.
2. WHEN `npm test` is run after this feature's changes, THE command SHALL report zero failing tests.
3. WHEN `npm run build` is run after this feature's changes, THE command SHALL exit with zero errors and SHALL emit no CSS-syntax warning.
