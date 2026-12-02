/**
 * SNAKE.EXE fragment placement (design "Fragment placement", Req 17.9 to 17.12, 17.20).
 * Pure module: no React, DOM, Math.random, clocks, or storage. Inputs are never mutated.
 *
 * Signatures (the design leaves the exact shape open, so they are defined here):
 *   placeFragment(input, config, seed) -> PlacementResult
 *     input   : { body, ghost, ghostCells, history } (a SnakeState is assignable)
 *     config  : gridSize, ghostDelay, ghostLength, lookaheadTicks, rerollLimit
 *     seed    : the engine's rngSeed; the returned `seed` replaces it.
 *     result  : { cell, tier, seed } | { boardFull: true, seed }
 *   reachableFrom(start, blocked, gridSize) -> Set<cellKey>   (BFS, 4-neighbors)
 *   upcomingGhostCells(history, config) -> Cell[]            (ghost cells for the next
 *                                                            lookaheadTicks ticks)
 *   isGhostClear(cell, ghostCells, upcoming) -> boolean
 *   cellKey, neighbors: small utilities.
 *
 * Tier algorithm (design steps 1 to 5):
 *   'full'      up to rerollLimit seeded draws (x then y via nextInt); accept the first cell
 *               that is free, ghost-clear, and reachable. If every draw fails, scan row-major
 *               (y, then x) for the first cell with the same three conditions. The tier is
 *               still 'full' when the scan succeeds.
 *   'reachable' row-major first cell that is free, not a current ghost cell, not within the
 *               pursuit radius of a pursuing ghost head, and reachable (lookahead condition
 *               dropped).
 *   'anyFree'   row-major first free cell, ignoring ghost and reachability.
 *   boardFull   no free cell. The seed is returned unchanged.
 * Only draws advance the seed. Scans consume no randomness.
 *
 * Interpretation notes:
 *   - free = not on a body cell (the tail counts as occupied; no tail-vacate in BFS).
 *   - BFS starts at body[0] and avoids body cells and, only while ghost.kind === 'lethal',
 *     the current ghost cells. With an empty body every cell counts as reachable.
 *   - Upcoming ghost cells come from the recorded history at placement time: tick k ahead
 *     (k = 1..lookaheadTicks) shows history.slice(len + k - delay - length, len + k - delay),
 *     clamped to indices already recorded. Exact because lookaheadTicks <= ghostDelay.
 *     This history lookahead applies ONLY while the ghost replays. A frozen ghost never moves,
 *     so it has no upcoming cells. While the ghost pursues (ghost 'lethal' with a non-empty
 *     `ghostBody`), the lookahead is replaced by the pursuit placement exclusion: cells within
 *     Manhattan distance `pursuitPlacementRadius` of the ghost head (head included) are not
 *     accepted at the full tier or the reachable tier, in addition to the current ghost cells.
 */

import { nextInt } from '../../shared/rng';
import type { Cell, GhostState, SnakeConfig } from './config';

export type PlacementTier = 'full' | 'reachable' | 'anyFree';

export interface SpawnInput {
  /** Head first. */
  readonly body: readonly Cell[];
  readonly ghost: GhostState;
  /** Current visible ghost cells (replay window, pursuit body, or the frozen cells). */
  readonly ghostCells: readonly Cell[];
  /** Head positions, one per tick. */
  readonly history: readonly Cell[];
  /** Pursuing ghost cells, head first, or null/undefined while the ghost has not started pursuing. */
  readonly ghostBody?: readonly Cell[] | null;
}

export type SpawnConfig = Pick<
  SnakeConfig,
  | 'gridSize'
  | 'ghostDelay'
  | 'ghostLength'
  | 'lookaheadTicks'
  | 'rerollLimit'
  | 'pursuitPlacementRadius'
>;

export type PlacementResult =
  | { cell: Cell; tier: PlacementTier; seed: number }
  | { boardFull: true; seed: number };

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

export function cellKey(cell: Cell): string {
  return `${cell.x},${cell.y}`;
}

/** In-grid 4-neighbors in the fixed order up, down, left, right. */
export function neighbors(cell: Cell, gridSize: number): Cell[] {
  const out: Cell[] = [];
  if (cell.y > 0) out.push({ x: cell.x, y: cell.y - 1 });
  if (cell.y < gridSize - 1) out.push({ x: cell.x, y: cell.y + 1 });
  if (cell.x > 0) out.push({ x: cell.x - 1, y: cell.y });
  if (cell.x < gridSize - 1) out.push({ x: cell.x + 1, y: cell.y });
  return out;
}

// ---------------------------------------------------------------------------
// BFS reachability
// ---------------------------------------------------------------------------

/**
 * Cells reachable from `start` by 4-neighbor moves that never enter a blocked cell.
 * `start` is always included (even if listed in `blocked`). Returns cell keys.
 */
export function reachableFrom(
  start: Cell,
  blocked: ReadonlySet<string>,
  gridSize: number,
): Set<string> {
  const seen = new Set<string>([cellKey(start)]);
  const queue: Cell[] = [start];
  for (let i = 0; i < queue.length; i += 1) {
    for (const n of neighbors(queue[i], gridSize)) {
      const key = cellKey(n);
      if (!seen.has(key) && !blocked.has(key)) {
        seen.add(key);
        queue.push(n);
      }
    }
  }
  return seen;
}

