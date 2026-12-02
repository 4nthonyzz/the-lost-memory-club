# Requirements Document

## Introduction

Branch `feature/arcade-mechanics`. This spec removes orphaned files left by a
half-reverted commit, hardens pointer-lock camera input against look-snaps,
adds a subtle beacon above the active uncollected VHS tape, and upgrades the
"FOR J." evidence box's visual fidelity. All changes must respect the
existing performance budgets and module boundaries.

## Glossary

- **World_Input**: The `useWorldInput.ts` hook translating raw pointer events into look deltas.
- **Player_Rig**: The `usePlayerRig.ts` hook applying look deltas to the camera.
- **Active_Tape**: The first VHS tape in ACT_LINKS order for which `canCollectTape` currently returns true; null if none qualifies.
- **Tape_Beacon**: The vertical light-beam/chevron visual rendered above the Active_Tape.
- **Evidence_Case**: The upgraded "FOR J." box mesh in `Props.tsx`.

## Requirements

### Requirement 0: Orphaned Guidance Cleanup

**User Story:** As a developer, I want the half-reverted player-guidance feature fully removed, so that typecheck and tests pass again.

#### Acceptance Criteria

1. THE Cleanup_Task SHALL delete `src/world/audio/homingCue.test.ts`, `src/App.guidance.test.ts`, `src/ui/guidanceNotices.ts`, `src/ui/objectiveHints.ts`, `src/ui/objectiveHints.test.ts`, `src/ui/guidanceTargets.ts`, and the `.kiro/specs/player-guidance/` folder.
2. WHEN the deletions are complete, THE Codebase SHALL contain no remaining import of any deleted file.
3. WHEN typecheck is run after cleanup, THE Typecheck_Command SHALL exit without error.
4. WHEN `npm test` is run after cleanup, THE Test_Suite SHALL report zero failures.
5. THE Cleanup_Task SHALL NOT reintroduce any audio cue, pulse boost, or onboarding notice behavior.

### Requirement 1: Pointer-Lock Camera Snap Guard

**User Story:** As a player, I want my view to stay steady when pointer lock engages, so that I am not disoriented by a sudden camera snap.

#### Acceptance Criteria

1. WHEN a `pointerlockchange` event acquires lock, THE World_Input SHALL discard the first subsequent mousemove event's movement delta.
2. WHEN any mousemove event is processed while locked, THE World_Input SHALL clamp `movementX` and `movementY` to the range [-120, 120] pixels before applying them.
3. WHILE pointer lock is active and movement deltas remain within [-120, 120], THE Player_Rig SHALL apply look rotation at a 1:1 ratio unchanged from current behavior.

### Requirement 2: Active Tape Beacon

**User Story:** As a player, I want a subtle visual cue above the tape I should collect next, so that I can navigate the environment without explicit hints.

#### Acceptance Criteria

1. THE App SHALL derive `activeTapeId` as the first tape in ACT_LINKS order for which `canCollectTape` is true, or null when none qualify.
2. THE App SHALL pass `activeTapeId` as a typed prop through WorldScene to Props.
3. WHEN `activeTapeId` identifies an uncollected tape, THE Tape_Beacon SHALL render a vertical light-beam or floating chevron above that tape's position using an existing shared material.
4. WHILE `reducedDistortion` or `prefers-reduced-motion` is active, THE Tape_Beacon SHALL render with a steady appearance instead of a pulsing animation.
5. WHEN the Active_Tape is collected, THE Tape_Beacon SHALL no longer render for that tape.
6. THE Tape_Beacon SHALL NOT be targetable or act as a collider.
7. IF rendering the Tape_Beacon pushes the computed triangle count past 20,000, THEN THE Rendering_Pipeline SHALL reclaim hidden faces via floorCull first to stay within budget.

### Requirement 3: FOR J. Evidence Case Upgrade

**User Story:** As a player, I want the "FOR J." box to look like a detailed archival case, so that the scene feels more polished.

#### Acceptance Criteria

1. THE Evidence_Case SHALL replace the flat block with geometry including a layered lid seam and reinforced corner straps/trim.
2. THE Evidence_Case SHALL include a metallic gold clasp/latch element.
3. THE Evidence_Case SHALL display a cream archival label reading "FOR J." drawn into an unused region of an existing procedural texture atlas.
4. THE Evidence_Case SHALL preserve the exact collider footprint and interaction target of the original box.
5. WHEN the Evidence_Case is rendered, THE Scene SHALL maintain a texture count of 33 and texture memory at or below 8 MiB.
6. IF the Evidence_Case geometry pushes the computed triangle count past 20,000, THEN THE Rendering_Pipeline SHALL reclaim hidden faces via floorCull first to stay within budget.

### Requirement 4: Verification

**User Story:** As a developer, I want confidence the whole change set is safe, so that I can merge without regressions.

#### Acceptance Criteria

1. WHEN verification runs, THE Typecheck_Command SHALL exit without error.
2. WHEN verification runs, THE Test_Suite SHALL be executed twice with zero failures on each run.
3. WHEN verification runs, THE Build_Command SHALL complete successfully.
4. WHEN verification runs, THE Scene SHALL stay within budgets: triangles ≤ 20,000, draw calls ≤ 425, lights ≤ 4 with no new lights, textures ≤ 33 with no new textures, texture memory ≤ 8 MiB.
5. THE Verification_Task SHALL confirm zero `[css-syntax-error]` warnings are present in build output.
