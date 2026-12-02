# Requirements Document

## Introduction

Two polish changes on branch `feature/arcade-mechanics`: correct the cabinet labels in the intro TV cinematic, and replace the hard-edged tape beacon strip with a soft glow pool and light shaft. Status: planned, not implemented.

## Glossary

- **Intro_Sequence**: The cinematic in `src/ui/IntroSequence.tsx` that draws three cabinet graphics on a canvas.
- **Cabinet_Label**: Text drawn inside one cabinet graphic.
- **Tape_Beacon**: The additive visual in `src/world/scene/tapeBeacon.ts` marking the active tape.
- **Glow_Pool**: Radial disc on the surface around the active tape.
- **Light_Shaft**: Tapered upward cone above the active tape.
- **Scene_Budget**: Limits of 20,000 triangles, 425 draw calls, 4 lights, 33 textures and 8 MiB texture memory.
- **Reduced_Motion**: The reducedDistortion setting or the prefers-reduced-motion media query being active.

## Requirements

### Requirement 1: Intro cabinet labels

**User Story:** As a player, I want each intro cabinet to show the right game name, so that the cinematic matches the story.

#### Acceptance Criteria

1. THE Intro_Sequence SHALL label the three cabinets SNAKE.EXE, LAST EXIT and DEAD FREQUENCY in that order.
2. THE Intro_Sequence SHALL draw each Cabinet_Label in the cabinet colour of its owner: Maya green, Leo crimson-amber, Sam cyan.
3. THE Intro_Sequence SHALL render each Cabinet_Label with a measured width no greater than the cabinet graphic width.
4. THE Intro_Sequence SHALL show identical Cabinet_Label text in English and Spanish.

### Requirement 2: Soft tape beacon

**User Story:** As a player, I want a soft glow marking the active tape, so that the cue looks natural.

#### Acceptance Criteria

1. THE Tape_Beacon SHALL draw a Glow_Pool whose vertex colour fades from the warm amber or cyan tint at the centre to (0,0,0) at the edge.
2. THE Tape_Beacon SHALL draw a Light_Shaft whose vertex colour reaches (0,0,0) at a height between 0.28 m and 0.35 m.
3. THE Tape_Beacon SHALL use additive blending, depthWrite false, vertexColors true, no texture and no new light.
4. WHILE Reduced_Motion is not active, THE Tape_Beacon SHALL modulate its intensity with a breathing cycle.
5. WHILE Reduced_Motion is active, THE Tape_Beacon SHALL hold a constant intensity.
6. WHEN the active tape is collected, THE Tape_Beacon SHALL stop rendering.

### Requirement 3: Budget and verification

**User Story:** As a developer, I want the changes to stay in budget and verified, so that the build stays releasable.

#### Acceptance Criteria

1. THE Tape_Beacon SHALL add at most 154 triangles and keep total draw calls at or below 425.
2. THE Scene_Budget SHALL remain within its limits, with budgetBaseline and budget tests updated.
3. THE project SHALL pass typecheck, `npm test` and build with zero `[css-syntax-error]` warnings.
4. THE change set SHALL leave `src/arcade/`, `src/core/contracts.ts`, `package.json` and `vite.config` unmodified.
5. THE `src/world` module SHALL import only `core/contracts` from core and nothing from ui, memories or arcade.
