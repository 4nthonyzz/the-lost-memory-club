/**
 * SNAKE.EXE ghost (tasks 2.4 and 2.17, Req 18.1 to 18.3, 18.7, 18.9, 18.10, 18.13, 18.15 to
 * 18.17, 18.29 to 18.43). Pure module: no React, DOM, Math.random, clocks, or storage. Inputs
 * are never mutated. This module never imports the engine.
 *
 * Two ghost modes (task 2.17):
 *   - Replay (fragments 5 and 6 harmless, warning, armPending): the cells are a delayed replay
 *     of the player's recorded head positions (`ghostCellsFromHistory`), oldest first.
 *   - Pursuit (lethal): the ghost owns its cells (`SnakeState.ghostBody`, HEAD FIRST) and moves
 *     by the simple deterministic `pursuitMove` rule. The switch is continuous
 *     (`ghostBodyFromReplay`: the replay window reversed, so the newest replay cell is the head).
 *
 * Exported API:
 *   evaluateGhostThreat(state, cells, config) -> { lethal, status }   (Req 18.22 to 18.25, 18.29)
 *   snapshotLethalCells(state)             -> Cell[]  (lethal cells of the STORED snapshot)
 *   isGhostEffectivelyLethal(state)        -> boolean
 *   GHOST_VISIBLE_FRAGMENTS                -> 5 (first fragment count that shows a harmless ghost)
 *   ghostCellsFromHistory(history, config) -> Cell[]
 *   lethalCells(cells)                     -> Cell[]  (EVERY ghost cell; no head/ahead exclusion)
 *   ghostBlocksActivation(cells, head, dir)-> boolean
 *   startWarning(config)                   -> GhostState ('warning')
 *   advanceGhostState(ghost)               -> GhostState
 *   freezeGhost(cells)                     -> { ghost, frozenCells }
 *   isGhostLethal(ghost, placementTier)    -> boolean
 *   ghostBodyFromReplay(replayWindow, fallbackDir) -> { body, dir } (replay -> pursuit, Req 18.30)
 *   pursuitMove(input)                     -> { body, dir, moved } (Req 18.31 to 18.37)
 *   pursuitMovesOnTick(tick, fragments, periods) -> boolean        (Req 18.36)
 *   reactionCorridor(head, dir, count)     -> Cell[]
 *
 * Window indexing (exact; matches `upcomingGhostCells` in spawn.ts for k = 0):
 *   len   = history.length
 *   end   = len - ghostDelay                 (exclusive)
 *   start = max(0, end - ghostLength)        (inclusive)
 *   cells = history[start .. end - 1] in recorded order (oldest first).
 *   When end <= 0 (history not longer than the delay) there are no ghost cells. A history
 *   that is long enough for the delay but shorter than delay + length gives a partial window.
 *   `history` is the engine's per-tick head record whose last entry is the current head, so
 *   the newest ghost cell is the head position `ghostDelay` ticks ago.
 *   spawn.ts assumes lookaheadTicks <= ghostDelay (validateConfig enforces it); with that, the
 *   window of tick k ahead only uses entries that are already recorded. This history lookahead
 *   is used only while the ghost replays.
 *
 * Activation semantics (Req 18.7, 18.9), one `advanceGhostState` call per tick:
 *   warning{remaining: n}  -> warning{n - 1}, or 'armPending' when the countdown reaches 0
 *   armPending             -> lethal (on the NEXT call, never on the call that ended warning)
 *   harmless, lethal, frozen -> unchanged (same object)
 *   `armPending` is never lethal (see isGhostLethal), so the ghost cannot kill on the tick in
 *   which the warning ends. The postponement rule (Req 18.10) is exposed as
 *   `ghostBlocksActivation`; the engine keeps the state in warning while it returns true.
 *
 * Lethality (Req 18.13, revised in 2.17): every cell of a lethal ghost (head, body, tail) is
 * lethal on entry, straight or turning. There is no immunity for the head cell or the cell
 * ahead. The Reaction_Corridor restricts the GHOST's movement only (see `pursuitMove`).
 *
 * Pursuit rule (`pursuitMove`, Req 18.31 to 18.35, 18.37):
 *   1. Candidates are up, left, down, right (the fixed tie-break order) of the ghost head.
 *   2. Excluded: outside the grid; ANY cell of the ghost's own current body (the tail cell
 *      included, a deliberately simple and conservative reading of "own body"); the player's
 *      head cell; the reaction corridor (the `corridorCells` cells directly ahead of the
 *      player's head in the player's direction); the active fragment cell.
 *   3. The 180-degree reverse of the ghost direction is excluded unless it is the only
 *      candidate left after every other exclusion (it still obeys all of them).
 *   4. Among the remaining candidates choose the minimal Manhattan distance of the target to
 *      the player's head; ties go to the first in the fixed order.
 *   5. No candidate: stationary (body and direction unchanged, moved = false).
 *   6. A move prepends the target and drops the last cell, so the length never changes and the
 *      head moves by exactly one orthogonal cell. Overlap with the player's body is allowed.
 *   The speed is decided by `pursuitMovesOnTick` from the pursuit tick counter.
 */

