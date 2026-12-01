# Requirements Document

## Introduction

This spec covers four player-facing fixes on branch `feature/vhs-memory-system`: close-range interaction targeting, friend names on cabinet status labels, a non-overlapping HUD layout, and a pre-game cabinet menu. Nothing described here is implemented yet; all items are planned until their tests pass.

## Glossary

- **Targeting_System**: The logic in `src/world/logic/targeting.ts` that picks the interactable prop or collectible in front of the player.
- **Cabinet_Label**: The text returned by `cabinetStatusLabel` in `src/ui/flowStrings.ts`.
- **Cabinet_Menu**: The retro CRT overlay in `src/ui/CabinetMenu.tsx`, fed by App props.
- **HUD**: The on-screen overlays: objective banner, station status notice, pointer-lock hint, InteractionPrompt, status chip and toasts.
- **Top_Stack**: The top-centre vertical flex container holding the objective banner, station status notice and pointer-lock hint.
- **Bottom_Stack**: The bottom-centre vertical flex container holding the InteractionPrompt with status chip, and toasts.
- **Overlay**: Any modal, VHS player or arcade view.
- **Token**: The existing currency spent when an arcade game launches.
- **Friend_Mapping**: Maya with SNAKE.EXE, Leo with LAST EXIT, Sam with DEAD FREQUENCY.

## Global Constraints

- Every new text SHALL exist in English and Spanish, with English as the default language.
- All new controls SHALL be keyboard-operable, and the reduced-distortion option SHALL be respected.
- `src/core/gameReducer.ts` SHALL remain the only writer of persistent GameState, and `src/core/contracts.ts` payloads SHALL stay unchanged.
- `src/world` SHALL NOT import from `src/ui`, `src/memories`, `src/arcade` or `src/core/cabinetStatus`.
- Each feature SHALL ship with tests, and no behaviour SHALL be described as working until a test shows it.
- All existing tests, `src/world/boundary.test.ts` and the budgets (19,988 of 20,000 triangles, 403 draw calls, 4 lights, 32 textures) SHALL stay green.
- No new geometry, lights or textures SHALL be added, and `package.json`, the lock file and `vite.config.ts` SHALL stay unchanged.
- The build SHALL emit zero `[css-syntax-error]` warnings.

## Requirements

### Requirement 1: Close-range targeting

**User Story:** As a player, I want to interact with shelves and cabinets while standing close, so that I do not have to step back to see a prompt.

#### Acceptance Criteria

1. BEFORE changing code, THE implementer SHALL verify the real cause with sampled numbers, covering the pitch-cone hypothesis (eye 1.6 m, shelf about 1.12 m, under 0.9 m), a yaw-only check, anchor lateral offset, line of sight blocked by support or neighbour colliders, and range measured from the anchor.
2. WHEN a prop or collectible lies directly ahead of the player's yaw at a distance from 0.2 m to 2.0 m, THE Targeting_System SHALL select it.
3. WHEN the couch lies 30° off the player's yaw from mid-room, THE Targeting_System SHALL select no target for it.
4. THE Targeting_System SHALL keep `TARGETING_OCCLUDERS` occlusion and the desk-lamp priority.

### Requirement 2: Friend name labels

**User Story:** As a player, I want each cabinet status to name the trapped friend, so that I know who I am rescuing.

#### Acceptance Criteria

1. WHILE a cabinet is locked, THE Cabinet_Label SHALL read `Maya — Locked: <reason>` in English and `Maya — Bloqueada: <razón>` in Spanish, using the name for that cabinet in the Friend_Mapping.
2. WHILE a cabinet is ready and not rescued, THE Cabinet_Label SHALL read `Maya — Not yet rescued` or `Maya — Aún sin rescatar`.
3. WHILE a cabinet is rescued, THE Cabinet_Label SHALL read `Memory recovered — Maya rescued` or `Recuerdo recuperado — Maya rescatada`.
4. THE Cabinet_Label SHALL use feminine Spanish forms for Maya and masculine forms for Leo and Sam.
5. WHEN a LockReason is missing tape, missing clue, missing Polaroid or previous cabinet, THE Cabinet_Label SHALL use respectively `find Tape 0N` / `encuentra la Cinta 0N`, `watch the tape for the clue` / `mira la cinta para hallar la pista`, `capture the Polaroid` / `captura la Polaroid`, and `win <previous cabinet> first` / `gana primero <cabinet>`.

### Requirement 3: Non-overlapping HUD

**User Story:** As a player, I want HUD elements that never overlap, so that I can read every message.

#### Acceptance Criteria

1. THE HUD SHALL render the objective banner, station status notice and pointer-lock hint inside one Top_Stack using `display:flex; flex-direction:column; align-items:center; gap:8px`.
2. THE HUD SHALL render the InteractionPrompt with status chip and all toasts (Arcade locked, pickups, search messages) inside one Bottom_Stack with spacing and a defined z-index order.
3. WHILE an Overlay is open, THE HUD SHALL hide the pointer-lock hint.

### Requirement 4: Pre-game cabinet menu

**User Story:** As a player, I want a menu before an arcade game starts, so that I know what I am about to play.

#### Acceptance Criteria

1. WHEN the player presses E on an unlocked arcade cabinet, THE Cabinet_Menu SHALL open.
2. THE Cabinet_Menu SHALL show the game title, the trapped friend, the Cabinet_Label, a 1–2 line objective and controls summary in English and Spanish, the Token count, a `Start Game` / `Jugar` button and a `Back to Room` / `Volver` button.
3. IF a cabinet's minigame is not implemented, THEN THE Cabinet_Menu SHALL state that fact in its summary.
4. WHEN the player activates Start, THE App SHALL run the existing launch flow with unchanged Token spend.
5. WHEN the player activates Back or presses Escape, THE App SHALL close the Cabinet_Menu and spend no Token.
6. WHEN the Cabinet_Menu opens, THE Cabinet_Menu SHALL focus Start, and Enter SHALL activate the focused button.
7. WHEN the player presses E on a locked cabinet, THE App SHALL show the existing lock notice and not open the Cabinet_Menu.
8. WHERE reduced distortion is enabled, THE Cabinet_Menu SHALL tone down its CRT effects.
9. THE ARCADE_WON event and the `src/arcade` boundary SHALL stay unchanged, and a handoff note SHALL be appended to `src/arcade/README.md`.

### Requirement 5: Verification

**User Story:** As a maintainer, I want the full suite verified, so that I can trust the branch.

#### Acceptance Criteria

1. WHEN all tasks finish, THE project SHALL pass typecheck, `npm test` (1,582 tests at the start) and the production build.
