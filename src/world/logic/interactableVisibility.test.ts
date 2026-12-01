/**
 * arcade-loop-fixes 1.1, Property 3: a collected token is neither targetable nor rendered.
 * **Validates: Requirements 2.4**
 */
import { describe, expect, it } from 'vitest';
import propsSource from '../scene/Props.tsx?raw';
import { COLLIDERS, INTERACTABLE_DEFS, ROOM } from '../layout/roomLayout';
import { filterVisibleInteractables, visibleWorldTokenIds, WORLD_TOKEN_IDS } from './interactableVisibility';
import { selectInteractionTargetAll } from './targeting';

const subsets = (ids: readonly string[]): string[][] => ids.reduce<string[][]>((acc, id) => [...acc, ...acc.map((s) => [...s, id])], [[]]);
const yawToward = (from: { x: number; z: number }, to: { x: number; z: number }) => Math.atan2(-(to.x - from.x), -(to.z - from.z));

describe('collected tokens leave the world', () => {
  it('Property 3: for every set of collected ids, the interactable list contains none of them', () => {
    for (const collected of subsets(WORLD_TOKEN_IDS)) {
      const ids = filterVisibleInteractables(INTERACTABLE_DEFS, { collectedTokens: collected, availableTapes: [], boxAvailable: false }).map((d) => d.id as string);
      for (const id of collected) expect(ids).not.toContain(id);
      for (const id of WORLD_TOKEN_IDS.filter((t) => !collected.includes(t))) expect(ids).toContain(id);
    }
  });

  it('does not return a collected token from targeting, standing right in front of it', () => {
    const def = INTERACTABLE_DEFS.find((d) => d.id === 'token-couch')!;
    const pos = { x: def.anchor.x, z: 3.0 };
    const yaw = yawToward(pos, def.anchor);
    const pick = (defs: typeof INTERACTABLE_DEFS) => {
      const t = selectInteractionTargetAll(pos, yaw, ROOM.stations, defs, COLLIDERS);
      return t?.type === 'prop' ? t.prop.id : null;
    };
    expect(pick(filterVisibleInteractables(INTERACTABLE_DEFS, { collectedTokens: [] }))).toBe('token-couch');
    expect(pick(filterVisibleInteractables(INTERACTABLE_DEFS, { collectedTokens: ['token-couch'] }))).not.toBe('token-couch');
  });

  it('does not render a collected token', () => {
    expect(visibleWorldTokenIds([])).toEqual([...WORLD_TOKEN_IDS]);
    expect(visibleWorldTokenIds(['token-couch'])).toEqual(['token-filing-a', 'token-filing-b']);
    expect(visibleWorldTokenIds([...WORLD_TOKEN_IDS])).toEqual([]);
    expect(propsSource).toContain('visibleWorldTokenIds(collected)');
  });
});
