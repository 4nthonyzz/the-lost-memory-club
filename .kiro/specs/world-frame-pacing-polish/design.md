# Design Document

## Overview

Three small changes inside `src/world/`, applied in order:

1. Move the DPR cap into a named constant used by `WorldCanvas` (pure refactor, same values) and test it.
2. Clamp the delta fed to the look smoothing alpha to `LOOK_DT_MAX = 0.05`, leaving every other use of the frame time on `DT_MAX = 0.1`.
3. Audit the `useFrame` callbacks for per-frame React state updates and redundant writes, and guard only the writes that are provably identical.

No file outside `src/world/` and this spec folder changes. `src/core/contracts.ts`, `src/arcade/`, `src/memories/`, `src/ui/`, `vite.config.ts`, `package.json` and `package-lock.json` are untouched. The implementation language is TypeScript (detected from the workspace).

## Architecture

```mermaid
flowchart LR
  F[useFrame dt] --> R[usePlayerRig]
  R --> P[stepPlayerInto]
  P -->|clampDt dt, max 0.1| W[walking, collision, move alpha, keyboard look step]
  P -->|clampLookDt dt, max 0.05| L[look alpha for mouse and keyboard damping]
  C[renderSettings.ts MAX_DEVICE_PIXEL_RATIO] --> WC[WorldCanvas dpr]
```

`stepPlayerInto` stays pure. `smoothingAlpha` is unchanged: it still applies `clampDt` internally, so the caller passes `clampLookDt(dt)` and the effective limit is the smaller of the two.

## Components and Interfaces

### Task 1: render settings

New file `src/world/scene/renderSettings.ts`:

```ts
/**
 * Upper bound of the device pixel ratio the WorldCanvas renders at. R3F clamps the browser's
 * devicePixelRatio into [1, MAX_DEVICE_PIXEL_RATIO]. 1.5 keeps a 2x or 3x display from shading
 * 4x to 9x the pixels of a 1x display. Value unchanged from the previous inline literal.
 */
export const MAX_DEVICE_PIXEL_RATIO = 1.5
/** The dpr range handed to the R3F Canvas. */
export const WORLD_DPR_RANGE: [number, number] = [1, MAX_DEVICE_PIXEL_RATIO]
```

`WorldCanvas.tsx` replaces `dpr={[1, 1.5]}` with `dpr={WORLD_DPR_RANGE}`. `shadows={false}` and `gl={{ antialias: true, powerPreference: 'high-performance' }}` stay. R3F reads the array and does not mutate it; the constant is module level so no new array is created per render.

Test `src/world/scene/renderSettings.test.ts`:
- `MAX_DEVICE_PIXEL_RATIO` is 1.5 and `WORLD_DPR_RANGE` equals `[1, 1.5]`.
- Source scan of every `.tsx` file under `src/world/` (excluding tests): exactly one `<Canvas` element, in `WorldCanvas.tsx`, whose `dpr` prop is `{WORLD_DPR_RANGE}`, and `shadows={false}` is present. The existing `controller/mouseLookPerf.test.ts` keeps asserting the rendered `[1, 1.5]`.

### Task 2: look delta clamp

`src/world/logic/constants.ts` gains:

```ts
/**
 * Largest frame time (s) fed to the CAMERA LOOK smoothing alpha (mouse-look damping at MOUSE_LOOK_LAMBDA and
 * keyboard-look damping at LOOK_SMOOTHING_LAMBDA). With DT_MAX = 0.1 a 100 ms hitch gave alpha = 1 - exp(-6) = 0.9975
 * at lambda 60, which snapped the rendered look onto the target in one frame; at 0.05 the same frame gives
 * 1 - exp(-3) = 0.950 at lambda 60 and 1 - exp(-2.1) = 0.878 at lambda 42, so the last 5% to 12% of the gap closes on the next frame.
 * Applies to the look interpolation only. The user asked for 0.05 on the camera interpolation while preserving exact movement
 * speed, so DT_MAX stays 0.1 for walking, collision substeps, the keyboard look angular rate (KEY_LOOK_DEG_PER_SEC * clampDt)
 * and the movement smoothing alpha. Walk speed, turn rate and collision behaviour are therefore unchanged.
 */
export const LOOK_DT_MAX = 0.05
```

