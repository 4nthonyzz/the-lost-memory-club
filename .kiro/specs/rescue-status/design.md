# Design Document: Rescue Status

## Overview

This feature adds a read-only "rescue status" layer on top of the existing memory-loop progression (`src/core/progression.ts`), plus a small amount of reused story copy and a world placement fix. It touches:

- **New file** `src/core/cabinetStatus.ts` — pure selector, no changes to `contracts.ts` or `gameReducer.ts`.
- **`src/ui/flowStrings.ts`** — new localized label helpers and Friend-reference copy; updated `token-filing-b` pickup text.
- **`src/ui/ArcadeCabinets.tsx`** — renders the new status label instead of the current ad-hoc `strings.lockedBy(act)` / `strings.done` / `strings.ready` branch.
- **`src/ui/TapeShelf.tsx`** and/or **`src/ui/MemoryJournal.tsx`** — a one-line Friend reference per tape (exact placement decided in Requirement 1's implementation task, reusing existing lore strings where they already name the Friend).
- **`src/App.tsx`** — computes the cabinet statuses once per render and passes the needed strings down as props (to `ArcadeCabinets` and, for the world prompt, as a plain string into `hudStrings`/a new prop on `WorldScene`). `App.tsx` is the only module allowed to import both `core/cabinetStatus` and `world/WorldScene`.
- **`src/world/layout/roomLayout.ts`** — moves `token-filing-b`'s `PICKUP_PLACEMENT` entry off `reception-desk`.
- **`src/arcade/README.md`** — new section documenting the selector for the arcade module owner (Anahí).

No change touches `src/core/contracts.ts`'s `GameEvent` union or `GameState` shape, and no module gains a new cross-peer import (`world` → `arcade`/`memories`/`ui` stays forbidden; the only new dependency is `world` receiving a plain string prop from `App`, same pattern already used for `hudStrings`).

## Architecture

```
core/contracts.ts (unchanged)
core/progression.ts (unchanged; canUnlockArcade is the single source of the unlock rule)
        │
        ▼
core/cabinetStatus.ts (NEW, pure, imports only contracts + progression)
        │
        ├──► ui/flowStrings.ts (NEW label helpers; imported by ui/ArcadeCabinets.tsx)
        │
        └──► App.tsx (imports cabinetStatus + flowStrings + WorldScene)
                   │
                   ├──► ui/ArcadeCabinets.tsx (new `statuses` prop)
                   └──► world/WorldScene.tsx (existing-pattern string prop; no new import)
```

`src/arcade/ArcadePanel.tsx` is a placeholder (Developer 2's own future Snake UI lives in `src/arcade/`, not in `ArcadeCabinets.tsx`, which already implements the real Snake/Shadow/Dead-Frequency cabinets under `src/ui/`). The design therefore documents the selector in `src/arcade/README.md` for forward compatibility, but no `src/arcade/*.tsx` file is modified by this feature — the README states clearly that this is informational for whoever next touches that module, consistent with "don't claim an unimplemented feature works."

## Components and Interfaces

### `src/core/cabinetStatus.ts` (new)

```ts
import type { GameState } from './contracts';
import { ACT_LINKS, canUnlockArcade, isTapePhotoCaptured, type ActLink } from './progression';

export type CabinetStatus = 'locked' | 'ready' | 'rescued';

export type LockReason = 'missing-tape' | 'missing-clue' | 'missing-polaroid' | 'previous-cabinet';

export interface CabinetRescueState {
  readonly gameId: string;
  readonly act: 1 | 2 | 3;
  readonly tapeId: string;
  readonly status: CabinetStatus;
  /** Present only when status is 'locked'. */
  readonly lockReason?: LockReason;
}

/** The first unmet condition for one act's cabinet, in the same order canUnlockArcade checks them. Null if all are met. */
function lockReasonFor(state: GameState, link: ActLink): LockReason | null {
  if (!state.collectedTapes.includes(link.tapeId)) return 'missing-tape';
  if (!state.discoveredClues.includes(link.clueId)) return 'missing-clue';
  if (!isTapePhotoCaptured(state, link.tapeId)) return 'missing-polaroid';
  const index = ACT_LINKS.findIndex((entry) => entry.gameId === link.gameId);
  if (index > 0 && !state.completedArcades.includes(ACT_LINKS[index - 1]!.gameId)) return 'previous-cabinet';
  return null;
}

/** One Cabinet's derived, read-only rescue state. Never mutates state; same input always yields the same output. */
export function cabinetStatus(state: GameState, gameId: string): CabinetRescueState | null {
  const link = ACT_LINKS.find((entry) => entry.gameId === gameId);
  if (!link) return null;
  if (state.completedArcades.includes(gameId)) {
    return { gameId, act: link.act, tapeId: link.tapeId, status: 'rescued' };
  }
  const reason = lockReasonFor(state, link);
  if (reason !== null) return { gameId, act: link.act, tapeId: link.tapeId, status: 'locked', lockReason: reason };
  // reason === null and not completed means canUnlockArcade(state, gameId) is true (see Correctness Property 6).
  return { gameId, act: link.act, tapeId: link.tapeId, status: 'ready' };
}

/** Every Cabinet's rescue state, in ACT_LINKS order. */
export function cabinetStatuses(state: GameState): readonly CabinetRescueState[] {
  return ACT_LINKS.map((link) => cabinetStatus(state, link.gameId)!);
}
```

`canUnlockArcade` is imported only to state the correctness property against it (Property 6, below); the selector does not call it at runtime because `lockReasonFor` already walks the identical condition order, avoiding a double traversal while staying provably equivalent. No React hook is added: `App.tsx` already recomputes several derived arrays (`unlockedGames`, `availableWorldTapes`) on every render with plain function calls, and `cabinetStatuses(state)` follows the same existing pattern, so no `useCabinetStatuses` hook is introduced (this matches the instruction to prefer passing derived props from `App` when that fits existing conventions).

### Friend lookup and labels — `src/ui/flowStrings.ts`

```ts
export type FriendName = 'Maya' | 'Leo' | 'Sam';

const FRIEND_BY_ACT: Readonly<Record<1 | 2 | 3, FriendName>> = { 1: 'Maya', 2: 'Leo', 3: 'Sam' };

export function friendForGame(gameId: string): FriendName | null {
  const act = ACT_LINKS.find((link) => link.gameId === gameId)?.act;
  return act ? FRIEND_BY_ACT[act] : null;
}

export function friendForTape(tapeId: string): FriendName | null {
  const act = ACT_LINKS.find((link) => link.tapeId === tapeId)?.act;
  return act ? FRIEND_BY_ACT[act] : null;
}

/** Localized label for one CabinetRescueState, reusing the existing lockedBy copy for 'locked'. */
export function cabinetStatusLabel(rescue: CabinetRescueState, language: Language): string {
  const strings = getFlowStrings(language).arcade;
  if (rescue.status === 'locked') return strings.lockedBy(rescue.act); // existing copy, now reason-driven below
  if (rescue.status === 'ready') return language === 'es' ? 'Aún sin rescatar' : 'Not yet rescued';
  const friend = FRIEND_BY_ACT[rescue.act];
  return language === 'es' ? `Memoria recuperada — ${friend} rescatad${friend === 'Maya' ? 'a' : 'o'}` : `Memory recovered — ${friend} rescued`;
}
```

`strings.lockedBy(act)` already exists and already encodes, per act, which tape/Polaroid/cabinet is still missing (see current `arcade.lockedBy` in `flowStrings.ts`). Requirement 2.2/2.3 ask the *selector* to report a typed reason; the *label* can keep reusing the existing act-indexed copy unchanged (no string duplication), because that copy already corresponds 1:1 to the reasons `canUnlockArcade` can report for that act (a given act's lock text only ever needs to mention its own tape/clue/Polaroid or the previous cabinet, which is exactly what `lockedBy(act)` already says). No new locked-reason-specific strings are required; `lockReason` exists so other call sites (tests, the world prompt, future UI) can branch on it without string-matching `lockedBy`'s output.

One Friend reference string is added for the tape-shelf/journal (Requirement 1), reusing the existing per-tape lore already in `memoryCatalog.ts`'s `memoryText` where it names the Friend (e.g. tape 1's memory text already opens with "Maya, Leo and Sam celebrate..."); the new one-liner is a short, separate caption, e.g.:

```ts
export function tapeFriendLine(tapeId: string, language: Language): string {
  const friend = friendForTape(tapeId);
  if (!friend) return '';
  return language === 'es'
    ? `El recuerdo de ${friend}.`
    : `${friend}'s memory.`;
}
```

This is deliberately terse (per the product principle of a short playthrough and no clutter) and sits beside the existing tape title/status line in `TapeShelf.tsx`'s card, not in a new element type.

### `ArcadeCabinets.tsx` change

The component already computes `unlocked`/`completed` booleans per cabinet inline. This design replaces the local `status` line:

```ts
const status = !isUnlocked ? strings.lockedBy(cabinet.act) : isDone ? strings.done : strings.ready;
```

with a prop-driven lookup:

```ts
const rescue = statuses.find((r) => r.gameId === cabinet.gameId)!;
const status = cabinetStatusLabel(rescue, language);
```

`statuses: readonly CabinetRescueState[]` becomes a new, optional prop (default computed from `unlocked`/`completed` for backward compatibility with the existing unit tests, or the tests are updated to pass it — decided during task execution, see Tasks). The rendered text for already-passing tests (`'Cabinet locked — complete SNAKE.EXE and collect Tape 02 first'`, `'Completed'`/`'Ready'` wording) must stay byte-identical unless the test itself is intentionally updated in the same task, since `lockedBy`/`done`/`ready` strings are reused verbatim.

### World prompt wiring

`WorldScene` already receives a `hudStrings` prop and various `*Strings`-shaped props from `App`; it never imports `src/ui/` or `src/core/cabinetStatus.ts`. For Requirement 2.10, if the arcade station's in-world prompt is extended to mention rescue status, `App.tsx` computes the label with `cabinetStatusLabel` and passes it down as a plain string (e.g. an addition to the existing `arcadeAwakenedNotice`-style flow, or a new optional string prop on `WorldSceneProps`), exactly like `notebookLines` and `hudStrings` are already passed. `src/world/boundary.test.ts`'s existing text-scan (no import of `arcade`/`memories`, no import of `core` other than `contracts`) continues to guard this; `cabinetStatus.ts` is not under `core/contracts.ts`, so this is enforced by the existing scanner rule as written and needs no new rule.

### `token-filing-b` relocation — `src/world/layout/roomLayout.ts`

Current entry:

```ts
'token-filing-b': pickupPlacement('token-filing-b', 'reception-desk', tokenAt(0.85, 1.3), TOKEN_RENDER_HEIGHT),
```

Analysis (computed with the project's own `reachableCells`/`selectInteractionTargetAll`, not asserted from memory) showed that **no position on the reception desk top** clears `desk-lamp-right`'s prompt from every eligible pose, because a token anywhere on that desk falls inside the 2.2 m / 75° absolute-priority collectible window from poses that also see the right lamp. Moving the token to a different existing, solid surface removes the conflict entirely (confirmed: 0 stolen poses for both lamps once off the desk).

Chosen surface: the **top of `crt-stack`** (`src/world/layout/roomLayout.ts`'s `CRT_STACK` prop, `box(4.3, 4.9, -3.2, -2.6)`, height 1.0, solid, already a `PICKUP_SURFACES`-eligible flat-topped `furniture` prop in the main room's north-east corner, clear of both desk lamps, the FOR J. box, and every tape). `PICKUP_SURFACES` must add `CRT_STACK` to its closed list (`[DESK, SHELF_A, SHELF_B, SHELF_C, FILING_A, FILING_B]` → add `CRT_STACK`), and `token-filing-b`'s entry becomes:

```ts
'token-filing-b': pickupPlacement('token-filing-b', 'crt-stack', tokenAt(4.6, -2.9), TOKEN_RENDER_HEIGHT),
```

This keeps the token flush on a solid top, inside the stack's footprint, clear of every other prop and collectible (confirmed by script: 0 stolen desk-lamp poses, the token itself remains targetable from 366 reachable poses within 1.8 m, well above the existing `>0` bar other pickup tests use). `token-couch`'s shelf-c position is also nudged from `(2.59, 3.55)` to `(3.3, 3.5)` (still shelf-c, level 3, same plank) purely because the original search showed a handful of poses near the couch's south-east corner where `token-couch` (not `token-filing-b`) could steal the right lamp once the desk was cleared of `token-filing-b` — the fix keeps both tokens' own existing surfaces but picks spots with zero lamp interference confirmed by the same script. If task execution re-verifies that `token-couch`'s original spot already has 0 interference once `token-filing-b` alone moves, the `token-couch` position is left unchanged; the move is only made if the regression check in Property 9 below requires it.

`tokenFilingB.test.ts` (which currently asserts the token sits at `(0.85, 1.30)` on `reception-desk`) is updated in place to assert the new surface and position, keeping its existing lamp-priority tests (now expected to show 0 stolen poses for *both* lamps, not just the left one — the comment explaining why the right lamp was excluded is removed once the exclusion is no longer needed, per Requirement 3.5).

### Tape pickup text (Requirement 3.7)

Confirmed already correct: `src/world/overlay/InteractionPrompt.tsx`'s `PROMPT_TEXT.vhs` is `'[E] / [F] Use TV & VCR'` (`'[E] / [F] Usar TV y VCR'` in Spanish), shown whenever the player targets the VHS station — which includes immediately after a tape pickup, since the console is the very next interactable. `src/ui/flowStrings.ts`'s `world.tapePickup` texts (`'+ Tape 01 picked up — Take it to the TV / VCR [F]'`) already name the destination action. No functional gap exists; the task for this requirement is a verification pass (confirm both texts are shown together or in sequence in the actual pickup-then-approach flow) and, only if a gap is found during that pass, a minimal text tweak — not a new mechanic.

## Data Models

No changes to `GameState` or `GameEvent`. `CabinetRescueState` and `CabinetStatus`/`LockReason` are new, non-persisted, derived types living only in `src/core/cabinetStatus.ts`.

## Error Handling

- `cabinetStatus(state, gameId)` returns `null` for an unknown `gameId` (mirrors `canUnlockArcade`'s own `index < 0` early return) rather than throwing, so a caller with a stale or foreign id degrades to "no status" instead of crashing the UI.
- `cabinetStatuses` always returns exactly three entries (one per `ACT_LINKS` entry), using the non-null assertion only because every `gameId` it passes in comes from `ACT_LINKS` itself.
- The relocated `token-filing-b` placement is validated by the existing deterministic geometry tests (`pickupPlacement.test.ts` Properties 7–13 and `navigation.test.ts`'s collectible-separation checks), which already fail loudly on any overlap or unreachable placement; no new error-handling code is needed beyond keeping those tests green.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Friend mapping matches ACT_LINKS order

For all `gameId` values in `ACT_LINKS`, `friendForGame(gameId)` returns `'Maya'` when the act is 1, `'Leo'` when the act is 2, and `'Sam'` when the act is 3; and for all `tapeId` values in `ACT_LINKS`, `friendForTape(tapeId)` returns the same Friend as the tape's act.

**Validates: Requirements 1.1**

### Property 2: Friend reference text is non-empty in both languages

For all `tapeId` values in `ACT_LINKS` and for all `language` in `['en', 'es']`, `tapeFriendLine(tapeId, language)` returns a non-empty string.

**Validates: Requirements 1.4**

### Property 3: `cabinetStatuses` never mutates its input and is deterministic

For any `GameState`, calling `cabinetStatuses(state)` leaves `state` deep-equal to its value before the call, and calling `cabinetStatuses(state)` twice in a row on the same (unmutated) state returns deep-equal results both times.

**Validates: Requirements 2.1**

### Property 4: Missing-condition lock reasons follow `canUnlockArcade`'s own check order

For any `GameState` and any `ActLink` in `ACT_LINKS`: if the tape is not in `collectedTapes`, `cabinetStatus` reports `status: 'locked'`, `lockReason: 'missing-tape'`; else if the clue is not in `discoveredClues`, it reports `lockReason: 'missing-clue'`; else if the tape's Polaroid is not captured, it reports `lockReason: 'missing-polaroid'`.

**Validates: Requirements 2.2**

### Property 5: Previous-cabinet lock reason

For any `GameState` and any non-first `ActLink` whose own tape, clue and Polaroid conditions are all satisfied: if the previous `ActLink`'s `gameId` is not in `completedArcades`, `cabinetStatus` reports `status: 'locked'`, `lockReason: 'previous-cabinet'`.

**Validates: Requirements 2.3**

### Property 6: `cabinetStatus`'s locked/ready classification matches `canUnlockArcade`

For any `GameState` and any `gameId` in `ACT_LINKS` that is not in `completedArcades`: `cabinetStatus(state, gameId).status === 'ready'` if and only if `canUnlockArcade(state, gameId)` is `true`, and `cabinetStatus(state, gameId).status === 'locked'` if and only if `canUnlockArcade(state, gameId)` is `false`.

**Validates: Requirements 2.4, 2.6**

### Property 7: Completed cabinets are always rescued

For any `GameState` and any `gameId` in `ACT_LINKS`: if `gameId` is in `state.completedArcades`, `cabinetStatus(state, gameId).status === 'rescued'`, regardless of any other field in `state`.

**Validates: Requirements 2.5**

### Property 8: Status labels are non-empty, and a rescued label names the right Friend

For all `CabinetRescueState` values producible by `cabinetStatuses` over any `GameState`, and for all `language` in `['en', 'es']`: `cabinetStatusLabel(rescue, language)` returns a non-empty string; and when `rescue.status === 'rescued'`, that string contains the Friend name for `rescue.act` (Maya for act 1, Leo for act 2, Sam for act 3).

**Validates: Requirements 2.7**

### Property 9: Relocating `token-filing-b` never lets a token steal a desk lamp from an eligible pose

For any reachable player pose within 2.2 m of `desk-lamp-left`'s or `desk-lamp-right`'s anchor and inside its targeting cone, if that lamp is the resolved target when no token exists in the interactable list, then that lamp is still the resolved target with the full, relocated interactable list (including the relocated `token-filing-b` and, if moved, `token-couch`).

**Validates: Requirements 3.3**

### Property 10: `token-filing-b` stays reachable and targetable after relocation

There exists at least one walkable, reachable pose (from `reachableCells(ROOM.start)`) within 1.8 m of `token-filing-b`'s relocated anchor from which `selectInteractionTargetAll` resolves `token-filing-b` as the target.

**Validates: Requirements 3.4**

### Property 11: Tape pickup feedback always names the TV/VCR action

For all `tapeId` in `WORLD_TAPE_IDS` and for all `language` in `['en', 'es']`, `getFlowStrings(language).world.tapePickup[tapeId]` contains the localized TV/VCR phrase (`'TV / VCR'`/`[F]` in English, `'televisor / VCR'`/`[F]` in Spanish), and `InteractionPrompt`'s `vhs` prompt text for that language equals the existing unified `'[E] / [F] Use TV & VCR'` / `'[E] / [F] Usar TV y VCR'` text.

**Validates: Requirements 3.7**

## Testing Strategy

**Unit/example tests** cover: the fixed Friend/act mapping (Property 1 is simple enough that a short loop-based unit test suffices instead of a generator, since `ACT_LINKS` has exactly 3 entries — iterating all of them *is* exhaustive, not sampled); the `ArcadeCabinets` rendering of each status label for a locked, a ready and a rescued cabinet; the `token-filing-b` new placement's exact coordinates and surface (following the existing deterministic style of `pickupPlacement.test.ts`/`tokenFilingB.test.ts`, which do not use a PBT library); the `src/arcade/README.md` addition (presence check only, if tested at all); a source-text check that `WorldScene.tsx` does not import `cabinetStatus` (extending the existing `boundary.test.ts` pattern).

**Property-based tests** (minimum 100 iterations each, using a hand-rolled `GameState` generator built from the existing fixtures in `gameReducer.test.ts`/`progression.test.ts` as a model — fast-check is not a project dependency, so generation uses plain randomized helper functions, consistent with `pickupPlacement.test.ts`'s own comment that "fast-check is not a dependency") cover Properties 3 through 10, which all genuinely vary with generated `GameState` combinations or generated player poses. Property 9 reuses the project's existing `reachableCells`-based exhaustive-pose-sweep pattern (as already used in `tokenFilingB.test.ts` and `targeting.test.ts`), which is a stronger check than 100 random samples and is kept as-is rather than weakened to random sampling.

Both kinds of tests are added alongside their implementation tasks, per the architecture steering rule to add tests with each feature.
