# Requirements Document

## Introduction

Player guidance for The Lost Memory Club (branch `feature/arcade-mechanics`). New players struggle to find the next VHS tape and to know which key to press. This feature adds a visual beacon, an audio homing cue and onboarding HUD guidance. All text is available in English (default) and Spanish. Planned status: nothing here is implemented or tested yet.

## Glossary

- **World**: The `src/world/` module that renders the 3D room and its pickups.
- **App**: The shell in `src/App.tsx` that derives guidance data from game state.
- **Active_Tape**: The lowest-numbered uncollected VHS tape in progression order (Tape 01, 02, 03).
- **Box_Pickup**: The FOR J. box, once unlocked and not yet picked up.
- **Beacon**: The emissive pulse or highlight on the Active_Tape or Box_Pickup.
- **Homing_Cue**: A procedural Web Audio tape hum or chirp whose volume depends on distance to the Active_Tape.
- **Audio_Engine**: The existing procedural Web Audio engine in `src/world/audio/`.
- **Notice**: A transient HUD message using the existing 3.5 s mechanism.
- **Overlay**: Any open panel or modal, including the intro, VHS player and arcade panel.
- **Reduced_Motion**: The reducedDistortion setting or the prefers-reduced-motion media query.

## Requirements

### Requirement 1

**User Story:** As a player, I want the next needed item to glow, so that I can find it in the room.

#### Acceptance Criteria

1. WHILE an Active_Tape exists, THE World SHALL render a stronger pulsing Beacon on that tape using material parameters only.
2. WHILE a Box_Pickup exists, THE World SHALL render the same Beacon on the Box_Pickup.
3. WHEN App passes an Active_Tape identity to the World, THE World SHALL apply the Beacon to that tape only.
4. WHILE Reduced_Motion is active, THE World SHALL render a static Beacon with a stronger highlight and no pulse.
5. THE World SHALL add no lights, meshes, triangles or textures for the Beacon.

### Requirement 2

**User Story:** As a player, I want a sound that grows nearer the next tape, so that I can find it by ear.

#### Acceptance Criteria

1. WHILE an Active_Tape exists and audio is unlocked and unmuted, THE Audio_Engine SHALL play the Homing_Cue periodically.
2. WHEN the player-to-tape distance decreases, THE Audio_Engine SHALL increase the Homing_Cue volume monotonically.
3. WHEN the Active_Tape is collected or no Active_Tape exists, THE Audio_Engine SHALL stop the Homing_Cue.
4. WHILE an Overlay is open, THE Audio_Engine SHALL silence the Homing_Cue.
5. WHILE audio is muted, THE Audio_Engine SHALL produce no Homing_Cue sound.
6. THE Audio_Engine SHALL keep the Homing_Cue peak gain below the level of existing ambient effects.

### Requirement 3

**User Story:** As a new player, I want correct key hints and short directions, so that I know what to do next.

#### Acceptance Criteria

1. THE App SHALL display the pickup key as [F] in every objective and prompt string that describes picking up an item.
2. THE App SHALL display the interact key as [E] in every string that describes using the TV or VCR.
3. WHERE a directional cue is shown, THE App SHALL derive the direction from the spawn yaw and the position of Tape 01.
4. WHEN the intro closes, THE App SHALL show one Notice naming Tape 01 on the glowing shelf [F] and the TV/VCR [E].
5. WHEN the player picks up a tape, THE App SHALL show one Notice to take it to the TV/VCR [E].
6. WHEN a tape is ejected or closed without its Polaroid captured, THE App SHALL show one Notice to re-insert the tape and press [SPACE] at the anomaly glitch.
7. WHEN the Box_Pickup appears, THE App SHALL show a Notice to pick up FOR J. [F] and play ARCHIVE-09 in the VCR to unlock the third ending.
8. WHILE an Overlay is open, THE App SHALL defer each Notice until the Overlay closes.
9. THE App SHALL show each Notice once per moment.
10. THE App SHALL keep Sam's post-rescue line unchanged.

### Requirement 4

**User Story:** As a maintainer, I want guidance changes to respect project limits, so that the build stays healthy.

#### Acceptance Criteria

1. THE project SHALL leave `src/arcade/`, `src/core/contracts.ts`, `package.json` and `vite.config` unchanged.
2. THE World SHALL import only `core/contracts` from core and nothing from ui, memories or arcade.
3. THE project SHALL write persistent state only through gameReducer.
4. THE project SHALL stay within 20,000 triangles, 425 draw calls, 4 lights, 33 textures and 8 MiB.
5. THE project SHALL pass typecheck, `npm test` and build with zero `[css-syntax-error]` warnings.
