import { describe, expect, it } from 'vitest';
import type { GameEvent, GameState } from './contracts';
import { cabinetStatus, cabinetStatuses } from './cabinetStatus';
import { createInitialState, gameReducer } from './gameReducer';
import { ACT_LINKS, canUnlockArcade, photoIdForTape } from './progression';

const raw = import.meta.glob('./cabinetStatus.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '');
}

/** Seeded deterministic PRNG (mulberry32). fast-check is not a project dependency. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomEvent(next: () => number): GameEvent {
  const link = ACT_LINKS[Math.floor(next() * ACT_LINKS.length)]!;
  switch (Math.floor(next() * 7)) {
    case 0:
      return { type: 'TAPE_COLLECTED', tapeId: link.tapeId };
    case 1:
      return { type: 'VHS_CLUE_FOUND', tapeId: link.tapeId, clueId: link.clueId };
    case 2:
      return { type: 'PHOTO_CAPTURED', tapeId: link.tapeId, photoId: `${link.tapeId}-memory` };
    case 3:
      return { type: 'ARCADE_WON', gameId: link.gameId, score: 10 };
    case 4:
      return { type: 'ARCADE_FAILED', gameId: link.gameId };
    default:
      return { type: 'TOKEN_RECOVERED' };
  }
}

function subset<T>(items: readonly T[], next: () => number): T[] {
  return items.filter(() => next() < 0.5);
}

/**
 * A GameState built from createInitialState plus reducer events. Half the time the arrays are then
 * overwritten with random subsets, which reaches states the reducer alone cannot (for example, an
 * act-2 tape, clue and Polaroid with the Snake cabinet not yet won).
 */
function generateState(seed: number): GameState {
  const next = rng(seed);
  let state = createInitialState();
  const steps = Math.floor(next() * 40);
  for (let i = 0; i < steps; i += 1) state = gameReducer(state, randomEvent(next));
  if (next() < 0.5) return state;
  return {
    ...state,
    collectedTapes: subset(ACT_LINKS.map((l) => l.tapeId), next),
    discoveredClues: subset(ACT_LINKS.map((l) => l.clueId), next),
    capturedPhotos: subset(ACT_LINKS.map((l) => photoIdForTape(l.tapeId)), next),
    completedArcades: subset(ACT_LINKS.map((l) => l.gameId), next),
  };
}

const SEEDS = Array.from({ length: 300 }, (_, i) => i + 1);
const cases = SEEDS.map((seed) => generateState(seed));

describe('cabinetStatus source', () => {
  it('does not reference localStorage, sessionStorage or indexedDB', () => {
    const entries = Object.values(raw);
    expect(entries).toHaveLength(1);
    expect(/\b(localStorage|sessionStorage|indexedDB)\b/.test(stripComments(entries[0]!))).toBe(false);
  });
});

describe('cabinetStatus basics', () => {
  it('fresh state: act 1 locked by missing tape, others too; unknown id is null', () => {
    const statuses = cabinetStatuses(createInitialState());
    expect(statuses.map((s) => s.gameId)).toEqual(ACT_LINKS.map((l) => l.gameId));
    expect(statuses.every((s) => s.status === 'locked' && s.lockReason === 'missing-tape')).toBe(true);
    expect(cabinetStatus(createInitialState(), 'nope')).toBeNull();
  });

  it('generator covers every status and lock reason', () => {
    const seen = new Set<string>();
    for (const state of cases) {
      for (const s of cabinetStatuses(state)) seen.add(s.lockReason ?? s.status);
    }
    expect([...seen].sort()).toEqual(['missing-clue', 'missing-polaroid', 'missing-tape', 'previous-cabinet', 'ready', 'rescued']);
  });
});

describe('Property 3: purity and determinism', () => {
  it('never mutates its input and is deterministic', () => {
    for (const state of cases) {
      const before = structuredClone(state);
      const first = cabinetStatuses(state);
      expect(state).toEqual(before);
      expect(cabinetStatuses(state)).toEqual(first);
      expect(first).toHaveLength(ACT_LINKS.length);
    }
  });
});

