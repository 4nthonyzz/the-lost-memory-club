/**
 * SNAKE.EXE avoidability (task 2.4, Req 18.14, 18.18). Pure: no React, DOM, randomness,
 * clocks, or storage. Inputs are never mutated.
 *
 * evaluateMoves(input) -> MovesResult
 *   input: { head, dir, queue, body, fragment, gridSize, lethalCells }
 *     head        current head cell (body[0])
 *     dir         direction held at tick start
 *     queue       pending directions, oldest first
 *     body        head first
 *     fragment    current fragment cell or null (target == fragment means a growth tick)
 *     gridSize    square grid side
 *     lethalCells every lethal ghost cell (head, body, tail; no immunity since 2.17, see ghost.ts)
 *   Pass an empty `lethalCells` when the ghost is not lethal (harmless, warning, frozen,
 *   or a fallback-tier fragment). Then freeMoves equals bodyFreeMoves and `ghostEffective`
 *   is true only in the trivial sense that nothing is overridden; the caller combines it with
 *   the ghost state (effective lethality = isGhostLethal(...) && ghostEffective, done once in
 *   `evaluateGhostThreat`, ghost.ts).
 *
 * Legal moves (QUEUED-INPUT READING, APPROVED revised reading, Req 18.14):
 *   - The evaluated set is ALWAYS straight, left, right relative to `dir` (the direction held
 *     at tick start), in that order. Never the reverse. The queue does NOT narrow the set; it
 *     only decides which of these directions the player actually takes, and that choice is made
 *     by the engine at step 2. The `queue` field is kept in the input for API stability and is
 *     ignored here. A reverse entry at queue[0] is dropped by the engine and has no effect on
 *     the evaluated set.
 *   - Consequences:
 *     (1) A queued turn into a ghost-lethal cell, while at least one ghost-free body-free
 *         alternative exists, is a LEGITIMATE loss: the player chose it and the alternative
 *         was available.
 *     (2) The fair-activation override applies only when every otherwise viable (wall-free and
 *         body-free) legal move is ghost-lethal (ghostEffective false).
 *     (3) Req 18.18 holds: the effective free moves (ghostEffective ? freeMoves : bodyFreeMoves)
 *         are non-empty whenever the free moves without the ghost are non-empty.
 *   - History, REJECTED earlier reading (queue[0] is the only legal move): with a non-empty
 *     queue it makes the ghost harmless in every case (a queued turn is the only legal move, so
 *     if body-free the override applies). It is documented here and in the tests only as
 *     history; it is not implemented. (Before task 2.17 the cell ahead was also immune, which
 *     made an empty queue harmless under that reading too; the immunity no longer exists.)
 *   - The evaluation runs at the END of a tick on the post-move state (task 2.17), so it
 *     describes the player's NEXT legal moves against the ghost cells that will be visible.
 *   - The engine reads this module through `evaluateGhostThreat` (ghost.ts), which is also the
 *     source of the read-only `ghostStatus`.
 *
 * Classification per legal move: wall (outside the grid), body, lethalGhost. Vacated-tail
 * rule: a target that holds no fragment is a non-growth tick, so the tail cell is free of
 * body; a target on the fragment cell is a growth tick and every body cell blocks, tail too.
 *
 * Fair-activation override (Req 18.14): ghostEffective = !(freeMoves empty && bodyFreeMoves
 * non-empty). When bodyFreeMoves is also empty the death is the wall's or the body's fault
 * and ghostEffective stays true. Consumers that want "free moves with the ghost" must read
 * `ghostEffective ? freeMoves : bodyFreeMoves`.
 */

import type { Cell, Dir, MoveEval, MovesResult } from './config';

export interface EvaluateMovesInput {
  readonly head: Cell;
  readonly dir: Dir;
  /** Pending directions. Ignored for the legal set (see the header); kept for API stability. */
  readonly queue: readonly Dir[];
  /** Head first. */
  readonly body: readonly Cell[];
  readonly fragment: Cell | null;
  readonly gridSize: number;
  /** Lethal ghost cells (every cell of an effectively lethal ghost). */
  readonly lethalCells: readonly Cell[];
}

function sameCell(a: Cell, b: Cell): boolean {
  return a.x === b.x && a.y === b.y;
}

function targetOf(head: Cell, dir: Dir): Cell {
  switch (dir) {
    case 'up':
      return { x: head.x, y: head.y - 1 };
    case 'down':
      return { x: head.x, y: head.y + 1 };
    case 'left':
      return { x: head.x - 1, y: head.y };
    case 'right':
      return { x: head.x + 1, y: head.y };
  }
}

/** Legal directions of the evaluated tick (see the queued-input reading in the header). */
function legalDirections(dir: Dir): Dir[] {
  // Always straight, left, right of the held direction; the queue never narrows the set.
  return dir === 'up' || dir === 'down' ? [dir, 'left', 'right'] : [dir, 'up', 'down'];
}

export function evaluateMoves(input: EvaluateMovesInput): MovesResult {
  const { head, dir, body, fragment, gridSize, lethalCells } = input;

  const moves: MoveEval[] = legalDirections(dir).map((d) => {
    const target = targetOf(head, d);
    const wall = target.x < 0 || target.y < 0 || target.x >= gridSize || target.y >= gridSize;
    const growth = fragment !== null && sameCell(fragment, target);
    const blocking = growth ? body : body.slice(0, -1);
    return {
      dir: d,
      target,
      wall,
      body: blocking.some((c) => sameCell(c, target)),
      lethalGhost: lethalCells.some((c) => sameCell(c, target)),
    };
  });

  const bodyFreeMoves = moves.filter((m) => !m.wall && !m.body).map((m) => m.dir);
  const freeMoves = moves
    .filter((m) => !m.wall && !m.body && !m.lethalGhost)
    .map((m) => m.dir);
  const ghostEffective = !(freeMoves.length === 0 && bodyFreeMoves.length > 0);

  return { moves, freeMoves, bodyFreeMoves, ghostEffective };
}
