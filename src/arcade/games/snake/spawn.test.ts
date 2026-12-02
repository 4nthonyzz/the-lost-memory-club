/**
 * Tests for SNAKE.EXE fragment placement (task 2.2, Property 15).
 * Node environment, seeded generators, deep-frozen inputs.
 */

import { describe, expect, it } from 'vitest';
import { next, nextInt } from '../../shared/rng';
import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import type { Cell, GhostState } from './config';
import {
  cellKey,
  isGhostClear,
  neighbors,
  placeFragment,
  reachableFrom,
  upcomingGhostCells,
  type PlacementResult,
  type SpawnConfig,
  type SpawnInput,
} from './spawn';

const ITERATIONS = DEFAULT_SHARED_LIMITS.propertyIterations;

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

function allCells(n: number): Cell[] {
  const out: Cell[] = [];
  for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) out.push({ x, y });
  return out;
}

const BASE: SpawnConfig = {
  gridSize: 5,
  ghostDelay: 15,
  ghostLength: 5,
  lookaheadTicks: 5,
  rerollLimit: 10,
  pursuitPlacementRadius: 2,
};

function input(parts: Partial<SpawnInput> & { body: Cell[] }): SpawnInput {
  return {
    ghost: { kind: 'harmless' },
    ghostCells: [],
    history: [],
    ...parts,
  };
}

function cellOf(result: PlacementResult): Cell {
  if ('boardFull' in result) throw new Error('expected a cell, got boardFull');
  return result.cell;
}

function tierOf(result: PlacementResult): string {
  return 'boardFull' in result ? 'boardFull' : result.tier;
}

// ---------------------------------------------------------------------------
// Utilities and helpers
// ---------------------------------------------------------------------------

describe('cellKey and neighbors', () => {
  it('builds distinct keys and respects grid edges', () => {
    expect(cellKey({ x: 1, y: 2 })).not.toBe(cellKey({ x: 2, y: 1 }));
    expect(neighbors({ x: 0, y: 0 }, 5)).toHaveLength(2);
    expect(neighbors({ x: 4, y: 4 }, 5)).toHaveLength(2);
    expect(neighbors({ x: 2, y: 0 }, 5)).toHaveLength(3);
    expect(neighbors({ x: 2, y: 2 }, 5)).toHaveLength(4);
  });
});

describe('reachableFrom (BFS)', () => {
  const walls = (cells: Cell[]) => new Set(cells.map(cellKey));

  it('walks a serpentine maze and reaches every open cell', () => {
    const wallCells: Cell[] = [];
    for (let x = 0; x <= 3; x += 1) wallCells.push({ x, y: 1 });
    for (let x = 1; x <= 4; x += 1) wallCells.push({ x, y: 3 });
    const reach = reachableFrom({ x: 0, y: 0 }, walls(wallCells), 5);
    expect(reach.size).toBe(25 - wallCells.length);
    expect(reach.has(cellKey({ x: 4, y: 4 }))).toBe(true);
    expect(reach.has(cellKey({ x: 0, y: 1 }))).toBe(false);
  });

  it('is cut off when the maze is closed', () => {
    const wallCells: Cell[] = [];
    for (let x = 0; x <= 4; x += 1) wallCells.push({ x, y: 1 });
    const reach = reachableFrom({ x: 0, y: 0 }, walls(wallCells), 5);
    expect(reach.size).toBe(5);
    expect(reach.has(cellKey({ x: 0, y: 2 }))).toBe(false);
  });

  it('always includes the start, even when it is listed as blocked, and stays in the grid', () => {
    const reach = reachableFrom({ x: 0, y: 0 }, walls([{ x: 0, y: 0 }]), 3);
    expect(reach.size).toBe(9);
    expect(reach.has(cellKey({ x: -1, y: 0 }))).toBe(false);
    expect(reach.has(cellKey({ x: 3, y: 0 }))).toBe(false);
  });

  it('does not move diagonally', () => {
    const reach = reachableFrom({ x: 0, y: 0 }, walls([{ x: 1, y: 0 }, { x: 0, y: 1 }]), 3);
    expect(reach.size).toBe(1);
  });
});

