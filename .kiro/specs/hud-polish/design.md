# Design Document

## Overview

Three small edits in the App shell and UI module, in TypeScript. No new modules, no contract changes, no cross-peer imports.

## Architecture

App_Shell owns the Top_Stack and Transient_Notices. Cabinet_Menu lives in `src/ui/`. gameReducer stays the only writer of persistent state. Notice state is local UI state and is not persisted.

## Components and Interfaces

1. `src/App.tsx`: delete the pointer-lock banner element and its EN/ES strings from the top HUD stack. WorldOverlay is untouched.
2. `src/ui/CabinetMenu.tsx`: delete the duplicate `<h2>`. Give the banner title a stable `id` and set the dialog's `aria-labelledby` to it. If the banner is not owned by this file, use an `aria-label` built from the same localized title.
3. `src/App.tsx`: an effect starts a `setTimeout` of 3500 ms for the notice and clears it on cleanup. When the event is `ARCADE_WON`, the notice state is set to null in the same handler.

## Data Models

No new data models. The notice remains a nullable string in component state.

## Error Handling

IF the notice is replaced before 3500 ms, THEN the effect cleanup cancels the earlier timer.

## Testing Strategy

- Example tests: removed strings are absent in EN and ES, the title appears once, the dialog has an accessible name.
- Fake-timer tests: the notice is present at 3000 ms, gone at 4000 ms, and cleared immediately by ARCADE_WON.
- Existing suites, boundary.test.ts and the budgets run unchanged.

## Correctness Properties

No property-based tests apply. The changes are UI rendering and timers, so example-based tests are used.
