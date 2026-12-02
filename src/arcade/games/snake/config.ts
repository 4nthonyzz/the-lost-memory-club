/**
 * SNAKE.EXE configuration and shared types.
 * Pure module: types, one frozen default config, and `validateConfig`.
 * No React, DOM, randomness, clocks, or storage.
 *
 * Source of every default (all values are [PROVISIONAL] unless noted):
 *   requirements.md "Proposed Defaults For Review", Snake rows, and
 *   design.md "Data Models > Snake" (the SnakeConfig comments).
 *   - gridSize 20                      table "Grid size 20 x 20 cells"
 *   - startLength 3, startDir 'right'  table "Start length, position, direction"
 *                                      (position = grid center, derived by the engine)
 *   - queueLength 2                    table "Input queue length"
 *   - tickMs 150/130/120/110           table "Tick interval Phase 1 / 2 / 3 / 4" (Req 17.13)
 *   - ghostDelay 15, ghostLength 6     table "Ghost_Delay / ghost length" (task 2.17: 5 -> 6)
 *   - warningTicks 20                  table "Warning duration" (task 2.17: 30 -> 20)
 *   - pursuitPeriods                   [PROVISIONAL, task 2.17, Req 18.36] fragment 7: 1 move
 *                                      per 2 ticks; fragment 8: 2 moves per 3 ticks
 *   - reactionCorridorCells 2          [PROVISIONAL, Req 18.31] cells ahead of the player head
 *                                      that the pursuing ghost may not enter
 *   - pursuitPlacementRadius 2         [PROVISIONAL, Req 17.9] Manhattan radius around the
 *                                      pursuing ghost head that fragments avoid
 *   - lookaheadTicks 5, rerollLimit 10 table "Fragment lookahead / re-roll limit"
 *   - finaleMaxMs 5000                 table "Maximum finale duration"
 *   - reducedFinaleMs 1500             table "Reduced finale duration"
 *   - fragmentsToWin 10, pointsPerFragment 10
 *                                      [CONFIRMED] Req 17.22, Req 16.4 and the Confirmed
 *                                      decisions (ten fragments, 10 points each, total 100)
 *
 * `validateConfig` enforces EXACT equality of fragmentsToWin === 10 and
 * pointsPerFragment === 10 (Req 17.22). The Snake Engine has no difficulty modes, so these
 * two values are fixed; every other field keeps its range checks.
 */

import type { SessionState } from '../../shared/session';

// ---------------------------------------------------------------------------
// Types (exact shapes from design.md "Data Models > Snake")
// ---------------------------------------------------------------------------

export type Dir = 'up' | 'down' | 'left' | 'right';

export interface Cell {
  x: number;
  y: number;
}

export type GhostState =
  | { kind: 'harmless' }
  | { kind: 'warning'; remaining: number }
  /** Warning ended; lethal starts on the next tick (Req 18.9). */
  | { kind: 'armPending' }
  | { kind: 'lethal' }
  | { kind: 'frozen' };

/**
 * Read-only presentation status of the ghost for one tick (Req 18.22, design "Ghost status and
 * dematerialization"). Computed by `evaluateGhostThreat` in ghost.ts, the same function that
 * decides the step 5 collision, so the status always equals the collision evaluation.
 *   hidden         no ghost cells are shown (harmless before fragment 5, or no cells yet)
 *   harmless       cells are shown but the ghost is harmless
 *   warning        warning countdown running
 *   armPending     warning ended; lethal starts on the next tick
 *   lethal         effectively lethal this tick
 *   dematerialized ghost state is lethal, tier is 'full', and the fair-activation override
 *                  made the ghost harmless this tick (Req 18.23)
 *   fallback       ghost state is lethal but a fallback-tier fragment holds it harmless
 *   frozen         frozen from fragment 9
 */
export type GhostStatus =
  | 'hidden'
  | 'harmless'
  | 'warning'
  | 'armPending'
  | 'lethal'
  | 'dematerialized'
  | 'fallback'
  | 'frozen';

/**
 * Events returned in `SnakeState.lastEvents`; views read them to drive audio and subtitles.
 *   message             HUD system message at fragments 3, 5, 7, 9, 10. It is NOT the victory
 *                       and NOT a finale trigger (see engine.ts).
 *   warning             ghost warning started (fragment 7)
 *   ghostFrozen         ghost frozen (fragment 9)
 *   heartbeatStart      heartbeat cue starts (fragment 9)
 *   ghostDematerialized the ghost status entered 'dematerialized' (once per episode, Req 18.24)
 */
