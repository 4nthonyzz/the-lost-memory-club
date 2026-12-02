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
} from '../core/contracts';
import { createInitialState, gameReducer } from '../core/gameReducer';
import { isSecretEndingEligible } from '../core/progression';
import { objectiveLine } from '../memories/storyFlow';
import { getFlowStrings } from './flowStrings';
import { formatObjective } from './objectiveFormat';
import type { Language } from './preferences';

const LANGUAGES: Language[] = ['en', 'es'];

const acts: GameEvent[] = [
  { type: 'TAPE_COLLECTED', tapeId: FIRST_TAPE_ID },
  { type: 'VHS_CLUE_FOUND', tapeId: FIRST_TAPE_ID, clueId: FIRST_CLUE_ID },
  { type: 'PHOTO_CAPTURED', tapeId: FIRST_TAPE_ID, photoId: `${FIRST_TAPE_ID}-memory` },
  { type: 'ARCADE_WON', gameId: SNAKE_GAME_ID, score: 10 },
  { type: 'TAPE_COLLECTED', tapeId: SECOND_TAPE_ID },
  { type: 'VHS_CLUE_FOUND', tapeId: SECOND_TAPE_ID, clueId: SECOND_CLUE_ID },
  { type: 'PHOTO_CAPTURED', tapeId: SECOND_TAPE_ID, photoId: `${SECOND_TAPE_ID}-memory` },
  { type: 'ARCADE_WON', gameId: SHADOW_FIGHT_GAME_ID, score: 10 },
  { type: 'TAPE_COLLECTED', tapeId: THIRD_TAPE_ID },
  { type: 'VHS_CLUE_FOUND', tapeId: THIRD_TAPE_ID, clueId: THIRD_CLUE_ID },
  { type: 'PHOTO_CAPTURED', tapeId: THIRD_TAPE_ID, photoId: `${THIRD_TAPE_ID}-memory` },
  { type: 'ARCADE_WON', gameId: DEAD_FREQUENCY_GAME_ID, score: 10 },
];
const restore: GameEvent = { type: 'MEMORY_RESTORED', memoryId: MEMORY_ID };
const box: GameEvent = { type: 'SECRET_BOX_COLLECTED', boxId: SECRET_BOX_ID };

function play(events: readonly GameEvent[], arcadeTokens = 3): GameState {
  return events.reduce(gameReducer, { ...createInitialState(), arcadeTokens });
}

/** Every progression state: each prefix of the three acts (with and without tokens), then the end-game orders. */
function walk(): GameState[] {
  const states: GameState[] = [];
  for (let n = 0; n <= acts.length; n += 1) {
    states.push(play(acts.slice(0, n)));
    states.push(play(acts.slice(0, n), 0));
  }
  const all = [...acts];
  states.push(play([...all, restore]), play([...all, box]), play([...all, restore, box]), play([...all, box, restore]));
  states.push(play([...all, restore, box, { type: 'ENDING_CHOSEN', endingId: 'archivists-truth' }]));
  return states;
}

/** Independent oracle: the raw pickup lines are the only ones that mention searching or tokens. */
const PICKUP_RAW = /Search for Tape|Busca la Cinta|for tokens|fichas en/;

describe('formatObjective', () => {
  it('shows [F] on every pickup step and leaves other steps unchanged, in EN and ES', () => {
    let pickups = 0;
    for (const state of walk()) {
      for (const language of LANGUAGES) {
        const raw = objectiveLine(state, language);
        const out = formatObjective(state, raw, language);
        if (PICKUP_RAW.test(raw)) {
          pickups += 1;
          expect(out).toBe(raw.replace(/\[E\]$/, '[F]'));
          expect(out.endsWith('[F]')).toBe(true);
          expect(out).not.toContain('[E]');
        } else if (/ARCHIVE-09|FOR J\./.test(raw)) {
          continue; // covered by the FOR J. tests below
        } else {
          expect(out).toBe(raw);
        }
      }
    }
    expect(pickups).toBeGreaterThanOrEqual(8);
  });

  it('keeps [E] on the cabinet step', () => {
    const state = play(acts.slice(0, 3));
    for (const language of LANGUAGES) {
      const raw = objectiveLine(state, language);
      expect(raw.endsWith('[E]')).toBe(true);
      expect(formatObjective(state, raw, language)).toBe(raw);
    }
  });

  it('asks for both ARCHIVE-09 [E] and the FOR J. box [F] when neither is done', () => {
    const state = play(acts);
    for (const language of LANGUAGES) {
      const out = formatObjective(state, objectiveLine(state, language), language);
      expect(out).toBe(getFlowStrings(language).objective.forJBoth);
      expect(out).toContain('ARCHIVE-09');
      expect(out).toContain('FOR J.');
      expect(out).toContain('[E]');
      expect(out).toContain('[F]');
    }
    expect(formatObjective(state, objectiveLine(state, 'en'), 'en')).toContain('in either order');
    expect(formatObjective(state, objectiveLine(state, 'es'), 'es')).toContain('en cualquier orden');
  });

  it('shows only ARCHIVE-09 [E] when the box is already collected', () => {
    const state = play([...acts, box]);
    for (const language of LANGUAGES) {
      const out = formatObjective(state, objectiveLine(state, language), language);
      expect(out).toBe(getFlowStrings(language).objective.forJArchiveOnly);
      expect(out).not.toContain('FOR J.');
      expect(out).not.toContain('[F]');
    }
  });

  it('shows only the FOR J. box [F] when ARCHIVE-09 is already restored', () => {
    const state = play([...acts, restore]);
    for (const language of LANGUAGES) {
      const out = formatObjective(state, objectiveLine(state, language), language);
      expect(out).toBe(getFlowStrings(language).objective.forJBoxOnly);
      expect(out).toContain('FOR J.');
      expect(out).not.toContain('ARCHIVE-09');
      expect(out).not.toContain('[E]');
    }
  });

  it('matches the real third-ending condition: only the two end states are eligible', () => {
    expect(isSecretEndingEligible(play([...acts, restore]))).toBe(false);
    expect(isSecretEndingEligible(play([...acts, box]))).toBe(false);
    expect(isSecretEndingEligible(play([...acts, restore, box]))).toBe(true);
    expect(isSecretEndingEligible(play([...acts, box, restore]))).toBe(true);
  });

  it('passes the later steps through unchanged', () => {
    const state = play([...acts, restore, box]);
    for (const language of LANGUAGES) {
      const raw = objectiveLine(state, language);
      expect(formatObjective(state, raw, language)).toBe(raw);
    }
  });

  it('Property 2: is idempotent and leaves arbitrary non-pickup text alone (seeded, 300 runs)', () => {
    let seed = 1998;
    const next = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const states = walk();
    const alphabet = 'abc []EF.1234ARCHIVE-09FOR J.\u00e1';
    for (let run = 0; run < 300; run += 1) {
      const state = states[Math.floor(next() * states.length)]!;
      const language = LANGUAGES[Math.floor(next() * 2)]!;
      const raw = Array.from({ length: Math.floor(next() * 40) }, () => alphabet[Math.floor(next() * alphabet.length)]!).join('');
      const once = formatObjective(state, raw, language);
      expect(formatObjective(state, once, language)).toBe(once);
    }
    for (const state of states) {
      for (const language of LANGUAGES) {
        const once = formatObjective(state, objectiveLine(state, language), language);
        expect(formatObjective(state, once, language)).toBe(once);
      }
    }
  });
});
