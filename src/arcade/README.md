# Haunted arcade

## Status

| Cabinet | Game in the application | Where it lives | Status |
| --- | --- | --- | --- |
| `snake-001` SNAKE.EXE | **Custom SNAKE.EXE** (ten fragments, ghost serpent, progressive corruption, procedural cabinet art, synthesized audio, finale) | `src/arcade/` | Integrated. Automated tests cover the lifecycle (see "Tests"). Manual play validation is **not done yet**. |
| `shadow-fight-001` LAST EXIT | **Custom UNKNOWN OPPONENT** (08-B.3: adaptive fighter, four phases, three-second reflection reveal, original cabinet, procedural audio, victory and defeat sequences) | `src/arcade/` | Integrated (Block 07). Automated tests and the original balance benchmarks pass. Manual play validation is **not done yet**. |
| `dead-frequency-001` DEAD FREQUENCY | Basic dial game | `src/memories/minigames/deadFrequency.ts` | Unchanged. The custom game is **planned**, not integrated. |

The basic Snake engine (`src/memories/minigames/snake.ts`, five apples) and the basic stance game (`src/memories/minigames/shadowFight.ts`) are kept intact as legacy implementations with their own tests. They are no longer shown.

## LAST EXIT / UNKNOWN OPPONENT (integrated)

Exterior name LAST EXIT, internal title UNKNOWN OPPONENT, game id `shadow-fight-001`. The game is the approved 08-B.3 build of the arcade branch (commit `341474b`), migrated from `src/arcade/games/unknownOpponent/`: engine, fighter, damage, adaptive enemy (`enemyRules.ts`, `enemyScript.ts`, `playerHistory.ts`), sprites, environment, horror effects, renderer, cabinet, control panel, procedural cues and music, narrative tracker and victory/defeat presentation. The combat configuration was not changed: `enemyReactionTicks` 4, `enemyBlockCooldownTicks` 45, `blockWindowTicks` 60, `repetitionThreshold` 3, `reflectionRepetitionThreshold` 3, health 100, damage 4/10, counter 6/15, counter window 60 ticks (1 s), phases at 75/40/10 HP, reveal 180 ticks (3 s), score up to 100.

### Runtime path and results

`ArcadeCabinets` mounts `UnknownOpponentArcade` (`adapters/UnknownOpponentArcade.tsx`) for `shadow-fight-001`, the same way as SNAKE.EXE: the run starts at once (`autoStart`, no second START screen), and the adapter reports only `onWin(score)` and `onLose()`. `adapters/unknownOpponentRunBridge.ts` enforces the host contract:

- First terminal result only, delivered once. A victory is held until the controller's `onFinaleComplete` (the original finale reached its dismissable hold, or the player skipped it with Enter, Space or a canvas click).
- Escape or Back during the finale delivers the earned victory at once; the host then does not close the game itself.
- A defeat keeps the original defeat screen for `UO_DEFEAT_HOLD_MS` (2200 ms), then reports the loss. Unlike Snake, leaving during that hold **delivers** the completed defeat instead of dropping it.
- Leaving an active run delivers nothing. After the unmount the bridge is inert; every retry mounts a fresh game, seed and bridge.

The App keeps unlocks, tokens, retries, Leo's rescue, memory rewards and narrative progression (`src/ui/ArcadeCabinets.lastExit.test.ts` feeds the results to the real reducer).

### Customizing the text

- Phase lines: `games/unknownOpponent/narrative.ts` (`PHASE_LINES`, EN and ES).
- Everything else on screen (title, HUD labels UNKNOWN/YOU and DESCONOCIDO/TÚ, phase names, reveal message, victory and defeat titles, hints, status lines, accessible names): `games/unknownOpponent/uoText.ts`.
- Menu objective, help and controls for LAST EXIT: `src/ui/flowStrings.ts` (`shadow` entries).

The language comes from the application preference (the in-cabinet language selector is hidden when the host passes `language`). The photographic finale is drawn as a procedural visual motif only; no photograph or inventory item is passed in.

### Audio, layout and lifecycle

