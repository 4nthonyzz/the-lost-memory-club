# Implementation Plan: HUD Polish

## Overview

Remove duplicate HUD text and expire transient notices, with tests alongside the change.

## Tasks

- [x] 1. HUD polish
  - [x] 1.1 Remove duplicate HUD text, auto-dismiss notices, and add tests
    - In `src/App.tsx`, remove the pointer-lock banner (EN/ES) from the top stack.
    - In `src/ui/CabinetMenu.tsx`, remove the duplicate `<h2>` and keep an accessible dialog name via `aria-labelledby` or `aria-label`.
    - In `src/App.tsx`, auto-dismiss transient notices after 3500 ms and clear them immediately on ARCADE_WON.
    - Add tests for the removed banner, the single title, the accessible name, the timer, and the ARCADE_WON clear.
    - _Requirements: 1.1, 1.2, 1.3, 2.1, 2.2, 3.1, 3.2, 4.2, 4.3_

- [x] 2. Final verification
  - Run typecheck, `npm test` (currently 1,802 tests) and build. Confirm zero `[css-syntax-error]` warnings, and that boundary.test.ts and the budgets stay green.
  - _Requirements: 4.1, 4.2_

## Notes

- No package or vite.config changes. Do not commit.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["2"] }
  ]
}
```
