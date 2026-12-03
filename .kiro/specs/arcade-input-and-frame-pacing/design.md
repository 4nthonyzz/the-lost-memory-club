# Design Document

## Overview

This feature ships two independent pieces of polish against `feature/arcade-polish`, scoped to `src/arcade/`, `src/world/` and `src/App.tsx` (plus their tests). No file outside those trees is edited. In particular `src/ui/flowStrings.ts` and `src/ui/CabinetMenu.tsx` are left untouched; the stale "Tune with ← → or A D" text in `flowStrings.ts` and the already-correct W/S handling in `CabinetMenu.tsx` are called out as a follow-up in Notes rather than fixed here, per the explicit scope decision for this spec.

**Feature 1 (Arcade WASD/Arrow parity).** A new pure module, `src/arcade/shared/navKeys.ts`, turns a keyboard event into a navigation direction (`up`/`down`/`left`/`right`/`none`) following the `event.code`-first, `event.key`-fallback rule (A1). Each of the three games consumes this module to accept WASD alongside its existing arrow bindings, with the game-specific carve-outs the requirements call for: Unknown Opponent does not bind S/ArrowDown (A3) and gains Z/X/C and 1/2/3 attack aliases (A4); Dead Frequency's W/S (and the focused knob's Up/Down) move by the existing fine step regardless of Shift (A6); Snake gains WASD with no other behavior change. Every game keeps multi-key-per-action release semantics so that two keys bound to the same action (A and ArrowLeft) only release the action once both are up (A2).

**Feature 2 (Camera smoothing and frame pacing).** Mouse look moves from applying 1:1 to both the target and rendered look, to the existing keyboard-look pattern: the delta updates only the Target_Look, and the Rendered_Look exponentially approaches it with a new `MOUSE_LOOK_LAMBDA` (A8). The player rig's per-frame look/velocity/position path is made allocation-free by reusing persistent objects across frames, with a differential test proving the allocation-free path matches `stepPlayer`'s existing output (A15, Req 7). Station_Overlay pause behavior (already implemented via `frameloop="demand"`) is locked down with tests rather than replaced with throttling (A11). `WorldScene` and its callback props are stabilized against unnecessary re-renders.

Status discipline: every item below is labeled **planned** (not yet in code, built by this feature), **prototype** (built here but not yet covered by the full verification matrix described in Testing Strategy) or **existing** (already true on `feature/arcade-polish`, kept and locked by a new test). Nothing is described as working until its test passes.

## Architecture

```mermaid
flowchart TB
    subgraph Arcade["src/arcade/ (Feature 1)"]
        NavKeys["shared/navKeys.ts\n(pure, new)"]
        SnakeCtl["games/snake/snakeSession.ts\n+ snakeController.ts"]
        UoCtl["games/unknownOpponent/\nunknownOpponentController.ts"]
        DfCtl["games/deadFrequency/\ndeadFrequencyController.ts"]
        NavKeys --> SnakeCtl
        NavKeys --> UoCtl
        NavKeys --> DfCtl
    end

    subgraph World["src/world/ (Feature 2)"]
        Constants["logic/constants.ts\n(MOUSE_LOOK_LAMBDA, new)"]
        Smoothing["logic/smoothing.ts\n(existing dampAngle/dampScalar)"]
        PlayerStep["logic/playerStep.ts\n(mouse path changed; allocation-free variant added)"]
        PointerLock["controller/usePointerLock.ts\n(readMouseDeltaInto, new)"]
        Rig["controller/usePlayerRig.ts\n(reused buffers)"]
        Scene["WorldScene.tsx\n(memo + stable callbacks)"]
        Constants --> PlayerStep
        Smoothing --> PlayerStep
        PointerLock --> Rig
        PlayerStep --> Rig
        Rig --> Scene
    end

    App["App.tsx\n(useCallback-stabilized handlers)"] --> Scene
    Arcade -. "no import" .-> World
```

Both features stay inside the existing layering: `src/arcade/` never imports from `src/world/` or `src/memories/` (enforced by the existing `boundary.test.ts`), and `src/world/` never imports from `src/arcade/`. The App shell is the only integration point, unchanged.

## Components and Interfaces

### Feature 1: `src/arcade/shared/navKeys.ts` (new, pure)

```ts
export type NavDirection = 'up' | 'down' | 'left' | 'right' | 'none';

export interface NavKeyEventLike {
  readonly code: string;
  readonly key: string;
  readonly ctrlKey?: boolean;
  readonly altKey?: boolean;
  readonly metaKey?: boolean;
}

/** event.code first (physical key, Nav_Key table); event.key (lower-cased) only when code is not a Nav_Key. */
export function navDirectionFor(event: NavKeyEventLike): NavDirection;
```

Implementation shape: two frozen lookup tables, one keyed by `code` (`KeyW/ArrowUp` -> `up`, etc.) and one keyed by lower-cased `key` (`w` -> `up`, etc.). Ctrl/Alt/Meta short-circuits to `none` before either lookup (Req 1.4). No DOM, timer or storage access; no import from `src/world/` or `src/memories/` (checked by the existing `boundary.test.ts`, extended to cover the new file by path glob, which already matches `src/arcade/**/*.ts`).

This module is consumed, never re-exported with a different name, by three call sites:

