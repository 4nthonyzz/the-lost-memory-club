import { describe, expect, it } from 'vitest';

import { mixSeed, nextInt } from '../../shared/rng';
import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import { DEFAULT_SNAKE_CONFIG, type Cell, type Dir, type GhostState } from './config';
import {
  advanceGhostState,
  evaluateGhostThreat,
  freezeGhost,
  ghostBlocksActivation,
  ghostCellsFromHistory,
  isGhostEffectivelyLethal,
  isGhostLethal,
  lethalCells,
  directionBetween,
  ghostBodyFromReplay,
  pursuitMove,
  pursuitMovesOnTick,
  pursuitPeriodFor,
  PURSUIT_DIR_ORDER,
  reactionCorridor,
  snapshotLethalCells,
  startWarning,
  type GhostThreatState,
  type PursuitInput,
} from './ghost';
import { upcomingGhostCells } from './spawn';

const DIRS: readonly Dir[] = ['up', 'down', 'left', 'right'];
const ITERATIONS = DEFAULT_SHARED_LIMITS.propertyIterations;

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value as Record<string, unknown>)) deepFreeze(v);
  }
  return value;
}

function makeRand(seed: number): (max: number) => number {
  let s = seed;
  return (max) => {
    const r = nextInt(s, max);
    s = r.seed;
    return r.value;
  };
}

function ahead(c: Cell, d: Dir): Cell {
  if (d === 'up') return { x: c.x, y: c.y - 1 };
  if (d === 'down') return { x: c.x, y: c.y + 1 };
  if (d === 'left') return { x: c.x - 1, y: c.y };
  return { x: c.x + 1, y: c.y };
}

const eq = (a: Cell, b: Cell): boolean => a.x === b.x && a.y === b.y;

const smallConfig = { ...DEFAULT_SNAKE_CONFIG, ghostDelay: 3, ghostLength: 2 };

describe('ghostCellsFromHistory (window indexing)', () => {
  const history = deepFreeze(Array.from({ length: 10 }, (_, i) => ({ x: i, y: 0 })));

  it('returns history[len - delay - length, len - delay) oldest first', () => {
    // len 10, delay 3, length 2 -> indices 5 and 6
    expect(ghostCellsFromHistory(history, smallConfig)).toEqual([
      { x: 5, y: 0 },
      { x: 6, y: 0 },
    ]);
  });

  it('gives no ghost cells when the history is not longer than the delay', () => {
    for (let len = 0; len <= smallConfig.ghostDelay; len += 1) {
      expect(ghostCellsFromHistory(history.slice(0, len), smallConfig)).toEqual([]);
    }
  });

  it('gives a partial window when history is longer than the delay but shorter than delay + length', () => {
    // len 4, delay 3, length 2 -> end 1, start 0 -> one cell
    expect(ghostCellsFromHistory(history.slice(0, 4), smallConfig)).toEqual([{ x: 0, y: 0 }]);
  });

  it('is deterministic and does not alias the history cells', () => {
    const a = ghostCellsFromHistory(history, smallConfig);
    const b = ghostCellsFromHistory(history, smallConfig);
    expect(a).toEqual(b);
    expect(a[0]).not.toBe(history[5]);
  });

  it('uses the default config (delay 15, length 6)', () => {
    const long = Array.from({ length: 30 }, (_, i) => ({ x: i % 20, y: Math.floor(i / 20) }));
    const cells = ghostCellsFromHistory(long, DEFAULT_SNAKE_CONFIG);
    expect(cells).toHaveLength(6);
    expect(cells[0]).toEqual(long[9]);
    expect(cells[5]).toEqual(long[14]);
  });

  it('agrees with upcomingGhostCells in spawn.ts for every lookahead tick', () => {
    for (let i = 0; i < ITERATIONS; i += 1) {
      const rand = makeRand(mixSeed(0x6057, i));
      const len = rand(40);
      const hist = Array.from({ length: len }, () => ({ x: rand(20), y: rand(20) }));
      const expected: Cell[] = [];
      for (let k = 1; k <= DEFAULT_SNAKE_CONFIG.lookaheadTicks; k += 1) {
        const extended = hist.concat(Array.from({ length: k }, () => ({ x: -1, y: -1 })));
        expected.push(...ghostCellsFromHistory(extended, DEFAULT_SNAKE_CONFIG));
      }
      expect(upcomingGhostCells(hist, DEFAULT_SNAKE_CONFIG)).toEqual(expected);
    }
  });
});