import type {
  Cell,
  Dir,
  GhostState,
  GhostStatus,
  PursuitPeriod,
  SnakeConfig,
  SnakeState,
} from './config';
import { evaluateMoves } from './avoidability';

/** First fragment count at which a harmless ghost is shown (phase 3, fragment 5). */
export const GHOST_VISIBLE_FRAGMENTS = 5;

type WindowConfig = Pick<SnakeConfig, 'ghostDelay' | 'ghostLength'>;

function sameCell(a: Cell, b: Cell): boolean {
  return a.x === b.x && a.y === b.y;
}

function cellAhead(cell: Cell, dir: Dir): Cell {
  switch (dir) {
    case 'up':
      return { x: cell.x, y: cell.y - 1 };
    case 'down':
      return { x: cell.x, y: cell.y + 1 };
    case 'left':
      return { x: cell.x - 1, y: cell.y };
    case 'right':
      return { x: cell.x + 1, y: cell.y };
  }
}

/** The straight, left, and right directions of `dir` (never the reverse). */
function nonReverseDirs(dir: Dir): Dir[] {
  return dir === 'up' || dir === 'down' ? [dir, 'left', 'right'] : [dir, 'up', 'down'];
}

const REVERSE: Readonly<Record<Dir, Dir>> = {
  up: 'down',
  down: 'up',
  left: 'right',
  right: 'left',
};

/** Fixed tie-break order of the pursuit rule (Req 18.31, 18.33). */
export const PURSUIT_DIR_ORDER: readonly Dir[] = ['up', 'left', 'down', 'right'];

function copyCells(cells: readonly Cell[]): Cell[] {
  return cells.map((c) => ({ x: c.x, y: c.y }));
}

/**
 * Ghost cells of the replay mode: the delayed replay window of the recorded head positions
 * (see "Window indexing" in the header). Returns fresh cell copies, oldest first; empty until
 * the history is longer than `ghostDelay`.
 */
export function ghostCellsFromHistory(
  history: readonly Cell[],
  config: WindowConfig,
): Cell[] {
  const end = history.length - config.ghostDelay;
  if (end <= 0) return [];
  const start = Math.max(0, end - config.ghostLength);
  const out: Cell[] = [];
  for (let i = start; i < end; i += 1) {
    out.push({ x: history[i].x, y: history[i].y });
  }
  return out;
}

/**
 * Lethal ghost cells (Req 18.13, revised in 2.17): EVERY ghost cell, head, body, and tail.
 * The earlier exclusion of the head cell and of the cell directly ahead of the head is
 * superseded. Returns fresh copies; the input is not mutated.
 */
export function lethalCells(cells: readonly Cell[]): Cell[] {
  return copyCells(cells);
}