// ---------------------------------------------------------------------------
// Ghost-clear helper
// ---------------------------------------------------------------------------

/**
 * Ghost cells that will appear during the next `lookaheadTicks` ticks, computed from the
 * recorded history (see header). Excludes the current window unless it overlaps a future one.
 */
export function upcomingGhostCells(
  history: readonly Cell[],
  config: Pick<SnakeConfig, 'ghostDelay' | 'ghostLength' | 'lookaheadTicks'>,
): Cell[] {
  const len = history.length;
  const out: Cell[] = [];
  for (let k = 1; k <= config.lookaheadTicks; k += 1) {
    const end = Math.min(len, len + k - config.ghostDelay);
    const start = Math.max(0, len + k - config.ghostDelay - config.ghostLength);
    for (let i = start; i < end; i += 1) {
      out.push(history[i]);
    }
  }
  return out;
}

/** True when the cell is neither a current ghost cell nor in the upcoming set. */
export function isGhostClear(
  cell: Cell,
  ghostCells: readonly Cell[],
  upcoming: readonly Cell[],
): boolean {
  const key = cellKey(cell);
  return !ghostCells.some((g) => cellKey(g) === key) && !upcoming.some((g) => cellKey(g) === key);
}

// ---------------------------------------------------------------------------
// Placement
// ---------------------------------------------------------------------------

export function placeFragment(
  input: SpawnInput,
  config: SpawnConfig,
  seed: number,
): PlacementResult {
  const { gridSize } = config;
  const bodyKeys = new Set(input.body.map(cellKey));
  const isFree = (c: Cell): boolean => !bodyKeys.has(cellKey(c));

  const scan = (accept: (c: Cell) => boolean): Cell | null => {
    for (let y = 0; y < gridSize; y += 1) {
      for (let x = 0; x < gridSize; x += 1) {
        const c = { x, y };
        if (accept(c)) return c;
      }
    }
    return null;
  };

  // Step 5: board full.
  const firstFree = scan(isFree);
  if (firstFree === null) {
    return { boardFull: true, seed };
  }

  const currentGhostKeys = new Set(input.ghostCells.map(cellKey));
  // Ghost mode (Req 17.9): while the ghost PURSUES (lethal with its own cells) the history
  // lookahead is replaced by the pursuit placement exclusion (Manhattan radius around the ghost
  // head). While it replays, only the history lookahead applies. A frozen ghost has neither.
  const pursuitHead =
    input.ghost.kind === 'lethal' && input.ghostBody != null && input.ghostBody.length > 0
      ? input.ghostBody[0]
      : null;
  const upcomingKeys = new Set(
    (input.ghost.kind === 'frozen' || pursuitHead !== null
      ? []
      : upcomingGhostCells(input.history, config)
    ).map(cellKey),
  );
  const nearPursuer = (c: Cell): boolean =>
    pursuitHead !== null &&
    Math.abs(c.x - pursuitHead.x) + Math.abs(c.y - pursuitHead.y) <= config.pursuitPlacementRadius;

  let reachable: Set<string> | null = null;
  if (input.body.length > 0) {
    const blocked = new Set(bodyKeys);
    if (input.ghost.kind === 'lethal') {
      for (const key of currentGhostKeys) blocked.add(key);
    }
    reachable = reachableFrom(input.body[0], blocked, gridSize);
  }
  const isReachable = (c: Cell): boolean => reachable === null || reachable.has(cellKey(c));

  const isFull = (c: Cell): boolean => {
    const key = cellKey(c);
    return (
      isFree(c) &&
      !currentGhostKeys.has(key) &&
      !upcomingKeys.has(key) &&
      !nearPursuer(c) &&
      isReachable(c)
    );
  };

  // Tier 'full': seeded re-rolls, then row-major scan with the same conditions.
  let rngSeed = seed;
  for (let i = 0; i < config.rerollLimit; i += 1) {
    const rx = nextInt(rngSeed, gridSize);
    const ry = nextInt(rx.seed, gridSize);
    rngSeed = ry.seed;
    const candidate = { x: rx.value, y: ry.value };
    if (isFull(candidate)) {
      return { cell: candidate, tier: 'full', seed: rngSeed };
    }
  }
  const fullScan = scan(isFull);
  if (fullScan !== null) {
    return { cell: fullScan, tier: 'full', seed: rngSeed };
  }

  // Tier 'reachable': lookahead condition dropped; the pursuit radius exclusion stays (Req 17.23).
  const reachableCell = scan(
    (c) => isFree(c) && !currentGhostKeys.has(cellKey(c)) && !nearPursuer(c) && isReachable(c),
  );
  if (reachableCell !== null) {
    return { cell: reachableCell, tier: 'reachable', seed: rngSeed };
  }

  // Tier 'anyFree'.
  return { cell: firstFree, tier: 'anyFree', seed: rngSeed };
}
