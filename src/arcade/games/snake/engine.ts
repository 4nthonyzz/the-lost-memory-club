/**
 * SNAKE.EXE engine core (task 2.3): pure, seeded, deterministic state transitions.
 * No React, DOM, timers, clocks, storage, or unseeded randomness. Inputs are never mutated;
 * every changed state is a new object, and ignored input returns the identical state.
 *
 * Exported API:
 *   init(seed, config?)               -> SnakeState        (session 'ready')
 *   step(state, input, config?)       -> SnakeState        (input: start | turn | tick)
 *   enqueueTurn(state, dir, config?)  -> SnakeState        (queue rules, used by step)
 *   phaseOf(fragments)                -> 1 | 2 | 3 | 4
 *   oppositeDir(dir), moveCell(cell, dir)  small helpers
 *
 * Ghost wiring (tasks 2.5 and 2.17): PLAYER FIRST, GHOST SECOND, against a stored snapshot.
 *   - The visible snapshot is the pair (`ghostCells`, `ghostStatus`) stored at the END of the
 *     previous tick (step 8, only while the run is still 'playing'), or ([], 'hidden') from
 *     `init`. It is what the player sees, what the renderer draws, and exactly what step 5
 *     of the next tick collides with: the effective lethal cells are every snapshot cell when
 *     the stored status is 'lethal', otherwise none (`snapshotLethalCells`, ghost.ts). Nothing
 *     is recomputed from `history` at tick start, so newly moved ghost cells never cause a
 *     collision before they were presented (Req 16.7, 18.29, Property 43).
 *   - Step 8 (still 'playing'): append the head to `history`; update the ghost state machine
 *     (warning countdown, postponement, armPending, lethal: `ghostHookUpdateState`); update the
 *     ghost cells (`updateGhostCells`: replay needs nothing; the tick the ghost becomes lethal
 *     sets `ghostBody` from the visible replay window reversed, no move; later lethal ticks run
 *     the pursuit move when `pursuitMovesOnTick`, using the player's post-move head and held
 *     direction and the post-collection fragment); then store the next snapshot
 *     (`refreshGhostSnapshot`: cells from `visibleGhostCells`, status from the shared
 *     `evaluateGhostThreat` on the post-move state, i.e. for the player's NEXT legal moves,
 *     which include the fair-activation override, the fallback-tier rule, and warning,
 *     armPending, and frozen statuses).
 *   - A tick that ends in 'lost' or 'won' stores no new snapshot: the stored pair stays what
 *     the player last saw. Non-tick inputs keep the snapshot.
 *   - `ghostDematerialized` event: emitted on the tick whose newly stored snapshot status is
 *     'dematerialized' while the previously stored status was not (once per episode); it is
 *     placed first in `lastEvents` and is never emitted on a lost or won tick (no snapshot).
 *   - Collection: fragment 7 -> warning(warningTicks) + `warning` event; 8 -> unchanged;
 *     9 -> frozen with `frozenGhostCells` = the visible snapshot cells the player saw, plus
 *     `ghostFrozen` and `heartbeatStart` events; the ghost never moves again.
 *   - Fallback tier: `placementTier` is updated at every placement; the status is 'fallback'
 *     (harmless) only while the current fragment is a fallback-tier placement.
 *
 * Tick order (design "Tick order", Req 16.7), each as one private function:
 *   1  (stored snapshot)        `state.ghostCells` and `state.ghostStatus` are read as stored
 *   2  tick2ConsumeDirection    consume at most one queued direction; target cell
 *   3  tick3IsWall              wall collision -> lost 'wall', stop
 *   4  tick4IsSelf              self collision (vacated-tail rule) -> lost 'self', stop
 *   5  tick5IsLethalGhost       lethal snapshot cell on the target -> lost 'ghost'
 *   6  tick6MoveAndCollect      move, or collect + grow + score + place next fragment
 *   7  tick7Victory             tenth fragment -> won, score 100
 *   8  tick8Bookkeeping         repair, history, ghost update, next snapshot, phase (playing only)
 *
 * Interpretation notes (design is silent or ambiguous; see the task report):
 *   - `history` is seeded with the initial head and gets one entry (the head after the move)
 *     per tick, so `history[history.length - 1]` is always the current head.
 *   - Placement (step 6 and the step 8 repair) runs before this tick's history entry is
 *     appended, which matches the lookahead convention of `spawn.ts` (k = 1 is next tick).
 *   - A `turn` is accepted only while 'playing'. In 'ready' it is ignored and returns the
 *     identical state: APPROVED (Req 15.7). A `turn` only edits the queue (and clears
 *     `lastEvents` when accepted); it never advances the ghost, the history, or `ghostStatus`.
 *     Events belong to the input that produced them; only tick results carry events;
 *     accepted turns and start clear them.
 *   - Warning end uses an explicit `armPending` state: APPROVED (Req 18.21). The first tick
 *     whose step 5 can see a lethal ghost is two ticks after the warning ends.
 *   - Event kinds (do not confuse them):
 *       `message` (fragments 3, 5, 7, 9, 10) is an ordinary HUD system message. The `message`
 *         at fragment 10 is only a HUD message; it is NOT the victory and NOT the finale trigger.
 *       Victory is `session === 'won'`, registered in step 7 of the same tick as the tenth
 *         fragment (score 100), without waiting for any presentation.
 *       The finale (Requirement 19) is presentation, built in a later task from the 'won'
 *         session, never from a `message` event.
 *       Ghost events: `warning` (fragment 7), `ghostFrozen` and `heartbeatStart` (fragment 9),
 *         and `ghostDematerialized` (status episode start). They follow the `message` of the
 *         same fragment, and `ghostDematerialized` comes first in the list when present.
 *   - A `lost` tick that ends early (wall, self, ghost) does not run step 8, so the ghost is
 *     not advanced and `history` is not extended in that tick.
 */

