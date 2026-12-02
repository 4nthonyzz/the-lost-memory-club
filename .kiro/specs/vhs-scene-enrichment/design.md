# Design Document

## Overview

Tape 02 (`tape-002`), Tape 03 (`tape-003`) and ARCHIVE-09 (`archive-09`) currently render through `tapeTwo()` and `confession()` in `src/memories/vhsStory.ts`, each a single continuous scene reused for the full 60 s. This feature adds a pure **Scene_Director** that maps `(tapeId, position)` to a **Scene_Beat** ID, and new **Scene_Renderer** draw functions — one per beat — that paint distinct Canvas 2D visuals for that beat. Tape 01 (`tapeOne`) is untouched.

The new code lives entirely inside `src/memories/`. It plugs into the existing `drawStory(ctx, tapeId, t, calm)` entry point so `vhsRenderer.ts`'s `drawScene()` call site does not change shape, and the distortion/flicker/noise post-processing pipeline in `vhsRenderer.ts` (jitter, chromatic split, band shift, static specks, flicker) is reused unmodified — these new scenes only replace what is drawn *inside* `drawStory`, not the compositing around it.

Two genuinely new inputs are threaded through: **language** (for in-scene text) and **reducedDistortion** (already present as `calm`, now also gates Static_Keyframe behavior per beat rather than per effect).

## Architecture

```mermaid
flowchart TD
    VP[VhsPlayer.tsx] -->|RenderInput incl. language| VR[vhsRenderer.ts: drawScene]
    VR --> DS[vhsStory.ts: drawStory]
    DS -->|tape-002| SD2[sceneDirector: beatFor]
    DS -->|tape-003| SD2
    DS -->|archive-09| SD2
    SD2 -->|beat id| B2[tape02Scenes]
    SD2 -->|beat id| B3[tape03Scenes]
    SD2 -->|beat id| B9[archiveScenes]
    B2 --> STR[sceneStrings.ts: en/es table]
    B3 --> STR
    B9 --> STR
    DS -->|tape-001| T1[tapeOne - unchanged]
```

New modules (all under `src/memories/`, no imports from `src/arcade/` or `src/world/`):

- **`sceneDirector.ts`** — pure functions: `tape02BeatAt(position)`, `tape03BeatAt(position)`, `archiveBeatAt(position)`, plus a `SceneBeat` union type and `BEAT_ORDER` tables used for the monotonic-order property test.
- **`sceneStrings.ts`** — the single `en`/`es` translation table for every new in-scene string (`NO STATION`, `CLUE RECORDED` is reused from existing `i18n.ts`/`subtitles.ts` convention but duplicated here as a canvas-drawable string since `vhsStory.ts` cannot import React-facing `PlayerStrings`; see Data Models). Also exposes `sceneString(key, language)`.
- **`tape02Scenes.ts`** — `drawTape02Counter`, `drawTape02Corridor`, `drawTape02Anomaly`.
- **`tape03Scenes.ts`** — `drawTape03Carrier`, `drawTape03Bridge`, `drawTape03Anomaly`.
- **`archiveScenes.ts`** — `drawArchiveSecurity`, `drawArchiveVcr`, `drawArchiveFire`, `drawArchivePerfect`.
- **`vhsStory.ts`** (edited) — `tapeTwo()` and `confession()` are replaced by thin dispatchers that call `sceneDirector` then the matching beat function, passing `language` through. `drawStory`'s signature gains a `language: Language` parameter (default `'en'` at the call site, per Requirement 13.2).
- **`vhsRenderer.ts`** (edited) — `RenderInput.language?: Language` added; `drawScene`/`drawStory` call forwards it.
- **`VhsPlayer.tsx`** (edited) — already receives `language` as a prop; the render loop's `renderer.draw({...})` call adds `language` to the object literal it already builds every frame. No new prop, no new state.

This keeps the module boundary rule intact: only files inside `src/memories/` change, and `src/memories/` continues to depend only on `src/core/contracts` (for tape ID constants) the same way it does today.

## Components and Interfaces

### `sceneDirector.ts`

