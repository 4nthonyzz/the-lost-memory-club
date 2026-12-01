# Requirements Document

## Introduction

HUD polish for The Lost Memory Club (branch `feature/vhs-memory-system`). It removes duplicated HUD text and makes transient notices expire. All text exists in English and Spanish.

## Glossary

- **App_Shell**: The root component in `src/App.tsx`.
- **Top_Stack**: The HUD stack at the top of the screen managed by App_Shell.
- **World_Overlay**: The world module overlay that owns the pointer-lock chip.
- **Cabinet_Menu**: The dialog in `src/ui/CabinetMenu.tsx`.
- **Attract_Banner**: The AttractPreview banner showing "TRAPPED INSIDE: <FRIEND>" and the cabinet title.
- **Transient_Notice**: A bottom notice in App_Shell, such as "The SNAKE.EXE cabinet has just switched on by itself."
- **ARCADE_WON**: The game event dispatched when the player wins Snake.

## Requirements

### Requirement 1: Top HUD

**User Story:** As a player, I want a clean top HUD, so that I see one instruction source at a time.

#### Acceptance Criteria

1. THE App_Shell SHALL omit the pointer-lock banner ("Enter captures the mouse, then WASD moves. E interacts." and its Spanish version) from the Top_Stack.
2. THE World_Overlay SHALL keep its own pointer-lock chip.
3. WHILE the player explores, THE Top_Stack SHALL show the objective banner and any relevant world chips.

### Requirement 2: Cabinet title

**User Story:** As a player, I want the cabinet title shown once, so that the menu is not repetitive.

#### Acceptance Criteria

1. THE Cabinet_Menu SHALL render the cabinet title only inside the Attract_Banner.
2. THE Cabinet_Menu SHALL expose an accessible name for its dialog that references the Attract_Banner title.

### Requirement 3: Notice expiry

**User Story:** As a player, I want notices to disappear, so that stale messages do not linger after a rescue.

#### Acceptance Criteria

1. WHEN a Transient_Notice appears, THE App_Shell SHALL dismiss it after 3500 ms, with a tolerance of 500 ms.
2. WHEN ARCADE_WON is dispatched, THE App_Shell SHALL clear any visible Transient_Notice immediately.

### Requirement 4: Regression safety

**User Story:** As a maintainer, I want existing guarantees preserved, so that nothing regresses.

#### Acceptance Criteria

1. THE project SHALL pass typecheck, `npm test` (currently 1,802 tests) and build, with zero `[css-syntax-error]` warnings.
2. THE project SHALL keep boundary.test.ts and the budgets of 19,988/20,000 triangles, 403 draw calls, 4 lights and 32 textures passing.
3. THE change SHALL leave `contracts.ts`, `package.json` and `vite.config` unchanged, and gameReducer SHALL remain the only writer of persistent state.
