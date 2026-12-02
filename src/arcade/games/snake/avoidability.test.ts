import { describe, expect, it } from 'vitest';

import { mixSeed, nextInt } from '../../shared/rng';
import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import type { Cell, Dir } from './config';
import { evaluateMoves, type EvaluateMovesInput } from './avoidability';
import { ghostCellsFromHistory, lethalCells } from './ghost';

const DIRS: readonly Dir[] = ['up', 'down', 'left', 'right'];
const OPPOSITE: Record<Dir, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' };
const ITERATIONS = DEFAULT_SHARED_LIMITS.propertyIterations;
const GRID = 8;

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

function step(c: Cell, d: Dir): Cell {
  if (d === 'up') return { x: c.x, y: c.y - 1 };
  if (d === 'down') return { x: c.x, y: c.y + 1 };
  if (d === 'left') return { x: c.x - 1, y: c.y };
  return { x: c.x + 1, y: c.y };
}

const eq = (a: Cell, b: Cell): boolean => a.x === b.x && a.y === b.y;

function dirBetween(from: Cell, to: Cell): Dir {
  if (to.x > from.x) return 'right';
  if (to.x < from.x) return 'left';
  return to.y > from.y ? 'down' : 'up';
}

/** Random self-avoiding body inside the grid, head first. */
function randomBody(rand: (max: number) => number): Cell[] {
  const body: Cell[] = [{ x: rand(GRID), y: rand(GRID) }];
  const wanted = 1 + rand(8);
  while (body.length < wanted) {
    const last = body[body.length - 1];
    const options = DIRS.map((d) => step(last, d)).filter(
      (c) =>
        c.x >= 0 && c.y >= 0 && c.x < GRID && c.y < GRID && !body.some((b) => eq(b, c)),
    );
    if (options.length === 0) break;
    body.push(options[rand(options.length)]);
  }
  return body;
}

/** Direction the player actually takes: queue[0] unless it is empty or a dropped reverse. */
function chosenDir(dir: Dir, queue: readonly Dir[]): Dir {
  const first = queue[0];
  return first === undefined || first === OPPOSITE[dir] ? dir : first;
}

/**
 * The REJECTED provisional reading: a non-empty queue makes queue[0] the only legal move
 * (reverse entry dropped -> straight); an empty queue keeps the three directions.
 */
function oldLegalDirections(dir: Dir, queue: readonly Dir[]): Dir[] {
  if (queue.length > 0) return [chosenDir(dir, queue)];
  return dir === 'up' || dir === 'down' ? [dir, 'left', 'right'] : [dir, 'up', 'down'];
}

/** True when the move taken is ghost-lethal, body-free, and the ghost is effective. */
function ghostLoss(
  moves: readonly { dir: Dir; wall: boolean; body: boolean; lethalGhost: boolean }[],
  effective: boolean,
  taken: Dir,
): boolean {
  const m = moves.find((x) => x.dir === taken);
  return m !== undefined && effective && m.lethalGhost && !m.wall && !m.body;
}

/** Ghost-caused loss under the REJECTED reading (helper kept only to document the rejection). */
function oldReadingGhostLoss(input: EvaluateMovesInput): boolean {
  const legal = oldLegalDirections(input.dir, input.queue);
  const set = evaluateMoves(input).moves.filter((m) => legal.includes(m.dir));
  const bodyFree = set.filter((m) => !m.wall && !m.body);
  const free = bodyFree.filter((m) => !m.lethalGhost);
  const effective = !(free.length === 0 && bodyFree.length > 0);
  return ghostLoss(set, effective, chosenDir(input.dir, input.queue));
}

/** Ghost-caused loss under the implemented reading (three directions, queue picks one). */
function newReadingGhostLoss(input: EvaluateMovesInput): boolean {
  const r = evaluateMoves(input);
  return ghostLoss(r.moves, r.ghostEffective, chosenDir(input.dir, input.queue));
}

interface Scenario {
  input: EvaluateMovesInput;
}

