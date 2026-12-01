import { describe, expect, it } from 'vitest';
import {
  DEAD_FREQUENCY_GAME_ID,
  FIRST_CLUE_ID,
  FIRST_TAPE_ID,
  MEMORY_ID,
  SECOND_CLUE_ID,
  SECOND_TAPE_ID,
  SECRET_BOX_ID,
  SHADOW_FIGHT_GAME_ID,
  SNAKE_GAME_ID,
  THIRD_CLUE_ID,
  THIRD_TAPE_ID,
  type GameEvent,
  type GameState,
} from './contracts';
import { createInitialState, gameReducer, parseSave } from './gameReducer';
import { canUnlockArcade } from './progression';

const apply = (state: GameState, events: readonly GameEvent[]): GameState =>
  events.reduce((current, event) => gameReducer(current, event), state);

/** The whole story path, in the order the player can reach it. */
const ACT_ONE: GameEvent[] = [
  { type: 'TAPE_COLLECTED', tapeId: FIRST_TAPE_ID },
  { type: 'VHS_CLUE_FOUND', tapeId: FIRST_TAPE_ID, clueId: FIRST_CLUE_ID },
  { type: 'PHOTO_CAPTURED', tapeId: FIRST_TAPE_ID, photoId: `${FIRST_TAPE_ID}-memory` },
  { type: 'WORLD_TOKEN_COLLECTED', tokenId: 'token-couch' },
  { type: 'ARCADE_WON', gameId: SNAKE_GAME_ID, score: 1200 },
];
const ACT_TWO: GameEvent[] = [
  { type: 'TAPE_COLLECTED', tapeId: SECOND_TAPE_ID },
  { type: 'VHS_CLUE_FOUND', tapeId: SECOND_TAPE_ID, clueId: SECOND_CLUE_ID },
  { type: 'PHOTO_CAPTURED', tapeId: SECOND_TAPE_ID, photoId: `${SECOND_TAPE_ID}-memory` },
  { type: 'WORLD_TOKEN_COLLECTED', tokenId: 'token-filing-a' },
  { type: 'ARCADE_WON', gameId: SHADOW_FIGHT_GAME_ID, score: 900 },
];
const ACT_THREE: GameEvent[] = [
  { type: 'TAPE_COLLECTED', tapeId: THIRD_TAPE_ID },
  { type: 'VHS_CLUE_FOUND', tapeId: THIRD_TAPE_ID, clueId: THIRD_CLUE_ID },
  { type: 'PHOTO_CAPTURED', tapeId: THIRD_TAPE_ID, photoId: `${THIRD_TAPE_ID}-memory` },
  { type: 'WORLD_TOKEN_COLLECTED', tokenId: 'token-filing-b' },
  { type: 'ARCADE_WON', gameId: DEAD_FREQUENCY_GAME_ID, score: 800 },
];
const POLAROIDS: GameEvent[] = [FIRST_TAPE_ID, SECOND_TAPE_ID, THIRD_TAPE_ID].map((tapeId) => ({
  type: 'PHOTO_CAPTURED' as const,
  tapeId,
  photoId: `${tapeId}-memory`,
}));
const ALL_ARCADES: GameEvent[] = [...ACT_ONE, ...ACT_TWO, ...ACT_THREE];
const ARCHIVE_READY: GameEvent[] = [...ALL_ARCADES];