import { canTransition, clampScore } from '../../shared/session';
import {
  DEFAULT_SNAKE_CONFIG,
  PHASE_START_FRAGMENTS,
  type Cell,
  type Dir,
  type GhostState,
  type SnakeConfig,
  type SnakeEvent,
  type SnakeInput,
  type SnakeState,
} from './config';
import {
  advanceGhostState,
  evaluateGhostThreat,
  freezeGhost,
  GHOST_VISIBLE_FRAGMENTS,
  ghostBlocksActivation,
  ghostBodyFromReplay,
  ghostCellsFromHistory,
  pursuitMove,
  pursuitMovesOnTick,
  snapshotLethalCells,
  startWarning,
} from './ghost';
import { placeFragment } from './spawn';

// ---------------------------------------------------------------------------
// Small pure helpers
// ---------------------------------------------------------------------------

const OPPOSITE: Readonly<Record<Dir, Dir>> = {
  up: 'down',
  down: 'up',
  left: 'right',
  right: 'left',
};

/**
 * Fragment counts that produce an ordinary `message` event (HUD system messages at 3, 5, 7, 9,
 * 10). This is NOT the victory (session 'won' is set in step 7 of the same tick at fragment 10)
 * and NOT a finale trigger (the finale is presentation, built later from 'won'). Ghost events
 * (`warning`, `ghostFrozen`, `heartbeatStart`, `ghostDematerialized`) are separate kinds.
 */
const MESSAGE_FRAGMENTS: readonly number[] = [3, 5, 7, 9, 10];

/** Fragment counts that drive the ghost (Req 18.7, 18.15); visibility starts at 5 (ghost.ts). */
const GHOST_WARNING_FRAGMENT = 7;
const GHOST_FREEZE_FRAGMENT = 9;

export function oppositeDir(dir: Dir): Dir {
  return OPPOSITE[dir];
}