describe('ghost-clear helpers', () => {
  const cfg = { ghostDelay: 3, ghostLength: 1, lookaheadTicks: 2 };
  const hist: Cell[] = [0, 1, 2, 3, 4, 5].map((i) => ({ x: i, y: 0 }));

  it('returns the cells the ghost shows over the next lookahead ticks', () => {
    // Current window is slice(2, 3) = h2; next two ticks show h3 and h4.
    expect(upcomingGhostCells(hist, cfg)).toEqual([hist[3], hist[4]]);
  });

  it('handles short histories without wrapping around', () => {
    const short = hist.slice(0, 2);
    expect(upcomingGhostCells(short, cfg)).toEqual([hist[0]]);
    expect(upcomingGhostCells([], cfg)).toEqual([]);
  });

  it('returns nothing when lookaheadTicks is 0', () => {
    expect(upcomingGhostCells(hist, { ...cfg, lookaheadTicks: 0 })).toEqual([]);
  });

  it('does not mutate the history', () => {
    const frozen = deepFreeze(hist.map((c) => ({ ...c })));
    expect(() => upcomingGhostCells(frozen, cfg)).not.toThrow();
  });

  it('isGhostClear rejects current and upcoming ghost cells only', () => {
    const current = [{ x: 1, y: 1 }];
    const upcoming = [{ x: 2, y: 2 }];
    expect(isGhostClear({ x: 1, y: 1 }, current, upcoming)).toBe(false);
    expect(isGhostClear({ x: 2, y: 2 }, current, upcoming)).toBe(false);
    expect(isGhostClear({ x: 3, y: 3 }, current, upcoming)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Tiers on constructed grids
// ---------------------------------------------------------------------------

describe('placeFragment tiers on constructed grids', () => {
  it("tier 'full' finds the only eligible cell by scan regardless of seed (priority by construction)", () => {
    const head = { x: 0, y: 0 };
    const target = { x: 3, y: 3 };
    // Every free cell except the target is a current ghost cell, so the target is the only
    // full-eligible cell. Random draws almost never hit it; the scan must still return 'full'.
    const ghostCells = allCells(5).filter(
      (c) => cellKey(c) !== cellKey(head) && cellKey(c) !== cellKey(target),
    );
    const frozen = deepFreeze(input({ body: [head], ghostCells }));
    for (let seed = 0; seed < ITERATIONS; seed += 1) {
      const result = placeFragment(frozen, BASE, seed);
      expect(tierOf(result)).toBe('full');
      expect(cellOf(result)).toEqual(target);
    }
  });

  it("tier 'full' with rerollLimit 0 uses the scan only", () => {
    const result = placeFragment(input({ body: [{ x: 0, y: 0 }] }), { ...BASE, rerollLimit: 0 }, 7);
    expect(result).toEqual({ cell: { x: 1, y: 0 }, tier: 'full', seed: 7 });
  });

  it("tier 'reachable' is chosen when the only free cell is inside the lookahead", () => {
    const cfg: SpawnConfig = {
      gridSize: 5,
      ghostDelay: 3,
      ghostLength: 1,
      lookaheadTicks: 2,
      rerollLimit: 10,
      pursuitPlacementRadius: 2,
    };
    const head = { x: 0, y: 0 };
    const target = { x: 3, y: 3 };
    // history = [target, h1, h2]: tick+1 shows history[0] = target.
    const history = [target, { x: 0, y: 0 }, { x: 0, y: 0 }];
    expect(upcomingGhostCells(history, cfg)).toContainEqual(target);
    const ghostCells = allCells(5).filter(
      (c) => cellKey(c) !== cellKey(head) && cellKey(c) !== cellKey(target),
    );
    const result = placeFragment(deepFreeze(input({ body: [head], ghostCells, history })), cfg, 3);
    expect(tierOf(result)).toBe('reachable');
    expect(cellOf(result)).toEqual(target);
  });

  function walledGrid(ghost: GhostState, ghostCells: Cell[]): SpawnInput {
    // Head (1,0) touches column 2; body fills columns 0 and 1; column 2 is left to the ghost.
    const body: Cell[] = [{ x: 1, y: 0 }];
    for (const c of allCells(5)) {
      if (c.x <= 1 && !(c.x === 1 && c.y === 0)) body.push(c);
    }
    return input({ body, ghost, ghostCells });
  }

  const column2: Cell[] = [0, 1, 2, 3, 4].map((y) => ({ x: 2, y }));

  it("tier 'anyFree' is chosen when a lethal ghost wall cuts off every free cell", () => {
    const result = placeFragment(deepFreeze(walledGrid({ kind: 'lethal' }, column2)), BASE, 11);
    // Free cells are column 2 (current ghost cells) and columns 3 and 4 (cut off by the lethal
    // wall). No reachable, ghost-free cell exists, so the first free cell wins.
    expect(tierOf(result)).toBe('anyFree');
    expect(cellOf(result)).toEqual({ x: 2, y: 0 });
  });

  it("the same wall is harmless when the ghost is not lethal, so tier 'full' is possible", () => {
    const result = placeFragment(deepFreeze(walledGrid({ kind: 'warning', remaining: 5 }, column2)), BASE, 11);
    expect(tierOf(result)).toBe('full');
    expect(cellOf(result).x).toBeGreaterThanOrEqual(3);
  });

  it("tier 'anyFree' when the body walls off the free cells", () => {
    const body: Cell[] = [{ x: 0, y: 0 }];
    for (const c of allCells(5)) {
      if (c.x <= 2 && !(c.x === 0 && c.y === 0)) body.push(c);
    }
    const result = placeFragment(deepFreeze(input({ body })), BASE, 5);
    expect(tierOf(result)).toBe('anyFree');
    expect(cellOf(result)).toEqual({ x: 3, y: 0 });
  });

  it('never places on a body cell when one free cell remains, and finds it', () => {
    const free = { x: 4, y: 2 };
    const body = allCells(5).filter((c) => cellKey(c) !== cellKey(free));
    const result = placeFragment(deepFreeze(input({ body })), BASE, 1);
    expect(cellOf(result)).toEqual(free);
  });

  it('reports board-full on a fully covered grid and leaves the seed unchanged', () => {
    const result = placeFragment(deepFreeze(input({ body: allCells(5) })), BASE, 99);
    expect(result).toEqual({ boardFull: true, seed: 99 });
  });

  it('treats an empty body as everything reachable', () => {
    const result = placeFragment(input({ body: [] }), BASE, 4);
    expect(tierOf(result)).toBe('full');
  });
});

// ---------------------------------------------------------------------------
// Determinism and immutability
// ---------------------------------------------------------------------------

describe('placeFragment determinism and purity', () => {
  it('returns the same cell, tier, and seed for the same inputs', () => {
    const state = deepFreeze(input({ body: [{ x: 2, y: 2 }, { x: 1, y: 2 }] }));
    const a = placeFragment(state, BASE, 1234);
    const b = placeFragment(state, BASE, 1234);
    expect(a).toEqual(b);
  });

  it('advances the seed when it draws and differs across seeds', () => {
    const state = input({ body: [{ x: 2, y: 2 }] });
    const results = new Set<string>();
    for (let seed = 0; seed < 20; seed += 1) {
      const r = placeFragment(state, { ...BASE, gridSize: 20 }, seed);
      results.add(cellKey(cellOf(r)));
      expect(r.seed).not.toBe(seed);
    }
    expect(results.size).toBeGreaterThan(1);
  });
});

// ---------------------------------------------------------------------------
// Property 15 over seeded random states
// ---------------------------------------------------------------------------

interface Rng {
  seed: number;
}

function draw(rng: Rng, max: number): number {
  const r = nextInt(rng.seed, max);
  rng.seed = r.seed;
  return r.value;
}

function randomCase(caseSeed: number): { state: SpawnInput; config: SpawnConfig; seed: number } {
  const rng: Rng = { seed: next(caseSeed).seed };
  const gridSize = 4 + draw(rng, 5);
  const total = gridSize * gridSize;
  const shape = draw(rng, 6);
  let bodyLen: number;
  if (shape === 0) bodyLen = total; // fully covered
  else if (shape === 1) bodyLen = total - 1; // one free cell
  else if (shape === 2) bodyLen = Math.max(1, total - 1 - draw(rng, 4)); // nearly full
  else bodyLen = 1 + draw(rng, total);

  const shuffled = allCells(gridSize);
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = draw(rng, i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const body = shuffled.slice(0, bodyLen);

  const ghostDelay = 1 + draw(rng, 6);
  const ghostLength = 1 + draw(rng, 4);
  const lookaheadTicks = draw(rng, ghostDelay + 1);
  const histLen = draw(rng, 31);
  const history: Cell[] = [];
  for (let i = 0; i < histLen; i += 1) {
    history.push({ x: draw(rng, gridSize), y: draw(rng, gridSize) });
  }
  const ghostCells = history.slice(
    Math.max(0, histLen - ghostDelay - ghostLength),
    Math.max(0, histLen - ghostDelay),
  );
  const kinds: GhostState[] = [
    { kind: 'harmless' },
    { kind: 'warning', remaining: 3 },
    { kind: 'armPending' },
    { kind: 'lethal' },
    { kind: 'frozen' },
  ];
  const ghost = kinds[draw(rng, kinds.length)];
  const rerollLimit = draw(rng, 11);

  return {
    state: deepFreeze({ body, ghost, ghostCells, history }),
    config: deepFreeze({
      gridSize,
      ghostDelay,
      ghostLength,
      lookaheadTicks,
      rerollLimit,
      pursuitPlacementRadius: 2,
    }),
    seed: rng.seed,
  };
}

/** Independent oracle: flood fill with a plain stack. */
function oracleReachable(state: SpawnInput, gridSize: number): Set<string> | null {
  if (state.body.length === 0) return null;
  const blocked = new Set(state.body.map(cellKey));
  if (state.ghost.kind === 'lethal') for (const g of state.ghostCells) blocked.add(cellKey(g));
  const head = state.body[0];
  const seen = new Set([cellKey(head)]);
  const stack = [head];
  while (stack.length > 0) {
    const c = stack.pop() as Cell;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = { x: c.x + dx, y: c.y + dy };
      if (n.x < 0 || n.y < 0 || n.x >= gridSize || n.y >= gridSize) continue;
      const key = cellKey(n);
      if (seen.has(key) || blocked.has(key)) continue;
      seen.add(key);
      stack.push(n);
    }
  }
  return seen;
}

/** Independent oracle for the lookahead: simulate k more ticks with dummy head entries. */
function oracleUpcoming(state: SpawnInput, config: SpawnConfig): Set<string> {
  const out = new Set<string>();
  if (state.ghost.kind === 'frozen') return out;
  for (let k = 1; k <= config.lookaheadTicks; k += 1) {
    const padded: Cell[] = [...state.history];
    for (let i = 0; i < k; i += 1) padded.push({ x: -1, y: -1 });
    const end = Math.max(0, padded.length - config.ghostDelay);
    const start = Math.max(0, padded.length - config.ghostDelay - config.ghostLength);
    for (const c of padded.slice(start, end)) if (c.x >= 0) out.add(cellKey(c));
  }
  return out;
}

describe('Property 15: fragment placement validity and tier priority', () => {
  it(`holds over ${ITERATIONS} seeded random and constructed states`, () => {
    for (let i = 0; i < ITERATIONS; i += 1) {
      const { state, config, seed } = randomCase(i + 1);
      const result = placeFragment(state, config, seed);

      const bodyKeys = new Set(state.body.map(cellKey));
      const current = new Set(state.ghostCells.map(cellKey));
      const upcoming = oracleUpcoming(state, config);
      const reach = oracleReachable(state, config.gridSize);
      const cells = allCells(config.gridSize);
      const free = cells.filter((c) => !bodyKeys.has(cellKey(c)));
      const isReach = (c: Cell) => reach === null || reach.has(cellKey(c));
      const fullSet = free.filter(
        (c) => !current.has(cellKey(c)) && !upcoming.has(cellKey(c)) && isReach(c),
      );
      const reachSet = free.filter((c) => !current.has(cellKey(c)) && isReach(c));

      if (free.length === 0) {
        expect(result).toEqual({ boardFull: true, seed });
        continue;
      }
      if ('boardFull' in result) throw new Error(`board-full reported with ${free.length} free cells`);

      // Never on a body cell and always inside the grid.
      expect(bodyKeys.has(cellKey(result.cell))).toBe(false);
      expect(result.cell.x).toBeGreaterThanOrEqual(0);
      expect(result.cell.y).toBeGreaterThanOrEqual(0);
      expect(result.cell.x).toBeLessThan(config.gridSize);
      expect(result.cell.y).toBeLessThan(config.gridSize);

      // Tier priority: highest tier with a candidate.
      const key = cellKey(result.cell);
      if (fullSet.length > 0) {
        expect(result.tier).toBe('full');
        expect(fullSet.map(cellKey)).toContain(key);
      } else if (reachSet.length > 0) {
        expect(result.tier).toBe('reachable');
        expect(key).toBe(cellKey(reachSet[0]));
      } else {
        expect(result.tier).toBe('anyFree');
        expect(key).toBe(cellKey(free[0]));
      }

      // Determinism.
      expect(placeFragment(state, config, seed)).toEqual(result);
    }
  });

  it('exercises every outcome across the generated cases', () => {
    const seen = new Set<string>();
    for (let i = 0; i < ITERATIONS; i += 1) {
      const { state, config, seed } = randomCase(i + 1);
      seen.add(tierOf(placeFragment(state, config, seed)));
    }
    expect(seen.has('full')).toBe(true);
    expect(seen.has('boardFull')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Placement while the ghost pursues (task 2.17, Req 17.9 to 17.12, 17.23)
// ---------------------------------------------------------------------------

describe('placeFragment while the ghost pursues', () => {
  const manhattan = (a: Cell, b: Cell): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

  it('replaces the history lookahead with the pursuit radius exclusion', () => {
    // Window of tick +1 and +2 holds history[0] = (1,0) and history[1] = (2,0).
    const cfg: SpawnConfig = {
      ...BASE,
      ghostDelay: 3,
      ghostLength: 1,
      lookaheadTicks: 2,
      rerollLimit: 0,
      pursuitPlacementRadius: 0,
    };
    const history: Cell[] = [{ x: 1, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 0 }];
    const body = [{ x: 0, y: 0 }];
    const replaying = placeFragment(
      deepFreeze(input({ body, ghost: { kind: 'lethal' }, history })),
      cfg,
      1,
    );
    expect(replaying).toMatchObject({ cell: { x: 3, y: 0 }, tier: 'full' });
    const pursuing = placeFragment(
      deepFreeze(
        input({
          body,
          ghost: { kind: 'lethal' },
          history,
          ghostBody: [{ x: 4, y: 4 }],
          ghostCells: [{ x: 4, y: 4 }],
        }),
      ),
      cfg,
      1,
    );
    expect(pursuing).toMatchObject({ cell: { x: 1, y: 0 }, tier: 'full' });
  });

  it('excludes cells within the pursuit radius of the ghost head in the row-major scan', () => {
    const cfg: SpawnConfig = { ...BASE, rerollLimit: 0 };
    const result = placeFragment(
      deepFreeze(
        input({
          body: [{ x: 0, y: 0 }],
          ghost: { kind: 'lethal' },
          ghostBody: [{ x: 2, y: 0 }],
          ghostCells: [{ x: 2, y: 0 }],
        }),
      ),
      cfg,
      1,
    );
    // (1,0), (2,0), (3,0) and (4,0) are within distance 2 of (2,0).
    expect(result).toMatchObject({ cell: { x: 0, y: 1 }, tier: 'full' });
  });

  it("falls back to 'anyFree' when every free cell is inside the pursuit radius", () => {
    const free = [{ x: 4, y: 3 }, { x: 4, y: 4 }];
    const body = allCells(5).filter((c) => !free.some((f) => cellKey(f) === cellKey(c)));
    const result = placeFragment(
      deepFreeze(
        input({
          body,
          ghost: { kind: 'lethal' },
          ghostBody: [{ x: 4, y: 4 }],
          ghostCells: [{ x: 4, y: 4 }],
        }),
      ),
      BASE,
      3,
    );
    expect(tierOf(result)).toBe('anyFree');
    expect(cellOf(result)).toEqual({ x: 4, y: 3 });
  });

  it('never places on ghost cells or within the radius, and stays deterministic (seeded)', () => {
    const cfg: SpawnConfig = { ...BASE, gridSize: 12 };
    for (let i = 0; i < ITERATIONS; i += 1) {
      const rng: Rng = { seed: next(i + 77).seed };
      const ghostHead = { x: draw(rng, 12), y: draw(rng, 12) };
      const ghostBody = [ghostHead, { x: Math.min(11, ghostHead.x + 1), y: ghostHead.y }];
      const playerHead = { x: draw(rng, 12), y: draw(rng, 12) };
      const state = deepFreeze(
        input({
          body: [playerHead],
          ghost: { kind: 'lethal' },
          ghostBody,
          ghostCells: ghostBody,
        }),
      );
      const result = placeFragment(state, cfg, rng.seed);
      if ('boardFull' in result) throw new Error('unexpected boardFull');
      // The 12 x 12 grid always has far cells, so the full tier is reached.
      expect(result.tier).toBe('full');
      expect(ghostBody.some((g) => cellKey(g) === cellKey(result.cell))).toBe(false);
      expect(manhattan(result.cell, ghostHead)).toBeGreaterThan(cfg.pursuitPlacementRadius);
      expect(cellKey(result.cell)).not.toBe(cellKey(playerHead));
      expect(placeFragment(state, cfg, rng.seed)).toEqual(result);
    }
  });
});