/**
 * Postponement test for the lethal activation (Req 18.10): true when a ghost cell occupies
 * the head cell or any of the straight, left, or right neighbors of the head.
 */
export function ghostBlocksActivation(cells: readonly Cell[], head: Cell, dir: Dir): boolean {
  const watched: Cell[] = [head, ...nonReverseDirs(dir).map((d) => cellAhead(head, d))];
  return cells.some((c) => watched.some((w) => sameCell(c, w)));
}

/** Starts the warning (Req 18.7): `warning` with the full countdown. */
export function startWarning(config: Pick<SnakeConfig, 'warningTicks'>): GhostState {
  return { kind: 'warning', remaining: config.warningTicks };
}

/**
 * Per-tick countdown (see "Activation semantics" in the header). Pure; returns the same
 * object for states that do not change.
 */
export function advanceGhostState(ghost: GhostState): GhostState {
  switch (ghost.kind) {
    case 'warning':
      return ghost.remaining <= 1
        ? { kind: 'armPending' }
        : { kind: 'warning', remaining: ghost.remaining - 1 };
    case 'armPending':
      return { kind: 'lethal' };
    default:
      return ghost;
  }
}

/**
 * Freezes the ghost (Req 18.15): the explicit cell copy that the engine stores in
 * `frozenGhostCells` (the visible snapshot at that moment), and the `frozen` (harmless) state.
 * The copy shares no objects with the input, so later changes to either never affect the other.
 */
export function freezeGhost(cells: readonly Cell[]): {
  ghost: GhostState;
  frozenCells: Cell[];
} {
  return {
    ghost: { kind: 'frozen' },
    frozenCells: copyCells(cells),
  };
}

/**
 * True only when the ghost is `lethal` and the current fragment was placed at tier 'full'.
 * A fallback-tier fragment ('reachable' or 'anyFree') makes the ghost harmless only while that
 * fragment is the current one; the next placement retries the full tier (Req 17.12, 18.16).
 * The ghost state itself is not changed.
 */
export function isGhostLethal(
  ghost: GhostState,
  placementTier: 'full' | 'reachable' | 'anyFree',
): boolean {
  return ghost.kind === 'lethal' && placementTier === 'full';
}

// ---------------------------------------------------------------------------
// Replay -> pursuit transition and pursuit move
// ---------------------------------------------------------------------------

/** Direction of the single orthogonal step from `from` to `to`, or null when not one step. */
export function directionBetween(from: Cell, to: Cell): Dir | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 1 && dy === 0) return 'right';
  if (dx === -1 && dy === 0) return 'left';
  if (dx === 0 && dy === 1) return 'down';
  if (dx === 0 && dy === -1) return 'up';
  return null;
}

/**
 * Continuous replay -> pursuit switch (Req 18.30). `replayWindow` is the visible replay window,
 * OLDEST FIRST. The ghost body is the same cells HEAD FIRST (the window reversed), so the head
 * is the newest replay cell and nothing teleports. `dir` is the direction from the second
 * cell to the head, or `fallbackDir` (the player's direction) when the body has one cell or
 * the two cells are not orthogonal neighbors; null when there are no cells.
 */
export function ghostBodyFromReplay(
  replayWindow: readonly Cell[],
  fallbackDir: Dir,
): { body: Cell[]; dir: Dir | null } {
  const body = copyCells(replayWindow).reverse();
  if (body.length === 0) return { body, dir: null };
  const dir = body.length >= 2 ? directionBetween(body[1], body[0]) : null;
  return { body, dir: dir ?? fallbackDir };
}

/** The `count` cells directly ahead of `head` in `dir` (the Reaction_Corridor, Req 18.31). */
export function reactionCorridor(head: Cell, dir: Dir, count: number): Cell[] {
  const out: Cell[] = [];
  let cell = head;
  for (let i = 0; i < count; i += 1) {
    cell = cellAhead(cell, dir);
    out.push(cell);
  }
  return out;
}

