# Design Document: Last Exit Rename and Controls

## Overview

This is a text-content change across three authorized modules (`src/ui`, `src/arcade`, `src/memories`) plus `src/world` test fixtures, with no change to persisted identifiers, contracts, or build configuration. The work has two independent axes:

1. **Naming unification**: collapse every player-visible spelling of the second cabinet's name down to `LAST EXIT` (`Última Salida` in Spanish contexts where the game already translates titles, though the canonical in-game marquee/label stays `LAST EXIT` literally in both languages per the existing `ATTRACT_BANNERS` and `label.shadow` pattern — see Decision below).
2. **Control text accuracy**: replace stale control descriptions for all three cabinets with the key sets the engines actually read.

No new runtime logic, no new components, no new persisted fields. Changes are confined to string literals inside existing frozen tables (`flowStrings.ts`, `uoText.ts`, `memoryCatalog.ts`, `narrativeText.ts`), a few comments/docs, and the tests that assert on those strings.

### Decision: literal `LAST EXIT` in both languages

The codebase already renders the English title `LAST EXIT` verbatim inside Spanish strings (e.g. `es.arcade.label.shadow` currently reads `'LAST EXIT / SHADOW FIGHT'`, not a translated phrase). This matches the in-world fiction: the cabinet marquee is physical signage, not narrated dialogue. The design keeps this convention — `LAST EXIT` is the literal marquee/label text in **both** `en` and `es` tables. Only sentences *around* the name (e.g. "Locked — complete ___ first") stay translated. `uoText.ts`'s `statusReady`/`canvasLabel`/`groupLabel` (screen-reader text, not marquee) already say "Última Salida" in `es`; those stay as spoken Spanish since they are narrated accessibility text, not signage.

## Architecture

No architectural change. Edits stay inside existing module boundaries:

- `src/ui/flowStrings.ts`, `src/ui/CabinetMenu.tsx` (read-only consumer, no string changes expected), `src/ui/ArcadeCabinets.tsx` (comments only), `src/ui/CabinetEmblem.tsx` (comments only, already correct per grep).
- `src/memories/fragments/memoryCatalog.ts`, `src/memories/fragments/narrativeText.ts`, `src/memories/minigames/shadowFight.ts` (doc comment only).
- `src/arcade/games/unknownOpponent/uoText.ts`, `src/arcade/games/unknownOpponent/renderer.ts` (only if `CONTROLS_HINT`/wrap width needs adjustment), `src/arcade/README.md`.
- `src/world/layout/navigation.test.ts`, `src/world/overlay/InteractionPrompt.test.ts` (test fixture strings only).
- Corresponding test files for every module above.

## Components and Interfaces

No public interface changes. The shape of `FlowStrings`, `UoTextTable`, `MemoryCatalogEntry`, and `NarrativeTextTable` is unchanged; only string *values* change. `ArcadeCabinet.tsx` keeps rendering `tx.title` as the sole header text (confirmed: no existing subtitle slot), so Requirement 2.5 is satisfied by construction — no new slot is added.

## Data Models

No schema change. Representative before/after values:

```ts
// src/ui/flowStrings.ts (en)
label: { snake: 'SNAKE.EXE', shadow: 'LAST EXIT', dead: 'DEAD FREQUENCY' },
signal: { snake: '...', shadow: 'Anomaly in LAST EXIT', dead: '...' },
lockedBy: (act) => act === 2 ? '... SNAKE.EXE ...' : '... complete LAST EXIT first (Leo\u2019s memory)',
lore: { shadow: 'LAST EXIT is corrupted. It projects your silhouette ...' },
help: {
  snake: 'Recover all 10 tape fragments. WASD or the Arrow keys steer. Walls, your own tail and the red ghost trail end the run.',
  shadow: 'Fight the unknown opponent. A/D or \u2190/\u2192 move, W or \u2191 jump, J/Z/1 quick, K/X/2 heavy, L/C/3 block. A block or a low dodge opens a counter window.',
  dead: 'Drag the knob or use A/D or \u2190/\u2192 to tune (Shift for big steps); W/S or \u2191/\u2193 fine-tune by 0.1 MHz. Hold Space on the signal until it locks.',
},

// src/ui/flowStrings.ts (es) — mirrors above with Spanish sentences, literal LAST EXIT token kept
help: {
  snake: 'Recupera los 10 fragmentos de cinta. WASD o las flechas dirigen. Los muros, tu propia cola y el rastro fantasma rojo acaban la partida.',
  shadow: 'Pelea contra el oponente desconocido. A/D o \u2190/\u2192 mover, W o \u2191 saltar, J/Z/1 r\u00e1pido, K/X/2 fuerte, L/C/3 bloquear. Un bloqueo o una esquiva baja abre una ventana de contraataque.',
  dead: 'Arrastra la perilla o usa A/D o \u2190/\u2192 para sintonizar (Shift para pasos grandes); W/S o \u2191/\u2193 ajusta fino en 0.1 MHz. Mant\u00e9n Espacio sobre la se\u00f1al hasta que se fije.',
},

// src/arcade/games/unknownOpponent/uoText.ts (en)
title: 'LAST EXIT',
statusReady: 'Last Exit. Press Enter to start. WASD or Arrows move and jump, J/Z/1 quick attack, K/X/2 heavy attack, L/C/3 block, Escape exits.',
canvasLabel: 'Last Exit arena. Press Enter to start. WASD or Arrows move and jump, J/Z/1 quick attack, K/X/2 heavy attack, L/C/3 block, Escape exits. Health, phase and status are announced below.',

// src/memories/fragments/memoryCatalog.ts
gameName: 'LAST EXIT',

// src/memories/fragments/narrativeText.ts
'tape-002:clue': { en: 'LAST EXIT', es: 'LAST EXIT' },
```