describe('game foundation state contracts', () => {
  it('does not reveal a clue before collecting its tape', () => {
    const original = createInitialState();
    expect(gameReducer(original, { type: 'VHS_CLUE_FOUND', tapeId: FIRST_TAPE_ID, clueId: FIRST_CLUE_ID })).toEqual(original);
  });

  it('never duplicates collected tapes or clues', () => {
    const withClue = apply(createInitialState(), ACT_ONE.slice(0, 2));
    expect(gameReducer(withClue, { type: 'TAPE_COLLECTED', tapeId: FIRST_TAPE_ID }).collectedTapes).toHaveLength(1);
    expect(gameReducer(withClue, { type: 'VHS_CLUE_FOUND', tapeId: FIRST_TAPE_ID, clueId: FIRST_CLUE_ID }).discoveredClues).toHaveLength(1);
  });

  it('refuses to take a tape before the previous act clue is found', () => {
    expect(gameReducer(createInitialState(), { type: 'TAPE_COLLECTED', tapeId: SECOND_TAPE_ID }).collectedTapes).toEqual([]);
    const afterActOne = apply(createInitialState(), ACT_ONE.slice(0, 2));
    expect(gameReducer(afterActOne, { type: 'TAPE_COLLECTED', tapeId: THIRD_TAPE_ID }).collectedTapes).toEqual([FIRST_TAPE_ID]);
  });

  it('reveals arcade tokens only when a world token is collected and spends one per cabinet win', () => {
    let state = gameReducer(createInitialState(), { type: 'TAPE_COLLECTED', tapeId: FIRST_TAPE_ID });
    expect(state.arcadeTokens).toBe(0);
    state = gameReducer(state, { type: 'WORLD_TOKEN_COLLECTED', tokenId: 'token-couch' });
    expect(state.arcadeTokens).toBe(1);
    state = gameReducer(state, { type: 'VHS_CLUE_FOUND', tapeId: FIRST_TAPE_ID, clueId: FIRST_CLUE_ID });
    state = gameReducer(state, { type: 'PHOTO_CAPTURED', tapeId: FIRST_TAPE_ID, photoId: `${FIRST_TAPE_ID}-memory` });
    state = gameReducer(state, { type: 'ARCADE_WON', gameId: SNAKE_GAME_ID, score: 10 });
    expect(state.arcadeTokens).toBe(0);
  });
  it('refuses a cabinet win before its clue is found', () => {
    const afterTapeOne = apply(createInitialState(), ACT_ONE.slice(0, 1));
    expect(gameReducer(afterTapeOne, { type: 'ARCADE_WON', gameId: SHADOW_FIGHT_GAME_ID, score: 10 }).completedArcades).toEqual([]);
  });

  it('counts a failed cabinet run without spending a token, and the return slot still restores one', () => {
    let state = gameReducer(createInitialState(), { type: 'TAPE_COLLECTED', tapeId: FIRST_TAPE_ID });
    state = gameReducer(state, { type: 'VHS_CLUE_FOUND', tapeId: FIRST_TAPE_ID, clueId: FIRST_CLUE_ID });
    state = gameReducer(state, { type: 'PHOTO_CAPTURED', tapeId: FIRST_TAPE_ID, photoId: `${FIRST_TAPE_ID}-memory` });
    state = gameReducer(state, { type: 'WORLD_TOKEN_COLLECTED', tokenId: 'token-couch' });
    state = gameReducer(state, { type: 'ARCADE_FAILED', gameId: SNAKE_GAME_ID });
    expect(state.arcadeTokens).toBe(1);
    expect(state.arcadeFailures[SNAKE_GAME_ID]).toBe(1);
    state = gameReducer(state, { type: 'TOKEN_RECOVERED' });
    expect(state.arcadeTokens).toBe(2);
    expect(gameReducer(state, { type: 'TOKEN_RECOVERED' }).arcadeTokens).toBe(3);
  });
  it('ignores a failure for a locked cabinet or with no token (no run can exist then)', () => {
    const locked = apply(createInitialState(), [{ type: 'WORLD_TOKEN_COLLECTED', tokenId: 'token-couch' }]);
    expect(gameReducer(locked, { type: 'ARCADE_FAILED', gameId: SNAKE_GAME_ID })).toBe(locked);
    const noTokens = { ...apply(createInitialState(), ACT_ONE.slice(0, 3)), arcadeTokens: 0 };
    expect(gameReducer(noTokens, { type: 'ARCADE_FAILED', gameId: SNAKE_GAME_ID })).toBe(noTokens);
  });

  /** Seeded generator used by the loss-is-free tests. */
  const seededRand = (seed: number) => {
    let s = (seed * 2654435761) >>> 0;
    return () => {
      s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x6d2b79f5) >>> 0;
      return s / 0x100000000;
    };
  };
  const GAME_IDS = [SNAKE_GAME_ID, SHADOW_FIGHT_GAME_ID, DEAD_FREQUENCY_GAME_ID, 'unknown-game'];
  const PREREQS: GameEvent[] = ACT_ONE.slice(0, 3);
  const THREE_TOKENS: GameEvent[] = ['token-couch', 'token-filing-a', 'token-filing-b'].map((tokenId) => ({ type: 'WORLD_TOKEN_COLLECTED' as const, tokenId }));

  /** Feature: arcade-loop-fixes, loss is free. **Validates: Requirements 2.5, 2.6** */
  it('Property: any seeded sequence of ARCADE_FAILED events never changes arcadeTokens', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const rand = seededRand(seed);
      let state = apply(createInitialState(), [...PREREQS, ...THREE_TOKENS.slice(0, Math.floor(rand() * 4))]);
      const tokens = state.arcadeTokens;
      const length = 1 + Math.floor(rand() * 40);
      for (let i = 0; i < length; i++) {
        state = gameReducer(state, { type: 'ARCADE_FAILED', gameId: GAME_IDS[Math.floor(rand() * GAME_IDS.length)] });
        expect(state.arcadeTokens).toBe(tokens);
      }
    }
  });

  it('no soft-lock: with one token and an unlocked cabinet, any number of failures then a win completes the cabinet', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const rand = seededRand(seed);
      let state = apply(createInitialState(), [...ACT_ONE.slice(0, 3), { type: 'WORLD_TOKEN_COLLECTED', tokenId: 'token-couch' }]);
      expect(state.arcadeTokens).toBeGreaterThanOrEqual(1);
      const losses = Math.floor(rand() * 60);
      for (let i = 0; i < losses; i++) state = gameReducer(state, { type: 'ARCADE_FAILED', gameId: SNAKE_GAME_ID });
      expect(state.arcadeFailures[SNAKE_GAME_ID] ?? 0).toBe(losses);
      state = gameReducer(state, { type: 'ARCADE_WON', gameId: SNAKE_GAME_ID, score: 10 });
      expect(state.completedArcades).toContain(SNAKE_GAME_ID);
      expect(state.arcadeTokens).toBe(0);
    }
  });

  it('with three tokens collected the player can still win all three cabinets after many losses', () => {
    let state = apply(createInitialState(), THREE_TOKENS);
    expect(state.arcadeTokens).toBe(3);
    // Acts unlock in story order: each tape needs the previous cabinet won, so play each act's prerequisites just before its cabinet.
    const acts: ReadonlyArray<[string, GameEvent[]]> = [
      [SNAKE_GAME_ID, ACT_ONE.slice(0, 3)],
      [SHADOW_FIGHT_GAME_ID, ACT_TWO.slice(0, 3)],
      [DEAD_FREQUENCY_GAME_ID, ACT_THREE.slice(0, 3)],
    ];
    for (const [gameId, prereqs] of acts) {
      state = apply(state, prereqs);
      for (let i = 0; i < 25; i++) state = gameReducer(state, { type: 'ARCADE_FAILED', gameId });
      expect(state.arcadeTokens).toBeGreaterThanOrEqual(1);
      state = gameReducer(state, { type: 'ARCADE_WON', gameId, score: 10 });
      expect(state.completedArcades).toContain(gameId);
    }
    expect(state.completedArcades).toHaveLength(3);
    expect(state.arcadeTokens).toBe(0);
  });
  it('records a furniture search, reveals a token without exceeding three, and ignores repeats', () => {
    let state = gameReducer(createInitialState(), { type: 'WORLD_PROP_SEARCHED', propId: 'filing-cabinet-a' });
    expect(state.searchedWorldProps).toEqual(['filing-cabinet-a']);
    expect(state.arcadeTokens).toBe(1);
    state = gameReducer(state, { type: 'WORLD_PROP_SEARCHED', propId: 'filing-cabinet-a' });
    expect(state).toEqual(gameReducer(state, { type: 'WORLD_PROP_SEARCHED', propId: 'unknown-furniture' }));
    state = { ...state, arcadeTokens: 3 };
    expect(gameReducer(state, { type: 'WORLD_PROP_SEARCHED', propId: 'couch' }).arcadeTokens).toBe(3);
  });
  it('never respawns a collected world token, so it cannot be collected or counted twice (arcade-loop-fixes 1.1)', () => {
    const collected = gameReducer(createInitialState(), { type: 'WORLD_TOKEN_COLLECTED', tokenId: 'token-couch' });
    expect(collected.collectedWorldTokens).toEqual(['token-couch']);
    const respawned = gameReducer(collected, { type: 'WORLD_TOKEN_RESPAWNED', tokenId: 'token-couch' });
    expect(respawned).toBe(collected);
    expect(gameReducer(respawned, { type: 'WORLD_TOKEN_COLLECTED', tokenId: 'token-couch' })).toBe(collected);
  });

  /** Feature: arcade-loop-fixes, Property 1. **Validates: Requirements 2.5, 2.6** */
  it('Property 1: the token counter equals the number of distinct token ids collected, for seeded event sequences with repeats', () => {
    const ids = ['token-filing-a', 'token-filing-b', 'token-couch', 'token-unknown', 'couch', ''];
    const real = ['token-filing-a', 'token-filing-b', 'token-couch'];
    const start = createInitialState().arcadeTokens;
    for (let seed = 1; seed <= 200; seed++) {
      let s = (seed * 2654435761) >>> 0;
      const rand = () => {
        s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x6d2b79f5) >>> 0;
        return s / 0x100000000;
      };
      let state = createInitialState();
      const unique = new Set<string>();
      const length = 1 + Math.floor(rand() * 20);
      for (let i = 0; i < length; i++) {
        const tokenId = ids[Math.floor(rand() * ids.length)];
        const type = rand() < 0.2 ? ('WORLD_TOKEN_RESPAWNED' as const) : ('WORLD_TOKEN_COLLECTED' as const);
        const before = state;
        state = gameReducer(state, { type, tokenId });
        if (type === 'WORLD_TOKEN_COLLECTED' && real.includes(tokenId)) unique.add(tokenId);
        if (type === 'WORLD_TOKEN_COLLECTED' && before.collectedWorldTokens.includes(tokenId)) expect(state).toBe(before);
        expect(state.arcadeTokens).toBe(Math.min(3, start + unique.size));
      }
      expect(new Set(state.collectedWorldTokens).size).toBe(state.collectedWorldTokens.length);
    }
  });
  it('refuses Archive 09 until all clues are found and all cabinets are beaten', () => {
    expect(gameReducer(createInitialState(), { type: 'MEMORY_RESTORED', memoryId: MEMORY_ID }).endingUnlocked).toBe(false);
    const onlySnake = apply(createInitialState(), ACT_ONE);
    expect(gameReducer(onlySnake, { type: 'MEMORY_RESTORED', memoryId: MEMORY_ID }).restoredMemories).toEqual([]);
    const ready = apply(createInitialState(), ARCHIVE_READY);
    expect(gameReducer(ready, { type: 'MEMORY_RESTORED', memoryId: MEMORY_ID }).endingUnlocked).toBe(true);
  });

  it('keeps the secret box locked until the three cabinets are beaten', () => {
    const partial = apply(createInitialState(), [...ACT_ONE, ...ACT_TWO]);
    expect(gameReducer(partial, { type: 'SECRET_BOX_COLLECTED', boxId: SECRET_BOX_ID }).collectedSecrets).toEqual([]);
    const done = apply(createInitialState(), ARCHIVE_READY);
    expect(gameReducer(done, { type: 'SECRET_BOX_COLLECTED', boxId: SECRET_BOX_ID }).collectedSecrets).toEqual([SECRET_BOX_ID]);
  });

  it('accepts only the Polaroid id each tape offers', () => {
    const withTape = apply(createInitialState(), ACT_ONE.slice(0, 2));
    expect(gameReducer(withTape, { type: 'PHOTO_CAPTURED', tapeId: FIRST_TAPE_ID, photoId: 'friends' })).toEqual(withTape);
    const shot = gameReducer(withTape, { type: 'PHOTO_CAPTURED', tapeId: FIRST_TAPE_ID, photoId: `${FIRST_TAPE_ID}-memory` });
    expect(shot.capturedPhotos).toEqual([`${FIRST_TAPE_ID}:${FIRST_TAPE_ID}-memory`]);
    expect(gameReducer(shot, { type: 'PHOTO_CAPTURED', tapeId: FIRST_TAPE_ID, photoId: `${FIRST_TAPE_ID}-memory` }).capturedPhotos).toHaveLength(1);
  });

  it('shifts the calendar once and only after the first tape', () => {
    const shifted = apply(createInitialState(), [...ACT_ONE.slice(0, 1), { type: 'CALENDAR_SHIFTED', date: '31-09-98' }]);
    expect(shifted.calendarDate).toBe('31-09-98');
    expect(gameReducer(createInitialState(), { type: 'CALENDAR_SHIFTED', date: '31-09-98' }).calendarDate).toBe('17-08-97');
  });

  it('chooses the secret ending only when every requirement is met, and keeps the choice final', () => {
    const archived = apply(createInitialState(), ARCHIVE_READY);
    const secretTry = gameReducer(archived, { type: 'ENDING_CHOSEN', endingId: 'archivists-truth' });
    expect(secretTry.chosenEnding).toBeNull();
    const complete = apply(archived, [{ type: 'MEMORY_RESTORED', memoryId: MEMORY_ID }, { type: 'SECRET_BOX_COLLECTED', boxId: SECRET_BOX_ID }, ...POLAROIDS]);
    const chosen = gameReducer(complete, { type: 'ENDING_CHOSEN', endingId: 'archivists-truth' });
    expect(chosen.chosenEnding).toBe('archivists-truth');
    expect(gameReducer(chosen, { type: 'ENDING_CHOSEN', endingId: 'bittersweet-dawn' }).chosenEnding).toBe('archivists-truth');
  });

  it('stamps the run start and finish once, and never finishes before it starts', () => {
    const early = gameReducer(createInitialState(), { type: 'RUN_FINISHED', at: 5 });
    expect(early.finishedAt).toBeNull();
    const started = gameReducer(createInitialState(), { type: 'RUN_STARTED', at: 1_000 });
    expect(gameReducer(started, { type: 'RUN_STARTED', at: 9_000 }).startedAt).toBe(1_000);
    expect(gameReducer(started, { type: 'RUN_FINISHED', at: 500 }).finishedAt).toBeNull();
    const finished = gameReducer(started, { type: 'RUN_FINISHED', at: 61_000 });
    expect(finished.finishedAt).toBe(61_000);
    expect(gameReducer(finished, { type: 'RUN_FINISHED', at: 90_000 }).finishedAt).toBe(61_000);
  });

  it('recovers from malformed or inconsistent save data', () => {
    expect(parseSave('{broken')).toEqual(createInitialState());
    expect(parseSave(JSON.stringify({ ...createInitialState(), endingUnlocked: true }))).toEqual(createInitialState());
    expect(parseSave(JSON.stringify({ version: 2, collectedTapes: 'tape-001' }))).toEqual(createInitialState());
  });

  it('drops a forged archive or ending that skips the story gates', () => {
    const forged = parseSave(JSON.stringify({
      version: 2,
      collectedTapes: [FIRST_TAPE_ID],
      discoveredClues: [],
      completedArcades: [SNAKE_GAME_ID],
      restoredMemories: [MEMORY_ID],
      capturedPhotos: [],
      collectedSecrets: [SECRET_BOX_ID],
      calendarDate: '31-09-98',
      introCompleted: true,
      chosenEnding: 'archivists-truth',
    }));
    expect(forged.completedArcades).toEqual([]);
    expect(forged.restoredMemories).toEqual([]);
    expect(forged.collectedSecrets).toEqual([]);
    expect(forged.chosenEnding).toBeNull();
    expect(forged.endingUnlocked).toBe(false);
  });

  it('migrates a valid v1 save to v2 without losing its progress', () => {
    const migrated = parseSave(JSON.stringify({
      version: 1,
      collectedTapes: [FIRST_TAPE_ID],
      discoveredClues: [FIRST_CLUE_ID],
      completedArcades: [SNAKE_GAME_ID],
      restoredMemories: [],
      endingUnlocked: false,
    }));
    expect(migrated.version).toBe(2);
    expect(migrated.collectedTapes).toEqual([FIRST_TAPE_ID]);
    expect(migrated.discoveredClues).toEqual([FIRST_CLUE_ID]);
    expect(migrated.completedArcades).toEqual([SNAKE_GAME_ID]);
    expect(migrated.capturedPhotos).toEqual([]);
    expect(migrated.introCompleted).toBe(false);
    expect(migrated.chosenEnding).toBeNull();
    expect(migrated.startedAt).toBeNull();
  });

  it('round-trips a finished secret run through JSON without changing it', () => {
    const complete = apply(createInitialState(), [
      { type: 'INTRO_COMPLETED' },
      { type: 'RUN_STARTED', at: 100 },
      ...ARCHIVE_READY,
      ...POLAROIDS,
      { type: 'SECRET_BOX_COLLECTED', boxId: SECRET_BOX_ID },
      { type: 'CALENDAR_SHIFTED', date: '31-09-98' },
      { type: 'MEMORY_RESTORED', memoryId: MEMORY_ID },
      { type: 'RUN_FINISHED', at: 65_100 },
      { type: 'ENDING_CHOSEN', endingId: 'archivists-truth' },
    ]);
    expect(parseSave(JSON.stringify(complete))).toEqual(complete);
  });

  it('resets to a fresh state', () => {
    expect(gameReducer(apply(createInitialState(), ACT_ONE), { type: 'RESET_DEMO' })).toEqual(createInitialState());
  });
});