/**
 * The pursuit period for a fragment count: the entry with the greatest key not above
 * `fragments`, or the entry with the lowest key when every key is higher. Falls back to one
 * move per tick when the table is empty (validateConfig forbids that).
 */
export function pursuitPeriodFor(
  fragments: number,
  periods: Readonly<Record<number, PursuitPeriod>>,
): PursuitPeriod {
  const keys = Object.keys(periods)
    .map(Number)
    .sort((a, b) => a - b);
  if (keys.length === 0) return { moves: 1, ticks: 1 };
  let chosen = keys[0];
  for (const key of keys) {
    if (key <= fragments) chosen = key;
  }
  return periods[chosen];
}

/**
 * True when the pursuing ghost moves on the pursuit tick with counter `pursuitTick` (Req
 * 18.36): `pursuitTick % ticks < moves`. Over any `ticks` consecutive counters it is true
 * exactly `moves` times: 1 of 2 at fragment 7, 2 of 3 at fragment 8 by default.
 */
export function pursuitMovesOnTick(
  pursuitTick: number,
  fragments: number,
  periods: Readonly<Record<number, PursuitPeriod>>,
): boolean {
  const { moves, ticks } = pursuitPeriodFor(fragments, periods);
  return pursuitTick % ticks < moves;
}

export interface PursuitInput {
  /** Ghost cells, head first. */
  readonly body: readonly Cell[];
  /** Current ghost direction, or null (then no direction counts as the reverse). */
  readonly dir: Dir | null;
  readonly playerHead: Cell;
  readonly playerDir: Dir;
  /** The active fragment cell, or null. */
  readonly fragment: Cell | null;
  readonly gridSize: number;
  /** Number of corridor cells ahead of the player's head (`reactionCorridorCells`). */
  readonly corridorCells: number;
}

export interface PursuitResult {
  body: Cell[];
  dir: Dir | null;
  moved: boolean;
}

function manhattan(a: Cell, b: Cell): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/**
 * One pursuit move (see "Pursuit rule" in the header). Pure and deterministic: the result
 * depends only on the input. A stationary result returns copies of the input cells.
 */
export function pursuitMove(input: PursuitInput): PursuitResult {
  const { body, dir, playerHead, playerDir, fragment, gridSize, corridorCells } = input;
  const stay: PursuitResult = { body: copyCells(body), dir, moved: false };
  if (body.length === 0) return stay;

  const head = body[0];
  const corridor = reactionCorridor(playerHead, playerDir, corridorCells);
  const reverse = dir === null ? null : REVERSE[dir];

  const allowed = (target: Cell): boolean => {
    if (target.x < 0 || target.y < 0 || target.x >= gridSize || target.y >= gridSize) return false;
    if (body.some((c) => sameCell(c, target))) return false;
    if (sameCell(target, playerHead)) return false;
    if (corridor.some((c) => sameCell(c, target))) return false;
    if (fragment !== null && sameCell(target, fragment)) return false;
    return true;
  };

  const pick = (dirs: readonly Dir[]): Dir | null => {
    let best: Dir | null = null;
    let bestDistance = Infinity;
    for (const d of dirs) {
      const target = cellAhead(head, d);
      if (!allowed(target)) continue;
      const distance = manhattan(target, playerHead);
      if (distance < bestDistance) {
        best = d;
        bestDistance = distance;
      }
    }
    return best;
  };

  let chosen = pick(PURSUIT_DIR_ORDER.filter((d) => d !== reverse));
  if (chosen === null && reverse !== null) chosen = pick([reverse]);
  if (chosen === null) return stay;

  const target = cellAhead(head, chosen);
  return {
    body: [target, ...copyCells(body.slice(0, -1))],
    dir: chosen,
    moved: true,
  };
}

// ---------------------------------------------------------------------------
// Threat evaluation (status of the stored snapshot)
// ---------------------------------------------------------------------------

/** The fields of a state that the threat evaluation reads. */
export type GhostThreatState = Pick<
  SnakeState,
  'ghost' | 'placementTier' | 'body' | 'dir' | 'queue' | 'fragment' | 'fragments'
