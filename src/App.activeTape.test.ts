// @vitest-environment node
/**
 * visual-camera-polish 2.1: App-shell wiring of the active tape, and its agreement with the world's tape visibility.
 * The shell is the only place allowed to know both the ui helper and the world filter.
 */
import { describe, expect, it } from 'vitest';
import {
  DEAD_FREQUENCY_GAME_ID,
  FIRST_TAPE_ID,
  SECOND_TAPE_ID,
  SHADOW_FIGHT_GAME_ID,
  SNAKE_GAME_ID,
  THIRD_TAPE_ID,
  type GameState,
} from './core/contracts';
import { createInitialState } from './core/gameReducer';
import { ACT_LINKS, canCollectTape } from './core/progression';
import { getActiveTapeId } from './ui/activeTape';
import { INTERACTABLE_DEFS } from './world/layout/roomLayout';
import { filterVisibleInteractables } from './world/logic/interactableVisibility';
import { beaconTargetId } from './world/scene/tapeBeacon';
import appSource from './App.tsx?raw';

const STATES: readonly GameState[] = [
  createInitialState(),
  { ...createInitialState(), collectedTapes: [FIRST_TAPE_ID] },
  { ...createInitialState(), collectedTapes: [FIRST_TAPE_ID], completedArcades: [SNAKE_GAME_ID] },
  { ...createInitialState(), collectedTapes: [FIRST_TAPE_ID, SECOND_TAPE_ID], completedArcades: [SNAKE_GAME_ID] },
  { ...createInitialState(), collectedTapes: [FIRST_TAPE_ID, SECOND_TAPE_ID], completedArcades: [SNAKE_GAME_ID, SHADOW_FIGHT_GAME_ID] },
  {
    ...createInitialState(),
    collectedTapes: [FIRST_TAPE_ID, SECOND_TAPE_ID, THIRD_TAPE_ID],
    completedArcades: [SNAKE_GAME_ID, SHADOW_FIGHT_GAME_ID, DEAD_FREQUENCY_GAME_ID],
  },
];

describe('active tape vs world tape visibility', () => {
  it.each(STATES.map((s, i) => [i, s] as const))('state %i: the beacon target is a visible, targetable world tape (or null)', (_i, state) => {
    const available = ACT_LINKS.filter((link) => canCollectTape(state, link.tapeId)).map((link) => link.tapeId);
    const visibleTapes = filterVisibleInteractables(INTERACTABLE_DEFS, { availableTapes: available })
      .filter((d) => d.kind === 'tape')
      .map((d) => d.id);
    const active = getActiveTapeId(state);
    if (active === null) {
      expect(visibleTapes).toEqual([]);
    } else {
      expect(visibleTapes).toContain(active);
      expect(available[0]).toBe(active);
      expect(beaconTargetId(active, available)).toBe(active);
    }
  });
});

describe('App wiring', () => {
  it('memoizes getActiveTapeId and passes activeTapeId to WorldScene', () => {
    expect(appSource).toContain("import { getActiveTapeId } from './ui/activeTape';");
    expect(appSource).toMatch(/const activeTapeId = useMemo\(\(\) => getActiveTapeId\(state\), \[state\.collectedTapes, state\.completedArcades\]\);/);
    expect(appSource).toContain('activeTapeId={activeTapeId}');
  });
});
