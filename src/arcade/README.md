# Haunted arcade — Developer 2

Current implementation: station UI and `ARCADE_STARTED` event placeholder; **Snake gameplay is not yet implemented**.

Contract: import `SNAKE_GAME_ID` and `GameEvent` from `src/core/contracts.ts`. Emit `ARCADE_WON` only after a real deterministic, testable win condition. The App shell handles the event and save state.

Next: pure Snake engine, deterministic updates, Canvas renderer, keyboard handling, victory/lose state, tests and optional original sounds. Never modify world geometry or persist state directly.


---

## Rescue status API (for src/arcade, added by rescue-status spec)

Status: implemented and covered by unit and property tests (`src/core/cabinetStatus.test.ts`, `src/ui/flowStrings.test.ts`, `src/ui/ArcadeCabinets.test.ts`, `src/App.rescueStatus.test.ts`, `src/world/overlay/InteractionPrompt.test.ts`, `src/world/boundary.test.ts`).

### What it is

`src/core/cabinetStatus.ts` derives, for each arcade cabinet, whether it is locked, ready to play or already rescued. It is a pure function of `GameState`.

- It is derived and read-only. It never mutates the state it receives, never touches LocalStorage, SessionStorage or IndexedDB, and is deterministic (a test scans the source for storage references).
- `gameReducer` remains the only writer of `GameState`. Arcade code must not mutate state to change a cabinet's status. It reports results by emitting the existing typed events (for example `ARCADE_WON`) through the App props, and the status updates on the next render.
- The module imports only `src/core/contracts` and `src/core/progression`. Its classification matches `canUnlockArcade` for every cabinet that is not completed, so arcade code never needs to copy a rule from `progression.ts`.

### Exported API

```ts
import type { GameState } from '../core/contracts';
import {
  cabinetStatus,
  cabinetStatuses,
  type CabinetRescueState,
  type CabinetStatus,
  type LockReason,
} from '../core/cabinetStatus';

type CabinetStatus = 'locked' | 'ready' | 'rescued';
type LockReason = 'missing-tape' | 'missing-clue' | 'missing-polaroid' | 'previous-cabinet';

interface CabinetRescueState {
  readonly gameId: string;
  readonly act: 1 | 2 | 3;
  readonly tapeId: string;
  readonly status: CabinetStatus;
  readonly lockReason?: LockReason; // present only when status === 'locked'
}

cabinetStatus(state: GameState, gameId: string): CabinetRescueState | null; // null for an unknown game id
cabinetStatuses(state: GameState): readonly CabinetRescueState[];           // one entry per cabinet, in act order
```

Meaning of each value:

- `rescued`: the game id is in `state.completedArcades`. This takes priority over everything else.
- `ready`: not completed, and `canUnlockArcade(state, gameId)` is true.
- `locked`: not completed and `canUnlockArcade` is false. `lockReason` is the first unmet condition, checked in this order: `missing-tape`, `missing-clue`, `missing-polaroid`, `previous-cabinet`.

Example:

```ts
const rescue = cabinetStatus(state, SNAKE_GAME_ID);
if (rescue?.status === 'ready') {
  // The cabinet may be played. On a win, emit the typed event; do not edit state.
  onEvent({ type: 'ARCADE_WON', gameId: SNAKE_GAME_ID, score });
}
if (rescue?.status === 'locked') {
  console.log(rescue.lockReason); // e.g. 'missing-tape'
}
```

### How src/arcade may consume it

Preferred, per the "integrate through the App shell" rule: let the App compute the status and pass it down as props. Arcade components then take a `CabinetRescueState` (type-only import from `src/core/cabinetStatus`) or a ready-made label string, and need no knowledge of `GameState`.

Also allowed: import `cabinetStatus` / `cabinetStatuses` from `src/core/cabinetStatus` directly, because `src/core` is the shared layer.

Do not import `src/ui`, `src/memories` or `src/world` from `src/arcade`. Localized text lives in `src/ui/flowStrings.ts`, so if the arcade view needs a sentence, have the App pass the string in (for example the output of `cabinetStatusLabel(rescue, language)`).

### Game id, friend and tape mapping

From `ACT_LINKS` in `src/core/progression.ts` and `FRIEND_BY_ACT` in `src/ui/flowStrings.ts`:

| Act | Game id (constant in `contracts.ts`) | Cabinet label (EN and ES) | Friend | Tape id |
| --- | --- | --- | --- | --- |
| 1 | `snake-001` (`SNAKE_GAME_ID`) | `SNAKE.EXE` | Maya | `tape-001` (Tape 01) |
| 2 | `shadow-fight-001` (`SHADOW_FIGHT_GAME_ID`) | `LAST EXIT / SHADOW FIGHT` | Leo | `tape-002` (Tape 02) |
| 3 | `dead-frequency-001` (`DEAD_FREQUENCY_GAME_ID`) | `DEAD FREQUENCY` | Sam | `tape-003` (Tape 03) |