// arcade-loop-fixes 2.1: the cabinet unlock must not depend on whether the clue or the Polaroid is recorded first.
describe('Property 2: capture order independence', () => {
  const ACTS_UNDER_TEST = [
    { prefix: [] as GameEvent[], tapeId: FIRST_TAPE_ID, clueId: FIRST_CLUE_ID, gameId: SNAKE_GAME_ID },
    { prefix: ACT_ONE, tapeId: SECOND_TAPE_ID, clueId: SECOND_CLUE_ID, gameId: SHADOW_FIGHT_GAME_ID },
    { prefix: [...ACT_ONE, ...ACT_TWO], tapeId: THIRD_TAPE_ID, clueId: THIRD_CLUE_ID, gameId: DEAD_FREQUENCY_GAME_ID },
  ];

  for (const act of ACTS_UNDER_TEST) {
    const collect: GameEvent = { type: 'TAPE_COLLECTED', tapeId: act.tapeId };
    const clue: GameEvent = { type: 'VHS_CLUE_FOUND', tapeId: act.tapeId, clueId: act.clueId };
    const photo: GameEvent = { type: 'PHOTO_CAPTURED', tapeId: act.tapeId, photoId: `${act.tapeId}-memory` };

    it(`unlocks ${act.gameId} with the same final state for clue-then-photo and photo-then-clue`, () => {
      const base = apply(createInitialState(), act.prefix);
      const clueFirst = apply(base, [collect, clue, photo]);
      const photoFirst = apply(base, [collect, photo, clue]);
      expect(canUnlockArcade(clueFirst, act.gameId)).toBe(true);
      expect(canUnlockArcade(photoFirst, act.gameId)).toBe(true);
      expect(photoFirst.collectedTapes).toEqual(clueFirst.collectedTapes);
      expect(photoFirst.discoveredClues).toEqual(clueFirst.discoveredClues);
      expect(photoFirst.capturedPhotos).toEqual(clueFirst.capturedPhotos);
    });

    it(`keeps ${act.gameId} locked after only one of clue or Polaroid, and is idempotent`, () => {
      const base = apply(createInitialState(), [...act.prefix, collect]);
      const photoOnly = apply(base, [photo, photo]);
      expect(photoOnly.capturedPhotos.length).toBe(base.capturedPhotos.length + 1);
      expect(canUnlockArcade(photoOnly, act.gameId)).toBe(false);
      expect(canUnlockArcade(apply(base, [clue]), act.gameId)).toBe(false);
      const unlocked = apply(photoOnly, [clue]);
      expect(canUnlockArcade(unlocked, act.gameId)).toBe(true);
      expect(apply(unlocked, [clue, photo, photo])).toEqual(unlocked);
    });

    it(`keeps ${act.gameId} locked while the previous cabinet is not won`, () => {
      if (act.prefix.length === 0) return;
      // The tape cannot even be collected without the previous cabinet, so the photo is rejected too.
      const early = apply(createInitialState(), [collect, photo, clue]);
      expect(early.capturedPhotos).toEqual([]);
      expect(canUnlockArcade(early, act.gameId)).toBe(false);
    });

    it(`rejects a Polaroid for ${act.tapeId} before its tape is collected`, () => {
      const base = apply(createInitialState(), act.prefix);
      expect(gameReducer(base, photo)).toEqual(base);
    });
  }

  it('round-trips a save holding the Polaroid without the clue, and the reverse', () => {
    const photoOnly = apply(createInitialState(), [
      { type: 'TAPE_COLLECTED', tapeId: FIRST_TAPE_ID },
      { type: 'PHOTO_CAPTURED', tapeId: FIRST_TAPE_ID, photoId: `${FIRST_TAPE_ID}-memory` },
    ]);
    const restoredPhotoOnly = parseSave(JSON.stringify(photoOnly));
    expect(restoredPhotoOnly).toEqual(photoOnly);
    expect(canUnlockArcade(restoredPhotoOnly, SNAKE_GAME_ID)).toBe(false);
    const finished = gameReducer(restoredPhotoOnly, { type: 'VHS_CLUE_FOUND', tapeId: FIRST_TAPE_ID, clueId: FIRST_CLUE_ID });
    expect(canUnlockArcade(finished, SNAKE_GAME_ID)).toBe(true);

    const clueOnly = apply(createInitialState(), ACT_ONE.slice(0, 2));
    const restoredClueOnly = parseSave(JSON.stringify(clueOnly));
    expect(restoredClueOnly).toEqual(clueOnly);
    const both = gameReducer(restoredClueOnly, ACT_ONE[2]!);
    expect(canUnlockArcade(parseSave(JSON.stringify(both)), SNAKE_GAME_ID)).toBe(true);
    expect(parseSave(JSON.stringify(both))).toEqual(parseSave(JSON.stringify(finished)));
  });
});
