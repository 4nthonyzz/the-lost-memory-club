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
import { ACT_LINKS } from '../core/progression';
import { objectiveLine } from '../memories/storyFlow';
import { getFlowStrings } from './flowStrings';
import { getUiStrings } from './strings';
import { withPickupKeys } from './objectiveHints';
import { PROMPT_TEXT_BY_LANGUAGE } from '../world/overlay/InteractionPrompt';
import { pickupPromptText } from '../world/logic/propState';

const play = (events: GameEvent[], tokens = 3): GameState => events.reduce(gameReducer, { ...createInitialState(), arcadeTokens: tokens });

const act = (tape: string, clue: string, game: string): GameEvent[] => [
  { type: 'TAPE_COLLECTED', tapeId: tape },
  { type: 'VHS_CLUE_FOUND', tapeId: tape, clueId: clue },
  { type: 'PHOTO_CAPTURED', tapeId: tape, photoId: `${tape}-memory` },
  { type: 'ARCADE_WON', gameId: game, score: 10 },
];
const actOne = act(FIRST_TAPE_ID, FIRST_CLUE_ID, SNAKE_GAME_ID);
const actTwo = act(SECOND_TAPE_ID, SECOND_CLUE_ID, SHADOW_FIGHT_GAME_ID);
const actThree = act(THIRD_TAPE_ID, THIRD_CLUE_ID, DEAD_FREQUENCY_GAME_ID);

const LANGS = ['en', 'es'] as const;

describe('objective pickup steps show [F]; station steps keep [E]', () => {
  it('fresh run: "Search for Tape 1" ends in [F] (EN and ES)', () => {
    const state = createInitialState();
    for (const language of LANGS) {
      const base = objectiveLine(state, language);
      expect(base.endsWith('[E]')).toBe(true); // the memories text is unchanged and still wrong
      const fixed = withPickupKeys(state, base, language);
      expect(fixed.endsWith(' [F]')).toBe(true);
      expect(fixed.slice(0, -4)).toBe(base.slice(0, -4));
    }
  });

  it('token step ends in [F]', () => {
    const state = play(actOne.slice(0, 1), 0);
    for (const language of LANGS) {
      const fixed = withPickupKeys(state, objectiveLine(state, language), language);
      expect(fixed).toMatch(/\[F\]$/);
      expect(fixed).toMatch(/fichas|tokens/);
    }
  });

  it('next-tape steps (Tape 2 and Tape 3) end in [F]', () => {
    for (const state of [play(actOne), play([...actOne, ...actTwo])]) {
      for (const language of LANGS) {
        expect(withPickupKeys(state, objectiveLine(state, language), language)).toMatch(/\[F\]$/);
      }
    }
  });

  it('arcade and VCR steps keep [E], and clue/polaroid steps are unchanged', () => {
    const arcade = play(actOne.slice(0, 3));
    const archive = play([...actOne, ...actTwo, ...actThree]);
    for (const language of LANGS) {
      for (const state of [arcade, archive]) {
        const base = objectiveLine(state, language);
        expect(withPickupKeys(state, base, language)).toBe(base);
        expect(base).toMatch(/\[E\]$/);
      }
      const clue = play(actOne.slice(0, 1));
      // tokens are available here, so the line is the "take the tape to the TV" step with no key to fix
      const base = objectiveLine(clue, language);
      expect(withPickupKeys(clue, base, language)).toBe(base);
    }
  });

  it('box step uses a ui-owned line with [F] only, in EN and ES', () => {
    const state = play([...actOne, ...actTwo, ...actThree, { type: 'MEMORY_RESTORED', memoryId: MEMORY_ID }]);
    expect(withPickupKeys(state, objectiveLine(state, 'en'), 'en')).toBe('5. Pick up the FOR J. box on the counter beside the TV [F]');
    expect(withPickupKeys(state, objectiveLine(state, 'es'), 'es')).toBe('5. Recoge la caja FOR J. sobre el mostrador junto al televisor [F]');
    const done = gameReducer(state, { type: 'SECRET_BOX_COLLECTED', boxId: SECRET_BOX_ID });
    expect(withPickupKeys(done, objectiveLine(done, 'en'), 'en')).toBe(objectiveLine(done, 'en'));
  });

  it('ACT_LINKS still has three tapes (the mirrored step order covers every pickup)', () => {
    expect(ACT_LINKS).toHaveLength(3);
  });
});

describe('pickup and station strings in the ui and world modules', () => {
  const PICKUP_IDS = ['tape-001', 'tape-002', 'tape-003', 'token-desk', SECRET_BOX_ID] as const;

  it('every world pickup prompt names [F] and never [E]', () => {
    for (const language of LANGS) {
      for (const id of PICKUP_IDS) {
        const text = pickupPromptText(id, language);
        expect(text).toContain('[F]');
        expect(text).not.toContain('[E]');
      }
    }
  });

  it('every tape pickup notice names the TV/VCR with [E] (and the [F] alias) in both languages', () => {
    for (const language of LANGS) {
      for (const link of ACT_LINKS) {
        const text = getFlowStrings(language).world.tapePickup[link.tapeId]!;
        expect(text).toContain('[E]');
      }
      expect(PROMPT_TEXT_BY_LANGUAGE[language].vhs).toContain('[E]');
    }
  });

  it('every guidance notice pairs pickups with [F] and the TV/VCR with [E]', () => {
    for (const language of LANGS) {
      const flow = getFlowStrings(language);
      expect(flow.guidance.introClosed('left', 'ahead')).toMatch(/\[F\].*\[E\]/);
      expect(flow.guidance.introGeneric).toMatch(/\[F\].*\[E\]/);
      expect(flow.guidance.ejectedNoPolaroid).toMatch(/VCR \[E\]/);
      expect(flow.world.boxAppeared).toMatch(/\[F\].*ARCHIVE-09 .*VCR \[E\]/);
      const shell = getUiStrings(language).shell.notices;
      expect(shell.introGuidance).toBe(flow.guidance.introGeneric);
      expect(shell.ejectedNoPolaroid).toBe(flow.guidance.ejectedNoPolaroid);
      expect(shell.boxAppeared).toBe(flow.world.boxAppeared);
    }
  });
});

describe('source scan: no pickup instruction shows [E] without [F]', () => {
  const sources = import.meta.glob(
    ['./flowStrings.ts', './strings.ts', './objectiveHints.ts', '../world/logic/worldStrings.ts', '../world/logic/propState.ts', '../world/overlay/*.tsx'],
    { query: '?raw', import: 'default', eager: true },
  ) as Record<string, string>;

  it('scans the string modules', () => {
    expect(Object.keys(sources).length).toBeGreaterThanOrEqual(5);
  });

  it('flags any line that says pick up/recoge with [E] but not [F]', () => {
    const bad: string[] = [];
    for (const [file, text] of Object.entries(sources)) {
      text.split('\n').forEach((line, index) => {
        if (/pick(ed)? up|recog|recoge/i.test(line) && line.includes('[E]') && !line.includes('[F]')) bad.push(`${file}:${index + 1}`);
      });
    }
    expect(bad).toEqual([]);
  });
});