- Procedural only. The development-only local WAV sample layer of 08-B.1 (`uoSamples.ts`, its `/arcade-audio-local/` table and dev gate) and the browser speech player were **not migrated**; the game always uses the procedural cues it used to fall back to. The original audio resources stay outside this repository.
- Same audio lifecycle as Snake: one engine per mount, unlocked in the effect that disposes it (StrictMode replay), resumed by any key or pointer press while suspended or idle, muted by the global mute, disposed on unmount. World music ducking is the existing `WorldScene` behaviour.
- `games/unknownOpponent/unknownOpponent.css` holds the original cabinet rules extracted from the shared `arcade.css` (CRT classes renamed to `.arcade-uo-crt`), scoped to `.arcade-uo*`. `adapters/unknownOpponentHost.css` sizes the dialog like Snake (`:has(.lmc-uo-host)`). The canvas stays 600 x 360 (5:3) with an integer backing-store scale and image smoothing disabled.

### Tests

The migrated original tests and benchmarks run unchanged except: the sections that tested the original standalone shell, the local samples and speech synthesis were removed or rewritten against fakes (`lifecycle.test.ts`, `narrativeDelivery.test.ts`, `presentationConfig.test.ts`, `uoSamples.test.ts` deleted with its module), and the expected phase lines and victory/defeat titles follow the new canon. New: `adapters/unknownOpponentRunBridge.test.ts`, `adapters/UnknownOpponentArcade.test.ts`, `games/unknownOpponent/lastExitIntegration.test.ts`, `src/ui/ArcadeCabinets.lastExit.test.ts`. CSS sizing cannot be read under Vitest and needs a manual check.

## Custom SNAKE.EXE (integrated)

The game is the original custom Snake of the arcade branch, reused as written: the deterministic seeded engine (`games/snake/engine.ts`, `ghost.ts`, `spawn.ts`, `avoidability.ts`), the ten-fragment objective (score 100 at the win), the progressive difficulty and corruption, the ghost serpent, the pixel renderer, the cabinet artwork and joystick, the procedural audio (`audioCues.ts` plus `shared/audio/`) and the finale. Rules, timings and configuration were not simplified.

### Runtime path

1. E on the world cabinet opens the application's cabinet menu (`src/ui/CabinetMenu.tsx`). START is the player's start input.
2. `App.startArcade` dispatches `ARCADE_STARTED` once and shows the coin cut. Then `src/ui/ArcadeCabinets.tsx` mounts `SnakeArcade` (`src/arcade/adapters/SnakeArcade.tsx`). The run starts by itself, so there is no second start menu.
3. `SnakeArcade` wraps the original `SnakeView` and reports to its host through two callbacks only: `onWin(score)` and `onLose()`. `ArcadeCabinets` maps them to the existing `onWin(gameId, score)` and `onLose(gameId)`. The App dispatches `ARCADE_WON` or `ARCADE_FAILED`. Nothing in `src/arcade` dispatches an event, spends a token or writes storage (a test enforces it).

### Terminal result lifecycle (`adapters/snakeRunBridge.ts`)

- The engine's first terminal result is captured once per run. Later results are ignored.
- **Victory:** the original controller reports the win before its finale starts, and the App leaves the game as soon as it gets the victory. The bridge therefore holds the victory until the controller's explicit `onFinaleComplete` signal (the finale timeline ended, or the player skipped it with Enter, Space or the Skip button). It is not a timer. The victory is then delivered once, with the engine's own score (finite and not negative, never normalized).
- **Leaving during the finale:** Escape and the Back button ask the bridge first (`exitGuardRef`). A pending victory is delivered once and the application moves on to the memory card, so a won run is never lost. Leaving by any other path that unmounts the game (for example clicking outside the dialog) delivers the pending victory once, synchronously, during the unmount, and never later.
- **Defeat:** the custom "SIGNAL LOST" overlay (with the collision reason) stays for `SNAKE_DEFEAT_HOLD_MS` (1500 ms), then the loss is reported once and the application's failure screen and retry menu take over. Leaving during that hold drops the loss: nothing was spent and no failure is recorded.
- After the unmount the bridge is inert: no timer is left and no callback can fire. Every retry mounts a fresh game with a new seed and a fresh bridge.

Escape is handled only by the application (`ArcadeCabinets` and the App). `src/arcade` registers no Escape listener.

### Preferences

Language, global mute and reduced distortion come from the application as props. Reduced motion also follows the system preference (`prefers-reduced-motion`, read once, never stored). Reduced motion and reduced distortion only lighten effects and shorten the finale. Collisions, timing, scoring and the engine are unaffected. The original global settings store is not used and nothing is written to LocalStorage.

### Narrative (target canon)

