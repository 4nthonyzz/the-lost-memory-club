# Design Document

## Overview

Language: TypeScript (React). Both features reuse existing mechanisms: the friend targeting and prompt chip in `src/world`, and the transient Notice in the App shell. Locations are confirmed in code during each task. No new state, no contract changes, no `src/arcade/` edits.

## Architecture

- Friend lines: string table in `src/world/logic/worldStrings.ts` (EN and ES), keyed by friend id. The friend-targeting logic and `InteractionPrompt` read it. E on a friend sets a local, non-persistent message line. No Reducer event.
- FOR J. notice: the App shell detects the transition of the existing availability signal (for example `canCollectSecretBox`) from false to true between renders and raises the existing 3.5 s Notice. Reloading with the box already available gives no transition, so no notice.

## Components and Interfaces

```ts
type FriendId = 'maya' | 'leo' | 'sam';
function friendLine(id: FriendId, lang: 'en' | 'es'): string; // in worldStrings.ts
function didUnlockSecretBox(prev: boolean, next: boolean): boolean; // prev === false && next === true
```

Names are indicative. Match existing names found in code. `src/world` imports only `core/contracts`.

## Data Models

No persistent data changes. The message line is transient UI state.

## Error Handling

- Unknown friend id or language falls back to English.
- The first render of the App shell sets the previous value to the current one, so no notice fires on load.

## Testing Strategy

- Example tests: prompt chip strings for all three friends in EN and ES, E shows the line, F is inert, E dispatches nothing, and the notice text in both languages.
- Update `friendTargeting.test.ts` and `InteractionPrompt.friend.test.ts`.

## Correctness Properties

### Property 1: Unlock detection fires only on the false-to-true transition

For any pair of booleans (prev, next), `didUnlockSecretBox(prev, next)` is true if and only if prev is false and next is true.

**Validates: Requirements 2.1, 2.2, 2.3**

### Property 2: Every friend has a non-empty line in both languages

For any friend id and any language, `friendLine` returns a non-empty string.

**Validates: Requirements 1.3, 1.4**
