# Design Document

## Overview

This is a text-only content and documentation change. No new runtime module is introduced. The work edits string
literals in five existing pure data/logic files under `src/world/` (`logic/archiveDocuments.ts`,
`logic/worldStrings.ts`, `logic/propState.ts`, `overlay/WorldOverlay.tsx`, `overlay/turntableCatalog.ts`), adds
assertions to their existing test files (and one new small test file for the cross-cutting title/token checks),
updates three documentation files, and changes one line of `.github/workflows/ci.yml`. The language is
TypeScript (the workspace's dominant and only language), matching the existing module conventions: pure data
modules with no React/DOM import, tested with Vitest.

No component is added, moved, or given a new public interface. `archiveDocumentText()`, `localizeArchiveDocument()`
and the other existing exports keep their current signatures; only the string values they return change.

## Architecture

```
src/world/logic/archiveDocuments.ts   (EN manual/note text - edit field values only)
src/world/logic/worldStrings.ts       (ES manual/note text + ES/EN chrome strings - edit field values only)
src/world/logic/propState.ts          (ES/EN prop prompt text - edit field values only, if touched)
src/world/overlay/WorldOverlay.tsx    (DEFAULT_WORLD_HUD / _ES controlsLines - edit field values only)
src/world/overlay/turntableCatalog.ts (unaffected by control-binding fixes; only touched if a stale title slipped in)
src/world/logic/worldTextAudit.test.ts (NEW: cross-cutting title-ban + key-token-parity property tests)
src/world/logic/archiveDocuments.test.ts   (existing; extend with example assertions)
src/world/logic/worldStrings.test.ts       (existing; extend with example assertions)
README.md, src/world/README.md, docs/THIRD_PARTY_ASSETS.md  (prose edits)
.github/workflows/ci.yml              (one-line edit)
```

No file moves, no import-graph changes, no new cross-module dependency. `src/world/logic/worldTextAudit.test.ts` is
a test-only file; it imports only from `archiveDocuments.ts`, `worldStrings.ts`, `propState.ts` and
`overlay/WorldOverlay.tsx` default tables, all already peers inside `src/world/`, so it respects the "no import
across peer modules" rule by staying inside `world/`.

## Components and Interfaces

### Content edits (no interface change)

**`archiveDocuments.ts` (English source of truth)**
- `manual-snake` page 1 `CONTROLS` block: confirm/clarify "arrow keys or W A S D" wording (already correct per
  `src/arcade/games/snake/snakeSession.ts` `SNAKE_KEY_BINDINGS`); add one clause in an existing block connecting
  SNAKE.EXE to Maya and one clause hinting that listening matters, grounded in `src/arcade/games/snake/audioCues.ts`
  (`CAPTION_WARNING`, `CAPTION_HEARTBEAT`, `CAPTION_STATIC`, `CAPTION_DISTORTION`, `CAPTION_INTERFERENCE` — real
  cues, so prose may say the cabinet plays a warning tone, a heartbeat, static and a burst of interference, never
  more).
- `manual-maze` page 1 `CONTROLS` block: replace "Walk with the arrow keys or W A S D." with the real LAST EXIT
  bindings from `unknownOpponentController.ts` (`UO_KEY_BINDINGS`-equivalent table at lines ~120-135): `KeyA`/
  `ArrowLeft` left, `KeyD`/`ArrowRight` right, `KeyW`/`ArrowUp` jump, `KeyJ`/`KeyZ`/`Digit1` quick, `KeyK`/`KeyX`/
  `Digit2` heavy, `KeyL`/`KeyC`/`Digit3` block, plus "Press Escape to exit." Add a clause connecting LAST EXIT to
  Leo (already implied by the existing lore in `memoryCatalog.ts` tape 02) and a clause hinting at listening,
  grounded in the real audio cues (`src/arcade/games/unknownOpponent/audioCues.ts`: footsteps, heartbeat, block,
  jump, landing, dodge, counter-ready/hit, enemy-attack low/high, transform — the manual may say listen for the
  enemy's footsteps and for a telegraphed attack, nothing more specific than the real cue set).
- `manual-frequency` page 1 `CONTROLS` block: replace "Repeat each tone on the cabinet panel, in order." wording
  with the real DEAD FREQUENCY bindings from `deadFrequencyController.ts` (`DF_KEY_BINDINGS`): drag the knob, or
  `KeyA`/`ArrowLeft` and `KeyD`/`ArrowRight` to tune by `tuningStep` (Shift held = `tuningLargeStep`), `KeyW`/
  `ArrowUp` and `KeyS`/`ArrowDown` to fine-tune by exactly 1 Tuning_Unit (0.1 MHz, per `FINE_TUNING_STEP` and the
  existing manual spec pill "CARRIER 89.4 MHz"), plus "Press Escape to exit." Add a clause connecting DEAD
  FREQUENCY to Sam and the 89.4 MHz carrier (already present) and a clause hinting at listening, grounded in real
  cues (`heartbeat`, `bell`, `beep`, `melody` tones and the gaps between them — already stated — plus the existing
  "listen for the gaps" line, extended to mention the tones announcing Sam if that is accurate to
  `narrativeAudio.ts`/`dialogue.ts`; otherwise keep the existing gap-listening clause unchanged).
- `desk-notebook` / a counter note: add one sentence (or extend an existing block) stating that the FOR J. box and
  ARCHIVE-09 are both needed to hear what FOR J. said, consistent with `core/progression.ts`
  `secretRequirementsMissing` (box + 3 Polaroids + all arcades) and `memoryCatalog.ts`'s `archivists-truth` ending
  text. This must not invent a new location or object; it narrates the existing `SECRET_BOX_ID` / `archive-09` /
  `ARCHIVE-10: MAYA` label chain already present in `archiveDocuments.ts`/`memoryCatalog.ts`.

**`worldStrings.ts` (Spanish source of truth + EN/ES chrome)**
- `ARCHIVE_DOCUMENTS_ES['manual-maze']` and `['manual-frequency']` `CONTROLES` blocks: mirror the English binding
  text with the Spanish key-token convention already used in the codebase (`WASD o flechas`, `Mayús` for Shift,
  `Esc` for Escape), keeping line/heading/highlight counts identical to the English page per the existing
  structural-parity test (`worldStrings.test.ts`, Property 6).
- Any new EN clauses added to notebook/manual lore get a matching new Spanish line in `ARCHIVE_DOCUMENTS_ES` with
  the same block/line position, preserving `WORLD_PROPER_NOUNS` usage (Maya, Leo, Sam, FOR J., MHz, etc. stay
  identical tokens in both languages, per the existing "proper nouns" test group).

**`overlay/WorldOverlay.tsx`**
- `DEFAULT_WORLD_HUD.controlsLines` and `DEFAULT_WORLD_HUD_ES.controlsLines`: no binding is removed or renamed;
  verified unchanged against Requirement 2.7 (this file is edited only if the audit finds a drift; current content
  already matches the shipped bindings for world movement, so the expected diff here is zero or near-zero).

**`docs/THIRD_PARTY_ASSETS.md`**
- In the table's "Game" column, rows that currently read `UNKNOWN OPPONENT` for a LAST EXIT asset may become
  `LAST EXIT (UNKNOWN OPPONENT)`. The asset path column (`unknown-opponent/*.wav`), license column (`CC0 1.0`),
  source URL and uploader name are untouched byte-for-byte.

**`README.md` / `src/world/README.md`**
- Scan for a *current-tense* claim that LAST EXIT is called "SHADOW FIGHT" or that mouse look is unsmoothed/1:1;
  the `src/world/README.md` "Task 31" section narrates *historical* superseded behavior ("Originally a mouse delta
  was applied 1:1...") and stays as-is, since it is dated project history, not a claim about current behavior.
  README.md's "Controls Quick Reference" (`W A S D` / Arrow Keys: world navigation) is accurate and stays
  unchanged per the user's explicit note.

**`.github/workflows/ci.yml`**
- Single line change: `- run: npm test` becomes `- run: npm test -- --maxWorkers=2`. No other line changes.

### New test file: `src/world/logic/worldTextAudit.test.ts`

Pure Vitest file, no React import. Responsibilities:
1. Collect every structured English and Spanish string from `ARCHIVE_DOCUMENTS`, `ARCHIVE_DOCUMENTS_ES`,
   `DEFAULT_WORLD_HUD`/`DEFAULT_WORLD_HUD_ES` (`WorldOverlay.tsx`), and `propPromptText` outputs, tagged by its
   field role (`tag`, `title`, `status`, `specs[].label`, `specs[].value`, `blocks[].heading` versus
   `blocks[].lines[]` prose).
2. Assert the title-ban property (Requirement 1, Property 1 below).
3. Assert per-manual required key tokens (Requirement 2.1-2.6) as parametrized example tests over the three fixed
   manual ids and the two fixed languages.
4. Assert EN/ES key-token parity (Requirement 4.1, Property 2 below) over a declared table of (English line,
   Spanish line) pairs for the three manuals' `CONTROLS` blocks.
5. Assert the FOR J./ARCHIVE-09 dependency sentence is present in both languages (Requirement 3.5) by checking the
   relevant note id's text in each language for the required concept tokens (`FOR J.`, `ARCHIVE-09`/`Archivo 09`,
   and a "both"/"ambas" token).

```typescript
// src/world/logic/worldTextAudit.test.ts (excerpt)
import { describe, expect, it } from 'vitest';
import { ARCHIVE_DOCUMENTS, archiveDocumentText, READABLE_IDS } from './archiveDocuments';
import { ARCHIVE_DOCUMENTS_ES, localizeArchiveDocument } from './worldStrings';

const STALE_TITLE = /shadow fight|unknown opponent/i;

/** Every field of a document, tagged by whether it may contain free prose or must be a short label. */
function fieldsOf(doc: ReturnType<typeof localizeArchiveDocument>): Array<{ role: 'label' | 'prose'; text: string }> {
  const out: Array<{ role: 'label' | 'prose'; text: string }> = [
    { role: 'label', text: doc.tag },
    { role: 'label', text: doc.title },
    { role: 'label', text: doc.status },
  ];
  if (doc.statusLine) out.push({ role: 'label', text: doc.statusLine });
  for (const s of doc.specs) out.push({ role: 'label', text: s.label }, { role: 'label', text: s.value });
  for (const p of doc.pages) for (const b of p.blocks) {
    out.push({ role: 'label', text: b.heading });
    for (const line of b.lines) out.push({ role: 'prose', text: line });
  }
  return out;
}

describe('Property 1: no stale cabinet title in a label field, in either language', () => {
  it.each([...READABLE_IDS])('document %s', (id) => {
    for (const language of ['en', 'es'] as const) {
      for (const field of fieldsOf(localizeArchiveDocument(id, language))) {
        if (field.role === 'label') expect(field.text).not.toMatch(STALE_TITLE);
      }
    }
  });
});
```

## Data Models

No new data model. `DocBlock`, `DocPage`, `DocSpec`, `ArchiveDocument` (in `archiveDocuments.ts`) and
`EsBlockText`, `EsDocumentText` (in `worldStrings.ts`) keep their existing shapes; only the string values inside
existing instances change.

## Error Handling

Not applicable: this is static string content with no runtime branching introduced. Existing fallback behavior
(e.g. `propPromptText` returning `''` for a non-readable id) is unchanged.

## Correctness Properties Prework

Prework analysis was completed with the `prework` tool before writing the properties below.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system —
essentially, a formal statement about what the system should do. Properties serve as the bridge between
human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: No stale cabinet title in a label field

For any readable document id and any language ('en' or 'es'), every label-role field of that document (tag, title,
status, statusLine, spec label, spec value, block heading) does not match "SHADOW FIGHT" or "UNKNOWN OPPONENT"
case-insensitively.

**Validates: Requirements 1.1, 1.2, 1.4**

### Property 2: English/Spanish control-key token parity

For any declared (English Control_Line, Spanish Control_Line) pair drawn from the three Manual_Document `CONTROLS`
blocks, the set of key tokens extracted from the English line (WASD, arrow-key names, letter keys, "Shift",
"Escape", numeric MHz steps) has a corresponding, consistently translated token in the Spanish line (for example
"WASD" stays "WASD", "Arrow keys" maps to "flechas", "Shift" maps to "Mayús", "Escape"/"Esc" stays "Esc").

**Validates: Requirements 2.1, 2.2, 2.4, 2.6, 4.1, 4.6, 4.7**

## Testing Strategy

**Unit/example tests** (added to `archiveDocuments.test.ts`, `worldStrings.test.ts`, and the new
`worldTextAudit.test.ts`):
- `manual-snake` controls text contains "WASD" and "Arrow keys" (EN) / "WASD" and "flechas" (ES).
- `manual-maze` controls text contains all of: A/D-or-Left/Right, W-or-Up jump, J/Z/1 quick, K/X/2 heavy, L/C/3
  block, and does **not** contain a bound S/Down action, in both languages.
- `manual-frequency` controls text contains: drag-the-knob, A/D-or-Left/Right tune, Shift-for-larger-steps,
  W/S-or-Up/Down fine-tune "0.1 MHz", in both languages, and does not contain any other fine-tune step value.
- Every Manual_Document's controls text contains "Escape" (EN) / "Esc" (ES) paired with "exit"/"salir".
- `manual-snake` text contains "Maya"; `manual-maze` text contains "Leo"; `manual-frequency` text contains "Sam"
  and "89.4 MHz" (already present; re-asserted after edits).
- Each manual's text contains a listening-cue hint token ("listen"/"escuch...") in both languages.
- The desk-notebook (or counter note) text contains "FOR J." and "ARCHIVE-09"/"Archivo 09" and a "both"/"ambas"
  token, in both languages.
- `README.md`, `src/world/README.md`, `docs/THIRD_PARTY_ASSETS.md` raw text (via `import.meta.glob` with `?raw`,
  mirroring the existing `narrativeEvaluator.test.ts` pattern) does not match `/SHADOW FIGHT/i` as a heading or
  table entry.
- `docs/THIRD_PARTY_ASSETS.md` keeps every existing license URL, uploader name and CC0 1.0 string verbatim
  (snapshot-style exact-substring checks against the known rows).
- `.github/workflows/ci.yml` raw text contains the exact line `- run: npm test -- --maxWorkers=2` and no other
  line differs from the current file (checked by the implementer via direct read/diff during the task, since this
  YAML file is not imported by the app and is outside the Vitest module graph).

**Property tests** (new `worldTextAudit.test.ts`, Properties 1 and 2 above): run with the project's standard
`it.each` parametrization over the small fixed id/language sets described in Testing Strategy, which is the
existing idiom used by `archiveDocuments.test.ts` and `worldStrings.test.ts` (both files already use `it.each` over
`READABLE_IDS` and both languages instead of a randomized generator, because the input domain here is a small
closed set of documents and languages, not an open-ended value space).

**Regression / non-regression (run unchanged, not modified)**:
- `src/world/logic/archiveDocuments.test.ts`, `src/world/logic/worldStrings.test.ts` existing structural-parity
  assertions (page/block/line counts, EN/ES structural identity, proper-noun occurrence counts) must keep passing
  with the new string values, proving Requirement 4.2-4.3 without new property code.
- `src/world/scene/proceduralTextures.test.ts`, `src/world/scene/tapeBeacon.test.ts`,
  `src/world/scene/pickupVisibility.test.ts`, `src/world/boundary.test.ts` run unmodified to prove the 3D budget
  and import-boundary rules are untouched (Requirement 6.4).
- `npm run typecheck` and `npm run build` run to prove no type or bundling regression.