describe('lethalCells (Req 18.13 revised: no immunity for the head cell or the cell ahead)', () => {
  it('returns every ghost cell, including the head cell and the cell directly ahead', () => {
    const cells = deepFreeze([
      { x: 5, y: 5 },
      { x: 6, y: 5 },
      { x: 5, y: 4 },
      { x: 9, y: 9 },
    ]);
    // Old rule (superseded): lethalCells(cells, head (5,5), 'right') dropped (5,5) and (6,5).
    expect(lethalCells(cells)).toEqual(cells);
  });

  it('returns fresh copies and does not mutate the input (seeded)', () => {
    for (let i = 0; i < ITERATIONS; i += 1) {
      const rand = makeRand(mixSeed(0x1717, i));
      const cells = deepFreeze(
        Array.from({ length: rand(12) }, () => ({ x: rand(6), y: rand(6) })),
      );
      const result = lethalCells(cells);
      expect(result).toEqual(cells);
      result.forEach((c, k) => expect(c).not.toBe(cells[k]));
    }
  });
});

describe('ghostBlocksActivation (Req 18.10)', () => {
  const head = { x: 5, y: 5 };
  it('blocks when a ghost cell is on the head or on a straight, left, or right neighbor', () => {
    for (const c of [
      { x: 5, y: 5 },
      { x: 6, y: 5 },
      { x: 5, y: 4 },
      { x: 5, y: 6 },
    ]) {
      expect(ghostBlocksActivation([c], head, 'right')).toBe(true);
    }
  });
  it('does not block for the reverse neighbor or far cells', () => {
    expect(ghostBlocksActivation([{ x: 4, y: 5 }, { x: 9, y: 9 }], head, 'right')).toBe(false);
  });
});

describe('ghost state transitions (Req 18.7, 18.9)', () => {
  it('startWarning uses warningTicks', () => {
    expect(startWarning(DEFAULT_SNAKE_CONFIG)).toEqual({ kind: 'warning', remaining: 20 });
    expect(startWarning({ warningTicks: 4 })).toEqual({ kind: 'warning', remaining: 4 });
  });

  it('counts the warning down, then armPending, then lethal on the next advance', () => {
    let ghost: GhostState = startWarning({ warningTicks: 3 });
    const seen: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      ghost = advanceGhostState(ghost);
      seen.push(ghost.kind === 'warning' ? `warning${ghost.remaining}` : ghost.kind);
    }
    expect(seen).toEqual(['warning2', 'warning1', 'armPending', 'lethal', 'lethal']);
  });

  it('is never lethal on the advance that ends the warning', () => {
    for (let n = 1; n <= 40; n += 1) {
      let ghost: GhostState = startWarning({ warningTicks: n });
      for (let i = 0; i < n; i += 1) ghost = advanceGhostState(ghost);
      expect(ghost).toEqual({ kind: 'armPending' });
      expect(isGhostLethal(ghost, 'full')).toBe(false);
      expect(advanceGhostState(ghost)).toEqual({ kind: 'lethal' });
    }
  });

  it('leaves harmless, lethal, and frozen unchanged and does not mutate input', () => {
    for (const g of [{ kind: 'harmless' }, { kind: 'lethal' }, { kind: 'frozen' }] as GhostState[]) {
      const frozen = deepFreeze({ ...g });
      expect(advanceGhostState(frozen)).toBe(frozen);
    }
    const warning = deepFreeze({ kind: 'warning', remaining: 5 } as GhostState);
    expect(advanceGhostState(warning)).toEqual({ kind: 'warning', remaining: 4 });
    expect(warning).toEqual({ kind: 'warning', remaining: 5 });
  });
});

describe('freezeGhost (Req 18.15)', () => {
  it('returns a frozen harmless state and an explicit copy of the cells', () => {
    const cells = [
      { x: 1, y: 1 },
      { x: 2, y: 1 },
    ];
    const { ghost, frozenCells } = freezeGhost(deepFreeze(cells.map((c) => ({ ...c }))));
    expect(ghost).toEqual({ kind: 'frozen' });
    expect(frozenCells).toEqual(cells);
    expect(isGhostLethal(ghost, 'full')).toBe(false);
  });

  it('shares no objects with the source and stays unchanged when the source changes', () => {
    const source = [{ x: 3, y: 3 }];
    const { frozenCells } = freezeGhost(source);
    expect(frozenCells[0]).not.toBe(source[0]);
    source[0].x = 99;
    expect(frozenCells).toEqual([{ x: 3, y: 3 }]);
  });

  it('a frozen state stays frozen on every advance', () => {
    let ghost: GhostState = freezeGhost([]).ghost;
    for (let i = 0; i < 5; i += 1) ghost = advanceGhostState(ghost);
    expect(ghost).toEqual({ kind: 'frozen' });
  });
});