export type SnakeEvent =
  | { kind: 'message'; fragment: number }
  | { kind: 'warning' }
  | { kind: 'ghostFrozen' }
  | { kind: 'heartbeatStart' }
  | { kind: 'ghostDematerialized' };

/**
 * Pursuit speed of the lethal ghost for one fragment count: it moves on `moves` ticks out of
 * every `ticks` consecutive pursuit ticks, deterministically: it moves on a pursuit tick with
 * counter n (`SnakeState.pursuitTick`) exactly when `n % ticks < moves`.
 */
export interface PursuitPeriod {
  moves: number;
  ticks: number;
}

export interface SnakeConfig {
  gridSize: number;
  startLength: number;
  startDir: Dir;
  queueLength: number;
  /** Tick interval in ms for phases 1, 2, 3, 4. */
  tickMs: [number, number, number, number];
  ghostDelay: number;
  /** Ghost length in cells, during replay and pursuit. */
  ghostLength: number;
  warningTicks: number;
  /**
   * Pursuit periods keyed by fragment count (7 and 8 by default). A fragment count without an
   * entry uses the entry of the nearest lower key, or the lowest key when none is lower.
   */
  pursuitPeriods: Record<number, PursuitPeriod>;
  /** Cells directly ahead of the player head that the pursuing ghost may not enter. */
  reactionCorridorCells: number;
  /** Manhattan radius around the pursuing ghost head that fragment placement avoids. */
  pursuitPlacementRadius: number;
  /** History lookahead of fragment placement while the ghost replays. Requires <= ghostDelay. */
  lookaheadTicks: number;
  rerollLimit: number;
  finaleMaxMs: number;
  reducedFinaleMs: number;
  fragmentsToWin: number;
  pointsPerFragment: number;
}

export interface SnakeState {
  session: SessionState;
  rngSeed: number;
  /** Head first. */
  body: Cell[];
  dir: Dir;
  queue: Dir[];
  fragment: Cell | null;
  fragments: number;
  score: number;
  /** Head positions, one per tick. */
  history: Cell[];
  ghost: GhostState;
  /**
   * Read-only status for presentation. Starts 'hidden'; non-tick inputs keep it; every tick
   * (including collision ticks) stores the status evaluated for that tick (Req 18.22, 18.29).
   */
  ghostStatus: GhostStatus;
  /**
   * The visible ghost snapshot stored at the END of the previous tick (or [] at init): the
   * cells the player sees, the cells the renderer draws, and exactly the cells that the step 5
   * collision of the next tick uses (Req 16.7, 18.29). Replay window (oldest first) while
   * replaying, `ghostBody` (head first) while pursuing, `frozenGhostCells` once frozen.
   * `ghostStatus` is the status of this same snapshot; cells are lethal iff it is 'lethal'.
   */
  ghostCells: Cell[];
  /** Set once when fragment 9 is collected (the visible snapshot at that moment), then never changed. */
  frozenGhostCells: Cell[] | null;
  /**
   * Cells of the pursuing ghost, HEAD FIRST (index 0 is the head, the last cell is the tail),
   * or null while the ghost has not started pursuing (replay) or once it is frozen.
   * Set when the ghost becomes lethal, from the replay window reversed (newest replay cell =
   * head), then changed only by pursuit moves.
   */
  ghostBody: Cell[] | null;
  /** Current direction of the pursuing ghost head, or null while not pursuing. */
  ghostDir: Dir | null;
  /** Number of pursuit ticks processed since the pursuit started (drives the pursuit period). */
  pursuitTick: number;
  /** Tier of the current fragment; the ghost is harmless unless 'full'. */
  placementTier: 'full' | 'reachable' | 'anyFree';
  phase: 1 | 2 | 3 | 4;
  /** Events belong to the input that produced them: only tick results carry events; accepted turns and start clear them; a rejected input returns the identical state. */
  lastEvents: SnakeEvent[];
  lossReason?: 'wall' | 'self' | 'ghost' | 'boardFull';
}

export interface MoveEval {
  dir: Dir;
  target: Cell;
  wall: boolean;
  body: boolean;
  lethalGhost: boolean;
}