function randomScenario(seed: number): Scenario {
  const rand = makeRand(seed);
  const body = randomBody(rand);
  const head = body[0];
  const dir = body.length > 1 ? dirBetween(body[1], head) : DIRS[rand(4)];
  const queue: Dir[] = [];
  const queueLength = rand(3);
  for (let i = 0; i < queueLength; i += 1) queue.push(DIRS[rand(4)]);
  const fragment = rand(3) === 0 ? null : { x: rand(GRID), y: rand(GRID) };
  // Ghost cells concentrated around the head so overlaps with targets are frequent.
  const raw: Cell[] = Array.from({ length: rand(7) }, () => ({
    x: Math.max(0, Math.min(GRID - 1, head.x + rand(5) - 2)),
    y: Math.max(0, Math.min(GRID - 1, head.y + rand(5) - 2)),
  }));
  // Every ghost cell is lethal (no head or cell-ahead exclusion since task 2.17).
  const lethal = lethalCells(raw);
  return { input: deepFreeze({ head, dir, queue, body, fragment, gridSize: GRID, lethalCells: lethal }) };
}

function base(overrides: Partial<EvaluateMovesInput> = {}): EvaluateMovesInput {
  return deepFreeze({
    head: { x: 5, y: 5 },
    dir: 'right' as Dir,
    queue: [] as Dir[],
    body: [
      { x: 5, y: 5 },
      { x: 4, y: 5 },
      { x: 3, y: 5 },
    ],
    fragment: null,
    gridSize: 10,
    lethalCells: [] as Cell[],
    ...overrides,
  });
}

describe('Property 18: ghost avoidability (Req 18.14, 18.18)', () => {
  it('keeps at least one free move whenever a body-free move exists, over seeded scenarios', () => {
    for (let i = 0; i < ITERATIONS; i += 1) {
      const { input } = randomScenario(mixSeed(0x1818, i));
      const withGhost = evaluateMoves(input);
      const noGhost = evaluateMoves({ ...input, lethalCells: [] });

      // The ghost never changes which moves are free of wall and body.
      expect(withGhost.bodyFreeMoves).toEqual(noGhost.bodyFreeMoves);
      // Free moves with the ghost are a subset of the body-free moves.
      for (const d of withGhost.freeMoves) expect(withGhost.bodyFreeMoves).toContain(d);

      // Effective free moves: the override makes the ghost harmless for the tick.
      const effective = withGhost.ghostEffective ? withGhost.freeMoves : withGhost.bodyFreeMoves;
      if (noGhost.freeMoves.length > 0) {
        expect(effective.length).toBeGreaterThan(0);
      }
      // Override only when the ghost alone would leave no free move.
      expect(withGhost.ghostEffective).toBe(
        !(withGhost.freeMoves.length === 0 && withGhost.bodyFreeMoves.length > 0),
      );
      // The reverse direction is never legal; the set is exactly straight/left/right.
      for (const m of withGhost.moves) expect(m.dir).not.toBe(OPPOSITE[input.dir]);
      expect(withGhost.moves).toHaveLength(3);
      expect(withGhost.moves[0].dir).toBe(input.dir);
      // The queue never narrows or changes the evaluated set.
      expect(withGhost).toEqual(evaluateMoves({ ...input, queue: [] }));
      // A ghost-caused loss from the queued/held choice implies a free alternative existed.
      if (newReadingGhostLoss(input)) {
        expect(noGhost.freeMoves.length).toBeGreaterThan(0);
        expect(withGhost.freeMoves.length).toBeGreaterThan(0);
      }
    }
  });

  it('is deterministic and does not mutate its (deep-frozen) input', () => {
    for (let i = 0; i < ITERATIONS; i += 1) {
      const { input } = randomScenario(mixSeed(0xdede, i));
      expect(evaluateMoves(input)).toEqual(evaluateMoves(input));
    }
  });
});

