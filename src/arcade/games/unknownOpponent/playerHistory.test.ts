import { describe, expect, it } from 'vitest';
import { mixSeed, nextInt } from '../../shared/rng';
import { DEFAULT_UNKNOWN_OPPONENT_CONFIG } from './config';
import type { AttackKind } from './config';
import {
  emptyHistory,
  jumpRepetition,
  recordCommit,
  recordJump,
  repetitionOf,
  runRepetitionOf,
  tickBlock,
  tickCorner,
  updateHistory,
} from './playerHistory';
import type { HistoryFighter, PlayerHistory } from './playerHistory';

const CFG = DEFAULT_UNKNOWN_OPPONENT_CONFIG;

function fighter(over: Partial<HistoryFighter> = {}): HistoryFighter {
  return { x: 200, mode: 'idle', airborne: false, ...over };
}

describe('PlayerHistory ring and counters', () => {
  it('starts empty', () => {
    expect(emptyHistory()).toEqual({
      recent: [],
      runQuick: 0,
      runHeavy: 0,
      jumpTicks: [],
      blockTicksRun: 0,
      cornerTicks: 0,
      observed: null,
    });
  });

  it('keeps at most attackHistorySize recent actions, newest last, while the run totals keep counting', () => {
    for (let i = 0; i < 100; i++) {
      let seed = mixSeed(0x5eed, i);
      let h = emptyHistory();
      let quick = 0;
      let heavy = 0;
      const kinds: AttackKind[] = [];
      for (let t = 1; t <= 40; t++) {
        const r = nextInt(seed, 2);
        seed = r.seed;
        const kind: AttackKind = r.value === 0 ? 'quick' : 'heavy';
        kinds.push(kind);
        if (kind === 'quick') quick += 1;
        else heavy += 1;
        h = recordCommit(h, kind, t, CFG);
        expect(h.recent.length).toBeLessThanOrEqual(CFG.attackHistorySize);
      }
      expect(h.recent.map((e) => e.action)).toEqual(kinds.slice(-CFG.attackHistorySize));
      expect(h.recent[h.recent.length - 1].tick).toBe(40);
      expect(h.runQuick).toBe(quick);
      expect(h.runHeavy).toBe(heavy);
    }
  });

  it('does not mutate the previous history', () => {
    const h = Object.freeze(emptyHistory());
    const next = recordCommit(h, 'quick', 1, CFG);
    expect(h.recent.length).toBe(0);
    expect(next.recent.length).toBe(1);
  });

  it('counts jumps in the ring and prunes stamps outside the jump window', () => {
    let h = emptyHistory();
    h = recordJump(h, 10, CFG);
    h = recordJump(h, 20, CFG);
    h = recordJump(h, 30, CFG);
    expect(jumpRepetition(h, 30, CFG)).toBe(3);
    expect(h.recent.map((e) => e.action)).toEqual(['jump', 'jump', 'jump']);
    // At tick 320 the stamps 10 and 20 are outside the 300 Tick window.
    expect(jumpRepetition(h, 320, CFG)).toBe(1);
    h = recordJump(h, 400, CFG);
    expect(h.jumpTicks).toEqual([400]);
  });

  it('counts blocking and corner Ticks and resets them', () => {
    let h = emptyHistory();
    for (let i = 0; i < 5; i++) h = tickBlock(h, true);
    expect(h.blockTicksRun).toBe(5);
    h = tickBlock(h, false);
    expect(h.blockTicksRun).toBe(0);
    for (let i = 0; i < 3; i++) h = tickCorner(h, true);
    expect(h.cornerTicks).toBe(3);
    h = tickCorner(h, false);
    expect(h.cornerTicks).toBe(0);
  });
});

describe('repetition detection', () => {
  it('reports the count only at or above the threshold', () => {
    let h = emptyHistory();
    h = recordCommit(h, 'quick', 1, CFG);
    h = recordCommit(h, 'quick', 2, CFG);
    h = recordCommit(h, 'heavy', 3, CFG);
    h = recordCommit(h, 'quick', 4, CFG);
    h = recordCommit(h, 'quick', 5, CFG);
    h = recordJump(h, 6, CFG);
    expect(repetitionOf(h, 'quick', CFG.repetitionThreshold)).toBe(4);
    expect(repetitionOf(h, 'heavy', CFG.repetitionThreshold)).toBe(0);
    expect(repetitionOf(h, 'quick', 5)).toBe(0);
  });

  it('forgets old attacks once they leave the ring', () => {
    let h = emptyHistory();
    for (let t = 1; t <= 4; t++) h = recordCommit(h, 'heavy', t, CFG);
    expect(repetitionOf(h, 'heavy', CFG.repetitionThreshold)).toBe(4);
    for (let t = 5; t <= 10; t++) h = recordCommit(h, 'quick', t, CFG);
    expect(repetitionOf(h, 'heavy', CFG.repetitionThreshold)).toBe(0);
    // The run totals still remember them (The Reflection).
    expect(runRepetitionOf(h, 'heavy', CFG.reflectionRepetitionThreshold)).toBe(4);
    expect(runRepetitionOf(h, 'heavy', 5)).toBe(0);
  });
});

