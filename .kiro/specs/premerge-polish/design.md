# Design Document: premerge-polish

## Overview

Four independent fixes on branch `feature/vhs-memory-system`, landed as small, isolated changes:

1. **CSS conflict** — resolve `src/styles.css` by keeping both sides' unique rules and the `main`-side `.fineprint` values.
2. **English-first i18n** — flip the default language, stop honoring an implicit/auto-detected Spanish save, and translate the remaining English-only strings in `src/world/**` by passing a language-keyed string table through props (no new cross-module imports).
3. **Grounded pickups** — introduce a single `PICKUP_PLACEMENT` table in `src/world/layout/roomLayout.ts` that derives each tape/token's render position, interaction anchor and collider from its support surface, replacing the independently hand-placed constants in `Props.tsx`.
4. **Unified VHS Station prompt** — let E and F both open the `vhs` Station, replace the F-only prompt with the unified text, and extend the App's empty-deck notice to name the next tape.

All four are implemented without touching `src/core/contracts.ts`, without `src/world/**` importing `memories`/`ui`/`arcade`, and without any `src/world/**` module touching LocalStorage.

## Architecture

```
App.tsx (owns Preferences_Store via usePreferences, owns GameState via gameReducer)
   │  language, hudStrings (WorldHudStrings) ──────────────┐
   ▼                                                        ▼
WorldScene / WorldInteractive ──renders──▶ World (3D + overlay), driven by:
   - roomLayout.ts: PICKUP_PLACEMENT (new), existing PropDef/InteractableDef
   - targeting.ts: unchanged geometry, now also matches CRT + VCR to one 'vhs' Station (no change needed —
     they already share one StationDef/collider)
   - inputMode.ts: E on a VHS Station target now also fires CALL_ON_INSPECT (previously inert)
   - InteractionPrompt.tsx / propState.ts: unified prompt text, extended language tables
   - worldStrings.ts (new, src/world/logic): EN/ES tables for every World-owned user-visible string
```

No new module boundaries are crossed: the World continues to expose only props (`language`, `hudStrings`, callbacks) to `App.tsx`, and `App.tsx` continues to be the only integrator across `world`, `memories`, `ui` and `arcade`.

## Components and Interfaces

### 1. `src/styles.css`

Deterministic text merge: delete the three marker lines, keep every selector from both sides, keep the `main`-side values for `.fineprint` (`font-size: 11px`, `color: #a4a9bc`, both declared `!important` as in the original `main` line, preserving existing specificity) and the shared `margin-top: 15px`. No rule is removed.

### 2. `src/ui/preferences.ts` (default language + explicit-choice marker)

```typescript
export type Language = 'en' | 'es';

export const PREFERENCES_KEY = 'lost-memory-club.preferences.v1';

export interface Preferences {
  version: 1;
  language: Language;
  /** True once the player has explicitly chosen a language (ESPAÑOL/ENGLISH button). Absent/false means the
   *  stored language, if any, must not be trusted as a real choice and 'en' is used instead. */
  languageExplicit: boolean;
  reducedDistortion: boolean;
  muted: boolean;
}

export function createDefaultPreferences(reducedDistortion = false): Preferences {
  return { version: 1, language: 'en', languageExplicit: false, reducedDistortion, muted: false };
}

export function parsePreferences(raw: string | null, fallback: Preferences = createDefaultPreferences()): Preferences {
  if (!raw) return fallback;
  try {
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value) || value.version !== 1) return fallback;
    const explicit = typeof value.languageExplicit === 'boolean' ? value.languageExplicit : false;
    const storedLanguage = value.language === 'en' || value.language === 'es' ? value.language : fallback.language;
    return {
      version: 1,
      language: explicit ? storedLanguage : 'en',
      languageExplicit: explicit,
      reducedDistortion: typeof value.reducedDistortion === 'boolean' ? value.reducedDistortion : fallback.reducedDistortion,
      muted: typeof value.muted === 'boolean' ? value.muted : fallback.muted,
    };
  } catch {
    return fallback;
  }
}
```