The player is Julian Reyes at Midnight Rentals, the fragments are edited memories and the ghost serpent is a corrupted memory. Fragment messages (`games/snake/snakeText.ts`, English and Spanish): 3 `THIS MEMORY HAS BEEN EDITED.`, 5 `SOMETHING ELSE WAS RECORDED.`, 7 `YOU CANNOT KEEP ME ON A TAPE.`, 9 `JULIAN... STOP REWINDING.`, 10 `SYSTEM FAILURE. WELCOME BACK.` The finale ends on the impossible date `31-09-98` and `NO ONE LEAVES CLEAN` as atmosphere only. It unlocks nothing, never shows "code unavailable", and reveals nothing about FOR J., ARCHIVE-09, the fire or the friends' fate. All player-facing text lives in `snakeText.ts`.

### Procedural only

Graphics are drawn on canvas and CSS; sound is synthesized with the Web Audio engine (`shared/audio/`). The game requests no file, creates no HTML audio element, uses no speech synthesis and reads no `/arcade-audio-local/` recording. `src/arcade/boundary.test.ts` checks this and the import boundary (no import from `ui`, `memories`, `world`, `core` or the App, and no new dependency).

### Audio lifecycle

`SnakeArcade` owns one engine per mount. It unlocks it in the same effect that disposes it, so under React StrictMode (development), where the mount effects are replayed and the replay's cleanup closes the first context, a fresh context is created right after. The run's start, and any key or pointer press while the context is suspended or missing, unlock it again. A controller that takes over an already started run (the StrictMode replay) resumes the procedural music or the heartbeat. Volume is full scale within the shared gain ceiling; the world already ducks its music to 0.4x while the arcade dialog is open (`WorldScene` `setDucked`, driven by `inputEnabled`), and restores it when the dialog closes.

### Layout

While the game is inside, the arcade dialog grows to the viewport (`.modal-dialog:has(.lmc-snake-host)` in `adapters/snakeHost.css`), the title and help lines are not repeated (the marquee and the cabinet menu already show them) and a single footer keeps the Esc hint and Back. The board is sized to fill the height the host gives the view (`SnakeView` `fillContainerHeight`), square and never stretched. The cabinet START button is hidden because the cabinet menu already started the run.

### Styles

`games/snake/snakeCabinet.css` is the original cabinet stylesheet with every selector prefixed by the host root `.lmc-snake-host`. That keeps it from leaking and raises its specificity above the application's generic `.arcade-cabinets button` and `.arcade-cabinets h2` rules. `adapters/snakeHost.css` holds the few other rules the game needs. The original global `arcade.css` is not imported.

### Reused from the original and what was changed

- Reused as written: the engine, ghost, spawn, avoidability, corruption level, controller, session, presentation model, view, cabinet, control panel and `shared/` clock, input, loop, rng, session, settings types, subtitles, timeline, corruption and audio modules, with their tests.
- Changed (all inside `src/arcade/`): bilingual text table `snakeText.ts`; a `language` option for the renderer, status text, captions, messages and finale; the explicit finale completion signal `onFinaleComplete`; `autoStart` and `getReservedBottomPx` view props; the reveal text without the "code unavailable" sentence; the end hint "Retry is free" instead of "Press Retry or Esc"; selectors of the cabinet stylesheet.
- Not migrated on purpose: the original `ArcadePanel`, ready screen, integration adapter, run guard, world lock, exit shortcut, global settings store, development harness, Dead Frequency and Unknown Opponent modules, and every audio recording.

### Tests

`src/arcade/games/snake/*.test.ts` and `src/arcade/shared/**/*.test.ts` are the original tests, migrated (the sections that tested the removed integration layer were dropped; the reveal text, message and settings sections were adapted; finale completion tests were added). New: `adapters/snakeRunBridge.test.ts`, `adapters/SnakeArcade.test.ts`, `boundary.test.ts`, and the application-level `src/App.snakeArcade.test.ts`.

---

## Older notes (kept for the other cabinets)

Original placeholder notes. They are superseded for SNAKE.EXE by the sections above; the rules about events and persistence below still apply to every game.

Contract: import `SNAKE_GAME_ID` and `GameEvent` from `src/core/contracts.ts`. Emit `ARCADE_WON` only after a real deterministic, testable win condition. The App shell handles the event and save state.

Never modify world geometry or persist state directly. LAST EXIT is integrated (see above); integrating Dead Frequency is planned and has not started.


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