describe('legal directions', () => {
  it('lists straight, left, right and never the reverse (empty queue)', () => {
    for (const dir of DIRS) {
      const { moves } = evaluateMoves(base({ dir, head: { x: 5, y: 5 }, body: [{ x: 5, y: 5 }] }));
      expect(moves.map((m) => m.dir).sort()).toEqual(DIRS.filter((d) => d !== OPPOSITE[dir]).sort());
      expect(moves[0].dir).toBe(dir);
    }
  });

  it('reports wall for wall-adjacent heads', () => {
    const corner = evaluateMoves(
      base({ head: { x: 0, y: 0 }, dir: 'up', body: [{ x: 0, y: 0 }] }),
    );
    const byDir = Object.fromEntries(corner.moves.map((m) => [m.dir, m.wall]));
    expect(byDir).toEqual({ up: true, left: true, right: false });
    expect(corner.bodyFreeMoves).toEqual(['right']);
    const edge = evaluateMoves(
      base({ head: { x: 9, y: 4 }, dir: 'right', body: [{ x: 9, y: 4 }] }),
    );
    expect(edge.moves.find((m) => m.dir === 'right')?.wall).toBe(true);
    expect(edge.bodyFreeMoves.sort()).toEqual(['down', 'up']);
  });
});

describe('queued-input reading (approved revised reading, Req 18.14)', () => {
  const lethalUp = [{ x: 5, y: 4 }];

  it('the queue does not narrow the evaluated set: always straight, left, right', () => {
    for (const queue of [[], ['up'], ['down', 'up'], ['left']] as Dir[][]) {
      const result = evaluateMoves(base({ queue }));
      expect(result.moves.map((m) => m.dir)).toEqual(['right', 'up', 'down']);
    }
  });

  it('a reverse entry at queue[0] has no effect on the evaluated set', () => {
    expect(evaluateMoves(base({ queue: ['left'] }))).toEqual(evaluateMoves(base()));
    expect(chosenDir('right', ['left'])).toBe('right');
  });

  it('a queued turn into a ghost-lethal cell with a free alternative is a LEGITIMATE loss', () => {
    // Head (5,5) heading right; a turn up is queued and (5,4) is a lethal ghost cell.
    // Straight (6,5) and down (5,6) are free alternatives, so the ghost stays effective.
    const input = base({ queue: ['up'], lethalCells: lethalUp });
    const result = evaluateMoves(input);
    expect(result.moves.find((m) => m.dir === 'up')?.lethalGhost).toBe(true);
    expect(result.freeMoves).toEqual(['right', 'down']);
    expect(result.bodyFreeMoves).toEqual(['right', 'up', 'down']);
    expect(result.ghostEffective).toBe(true);
    expect(newReadingGhostLoss(input)).toBe(true);
  });

  it('the same cells without a queued turn (going straight) are not a loss', () => {
    expect(newReadingGhostLoss(base({ queue: [], lethalCells: lethalUp }))).toBe(false);
  });

  it('override: every legal move is ghost-lethal but some are body-free, so a queued turn is harmless', () => {
    // Head on the right edge heading right: straight is a wall; up and down are lethal.
    const input = base({
      head: { x: 9, y: 5 },
      body: [{ x: 9, y: 5 }, { x: 8, y: 5 }, { x: 7, y: 5 }],
      queue: ['up'],
      lethalCells: [{ x: 9, y: 4 }, { x: 9, y: 6 }],
    });
    const result = evaluateMoves(input);
    expect(result.freeMoves).toEqual([]);
    expect(result.bodyFreeMoves.sort()).toEqual(['down', 'up']);
    expect(result.ghostEffective).toBe(false);
    expect(newReadingGhostLoss(input)).toBe(false);
  });

  it('a queued move into a wall is not the ghost fault', () => {
    const input = base({
      head: { x: 5, y: 0 },
      dir: 'up',
      body: [{ x: 5, y: 0 }],
      queue: ['up'],
    });
    const result = evaluateMoves(input);
    expect(result.moves[0].wall).toBe(true);
    expect(newReadingGhostLoss(input)).toBe(false);
  });

  it('the REJECTED old reading (queue[0] only legal move) makes every scenario harmless', () => {
    // The scenario above that is a legitimate loss is harmless under the old rule.
    expect(oldReadingGhostLoss(base({ queue: ['up'], lethalCells: lethalUp }))).toBe(false);
    for (let i = 0; i < ITERATIONS; i += 1) {
      const { input } = randomScenario(mixSeed(0x01d0, i));
      // A non-empty queue makes queue[0] the only legal move under the old reading.
      expect(oldReadingGhostLoss({ ...input, queue: ['up'] })).toBe(false);
    }
  });

  it('the old reading with an empty queue is no longer immune to the cell ahead (task 2.17)', () => {
    // Old assertion (superseded): with the cell-ahead immunity an empty queue could never lose
    // under the old reading. The immunity is gone, so a lethal cell straight ahead now loses.
    expect(oldReadingGhostLoss(base({ queue: [], lethalCells: [{ x: 6, y: 5 }] }))).toBe(true);
  });
});

