# Implementation Plan: Friend Dialogue

## Overview

Add friend E-lines, then the FOR J. unlock notice, then verify. Details are confirmed in code during each task.

## Tasks

- [x] 1. Friend dialogue
  - [x] 1.1 Implement friend prompt chips and E-lines
    - Verify in code the established lore for Maya (SNAKE.EXE), Leo (counter key, smoke) and Sam (generator frequency), then write EN and ES lines in `src/world/logic/worldStrings.ts`.
    - Set the chip to `Maya — Rescued [E]` / `Maya — Rescatada [E]`, `Leo — Rescued [E]` / `Leo — Rescatado [E]`, `Sam — Rescued [E]` / `Sam — Rescatado [E]`.
    - E on a rescued friend shows the line as a message without a panel, camera move or Reducer event. F stays inert.
    - Update `friendTargeting.test.ts` and `InteractionPrompt.friend.test.ts`. Keep `boundary.test.ts` green.
    - Do not touch `src/arcade/` or `src/core/contracts.ts`.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 3.1, 3.2_

- [x] 2. FOR J. notice
  - [x] 2.1 Implement the one-time FOR J. unlock notice
    - Verify in code what "ARCHIVE-09 finishes" and "box available" mean (for example `canCollectSecretBox` becoming true) and whether "Ending 3" matches the existing ending names. Make the wording truthful.
    - Raise the existing 3.5 s Notice (EN and ES) only on the false-to-true transition, never on render or reload.
    - Add tests for the transition (include Property 1) and the notice text.
    - _Requirements: 2.1, 2.2, 2.3, 2.4_

- [x] 3. Final verification
  - Run typecheck, `npm test` (currently 1,943 tests) and build. Confirm budgets stay within limits and the build prints zero `[css-syntax-error]` warnings. Confirm no changes to `package.json`, `vite.config` or `src/arcade/`.
  - _Requirements: 3.1, 3.2, 3.3, 3.4_

## Notes

- Do not commit.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["2.1"] },
    { "id": 2, "tasks": ["3"] }
  ]
}
```