`src/world/logic/movement.ts` gains `clampLookDt(dt)`: `const d = clampDt(dt); return d > LOOK_DT_MAX ? LOOK_DT_MAX : d`. NaN, negative and non-finite values already map to 0 through `clampDt`.

`playerStep.ts`, one line changes:

```ts
const lookAlpha = reduced ? 1 : smoothingAlpha(hasMouse ? MOUSE_LOOK_LAMBDA : LOOK_SMOOTHING_LAMBDA, clampLookDt(dt))
```

`dt` (clamped to 0.1) still feeds the keyboard look step, `moveAlpha`, the coast factor, the displacement and the blocked-motion velocity. The doc comment of `stepPlayerInto` gets one sentence on the look clamp. Reduced motion (alpha 1), the snap path and the inspecting path never reach the changed line with a different outcome.

Accepted trade-off: for frame times in (0.05, 0.1] the look decay is no longer exactly frame-rate independent (it lags real time). The 1e-9 frame-rate independence guarantee therefore holds for dt up to 0.05, which covers 30, 60 and 144 fps.

`usePlayerRig.ts` needs no change: it passes the raw delta to `stepPlayerInto`, which clamps. This is confirmed by `grep` showing `smoothingAlpha` is called only in `playerStep.ts`.

### Task 3: per-frame audit

`useFrame` callbacks in `src/world/scene/`, with findings read from the current code. Items marked "confirm" are re-read by the implementer before editing.

| Callback | State setter | Per-frame writes | Finding |
|---|---|---|---|
| `Effects` | none | `light.intensity` and `noise.material.opacity` every active frame; `dust.attribute.needsUpdate` | Under reduced motion `flickeredIntensity` returns the base and `glowFactor` returns 1, so both writes repeat the same value. Guard with `!==`. `needsUpdate` stays: the dust positions change every non-reduced frame, and the callback returns before it when reduced. |
| `MemoryShiftDriver` | none | `applyShift` only when `tRef.current !== goal` | None. It already returns early when the blend is settled. |
| `FriendFigure` (`FriendFigures.tsx`) | none | `scale.y`, head `rotation.y/z`, shared `material.emissiveIntensity` | Under reduced motion all four values are constant. Guard the shared-material write with `!==` (the material is shared by one figure, so no cross-figure interference). Transform writes are cheap and left as is. |
| `ArcadeToken` (`Props.tsx`) | none | `rotation.y +=`, `scale.set`, `emissiveIntensity` | Under reduced motion `tokenSpinDelta` returns 0, and pulse and emissive are constant. Guard `emissiveIntensity` only. |
| `PhysicalTape` | none | `scale.set` only when `active` | None. |
| `TapeBeacon` | none | `material.color.setScalar` | Value is constant under reduced motion. Guard by comparing with `material.color.r`. |
| `ForJBox` | none | `material.opacity` | None. It already returns early when reduced. |
| `GlowSprite`, `Platter` | none | quaternion copy, platter rotation | None. The camera quaternion and platter angle change with look and playback. Confirm only. |
| `FirstPersonHand` | none | `updateHandFrame` | Confirm: the callback fills a reused parts object; if `updateHandFrame` writes material or visibility values while the action is idle, guard those. Otherwise none. |
| `EndingCinematic` (two callbacks) | none | mesh and material, `targetRef` | Confirm. Change only a write that holds the same value on every frame of the ending. |

Rule for edits: add a guard only when (a) the value is computed by a pure function whose reduced-motion branch is constant or the callback can compare to the stored value, and (b) the guarded property is a plain number or colour read back from the same object. No visual change, no new allocation, no change to the order of writes. Where a callback uses `performance.now()` or the clock for a value that changes every frame, no guard is added. If the audit finds a React state setter inside any callback, the implementer reports it and fixes it by moving the value into a ref; the current read found none.