describe('isGhostLethal (fallback-tier harmless rule, Req 17.12, 18.16)', () => {
  it('is lethal only for the lethal state with a full-tier fragment', () => {
    const lethal: GhostState = { kind: 'lethal' };
    expect(isGhostLethal(lethal, 'full')).toBe(true);
    expect(isGhostLethal(lethal, 'reachable')).toBe(false);
    expect(isGhostLethal(lethal, 'anyFree')).toBe(false);
  });
  it('is never lethal for the other states', () => {
    for (const g of [
      { kind: 'harmless' },
      { kind: 'warning', remaining: 3 },
      { kind: 'armPending' },
      { kind: 'frozen' },
    ] as GhostState[]) {
      expect(isGhostLethal(g, 'full')).toBe(false);
    }
  });
});

describe('evaluateGhostThreat (shared step 5 and ghostStatus evaluation, Req 18.22 to 18.25)', () => {
  const body = deepFreeze([
    { x: 10, y: 10 },
    { x: 9, y: 10 },
    { x: 8, y: 10 },
  ]);
  const shown = deepFreeze([{ x: 10, y: 9 }, { x: 10, y: 11 }, { x: 3, y: 3 }]);

  function threatState(over: Partial<GhostThreatState> = {}): GhostThreatState {
    return {
      ghost: { kind: 'lethal' },
      placementTier: 'full',
      body,
      dir: 'right',
      queue: [],
      fragment: { x: 1, y: 1 },
      fragments: 8,
      ...over,
    };
  }

  it('maps non-lethal ghost states to their own status with no lethal cells', () => {
    const cases: [Partial<GhostThreatState>, string][] = [
      [{ ghost: { kind: 'frozen' } }, 'frozen'],
      [{ ghost: { kind: 'warning', remaining: 4 } }, 'warning'],
      [{ ghost: { kind: 'armPending' } }, 'armPending'],
      [{ ghost: { kind: 'harmless' }, fragments: 6 }, 'harmless'],
    ];
    for (const [over, status] of cases) {
      const result = evaluateGhostThreat(threatState(over), shown, DEFAULT_SNAKE_CONFIG);
      expect(result).toEqual({ lethal: [], status });
    }
  });

  it('is hidden for a harmless ghost before fragment 5 or without cells', () => {
    const harmless: Partial<GhostThreatState> = { ghost: { kind: 'harmless' } };
    expect(
      evaluateGhostThreat(threatState({ ...harmless, fragments: 4 }), shown, DEFAULT_SNAKE_CONFIG).status,
    ).toBe('hidden');
    expect(
      evaluateGhostThreat(threatState({ ...harmless, fragments: 6 }), [], DEFAULT_SNAKE_CONFIG).status,
    ).toBe('hidden');
  });

  it('is fallback for a lethal state with a fallback-tier fragment', () => {
    for (const tier of ['reachable', 'anyFree'] as const) {
      const result = evaluateGhostThreat(threatState({ placementTier: tier }), shown, DEFAULT_SNAKE_CONFIG);
      expect(result).toEqual({ lethal: [], status: 'fallback' });
    }
  });

  it('is lethal with EVERY cell lethal (no head or cell-ahead exclusion) when a free move exists', () => {
    // Old rule (superseded): the head cell (10,10) and the cell ahead (11,10) were dropped.
    // Fixture: head (10,10) heading right. Ghost cells cover the head cell, the cell ahead
    // (straight), a turn cell (up, 10,9) and a far cell (3,3). Down (10,11) is deliberately NOT
    // a ghost cell, so exactly one legal move (down) stays free and the dematerialization
    // override does not apply; the ghost therefore stays lethal with every cell lethal.
    const cells = [{ x: 10, y: 9 }, { x: 3, y: 3 }, { x: 10, y: 10 }, { x: 11, y: 10 }];
    const result = evaluateGhostThreat(threatState(), cells, DEFAULT_SNAKE_CONFIG);
    expect(result.status).toBe('lethal');
    expect(result.lethal).toEqual(cells);
    expect(result.lethal).toContainEqual({ x: 10, y: 10 }); // head cell is not excluded
    expect(result.lethal).toContainEqual({ x: 11, y: 10 }); // cell ahead is not excluded
    expect(cells).not.toContainEqual({ x: 10, y: 11 }); // the free alternative
    expect(result.lethal).not.toContainEqual({ x: 10, y: 11 });
  });

  it('the cell ahead being a ghost cell makes straight lethal, so up/down alone may stay free', () => {
    const result = evaluateGhostThreat(threatState(), [{ x: 11, y: 10 }], DEFAULT_SNAKE_CONFIG);
    expect(result).toEqual({ lethal: [{ x: 11, y: 10 }], status: 'lethal' });
  });

  it('is dematerialized (no lethal cells) when the override applies, then lethal again', () => {
    // Head on the right wall heading right: straight is the wall, up and down are ghost cells.
    const wallBody = deepFreeze([{ x: 19, y: 10 }, { x: 18, y: 10 }, { x: 17, y: 10 }]);
    const wallCells = deepFreeze([{ x: 19, y: 9 }, { x: 19, y: 11 }]);
    const wall = threatState({ body: wallBody });
    expect(evaluateGhostThreat(wall, wallCells, DEFAULT_SNAKE_CONFIG)).toEqual({
      lethal: [],
      status: 'dematerialized',
    });
    // Free the downward cell: one body-free, ghost-free move exists, so the ghost is effective.
    const free = evaluateGhostThreat(wall, [{ x: 19, y: 9 }], DEFAULT_SNAKE_CONFIG);
    expect(free.status).toBe('lethal');
    expect(free.lethal).toEqual([{ x: 19, y: 9 }]);
  });

  it('does not depend on the queue and does not mutate its input', () => {
    const a = evaluateGhostThreat(threatState({ queue: ['up'] }), shown, DEFAULT_SNAKE_CONFIG);
    const b = evaluateGhostThreat(threatState({ queue: [] }), shown, DEFAULT_SNAKE_CONFIG);
    expect(a).toEqual(b);
  });

  it('isGhostEffectivelyLethal reads the stored status only', () => {
    expect(isGhostEffectivelyLethal({ ghostStatus: 'lethal' })).toBe(true);
    for (const s of ['hidden', 'harmless', 'warning', 'armPending', 'dematerialized', 'fallback', 'frozen'] as const) {
      expect(isGhostEffectivelyLethal({ ghostStatus: s })).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// Pursuit (task 2.17, Properties 44, 46; Req 18.30 to 18.37)
// ---------------------------------------------------------------------------

describe('replay to pursuit conversion (Req 18.30)', () => {
  it('reverses the replay window so the newest cell is the head, with no teleport', () => {
    const replayWindow = deepFreeze([{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 3, y: 1 }]);
    const { body, dir } = ghostBodyFromReplay(replayWindow, 'up');
    expect(body).toEqual([{ x: 3, y: 1 }, { x: 2, y: 1 }, { x: 1, y: 1 }]);
    expect(dir).toBe('right');
    body.forEach((c) => expect(replayWindow.includes(c)).toBe(false));
  });

  it('uses the fallback direction for a single cell and null for no cells', () => {
    expect(ghostBodyFromReplay([{ x: 4, y: 4 }], 'left')).toEqual({
      body: [{ x: 4, y: 4 }],
      dir: 'left',
    });
    expect(ghostBodyFromReplay([], 'left')).toEqual({ body: [], dir: null });
  });

  it('directionBetween maps single orthogonal steps and rejects anything else', () => {
    expect(directionBetween({ x: 2, y: 2 }, { x: 3, y: 2 })).toBe('right');
    expect(directionBetween({ x: 2, y: 2 }, { x: 1, y: 2 })).toBe('left');
    expect(directionBetween({ x: 2, y: 2 }, { x: 2, y: 3 })).toBe('down');
    expect(directionBetween({ x: 2, y: 2 }, { x: 2, y: 1 })).toBe('up');
    expect(directionBetween({ x: 2, y: 2 }, { x: 2, y: 2 })).toBeNull();
    expect(directionBetween({ x: 2, y: 2 }, { x: 4, y: 2 })).toBeNull();
  });
});

describe('reactionCorridor and snapshotLethalCells', () => {
  it('lists the cells directly ahead of the head in the held direction', () => {
    expect(reactionCorridor({ x: 5, y: 5 }, 'right', 2)).toEqual([{ x: 6, y: 5 }, { x: 7, y: 5 }]);
    expect(reactionCorridor({ x: 5, y: 5 }, 'up', 1)).toEqual([{ x: 5, y: 4 }]);
    expect(reactionCorridor({ x: 5, y: 5 }, 'up', 0)).toEqual([]);
  });

  it('snapshotLethalCells is every stored cell for status lethal and none otherwise', () => {
    const cells = [{ x: 1, y: 1 }, { x: 2, y: 1 }];
    expect(snapshotLethalCells({ ghostStatus: 'lethal', ghostCells: cells })).toEqual(cells);
    for (const s of ['hidden', 'harmless', 'warning', 'armPending', 'dematerialized', 'fallback', 'frozen'] as const) {
      expect(snapshotLethalCells({ ghostStatus: s, ghostCells: cells })).toEqual([]);
    }
  });
});

describe('pursuit speed (Req 18.36)', () => {
  const periods = DEFAULT_SNAKE_CONFIG.pursuitPeriods;

  it('moves 1 of every 2 ticks at 7 fragments and 2 of every 3 at 8, for any window alignment', () => {
    for (let start = 0; start < 12; start += 1) {
      let at7 = 0;
      let at8 = 0;
      for (let k = 0; k < 6; k += 1) if (pursuitMovesOnTick(start + k, 7, periods)) at7 += 1;
      for (let k = 0; k < 6; k += 1) if (pursuitMovesOnTick(start + k, 8, periods)) at8 += 1;
      expect(at7).toBe(3); // 6 ticks, 1 per 2
      expect(at8).toBe(4); // 6 ticks, 2 per 3
    }
  });

  it('selects the period of the nearest lower fragment count', () => {
    expect(pursuitPeriodFor(7, periods)).toEqual({ moves: 1, ticks: 2 });
    expect(pursuitPeriodFor(8, periods)).toEqual({ moves: 2, ticks: 3 });
    expect(pursuitPeriodFor(9, periods)).toEqual({ moves: 2, ticks: 3 });
    expect(pursuitPeriodFor(5, periods)).toEqual({ moves: 1, ticks: 2 });
  });
});

describe('pursuitMove (Property 44: deterministic with a fixed tie-break)', () => {
  const GRID = 10;
  function input(over: Partial<PursuitInput> = {}): PursuitInput {
    return deepFreeze({
      body: [{ x: 5, y: 5 }],
      dir: null,
      playerHead: { x: 8, y: 8 },
      playerDir: 'right' as Dir,
      fragment: null,
      gridSize: GRID,
      corridorCells: 0,
      ...over,
    });
  }

  it('uses the fixed order up, left, down, right', () => {
    expect([...PURSUIT_DIR_ORDER]).toEqual(['up', 'left', 'down', 'right']);
  });

  it('breaks ties in the fixed order', () => {
    // Player (8,8): down (5,6) and right (6,5) both have distance 5; down wins (down before right).
    expect(pursuitMove(input()).dir).toBe('down');
    // Player (2,2): up (5,4) and left (4,5) both have distance 5; up wins.
    expect(pursuitMove(input({ playerHead: { x: 2, y: 2 } })).dir).toBe('up');
    // Player (2,8): left (4,5) and down (5,6) both have distance 5; left wins.
    expect(pursuitMove(input({ playerHead: { x: 2, y: 8 } })).dir).toBe('left');
  });

  it('moves the head exactly one cell and keeps the length', () => {
    const result = pursuitMove(
      input({ body: [{ x: 5, y: 5 }, { x: 4, y: 5 }, { x: 3, y: 5 }], dir: 'right' }),
    );
    expect(result.moved).toBe(true);
    expect(result.body).toHaveLength(3);
    expect(result.body.slice(1)).toEqual([{ x: 5, y: 5 }, { x: 4, y: 5 }]);
  });

  it('uses the 180-degree reverse only when no other direction is allowed', () => {
    // Corner (0,0), heading up (reverse = down). Up and left leave the grid; right holds the
    // fragment, so only the reverse (down) remains.
    const corner = input({
      body: [{ x: 0, y: 0 }],
      dir: 'up',
      fragment: { x: 1, y: 0 },
      playerHead: { x: 9, y: 9 },
    });
    const reversed = pursuitMove(corner);
    expect(reversed.moved).toBe(true);
    expect(reversed.dir).toBe('down');
    expect(reversed.body).toEqual([{ x: 0, y: 1 }]);
    // With another legal direction available, the reverse is not taken even if it is closer.
    const open = pursuitMove(
      input({ body: [{ x: 5, y: 5 }], dir: 'up', playerHead: { x: 5, y: 9 } }),
    );
    expect(open.dir).not.toBe('down');
  });

  it('stays stationary when no direction is allowed, keeping body and direction', () => {
    const stuck = input({
      body: [{ x: 0, y: 0 }],
      dir: 'up',
      fragment: { x: 1, y: 0 },
      playerHead: { x: 0, y: 1 }, // the reverse target is the player's head
    });
    const result = pursuitMove(stuck);
    expect(result).toEqual({ body: [{ x: 0, y: 0 }], dir: 'up', moved: false });
  });

  it('never enters the corridor, the player head, the fragment, its own body, or the wall', () => {
    const corridor = pursuitMove(
      input({
        body: [{ x: 5, y: 5 }],
        playerHead: { x: 3, y: 5 },
        playerDir: 'right',
        corridorCells: 2, // (4,5) and (5,5)
      }),
    );
    expect(corridor.body[0]).not.toEqual({ x: 4, y: 5 });
  });

  it('Properties 44 and 46 over seeded grids: rule, determinism, continuity, no exclusions', () => {
    const grid = 8;
    for (let i = 0; i < ITERATIONS; i += 1) {
      const rand = makeRand(mixSeed(0x4444, i));
      // Self-avoiding in-grid ghost body, head first, built by a random walk.
      const body: Cell[] = [{ x: rand(grid), y: rand(grid) }];
      const wanted = 1 + rand(6);
      while (body.length < wanted) {
        const last = body[body.length - 1];
        const options = DIRS.map((d) => ahead(last, d)).filter(
          (c) =>
            c.x >= 0 && c.y >= 0 && c.x < grid && c.y < grid && !body.some((b) => eq(b, c)),
        );
        if (options.length === 0) break;
        body.push(options[rand(options.length)]);
      }
      const dir: Dir | null = i % 5 === 0 ? null : DIRS[rand(4)];
      const playerHead = { x: rand(grid), y: rand(grid) };
      const playerDir = DIRS[rand(4)];
      const fragment = rand(3) === 0 ? null : { x: rand(grid), y: rand(grid) };
      const corridorCells = rand(4);
      const frozenInput = deepFreeze({
        body,
        dir,
        playerHead,
        playerDir,
        fragment,
        gridSize: grid,
        corridorCells,
      });
      const result = pursuitMove(frozenInput);
      expect(pursuitMove(frozenInput)).toEqual(result);

      // Independent oracle.
      const head = body[0];
      const corridor = reactionCorridor(playerHead, playerDir, corridorCells);
      const allowed = (d: Dir): boolean => {
        const t = ahead(head, d);
        return (
          t.x >= 0 &&
          t.y >= 0 &&
          t.x < grid &&
          t.y < grid &&
          !body.some((b) => eq(b, t)) &&
          !eq(t, playerHead) &&
          !corridor.some((c) => eq(c, t)) &&
          (fragment === null || !eq(t, fragment))
        );
      };
      const reverse: Dir | null =
        dir === null ? null : ({ up: 'down', down: 'up', left: 'right', right: 'left' } as const)[dir];
      const dist = (d: Dir): number => {
        const t = ahead(head, d);
        return Math.abs(t.x - playerHead.x) + Math.abs(t.y - playerHead.y);
      };
      const primary = (['up', 'left', 'down', 'right'] as const).filter(
        (d) => d !== reverse && allowed(d),
      );
      const candidates = primary.length > 0 ? primary : reverse !== null && allowed(reverse) ? [reverse] : [];
      if (candidates.length === 0) {
        expect(result.moved).toBe(false);
        expect(result.body).toEqual(body);
        expect(result.dir).toBe(dir);
      } else {
        const expected = candidates.reduce((best, d) => (dist(d) < dist(best) ? d : best));
        expect(result.moved).toBe(true);
        expect(result.dir).toBe(expected);
        expect(result.body[0]).toEqual(ahead(head, expected));
        expect(result.body).toHaveLength(body.length);
        expect(result.body.slice(1)).toEqual(body.slice(0, -1));
      }
    }
  });
});
