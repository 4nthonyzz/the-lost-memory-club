// rescued-friends task 2.1. Feature: rescued-friends, Property 1: flags mirror completed arcades.
import { describe, expect, it } from 'vitest';
import appSource from './App.tsx?raw';
import { DEAD_FREQUENCY_GAME_ID, SHADOW_FIGHT_GAME_ID, SNAKE_GAME_ID } from './core/contracts';
import { RESCUE_GAME_BY_FRIEND, deriveRescuedFlags } from './rescuedFriends';

const KNOWN = [SNAKE_GAME_ID, SHADOW_FIGHT_GAME_ID, DEAD_FREQUENCY_GAME_ID];
const NOISE = ['', 'snake', 'tape-001', 'SNAKE-001', 'snake-002', ' snake-001'];

/** Small deterministic generator (no new dependency): a linear congruential sequence. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

describe('deriveRescuedFlags', () => {
  it('maps snake-001 to maya, shadow-fight-001 to leo and dead-frequency-001 to sam', () => {
    expect(RESCUE_GAME_BY_FRIEND).toEqual({ maya: 'snake-001', leo: 'shadow-fight-001', sam: 'dead-frequency-001' });
    expect(deriveRescuedFlags(['snake-001'])).toEqual({ maya: true, leo: false, sam: false });
    expect(deriveRescuedFlags(['shadow-fight-001'])).toEqual({ maya: false, leo: true, sam: false });
    expect(deriveRescuedFlags(['dead-frequency-001'])).toEqual({ maya: false, leo: false, sam: true });
    expect(deriveRescuedFlags(KNOWN)).toEqual({ maya: true, leo: true, sam: true });
  });

  it('returns nobody rescued for an empty, missing or malformed list', () => {
    const none = { maya: false, leo: false, sam: false };
    expect(deriveRescuedFlags([])).toEqual(none);
    expect(deriveRescuedFlags(undefined)).toEqual(none);
    expect(deriveRescuedFlags(null)).toEqual(none);
    expect(deriveRescuedFlags('snake-001' as unknown as string[])).toEqual(none);
  });

  it('ignores unknown ids, duplicates and order', () => {
    expect(deriveRescuedFlags(['nope', 'tape-001', ...NOISE])).toEqual({ maya: false, leo: false, sam: false });
    expect(deriveRescuedFlags(['x', 'dead-frequency-001', 'snake-001', 'snake-001', 'y'])).toEqual({ maya: true, leo: false, sam: true });
  });

  it('Property 1: for 200 generated lists each flag is true exactly when its arcade id is listed', () => {
    const next = lcg(20260101);
    const pool = [...KNOWN, ...NOISE];
    for (let i = 0; i < 200; i++) {
      const list = Array.from({ length: Math.floor(next() * 8) }, () => pool[Math.floor(next() * pool.length)]);
      const flags = deriveRescuedFlags(list);
      expect(flags.maya).toBe(list.includes('snake-001'));
      expect(flags.leo).toBe(list.includes('shadow-fight-001'));
      expect(flags.sam).toBe(list.includes('dead-frequency-001'));
    }
  });

  it('does not mutate its input', () => {
    const list = Object.freeze(['snake-001', 'x']);
    expect(() => deriveRescuedFlags(list)).not.toThrow();
    expect(list).toEqual(['snake-001', 'x']);
  });
});

describe('App wiring of the rescued flags', () => {
  it('memoizes the flags on state.completedArcades and passes them to WorldScene as rescuedFriends', () => {
    expect(appSource).toMatch(/const rescuedFriends = useMemo\(\(\) => deriveRescuedFlags\(state\.completedArcades\), \[state\.completedArcades\]\)/);
    expect(appSource).toMatch(/<WorldScene\b[^>]*\brescuedFriends=\{rescuedFriends\}/);
  });
});