export interface MovesResult {
  /** Legal directions only, never the reverse. */
  moves: MoveEval[];
  /** Free of wall, body, and lethal ghost. */
  freeMoves: Dir[];
  /** Free of wall and body. */
  bodyFreeMoves: Dir[];
  /** False when the fair-activation override applies. */
  ghostEffective: boolean;
}

export type SnakeInput = { kind: 'start' } | { kind: 'turn'; dir: Dir } | { kind: 'tick' };

// ---------------------------------------------------------------------------
// Phase table (design "Phases", Req 17 criteria 3 to 8)
// ---------------------------------------------------------------------------

/** Fragment count at which phases 1, 2, 3, 4 begin (0-2, 3-4, 5-6, 7-10). */
export const PHASE_START_FRAGMENTS: readonly [number, number, number, number] = Object.freeze([
  0, 3, 5, 7,
]) as readonly [number, number, number, number];

/** Exact required values (Req 17.22). */
const REQUIRED_FRAGMENTS_TO_WIN = 10;
const REQUIRED_POINTS_PER_FRAGMENT = 10;

/** Score range of every session is 0 to 100; a win scores exactly this. */
const MAX_SCORE = 100;

const DIRS: readonly Dir[] = ['up', 'down', 'left', 'right'];

// ---------------------------------------------------------------------------
// Default config
// ---------------------------------------------------------------------------

export const DEFAULT_SNAKE_CONFIG: Readonly<SnakeConfig> = Object.freeze({
  gridSize: 20,
  startLength: 3,
  startDir: 'right' as Dir,
  queueLength: 2,
  tickMs: Object.freeze([150, 130, 120, 110]) as unknown as [number, number, number, number],
  ghostDelay: 15,
  ghostLength: 6,
  warningTicks: 20,
  pursuitPeriods: Object.freeze({
    7: Object.freeze({ moves: 1, ticks: 2 }),
    8: Object.freeze({ moves: 2, ticks: 3 }),
  }) as Record<number, PursuitPeriod>,
  reactionCorridorCells: 2,
  pursuitPlacementRadius: 2,
  lookaheadTicks: 5,
  rerollLimit: 10,
  finaleMaxMs: 5000,
  reducedFinaleMs: 1500,
  fragmentsToWin: 10,
  pointsPerFragment: 10,
});

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function fail(message: string): never {
  throw new RangeError(`Invalid Snake config: ${message}`);
}

function requireInt(name: string, value: unknown, min: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    fail(`${name} must be an integer, received ${String(value)}.`);
  }
  if (value < min) {
    fail(`${name} must be at least ${min}, received ${value}.`);
  }
  return value;
}

function requirePositiveFinite(name: string, value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    fail(`${name} must be a positive finite number, received ${String(value)}.`);
  }
  return value;
}

/**
 * Validates the pursuit periods and returns a frozen deep copy. Needs at least one entry; every
 * key is a non-negative integer fragment count; every period has moves >= 1 and ticks >= moves
 * (a ghost that never moves, or moves more than once per tick, is not a valid period).
 */
function validatePursuitPeriods(value: unknown): Record<number, PursuitPeriod> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    fail('pursuitPeriods must be an object keyed by fragment count.');
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) {
    fail('pursuitPeriods must contain at least one entry.');
  }
  const out: Record<number, PursuitPeriod> = {};
  for (const [key, raw] of entries) {
    const fragments = Number(key);
    if (!Number.isInteger(fragments) || fragments < 0) {
      fail(`pursuitPeriods key must be a non-negative integer fragment count, received ${key}.`);
    }
    if (raw === null || typeof raw !== 'object') {
      fail(`pursuitPeriods[${key}] must be an object { moves, ticks }.`);
    }
    const period = raw as Record<string, unknown>;
    const moves = requireInt(`pursuitPeriods[${key}].moves`, period.moves, 1);
    const ticks = requireInt(`pursuitPeriods[${key}].ticks`, period.ticks, moves);
    out[fragments] = Object.freeze({ moves, ticks });
  }
  return Object.freeze(out);
}

/**
 * Validates a config and returns a frozen copy (including a frozen `tickMs`).
 * Run once when a config object is built, never per input or per tick.
 * Throws a RangeError with an English message on the first violation.
 */