`src/world/frameCallbackAllocation.test.ts` is the model for a new source test, `src/world/frameCallbackState.test.ts`, which scans `useFrame(...)` bodies in non-test `src/world` files and fails on `set[A-Z]\w*\(` calls and `useState` setter names.

### Task 4: asset path check

`src/world/scene/assetManifest` paths such as `/models/...` are unused (the manifest is empty). The verification task notes this and does not change it. `grep` over non-test `src/world` files for `fetch(`, `new Audio(`, `TextureLoader`, `useGLTF` and `'/`-prefixed asset literals confirms that any loaded asset uses a relative path or `import.meta.env.BASE_URL`.

## Data Models

One new numeric constant `LOOK_DT_MAX` (seconds) and two render constants (`MAX_DEVICE_PIXEL_RATIO`, `WORLD_DPR_RANGE`). No persistent state, no new fields in `GameState`, no change to LocalStorage.

## Error Handling

- Non-finite, zero or negative `dt`: `clampLookDt` returns 0, so `smoothingAlpha` returns 0 and the look does not move. Same as today.
- `dt` above 0.1 (tab resumed): `clampDt` limits it to 0.1 first; the look sees 0.05.
- Snap, reduced motion and inspecting paths keep their current handling.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

The repository has no property-testing library, so properties are written as seeded sweeps (mulberry32, 200 or more cases each), the convention already used in `usePlayerRig.test.ts`.

### Property 1: Look alpha is capped at LOOK_DT_MAX

For any frame time `dt`, any look gap, and either look lambda (`MOUSE_LOOK_LAMBDA` or `LOOK_SMOOTHING_LAMBDA`), the rendered look produced by `stepPlayer` equals the result of damping with alpha `1 - exp(-lambda * min(clampDt(dt), 0.05))`. In particular, `dt` in (0.05, 0.1] and `dt = 0.05` give identical rendered looks, and non-finite or non-positive `dt` leaves the rendered look unchanged.

**Validates: Requirements 2.3, 2.4, 2.11**

### Property 2: Look decay is frame-rate independent up to LOOK_DT_MAX

For any initial gap and any frame rate in {30, 60, 144} fps, after a whole number of frames covering the same elapsed time, the remaining look gap is within 1e-9 of `gap * exp(-LOOK_SMOOTHING_LAMBDA * elapsed)`, and for a mouse-delta frame followed by zero-delta frames within 1e-9 of the existing closed form in `mouseSmoothing.test.ts`.

**Validates: Requirements 2.5**

### Property 3: Movement is independent of the look clamp

For any frame time in (0.05, 0.1], any held movement keys, any start position and velocity, and a Rendered_Look equal to the Target_Look, the position and velocity returned by `stepPlayer` equal the values computed by the pre-change reference (`clampDt(dt)` for every movement use). With Reduced_Motion active, position and velocity equal the reference and the rendered look equals the target for any `dt`.

**Validates: Requirements 2.6, 2.8**

### Property 4: Keyboard look rate is unchanged

For any frame time `dt` and any combination of held look keys, the Target_Look moves by `KEY_LOOK_DEG_PER_SEC * clampDt(dt)` per axis (before wrapping and pitch clamping), identical to the pre-change value, including for `dt` in (0.05, 0.1].

**Validates: Requirements 2.7**

Example tests (not properties): Pixel_Ratio_Cap equals 1.5 with `dpr` `[1, 1.5]` and `shadows` false (1.1 to 1.3); one `<Canvas>` with `dpr` in `src/world` (1.4); snap and inspecting paths unchanged (2.9, 2.10); constants `DT_MAX`, `MOUSE_LOOK_LAMBDA`, `LOOK_SMOOTHING_LAMBDA`, `KEY_LOOK_DEG_PER_SEC`, `WALK_SPEED` and `LOOK_DT_MAX` hold their values (2.1, 4.3); no state setter in `useFrame` (3.1); pure intensity functions give the same outputs (3.5); render budgets and boundary tests stay green (4.2).

## Testing Strategy

