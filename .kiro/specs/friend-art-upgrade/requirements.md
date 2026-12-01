# Requirements Document

## Introduction

Art upgrade for The Lost Memory Club on branch `feature/vhs-memory-system`. The work reclaims unseen triangles, upgrades the friends Maya, Leo and Sam into textured multi-part voxel characters, enriches room textures, adds a rescued badge to cabinet screens, and shows pixel-art portraits on the ending screen. Current state: 19,984 computed triangles (19,864 scene + 120 friends), 405 draw calls, 4 lights, 32 textures. Planned status: nothing here is implemented or tested yet.

## Glossary

- **World**: the `src/world/` visual module.
- **Hidden_Face_Culler**: the `modelDetail.ts` / `floorCull.ts` logic that removes unseen faces.
- **Friend_Figure**: the 3D character of Maya, Leo or Sam in `FriendFigures.tsx` / `friends.ts`.
- **Character_Atlas**: the single new shared procedural pixel-art `CanvasTexture` used by all Friend_Figures.
- **Cabinet_Screen**: the existing screen canvas drawn by `cabinetScreen.ts`.
- **Rescued_Badge**: the `RESCUED` / `SIGNAL CLEAR` badge with status bar on a Cabinet_Screen.
- **Ending_Screen**: `src/ui/EndingScreen.tsx` and its styles in `ui.css`.
- **Polaroid_Slot**: one of the 3 Polaroid frames on the Ending_Screen.
- **Budgets**: computed triangles ≤ 20,000, draw calls ≤ 425, lights = 4, textures ≤ 33, texture memory within the existing 8 MB limit with margin.

## Requirements

### Requirement 1: Reclaim unseen triangles

**User Story:** As a player, I want unseen geometry removed, so that the friends fit within the triangle budget.

#### Acceptance Criteria

1. THE Hidden_Face_Culler SHALL remove between 180 and 220 additional unseen triangles from floor-flush bottom faces and rear or internal faces of `reception-desk`, `couch`, `crt-vhs`, `crt-stack` and wall-mounted posters and signage.
2. THE World SHALL render a scene triangle count between 19,650 and 19,700 before friends.
3. THE Hidden_Face_Culler SHALL preserve visible geometry, colliders and draw-call groups.

### Requirement 2: Retro voxel friends

**User Story:** As a player, I want detailed retro friends, so that the club feels inhabited.

#### Acceptance Criteria

1. THE Friend_Figure SHALL consist of a head with distinct hair, a torso, separate left and right arms, and separate left and right legs with sneakers.
2. THE Friend_Figure SHALL use 95 to 105 triangles per figure.
3. THE Friend_Figure SHALL show hair and accessories as follows: Maya shoulder-length dark hair with a pink headband, Leo tousled hair, Sam a beanie or cap.
4. THE Friend_Figure SHALL include an emissive floor ring in the signature colour: Maya `#ff6b9d`, Leo `#ffb347`, Sam `#38e8ff`.
5. THE World SHALL create exactly one new texture, the Character_Atlas, containing faces, jacket zippers and pockets, jeans and sneaker details.
6. THE Friend_Figure SHALL render with about one draw call per figure.
7. WHILE the player is not in reduced motion, THE Friend_Figure SHALL animate idle breathing and head sway.
8. WHILE reducedDistortion is enabled or prefers-reduced-motion is set, THE Friend_Figure SHALL hold a static pose.
9. THE Friend_Figure SHALL keep its existing collider and bilingual greeting prompt unchanged.
10. WHEN all three Friend_Figures are shown, THE World SHALL stay at or below 20,000 computed triangles.

### Requirement 3: Room textures and rescued screens

**User Story:** As a player, I want richer room textures and a rescued screen, so that progress is visible in the world.

#### Acceptance Criteria

1. THE World SHALL render improved wood grain and edge wear on bookshelves and the reception desk, a richer woven carpet, higher-contrast corkboard notes, and crisper VHS spine and label detail.
2. THE World SHALL keep all existing texture sizes and the texture count unchanged by this requirement.
3. WHEN a friend is rescued, THE Cabinet_Screen SHALL draw the Rescued_Badge and a calm emerald and gold status bar on its existing canvas as a frozen frame.
4. THE Cabinet_Screen SHALL render the Rescued_Badge text in one documented language policy consistent with other in-scene canvas text.

### Requirement 4: Ending portraits

**User Story:** As a player, I want to see my friends in the ending, so that the rescue feels rewarded.

#### Acceptance Criteria

1. WHEN a friend is rescued, THE Ending_Screen SHALL show a pixel-art inline SVG portrait and a name caption in that friend's Polaroid_Slot.
2. WHILE a friend is not rescued, THE Ending_Screen SHALL show a distinct locked Polaroid_Slot look.
3. WHERE the language is English or Spanish, THE Ending_Screen SHALL show captions in that language.

### Requirement 5: Verification

**User Story:** As a maintainer, I want the constraints verified, so that the change is safe.

#### Acceptance Criteria

1. THE World SHALL keep `src/arcade/` and `src/core/contracts.ts` unchanged, keep `gameReducer` as the only state writer, and keep world imports within `boundary.test.ts` rules.
2. THE World SHALL stay within the Budgets, with texture memory verified against the 8 MB limit, with zero `[css-syntax-error]` warnings.
3. WHEN verification runs, THE test suite SHALL pass typecheck, `npm test` and build.