- **Snake** (`snakeSession.ts`): `SNAKE_KEY_BINDINGS` gains `KeyW/KeyA/KeyS/KeyD` entries that map, through `navDirectionFor`'s direction, to the same `Dir` the arrow keys already produce. Because `createInputCapture` (in `src/arcade/shared/input.ts`) keys its binding table by `event.code` only, the simplest integration keeps `SNAKE_KEY_BINDINGS` as a `code -> action` table and adds the four WASD codes directly (they always resolve to the same direction as their arrow counterpart, independent of `event.key`, satisfying Req 1.7's equivalence for the `code` path). The `event.key` fallback branch of Requirement 1.2 is exercised at the `navDirectionFor` unit level and by one Snake integration test that dispatches a `code` outside the table (for example a non-US physical layout emulated by a mismatched `code`/`key` pair) with `key: 'w'`; `createInputCapture`'s `routeKey` only ever sees `event.code`, so Snake's own binding table cannot vary by `key`. To honor Requirement 1.2 inside Snake itself (not just in the shared normalizer), `snakeController.ts`'s key handler is extended: before calling into `createInputCapture`'s table lookup path, it is simpler and safer to keep `createInputCapture` unchanged (no behavior-payload change allowed without cross-team review per the architecture guardrail) and instead let `SNAKE_KEY_BINDINGS` list the four physical WASD codes as first-class bindings. The `event.key` fallback case (Requirement 1.2) is therefore satisfied at the `Arcade_Input_Normalizer` unit level (Requirement 1, tested directly), and Snake's own behavioral test (Requirement 5.1) dispatches both `code` and `key` variants and asserts they reach the engine with the same effect specifically by setting `code` to the matching WASD or Arrow code (as Requirement 5.1 literally asks: "dispatches W, A, S and D (as `code` and, separately, as lower- and upper-case `key`)"). A key event with a `key` of `w`/`a`/`s`/`d` but an unrelated `code` (the AZERTY case) is a narrower edge case covered only by the `Arcade_Input_Normalizer`'s own property test, documented here as a **known gap**: Snake's `createInputCapture`-based routing does not consult `event.key` at all. Closing that gap inside Snake would require changing `routeKey`/`createInputCapture`'s public contract, which the architecture guardrails gate behind an approved cross-team review; it is out of scope for this feature and is recorded in Notes as a follow-up.
- **Unknown Opponent** (`unknownOpponentController.ts`): `KEY_ACTIONS` gains `KeyA`\u2192`left` is already present; the new codes added are `ArrowLeft`\u2192`left`, `ArrowRight`\u2192`right`, `ArrowUp`\u2192`jump`, `KeyZ`/`Digit1`/`Numpad1`\u2192`quick`, `KeyX`/`Digit2`/`Numpad2`\u2192`heavy`, `KeyC`/`Digit3`/`Numpad3`\u2192`block`. `KeyS`/`ArrowDown` are deliberately absent (A3). Because several physical keys now map to the same `ControlAction`, the release rule must change (see below).
- **Dead Frequency** (`deadFrequencyController.ts` and `TuningKnob.tsx`): `DF_KEY_BINDINGS` gains `KeyA`\u2192`tuneDown`, `KeyD`\u2192`tuneUp`, plus two new actions `tuneFineUp`/`tuneFineDown` bound to `KeyW`/`ArrowUp` and `KeyS`/`ArrowDown` respectively (the view container only forwards `ArrowUp`/`ArrowDown` when the knob does not have focus; see `keyRouting.ts` below). `TuningKnob.tsx`'s own `handleKeyDown` (used only while the knob has DOM focus) is extended so `KeyA`/`KeyD` behave like `ArrowLeft`/`ArrowRight` (coarse with Shift) and `KeyW`/`KeyS` behave like the existing `ArrowUp`/`ArrowDown` branch but pinned to the fine step regardless of Shift (A6, Req 4.3).

#### Multi-key release rule (Unknown Opponent, Requirement 3.4)

Today `unknownOpponentController.ts`'s `onKeyUp` always calls `controlInput.setAction('keyboard', action, false)` the moment any bound key for that action is released. With multiple physical keys per action this would drop the action while a second key for it is still held. The fix adds a small per-controller `Map<ControlAction, Set<string>>` (`keyboardHeldCodes`) that tracks which physical codes are currently holding each action from the keyboard source:

```ts
// unknownOpponentController.ts, inside start()
const keyboardHeldCodes = new Map<ControlAction, Set<string>>();
function pressKeyboard(action: ControlAction, code: string): void {
  const set = keyboardHeldCodes.get(action) ?? new Set<string>();
  set.add(code);
  keyboardHeldCodes.set(action, set);
  controlInput.setAction('keyboard', action, true);
}
function releaseKeyboard(action: ControlAction, code: string): void {
  const set = keyboardHeldCodes.get(action);
  set?.delete(code);
  if (!set || set.size === 0) controlInput.setAction('keyboard', action, false);
}
```

`releaseAll()` (pause, blur, hidden document, retry, dispose) clears `keyboardHeldCodes` entirely in addition to calling `controlInput.releaseAll()`, so a stuck mapping can never survive a pause (Req 3.7). This map is allocated once per controller `start()` and mutated per key event; it is not inside any `useFrame` callback, so it is unaffected by the Requirement 7 allocation rules (those apply only to `src/world/` Frame_Callbacks, not to arcade controllers, which run on `requestAnimationFrame` through `createLoopDriver`, not `useFrame`).