`loadPreferences()` keeps calling `parsePreferences` with a fallback built from `createDefaultPreferences(prefersReducedMotion())`; it no longer reads `navigator.language` (it never did). `savePreferences` is unchanged (serializes the whole object, including the new field).

**Explicit-choice decision (documented per the product rule to state the chosen option):** a saved language is honored only when `languageExplicit` is `true`. A pre-existing save from before this spec (no `languageExplicit` field) is treated as `explicit: false` and forced to `'en'`, even if it stored `'es'`. This is the safer of the two options named in the requirement: a returning player's *real* choice (made through the buttons after this change ships) is remembered, but a stale implicit default is not mistaken for a choice.

### 3. `src/ui/usePreferences.ts`

`update()` already spreads `{ ...current, ...patch, version: 1 }`. The language buttons must now pass `languageExplicit: true` alongside `language`, so the single call site to change:

```typescript
// src/App.tsx
onLanguageChange={(nextLanguage) => updatePreferences({ language: nextLanguage, languageExplicit: true })}
```

A patch that only touches `reducedDistortion`/`muted` does not include `language` or `languageExplicit`, so the spread preserves both — this is Requirement 2.8, satisfied by the existing merge semantics plus the new field being carried like any other.

### 4. World-owned string tables — `src/world/logic/worldStrings.ts` (new)

