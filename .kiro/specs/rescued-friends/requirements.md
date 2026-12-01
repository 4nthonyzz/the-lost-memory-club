# Requirements Document

## Introduction

Branch `feature/vhs-memory-system`. When the player completes an arcade game, the matching friend appears in the club as a small voxel figure near the exit door, can be greeted by aiming at it, and their arcade cabinet screen shows a calm cleared glow. To pay for the figures, 100–150 unseen triangles are reclaimed from hidden geometry. The feature is bilingual (EN/ES), keyboard-operable, and respects reduced distortion and reduced motion. Constraints: nothing in `src/arcade/` changes, `gameReducer` stays the only writer of persistent state, `src/core/contracts.ts` payloads stay unchanged, and `src/world` imports no peer module.

## Glossary

- **World**: The `src/world/` module (scene, props, interaction targeting, overlay).
- **App**: The shell in `src/App.tsx` that wires modules together.
- **Rescued_Flags**: The typed object `{ maya, leo, sam }` of booleans derived by App from `state.completedArcades`.
- **Friend_Figure**: A low-poly retro voxel figure rendered for one rescued friend.
- **Cabinet_Screen**: The 3D screen mesh of an arcade cabinet in World.
- **Interaction_Prompt**: The existing `InteractionPrompt` chip shown for the aimed target.
- **Budgets**: Triangles ≤ 20,000 (computed), draw calls ≤ 425, lights ≤ 4, textures ≤ 32, texture memory ≤ 8 MB.
- **Reduced_Motion**: The reducedDistortion setting or the `prefers-reduced-motion` media query.

## Requirements

### Requirement 1: Hidden-face reclaim

**User Story:** As a player, I want the scene to stay within its performance budget, so that new figures do not slow the game.

#### Acceptance Criteria

1. THE World SHALL remove between 100 and 150 triangles from back-facing or wall-flush hidden geometry of filing cabinets, bookshelves and arcade cabinet backs.
2. THE World SHALL keep every visible silhouette, collider footprint, material count and texture count unchanged by the reclaim.
3. THE World SHALL keep the computed triangle total at or below 20,000 after all figures are added.

### Requirement 2: Rescued friends appear

**User Story:** As a player, I want rescued friends to appear in the club, so that my progress is visible.

#### Acceptance Criteria

1. WHEN `state.completedArcades` contains `snake-001`, `shadow-fight-001` or `dead-frequency-001`, THE App SHALL set the Rescued_Flags `maya`, `leo` or `sam` respectively to true and the others to false.
2. THE App SHALL pass Rescued_Flags to World as a typed prop through WorldScene to Props.
3. WHILE a Rescued_Flags entry is true, THE World SHALL render the matching Friend_Figure in colour `#ff6b9d` (Maya), `#ffb347` (Leo) or `#38e8ff` (Sam) using untextured emissive materials.
4. THE World SHALL place each Friend_Figure near the exit door, outside the walkable door clearance and outside every route.
5. WHILE a Friend_Figure is rendered, THE World SHALL block player movement through the figure.
6. WHILE Reduced_Motion is active, THE World SHALL render each Friend_Figure without idle breathing or shimmer.
7. THE World SHALL keep light count at 4 and texture count at 32 with the figures rendered.

### Requirement 3: Greeting prompt

**User Story:** As a player, I want to greet a rescued friend, so that the rescue feels acknowledged.

#### Acceptance Criteria

1. WHEN the player aims at a visible Friend_Figure, THE Interaction_Prompt SHALL show `Maya — Rescued`, `Leo — Rescued` or `Sam — Rescued` in English, and `Maya — Rescatada`, `Leo — Rescatado` or `Sam — Rescatado` in Spanish.
2. WHILE a friend is not rescued, THE World SHALL exclude that Friend_Figure from targeting.
3. WHILE an occluding object lies between the player and a Friend_Figure, THE World SHALL exclude the figure from targeting.
4. WHEN a lamp, station or pickup and a Friend_Figure are both aimable, THE World SHALL keep the lamp, station or pickup as the target.
5. WHEN the player presses E or F on a Friend_Figure, THE World SHALL leave game state unchanged and keep the prompt as the only feedback.

### Requirement 4: Cleared cabinet screens

**User Story:** As a player, I want a rescued friend's cabinet to look calm, so that the cleared game is distinct from the haunted ones.

#### Acceptance Criteria

1. WHILE a friend is rescued, THE Cabinet_Screen of that friend SHALL show a steady cleared glow instead of the unstable signal.
2. THE World SHALL render the cleared glow with existing textures and materials, adding no draw calls and no textures.
3. WHILE Reduced_Motion is active, THE Cabinet_Screen SHALL show no flicker in either state.

### Requirement 5: Verification

**User Story:** As a developer, I want automated verification, so that behaviour claims are backed by tests.

#### Acceptance Criteria

1. THE project SHALL include tests for figure visibility by completedArcades, bilingual prompt labels, Cabinet_Screen state and Budgets.
2. THE project SHALL pass `npm run typecheck`, `npm test` and `npm run build`, including `boundary.test.ts`, with zero `[css-syntax-error]` warnings.
3. THE project SHALL add no package or `vite.config` changes.