/** The cell one step from `cell` in `dir`. y grows downward. */
export function moveCell(cell: Cell, dir: Dir): Cell {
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

function sameCell(a: Cell, b: Cell): boolean {
  return a.x === b.x && a.y === b.y;
}

/** Phase from the fragment count (0-2, 3-4, 5-6, 7-10), read from PHASE_START_FRAGMENTS. */
export function phaseOf(fragments: number): 1 | 2 | 3 | 4 {
  for (let i = PHASE_START_FRAGMENTS.length - 1; i > 0; i -= 1) {
    if (fragments >= PHASE_START_FRAGMENTS[i]) return (i + 1) as 2 | 3 | 4;
  }
  return 1;
}

/** Moves the session with the shared transition table; an illegal move returns the state. */
function withSession(state: SnakeState, to: SnakeState['session']): SnakeState {
  if (!canTransition(state.session, to)) return state;
  return { ...state, session: to };
}

function lose(state: SnakeState, reason: NonNullable<SnakeState['lossReason']>): SnakeState {
  const lost = withSession(state, 'lost');
  return { ...lost, lossReason: reason, lastEvents: [] };
}

// ---------------------------------------------------------------------------
// init
// ---------------------------------------------------------------------------

/**
 * Creates a `ready` state: snake of `startLength` at the grid center heading `startDir`
 * (head first, body trailing opposite to the direction), score 0, phase 1, one fragment
 * placed with the seeded RNG, history seeded with the initial head.
 */
export function init(
  seed: number,
  config: Readonly<SnakeConfig> = DEFAULT_SNAKE_CONFIG,
): SnakeState {
  const center = Math.floor(config.gridSize / 2);
  const head: Cell = { x: center, y: center };
  const back = OPPOSITE[config.startDir];
  const body: Cell[] = [head];
  for (let i = 1; i < config.startLength; i += 1) {
    body.push(moveCell(body[i - 1], back));
  }

  const base: SnakeState = {
    session: 'ready',
    rngSeed: seed,
    body,
    dir: config.startDir,
    queue: [],
    fragment: null,
    fragments: 0,
    score: 0,
    history: [head],
    ghost: { kind: 'harmless' },
    ghostStatus: 'hidden',
    ghostCells: [],
    frozenGhostCells: null,
    ghostBody: null,
    ghostDir: null,
    pursuitTick: 0,
    placementTier: 'full',
    phase: 1,
    lastEvents: [],
  };

  const placed = placeFragment(base, config, base.rngSeed);
  if ('boardFull' in placed) {
    // Unreachable with a validated config; the per-tick repair then ends the run as lost.
    return { ...base, rngSeed: placed.seed };
  }
  return { ...base, fragment: placed.cell, placementTier: placed.tier, rngSeed: placed.seed };
}

// ---------------------------------------------------------------------------
// Direction queue (Req 16.2 to 16.6)
// ---------------------------------------------------------------------------

/**
 * Appends a direction to the queue. Returns the identical state when the session is not
 * 'playing', the queue is full, the request equals the reference direction (last queued, or
 * the current direction when the queue is empty), or is its 180-degree reverse.
 * An ACCEPTED turn returns `lastEvents: []`: events belong to the input that produced them;
 * only tick results carry events; accepted turns and start clear them. A rejected turn returns
 * the identical state, so its `lastEvents` are preserved.
 */
export function enqueueTurn(
  state: SnakeState,
  dir: Dir,
  config: Readonly<SnakeConfig> = DEFAULT_SNAKE_CONFIG,
): SnakeState {
  if (state.session !== 'playing') return state;
  if (state.queue.length >= config.queueLength) return state;
  const reference = state.queue.length > 0 ? state.queue[state.queue.length - 1] : state.dir;
  if (dir === reference || dir === OPPOSITE[reference]) return state;
  return { ...state, queue: [...state.queue, dir], lastEvents: [] };
}

// ---------------------------------------------------------------------------
// Tick steps (private, numbered as in the design)
// ---------------------------------------------------------------------------

/**
 * The cells the player sees for a state whose ghost has just been updated (fresh copies):
 * the explicit frozen cells once frozen (never recomputed, Req 18.15); the ghost's own body
 * while it pursues; nothing while a harmless ghost is not yet shown (fewer than 5 fragments);
 * otherwise the delayed replay of `history` (oldest first).
 */
export function visibleGhostCells(state: SnakeState, config: Readonly<SnakeConfig>): Cell[] {
  if (state.frozenGhostCells !== null) return state.frozenGhostCells.map((c) => ({ ...c }));
  if (state.ghost.kind === 'lethal' && state.ghostBody !== null) {
    return state.ghostBody.map((c) => ({ ...c }));
  }
  if (state.ghost.kind === 'harmless' && state.fragments < GHOST_VISIBLE_FRAGMENTS) return [];
  return ghostCellsFromHistory(state.history, config);
}

/**
 * Stores the next visible snapshot: the cells of `visibleGhostCells` and the status that the
 * shared `evaluateGhostThreat` computes for them from this (post-move) state, that is, for the
 * player's next legal moves. Exported so tests can build constructed states with a snapshot
 * consistent with their ghost fields; the engine itself calls it only at the end of a tick.
 */
export function refreshGhostSnapshot(state: SnakeState, config: Readonly<SnakeConfig>): SnakeState {
  const ghostCells = visibleGhostCells(state, config);
  const threat = evaluateGhostThreat(state, ghostCells, config);
  return { ...state, ghostCells, ghostStatus: threat.status };
}

/** Step 2. Consumes at most one queued direction. A reverse entry cannot be legal and is dropped. */
function tick2ConsumeDirection(state: SnakeState): { dir: Dir; queue: Dir[] } {
  if (state.queue.length === 0) return { dir: state.dir, queue: state.queue };
  const [first, ...rest] = state.queue;
  if (first === OPPOSITE[state.dir]) return { dir: state.dir, queue: rest };
  return { dir: first, queue: rest };
}

/** Step 3. True when the target lies outside the grid. */
function tick3IsWall(target: Cell, config: Readonly<SnakeConfig>): boolean {
  return target.x < 0 || target.y < 0 || target.x >= config.gridSize || target.y >= config.gridSize;
}

/**
 * Step 4. Self collision with the vacated-tail rule (Req 16.9, 16.10). On a growth tick (the
 * target holds the fragment) every body cell blocks, including the tail. On any other tick
 * the tail cell is vacated in the same tick and is allowed.
 */
function tick4IsSelf(state: SnakeState, target: Cell, growth: boolean): boolean {
  const blocking = growth ? state.body : state.body.slice(0, -1);
  return blocking.some((cell) => sameCell(cell, target));
}

/**
 * Step 5. True when the target is one of the effectively lethal cells of the STORED snapshot
 * (every snapshot cell when the stored status is 'lethal', see `snapshotLethalCells`). The
 * status already applied the ghost state, the fragment tier, and the fair-activation override
 * when it was stored in step 8 of the previous tick. There is no immunity for the head cell or
 * the cell ahead. Evaluated before collection (Req 16.11, 16.17).
 */
function tick5IsLethalGhost(state: SnakeState, target: Cell): boolean {
  return snapshotLethalCells(state).some((c) => sameCell(c, target));
}

/**
 * Step 6. Moves the head. On a growth tick the fragment is collected: the snake grows by one
 * segment, fragments + 1, score = fragments * points (clamped), and the next fragment is
 * placed unless the win count is reached. Returns a 'lost' state on board full.
 */
function tick6MoveAndCollect(
  state: SnakeState,
  target: Cell,
  growth: boolean,
  config: Readonly<SnakeConfig>,
  events: SnakeEvent[],
): SnakeState {
  if (!growth) {
    return { ...state, body: [target, ...state.body.slice(0, -1)] };
  }

  const fragments = state.fragments + 1;
  let next: SnakeState = {
    ...state,
    body: [target, ...state.body],
    fragments,
    score: clampScore(fragments * config.pointsPerFragment),
    fragment: null,
    phase: phaseOf(fragments),
  };

  if (MESSAGE_FRAGMENTS.includes(fragments)) {
    events.push({ kind: 'message', fragment: fragments });
  }
  next = ghostHookOnCollect(next, config, events);

  if (fragments >= config.fragmentsToWin) {
    return next; // Step 7 registers the win; no new fragment is placed.
  }

  const placed = placeFragment(next, config, next.rngSeed);
  if ('boardFull' in placed) {
    return lose({ ...next, rngSeed: placed.seed }, 'boardFull');
  }
  return { ...next, fragment: placed.cell, placementTier: placed.tier, rngSeed: placed.seed };
}

/**
 * Runs when a fragment is collected, after the counters are updated: warning at 7
 * (harmless -> warning, `warning` event), freeze at 9 (copy the visible snapshot cells that the
 * player saw at tick start into `frozenGhostCells`, clear the pursuit fields, `ghostFrozen` and
 * `heartbeatStart` events). The fallback-tier rule needs no code here: `placementTier` is
 * updated at every placement and `evaluateGhostThreat` reads it.
 */
function ghostHookOnCollect(
  state: SnakeState,
  config: Readonly<SnakeConfig>,
  events: SnakeEvent[],
): SnakeState {
  if (state.fragments === GHOST_WARNING_FRAGMENT && state.ghost.kind === 'harmless') {
    events.push({ kind: 'warning' });
    return { ...state, ghost: startWarning(config) };
  }
  // Fragment 8: the ghost stays unchanged (Req 18.11).
  if (state.fragments === GHOST_FREEZE_FRAGMENT && state.ghost.kind !== 'frozen') {
    // `state.ghostCells` is the stored visible snapshot of the previous tick end (Req 18.15).
    const { ghost, frozenCells } = freezeGhost(state.ghostCells);
    events.push({ kind: 'ghostFrozen' }, { kind: 'heartbeatStart' });
    return {
      ...state,
      ghost,
      frozenGhostCells: frozenCells,
      ghostBody: null,
      ghostDir: null,
      pursuitTick: 0,
    };
  }
  return state;
}

/** Step 7. Registers victory in the same tick the winning fragment is collected. */
function tick7Victory(state: SnakeState, config: Readonly<SnakeConfig>): SnakeState {
  if (state.fragments < config.fragmentsToWin) return state;
  const won = withSession(state, 'won');
  return { ...won, score: clampScore(config.fragmentsToWin * config.pointsPerFragment) };
}

/**
 * [2.5] Step 8 ghost bookkeeping: warning countdown, armPending, lethal activation and
 * postponement. `before` is the ghost state at tick start.
 *
 * Timeline for a warning that starts when fragment 7 is collected in tick T (remaining = N):
 *   tick T          warning(N) set; not advanced in this tick
 *   tick T+1..      warning(N-1), ... ; at warning(1) the next advance would end the warning
 *   tick E          warning ends: armPending (unless postponed); step 5 of E sees warning
 *   tick E+1        step 5 sees armPending (not lethal); step 8 sets lethal
 *   tick E+2        first step-5 evaluation that sees a lethal ghost
 */
function ghostHookUpdateState(
  state: SnakeState,
  config: Readonly<SnakeConfig>,
  before: GhostState,
): SnakeState {
  // A ghost that was harmless at tick start is not advanced: either it stays harmless, or the
  // warning started in this very tick and its first countdown step is the next tick.
  if (before.kind === 'harmless') return state;

  const ghost = state.ghost;
  // Postponement (Req 18.10): the warning would end now (remaining 1 -> armPending). While a
  // ghost cell sits on the head or its straight/left/right neighbors, as computed for the next
  // tick (history already includes this tick's head, `dir` is the next tick's held direction),
  // the ghost stays in warning with remaining 1 and the check repeats next tick.
  if (ghost.kind === 'warning' && ghost.remaining <= 1) {
    const nextCells = ghostCellsFromHistory(state.history, config);
    if (ghostBlocksActivation(nextCells, state.body[0], state.dir)) return state;
  }

  // warning -> warning(n-1) or armPending; armPending -> lethal (set now, first evaluated by
  // step 5 of the NEXT tick, so never on the tick the warning ended or the tick it turned
  // lethal); harmless, lethal, frozen unchanged.
  const advanced = advanceGhostState(ghost);
  return advanced === ghost ? state : { ...state, ghost: advanced };
}

/**
 * Step 8. Repairs a missing fragment (Req 17.19), records the head in `history`, updates the
 * ghost state (hook) and the phase. Repair runs before the history entry is appended.
 */
function tick8Bookkeeping(
  state: SnakeState,
  config: Readonly<SnakeConfig>,
  ghostAtTickStart: GhostState,
): SnakeState {
  let next = state;

  if (next.session === 'playing' && next.fragment === null && next.fragments < config.fragmentsToWin) {
    const placed = placeFragment(next, config, next.rngSeed);
    if ('boardFull' in placed) {
      return lose({ ...next, rngSeed: placed.seed }, 'boardFull');
    }
    next = { ...next, fragment: placed.cell, placementTier: placed.tier, rngSeed: placed.seed };
  }

  next = { ...next, history: [...next.history, next.body[0]] };
  // The ghost moves second, and only while the run is still 'playing' (Req 16.7). A won run
  // keeps the snapshot the player last saw.
  if (next.session === 'playing') {
    next = ghostHookUpdateState(next, config, ghostAtTickStart);
    next = updateGhostCells(next, config);
    next = refreshGhostSnapshot(next, config);
  }
  return { ...next, phase: phaseOf(next.fragments) };
}

/**
 * Step 8 ghost movement (Req 18.30 to 18.37), after the ghost state machine ran. Only a lethal
 * ghost needs work here: replay cells are recomputed from `history` by `visibleGhostCells`.
 *   - Lethal without `ghostBody` (the tick the ghost became lethal): switch from replay to
 *     pursuit continuously. `ghostBody` = the replay window of the updated history, reversed
 *     (head first, the newest replay cell is the head), `ghostDir` from the second cell to the
 *     head (the player's direction as a fallback), `pursuitTick` 0. No move on this tick.
 *   - Lethal with `ghostBody`: the pursuit tick counter decides whether the ghost moves
 *     (`pursuitMovesOnTick`); a move uses the player's post-move head and held direction and the
 *     post-collection fragment. The counter advances on every pursuit tick, moved or not.
 */
function updateGhostCells(state: SnakeState, config: Readonly<SnakeConfig>): SnakeState {
  if (state.ghost.kind !== 'lethal') return state;

  if (state.ghostBody === null) {
    const { body, dir } = ghostBodyFromReplay(ghostCellsFromHistory(state.history, config), state.dir);
    return { ...state, ghostBody: body, ghostDir: dir, pursuitTick: 0 };
  }

  const pursuitTick = state.pursuitTick + 1;
  if (!pursuitMovesOnTick(state.pursuitTick, state.fragments, config.pursuitPeriods)) {
    return { ...state, pursuitTick };
  }
  const result = pursuitMove({
    body: state.ghostBody,
    dir: state.ghostDir,
    playerHead: state.body[0],
    playerDir: state.dir,
    fragment: state.fragment,
    gridSize: config.gridSize,
    corridorCells: config.reactionCorridorCells,
  });
  return { ...state, ghostBody: result.body, ghostDir: result.dir, pursuitTick };
}

/**
 * One tick of a 'playing' run, in the order of Req 16.7. Wraps `resolveTick` with the
 * once-per-episode `ghostDematerialized` event (Req 18.24): emitted on the tick whose newly
 * stored snapshot status is 'dematerialized' while the previously stored status was not.
 * Placed first in `lastEvents`. A tick that ends in `lost` or `won` stores no new snapshot, so
 * its status equals the previous one and no event is emitted.
 */
function runTick(state: SnakeState, config: Readonly<SnakeConfig>): SnakeState {
  const result = resolveTick(state, config);
  const episodeStart =
    result.ghostStatus === 'dematerialized' && state.ghostStatus !== 'dematerialized';
  if (!episodeStart) return result;
  return { ...result, lastEvents: [{ kind: 'ghostDematerialized' }, ...result.lastEvents] };
}

/**
 * Steps 2 to 8 of one tick. Step 1 is the stored snapshot already inside `state`
 * (`ghostCells`, `ghostStatus`); step 8 stores the next one.
 */
function resolveTick(state: SnakeState, config: Readonly<SnakeConfig>): SnakeState {
  const events: SnakeEvent[] = [];

  // Step 2.
  const { dir, queue } = tick2ConsumeDirection(state);
  const target = moveCell(state.body[0], dir);
  const pre: SnakeState = {
    ...state,
    dir,
    queue,
    lastEvents: events,
  };

  // Step 3.
  if (tick3IsWall(target, config)) return lose(pre, 'wall');

  const growth = state.fragment !== null && sameCell(state.fragment, target);

  // Step 4.
  if (tick4IsSelf(state, target, growth)) return lose(pre, 'self');
  // Step 5.
  if (tick5IsLethalGhost(state, target)) return lose(pre, 'ghost');

  // Step 6.
  const moved = tick6MoveAndCollect(pre, target, growth, config, events);
  if (moved.session === 'lost') return moved;
  // Step 7.
  const decided = tick7Victory(moved, config);
  // Step 8.
  return tick8Bookkeeping(decided, config, state.ghost);
}

// ---------------------------------------------------------------------------
// step
// ---------------------------------------------------------------------------

/**
 * Pure transition. Returns the identical state object for every ignored input: any input in a
 * terminal session (Req 1.6), `tick` or `turn` while 'ready', `start` unless 'ready', and
 * rejected turns.
 */
export function step(
  state: SnakeState,
  input: SnakeInput,
  config: Readonly<SnakeConfig> = DEFAULT_SNAKE_CONFIG,
): SnakeState {
  if (state.session === 'won' || state.session === 'lost') return state;

  switch (input.kind) {
    case 'start':
      if (state.session !== 'ready') return state;
      return { ...withSession(state, 'playing'), lastEvents: [] };
    case 'turn':
      return enqueueTurn(state, input.dir, config);
    case 'tick':
      if (state.session !== 'playing') return state;
      return runTick(state, config);
    default:
      return state;
  }
}