describe('vacated tail and growth ticks (Req 18.14)', () => {
  // A loop of body around the head so the tail is adjacent to the head.
  // Head (5,5) heading right; body: head (5,5), (5,6)? Use a U shape ending next to the head.
  const body = [
    { x: 5, y: 5 },
    { x: 4, y: 5 },
    { x: 4, y: 6 },
    { x: 5, y: 6 }, // tail, directly below the head
  ];

  it('treats a move into the tail as body-free on a non-growth tick', () => {
    const result = evaluateMoves(base({ body, queue: ['down'], fragment: { x: 9, y: 9 } }));
    const down = result.moves.find((m) => m.dir === 'down');
    expect(down?.target).toEqual({ x: 5, y: 6 });
    expect(down?.body).toBe(false);
    expect(result.bodyFreeMoves).toEqual(['right', 'up', 'down']);
  });

  it('treats a move into the tail as a body collision on a growth tick', () => {
    const result = evaluateMoves(base({ body, queue: ['down'], fragment: { x: 5, y: 6 } }));
    expect(result.moves.find((m) => m.dir === 'down')?.body).toBe(true);
    expect(result.bodyFreeMoves).toEqual(['right', 'up']);
    expect(result.ghostEffective).toBe(true);
  });

  it('non-tail body cells always block', () => {
    const result = evaluateMoves(
      base({ body: [{ x: 5, y: 5 }, { x: 5, y: 4 }, { x: 4, y: 4 }, { x: 4, y: 5 }], dir: 'right' }),
    );
    // up (5,4) is a body cell (not the tail); left is the reverse so not listed.
    expect(result.moves.find((m) => m.dir === 'up')?.body).toBe(true);
  });
});

describe('no head or cell-ahead immunity feeding evaluateMoves (task 2.17)', () => {
  it('a ghost cell on the cell ahead is lethal, so straight is no longer free', () => {
    // Old assertion (superseded): lethalCells dropped (6,5) and (5,5), so all three moves stayed free.
    const lethal = lethalCells([{ x: 6, y: 5 }, { x: 5, y: 5 }]);
    const result = evaluateMoves(base({ lethalCells: lethal }));
    expect(lethal).toEqual([{ x: 6, y: 5 }, { x: 5, y: 5 }]);
    expect(result.moves.find((m) => m.dir === 'right')?.lethalGhost).toBe(true);
    expect(result.freeMoves).toEqual(['up', 'down']);
    expect(result.ghostEffective).toBe(true);
  });

  it('going straight into a ghost cell is a loss when a free alternative exists, turning too', () => {
    const lethal = [{ x: 6, y: 5 }, { x: 5, y: 4 }];
    expect(newReadingGhostLoss(base({ queue: [], lethalCells: lethal }))).toBe(true);
    expect(newReadingGhostLoss(base({ queue: ['up'], lethalCells: lethal }))).toBe(true);
    expect(newReadingGhostLoss(base({ queue: ['down'], lethalCells: lethal }))).toBe(false);
  });

  it('keeps Req 18.18 over seeded scenarios where the straight cell is always a ghost cell', () => {
    for (let i = 0; i < ITERATIONS; i += 1) {
      const { input } = randomScenario(mixSeed(0x1818a, i));
      const withAhead = { ...input, lethalCells: [...input.lethalCells, step(input.head, input.dir)] };
      const withGhost = evaluateMoves(withAhead);
      const noGhost = evaluateMoves({ ...withAhead, lethalCells: [] });
      const effective = withGhost.ghostEffective ? withGhost.freeMoves : withGhost.bodyFreeMoves;
      if (noGhost.freeMoves.length > 0) expect(effective.length).toBeGreaterThan(0);
    }
  });
});

