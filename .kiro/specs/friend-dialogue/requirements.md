# Requirements Document

## Introduction

Two small additions on branch `feature/arcade-mechanics`: rescued friends speak a short line when the player presses E, and a transient notice announces the FOR J. secret box when it unlocks. Both are bilingual (English default, Spanish). Exact definitions are verified in code during the tasks.

## Glossary

- **Game**: The Lost Memory Club web application.
- **Prompt_Chip**: The interaction prompt label shown when the player aims at a station or friend.
- **Rescued_Friend**: Maya, Leo or Sam after being rescued.
- **Friend_Line**: A short atmospheric message from a Rescued_Friend, shown as an in-world message line.
- **Notice**: The existing transient HUD notice mechanism (3.5 s).
- **FOR_J_Box**: The secret box labelled FOR J. that becomes collectable on the counter beside the TV after ARCHIVE-09 finishes.
- **Reducer**: `gameReducer`, the only writer of persistent game state.

## Requirements

### Requirement 1: Friend dialogue

**User Story:** As a player, I want rescued friends to speak, so that the rescue feels meaningful.

#### Acceptance Criteria

1. WHILE the player aims at a Rescued_Friend, THE Prompt_Chip SHALL show `Maya — Rescued [E]`, `Leo — Rescued [E]` or `Sam — Rescued [E]` in English.
2. WHILE the player aims at a Rescued_Friend and Spanish is selected, THE Prompt_Chip SHALL show `Maya — Rescatada [E]`, `Leo — Rescatado [E]` or `Sam — Rescatado [E]`.
3. WHEN the player presses E while aiming at a Rescued_Friend, THE Game SHALL show that friend's Friend_Line in the selected language.
4. THE Game SHALL write Maya's line about escaping SNAKE.EXE, Leo's line about the counter key and the smoke, and Sam's line about the generator frequency.
5. WHEN the player presses E on a Rescued_Friend, THE Game SHALL open no panel, leave the camera unchanged, and dispatch no Reducer event.
6. WHEN the player presses F while aiming at a Rescued_Friend, THE Game SHALL take no action.

### Requirement 2: FOR J. box notice

**User Story:** As a player, I want to be told when the FOR J. box appears, so that I know where to go next.

#### Acceptance Criteria

1. WHEN the FOR_J_Box becomes available, THE Game SHALL show a Notice in English or Spanish stating that a secret box labelled FOR J. has appeared on the counter beside the TV and leads to Ending 3.
2. THE Game SHALL show the Notice once, at the moment of unlock.
3. WHEN the Game is reloaded with the FOR_J_Box already available, THE Game SHALL show no unlock Notice.
4. THE Notice wording SHALL match the existing ending names and unlock conditions.

### Requirement 3: Verification

**User Story:** As a maintainer, I want the change verified, so that nothing regresses.

#### Acceptance Criteria

1. THE Game SHALL leave `src/arcade/`, `src/core/contracts.ts`, `package.json` and `vite.config` unchanged.
2. THE Game SHALL keep `src/world` importing only `core/contracts` from core and nothing from ui, memories or arcade.
3. THE Game SHALL pass typecheck, all tests and build within the limits of 20,000 triangles, 425 draw calls, 4 lights, 33 textures and 8 MiB texture memory.
4. THE Game SHALL build with zero `[css-syntax-error]` warnings.