- Update tests that assumed look damping with `dt > 0.05`: `src/world/logic/mouseSmoothing.test.ts` and `src/world/logic/playerStep.test.ts` (including any case that uses `DT_MAX` for look decay), plus `usePlayerRig.test.ts` if its seeded sweep compares look values at `dt` up to 0.12 against an unclamped reference.
- New or extended tests: `smoothing`/`movement` unit test for `clampLookDt`; Properties 1 to 4 in `playerStep.test.ts` or a new `lookDtClamp.test.ts` under `src/world/logic/`; `renderSettings.test.ts`; `frameCallbackState.test.ts`.
- Budget guard tests that must stay green: `src/world/boundary.test.ts`, `src/world/scene/tapeBeacon.test.ts`, `pickupVisibility.test.ts`, `proceduralTextures.test.ts`.
- Commands: `npm run typecheck`; `npx vitest run src/world --no-file-parallelism`; `npx vite build --base=/the-lost-memory-club/ --outDir <temp>` and delete the temp folder afterwards.

## Planned versus tested

All items above are planned. Only the audit table (read from source) reflects the current code; nothing in this change is claimed to work until the verification task passes.

## Audit findings
Task 3.1 audit of every `useFrame` body under `src/world/scene`. No `useFrame` calls a React state setter (verified by reading each body). No mesh, geometry, light count, shadow setting or `invalidate()` call was changed. Guards below skip an assignment only when the new value equals the current one, so output is identical.

| Callback | Per-frame writes | Finding | Change |
| --- | --- | --- | --- |
| `Effects` | `PointLight.intensity`, noise `material.opacity`, `dust.attribute.needsUpdate`, attract texture redraw | Under reduced motion `flickeredIntensity` returns the base and `glowFactor` returns 1, so both writes repeat the same value. `dust.attribute.needsUpdate` and noise refresh already sit after the `if (reduced) return`. Texture redraws are throttled to 24 Hz. | Intensity and opacity assigned only when different. `writtenRef` bookkeeping and all `invalidate()` calls untouched. |
| `MemoryShiftDriver` | `applyShift` (colors, fog, light intensities) | Already returns early when progress equals the goal; calls `invalidate()` only while still moving. | None. |
| `FriendFigure` | `scale.y`, head `rotation.y/z`, `material.emissiveIntensity` | Under reduced motion the emissive value is constant. Transform writes are plain property sets with no uniform upload. | Emissive assigned only when different. |
| `FirstPersonHand` / `updateHandFrame` | `visible`, position/rotation, camera copy | Idle path sets `visible = false` and copies the camera pose each frame, which is required because the root must follow the camera. No material writes. | None. |
| `EndingCinematic` `CtrScreen` | `scale`, `material.opacity`, `material.color` | Opacity is constant for most of an ending (0.92) and the tint is one of four constants. | Opacity assigned only when different. Color copied only when `!equals`. |
| `EndingCinematic` camera drift | camera position, `lookAt` | Time-based easing every frame, intentional. | None. |
| `GlowSprite` | `quaternion.copy(camera.quaternion)` | Billboard, must track the camera. | None. |
| `Platter` | `rotation.y` | Assigns the value returned by `advancePlatterAngle`, which is the same angle when not playing or when reduced. Cheap property set, no upload. | None. |
| `ArcadeToken` | `rotation.y`, `scale`, `emissiveIntensity` | Emissive is constant under reduced motion. | Emissive assigned only when different. |
| `PhysicalTape` | `scale` of the active tape | Only runs for the active tape. Cheap transform set. | None. |
| `TapeBeacon` | private material `color.setScalar` | Intensity is constant under reduced motion, so the write repeats. A guard was tried and reverted: `tapeBeacon.test.ts` asserts the exact source line `material.color.setScalar(beaconIntensity(performance.now(), reduced))`. `setScalar` on a private additive material is a three-float write with no upload. | None (left as is). |
| `ForJBox` | glow `material.opacity` | Already returns early under reduced motion. Otherwise changes continuously. | None. |

No texture `needsUpdate` writes happen outside the throttled paths. No `visible` writes beyond the hand ones listed above.