describe('the ghost remains a genuine threat', () => {
  // Ghost cells come from the real replay window: delay 3, length 2, history of 6 positions.
  // Window = history[1..2] = (5,4) and (5,3).
  const cfg = { ghostDelay: 3, ghostLength: 2 };
  const history = deepFreeze([
    { x: 0, y: 0 },
    { x: 5, y: 4 },
    { x: 5, y: 3 },
    { x: 1, y: 1 },
    { x: 1, y: 2 },
    { x: 5, y: 5 },
  ]);
  const head = { x: 5, y: 5 };

  it('reports the ghost-lethal move as lethal with the ghost effective when a free alternative exists', () => {
    const cells = ghostCellsFromHistory(history, cfg);
    const lethal = lethalCells(cells);
    expect(lethal).toEqual([{ x: 5, y: 4 }, { x: 5, y: 3 }]);

    const result = evaluateMoves(base({ head, lethalCells: lethal }));
    expect(result.moves.find((m) => m.dir === 'up')?.lethalGhost).toBe(true);
    expect(result.freeMoves).toEqual(['right', 'down']);
    expect(result.bodyFreeMoves).toEqual(['right', 'up', 'down']);
    // The override does not apply, so the engine may end the run when the player steers up.
    expect(result.ghostEffective).toBe(true);
  });

  it('keeps the ghost effective when two of three moves are lethal and one is free', () => {
    const result = evaluateMoves(
      base({ lethalCells: [{ x: 5, y: 4 }, { x: 5, y: 6 }] }),
    );
    expect(result.freeMoves).toEqual(['right']);
    expect(result.ghostEffective).toBe(true);
  });

  it('keeps the ghost effective when no body-free move exists (the death is not the ghost fault)', () => {
    // Top-left corner heading left: left and up are walls; down is the tail cell but the
    // fragment sits there (growth tick), so it blocks. Nothing is body-free.
    const result = evaluateMoves(
      base({
        head: { x: 0, y: 0 },
        dir: 'left',
        body: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }],
        fragment: { x: 0, y: 1 },
        queue: ['up'],
        lethalCells: [{ x: 1, y: 1 }],
      }),
    );
    expect(result.bodyFreeMoves).toEqual([]);
    expect(result.ghostEffective).toBe(true);
  });

  it('override: every legal move is ghost-lethal but body-free, so the ghost is harmless this tick', () => {
    const result = evaluateMoves(
      base({
        head: { x: 9, y: 5 },
        body: [{ x: 9, y: 5 }, { x: 8, y: 5 }, { x: 7, y: 5 }],
        lethalCells: [{ x: 9, y: 4 }, { x: 9, y: 6 }],
      }),
    );
    expect(result.moves.find((m) => m.dir === 'right')?.wall).toBe(true);
    expect(result.freeMoves).toEqual([]);
    expect(result.bodyFreeMoves.sort()).toEqual(['down', 'up']);
    expect(result.ghostEffective).toBe(false);
  });

  it('a queued turn into the ghost window is a legitimate loss when a free alternative exists', () => {
    const cells = ghostCellsFromHistory(history, cfg);
    const lethal = lethalCells(cells);
    const input = base({ head, queue: ['up'], lethalCells: lethal });
    expect(newReadingGhostLoss(input)).toBe(true);
    expect(evaluateMoves(input).freeMoves).toEqual(['right', 'down']);
  });
});