>;

export interface GhostThreat {
  /**
   * Effective lethal cells for the next move: ALL snapshot cells (head, body, tail) when the
   * status is 'lethal', or [] for any other status.
   */
  lethal: Cell[];
  status: GhostStatus;
}

/**
 * The ONE place that decides whether the ghost is effectively lethal for the player's NEXT
 * move, and the read-only status shown to the player (Req 18.22 to 18.25, 18.29). The engine
 * calls it at the end of a tick (step 8) with the post-move state and the next ghost cells, and
 * stores `status` together with those cells as the visible snapshot. The step 5 collision of
 * the next tick reads exactly that stored pair (`snapshotLethalCells`), so the presented status
 * always equals the collision evaluation. Pure: no randomness, no mutation, no feedback.
 *
 * `state` is the post-move state (body, held direction, fragment, ghost state, tier);
 * `ghostCells` are the snapshot cells for the same moment. Rules, in order:
 *   ghost 'frozen'                  -> 'frozen',     lethal []
 *   ghost 'warning' / 'armPending'  -> same name,    lethal []
 *   ghost 'harmless'                -> 'hidden' when no cells are shown (fewer than 5 fragments
 *                                      or no cells yet), else 'harmless'; lethal []
 *   ghost 'lethal', tier not 'full' -> 'fallback',   lethal []
 *   ghost 'lethal', tier 'full'     -> evaluateMoves over straight/left/right (Req 18.14). The
 *       evaluation does not depend on the move the player takes. When the fair-activation
 *       override applies (ghostEffective false): 'dematerialized', lethal []. Otherwise
 *       'lethal' and lethal = every ghost cell.
 */
export function evaluateGhostThreat(
  state: GhostThreatState,
  ghostCells: readonly Cell[],
  config: Pick<SnakeConfig, 'gridSize'>,
): GhostThreat {
  const { ghost } = state;
  switch (ghost.kind) {
    case 'frozen':
      return { lethal: [], status: 'frozen' };
    case 'warning':
      return { lethal: [], status: 'warning' };
    case 'armPending':
      return { lethal: [], status: 'armPending' };
    case 'harmless':
      return {
        lethal: [],
        status:
          state.fragments < GHOST_VISIBLE_FRAGMENTS || ghostCells.length === 0
            ? 'hidden'
            : 'harmless',
      };
    case 'lethal':
      break;
  }

  if (!isGhostLethal(ghost, state.placementTier)) return { lethal: [], status: 'fallback' };

  const head = state.body[0];
  const cells = lethalCells(ghostCells);
  const result = evaluateMoves({
    head,
    dir: state.dir,
    queue: state.queue,
    body: state.body,
    fragment: state.fragment,
    gridSize: config.gridSize,
    lethalCells: cells,
  });
  // Fair-activation override (Req 18.14, 18.23): every wall-free, body-free move is ghost-lethal.
  if (!result.ghostEffective) return { lethal: [], status: 'dematerialized' };
  return { lethal: cells, status: 'lethal' };
}

/**
 * The effective lethal cells of the STORED snapshot for the step 5 collision: every cell of
 * `ghostCells` when `ghostStatus` is 'lethal', otherwise []. Reads the stored pair only and
 * re-evaluates nothing, so the collision always equals the presented snapshot (Req 18.29).
 */
export function snapshotLethalCells(
  state: Pick<SnakeState, 'ghostStatus' | 'ghostCells'>,
): readonly Cell[] {
  return state.ghostStatus === 'lethal' ? state.ghostCells : [];
}

/**
 * True when the stored snapshot status is 'lethal' (the ghost is effectively lethal for the
 * next move). Reads `ghostStatus` only; it does not re-evaluate anything.
 */
export function isGhostEffectivelyLethal(state: Pick<SnakeState, 'ghostStatus'>): boolean {
  return state.ghostStatus === 'lethal';
}