## Error Handling

Not applicable — no new failure modes. Existing `validateConfig`-style guards are untouched. The only risk is a canvas layout regression if the new `controlsHint` string is longer than the old one; this is mitigated by reusing the existing `wrapHint` function unchanged (Requirement 5.3/5.4), which already compresses any overlength segment via the draw call's `maxWidth` parameter.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — a formal statement about what the system should do.*

### Property 1: No legacy name leaks into Flow_Strings

For any string value reachable by flattening the `en` or `es` table returned by `getFlowStrings`, that string does not contain `SHADOW FIGHT` (case-insensitive) unless the surrounding context is itself the literal token `LAST EXIT`, and does not contain the doubled pattern `LAST EXIT / LAST EXIT` or `LAST EXIT // LAST EXIT`.

**Validates: Requirements 1.1, 1.2, 1.5, 1.6, 6.2**

### Property 2: No legacy title leaks into UO_Text

For any string value reachable by flattening the `en` or `es` table returned by `uoText`, excluding the fields `groupLabel`, `canvasLabel`, and `statusReady`, that string does not contain `UNKNOWN OPPONENT` or `OPONENTE DESCONOCIDO` (case-insensitive).

**Validates: Requirements 2.4**

### Property 3: Cabinet control text covers every required key token

For any cabinet kind in `{snake, shadow, dead}`, for any language in `{en, es}`, for any field in `{help, controls}` (and, for `shadow`/`dead` on `uoText`, `{statusReady, canvasLabel}`), the rendered control string contains every key token required for that cabinet (snake: `WASD` and an arrow-key marker; shadow: a move marker, a jump marker, `J`/`Z`/`1`, `K`/`X`/`2`, `L`/`C`/`3`; dead: a drag/knob marker, a tune marker, `Shift`, a fine-tune marker, `0.1`).

**Validates: Requirements 4.1, 4.2, 4.3, 4.4, 5.1**

### Property 4: `statusReady` and `canvasLabel` key sets agree

For any language in `{en, es}`, the set of control key tokens extracted from `uoText(language).statusReady` equals the set of control key tokens extracted from `uoText(language).canvasLabel`.

**Validates: Requirements 5.1, 5.2**

### Property 5: Cabinet menu renders the Flow_Strings control text it was given

For any cabinet kind in `{snake, shadow, dead}`, for any language in `{en, es}`, rendering `CabinetMenu` with that kind and language produces DOM text that includes the exact `controls[kind]` string (or the `compact[kind]` control text, for kinds that define it) from `getFlowStrings(language)`.

**Validates: Requirements 4.5**

## Testing Strategy

**Unit tests** (exact fixed values, one or few inputs):
- `memoryCatalog.ts` act-2 entry `gameName === 'LAST EXIT'`.
- `narrativeText.ts` entry `'tape-002:clue'` equals `{ en: 'LAST EXIT', es: 'LAST EXIT' }`.
- `uoText('en').title === 'LAST EXIT'` and `uoText('es').title === 'LAST EXIT'`.
- `ArcadeCabinet` render shows `LAST EXIT` as the marquee text, for `en` and `es`.
- `renderer.ts` ready-screen draw includes `LAST EXIT` as a `fillText` op, for `en` and `es`.
- `wrapHint` applied to the new `en`/`es` `controlsHint` strings at the production canvas width (`600 - 24`) produces lines that, under the existing character-budget formula, each fit the width budget (regression check reusing the existing helper, not a new algorithm).
- Ready-screen render with the new hint produces the expected number of hint lines and keeps the title, hint lines, and "Press Enter" line at distinct, increasing y-coordinates (no overlap).
- Updated assertions in the test files named in Requirement 6.1 (`ArcadeCabinets.test.ts`, `CabinetMenu.test.ts`, `MemoryUnlockedCard.test.ts`, `flowStrings.test.ts`, `narrativeEvaluator.test.ts`, `minigames.test.ts`, `navigation.test.ts`, `InteractionPrompt.test.ts`, `renderer.test.ts`) switched from legacy strings to `LAST EXIT` and the new control text.

**Property tests** (Properties 1 to 5 above), minimum 100 iterations where the input domain is large enough to benefit from randomization; for the finite small domains (cabinet kind × language, 6 combinations) the property is still expressed as a universal statement but implemented as an exhaustive enumeration (`it.each` / nested loops over the finite set) rather than random sampling, since the whole domain is tractable to cover directly.

- Property 1 and Property 2 iterate over every string leaf of the respective frozen table (a fixed, enumerable set of leaves per language) — exhaustive enumeration, tagged as the property test.
- Property 3, 4, 5 iterate over the finite cross-product of `{kind} x {language} x {field}` — exhaustive enumeration.

Each property test is tagged **Feature: last-exit-rename-and-controls, Property N: {title}** and references its design property number in a comment.