```ts
export type Tape02Beat = 'tape02-counter' | 'tape02-corridor' | 'tape02-anomaly';
export type Tape03Beat = 'tape03-carrier' | 'tape03-bridge' | 'tape03-anomaly';
export type ArchiveBeat = 'archive-security' | 'archive-vcr' | 'archive-fire' | 'archive-perfect';
export type SceneBeat = Tape02Beat | Tape03Beat | ArchiveBeat;

/** Clamps position to a finite, non-negative number (Req 1.2). */
function safePosition(position: number): number;

export function tape02BeatAt(position: number): Tape02Beat;
export function tape03BeatAt(position: number): Tape03Beat;
export function archiveBeatAt(position: number): ArchiveBeat;

/** Ordered beat lists, index = chronological order, used by the monotonicity property test. */
export const TAPE02_BEAT_ORDER: readonly Tape02Beat[];
export const TAPE03_BEAT_ORDER: readonly Tape03Beat[];
export const ARCHIVE_BEAT_ORDER: readonly ArchiveBeat[];
```

Boundary table (half-open intervals, matching Requirements 2, 6, 10; duration is 60 s for all three tapes per `memoryCatalog.ts`, so "position exceeds duration" and "position ≥ last threshold" collapse to the same final beat — Requirement 1.3 is satisfied for free by the open-ended last branch):

| Tape | Beat | Range (s) |
|---|---|---|
| tape-002 | `tape02-counter` | `[0, 19)` |
| tape-002 | `tape02-corridor` | `[19, 40)` |
| tape-002 | `tape02-anomaly` | `[40, ∞)` |
| tape-003 | `tape03-carrier` | `[0, 20)` |
| tape-003 | `tape03-bridge` | `[20, 48)` |
| tape-003 | `tape03-anomaly` | `[48, ∞)` |
| archive-09 | `archive-security` | `[0, 13)` |
| archive-09 | `archive-vcr` | `[13, 31)` |
| archive-09 | `archive-fire` | `[31, 49.5)` |
| archive-09 | `archive-perfect` | `[49.5, ∞)` |

Clue windows (41-44 s, 50-54 s, 50-55 s) fall strictly inside `tape02-anomaly` (≥40), `tape03-anomaly` (≥48) and `archive-perfect` (≥49.5) respectively, satisfying Requirements 2.4, 6.4, 10.5 by construction; a unit test asserts this directly against the real `memoryCatalog.ts` values rather than against the hand-copied numbers above, so the two cannot silently drift apart.

### `sceneStrings.ts`

```ts
import type { Language } from './i18n';

export type SceneStringKey =
  | 'noStation' | 'clueRecorded' | 'archiveLive'
  | 'perfectSignal' | 'snakeExe' | 'lastExit' | 'deadFrequency' | 'forJ';

export const SCENE_STRINGS: Readonly<Record<SceneStringKey, Readonly<Record<Language, string>>>>;

export function sceneString(key: SceneStringKey, language: Language): string;
```

Per Requirement 13.6, `SNAKE.EXE`, `LAST EXIT`, `DEAD FREQUENCY`, `FOR J.`, `MHz`, `89.4` and timestamps are identical in both languages — those are written as literal strings directly in the beat-drawing code (not looked up per-language), while only the words around them (`NO STATION`, `CLUE RECORDED`, `ARCHIVE-09 REC LIVE`, `100% TRACKING // PERFECT SIGNAL`) go through `sceneString`. `CLUE RECORDED` already has an existing `es` translation in `i18n.ts` (`PISTA REGISTRADA`); `sceneStrings.ts` duplicates that exact pair as a canvas-only constant to avoid a React-facing module importing from a canvas-only one — this is an acceptable, intentional duplication of two short label strings, not a new translation source of truth for player-facing UI chrome.

### Beat drawing function shape

Every beat function shares one signature so `vhsStory.ts`'s dispatchers stay uniform:

```ts
interface BeatContext {
  ctx: CanvasRenderingContext2D;
  t: number;            // playback position in seconds, already clamped
  calm: boolean;         // Reduced_Motion_Mode
  language: Language;
}

function drawTape02Counter(c: BeatContext): void;
// ...same shape for all 10 beat functions
```

`calm` reuses the existing `vhsStory.ts` naming (the parameter is already called `calm` throughout that file); it is the same boolean as `reducedDistortion`.

### `vhsStory.ts` dispatcher changes

