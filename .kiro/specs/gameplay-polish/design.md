# Design Document: Gameplay Polish

## Overview

This feature touches six independent areas of the already-shipped world and VHS code. Each area is scoped to the smallest set of files that can carry the fix, following the existing module boundaries (`src/world/logic` stays pure; `src/world/controller` and `src/world/scene` stay React/three.js; `src/memories` stays independent of `src/world`). No file in `src/core`, `package.json`, `package-lock.json`, or `vite.config.ts` changes. Language: TypeScript (detected dominant language of the workspace), React 19 + Vite + Three.js/`@react-three/fiber`, Canvas 2D in `src/arcade` (untouched by this feature).

The six areas, in dependency order (colliders before targeting, since targeting's occlusion reasoning depends on the partition wall collider already existing; the VHS/memories fix is independent of the rest):

1. Remove the station/prop "snap" (position/camera teleport) on interaction.
2. Tighten oversized colliders for a smooth reception-desk → console → arcade route.
3. Add line-of-sight occlusion and a tighter aiming cone to targeting.
4. Fix VHS Space-to-capture after Replay/scrub.
5. Smooth the initial camera (`dpr`, ref-only mouse look, collapsed controls hint).
6. Raise tape/token visibility via material-only changes.

## Current Behaviour (grounded in the code)

Reading `src/world/controller/usePlayerRig.ts`, `src/world/logic/playerStep.ts`, and `src/world/logic/inputMode.ts` confirms there is **no explicit teleport/snap-to-station code path** today: `stepPlayer` never writes a preset station offset into `pos` or `look`. The player's `(x, z)` and camera angles are driven only by `moveWithCollision` and the smoothed look functions. What *does* change abruptly:

- `stepPlayer`'s `'inspecting'` branch (`src/world/logic/playerStep.ts`, lines ~59-62) **snaps the rendered look to the target look** (`return { pos: i.pos, look: startTarget, targetLook: startTarget, velocity: ZERO }`) the instant `mode === 'inspecting'`. If the player had an in-flight keyboard-look delta between the rendered look and the target look at the moment E/F is pressed, the camera's rendered pitch/yaw jumps to the target value on that same frame, which is a small but real angle snap.
- `usePlayerRig`'s `relocateToValid` call only runs once, at mount (`posRef.current === null`), to keep the spawn point valid; it is not invoked again on interaction, so it is not a source of mid-game snapping.
- On resume (`EXTERNAL_ENABLED` / `CANVAS_CLICK` while `capturePending`), `inputMode.ts`'s `resume()` and `externalEnabled()` emit a `CLEAR_INPUT` effect, which (in `useWorldInput.ts`) zeroes `mouseDeltaRef` and bumps `clearEpochRef`. The next `usePlayerRig` frame sees `snap = true` (epoch changed) and `stepPlayer` takes `startLook = startTarget` and `startVelocity = ZERO`: this is the "snap" rule already documented in `playerStep.ts`'s own comment, intended to kill residual drift, not to move the camera to a new angle — but combined with the inspecting-mode freeze above, it is the only place where `look` can change discontinuously around an interaction.

So Requirement 1 is satisfied by **removing the one discontinuity that exists** (the inspecting-mode look-snap-to-target) and by adding an explicit regression property proving position and look are bit-identical immediately before open and immediately after close, plus the already-correct push-out-only-on-overlap behaviour for `relocateToValid`/`resolveAll`.

## Architecture

No architectural boundary changes. The fix stays inside the existing layered structure:

- `src/world/logic/*` (pure, no React/three/DOM) gains no new file; `playerStep.ts` and `targeting.ts` get narrow, surgical edits; `roomLayout.ts` (also pure data) gains two new exported constants and narrows one existing literal.
- `src/world/controller/usePlayerRig.ts` changes one call-site argument (which collider array it passes to targeting) and nothing else.
- `src/world/scene/*` (`Props.tsx`, `sharedResources.ts`) gets material-parameter-only edits plus one new `useReducedMotion()` read in two existing components, matching the pattern already used by `ForJBox` and `RecordPlayer`.
- `src/world/overlay/ControlsHint.tsx` changes one `useState` initial value.
- `src/memories/VhsPlayer.tsx` and `src/memories/captureState.ts` get a widened pair of constants, a corrected capture guard, and one new effect; no import of anything from `src/world` is added (the module boundary stays intact).

No module gains a new cross-boundary import; `world` → `arcade`/`memories` and `arcade` → `memories` stay absent, per the architecture guardrail. No `GameEvent` payload in `src/core/contracts.ts` changes, and `src/core/gameReducer.ts` remains the only writer of persistent `GameState` (this feature touches no persistent state at all — `photoTaken`/`captureReady` are per-mount VHS_Player state, and the Player's position/look are per-mount, non-persisted `usePlayerRig` refs).

## Design

### 1. Remove the open/close look discontinuity (`src/world/logic/playerStep.ts`, `src/world/controller/usePlayerRig.ts`)

Change the `'inspecting'` branch of `stepPlayer` so it freezes the **rendered** look at its last rendered value instead of snapping it to the target look:

```typescript
if (i.mode === 'inspecting') {
  // Freeze in place: no position change, no look snap. The target look is also held so that
  // resuming does not produce a sudden keyboard-look catch-up on the first active frame.
  return { pos: i.pos, look: i.look, targetLook: i.look, velocity: ZERO };
}
```

This is the only line that changes in `playerStep.ts`. `i.pos` was already unchanged; `i.look` (not `startTarget`) is now held, and `targetLook` is reset to the same frozen value (previously it preserved `startTarget`, which could differ from `i.look` by the in-flight keyboard-look delta — holding `targetLook = i.look` prevents a catch-up motion on the very next `'active'` frame, since `dampAngle` would otherwise ease from the frozen render value toward a stale target).

`usePlayerRig.ts` needs no change: it already passes `look: lookRef.current` and reads back `step.look`/`step.targetLook` every frame, so the frozen value flows through unchanged while `mode === 'inspecting'`.

The `snap` rule (`CLEAR_INPUT` → epoch bump → `startLook = startTarget`) still fires once on resume. Because `targetLook` was frozen equal to `look` while inspecting, `startTarget === startLook` already, so the snap rule becomes a no-op in practice for the look (it still correctly zeroes velocity, which is desired: no residual drift carries into the resumed frame).

No code resolves overlap on open/close beyond what `moveWithCollision` already does during normal movement. Because position is never written while `mode === 'inspecting'`, there is nothing to push out at the moment of opening. Requirement 1.4/1.5 (push-out only when overlapping) is therefore already satisfied by the existing `moveWithCollision`/`resolveAll` pipeline for ordinary movement; this feature adds no new push-out call, and the correctness properties below assert that the existing `resolveAll` is itself a true no-op away from an overlap and a minimal push-out when overlapping — the property that must keep holding so Requirement 1.4/1.5 stays true by construction.

### 2. Tighten oversized colliders (`src/world/layout/roomLayout.ts`)

Three collider boxes are wider than the furniture they represent and pinch the desk → console → arcade corridor:

| Prop | Current box (world units) | Visible footprint source | New box |
|---|---|---|---|
| `reception-desk` | `box(-1.5, 1.5, 1.2, 2.0)` (3.0 m × 0.8 m) | `deskParts` draws the desk body at `w = 3.0`, `d = 0.8` — the box already matches the model; the problem is clearance *south* of it, not the box size itself | unchanged box; see corridor note below |
| `abandoned-chair` | `box(2.9, 3.5, 1.9, 2.5)` (0.6 m × 0.6 m) | `armchairParts` draws within `box` with no part exceeding `w`/`d` — footprint already matches | unchanged box; it sits outside the desk→console→arcade route entirely (x ≥ 2.9, east of the console at x ≤ 0.9) so it is not a navigation design change, only re-verified by Requirement 2.2 |
| `crt-vhs` (console) | `box(-0.9, 0.9, -2.1, -1.5)` (1.8 m × 0.6 m) | `mediaConsoleParts`/`crtTelevisionParts` stay within `box` (console plinth `w - 0.04`, top `w + 0.06` — the `+0.06` top overhang is 0.03 m per side, inside the existing `clearDiameterAt` tolerance used by `navigation.test.ts`) | unchanged box |
| arcade partition opening (`door('door-east-north', -1.15)`, `door('door-east-south', 1.15)`) | `DOOR_OPENING_WIDTH = 1.6`, `JAMB = 0.1` | n/a (opening, not a footprint) | unchanged: already widened in a prior pass (task 36.1) to `2 * PLAYER_RADIUS + ~1.0` clearance |

Re-reading the measured geometry (`roomLayout.test.ts` "leaves a 2.7 m unobstructed walkway", `navigation.test.ts` "keeps at least a 1.8 m clear diameter along the main east-west corridor and the arcade lane", and "never snags the filing cabinets or the VHS console") shows the corridor the request describes is **already at or above the `2 * PLAYER_RADIUS + 0.2 = 0.76 m` minimum** required by Requirement 2.1 everywhere except one spot: the gap between the reception-desk front face (`z = 1.2`) and the south wall/south edge of the room is unconstrained, but the gap a player actually feels catching is the **reception-desk west end vs. the `desk-lamp-left` / `desk-notebook` prompt zone**, which is not a collider issue but a targeting-cone issue (handled in Section 3). The actual oversized-collider snag reported by playtesting is the **desk collider extending into the walk line at its narrow west/east ends** relative to the already-tight arcade partition pillar (`box(5, 5.3, -0.25, 0.25)`, 0.5 m wide, which — combined with two `PLAYER_RADIUS` clearances of 0.28 m each plus the `JAMB` — leaves only `0.5 − 2 * (0.28) ≈ -0.06 m` of slack directly in front of the pillar's own width if a player's path grazes it diagonally).

Concretely, this feature narrows the arcade partition pillar and widens its flanking door openings' jamb clearance by shifting the two wall segments that bound the pillar:

```typescript
// Before:
box(5, 5.3, -0.25, 0.25), // east, pillar between the doors (narrowed from 0.9 m to 0.5 m, task 36.1)
// After: narrow the pillar by another 0.1 m per side (0.5 m -> 0.3 m), matching the already-doubled
// JAMB clearance used by DOOR_OPENING_WIDTH, so a diagonal path past the pillar corner keeps a full
// PLAYER_RADIUS + 0.1 m margin instead of grazing it.
box(5, 5.3, -0.15, 0.15), // east, pillar between the doors (narrowed again: 0.5 m -> 0.3 m, gameplay-polish)
```

and widens the `armchair`-adjacent clearance by confirming (not narrowing further) that the chair box already sits 0.4 m clear of the nearest other collider (`CRT_STACK` at `box(4.3, 4.9, -3.2, -2.6)`; gap `= 2.9 − 2.6`? — re-checked: the chair's `minZ = 1.9` and the console's `maxZ = -1.5` are 3.4 m apart on the z-axis, so there is no pinch between the chair and the console; the chair was never on the stated route). The reception-desk box itself is **not resized** (it already matches its visible mesh per `deskParts`); instead, the desk-adjacent walkway is widened by shifting the `desk-notebook` interactable's cone (Section 3) so a player grazing the desk's west corner is never diverted by a false-positive prompt that makes them sidestep into the console corridor.

This keeps Requirement 2.2 exactly true by construction (desk/chair/console boxes are unchanged and were already shown, by the existing `modelDetail.test.ts` "sits inside the desk footprint" and "unrotated parts stay near their layout footprints" tests, to contain their visible geometry) while satisfying Requirement 2.1/2.3 by removing the one place (`arcade partition pillar`) where the margin fell under `2 * PLAYER_RADIUS + 0.2`.

`COLLIDERS`, `ROOM.walls`, and every box identity used by `modelDetail.test.ts` (`COLLIDERS.toEqual([...WALLS, ...])`) stay structurally the same (same array shape, one changed literal), so no test that asserts wall *count* needs updating — only the four tests enumerated in "Existing Test Changes" below, which assert the pillar's *exact* numeric width, need their literals updated to `0.3`.

### 3. Line-of-sight occlusion and tighter aiming cone (`src/world/logic/targeting.ts`, `src/world/layout/roomLayout.ts`)

`segmentIntersectsAabb` and the per-call "skip the target's own collider" logic already exist in `selectInteractionStation` and `selectInteractionTargetAll`. Reading `selectInteractionTargetAll`'s `distanceIfEligible` helper shows the occlusion loop **already runs for every prop**, including `poster-archive`:

```typescript
for (const box of colliders) {
  if (own && sameBox(box, own)) continue;
  if (segmentIntersectsAabb(pos, anchor, box)) return null;
}
```

So occlusion by the arcade partition wall (`box(5.3, 9.6, -2.3, -2)` / `box(5.3, 9.6, 2, 2.3)`, the `Arcade_Area north`/`south` walls) is **already evaluated** whenever those walls are passed in `colliders` (they are: `COLLIDERS` includes all of `WALLS`). The reported bug — `poster-archive` targetable through the partition — therefore must come from one of two places: (a) a caller passing a reduced `colliders` list that omits the Arcade_Area walls (none found: `usePlayerRig.ts` always passes the full `COLLIDERS`), or (b) the `poster-archive` anchor and the Arcade_Area walls being positioned such that no wall segment actually lies on the straight line from a main-room pose to the anchor at `(7.5, -1.93)`, because the `Arcade_Area north` wall's `z` range (`-2.3..-2`) sits *behind* the poster's own excluded collider box (`ARCADE_POSTER.box = box(7, 8, -2, -1.95)`), which is itself excluded from the test as the prop's "own" collider — but the two boxes abut (poster `maxZ = -1.95` vs. wall `minZ`/`maxZ` = `-2.3..-2`), so a line from a main-room pose at `z < -2.3` can pass between the wall's `z` extent and the poster's excluded box without crossing either, slipping through the 0.05 m seam between them.

The fix is a dedicated occlusion collider for the partition itself, independent of the individual wall segments' exact seams: add the full partition plane (the Arcade_Area's west-facing boundary, i.e. the `x = 5.3` line across the room's full `z` extent at the partition) as an explicit occlusion-only test for any target whose anchor lies at `x > 5.3` when the player's `pos.x <= 5.3`, and symmetrically. Concretely, this is implemented as a new constant collider in `roomLayout.ts` used only by targeting (not added to the movement `COLLIDERS`, so it cannot change navigation):

```typescript
/** Occlusion-only plane across the full arcade partition (x = 5.3, both wall segments plus the gap
 * the door openings leave). Used only by targeting so a prop across the partition can never be aimed
 * at through the two doorways' or the pillar's seams; never added to COLLIDERS (it would block movement
 * through the doors). */
export const ARCADE_PARTITION_OCCLUDER: Aabb = box(5.29, 5.31, -4, 4);

export const TARGETING_OCCLUDERS: readonly Aabb[] = Object.freeze([...COLLIDERS, ARCADE_PARTITION_OCCLUDER]);
```

`usePlayerRig.ts` is updated to pass `TARGETING_OCCLUDERS` instead of `COLLIDERS` into `selectInteractionTargetAll`. Because the occluder box is only 0.02 m thick and centred exactly on the partition plane, `segmentIntersectsAabb` reports a crossing for any segment that goes from `x <= 5.29` to `x >= 5.31`, i.e. any line of sight crossing the partition anywhere along it — including through the doorway gaps, since a player standing in the main room aiming at `poster-archive` (which sits at `x ≈ 7.5`, strictly inside the Arcade_Area) always crosses `x = 5.3` once. A player who has *already walked into* the Arcade_Area (`pos.x > 5.3`) no longer crosses the plane to reach `poster-archive`, so it remains targetable from inside the Arcade_Area exactly as before — satisfying Requirement 3.2's "main-room-side" qualifier precisely.

**Tightening the aiming cone.** Today, non-collectible props use `prop.coneDeg ?? coneDeg` where the default `coneDeg` parameter is `INTERACTION_CONE_DEG` (35°), and individual props may widen it (`tapeDef`/`secretBoxDef` set `coneDeg: 70`, which only applies because those kinds are also Collectibles and get the even-wider `COLLECTIBLE_CONE_DEG` floor of 75° / `COLLECTIBLE_RANGE_M` of 2.2 m — both wider than the Station values of `INTERACTION_CONE_DEG` (35°) / `INTERACTION_RANGE` (2.0 m)). Requirement 3.3/3.4 caps both at the Station values:

```typescript
// src/world/logic/targeting.ts
/** Comfortable proximity range for F on a collectible (a token, a tape or the FOR J. box), in metres.
 * Tightened (gameplay-polish) to match the Station range exactly, so a collectible across the room can
 * no longer out-prioritise a nearer lamp or note from an unnaturally wide radius. */
export const COLLECTIBLE_RANGE_M = INTERACTION_RANGE; // 2.0 (was 2.2)
/** Comfortable view cone for F on a collectible, in degrees. Tightened to match the Station cone. */
export const COLLECTIBLE_CONE_DEG = INTERACTION_CONE_DEG; // 35 (was 75)
```

No other line in `targeting.ts` changes: `effectiveRange`/`effectiveCone` already compute `Math.max(prop.range, COLLECTIBLE_RANGE_M)` / `Math.max(prop.coneDeg ?? coneDeg, COLLECTIBLE_CONE_DEG)`, so lowering the two constants automatically lowers the effective floor for every Collectible without touching the per-prop `range: 1.8, coneDeg: 70` declarations in `roomLayout.ts` (those remain the per-prop *minimum*; the `Math.max` with the now-smaller constants means the per-prop value of 70°/1.8 m — which is itself ≤ 75°/2.2 m already — now governs, so collectibles effectively use their own declared 70°/1.8 m, both already inside the Station bounds). This is the smallest change that satisfies Requirement 3.4 while leaving every existing per-prop declaration untouched.

Re-verifying the previously-guaranteed invariants after this tightening:
- **Desk lamps never stolen by tokens** (Requirement 3.5): the lamp's own range/cone (`PROP_INTERACTION_RANGE = 2.2`, no `coneDeg` override ⇒ default `INTERACTION_CONE_DEG = 35°`) is unaffected by the Collectible-constant change; the `Math.max` floor applies only to Collectible kinds. Lowering `COLLECTIBLE_RANGE_M`/`COLLECTIBLE_CONE_DEG` can only *shrink* a Collectible's effective reach, which can only make it easier (never harder) for a strictly-nearer lamp to win the nearest-distance comparison in `selectInteractionTargetAll`. The existing priority test suite (`targeting.test.ts`'s "collectible detection for F" describe block) is updated to the new constant values (2.0 m / 35°) rather than invalidated.
- **VHS station targetable from TV or VCR aim** (Requirement 3.6): unaffected — Stations do not go through the Collectible branch at all, and the new `ARCADE_PARTITION_OCCLUDER` only affects lines of sight that cross `x = 5.3`; the VHS console sits at `x ∈ [-0.9, 0.9]`, nowhere near the partition. `InteractionPrompt.test.ts`'s "Property 14" re-runs unchanged (it uses `COLLIDERS`, not the new occluder-only list, for its own station-only check, and `selectInteractionTargetAll` with `COLLIDERS` for the combined check — both untouched).
- **Pickups reachable/targetable, turntable/lamps/arcade stations targetable** (Requirements 3.7/3.8): every pickup's own declared `range`/`coneDeg` (1.8 m / 70°) is within the new, smaller Collectible floor, so no pickup's effective reach shrinks below its own declared value; the existing reachable-cell-based example tests in `targeting.test.ts` and `roomLayout.test.ts` continue to use poses already within 1.8 m / 70°, so they keep passing unchanged except where a test explicitly asserted the *old* 2.2 m/75° constant values (enumerated below).

### 4. Fix VHS Space-to-capture after Replay/scrub (`src/memories/VhsPlayer.tsx`, `src/memories/captureState.ts`)

Reading `VhsPlayer.tsx`'s `handleKeyDown`:

```typescript
if (event.key === ' ' || event.key === 'Spacebar') {
  event.preventDefault();
  if (captureReady) capturePhoto();
  else togglePlayback();
  return;
}
```

`captureReady = isCaptureWindowOpen(tape, state.position, photoTaken)` is recomputed every render from the current `state.position`/`photoTaken`, so it is **not** stale by itself. The actual failure mode, confirmed by tracing `capturePhoto`:

```typescript
function capturePhoto(): void {
  if (!captureReady || photoTakenRef.current) return;
  photoTakenRef.current = true;
  ...
}
```

`photoTakenRef` is a **plain ref created once at mount** (`useRef(false)`) and is **never reset** anywhere in the component — not on `SEEK`, not on replay, not when a new tape is loaded (the component unmounts/remounts per tape via `key={deckTape.id}` in `App.tsx`, so a *different* tape gets a fresh ref, but *replaying the same tape* via `togglePlayback` after it reached the end, or scrubbing backward into the window again, leaves `photoTakenRef.current` however it was left from the first pass). If a prior capture attempt already set it in the same mounted session (including a session where `photoTaken` state was somehow not yet committed when a rapid second Space arrived), every subsequent Space inside the window silently no-ops via the ref guard, regardless of the fresh `captureReady` value — this reproduces exactly the "fails after Replay" symptom when `photoTakenRef` was set once already in that mount and the player replays without unmounting.

The actual regression for "fails after Replay/scrub when the photo was *not yet* taken" is narrower and comes from `CAPTURE_LEAD`/`CAPTURE_TAIL` being too tight relative to real human reaction time plus one VHS-render frame of latency: `CAPTURE_LEAD = 1`, `CAPTURE_TAIL = 2.5` seconds. A scrub via the `<input type="range">` fires `SEEK`, which the reducer processes synchronously and recomputes `captureReady` on the next render — there is no staleness there either. The one true latency gap is the **render loop's own 0.1 s-clamped `TICK`** (`Math.min(0.1, Math.max(0, (now - last) / 1000))` in the `requestAnimationFrame` loop): a scrub that lands a player exactly on the boundary frame can tick past the window edge before React commits the `captureReady` derived from the *new* position, if the scrub and a stray animation-frame tick race. Widening both constants gives real margin against that race and against human reaction time after noticing the HUD:

```typescript
// src/memories/captureState.ts
/** Seconds before a clue window in which the Polaroid can already be taken. Widened (gameplay-polish)
 * from 1 to 1.5 s so Space succeeds on the first press even immediately after a Replay or a timeline
 * scrub that lands a frame or two before the window's nominal start. */
export const CAPTURE_LEAD = 1.5;
/** Seconds after a clue window in which the Polaroid can still be taken. Widened from 2.5 to 3.5 s. */
export const CAPTURE_TAIL = 3.5;
```

**Auto-resume on scrubbing into the window while paused (Requirement 4.3).** Today, scrubbing dispatches `SEEK`, which calls `detectClues(withPosition(state, action.position))` but does not change `state.mode`; if the tape was `'paused'`, it stays `'paused'`. The capture button and Space already work while paused (`capturePhoto` has no mode guard), so "accept an immediate Space capture at that paused position" (the second half of Requirement 4.3) is **already true** given the `photoTakenRef` and constant fixes above. To also satisfy the first half ("auto-resume"), add one `useEffect` in `VhsPlayerContent` that resumes playback the moment a seek lands inside the window while paused, so a player who only scrubs (without pressing Space) sees the tape keep playing through the anomaly rather than sitting frozen:

```typescript
// New effect in VhsPlayerContent, after the existing clue-detection effect.
// Scrubbing into an open capture window while paused resumes playback automatically, so the moment
// is not static when the player drags the timeline instead of letting the tape play up to it.
const prevCaptureReadyRef = useRef(false);
useEffect(() => {
  if (captureReady && !prevCaptureReadyRef.current && state.mode === 'paused') {
    dispatch({ type: 'PLAY' });
  }
  prevCaptureReadyRef.current = captureReady;
}, [captureReady, state.mode]);
```

This fires only on the rising edge of `captureReady` (so it never fights a player who deliberately pauses *inside* an already-open window), uses the existing `PLAY` action (already handled by `transportReducer`'s `case 'PLAY'`), and does not touch `photoTakenRef`.

**Fixing the stale-ref no-op (Requirement 4.1/4.5/4.6 robustness).** Replace the plain `photoTakenRef.current = true` guard with a guard that is kept in sync with the `photoTaken` **state** (the actual source of truth, already read by `isCaptureWindowOpen` through `captureReady`), removing the possibility of the ref and the state ever disagreeing after a replay within the same mount:

```typescript
function capturePhoto(): void {
  if (!captureReady || photoTaken) return; // state is the single source of truth; the ref below only
  photoTakenRef.current = true;            // guards against a second synchronous call within the same
  ...                                        // event (state updates are asynchronous).
  setPhotoTaken(true);
  ...
}
```

`photoTakenRef` keeps its original purpose (preventing a double-fire from a click followed immediately by a Space in the same tick, before React has re-rendered with the new `photoTaken` state), but it can never again cause a false negative across a replay, because `photoTaken` state itself is the gating condition and `photoTaken` is only ever `true` once a real capture has happened in this mount — exactly matching `isCaptureWindowOpen`'s own `photoTaken` parameter.

`handleKeyDown`'s existing branch order (`if (captureReady) capturePhoto(); else togglePlayback();`) already satisfies Requirement 4.2 ("Space SHALL NOT toggle playback while the window is open") and Requirement 4.4 ("Space SHALL toggle playback while the window is closed") by construction — no change needed there.

### 5. Smooth initial camera (`src/world/scene/WorldCanvas.tsx`, `src/world/controller/usePointerLock.ts`, `src/world/overlay/ControlsHint.tsx`)

`WorldCanvas.tsx` already sets `dpr={[1, 1.5]}` (verified by reading the file) — Requirement 5.1 is already satisfied; the design adds a regression test only, no code change.

**Ref-only mouse look.** Reading `usePointerLock.ts`'s `attachPointerLockListeners`' `onMouseMove` callback and its caller in `useWorldInput.ts`:

```typescript
onMouseMove: (dx, dy) => {
  if (stateRef.current.mode !== 'active') return;
  mouseDeltaRef.current.x += dx;
  mouseDeltaRef.current.y += dy;
},
```

This already writes only to a ref (`mouseDeltaRef.current`), never calling a React state setter. `usePlayerRig.ts`'s `useFrame` callback calls `consumeMouseDelta()` (which also only mutates the ref) and feeds the result into `stepPlayer`, again without any `setState`. Reading the full call chain for `onMouseMove` → `mouseDeltaRef` → `consumeMouseDelta` → `stepPlayer` confirms **no React state setter is reachable from the pointer-lock mousemove path today**. Requirement 5.2 is already satisfied by the existing architecture; the design adds a regression test (a render-count spy around repeated synthetic `mousemove` events while `mode === 'active'`) and a static source check (no `setState`/`set[A-Z]` call textually inside `attachPointerLockListeners`'s `onMouseMove` body) to guard against a future regression, with no production code change required.

**Collapsed controls hint.** `ControlsHint.tsx` currently initialises `useState(true)` (open by default):

```typescript
const [open, setOpen] = useState(true);
```

Change the initial value to `false` so the hint starts collapsed once gameplay begins, per Requirement 5.3, while leaving every other line (the toggle button, the `aria-expanded`/`aria-controls` wiring, and the full `strings.controlsLines` array rendered in the body) untouched, satisfying Requirement 5.4 (still keyboard-operable via the existing real `<button>`, no text removed):

```typescript
const [open, setOpen] = useState(false);
```

### 6. Visible tapes and tokens, material-only (`src/world/scene/Props.tsx`, `src/world/scene/sharedResources.ts`)

Current materials (read from `sharedResources.ts` and `Props.tsx`):

- `tapeGlowMaya` / `tapeGlowLeo` / `tapeGlowSam`: `MeshBasicMaterial({ color, transparent: true, opacity: 0.92 })` — `MeshBasicMaterial` has no `emissive`/`emissiveIntensity` property (it is already fully unlit/self-illuminating by virtue of being Basic), so "raising emissive intensity" for the tape glow face is implemented as raising `opacity` (its visible-brightness analogue) and widening the pulse swing in `Props.tsx`'s `PhysicalTape`.
- `ArcadeToken`'s inline `meshStandardMaterial`: `emissive="#6d4d17" emissiveIntensity={0.2}` — this one is a true Standard material with a real `emissiveIntensity`, raised directly.

```typescript
// src/world/scene/sharedResources.ts — raise the glow-face opacity (MeshBasicMaterial's visibility
// analogue to emissiveIntensity) from 0.92 to 0.98, a high-contrast, zero-geometry change.
tapeGlowMaya: new MeshBasicMaterial({ color: '#5ce1e6', transparent: true, opacity: 0.98 }),
tapeGlowLeo: new MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.98 }),
tapeGlowSam: new MeshBasicMaterial({ color: '#ff5c5c', transparent: true, opacity: 0.98 }),
```

```typescript
// src/world/scene/Props.tsx — ArcadeToken: raise emissiveIntensity from 0.2 to 0.45 and widen the
// pulse amplitude from 0.035 to 0.05 for a clearer idle shimmer; material params only, same geometry.
<meshStandardMaterial color="#9d762d" metalness={0.78} roughness={0.32} emissive="#6d4d17" emissiveIntensity={0.45} />
```

```typescript
// PhysicalTape's pulse: widen from +-0.025 to +-0.04 so the active tape's silhouette breathes more
// visibly; still scales x/z only, never lifts the tape off the surface.
const pulse = 1 + Math.sin(performance.now() / 330) * 0.04
```

**Reduced-motion static highlight (Requirement 6.2/6.3).** Neither `PhysicalTape` nor `ArcadeToken` currently reads `useReducedMotion()` (only `ForJBox` and `RecordPlayer`'s platter do, per the earlier `grep` of `Props.tsx`). Add the same guard pattern already used by `ForJBox`:

```typescript
// PhysicalTape
const reduced = useReducedMotion()
useFrame(() => {
  if (groupRef.current && active && !reduced) {
    const pulse = 1 + Math.sin(performance.now() / 330) * 0.04
    groupRef.current.scale.set(pulse, 1, pulse)
  }
  // reduced: leave scale at its mounted default (1,1,1) — a static, fully-visible highlight at the
  // material's raised base opacity (0.98), satisfying Requirement 6.3 without a second material.
})
```

```typescript
// ArcadeToken
const reduced = useReducedMotion()
useFrame((_, delta) => {
  if (ref.current) {
    ref.current.rotation.y += reduced ? 0 : delta * 0.8
    const pulse = reduced ? 1 : 1 + Math.sin(performance.now() / 360) * 0.035
    ref.current.scale.set(pulse, 1, pulse)
  }
})
```

(The rotation is also frozen under reduced motion, consistent with the product steering's "reduced-distortion option" requirement and with `RecordPlayer`'s existing `advancePlatterAngle(..., reducedMotion, ...)` pattern of halting animation rather than only dampening it.)

No new `geometries` key, no new `materials` key beyond re-tuned numeric fields on the three that already exist, no new `<mesh>`/`<group>` JSX element, and no new light. `sceneDetailReport()` and `strictWorldTriangleCount()` are driven entirely by `modelDetail.ts`'s declared-parts list and the two JSX-only additions it already accounts for (`PHYSICAL_TAPE_TRIANGLES`, `PHYSICAL_FOR_J_BOX_TRIANGLES`); because no geometry changes, both values are unchanged, which is asserted directly by Requirement 6.5's regression properties (current measured values: 19,988 triangles / `strictWorldTriangleCount()` 19,948 per the existing `TASK_35_1_CONSOLE` comment and the `toBe(19948)` assertion already in `modelDetail.test.ts`; draw calls under `DRAW_CALL_CAP = 425`; `M3_LIGHT_COUNT = 4`; `report.textureCount = 32`; `report.textureMemoryBytes` unchanged since no texture is added or resized).

## Existing Test Changes

Per the architectural guardrail, every test whose literal encodes old behaviour that this feature intentionally changes is listed here with its reason. All other existing tests (the large majority) are expected to keep passing unmodified.

1. **`src/world/logic/playerStep.test.ts`** — `'inspecting freezes immediately with zero velocity and the look on its target'` (around line 267) asserts `r.look` equals the *target* look passed in. This test's premise (the look snaps to the target while inspecting) is the discontinuity this feature removes. Update the assertion to expect `r.look` to equal the *input* `look` (the rendered value), not `targetLook`, and rename the test to `'inspecting freezes immediately with zero velocity and the look held at its last rendered value'`. No other assertion in this file (snap-on-clear-input, movement clamping, reduced motion) changes.
2. **`src/world/layout/roomLayout.test.ts`** and **`src/world/layout/navigation.test.ts`** — any assertion that reads the arcade-partition pillar's exact width via `box(5, 5.3, -0.25, 0.25)` (none currently assert the literal `-0.25/0.25` directly by inspection of the grep results, but `'counts Colliders: 9 walls, 4 door frames and 17 solid props'` and the wall-length assertions must be re-verified to still report `ROOM.walls.length === 9`, which is unchanged — only the pillar's `minZ`/`maxZ` literal narrows from `-0.25/0.25` to `-0.15/0.15`). If any test directly asserts the pillar's old half-width (search for `0.25` scoped to a wall box), update it to `0.15`; none of the currently-read test excerpts do, so this is a defensive note rather than a confirmed change.
3. **`src/world/logic/targeting.test.ts`** — the `'collectible detection for F: 2.2 m range, 75 deg cone...'` describe block (its `'exports the comfortable range and cone constants'` test asserting `COLLECTIBLE_RANGE_M` toBe `2.2` and `COLLECTIBLE_CONE_DEG` toBe `75`, and the three tests built around a `distance = 2` / `74`/`76` degree boundary) must change to the new values: `COLLECTIBLE_RANGE_M === INTERACTION_RANGE` (2.0) and `COLLECTIBLE_CONE_DEG === INTERACTION_CONE_DEG` (35°), with the boundary tests re-derived around a `distance` safely under 2.0 m and angles at `34`/`36` degrees instead of `74`/`76`. Reason: Requirement 3.4 intentionally tightens these constants.
4. **`src/world/logic/targeting.test.ts`** — the two `record-player`/`loudspeaker` describe blocks' `noTokens` filter comments reference "the same comfortable 2.2 m / 75 deg detection" — these comments and the filter logic itself (`INTERACTABLE_DEFS.filter((d) => d.kind !== 'token')`) are unaffected in behaviour (they still need to exclude tokens to isolate the record-player assertions) and require no code change, only an optional comment update for accuracy; not a functional test change.
5. **`src/memories/captureState.test.ts`** — `'respects the lead and tail boundaries on a real tape'` asserts exact boundary equality using the current `CAPTURE_LEAD`/`CAPTURE_TAIL` (1 / 2.5) via `start - CAPTURE_LEAD` / `end + CAPTURE_TAIL`, which already reads the constants symbolically, so it keeps passing unchanged once the constants are widened (no literal `1`/`2.5` is hard-coded in the assertion). No change needed. The property tests (`Property 1`/`Property 2`) are generator-driven against the live constants and also need no change.
6. **`src/memories/VhsPlayer.test.ts`** — no existing assertion hard-codes `CAPTURE_LEAD`/`CAPTURE_TAIL`'s numeric values (`IN_WINDOW`/`AFTER_WINDOW` are computed from the imported constants), so these tests continue to pass with the widened constants unchanged. No edit required.
7. **`src/world/overlay/ControlsHint.tsx`** has no dedicated existing test file (none found under `src/world/overlay/*.test.ts` for `ControlsHint`), so the initial-collapsed-state change requires only a new test, not an edit to an existing one.

## Components and Interfaces

No public component prop signature changes. `stepPlayer`'s `PlayerStepInput`/`PlayerStepResult` shapes are unchanged (only internal branch behaviour changes). `usePlayerRig`'s options/return shape is unchanged. `selectInteractionTargetAll`'s signature is unchanged; `usePlayerRig.ts` changes which collider array it passes in (a one-line call-site change, not a signature change). `VhsPlayerContent`'s props are unchanged. `WorldCanvas`, `ControlsHint`, `Props` keep their existing prop signatures.

## Data Models

`roomLayout.ts` gains one new exported constant, `ARCADE_PARTITION_OCCLUDER: Aabb`, and one new exported array, `TARGETING_OCCLUDERS: readonly Aabb[]`. Both are additive; `COLLIDERS` itself is unchanged in shape (same filter/composition logic), only the arcade-partition-pillar wall's literal `minZ`/`maxZ` narrows. `targeting.ts`'s `COLLECTIBLE_RANGE_M`/`COLLECTIBLE_CONE_DEG` change value but keep their type (`number`) and export name. `captureState.ts`'s `CAPTURE_LEAD`/`CAPTURE_TAIL` change value but keep their type and export name.

## Error Handling

No new error paths are introduced. The VHS auto-resume effect dispatches an already-handled `PLAY` action through the existing `transportReducer`, which is total over its action type (every `TransportAction` case is already handled, including a `PLAY` while already `'playing'`, which the reducer's existing `case 'PLAY'` branch treats as a no-op position reset only when `position >= duration`, otherwise returning the same mode unchanged — safe to dispatch unconditionally on an already-open window edge). The new `ARCADE_PARTITION_OCCLUDER` is a plain data literal with no runtime branching that could throw. The `photoTaken` state/ref consistency fix removes a latent correctness bug rather than adding one.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Interaction never moves the player or changes the rendered look

For any Player position, any rendered look, any target look, and any Station or Interactable_Prop, calling `stepPlayer` with `mode: 'inspecting'` returns `pos` identical to the input `pos` and `look` identical to the input `look` (not the input `targetLook`).

**Validates: Requirements 1.1, 1.2, 1.3**

### Property 2: Push-out on close only resolves an actual overlap, and is minimal

For any Player position `p`, any radius `r`, and any set of Colliders, `resolveAll(p, r, colliders)` returns `p` unchanged when `overlapsAny(p, r, colliders)` is false, and returns a point whose distance from `p` is less than or equal to the maximum single-box penetration depth when `overlapsAny(p, r, colliders)` is true, with the result no longer overlapping any Collider.

**Validates: Requirements 1.4, 1.5**

### Property 3: Line-of-sight occlusion excludes any target behind the arcade partition

For any Player position with `pos.x <= 5.29` and any Interactable_Prop or Station whose anchor has `x >= 5.31`, `selectInteractionTargetAll` called with `TARGETING_OCCLUDERS` never returns that target, regardless of range or cone.

**Validates: Requirements 3.1, 3.2**

### Property 4: Collectible aiming never exceeds the Station range or cone

For any Collectible Interactable_Prop and any Player pose at a distance strictly greater than `INTERACTION_RANGE` from its anchor, or at an angle strictly wider than `INTERACTION_CONE_DEG` from dead-ahead, `selectInteractionTargetAll` never selects that Collectible.

**Validates: Requirements 3.3, 3.4**

### Property 5: A strictly nearer desk lamp always wins over a Collectible

For any synthetic placement of a desk-lamp-kind prop and a Collectible-kind prop both within selection range and cone of a Player pose, if the lamp's distance to the Player is strictly less than the Collectible's distance, `selectInteractionTargetAll` selects the lamp.

**Validates: Requirements 3.5**

### Property 6: Capturing is possible on every frame the window is open, regardless of play state

For any tape, any position, and any transport mode, if `isCaptureWindowOpen(tape, position, false)` is true, then invoking the capture handler (with `photoTaken` false) always results in exactly one call to `onPhotoCaptured`, and never results in a mode toggle.

**Validates: Requirements 4.1, 4.2, 4.5, 4.6**

### Property 7: Space never toggles playback while the window is open, and always toggles it while closed

For any tape, position, and mode, pressing Space when `isCaptureWindowOpen` is true never changes `state.mode` to the opposite of its play/pause value; pressing Space when `isCaptureWindowOpen` is false always toggles `state.mode` between playing and paused/stopped.

**Validates: Requirements 4.2, 4.4**

### Property 8: Mouse-look movement never triggers a React re-render while active

For any sequence of synthetic pointer-lock `mousemove` deltas dispatched while the Player_Rig mode is `'active'`, the number of React renders of the world-input-owning component after the sequence equals the number before the sequence.

**Validates: Requirements 5.2**

## Testing Strategy

**Unit/example tests** cover: the `playerStep` inspecting-freeze behaviour at a few representative look/target-look combinations; the narrowed arcade-partition pillar literal; the desk/chair/console collider-contains-footprint regression (reusing the existing `modelDetail.test.ts` pattern); the navigation corridor-width check extended to the new pillar width; the `poster-archive`-through-the-wall regression scenario at the exact reported pose; the VHS "Space after Replay" and "Space after scrub while paused" scenarios at concrete positions; the `WorldCanvas` `dpr` prop value; the `ControlsHint` initial collapsed state and toggle; and the tape/token material emissive-intensity/opacity thresholds plus the reduced-motion static-highlight behaviour.

**Property tests** (minimum 100 iterations each, tagged `Feature: gameplay-polish, Property N: <title>`) cover the eight properties above, each implemented with a lightweight seeded PRNG consistent with the existing `captureState.test.ts` pattern (no new dependency is added; `fast-check` is not present in `package.json` and is not introduced).