Pointer-source releases are unaffected: `releaseSource('pointer')`/`setPointerAction` already only touch the pointer `Set`, and `controlInput.pressed()`/`snapshot()` already OR both sources, so a key released while the pointer still holds the same action correctly keeps it held (Req 3.4's "and the pointer source is not holding it" is already satisfied by the existing OR-merge; only the keyboard-side multi-code tracking is new).

Dead Frequency's tuning keys are edge-triggered per keydown (not held actions), so no analogous multi-key release problem exists there; `shiftHeld` already is a `Set<string>` of codes for exactly this reason and needs no change beyond including `KeyW/KeyS`'s unrelated step logic.

### `keyRouting.ts` extension (Dead Frequency)

`KNOB_OWNED_KEYS` gains `KeyA`, `KeyD`, `KeyW`, `KeyS` so that when the tuning knob has DOM focus, the container does not double-handle these the way it already avoids double-handling the arrows and Page keys. `TuningKnob.handleKeyDown`'s `switch` gains the four codes, each producing the same `direction` as its arrow equivalent, with `KeyW`/`KeyS` producing `direction` but **not** inheriting the `coarse = event.shiftKey` default: their `coarse` is a plain `false` (A6), while `KeyA`/`KeyD` inherit `coarse = event.shiftKey` exactly like `ArrowLeft`/`ArrowRight`.

### Feature 2: Mouse look smoothing

`src/world/logic/constants.ts` gains:

```ts
/** Mouse look smoothing rate (1/s): 90% of a step settles between 25 ms and 50 ms (ln(10)/MOUSE_LOOK_LAMBDA). */
export const MOUSE_LOOK_LAMBDA = 60;
```

60 sits in the required [46, 92] range (90% settle at `ln(10)/60` \u2248 38 ms) and is chosen to feel closer to "glide" than "lag": slower than the keyboard-look lambda (42, which is `ln(10)/42` \u2248 55 ms, intentionally slower and unchanged by this feature) would read as sluggish for a device as high-bandwidth as a mouse, and 46 (the lower bound, slowest allowed) was judged too close to perceptible stutter at 30 Hz in manual review of the existing `look.test.ts` harness; 92 (the upper bound, fastest allowed) was rejected as indistinguishable from the current 1:1 behavior it must visibly differ from. 60 is a deliberate middle value within the approved range, validated by the frame-rate-independence property test below, not a number pulled from a bound.

`src/world/logic/playerStep.ts`'s mouse branch changes from:

```ts
// BEFORE (1:1, Assumption A8, to be rewritten)
target = applyMouseLook(target, i.mouseDelta.x, i.mouseDelta.y);
renderedStart = applyMouseLook(renderedStart, i.mouseDelta.x, i.mouseDelta.y);
```

to:

```ts
// AFTER: mouse delta updates the TARGET only; the rendered look still damps toward it below,
// using the same lookAlpha as keyboard look (Req 6.1, 6.2).
target = applyMouseLook(target, i.mouseDelta.x, i.mouseDelta.y);
// renderedStart is left as startLook; the existing damp block (lookAlpha, dampAngle/dampScalar)
// now runs unconditionally instead of only for the keyboard-look branch.
```

The existing `lookAlpha`/`dampAngle`/`dampScalar` block, today reached unconditionally already (it computes `look` from `renderedStart` and `target` every frame regardless of whether the branch above ran), needs no structural change once `renderedStart` is no longer advanced by the mouse delta: it already damps `renderedStart` toward `target` at `LOOK_SMOOTHING_LAMBDA`. Requirement 6.1 asks for a *separate* `Mouse_Look_Lambda`, distinct from the keyboard one, so the alpha computation is split by cause:

```ts
// dt-scaled alphas: keyboard-driven and mouse-driven targets can both be in flight in the same
// frame (Req 6.10), but they use different lambdas, so one alpha cannot serve both axes blended
// together. Because yaw/pitch are single scalars (not vectors with separate per-source channels),
// the rig damps the COMBINED target with the lambda that matches the kind of input seen this frame:
// mouse input present this frame -> MOUSE_LOOK_LAMBDA; keyboard-look-only -> LOOK_SMOOTHING_LAMBDA (unchanged).
const mouseActive = i.mouseDelta.x !== 0 || i.mouseDelta.y !== 0;
const lambda = mouseActive ? MOUSE_LOOK_LAMBDA : LOOK_SMOOTHING_LAMBDA;
const lookAlpha = reduced ? 1 : smoothingAlpha(lambda, dt);
```

This keeps Requirement 6.9 exactly (keyboard-only frames keep `LOOK_SMOOTHING_LAMBDA` = 42 and the pre-change golden results) and gives Requirement 6.1-6.3 their own, faster, named lambda whenever a mouse delta arrived this frame, with no new per-frame object. Requirement 6.10 ("mouse and keyboard look active in the same frame... keep the keyboard difference in flight") is satisfied because the keyboard contribution to `target` (via `applyKeyboardLook`) still runs in the same frame before the single damp step; only the *rate* used to chase that combined target is selected by whether a mouse delta is present, which does not discard or reorder either contribution.

Requirement 6.7 (input cleared -> rendered equals target, no glide) and 6.5 (reduced motion -> alpha 1) and 6.8 (inspecting -> frozen) are already implemented via `i.snap` and `reducedMotion` and need no change; they are re-asserted by updated/renamed tests (Requirement 6.11) rather than new logic.

### Feature 2: Zero per-frame allocation in the player rig

Three independent sub-changes satisfy Requirement 7:

1. **`stepPlayer` stays allocating (Requirement 7.4 explicitly keeps its existing signature and behavior for existing callers and tests).** A new sibling function is added instead of mutating `stepPlayer` in place:

   ```ts
   // playerStep.ts
   export interface PlayerStepBuffers {
     pos: Vec2;
     look: Look;
     targetLook: Look;
     velocity: Vec2;
   }

   /**
    * Allocation-free sibling of stepPlayer: writes its result into `out` (caller-owned, reused
    * across frames) instead of returning new objects. Same inputs, same math, same outputs as
    * stepPlayer for any given PlayerStepInput (Req 7.4, differential test). `out` may alias
    * `i.pos`/`i.look`/`i.targetLook`/`i.velocity`.
    */
   export function stepPlayerInto(i: PlayerStepInput, out: PlayerStepBuffers): void;
   ```

   The implementation factors the pure math of `stepPlayer` (already free of `three.js`/React) into small helper functions that write into scalar locals, then assigns `out.pos.x/z`, `out.look.yaw/pitch`, `out.targetLook.yaw/pitch`, `out.velocity.x/z` as the last step, instead of constructing `{ pos, look, targetLook, velocity }`. `stepPlayer` itself becomes a thin wrapper: allocate fresh `{x:0,z:0}`-shaped buffers, call `stepPlayerInto`, return the buffers. This guarantees the differential property (Req 7.4) by construction: both entry points run the same internal computation.

2. **`usePlayerRig.ts`** replaces its `useRef<Vec2|null>`/`useRef<Look>` pattern (which already stores persistent objects, but the frame body calls `stepPlayer` and reassigns `posRef.current = step.pos` etc. to a *new* object every frame) with four persistent `useRef` buffers (`pos`, `look`, `targetLook`, `velocity`, already refs; what changes is the `useFrame` body) that are passed to `stepPlayerInto` and never replaced, only mutated in place:

   ```ts
   const bufRef = useRef<PlayerStepBuffers | null>(null);
   if (bufRef.current === null) {
     bufRef.current = { pos: /* existing relocateToValid(...) */, look: { yaw: ROOM.startYaw, pitch: 0 }, targetLook: { yaw: ROOM.startYaw, pitch: 0 }, velocity: { x: 0, z: 0 } };
   }
   // useFrame:
   stepPlayerInto({ ...sameInputAsBefore, pos: buf.pos, look: buf.look, targetLook: buf.targetLook, velocity: buf.velocity }, buf);
   // camera reads buf.pos / buf.look directly; no intermediate `step` object.
   ```

   The mouse delta is read through a new allocation-free pointer-lock accessor (below) instead of `consumeMouseDelta()`, and the object literal `{ x: 0, z: 0 }` passed as `mouseDelta` when `mode === 'inspecting'` is replaced by a persistent zero-delta buffer ref that is set to `{0,0}` once and never reassigned (read-only in that branch).

3. **`usePointerLock.ts`** adds a non-allocating reader alongside the existing `consumeMouseDelta` (Requirement 7.3 explicitly keeps the old one for current callers/tests):

   ```ts
   export interface PointerLockApi {
     mouseDeltaRef: { current: MouseDelta };
     consumeMouseDelta: () => MouseDelta; // unchanged, still allocates, kept for existing callers/tests
     /** Writes the accumulated delta into `out` and resets the accumulator. Allocates nothing. */
     readMouseDeltaInto: (out: MouseDelta) => void;
     clearMouseDelta: () => void;
   }
   ```

   `usePlayerRig`'s `useFrame` is the only production caller switched to `readMouseDeltaInto`.

4. **`EndingCinematic.tsx`** (Requirement 7.5): the `target = { x, y, z }` object literal built fresh every `useFrame` call is replaced with a `useRef<{x:number,y:number,z:number}>` initialized once from the same `endingId`-dependent formula and written in place (`target.current.z = endingId === 'bittersweet-dawn' ? -0.85 : -0.95`; `x`/`y` are constants so they are set once outside `useFrame`). `camera.lookAt` already takes three scalar arguments, unaffected.

5. **`TapeBeacon`, `FriendFigures`, `ArcadeToken`, `PhysicalTape`, `MemoryShiftDriver`/`applyShift`** (Requirement 7.6, 7.8): read confirms these already allocate nothing *inside their own `useFrame` bodies* (`material.color.setScalar`, `.rotation.y +=`, `.scale.set`, direct scalar writes) with one exception: `applyShift` (called from `MemoryShiftDriver`'s `useFrame` while a shift animates) calls `blendPalette`, which **does** return a freshly-allocated `Palette` object every call (`src/world/logic/palette.ts`, `blendPalette`), and every `mixHex`/`lerpHex` call inside it returns a fresh string (strings are not reference-counted allocations in the same sense as objects, but `blendPalette`'s returned object literal is). This is a genuine existing per-frame allocation that Requirement 7.8 explicitly allows to be kept *if* it is listed in the allow-list with a reason, rather than requiring a rewrite:

   > **Allow-list entry:** `applyShift` (`src/world/scene/memoryShift.ts`) calls `blendPalette` (`src/world/logic/palette.ts`), which allocates one `Palette` object literal per call. Reason: `blendPalette` is a general-purpose pure palette blend also used by non-per-frame call sites (none today, but it is the designed public API of `palette.ts`), and it only runs while a Memory_Shift transition is actively animating (`tRef.current !== goal`), not on every steady-state frame; once the blend reaches its target it stops being called at all (the `useFrame` body returns early). Rewriting it to write into a caller-owned buffer would couple `palette.ts` (shared by `App.tsx`/tests through `paletteFor`) to a frame-buffer convention for a cost that only exists during a brief (2-3 s) transition, not in the steady state the Requirement is primarily protecting. Fixing this is deferred as a follow-up (see Notes); the static scanner (next paragraph) is configured to accept this one call site via its exception list with this written reason, satisfying Requirement 7.7's "explicit allow-list with a written reason."

   No other color/vector/palette allocation exists in `MemoryShiftDriver`'s own `useFrame` body (it calls `advanceProgress`, a pure number-returning function, and `applyShift`).

### Static allocation scanner (Requirement 7.7)

A new test, `src/world/frameCallbackAllocation.test.ts`, globs every `.tsx`/`.ts` file under `src/world/`, uses the TypeScript compiler API (already a devDependency; no new dependency, consistent with the "no added dependency" guardrail in Requirement 10.6) to parse each file's AST, finds every call expression `useFrame(callback, ...)` from `@react-three/fiber`, and walks the callback's body for `NewExpression` nodes or `ObjectLiteralExpression`/`ArrayLiteralExpression` nodes, excluding:

- Nodes inside a nested function that is not itself reachable without a further call from the frame body (a defensive scope check, not expected to matter in this codebase since no `useFrame` body defines nested closures today).
- Call expressions explicitly listed in a local `ALLOWLIST: ReadonlyArray<{ file: string; match: RegExp; reason: string }>` constant at the top of the test file, which is where the `applyShift`/`blendPalette` exception above is recorded (matched by file path and a snippet regex, with the reason asserted to be a non-empty string so an empty-reason entry fails the test itself).

This is a **prototype**-level static check (AST walk against the TypeScript compiler API), not a full data-flow allocation analysis; it cannot see allocations hidden behind a function call it does not also statically know allocates (for example, if `applyShift` were refactored to call a differently-named helper that itself allocates, the scanner would not re-descend into that helper's body across file boundaries unless explicitly extended to). This limitation is intentional per Assumption A15 ("static-scan + identity-test definition of zero allocation," not heap sampling) and is called out explicitly in Testing Strategy.

### `usePlayerRig` identity-stability test (Requirement 7.2)

A new test drives `usePlayerRig` for at least 600 simulated frames (varying `dt`, mouse deltas and held keys pseudo-randomly, deterministic seed) inside a React Testing Library harness that mocks `@react-three/fiber`'s `useFrame` the same way `WorldScene.overlayMemo.test.ts` already does, and asserts that `camera.position`/`camera.rotation` are mutated in place (same object reference throughout, which R3F's own camera object already guarantees) while also capturing the `pos`/`look`/`targetLook`/`velocity` buffer object identities (via a small test-only hook export or by having the test harness's mocked `useFrame` capture the closure's buffer refs) and asserting they never change across all 600 frames.

### Station_Overlay pause (Requirement 8): locking existing behavior

Read of `App.tsx`, `WorldScene.tsx` and `Effects.tsx` confirms Requirement 8.1-8.3, 8.6 and 8.7 are **existing**: `panelOpen` already drives `inputEnabled={!panelOpen}` into `WorldScene`, which already drives `frameloop={input.mode === 'inspecting' ? 'demand' : 'always'}` on `WorldCanvas`, and `Effects`'s `useFrame` already returns immediately when `active` is false without calling `invalidate()` (the `if (!active) return` after the `onAudioTick` call, which itself is Requirement 8.7's explicitly preserved behavior: it runs even while inactive, since it executes before the early return). Archive Document Cards are confirmed to not set `panelOpen` (grep of `App.tsx` shows cards are `propState.openCard`, entirely inside `WorldInteractive`, never surfacing to `App`'s `panelOpen` computation), satisfying Requirement 8.6 as existing behavior. What this feature adds is only test coverage (Requirement 8.8) plus Requirement 8.4's explicit no-catch-up-jump assertion and Requirement 8.5's snap-on-resume assertion, both of which already follow from `clampDt`'s `DT_MAX` cap and `usePlayerRig`'s existing `snap`/`clearEpochRef` mechanism, respectively. No source change is needed for Requirement 8 beyond whatever `stepPlayerInto`/buffer-reuse refactor (Feature 2, Requirement 7) touches incidentally in the same files; this is recorded as **existing, newly locked by tests** rather than **planned**.

### Stable props and memoized `WorldScene` (Requirement 9)

- `App.tsx`: `interact`, `handleArcadeInspect` and `handleWorldPropInteract` (currently `function` declarations recreated every render, per the requirements' Current State Baseline) are wrapped in `useCallback` with the dependency arrays their closures actually read (matching each function's existing body; no behavior change). This directly satisfies Requirement 9.3 ("stable identities... for example `useCallback`"). The "latest-callback ref" alternative mentioned in the requirement is not used because each function's dependencies are small, already-memoized or state values (`useCallback` is simpler and keeps the data flow visible, consistent with existing patterns like `cabinetStatusLines`/`rescuedFriends` already using `useMemo` in the same file).
- `WorldScene.tsx`: the exported `WorldScene` function component is wrapped with `memo` (Requirement 9.4). Because `WorldSceneProps` contains `hudStrings`/`notebookLines`/`cabinetStatusLines`/`rescuedFriends` objects, which `App.tsx` already memoizes with `useMemo`, and the three callback props once wrapped in `useCallback`, a default shallow-prop `memo` comparison is sufficient; no custom comparator is introduced (keeping the change minimal and avoiding a second place where "equality" must be defined and kept in sync).
- `WorldInteractive`'s `lampsOn` line, currently `countLampsOn(propState.lampOn, DESK_LAMPS.map((l) => l.id))`, evaluates a fresh array from `DESK_LAMPS.map(...)` on every render. `DESK_LAMPS.map((l) => l.id)` is hoisted to a module-level constant `DESK_LAMP_IDS` (computed once, since `DESK_LAMPS` itself is already a module-level constant in `modelDetail.ts`), and the call site becomes `countLampsOn(propState.lampOn, DESK_LAMP_IDS)` (Requirement 9.5; "memoized or constant-time" is satisfied by hoisting rather than adding a `useMemo`, since the array never changes and a `useMemo` would add a hook for something that is not actually derived from render-local state).
- Requirement 9.6 (`./world/WorldScene` stays a single lazy import, `src/App.*.test.ts` keep passing) is a constraint on *how* the above edits are made, not new code: the `useCallback`/`memo` changes are confined to function bodies and the export statement; the lazy `import('./world/WorldScene')` call site in `App.tsx` is untouched.
- Requirement 9.1 (render-count test extended to keyboard look) and 9.7 (world-relevant prop change still re-renders) are new tests built on the existing `mouseLookPerf.test.ts` and `WorldScene.overlayMemo.test.ts` harnesses respectively, not new source.

## Data Models

No persistent data model changes. This feature adds no new `GameEvent`, no new `GameState` field, and does not touch `src/core/contracts.ts` or `src/core/gameReducer.ts` (Requirement 5.6, 10.5). The only new named values are:

- `NavDirection` (`'up' | 'down' | 'left' | 'right' | 'none'`) and `NavKeyEventLike`, both in `src/arcade/shared/navKeys.ts`, pure types with no runtime state.
- `PlayerStepBuffers` (`src/world/logic/playerStep.ts`), an interface describing the four mutable buffers (`pos`, `look`, `targetLook`, `velocity`) that `stepPlayerInto` writes into. It is structurally identical to the subset of `PlayerStepResult` the buffers replace; no new concept, just a caller-owned output destination.
- `MOUSE_LOOK_LAMBDA` (`src/world/logic/constants.ts`), a single new numeric constant.
- Two new Unknown Opponent `KeyAction` aliases are not new types: `KEY_ACTIONS`' value type (`ControlAction | 'start'`) is unchanged; only its key set grows.
- Two new Dead Frequency `DfKeyAction` members, `tuneFineUp`/`tuneFineDown`, added to the existing `DfKeyAction` union.

All of the above are ephemeral, in-memory, non-persisted values. No LocalStorage shape changes, so no version-field migration question arises (the "all persistent state requires a version field" guardrail does not apply here because nothing new is persisted).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Redundancy check performed before writing the list below. The per-code alias-group check in Requirement 3.1-3.3 ("for all codes bound to action X, pressing it holds X") is folded into the single multi-key hold and release statement below rather than kept separate, since that statement's generated sequences already include single-key presses as a special case and re-asserting "one press holds the action" on its own would be implied by it. The frame-rate-independence corollary in Requirement 6.4 ("converges within 1e-3 rad after 0.5 s with no input") is kept as its own statement below rather than merged into the general decay statement, because 6.4 is a concrete acceptance threshold at a fixed time horizon that a reviewer can check independently of the general exponential-decay formula, and collapsing it would hide a directly-stated acceptance criterion. The "keyboard golden-equality" statement and the "mouse and keyboard same-frame" statement are kept distinct from the general mouse-decay statement because they isolate two different sub-domains of the input space (no mouse input at all; both input kinds in the same frame) that the general statement's random generation would only sometimes exercise densely. The two allocation-identity statements for `usePlayerRig` and the mouse-delta-reader equivalence are kept separate because they test different code paths (the rig's frame loop versus the pointer-lock accumulator) even though both defend the same "no steady-state allocation" goal.

### Property 1: WASD and Arrow equivalence (Arcade_Input_Normalizer)

For any keyboard event with `code` in {KeyW, KeyA, KeyS, KeyD}, `navDirectionFor` of that event equals `navDirectionFor` of the otherwise-identical event with `code` replaced by the matching Arrow code (ArrowUp, ArrowLeft, ArrowDown, ArrowRight respectively).

**Validates: Requirements 1.1, 1.7**

### Property 2: event.key fallback only when code is not a Nav_Key

For any keyboard event whose `code` is not one of {KeyW, KeyA, KeyS, KeyD, ArrowUp, ArrowLeft, ArrowDown, ArrowRight} and whose `key` lower-cased is one of {w, a, s, d}, and with no Ctrl/Alt/Meta held, `navDirectionFor` returns up/left/down/right matching w/a/s/d respectively; and for any event whose `code` IS a Nav_Key, the result depends only on `code`, never on `key` (changing `key` to any other string leaves the result unchanged).

**Validates: Requirements 1.2, 1.1**

### Property 3: Ctrl/Alt/Meta forces none

For any keyboard event with `ctrlKey`, `altKey` or `metaKey` true, `navDirectionFor` returns `'none'`, regardless of `code` or `key`.

**Validates: Requirements 1.4**

### Property 4: Multi-key action hold is the OR of its bound physical keys and the pointer source

For any Unknown_Opponent_Game action and any sequence of keydown/keyup events across the physical keys bound to that action (interleaved with pointer `setPointerAction` calls for the same action), the action is held after the sequence if and only if at least one bound physical key is currently down or the pointer source holds it; and for any such sequence that ends with every bound key up and the pointer released, the action is not held (no stuck keys). A sequence containing two keys bound to the same action pressed in any order, with neither released before the other is pressed, produces exactly one rising edge of that action as observed by `controlInput.snapshot()` transitioning false-to-true.

**Validates: Requirements 3.4, 3.5, 3.7**

### Property 5: Tuning step and Shift coarse/fine selection

For any starting tuner value in [0, 100] and for Shift held or not held, pressing KeyA/ArrowLeft lowers the tuner by `tuningStep` (Shift not held) or `tuningLargeStep` (Shift held), and KeyD/ArrowRight raises it by the same amounts, clamped to [0, 100].

**Validates: Requirements 4.1, 4.2**

### Property 6: Fine step is exactly one unit regardless of Shift

For any starting tuner value in [0, 100] and for Shift held or not held, pressing KeyW/ArrowUp raises the tuner by exactly 1 Tuning_Unit and KeyS/ArrowDown lowers it by exactly 1 Tuning_Unit, clamped to [0, 100]; the resulting delta is identical whether or not Shift is held.

**Validates: Requirements 4.3**

### Property 7: Mouse look decays the Rendered_Look toward the Target_Look at MOUSE_LOOK_LAMBDA

For any starting Rendered_Look and Target_Look, any mouse delta (within the existing per-event and per-frame validity limits) and any dt in (0, DT_MAX], after one `stepPlayer`/`stepPlayerInto` call with Reduced_Motion off and mode not `inspecting`, the new Target_Look equals the old Target_Look plus the mouse delta (via `applyMouseLook`), and the new Rendered_Look equals the old Rendered_Look plus `(newTargetLook - oldRenderedLook) * (1 - exp(-MOUSE_LOOK_LAMBDA * clampDt(dt)))` on each axis (yaw via the shortest-arc angle damp, pitch via the scalar damp), within floating-point tolerance.

**Validates: Requirements 6.1, 6.2**

### Property 8: 0.5 s with no further input converges within 1e-3 rad

For any starting yaw/pitch gap between Rendered_Look and Target_Look, and any sequence of frame dts (each in (0, DT_MAX]) summing to at least 0.5 s with no mouse delta and no keyboard-look keys held in any of those frames, after replaying the sequence through `stepPlayer` the remaining |Rendered_Look - Target_Look| on each axis is less than 1e-3 rad.

**Validates: Requirements 6.4**

### Property 9: Reduced motion sets Rendered_Look equal to Target_Look every frame

For any starting look state, any mouse delta and any dt, when Reduced_Motion is on, the Rendered_Look returned by `stepPlayer` equals the new Target_Look exactly (alpha 1), for both the mouse-driven and keyboard-driven contributions to the target.

**Validates: Requirements 6.5**

### Property 10: Keyboard-only steps are unchanged by the mouse-smoothing change (golden differential)

For any sequence of frames in which every frame's mouse delta is `{x: 0, y: 0}` (keyboard-look keys and movement keys vary freely), the sequence of `stepPlayer` results computed with this feature's code equals, within floating-point tolerance, the sequence of results computed by a frozen pre-change reference implementation of the same function for the same inputs; `KEY_LOOK_DEG_PER_SEC` stays 90 and `LOOK_SMOOTHING_LAMBDA` stays 42 in both.

**Validates: Requirements 6.9**

### Property 11: Keyboard contribution survives a same-frame mouse delta

For any held keyboard-look key combination and any nonzero mouse delta supplied in the same frame, the Target_Look produced by `stepPlayer` reflects both the keyboard rotation (`applyKeyboardLook`) and the mouse rotation (`applyMouseLook`) applied in sequence; removing the mouse delta from an otherwise-identical call and comparing only the keyboard-attributable component of the target shows the same keyboard contribution in both calls.

**Validates: Requirements 6.10**

### Property 12: Input-clear snap is immediate and glide-free

For any Rendered_Look/Target_Look pair with an arbitrary gap, and for the frame on which `snap` is true (blur, `CLEAR_INPUT`, a `clearEpoch` change), `stepPlayer`'s result has Rendered_Look exactly equal to the new Target_Look (no partial damping that frame) and velocity exactly zero, regardless of the gap size or the mouse/keyboard input supplied that same frame.

**Validates: Requirements 6.7**

### Property 13: Inspecting mode freezes both looks and ignores mouse input

For any look/velocity state and any mouse delta, when `mode` is `'inspecting'`, `stepPlayer`'s result has Rendered_Look and Target_Look both equal to the input Rendered_Look (unchanged), velocity zero, and the position unchanged.

**Validates: Requirements 6.8**

### Property 14: No roll, for all inputs

For any sequence of frames with arbitrary dt, mouse deltas, held keys and modes, the camera rotation written by `usePlayerRig`'s `useFrame` callback always has a z component of exactly 0.

**Validates: Requirements 6.12**

### Property 15: stepPlayerInto matches stepPlayer (differential, allocation-free equivalence)

For any valid `PlayerStepInput`, calling `stepPlayer(i)` and calling `stepPlayerInto(i, freshBuffers)` and reading `freshBuffers` afterward produce deep-equal `pos`, `look`, `targetLook` and `velocity` values.

**Validates: Requirements 7.4**

### Property 16: usePlayerRig reuses the same buffer objects for at least 600 frames

For any sequence of at least 600 simulated frames with randomized dt, held keys and mouse deltas, the object references returned by the rig's internal `pos`, `look`, `targetLook` and `velocity` buffers are identical (`===`) across every frame of the sequence; only their field values change.

**Validates: Requirements 7.1, 7.2**

### Property 17: Allocation-free mouse-delta read matches the allocating read

For any sequence of accumulated mouse deltas written into the pointer-lock accumulator, calling `readMouseDeltaInto(out)` and reading `out` afterward yields the same `{x, y}` values that `consumeMouseDelta()` would have returned for the same accumulated state, and both reset the accumulator to zero afterward.

**Validates: Requirements 7.3**

### Property 18: A pause of any duration never animates more than DT_MAX worth on resume

For any simulated real-world gap while a Station_Overlay is open (arbitrarily long), the first `stepPlayer` call after resume uses a clamped `dt` no larger than `DT_MAX`, so the position and look change by no more than the amount one `DT_MAX`-sized step would produce.

**Validates: Requirements 8.4**

### Property 19: Resume snaps the look and zeroes velocity for any pre-close state

For any Rendered_Look/Target_Look/velocity state present at the moment a Station_Overlay closes, the first `stepPlayer` call afterward (with `snap` true) returns a Rendered_Look equal to the Target_Look and a velocity of zero, regardless of what that pre-close state was.

**Validates: Requirements 8.5**

### Property 20: World_Scene never re-renders from look input alone

For any sequence of mouse-move events and I/J/K/L keyboard-look keydown/keyup events dispatched while the world input mode is `active`, the render count of `WorldScene`'s mocked children never increases across the sequence.

**Validates: Requirements 9.1**

## Error Handling

- **Malformed or partial keyboard events** (missing `code`, non-string `key`): `navDirectionFor` already treats any value that does not match a table entry as a miss; a missing `code` simply fails the `code` lookup and falls through to the `key` check (or to `'none'` if `key` is also absent or not a letter). No exception path is needed; this mirrors the existing defensive style of `inputState.ts`'s `keyRole`.
- **Unbound keys reaching a controller**: unchanged from today - `createInputCapture`'s `routeKey` and the Unknown Opponent/Dead Frequency controllers' direct code-to-action lookups already return `undefined`/`'unhandled'` for anything outside their tables and do nothing (no `preventDefault`, no action dispatched). Adding WASD/alias codes only grows the table; it does not change the fallback path.
- **`stepPlayerInto` called with a non-finite dt, mouse delta or look value**: delegates to the same guards `stepPlayer` already has (`clampDt` zeroes non-finite/negative dt; `applyMouseLook`'s `validDelta` ignores an oversized or non-finite axis; `wrapYaw`/`clampPitch` already sanitize non-finite angles to 0). The allocation-free path reuses these exact functions, so it inherits the same error tolerance, not a weaker one.
- **`readMouseDeltaInto` called with a `null`/`undefined` buffer**: not a supported call shape (the type is `MouseDelta`, a required object); TypeScript's static typing prevents this at compile time for all code inside this feature's own files. No runtime guard is added beyond what `consumeMouseDelta` already lacks today, keeping the two readers symmetric.
- **Static allocation scanner encountering a parse error or an unparseable file**: the test fails loudly (throws) rather than silently skipping a file, so a future file that cannot be parsed is never silently excluded from the audit; this is a deliberate fail-closed choice for a safety-relevant test.
- **Allow-list entry with an empty or missing reason**: the scanner test asserts every allow-list entry's `reason` field is a non-empty string as part of its own setup, independent of which files it scans, so an accidental empty-reason entry fails the test immediately rather than silently permitting an unexplained allocation.
- **Unknown Opponent `keyboardHeldCodes` map seeing a keyup for a code it never recorded** (for example a stale event after a focus-loss clear): `releaseKeyboard` reads `set?.delete(code)` defensively (optional chaining) and `set.size === 0` only calls `setAction(..., false)` when a set exists and is now empty or never existed for that action in a way that would double-release; this mirrors `applyKeyUp`'s existing "key not held, no-op" tolerance in `src/arcade/shared/input.ts`.
- **Dead Frequency `TuningKnob`'s new W/S branch receiving `event.shiftKey` true**: per Assumption A6/Property 6, Shift is read for A/D's branch only; the W/S branch ignores `event.shiftKey` entirely (does not even inspect it), so there is no error state to handle, only a deliberate omission documented inline.

## Testing Strategy

**Dual approach.** Unit/example tests cover specific scenarios, fixed golden text, lifecycle edge cases and structural/scope constraints (import boundaries, file-touch scope, build gates). Property-based tests cover the universal, input-varying behaviors identified in the Correctness Properties section above. Property tests are not a replacement for the existing exact-value regression suite (Scene_Budget_Suite, `hostLayout.test.ts`, golden text assertions); both run.

**Library.** `fast-check` is added as a new devDependency for the property-based tests in this feature (`src/arcade/shared/navKeys.test.ts`, `src/arcade/games/unknownOpponent/*.test.ts` additions, `src/world/logic/playerStep.test.ts` additions, `src/world/controller/usePointerLock.test.ts` additions, and the new `src/world/frameCallbackAllocation.test.ts`/`usePlayerRig` identity test). `fast-check` is not present in today's `package.json`; adding it is a `package.json` edit, which Requirement 10.5 forbids ("SHALL NOT modify... `package.json`"). **This is a scope conflict that must be resolved before implementation**: either (a) the user grants a narrow exception to Requirement 10.5 specifically for adding `fast-check` as a devDependency, or (b) every property test in this design is written as a hand-rolled deterministic-seed loop (the same `mulberry32`-style pattern already used by `interactionStability.test.ts` and `movementFeel.test.ts` in this codebase, looping at least 100 iterations per property with randomized-but-seeded inputs) instead of using a PBT library, keeping `package.json` untouched. **Recommendation:** use option (b). The codebase already has an established, dependency-free pattern for exactly this (seeded PRNG loops of >=100 iterations with `expect` assertions per iteration), it satisfies "Property Test Configuration: minimum 100 iterations" without any new dependency, and it keeps Requirement 10.5 satisfied literally rather than by exception. All property test descriptions above and the task breakdown below assume option (b): every property is implemented as a deterministic-seed loop of at least 100 iterations, tagged with a comment in the format `// Feature: arcade-input-and-frame-pacing, Property {number}: {property title}`.

**Property test inventory** (each: >=100 seeded-random iterations, tagged with its design property number):

1. Property 1 (WASD/Arrow equivalence) and Property 2 (event.key fallback, code-takes-precedence) - `src/arcade/shared/navKeys.test.ts`.
2. Property 3 (Ctrl/Alt/Meta -> none) - same file, can share the iteration loop with Property 1/2 by randomizing modifier flags too.
3. Property 4 (multi-key hold/release + single-edge) - `src/arcade/games/unknownOpponent/unknownOpponentController.test.ts` (new) or an extension of `controlInput.test.ts` for the pure merge half plus a controller-level test for the keyboard-multi-code half.
4. Property 5 (tuning step + Shift) and Property 6 (fine step ignores Shift) - `src/arcade/games/deadFrequency/deadFrequencyController.test.ts` additions (new file if one does not already exist under that exact name; otherwise extend the controller's existing key-handling tests) plus `TuningKnob`/`knobModel.test.ts` additions for the focused-knob path.
5. Property 7 (mouse decay), Property 9 (reduced motion alpha 1), Property 12 (snap), Property 13 (inspecting freeze), Property 14 (no roll) - `src/world/logic/playerStep.test.ts` additions.
6. Property 8 (0.5 s convergence) - same file, a dedicated test given its own fixed time horizon.
7. Property 10 (keyboard-only golden differential) - same file; the "frozen pre-change reference implementation" is a small local copy of the pre-change mouse-handling branch kept inline in the test file (not exported from source), used only as the comparison oracle.
8. Property 11 (keyboard survives same-frame mouse) - same file.
9. Property 15 (stepPlayerInto differential) - same file, comparing against `stepPlayer`.
10. Property 16 (buffer identity over 600 frames) - `src/world/controller/usePlayerRig.test.ts` (new, following the mocking pattern of `WorldScene.overlayMemo.test.ts`).
11. Property 17 (mouse-delta reader equivalence) - `src/world/controller/usePointerLock.test.ts` additions.
12. Property 18 (pause duration bounded by DT_MAX) and Property 19 (resume snap) - `src/world/logic/playerStep.test.ts` additions (pure, no DOM needed) plus one `WorldScene`-level integration example confirming the wiring.
13. Property 20 (no re-render from look input) - `src/world/controller/mouseLookPerf.test.ts` extension (mouse already covered; add the keyboard-look sequence).

**Unit/example tests** (non-exhaustive map to requirements, full detail in tasks.md):

- Per-game WASD/Arrow/key-case dispatch examples (Req 5.1), Escape-not-consumed examples per game (Req 2.4/3.10/4.10/5.3), blur/hidden-clears-held-state per game (Req 2.5/3.7), golden EN/ES hint text (Req 2.6-2.8, 3.11, 4.11-4.13, 5.7), `hostLayout.test.ts` extension with the longer Snake plate text (Req 2.8).
- `boundary.test.ts` continues to pass unmodified in behavior (only its glob implicitly covers the new `navKeys.ts` file); a direct import-statement assertion is added to `navKeys.test.ts` itself asserting no import from `../../world` or `../../memories` (Req 1.6, 5.5).
- A source-text scan asserting `navKeys.ts` contains no `document.`, `window.`, `localStorage`, `setTimeout`/`setInterval` tokens (Req 1.5, 5.6).
- `src/world/frameCallbackAllocation.test.ts`: the static scanner itself (Req 7.7), with fixture-based unit tests proving it flags a deliberately-introduced bad example and accepts the `applyShift`/`blendPalette` allow-list entry with its written reason (Req 7.8), plus a direct assertion that `EndingCinematic.tsx`'s `useFrame` body contains no object literal (Req 7.5) and that `TapeBeacon`/`FriendFigures`/`ArcadeToken`/`PhysicalTape` remain allocation-free per the scanner (Req 7.6).
- `Effects`/`WorldScene` mount tests locking Requirement 8.1-8.3 and 8.8 exactly as specified (mocked `@react-three/fiber`, `inputEnabled` toggled, counting Frame_Callback, asserting `frameloop` prop and no invocation without `invalidate()`), and one example confirming an open Archive Document Card does not flip `frameloop` to `demand` (Req 8.6).
- `App.tsx` `useCallback`/`memo` wiring: a handful of representative re-render examples (an unrelated UI state change leaves `WorldScene`'s props referentially stable; a world-relevant prop change, one example per prop, still re-renders and shows the new value) extending `WorldScene.overlayMemo.test.ts`'s existing harness (Req 9.2, 9.3, 9.7).
- Re-run of the full existing suite (`npm test`) and `npm run typecheck`/`npm run build` as the final gate (Req 10.7), with the existing Scene_Budget_Suite, `boundary.test.ts` and `sceneScope.test.ts` passing unmodified (Req 10.1-10.3, 10.4) confirming no regression from either feature's changes.

**Property Test Configuration.** Every property test above runs at least 100 iterations with a fixed, logged seed (so a failure is reproducible), following the existing `mulberry32`/LCG pattern already in `interactionStability.test.ts` and `mouseLookPerf.test.ts`. Each test file carries a comment immediately above the test body in the format `// Feature: arcade-input-and-frame-pacing, Property N: <title>` so the mapping from design property to test is traceable in both directions.

## Notes (follow-ups outside this feature's authorized scope)

- `src/ui/flowStrings.ts`'s `help.dead` string ("Tune with ← → or A D") and `help.shadow`/`help.snake`/`controlsHide`/`controlsLines` are not updated by this feature (A16; `src/ui/` was not authorized). Once W/A/S/D exist in Dead Frequency, this text becomes accurate for the "A D" part but still omits the new W/S fine-tune keys and the Unknown Opponent Z/X/C/1/2/3 aliases; a follow-up spec with `src/ui/` in scope should update `flowStrings.ts`'s `help`/`controlsLines` entries (EN and ES) to match.
- `src/ui/CabinetMenu.tsx` already accepts W/S and arrow keys per the requirements' own Assumption A16 note; no action needed there, but it is worth re-confirming in that follow-up spec that its key set still matches the arcade games' bindings once this feature ships.
- The `blendPalette` per-frame allocation inside `applyShift` (Requirement 7.8's allow-list entry) could be eliminated by adding a `blendPaletteInto(a, b, t, out)` sibling analogous to `stepPlayerInto`, mirroring the pattern this feature introduces for `playerStep.ts`. Deferred because it touches `src/world/logic/palette.ts`'s public shape (used by `App.tsx` via `paletteFor`) for a cost that only matters during the few-second Memory_Shift transition, not in continuous steady state.
- Snake's own `createInputCapture`-based routing does not consult `event.key` at all (see Components and Interfaces, Feature 1 Snake bullet); closing that gap would require changing `routeKey`/`createInputCapture`'s public contract, gated behind the architecture guardrail's "no changes to shared event payloads without an approved cross-team review." Left as a documented gap, not silently claimed as working.