```ts
function tapeTwo(ctx: CanvasRenderingContext2D, t: number, calm: boolean, language: Language): void {
  const beat = tape02BeatAt(t);
  const c: BeatContext = { ctx, t, calm, language };
  switch (beat) {
    case 'tape02-counter': return drawTape02Counter(c);
    case 'tape02-corridor': return drawTape02Corridor(c);
    case 'tape02-anomaly': return drawTape02Anomaly(c);
  }
}
// confession() splits into tape03(...) and archive(...) dispatchers the same way,
// replacing the current `archive: boolean` flag with two distinct dispatch functions
// since Tape_03 (3 beats) and ARCHIVE_09 (4 beats) no longer share one beat count.

export function drawStory(ctx: CanvasRenderingContext2D, tapeId: string, t: number, calm: boolean, language: Language = 'en'): boolean {
  // unchanged switch, now also passing `language` to tapeTwo/tapeThree/archiveNine
  // tapeOne(ctx, t, calm) keeps its existing 4-argument call — Req 1.6
}
```

The `archive: boolean` parameter on the old `confession()` disappears because Tape_03 and ARCHIVE_09 now draw structurally different beat counts (3 vs 4) and different content, not a shared function with a flag.

### `vhsRenderer.ts` changes

```ts
export interface RenderInput {
  tapeId: string;
  time: number;
  position: number;
  mode: TransportMode;
  params: VisualParams;
  language?: Language;   // new, optional — Req 13.2
}
```

`drawScene(...)` gains a `language` parameter threaded to `drawStory(sceneContext, tapeId, position, params.reducedDistortion, language)`; `createVhsRenderer(...).draw(input)` reads `input.language ?? 'en'` once per frame and passes it down. No other line in the jitter/chromatic/band-shift/noise/flicker pipeline changes.

### `VhsPlayer.tsx` change

The render loop already closes over `language` (it is a prop). The single `renderer?.draw({...})` call gains one field:

```ts
renderer?.draw({
  tapeId: current.tape?.id ?? '',
  time: ...,
  position: current.position,
  mode: current.mode,
  params: computeVisualParams(current, reducedRef.current),
  language,   // new
});
```