describe('Property 4: missing-condition lock reasons follow check order', () => {
  it('reports the first missing tape, clue or Polaroid', () => {
    for (const state of cases) {
      for (const link of ACT_LINKS) {
        if (state.completedArcades.includes(link.gameId)) continue;
        const result = cabinetStatus(state, link.gameId)!;
        if (!state.collectedTapes.includes(link.tapeId)) {
          expect(result).toMatchObject({ status: 'locked', lockReason: 'missing-tape' });
        } else if (!state.discoveredClues.includes(link.clueId)) {
          expect(result).toMatchObject({ status: 'locked', lockReason: 'missing-clue' });
        } else if (!state.capturedPhotos.includes(photoIdForTape(link.tapeId))) {
          expect(result).toMatchObject({ status: 'locked', lockReason: 'missing-polaroid' });
        }
      }
    }
  });
});

describe('Property 5: previous-cabinet lock reason', () => {
  it('locks a non-first cabinet whose predecessor is not completed once its own conditions are met', () => {
    let exercised = 0;
    for (const state of cases) {
      ACT_LINKS.forEach((link, index) => {
        if (index === 0 || state.completedArcades.includes(link.gameId)) return;
        const ownMet =
          state.collectedTapes.includes(link.tapeId) &&
          state.discoveredClues.includes(link.clueId) &&
          state.capturedPhotos.includes(photoIdForTape(link.tapeId));
        if (!ownMet || state.completedArcades.includes(ACT_LINKS[index - 1]!.gameId)) return;
        exercised += 1;
        expect(cabinetStatus(state, link.gameId)).toMatchObject({ status: 'locked', lockReason: 'previous-cabinet' });
      });
    }
    expect(exercised).toBeGreaterThan(0);
  });
});

describe('Property 6: classification matches canUnlockArcade', () => {
  it('ready iff canUnlockArcade, locked otherwise, for non-completed cabinets', () => {
    for (const state of cases) {
      for (const link of ACT_LINKS) {
        if (state.completedArcades.includes(link.gameId)) continue;
        const result = cabinetStatus(state, link.gameId)!;
        const unlockable = canUnlockArcade(state, link.gameId);
        expect(result.status === 'ready').toBe(unlockable);
        expect(result.status === 'locked').toBe(!unlockable);
        expect(result.lockReason === undefined).toBe(unlockable);
      }
    }
  });
});

describe('Property 7: completed cabinets are always rescued', () => {
  it('reports rescued with no lock reason whenever the game is in completedArcades', () => {
    let exercised = 0;
    for (const state of cases) {
      for (const link of ACT_LINKS) {
        if (!state.completedArcades.includes(link.gameId)) continue;
        exercised += 1;
        const result = cabinetStatus(state, link.gameId)!;
        expect(result.status).toBe('rescued');
        expect(result.lockReason).toBeUndefined();
      }
    }
    expect(exercised).toBeGreaterThan(0);
  });
});

describe('capture order (arcade-loop-fixes 2.1)', () => {
  it('goes ready in both orders of clue and Polaroid, with the matching lock reason in between', () => {
    let previousWon = createInitialState();
    for (const link of ACT_LINKS) {
      const collect: GameEvent = { type: 'TAPE_COLLECTED', tapeId: link.tapeId };
      const clue: GameEvent = { type: 'VHS_CLUE_FOUND', tapeId: link.tapeId, clueId: link.clueId };
      const photo: GameEvent = { type: 'PHOTO_CAPTURED', tapeId: link.tapeId, photoId: `${link.tapeId}-memory` };
      const base = gameReducer(previousWon, collect);

      const photoFirst = gameReducer(base, photo);
      expect(cabinetStatus(photoFirst, link.gameId)).toMatchObject({ status: 'locked', lockReason: 'missing-clue' });
      expect(cabinetStatus(gameReducer(photoFirst, clue), link.gameId)?.status).toBe('ready');

      const clueFirst = gameReducer(base, clue);
      expect(cabinetStatus(clueFirst, link.gameId)).toMatchObject({ status: 'locked', lockReason: 'missing-polaroid' });
      expect(cabinetStatus(gameReducer(clueFirst, photo), link.gameId)?.status).toBe('ready');

      // Win the cabinet so the next act can start.
      const won = { ...gameReducer(gameReducer(base, clue), photo), arcadeTokens: 1 };
      previousWon = gameReducer(won, { type: 'ARCADE_WON', gameId: link.gameId, score: 10 });
      expect(previousWon.completedArcades).toContain(link.gameId);
    }
  });
});