describe('updateHistory', () => {
  it('records a commit once per attack instance id, from the id change and not from held input', () => {
    let h = emptyHistory();
    let prev = fighter();
    const attack = { id: 1, kind: 'heavy' as const, resolved: false };
    const steps: HistoryFighter[] = [
      fighter({ mode: 'windup', attack }),
      fighter({ mode: 'windup', attack }),
      fighter({ mode: 'active', attack }),
      fighter({ mode: 'recovery', attack: { ...attack, resolved: true } }),
      fighter({ mode: 'idle' }),
    ];
    steps.forEach((player, i) => {
      h = updateHistory(h, prev, player, i + 1, CFG);
      prev = player;
    });
    expect(h.recent).toEqual([{ action: 'heavy', tick: 1 }]);
    expect(h.runHeavy).toBe(1);
    // A second instance with a new id is a second commit.
    const second = fighter({ mode: 'windup', attack: { id: 2, kind: 'quick', resolved: false } });
    h = updateHistory(h, prev, second, 6, CFG);
    expect(h.recent.map((e) => e.action)).toEqual(['heavy', 'quick']);
  });

  it('records a jump on the grounded to airborne edge only', () => {
    let h = emptyHistory();
    h = updateHistory(h, fighter(), fighter({ airborne: true }), 10, CFG);
    h = updateHistory(h, fighter({ airborne: true }), fighter({ airborne: true }), 11, CFG);
    h = updateHistory(h, fighter({ airborne: true }), fighter(), 12, CFG);
    expect(h.jumpTicks).toEqual([10]);
    expect(h.recent).toEqual([{ action: 'jump', tick: 10 }]);
  });

  it('counts the blocking run and the corner run, and resets them', () => {
    let h = emptyHistory();
    for (let t = 1; t <= 4; t++) {
      h = updateHistory(h, fighter({ mode: 'blocking', x: 15 }), fighter({ mode: 'blocking', x: 15 }), t, CFG);
    }
    expect(h.blockTicksRun).toBe(4);
    expect(h.cornerTicks).toBe(4);
    h = updateHistory(h, fighter({ mode: 'blocking', x: 15 }), fighter({ mode: 'idle', x: 300 }), 5, CFG);
    expect(h.blockTicksRun).toBe(0);
    expect(h.cornerTicks).toBe(0);
    // The right edge counts too.
    h = updateHistory(h, fighter(), fighter({ x: CFG.arenaWidth - CFG.fighterWidth / 2 }), 6, CFG);
    expect(h.cornerTicks).toBe(1);
  });

  it('tracks the observed attack since the first Tick it was seen and clears it afterwards', () => {
    let h = emptyHistory();
    const attack = { id: 3, kind: 'quick' as const, resolved: false };
    h = updateHistory(h, fighter(), fighter({ mode: 'windup', attack }), 50, CFG);
    expect(h.observed).toEqual({ id: 3, sinceTick: 50 });
    h = updateHistory(h, fighter({ mode: 'windup', attack }), fighter({ mode: 'windup', attack }), 51, CFG);
    expect(h.observed).toEqual({ id: 3, sinceTick: 50 });
    h = updateHistory(
      h,
      fighter({ mode: 'windup', attack }),
      fighter({ mode: 'active', attack: { ...attack, resolved: true } }),
      52,
      CFG,
    );
    expect(h.observed).toBeNull();
  });

  it('is deterministic, does not mutate its inputs, and takes no held keys', () => {
    expect(updateHistory.length).toBe(5);
    const h: PlayerHistory = Object.freeze({ ...emptyHistory() });
    const prev = Object.freeze(fighter());
    const cur = Object.freeze(fighter({ mode: 'windup', attack: { id: 9, kind: 'quick', resolved: false } }));
    const a = updateHistory(h, prev, cur, 7, CFG);
    const b = updateHistory(h, prev, cur, 7, CFG);
    expect(a).toEqual(b);
    expect(h.recent.length).toBe(0);
  });
});