export function validateConfig(config: SnakeConfig): Readonly<SnakeConfig> {
  if (config === null || typeof config !== 'object') {
    fail('config must be an object.');
  }

  const gridSize = requireInt('gridSize', config.gridSize, 2);
  const startLength = requireInt('startLength', config.startLength, 1);
  const queueLength = requireInt('queueLength', config.queueLength, 1);
  const ghostDelay = requireInt('ghostDelay', config.ghostDelay, 1);
  const ghostLength = requireInt('ghostLength', config.ghostLength, 1);
  const warningTicks = requireInt('warningTicks', config.warningTicks, 1);
  const reactionCorridorCells = requireInt('reactionCorridorCells', config.reactionCorridorCells, 0);
  const pursuitPlacementRadius = requireInt(
    'pursuitPlacementRadius',
    config.pursuitPlacementRadius,
    0,
  );
  const pursuitPeriods = validatePursuitPeriods(config.pursuitPeriods);
  const lookaheadTicks = requireInt('lookaheadTicks', config.lookaheadTicks, 0);
  const rerollLimit = requireInt('rerollLimit', config.rerollLimit, 0);
  const fragmentsToWin = requireInt('fragmentsToWin', config.fragmentsToWin, 1);
  const pointsPerFragment = requireInt('pointsPerFragment', config.pointsPerFragment, 1);

  if (!DIRS.includes(config.startDir)) {
    fail(`startDir must be one of ${DIRS.join(', ')}, received ${String(config.startDir)}.`);
  }

  if (!Array.isArray(config.tickMs) || config.tickMs.length !== 4) {
    fail('tickMs must contain exactly four intervals, one per phase.');
  }
  const tickMs = config.tickMs.map((value, i) =>
    requirePositiveFinite(`tickMs[${i}]`, value),
  ) as [number, number, number, number];

  const finaleMaxMs = requirePositiveFinite('finaleMaxMs', config.finaleMaxMs);
  const reducedFinaleMs = requirePositiveFinite('reducedFinaleMs', config.reducedFinaleMs);
  if (reducedFinaleMs > finaleMaxMs) {
    fail(
      `reducedFinaleMs (${reducedFinaleMs}) must not exceed finaleMaxMs (${finaleMaxMs}).`,
    );
  }

  if (lookaheadTicks > ghostDelay) {
    fail(
      `lookaheadTicks (${lookaheadTicks}) must be <= ghostDelay (${ghostDelay}) so every ` +
        'ghost cell inside the lookahead is already in the recorded history.',
    );
  }

  if (gridSize * gridSize <= startLength + fragmentsToWin) {
    fail(
      `gridSize * gridSize (${gridSize * gridSize}) must be greater than startLength + ` +
        `fragmentsToWin (${startLength + fragmentsToWin}) so the board can never fill up.`,
    );
  }

  // The snake starts at the grid center; its body must fit in either direction.
  if (startLength > Math.floor(gridSize / 2)) {
    fail(
      `startLength (${startLength}) must be <= half the grid size (${Math.floor(gridSize / 2)}) ` +
        'so the starting snake fits inside the grid.',
    );
  }

  // Exact values (Req 17.22): ten fragments, ten points each, total 100. No difficulty modes.
  if (fragmentsToWin !== REQUIRED_FRAGMENTS_TO_WIN) {
    fail(
      `fragmentsToWin must be exactly ${REQUIRED_FRAGMENTS_TO_WIN}, received ${fragmentsToWin}. ` +
        'The phase table and the events at fragments 3, 5, 7, 9, and 10 depend on it.',
    );
  }
  if (pointsPerFragment !== REQUIRED_POINTS_PER_FRAGMENT) {
    fail(
      `pointsPerFragment must be exactly ${REQUIRED_POINTS_PER_FRAGMENT}, received ` +
        `${pointsPerFragment}, so a win scores exactly ${MAX_SCORE}.`,
    );
  }

  return Object.freeze({
    gridSize,
    startLength,
    startDir: config.startDir,
    queueLength,
    tickMs: Object.freeze(tickMs) as unknown as [number, number, number, number],
    ghostDelay,
    ghostLength,
    warningTicks,
    pursuitPeriods,
    reactionCorridorCells,
    pursuitPlacementRadius,
    lookaheadTicks,
    rerollLimit,
    finaleMaxMs,
    reducedFinaleMs,
    fragmentsToWin,
    pointsPerFragment,
  });
}
