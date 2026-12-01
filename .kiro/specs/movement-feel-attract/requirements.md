# Requirements Document

## Introduction

This feature improves movement and presentation in The Lost Memory Club (branch `feature/vhs-memory-system`). It removes invisible movement blocks, stops camera jumps during hand interactions, turns the CabinetMenu into a 1990s arcade attract screen, and tunes movement feel and render smoothness. Status of every item is "planned" until its tests pass.

## Glossary

- **World**: The `src/world/` module (main room, arcade room, player rig, collision).
- **Collider**: A collision shape in `collision.ts` used by `stepPlayer`.
- **Player_Radius**: `PLAYER_RADIUS` in `src/world/logic/constants.ts`.
- **Hand_Rig**: `FirstPersonHand.tsx` and `usePlayerRig.ts`.
- **Hand_Group**: The `groupRef` group of `FirstPersonHand` that holds the hand model.
- **Cabinet_Menu**: The arcade cabinet menu in `src/ui/CabinetMenu.tsx`, `CabinetEmblem.tsx`, `ui.css` and `flowStrings.ts`.
- **Attract_Preview**: The animated preview shown for each cabinet in Cabinet_Menu.
- **Reduced_Motion**: The state where the reducedDistortion setting or the `prefers-reduced-motion` media query is active.
- **Overlay_Components**: `InteractionPrompt` and `WorldOverlay`.
- **Budgets**: 19,988 of 20,000 triangles, 403 draw calls, 4 lights, 32 textures.

## Requirements

### Requirement 1: Collision and player radius

**User Story:** As a player, I want to walk through every visible walkable space without catching on invisible geometry, so that exploration feels fair.

#### Acceptance Criteria

1. THE World SHALL set Player_Radius to 0.21 m, and every existing test that references the previous value 0.28 SHALL reference the new value.
2. THE World SHALL keep every Collider solid so that no Collider can be walked through.
3. THE World SHALL fit each crate Collider exactly to the footprint of its visible mesh.
4. WHEN a furniture Collider is larger than its visible mesh, THE World SHALL shrink that Collider to the mesh size and SHALL NOT make it smaller than the mesh.
5. WHEN a frame-by-frame `stepPlayer` sweep crosses a doorway between the main room and the arcade room, THE World SHALL let the player pass without stalling.
6. WHEN frame-by-frame `stepPlayer` sweeps cover every aisle, shelf front, arcade cabinet front and corner, THE World SHALL leave zero stall positions in the main room and the arcade room.
7. WHEN the player walks along the arcade door jambs near x≈4.70, THE World SHALL leave none of the 8 known stall positions.
8. WHILE the player stands at any reachable position, THE World SHALL keep the camera near plane from clipping into walls and furniture.

### Requirement 2: Camera-free hand animation

**User Story:** As a player, I want the view to stay steady during hand interactions, so that pickups and inspections do not feel jarring.

#### Acceptance Criteria

1. WHEN a pickup, tape, coin or inspect hand animation plays, THE Hand_Rig SHALL animate only Hand_Group relative to the camera.
2. THE Hand_Rig SHALL contain no mutation of `camera.position`, `camera.rotation`, `camera.quaternion` or `camera.lookAt` for hand animations, including the former 0.09 m coin dolly.
3. THE Hand_Rig SHALL keep the per-frame camera placement derived from the player pose.

### Requirement 3: Arcade attract screen

**User Story:** As a player, I want the cabinet menu to look like a lively 1990s arcade attract screen, so that choosing a game feels exciting.

#### Acceptance Criteria

1. THE Cabinet_Menu SHALL render an animated Attract_Preview for each cabinet using only React, CSS and inline SVG.
2. THE Cabinet_Menu SHALL show for SNAKE.EXE a pixel snake moving on a glowing green phosphor grid toward a pulsing red apple, a pixel `SNAKE.EXE` banner, and `HI-SCORE: MAYA 9990`.
3. THE Cabinet_Menu SHALL show for LAST EXIT a pulsing labyrinth radar and `HI-SCORE: LEO 7450`.
4. THE Cabinet_Menu SHALL show for DEAD FREQUENCY an oscillating waveform and `HI-SCORE: SAM 8200`.
5. WHERE the language is Spanish, THE Cabinet_Menu SHALL show the HI-SCORE label as `PUNTUACIÓN MÁX.`.
6. THE Cabinet_Menu source SHALL contain a code comment stating that the HI-SCORE values are fictional attract-mode scores and not player data.
7. WHILE Reduced_Motion is active, THE Cabinet_Menu SHALL display each Attract_Preview as a static frame.
8. THE Cabinet_Menu SHALL drive animation with CSS animation or one `requestAnimationFrame` loop, SHALL cancel that loop on unmount, and SHALL NOT use `setInterval`.
9. WHEN the player presses an arrow key or W, A, S or D, THE Cabinet_Menu SHALL light up the matching keycap indicator.
10. WHEN a keycap or direction indicator is hovered or focused, THE Cabinet_Menu SHALL light it up.
11. THE Cabinet_Menu SHALL show a CRT glow on the START, RETRY and EXIT buttons (JUGAR, REINTENTAR and SALIR in Spanish) and an active press state while each is pressed.
12. THE Cabinet_Menu SHALL keep existing labels, START/RETRY/EXIT flows, Up/Down, W/S, Enter, Space and Esc handling, the Tab trap and the double-activation guard.

### Requirement 4: Movement feel and render smoothness

**User Story:** As a player, I want responsive, crisp movement and smooth frames, so that the world feels good to explore.

#### Acceptance Criteria

1. THE World SHALL define walking speed, acceleration and stopping friction in `constants.ts` and `playerStep.ts` so that movement starts responsively, stops crisply and does not stick on walls.
2. THE World SHALL document the old and new values, the time to full speed and the stopping distance in the design document and in code comments.
3. WHEN the interaction target is unchanged between frames, THE Overlay_Components SHALL NOT re-render.
4. THE WorldScene SHALL pass stable props and callbacks to Overlay_Components.

### Requirement 5: Verification and constraints

**User Story:** As a maintainer, I want the change verified and constrained, so that the project stays releasable.

#### Acceptance Criteria

1. THE Cabinet_Menu SHALL support English and Spanish with English as the default language.
2. THE Cabinet_Menu and the World SHALL remain operable by keyboard.
3. WHILE Reduced_Motion is active, THE Cabinet_Menu SHALL stop all decorative motion.
4. THE gameReducer SHALL remain the only writer of persistent state.
5. THE change SHALL leave `src/core/contracts.ts` payloads, the ARCADE_WON and ARCADE_FAILED events and the `src/arcade` boundary unchanged.
6. THE World SHALL import nothing from `ui`, `memories`, `arcade` or `core/cabinetStatus`, and THE UI module SHALL import nothing from `arcade`, `world` or `memories`.
7. THE change SHALL leave the Budgets met, add no 3D geometry, lights or WebGL textures, and leave `package.json`, the lock file and `vite.config.ts` unmodified.
8. THE change SHALL include tests for FirstPersonHand camera immutability, full-room clearance with zero invisible blocks, Cabinet_Menu rendering, movement constants and Overlay_Components memoization.
9. WHEN `npm run typecheck`, `npm test` and `npm run build` run, THE project SHALL finish with zero errors, all existing tests and `src/world/boundary.test.ts` passing, and zero `[css-syntax-error]` warnings.
10. THE project documentation SHALL describe only behavior covered by passing tests as tested.
