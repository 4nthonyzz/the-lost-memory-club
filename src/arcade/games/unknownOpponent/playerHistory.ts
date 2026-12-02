/**
 * UNKNOWN OPPONENT Player_History (Batch 08-A, task 4.17, Req 23.28 to 23.38).
 * Pure module: no React, DOM, randomness, clocks, or storage. Every function returns a new object and
 * never mutates its arguments.
 *
 * WHAT IT RECORDS. Only COMMITTED past actions and elapsed Ticks, never held input:
 *   - `recent`: a ring of the last `attackHistorySize` committed player actions (`quick`, `heavy`, `jump`),
 *     each with the Tick it was committed. An attack enters when its Windup starts, a jump when it starts.
 *   - `runQuick`, `runHeavy`: whole-run totals (used by The Reflection).
 *   - `jumpTicks`: Tick stamps of jump starts, pruned to `jumpWindowTicks`.
 *   - `blockTicksRun`: consecutive Ticks the player has been in mode `blocking` (reset otherwise).
 *   - `cornerTicks`: consecutive Ticks the player has stood at an arena edge (reset otherwise).
 *   - `observed`: the player attack instance whose Windup (or Active) the enemy has been watching, with the
 *     Tick it was first seen. The enemy reacts only after `enemyReactionTicks` of observation.
 *
 * `updateHistory` is the single entry point for the engine: it compares the previous and the current player
 * Fighter (attack instance ids and the airborne edge), so no held key is needed.
 */

import type { AttackKind, Fighter, UnknownOpponentConfig } from './config';

export type PlayerAction = AttackKind | 'jump';

export interface HistoryEntry {
  action: PlayerAction;
  /** Tick on which the action was committed. */
  tick: number;
}

export interface ObservedWindup {
  /** Attack instance id of the observed player attack. */
  id: number;
  /** Tick on which the enemy first saw this instance. */
  sinceTick: number;
}

export interface PlayerHistory {
  recent: readonly HistoryEntry[];
  runQuick: number;
  runHeavy: number;
  jumpTicks: readonly number[];
  blockTicksRun: number;
  cornerTicks: number;
  observed: ObservedWindup | null;
}

export type HistorySizeConfig = Pick<UnknownOpponentConfig, 'attackHistorySize'>;
export type HistoryJumpConfig = Pick<UnknownOpponentConfig, 'attackHistorySize' | 'jumpWindowTicks'>;
export type HistoryUpdateConfig = Pick<
  UnknownOpponentConfig,
  'attackHistorySize' | 'jumpWindowTicks' | 'arenaWidth' | 'fighterWidth'
>;

/** The part of a player Fighter the history can see (observable state only). */
export type HistoryFighter = Pick<Fighter, 'x' | 'mode' | 'airborne' | 'attack'>;

/** A history with nothing recorded. */
export function emptyHistory(): PlayerHistory {
  return {
    recent: [],
    runQuick: 0,
    runHeavy: 0,
    jumpTicks: [],
    blockTicksRun: 0,
    cornerTicks: 0,
    observed: null,
  };
}

function pushRing(recent: readonly HistoryEntry[], entry: HistoryEntry, size: number): HistoryEntry[] {
  const keep = Math.max(1, Math.floor(size));
  const next = [...recent, entry];
  return next.length > keep ? next.slice(next.length - keep) : next;
}

/** Records a committed player attack (quick or heavy). */
export function recordCommit(
  history: PlayerHistory,
  kind: AttackKind,
  tick: number,
  config: HistorySizeConfig,
): PlayerHistory {
  return {
    ...history,
    recent: pushRing(history.recent, { action: kind, tick }, config.attackHistorySize),
    runQuick: history.runQuick + (kind === 'quick' ? 1 : 0),
    runHeavy: history.runHeavy + (kind === 'heavy' ? 1 : 0),
  };
}

/** Records a jump start. Stamps older than `jumpWindowTicks` are dropped. */
export function recordJump(history: PlayerHistory, tick: number, config: HistoryJumpConfig): PlayerHistory {
  const stamps = [...history.jumpTicks, tick].filter((t) => tick - t < config.jumpWindowTicks);
  return {
    ...history,
    recent: pushRing(history.recent, { action: 'jump', tick }, config.attackHistorySize),
    jumpTicks: stamps,
  };
}

/** Counts one more blocking Tick, or resets the run when the player is not blocking. */
export function tickBlock(history: PlayerHistory, blocking: boolean): PlayerHistory {
  return { ...history, blockTicksRun: blocking ? history.blockTicksRun + 1 : 0 };
}

/** Counts one more Tick at an arena edge, or resets the run. */
export function tickCorner(history: PlayerHistory, atEdge: boolean): PlayerHistory {
  return { ...history, cornerTicks: atEdge ? history.cornerTicks + 1 : 0 };
}

/**
 * Occurrences of `kind` in the ring when they reach `threshold`, otherwise 0.
 * Example: ring [quick, quick, heavy, quick, quick, jump] with threshold 4 gives 4 for `quick`.
 */
export function repetitionOf(history: PlayerHistory, kind: AttackKind, threshold: number): number {
  let count = 0;
  for (const entry of history.recent) if (entry.action === kind) count += 1;
  return count >= threshold ? count : 0;
}

/** Whole-run total of `kind` when it reaches `threshold`, otherwise 0 (The Reflection). */
export function runRepetitionOf(history: PlayerHistory, kind: AttackKind, threshold: number): number {
  const total = kind === 'quick' ? history.runQuick : history.runHeavy;
  return total >= threshold ? total : 0;
}

/** Number of jump starts inside `[tick - jumpWindowTicks + 1, tick]`. */
export function jumpRepetition(
  history: PlayerHistory,
  tick: number,
  config: Pick<UnknownOpponentConfig, 'jumpWindowTicks'>,
): number {
  let count = 0;
  for (const t of history.jumpTicks) if (t <= tick && tick - t < config.jumpWindowTicks) count += 1;
  return count;
}

function atEdge(x: number, config: Pick<UnknownOpponentConfig, 'arenaWidth' | 'fighterWidth'>): boolean {
  const half = config.fighterWidth / 2;
  return x <= half || x >= config.arenaWidth - half;
}

/**
 * Advances the history by one Tick from the previous and the current player Fighter:
 *   - a new attack instance id (compared with the previous Fighter) is a commit;
 *   - a grounded to airborne edge is a jump start;
 *   - blocking and edge runs count elapsed Ticks;
 *   - the observed attack follows the player attack instance while it is unresolved in Windup or Active.
 * `tick` is the Tick that has just been simulated.
 */
export function updateHistory(
  history: PlayerHistory,
  prevPlayer: HistoryFighter,
  player: HistoryFighter,
  tick: number,
  config: HistoryUpdateConfig,
): PlayerHistory {
  let next = history;
  const attack = player.attack;
  if (attack !== undefined && attack.id !== prevPlayer.attack?.id) {
    next = recordCommit(next, attack.kind, tick, config);
  }
  if (!prevPlayer.airborne && player.airborne) {
    next = recordJump(next, tick, config);
  }
  next = tickBlock(next, player.mode === 'blocking');
  next = tickCorner(next, atEdge(player.x, config));

  const watching =
    attack !== undefined && !attack.resolved && (player.mode === 'windup' || player.mode === 'active');
  let observed: ObservedWindup | null = null;
  if (watching && attack !== undefined) {
    observed = next.observed !== null && next.observed.id === attack.id ? next.observed : { id: attack.id, sinceTick: tick };
  }
  return { ...next, observed };
}
