# Design Document

## Overview

Four small changes in TypeScript and React. Details of existing files are unknown to this spec; each task begins by reading the named files ("verify in code during task N"). No contract changes, no new geometry, lights or textures, and no dependency changes.

## Architecture

- `src/world/logic/targeting.ts`: pure targeting math. It stays free of `ui`, `memories`, `arcade` and `core/cabinetStatus` imports.
- `src/ui/flowStrings.ts`: pure EN/ES string helpers, including `cabinetStatusLabel`.
- `src/ui/CabinetMenu.tsx`: presentational overlay. It receives all data and callbacks as props from `src/App.tsx`.
- `src/App.tsx`: the integration point. It decides whether E opens the menu, and it calls the existing launch flow on Start.
- CSS: `src/styles.css`, `src/ui/ui.css`, `src/world/overlay/world.css`.

## Components and Interfaces

### 1. Targeting (verify in code during task 1)

Hypothesis from the user: under 0.9 m, the downward pitch from eye 1.6 m to a shelf at about 1.12 m leaves the 20° cone. The task samples real numbers before editing. Candidate causes, checked in order:

1. Cone test uses pitch, which a yaw-only test would avoid.
2. Anchor lateral offset puts the anchor outside the yaw cone at short range.
3. Line of sight is blocked by the prop's own support collider or a neighbour.
4. Range is measured from the anchor and not the prop footprint.

The fix follows the confirmed cause. For example, if pitch is the cause, the angular test uses yaw only, with a minimum-distance guard of 0.2 m and a maximum of 2.0 m. The couch must still not prompt at ±30° yaw from mid-room. `TARGETING_OCCLUDERS` and desk-lamp priority stay as they are.

### 2. Cabinet labels

`cabinetStatusLabel` keeps its signature (verify in code during task 2). It gains the friend name via a local table:

```ts
const FRIEND = { snake: { en: 'Maya', es: 'Maya', fem: true }, /* leo: LAST EXIT, sam: DEAD FREQUENCY */ };
```

Reason text comes from a `LockReason` switch, with `<previous cabinet>` filled from the existing cabinet display name. Tape number `0N` comes from the existing tape id. Spanish rescued form uses `rescatada` for Maya and `rescatado` for Leo and Sam. Unlocked, unrescued is `Aún sin rescatar`, which has no gender.

### 3. HUD stacks (verify in code during task 3)

Top_Stack is one container in the App shell, or in the world overlay if the components live there. It holds the banner, station notice and pointer-lock hint as flex children, so none uses its own absolute offset:

```css
.hud-top-stack { position: fixed; top: 12px; left: 50%; transform: translateX(-50%);
  display: flex; flex-direction: column; align-items: center; gap: 8px; }
```

Bottom_Stack is the same pattern anchored at the bottom with a gap and explicit z-index: toasts above the prompt, Overlays above both. The pointer-lock hint is rendered only when no Overlay is open. App already knows overlay state, so it is passed down as a prop. If the world overlay cannot take props, the hint is hidden with a class on the shell.

### 4. Cabinet menu

Props: `cabinetId`, `friendName`, `statusLabel`, `summary`, `tokens`, `language`, `reducedDistortion`, `onStart`, `onBack`. Start gets `autoFocus` on mount. A keydown handler maps Escape to `onBack`. Enter activates the focused button natively.

In App, the cabinet interaction handler checks unlocked status. If unlocked, it sets `menuCabinetId` and does not launch. `onStart` clears it and calls the existing launch function, so token spend is untouched. `onBack` only clears it. Locked cabinets take the existing path. Summaries live in `flowStrings.ts`, with an honest "not implemented yet" line for any cabinet without a playable minigame (verify in code during task 4). A short handoff note is appended to `src/arcade/README.md`.

## Data Models

No new persistent state. `menuCabinetId: StationId | null` is local React state in App. No reducer, event or contract change.

## Error Handling

- Unknown cabinet id or LockReason falls back to a generic label, and a test covers it.
- Menu rendering with a cabinet that is no longer unlocked closes the menu.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system.*

### Property 1: Straight-ahead targeting in range

For any player position and yaw, and any prop whose anchor lies directly ahead at a distance from 0.2 m to 2.0 m with no occluder in between, the Targeting_System selects that prop.

**Validates: Requirements 1.2**

### Property 2: Peripheral props are not targeted

For any mid-room position and any prop at 30° or more off yaw, the Targeting_System selects no target for it.

**Validates: Requirements 1.3**

### Property 3: Label contains friend name and state text

For any cabinet, language and status, `cabinetStatusLabel` contains the Friend_Mapping name and the template text for that status.

**Validates: Requirements 2.1, 2.2, 2.3, 2.5**

### Property 4: Menu Back spends nothing

For any cabinet and token count, activating Back or Escape leaves the token count unchanged.

**Validates: Requirements 4.5**

## Testing Strategy

- Unit tests with the code; property tests (min 100 runs) for Properties 1–4 using the project's existing PBT library (verify in code during task 1).
- Example tests: the exact EN/ES strings, Start focus on open, Enter activates, locked cabinet does not open the menu, and the pointer-lock hint is hidden while an Overlay is open.
- CSS stack and z-index are checked by a stylesheet-text test only if existing tests do that already. Otherwise they are verified by the build having zero `[css-syntax-error]` warnings.
- Final gate: typecheck, `npm test`, build.