A pure, React-free module (lives in `logic/`, so `boundary.test.ts`'s "no react/three in logic" check applies and passes) that centralizes every English-only World string behind EN/ES tables, mirroring the existing pattern in `src/memories/i18n.ts` and `src/ui/flowStrings.ts`:

```typescript
export interface WorldArchiveText { tag: string; title: string; status: string; statusLine?: string; specs: ...; pages: [...]; }
export const ARCHIVE_DOCUMENTS_ES: Readonly<Record<ReadableId, WorldArchiveText>> = { ... };
export function archiveDocument(id: ReadableId, language: 'en' | 'es'): ArchiveDocument { ... } // returns EN (existing ARCHIVE_DOCUMENTS) or ES-translated shape, same DocBlock line counts
export const TURNTABLE_ES = { cardTitle: '...', footerHint: '...', linerNote: '...', stoppedLabel: '...' };
export function turntableStatusText(playingTrack, language) { ... }
export const CAPTURE_TEXT_ES = 'Haz clic para mirar alrededor · Esc suelta el ratón';
export const WEBGL_FALLBACK_ES = { groupLabel: '...', body: '...', inspectTv: '...', useArcade: '...' };
export const WORLD_LABEL_ES = '...'; // the aria-label built in WorldScene.tsx
export const INSERT_COIN_ES = '◉ INSERTAR MONEDA';
```

`archiveDocuments.ts` keeps its existing English `ARCHIVE_DOCUMENTS`/`DocBlock`/`DocPage` shapes (so `WorldInspectorCard.tsx`'s rendering logic is untouched); `worldStrings.ts` adds the parallel Spanish data and a `localizeArchiveDocument(id, language)` function with the **same block/page structure and the same number of lines per block**, satisfying Requirement 3.6.

Every consuming component (`WorldInspectorCard.tsx`, `turntableCatalog.ts` usage, `CaptureOverlay.tsx`, `WebglFallback.tsx`, `WorldScene.tsx`'s `WORLD_LABEL`, the `INSERT COIN` cue in `WorldOverlay.tsx`) receives `language` as a prop (several already do; the rest add a `language?: 'en' | 'es'` prop defaulting to `'en'`) and calls into `worldStrings.ts` instead of hard-coded English. No component imports outside `src/world` or `src/core/contracts`.

### 5. `src/world/overlay/InteractionPrompt.tsx` (unified VHS prompt)

```typescript
export const PROMPT_TEXT: Readonly<Record<StationId, string>> = {
  vhs: '[E] / [F] Use TV & VCR',
  arcade: 'Press E to use the arcade cabinet',
};
const PROMPTS = {
  en: PROMPT_TEXT,
  es: { vhs: '[E] / [F] Usar TV y VCR', arcade: 'Pulsa E para usar la recreativa' },
};
```

This text is a pure function of `(target, language)` — it does not read `GameState` or any collected-tape flag, so it is automatically identical before and after a tape is collected (Requirement 5.4 falls out of the implementation, not a special case).

### 6. `src/world/logic/inputMode.ts` (E now also opens the VHS Station)

Only the E branch changes. Today:

```typescript
if (e.hasTarget) {
  if (e.targetIsVhsStation) return none(s); // E is inert on the VHS Station
  ...
}
```

New:

```typescript
if (e.hasTarget) {
  // The VHS Station now opens on E exactly like F and like every other Station (task: unify TV/VCR prompt).
  ...
}
```

i.e. delete the `targetIsVhsStation` early-return inside the `isE` branch, so a VHS Station target falls through to the same "every other Station" path that already calls `CALL_ON_INSPECT` + `RELEASE_POINTER_LOCK` + `CLEAR_INPUT` under `eRepeatGuard`. The `isF` branch is untouched — F keeps opening the VHS Station exactly as before, under its own `fRepeatGuard`, so E and F are independent one-shot triggers, matching Requirement 5.7. The `targetIsVhsStation` field stays on the event type (still used to special-case VHS inside the F branch and to decide the (now identical) E branch needs no special case at all — the field becomes unused in the E branch and can be removed from that branch's condition, but stays on the event shape since F still reads it).

### 7. `src/App.tsx` (empty-deck message names the next tape)

`interact()`'s `needTape` branch already computes `nextTape` and calls `flow.shelf.tapeLocation(nextTape.act)`; this stays. The new Empty_Deck_Message wording (`"No VHS tape inserted — Search the archive shelves for Tape 01"` / Spanish) replaces the current `shell.notices.needTape` fallback text and `flow.shelf.tapeLocation`'s copy is adjusted to match the new sentence shape while still being keyed by act number — no change to the branching logic, only to the string literals in `src/ui/strings.ts` and `src/ui/flowStrings.ts`.

### 8. `src/world/layout/roomLayout.ts` (grounded pickups)

New data, colocated with `PropDef`/`InteractableDef`:

```typescript
export interface PickupPlacement {
  id: WorldTapeId | TokenId;
  /** Prop id of the support surface (must exist in PROPS and be solid, except the shelf case below). */
  surfaceId: string;
  /** Rendered footprint centre and y-extent of the pickup, derived, never duplicated by the renderer. */
  box: Aabb;       // x/z footprint
  bottomY: number; // must equal surfaceTopY(surfaceId) within 0.002 m
  topY: number;    // bottomY + pickup height
}

function surfaceTopY(surfaceId: string): number {
  const p = propById(surfaceId);
  return (p.elevation ?? 0) + p.height;
}

function pickupPlacement(id: WorldTapeId | TokenId, surfaceId: string, box: Aabb, height: number): PickupPlacement {
  const bottomY = surfaceTopY(surfaceId);
  return Object.freeze({ id, surfaceId, box: Object.freeze(box), bottomY, topY: bottomY + height });
}

export const PICKUP_PLACEMENT: Readonly<Record<WorldTapeId | TokenId, PickupPlacement>> = Object.freeze({
  [FIRST_TAPE_ID]: pickupPlacement(FIRST_TAPE_ID, 'shelf-a', box(-4.56, -4.44, -1.60, -1.47), TAPE_RENDER_HEIGHT),
  [SECOND_TAPE_ID]: pickupPlacement(SECOND_TAPE_ID, 'shelf-b', box(-4.56, -4.44, 1.33, 1.46), TAPE_RENDER_HEIGHT),
  [THIRD_TAPE_ID]: pickupPlacement(THIRD_TAPE_ID, 'filing-cabinet-b', box(-1.31, -1.19, -3.36, -3.24), TAPE_RENDER_HEIGHT),
  'token-filing-a': pickupPlacement('token-filing-a', 'filing-cabinet-a', box(-3.30, -3.20, -3.40, -3.30), TOKEN_RENDER_HEIGHT),
  'token-filing-b': pickupPlacement('token-filing-b', 'abandoned-chair', box(3.15, 3.25, 2.15, 2.25), TOKEN_RENDER_HEIGHT),
  'token-couch': pickupPlacement('token-couch', 'couch', box(-3.05, -2.95, 2.47, 2.57), TOKEN_RENDER_HEIGHT),
});
```

Concretely: `shelf-a`/`shelf-b` top-level board floor (`shelfInnerBounds(box, height).levels[level].floor`, reusing `shelfGeometry` from `shelfModel.ts`) is the Support_Surface for Tape 01/02; `filing-cabinet-b`'s top (`elevation ?? 0 + height` = 1.4 m) is the surface for Tape 03; `filing-cabinet-a`'s top is the surface for `token-filing-a`; `abandoned-chair`'s seat top is the surface for `token-filing-b` (already true today — only the exact box tightened to sit centered and fully inside the seat footprint); `couch`'s seat top is the surface for `token-couch`. Each `surfaceId` prop is already `solid: true` (a Collider), except the shelves, whose carcass (not the loose book instances) is the Collider — the pickup's `collider` exclusion in its `InteractableDef` is set to that carcass box exactly as today (`propById(parentId).box`), so targeting is unaffected.

`TAPE_RENDER_HEIGHT`/`TOKEN_RENDER_HEIGHT` are the existing rendered mesh heights (tape box scale `[0.12, 0.16, 0.035]` as laid flat → bounding height along y after the `Math.PI/2` X-rotation is `0.16` m per `PhysicalTape`; token cylinder height `0.012` m per `ArcadeToken`). These constants already exist implicitly in `Props.tsx`; the design promotes them to named exports in `roomLayout.ts` so both the renderer and the test read one source.

`INTERACTABLE_DEFS`'s `tapeDef`/`tokenDef` builders change to read `PICKUP_PLACEMENT[id].box` centre for `anchor` instead of their own ad-hoc centre math, so the anchor, the render position and the placement test all trace to one table (Requirement 4.9).

`Props.tsx` changes: `TOKEN_POSITIONS` and `TAPE_POSITIONS` are deleted; `WorldTokens`/`WorldTapes`/`PhysicalTape`/`ArcadeToken` read `PICKUP_PLACEMENT[id]` for `[x, y, z]` (`y = (bottomY + topY) / 2` for the token cylinder, which is centered on its own height; the tape group position keeps using `bottomY` plus half the rotated bounding height, matching `PhysicalTape`'s existing rotation math). This satisfies Requirement 4.2 (no separate hard-coded render coordinates).

No triangle, draw-call, light or texture count changes: the same meshes are drawn, only at corrected positions, so `strictWorldTriangleCount()` is unaffected (still 19948) and `modelDetail.test.ts`'s budget assertions pass unchanged.

**Placement note: `token-filing-b`.** The `PICKUP_PLACEMENT` entry for `token-filing-b` moves from the reception-desk front-left edge (-0.92, 1.30) to the right-front area of the `reception-desk` top (about x = 0.85, z = 1.30, y = 1.00). At the old position the token sat in front of `desk-lamp-left` and won targeting over the lamp. The new spot lies outside both lamp footprints and the `FOR J.` (`julian-maya-box`) footprint, so lamp targeting takes priority from every eligible pose while the token stays targetable from a walkable pose. `token-filing-a` stays on `filing-cabinet-a` (y = 1.40) and is reached from the front aisle, not the carpet corner. Only data changes, so the triangle count stays at 19,988 / 20,000. Any `targeting.test.ts` filter that excluded tokens only because of this overlap is reverted if no longer needed. Covered by Requirement 7.

### 9. Walkability

The six Support_Surface props (`shelf-a`, `shelf-b`, `filing-cabinet-a`, `filing-cabinet-b`, `abandoned-chair`, `couch`) are all already `solid: true` and part of `COLLIDERS`, so `reachableCells()` already excludes their footprints from the walkable area (Requirement 4.11 holds today and is preserved, not newly built). Each pickup's `InteractableDef.range` (`1.8` m for tapes, default `PROP_INTERACTION_RANGE` plus the `COLLECTIBLE_RANGE_M`/`COLLECTIBLE_CONE_DEG` override applied uniformly to all collectibles in `targeting.ts`) already reaches a walkable cell in front of each surface; moving the pickup's anchor by at most a few centimetres to sit over the true surface centre does not move it outside that existing reachable envelope (verified by the new reachability property test, not assumed).

## Data Models

```typescript
// src/world/layout/roomLayout.ts
interface PickupPlacement {
  id: WorldTapeId | TokenId;
  surfaceId: string;
  box: Aabb;
  bottomY: number;
  topY: number;
}
```

```typescript
// src/ui/preferences.ts
interface Preferences {
  version: 1;
  language: 'en' | 'es';
  languageExplicit: boolean;
  reducedDistortion: boolean;
  muted: boolean;
}
```

No change to `src/core/contracts.ts`, `GameState`, `GameEvent` or `StationId`.

## Error Handling

- `parsePreferences` keeps its existing try/catch around `JSON.parse`; a malformed or wrong-version save still falls back to `createDefaultPreferences()` (now `'en'`, not `'es'`), satisfying Requirement 2.9 without new error paths.
- `savePreferences` keeps its existing try/catch around `localStorage.setItem` (storage may be unavailable); unaffected by the new field.
- `roomLayout.ts`'s `pickupPlacement()` has no new failure path: it is pure arithmetic over already-validated `PropDef`s looked up via the existing `propById()`, which already throws a clear error if an id is missing — this guards against a typo'd `surfaceId` at module-load time (caught immediately by any test that imports `roomLayout.ts`, i.e. nearly every World test).
- `inputMode.ts`'s change is a deletion of an early return; no new branch, no new error path.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system—essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Locale never overrides an unmade choice

For any string value used as a stale `navigator.language`/`navigator.languages` reading (the implementation reads neither, so this is vacuously about the loader's output) and for any saved-preferences JSON that has no truthy `languageExplicit` field, loading preferences SHALL yield `language: 'en'`, regardless of what `language` value the saved JSON contains.

**Validates: Requirements 2.2, 2.6**

### Property 2: Explicit choice round-trips, implicit choice does not

For any `Language` value `L` and any starting `Preferences`, saving a preferences object with `language: L, languageExplicit: true` and then loading it SHALL yield `language: L, languageExplicit: true`; saving the same object with `languageExplicit: false` and loading it SHALL yield `language: 'en', languageExplicit: false`.

**Validates: Requirements 2.6, 2.7**

### Property 3: A non-language patch preserves language and its explicit marker

For any starting `Preferences` and for any patch object that sets only `reducedDistortion` and/or `muted` (never `language` or `languageExplicit`), applying the patch through `usePreferences`'s `update` SHALL leave `language` and `languageExplicit` unchanged.

**Validates: Requirements 2.8**

### Property 4: Malformed or wrong-version input always falls back to the English default

For any string that is not valid JSON, or is valid JSON that is not a record, or is a record whose `version` is not `1`, `parsePreferences` SHALL return a `Preferences` value equal to `createDefaultPreferences()`'s shape with `language: 'en'`.

**Validates: Requirements 2.9**

### Property 5: Translation tables never mix languages

For every World and App string lookup introduced or touched by this spec (`worldStrings.ts`'s document/turntable/fallback/capture tables, `InteractionPrompt`'s `PROMPTS`, `src/ui/strings.ts`, `src/ui/flowStrings.ts`), and for the fixed set of curated English-only marker substrings collected per table (e.g. "Press", "Pick up", "Use the", "to use", "to read", "to search"), calling the lookup with `language: 'es'` for any valid key SHALL produce a string containing none of that table's English-only markers, and calling it with `language: 'en'` SHALL produce a string equal to the pre-existing English text.

**Validates: Requirements 3.1, 3.2, 3.7**

### Property 6: EN/ES tables are structurally identical

For every translated table added or extended by this spec, the set of keys in the English table SHALL equal the set of keys in the Spanish table; for every `ArchiveDocument`-shaped entry, the number of `pages` SHALL match between languages, and for each page index the number of `blocks` and, for each block index, the number of `lines` SHALL match between languages.

**Validates: Requirements 3.6**

### Property 7: Every pickup sits flush on its declared surface

For each entry in `PICKUP_PLACEMENT`, the absolute difference between `bottomY` and `surfaceTopY(surfaceId)` SHALL be at most 0.002, and the entry's `box` (x/z) SHALL lie fully inside the surface prop's `box`.

**Validates: Requirements 4.3, 4.4**

### Property 8: Every pickup's surface is an allowed kind for its role

For each tape entry in `PICKUP_PLACEMENT`, `surfaceId` SHALL name a prop of kind `'shelf'`, `'furniture'` (filing cabinet) or `'station'` (media console); for each token entry, `surfaceId` SHALL name a prop of kind `'furniture'`, `'desk'` or `'detail'` (crate).

**Validates: Requirements 4.5, 4.6**

### Property 9: A shelf-mounted tape never overlaps a book or slipcase instance

For each `PICKUP_PLACEMENT` entry whose `surfaceId` is a shelf (`shelf-a`, `shelf-b`), the entry's `box` SHALL not intersect the AABB of any `BookInstance` produced by `shelfContents(surfaceId, ...)` for the level the tape sits on.

**Validates: Requirements 4.7**

### Property 10: No two pickups overlap

For every pair of distinct entries in `PICKUP_PLACEMENT`, their `box` values SHALL not intersect in x/z.

**Validates: Requirements 4.8**

### Property 11: Interactable wiring traces to the placement table

For each pickup id, the matching entry of `INTERACTABLE_DEFS` SHALL have `anchor` equal to the x/z centre of `PICKUP_PLACEMENT[id].box`, `collider` equal to the surface prop's `box`, and `height` equal to `PICKUP_PLACEMENT[id].topY`.

**Validates: Requirements 4.9**

### Property 12: Every pickup is reachable and targetable

For each pickup id, there SHALL exist at least one cell in `reachableCells(ROOM.start)` and at least one yaw such that `selectInteractionTargetAll` called from that cell and yaw returns `{ type: 'prop', prop.id: id }`.

**Validates: Requirements 4.10**

### Property 13: A pickup's surface is never itself walkable

For each `PICKUP_PLACEMENT` entry, no cell in `reachableCells(ROOM.start)` SHALL have its centre, expanded by `PLAYER_RADIUS`, overlapping the surface prop's `box`.

**Validates: Requirements 4.11**

### Property 14: The CRT and the VCR resolve to one Station from every eligible pose

For any player position and yaw within `INTERACTION_RANGE` and `INTERACTION_CONE_DEG` of the `vhs` Station anchor, with no occluding Collider between them and no collectible prop targeted at that aim (pickups near the console keep priority, preserving Requirement 5.13), `selectInteractionTargetAll` SHALL return `{ type: 'station', station.id: 'vhs' }`.

**Validates: Requirements 5.1, 5.2**

### Property 15: The unified VHS prompt is constant across language and tape-collection state

For any `GameState`-derived tape-collection condition and for each `Language`, the prompt text for a `vhs`-Station target SHALL equal `PROMPTS[language].vhs`, independent of whether any tape has been collected.

**Validates: Requirements 5.3, 5.4**

### Property 16: E and F each open the VHS Station exactly once per press, independently

For any `ModeState` with `mode !== 'inspecting'` and for each key in `{ KeyE, KeyF }`, dispatching a `KEY_DOWN` for that key with `targetIsVhsStation: true` SHALL produce exactly one `CALL_ON_INSPECT` effect and set that key's own repeat guard; a subsequent repeated `KEY_DOWN` for the same key before its `KEY_UP` SHALL produce no additional `CALL_ON_INSPECT` effect; a `KEY_DOWN` for the other key in the same state SHALL still produce its own `CALL_ON_INSPECT` effect (the guards are independent).

**Validates: Requirements 5.5, 5.6, 5.7**

### Property 17: Opening the VHS Station without a collected tape always names the next tape

For any `GameState` for which `deckOptions(state)` is empty, calling the App's `interact('vhs')` SHALL set the notice detail to a string containing the localized Empty_Deck_Message head text and the act number (as "01", "02" or "03") of the first tape for which `canCollectTape(state, tapeId)` is true.

**Validates: Requirements 5.8**

### Property 18: Opening the VHS Station with a collected tape always opens the shelf

For any `GameState` for which `deckOptions(state)` is non-empty, calling the App's `interact('vhs')` SHALL open the `'vhs'` station panel showing the tape shelf (not the empty-deck notice).

**Validates: Requirements 5.9**

## Testing Strategy

**Unit / example tests** (new or updated):
- `src/styles.css` text assertions: no marker lines, exactly one `.fineprint` rule with the `main` values, every listed HEAD-only selector present, balanced braces (new small test file, e.g. `src/styles.conflict.test.ts`, reading the file as raw text via `?raw` import like `boundary.test.ts` does).
- `createDefaultPreferences()` returns `language: 'en'`; a static source-text check (reusing the `stripComments`/raw-import technique from `boundary.test.ts`) that no file under `src/` contains `navigator.language` or `navigator.languages`.
- `usePreferences`/`PlayScreen` integration: clicking ESPAÑOL then ENGLISH round-trips `languageExplicit`.
- `document.documentElement.lang` regression test after the default flip.
- Example test: proper nouns (`SNAKE.EXE`, `KV-1996`, etc.) appear unchanged in both language outputs.
- Example test: `WorldOverlay`/`WorldScene` re-renders its visible text when the `language` prop changes, without unmount.
- `git diff --stat` / direct `read_file` comparison in the final checkpoint task to confirm `package.json`, `package-lock.json`, `vite.config.ts` and `src/core/contracts.ts` are untouched (manual check, not an automated test).
- Example/integration test: collecting a tape then calling `interact('vhs')` opens the shelf listing that tape (end-to-end sequence through `App.tsx`).

**Property-based tests** (minimum 100 iterations each, using the project's existing deterministic-generator style — `fast-check` is not currently a dependency, so generators are hand-rolled small pure functions over bounded integer/string ranges, consistent with existing property-style tests such as `targeting.bench.test.ts` and `inputMode.prop.test.ts`):
- Properties 1–4 (`src/ui/preferences.test.ts`): generate arbitrary language/explicit/boolean/garbage-string inputs.
- Property 5–6 (`src/world/logic/worldStrings.test.ts`, new): iterate every table key.
- Properties 7–13 (`src/world/layout/roomLayout.test.ts`, extended): iterate the six `PICKUP_PLACEMENT` entries and pairs; property 12/13 additionally sample `reachableCells` output.
- Property 14 (`src/world/logic/targeting.test.ts`, extended): sample random positions/yaws in range/cone of the `vhs` anchor.
- Property 15 (`src/world/overlay/InteractionPrompt.test.ts`, extended or new): sample both languages against both tape-collection states.
- Property 16 (`src/world/logic/inputMode.prop.test.ts`, extended): sample mode/key/repeat sequences, mirroring the existing F-only tests now generalized to `{E, F}`.
- Properties 17–18 (`src/App.test.ts`, extended): sample `GameState.collectedTapes`/`discoveredClues` subsets via the existing `ACT_LINKS` fixture data.

Each property test tags itself per the project convention:
**Feature: premerge-polish, Property N: <title>**