Helpers in `src/ui/flowStrings.ts` (UI layer, not importable from arcade): `friendForGame(gameId)`, `friendForTape(tapeId)`, `tapeFriendLine(tapeId, language)` and `cabinetLabel(gameId, language)`. The friend lookups return `null` for unknown ids.

### Where the status already shows

The App computes `cabinetStatuses(state)` once per render and feeds three places:

1. **Cabinet list** (`src/ui/ArcadeCabinets.tsx`): the `statuses` prop is looked up per cabinet and rendered through `cabinetStatusLabel`.
2. **Arcade lock notice** (`src/App.tsx`, `handleArcadeInspect`): when the player inspects a locked cabinet, the notice detail is the same `cabinetStatusLabel` text, so it agrees with the list.
3. **World cabinet prompt chip** (`src/world/overlay/InteractionPrompt.tsx`): the App passes `cabinetStatusLines` (a `Record<gameId, string>`) through `WorldScene` and `WorldOverlay`. `src/world/` imports nothing from `cabinetStatus`, `src/ui` or `src/arcade`; a boundary test enforces this.

Label strings, from `cabinetStatusLabel(rescue, language)` in `src/ui/flowStrings.ts`:

| Status | English | Spanish |
| --- | --- | --- |
| `locked` | existing `arcade.lockedBy(act)` text (see caveats) | existing `arcade.lockedBy(act)` text |
| `ready` | `Not yet rescued` | `Aún sin rescatar` |
| `rescued` | `Memory recovered — <Friend> rescued` | `Recuerdo recuperado — <Friend> rescatada` (Maya) or `rescatado` (Leo, Sam) |

Example: `Memory recovered — Maya rescued` / `Recuerdo recuperado — Maya rescatada`.

### Known caveats

- The `locked` text reuses `arcade.lockedBy(act)`, which varies by act only. It does not vary by `LockReason` yet, so a cabinet locked for a missing Polaroid and one locked for a missing tape show the same sentence for the same act. `lockReason` is available on `CabinetRescueState` if arcade code wants finer text. Any new text must be added to `src/ui/flowStrings.ts` in both languages, not in `src/arcade/`.
- The `ready` label (`Not yet rescued`) says only that the cabinet is playable and unbeaten. It does not describe a game in progress.
- `cabinetStatus` returns `null` for an id that is not in `ACT_LINKS`. Callers must handle that case.
- The API reports state only. It does not start games, award tokens or emit events.

### Cabinet menu handoff

Pressing E on an unlocked cabinet that the player has a token for opens a pre-game menu before any game starts.

- **Where it lives:** `src/ui/CabinetMenu.tsx`, in the UI layer. It is presentational. `src/arcade/` does not import it and it does not import `src/arcade/`.
- **Who opens the game:** `src/App.tsx`. The menu's Start button calls `startFromMenu`, which runs the same `startArcade(gameId)` flow as before: `ARCADE_STARTED` is dispatched once (the reducer spends the token only on `ARCADE_WON`; `ARCADE_FAILED` is free and only counts the failure), the coin cut plays, then `ArcadeCabinets` mounts the game. Back and Escape spend nothing.
- **Props the menu takes (all from the App):** `language`, `kind` (`'snake' | 'shadow' | 'dead'`), `title` (`cabinetLabel`), `friend` (`friendForGame`), `statusLabel` (`cabinetStatusLabel`), `tokens`, `retry`, `reducedDistortion`, `onStart`, `onBack`.
- **Look and keys:** a CRT title screen themed per cabinet (green for SNAKE.EXE, crimson and amber for LAST EXIT, cyan and amber for DEAD FREQUENCY) with an inline SVG pixel emblem. Two buttons, START and EXIT. Up/Down or W/S move the selection (it wraps), Enter or Space activates the selected button, Escape is EXIT. START is selected on open.
- **Loss and retry flow:** a lost run is reported by the minigame through `onLose()`, and the App dispatches `ARCADE_FAILED` as before (it spends nothing). `ArcadeCabinets` shows its failure screen, then calls `onRetryRequested(gameId)` when the player presses Continue or after about 2.6 seconds. The App then closes the game and reopens this menu with `retry` set: the first button reads RETRY and a line says the retry is free. RETRY runs the same `startFromMenu` launch flow as START. EXIT or Escape spends nothing and returns to the room, and the existing `panelOpen` to `inputEnabled` path clears held keys. Only `ARCADE_WON` spends a token. The `ARCADE_WON` and `ARCADE_FAILED` payloads and `src/arcade/` are unchanged.
- **What Anahi's minigames plug into:** nothing new. The game components keep the existing `onWin(score)` and `onLose()` callbacks, and `ARCADE_WON` is unchanged. A new or replaced minigame only needs a `GameKind` entry in `ArcadeCabinets` plus its objective and controls lines in `cabinetMenu.objective` and `cabinetMenu.controls` in `src/ui/flowStrings.ts` (EN and ES). If a minigame is not playable yet, say so plainly in those two lines, because the menu shows them as written.
- **Zero tokens:** no menu opens. The App shows the existing no-token notice instead.