`language` is a prop, not state, so no ref/closure-staleness issue: React re-renders `VhsPlayerContent` (and recreates the `loop` closure's surrounding effect dependencies are unaffected, since `language` is read fresh from the component scope each call — consistent with how `language` is already used elsewhere in the same file, e.g. `getPlayerStrings(language)`, `subtitleAt(tape.id, state.position, language)`).

`reducedDistortion` is already passed into `computeVisualParams` and into `drawStory` via `params.reducedDistortion`; nothing new is needed there. The existing `vhs-player--reduced` CSS class and the `reducedRef` pattern are untouched, satisfying the "no new prop" goal for motion.

Per the user's note on `prefers-reduced-motion`: Requirement 14.5 says the browser's reduced-motion preference must result in `reducedDistortion === true` reaching the renderer. The codebase's actual `matchMedia('(prefers-reduced-motion: reduce)')` read happens upstream of `VhsPlayer` (in `App.tsx`/preferences, outside `src/memories/`), so it is out of this feature's file scope (Requirement 16.1); this design only guarantees that whatever boolean `VhsPlayerProps.reducedDistortion` carries reaches every new beat function unchanged, which is verifiable from inside `src/memories/`.

### `[F]` hint correction

`VhsPlayer.tsx` draws `nextStepHint` verbatim as caller-supplied text (`buildCaptureConfirmation`/`captureOutlook.ts`, outside this feature's file scope) and does not itself hardcode `[E]`/`[F]`. No code change is required in `src/memories/` for this; the requirement is treated as a **regression guard**: a test confirms `VhsPlayer.tsx`'s rendered notice/hint text never contains the literal substring `[E]` for a pickup-phrased hint and that existing `[F]`-suffixed hints still render unchanged. This matches Requirement 15 (preserve existing behavior) rather than adding a new feature.

## Data Models

No persistent state, no `GameState` changes, no reducer changes. All new types are plain function-parameter/return shapes:

```ts
// sceneDirector.ts
type SceneBeat = Tape02Beat | Tape03Beat | ArchiveBeat;

// sceneStrings.ts
type SceneStringKey = 'noStation' | 'clueRecorded' | 'archiveLive' | 'perfectSignal'
  | 'snakeExe' | 'lastExit' | 'deadFrequency' | 'forJ';

// vhsRenderer.ts (extended)
interface RenderInput {
  tapeId: string;
  time: number;
  position: number;
  mode: TransportMode;
  params: VisualParams;
  language?: Language;
}
```

`Language` is imported from the existing `src/memories/i18n.ts` (`'en' | 'es'`); no new language type is introduced, satisfying Requirement 13.1's intent without duplicating the type itself (only two short label strings are duplicated as data, per the Components section above).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Scene Director total coverage and clamping

For all finite, NaN, infinite, negative or in-range playback positions `p` and for each of the three tapes, `beatAt(p)` returns one of that tape's defined Scene_Beat IDs (never `undefined`, never a beat belonging to a different tape), and `beatAt(NaN) === beatAt(-Infinity) === beatAt(-5) === beatAt(0)`.

**Validates: Requirements 1.1, 1.2, 1.4, 17.2**

### Property 2: Monotonic beat order

For all playback positions `p1 <= p2` on the same tape, the index of `beatAt(p1)` in that tape's `*_BEAT_ORDER` array is less than or equal to the index of `beatAt(p2)`.

**Validates: Requirements 1.1, 17.3**

### Property 3: Clue windows lie inside the final beat

For all three tapes, every point in that tape's real `clueWindows` range (read from `memoryCatalog.ts`, converted from frames to seconds) maps to the tape's final Scene_Beat.

**Validates: Requirements 2.4, 6.4, 10.5**

### Property 4: Frame fingerprints differ across beats and across tapes

For all pairs of distinct beats belonging to the same tape, and for all pairs of (tape, same playback position) across the three tapes, recording every Canvas 2D drawing call made while rendering each side of the pair and hashing the call sequence produces two different fingerprints.

**Validates: Requirements 1.5, 17.4, 17.5**

### Property 5: Reduced motion yields a Static_Keyframe per beat

For all beats and for all pairs of playback positions `p1, p2` that fall inside the same beat, when `calm` is `true`, the Frame_Fingerprint recorded for `(beat, p1, calm=true, language)` equals the Frame_Fingerprint for `(beat, p2, calm=true, language)`, for both `language` values.

**Validates: Requirements 14.1, 14.2, 17.7**

### Property 6: On-canvas text stays within bounds in both languages

For all beats, for all playback positions sampled across that beat's range, and for both `en` and `es`, every string drawn via `fillText` has a measured bounding box (using `measureText` against the recorded font/align state) that lies within `[0, 480] x [0, 360]`.

**Validates: Requirements 13.5, 17.8**

### Property 7: CLUE RECORDED appears in both languages inside the clue window once revealed

For all three tapes, for all playback positions inside that tape's clue window, and for both languages, when the existing clue-reveal value computed by `clueReveal(...)` is `>= 0.5`, the recorded draw calls for that frame include a `fillText` call whose string equals the `clueRecorded` entry of `sceneStrings.ts` for that language — in both normal and Reduced_Motion_Mode.

**Validates: Requirements 5.4, 9.3, 14.6, 17.6**

### Property 8: Translation table key parity

For all keys in `SCENE_STRINGS`, an `en` entry and an `es` entry both exist and are non-empty strings.

**Validates: Requirements 13.4, 17.9**

## Error Handling

- Every new beat-drawing function is a synchronous, pure, side-effect-free (besides `ctx` drawing calls) function. If any one throws — e.g. a `ctx.createLinearGradient` call with an unexpected argument — the throw propagates up through `drawStory` → `drawScene` → the existing `try { ... } catch { ... }` block already present in `createVhsRenderer(...).draw()` in `vhsRenderer.ts`, which already falls back to the "VHS signal recovering..." frame and keeps the `requestAnimationFrame` loop alive for the next frame (Requirement 15.4). No new try/catch is added inside the new scene files themselves, keeping the existing single error boundary intact and avoiding silently swallowing bugs during development (errors still surface in tests).
- `sceneDirector.ts` functions never throw: `safePosition()` normalizes `NaN`/`Infinity`/negative input to `0` or a large finite number before any comparison, so every position produces a defined beat (Requirement 1.2).
- Unknown `tapeId` continues to fall through `drawStory`'s `switch` to `ctx.restore(); return false;`, unchanged (Requirement 1.7).
- `sceneString()` on an unrecognized key is not reachable from outside the module (the key type is a closed union), so no runtime guard is needed there.

## Testing Strategy

**Unit and integration tests** (Vitest, matching the existing `*.test.ts` convention in `src/memories/`):

- `sceneDirector.test.ts` — exact boundary assertions for every threshold in Requirements 2, 6, 10 (e.g. `tape02BeatAt(18.999)`, `tape02BeatAt(19)`, `tape02BeatAt(40)`), and the fallback-to-0 behavior for `NaN`/negative/`Infinity` inputs as explicit examples.
- `sceneStrings.test.ts` — exact string values for `en`/`es` pairs (example-based; key-parity is also covered by Property 8).
- `tape02Scenes.test.ts`, `tape03Scenes.test.ts`, `archiveScenes.test.ts` — one example test per beat asserting required literal content is drawn (`23:41`, `23:50`, `SNAKE.EXE`, `LAST EXIT`, `DEAD FREQUENCY`, `89.4`, `MHz`, `FOR J.`, `100% TRACKING // PERFECT SIGNAL`), using a recording canvas context (below).
- `vhsStory.test.ts` (extended) — Tape 01 Frame_Fingerprint regression check at representative positions (Requirement 17.10), and confirmation that `drawStory` still returns `false` for an unknown tape ID.
- `VhsPlayer.test.ts` (extended) — regression test that an existing `nextStepHint` ending in `[F]` still renders as `[F]` (Requirement 15.5's "existing tests keep passing" plus the `[F]`-not-`[E]` guard described above). No new props are exercised beyond passing `language` through, which the existing render harness already does.
- A lightweight **recording canvas context** test helper (`sceneTestUtils.ts`, test-only, colocated under `src/memories/`) wraps a real `CanvasRenderingContext2D` (via `node-canvas`-free approach: a hand-rolled proxy object implementing only the subset of the 2D context API the new scene files use — `fillRect`, `fillText`, `strokeRect`, `beginPath`/`arc`/`fill`/`stroke`, `save`/`restore`, `translate`/`rotate`/`scale`, gradients) and records each call (`name`, `args`) into an array. A `fingerprint(calls)` function (stable `JSON.stringify` + string hash) turns that array into a comparable string for the differs-between-beats and Reduced_Motion_Mode identity properties. This avoids adding `jsdom`'s real (rudimentary) canvas or any new dependency: `fillText` calls are also captured with the context's current `font`/`textAlign`/`textBaseline` at call time, which is what Property 6 measures against.
- `boundary.test.ts` style text-bounds check: Property 6 reuses the same recorded `fillText` calls, measuring each string's width via a small monospace-metrics approximation (the existing code only uses `monospace` fonts at fixed pixel sizes, e.g. `'bold 24px monospace'`), rather than depending on `CanvasRenderingContext2D.measureText`, which jsdom does not implement meaningfully. This keeps the bounds check deterministic without a browser.

**Property-based tests**: this feature is a strong fit for PBT — `sceneDirector.ts` is a pure function over a large numeric input space (playback position), and the recording-canvas fingerprinting gives a cheap, deterministic way to compare renders across randomized beats/positions/languages. No property-based testing library is currently a project dependency (`package.json` lists only `vitest`); following the existing project convention in `src/core/cabinetStatus.test.ts` ("fast-check is not a project dependency"), properties are implemented with a small seeded deterministic PRNG (mulberry32, copied from that file) driving 100+ iterations per property inside a single `it(...)` block, rather than adding a new dependency.

Each property test is tagged with a comment referencing its design property, for example:

```ts
// Feature: vhs-scene-enrichment, Property 1: For all finite/NaN/infinite/negative playback positions,
// the Scene Director returns a beat belonging to the requested tape, with non-finite/negative treated as 0.
it('covers every position with a beat belonging to the tape', () => {
  const rand = rng(20251101);
  for (let i = 0; i < 200; i += 1) { /* ... */ }
});
```

Property tests run at minimum 100 iterations each, per the project's PBT convention.

**Scope and budget checks** (example-based, not PBT — these are infrastructure/non-functional, not pure-function properties):

- A test asserts no file under `src/arcade/` is imported by, or imports from, the new `src/memories/` modules (via a static import-graph check already fits the existing `boundary.test.ts` pattern in `src/world/`; for this feature a simple `grep`-style assertion in a test over the new files' source text for `from '../arcade` / `from '../world'` substrings is sufficient and keeps the check inside `src/memories/`).
- `src/world/boundary.test.ts` itself is not modified and is expected to keep passing unchanged, since no file under `src/world/` or `src/arcade/` is touched.
- Frame-time budget (Requirement 16.7, "under 8 ms... measured in a development build") is explicitly **not** asserted in CI as a hard pass/fail (timing assertions are flaky in CI); instead a one-off manual measurement is noted in the PR description, and the design keeps each beat function's draw-call count comparable to the existing `tapeOne` shots (roughly 20-60 fill/stroke calls, no per-pixel loops beyond the existing smoke/ember/static-line patterns already used elsewhere in `vhsStory.ts` and `vhsRenderer.ts`, e.g. `drawRuptureScene`'s `staticLines` loop).
