/**
 * UNKNOWN OPPONENT enemy rule table (Batch 07 deterministic decision system, Req 23.8 to 23.20, plus the
 * Batch 08-A adaptive intelligence and pressure of task 4.17, Req 23.27 to 23.38 and 24.20 to 24.23).
 * Pure module: no React, DOM, clocks, or storage. Randomness is only the seeded RNG (`ctx.seed`), used for
 * the reaction roll. The scripted pattern is chosen by `enemyScript.ts` and passed in. The enemy has no
 * search, prediction, or learning beyond the bounded `PlayerHistory` of committed past actions.
 *
 * NEVER READS PLAYER KEY STATE (Req 23.12): `EnemyContext` has no key field and `decide` takes
 * only (context, config). It sees what a human watching the screen sees (the player Fighter's mode, position,
 * height, and committed attack instance) and the history of committed past actions, never a held key and never a
 * future input. Every Batch 08-A context field is OPTIONAL: without `player`, `history`, and `tick` the table is
 * exactly the Batch 07 table. The engine (task 4.18) always supplies them.
 *
 * DISTANCE CONVENTION: `distance` is the CENTRE-TO-CENTRE distance `|enemy.x - player.x|` (see
 * `fighterDistance`). Attack ranges, `retreatBelow`, and the avoidability check in `config.ts` use the same
 * measure, and `damage.ts` evaluates range the same way. `fighterWidth` (the minimum centre separation) is
 * below `retreatBelow`, so the retreat band is reachable.
 *
 * RULE TABLE (one decision per Tick, first matching row wins):
 *   0. Not "legally idle" (mode is windup, active, recovery, hitstun, landing, blocking, or the Enemy_Phase
 *      transition or Reveal_Event is running, or an Enemy_Block is active): action `none`, counters
 *      unchanged. Nothing below ever starts in those states (Req 23.8, 23.17).
 *   1. Enemy_Block (hit trigger): `enemyBlockPending` and cooldown 0: action `block` for `enemyBlockTicks`.
 *   2. Reaction block (Req 23.28, 23.29): the player has an unresolved committed attack in Windup or Active that
 *      the enemy has observed for at least `enemyReactionTicks` Ticks, the enemy is in reach of it, and the block
 *      cooldown is 0. The enemy starts the same visible, bounded Enemy_Block with probability
 *      `blockReactionPercent`: The Stranger always the base percent (basic defense), The Anomaly and The Entity
 *      `min(max, base + step * (repeats - threshold + 1))` over the ring once the attack kind reached
 *      `repetitionThreshold` (The Anomaly adds one extra step), The Reflection the same over the whole-run totals
 *      with `reflectionRepetitionThreshold`. The roll is a seeded value derived from (seed, attack id), so it is
 *      the same on every Tick of one attack and the decision stays a pure function. Because of the reaction delay a
 *      quick attack (Windup 6 plus Active 4) is usually already resolved; the reaction mostly answers heavy attacks.
 *   2b. Preemptive block (anti-spam): see `shouldPreemptBlock`. Driven only by the committed history, with the same
 *      visible bounded Enemy_Block, cooldown, and percent formula. The engine ends an Enemy_Block early (never
 *      extends it) when the block absorbs a player attack, so the next decision is the punish rule (row 4).
 *   3. Corner disengage (Req 23.35): the player stood at an arena edge for at least `cornerPressureTicks` and the
 *      enemy is adjacent (within the heavy range) and not at an edge itself: action `retreat` for the next
 *      `maxRepositionTicks` Ticks of the corner run, then normal play resumes (no indefinite corner trapping).
 *   4. Punish (Req 23.30): the player is grounded in `recovery` or `landing` and at least one available attack
 *      reaches it (centre distance within the effective range incl. the Entity reach, vertical band hit, no
 *      distance gate, and, when `modeTicks` is observed, Windup + 1 <= modeTicks): commit the attack with the
 *      smallest Windup at once, skipping the rest of the decision delay. If none fits, no attack is committed
 *      during the opening (approach beyond the quick range, else hold; the timer keeps counting). The Windup is still at least `minWindupTicks` (never instant) and telegraphed.
 *      Repeated heavy attacks raise the chance of the reaction block (row 2), whose blocked-attack penalty
 *      Recovery then opens this punish: block, then punish.
 *   5. Anti-jump timing (Req 23.31, The Stranger and The Anomaly): at least `jumpRepetitionThreshold` jump starts
 *      within `jumpWindowTicks` and the player is airborne: commit a standard QUICK as soon as its Active window
 *      overlaps the player's landing recovery. The remaining airtime is computed from the observed `y` and `vy`.
 *   6. Distance bands with the chosen attack id (each row decrements `decisionTimer` by 1, floor 0; movement
 *      NEVER resets it, Req 23.10):
 *      The chosen id is the script's id (`ctx.attackId`, default the pattern kind), overridden by a passive-block
 *      response (`blockTicksRun >= passiveBlockTicks` selects the standard HEAVY for its chip damage, Req 23.32) or by
 *      the repeated-jump response (The Entity and The Reflection select HIGH, Req 23.31). LOW and HIGH are only
 *      available from The Entity on (a standard-phase request for them is replaced by the pattern kind).
 *      a. Approach: d > R: action `approach` (R = effective range of the chosen id). Resets the wait counters.
 *      b. Retreat: d < retreatBelow, not at the arena edge, `retreatTicks < maxRetreatTicks` (Req 23.11).
 *      c. Engage (retreatBelow <= d <= R) and the too-close fallback: `engageWait` + 1 (and `repositionTicks` + 1 in
 *         the fallback). Commit when the timer reached 0, `engageWait` reached `maxEngageWaitTicks`, or (fallback)
 *         `repositionTicks` reached `maxRepositionTicks`. Otherwise `hold` or `reposition`.
 *   On commit: Windup = max(pattern or effective Windup, minWindupTicks) (Req 23.3, 23.15), the returned
 *   `spec` is the full committed `AttackSpec` of the chosen id (Entity modifiers included) with that Windup, and
 *   `decisionTimer` reloads to max(decisionDelay[phase], pattern.pauseTicks). This is the only reload.
 *
 * MOVEMENT: `enemyMoveSpeedTenths` with an integer carry. `approach` and `retreat` decisions carry `moveUnits`
 * (an integer number of arena units to move this Tick) and the updated `counters.moveCarry` (tenths, 0 to 9).
 */

import { mixSeed, nextInt } from '../../shared/rng';
import { effectiveAttack, enemyAttackSpec } from './config';
import type {
  AttackKind,
  AttackPattern,
  EnemyAction,
  EnemyAttackId,
  EnemyAttackSpec,
  EnemyPhase,
  Fighter,
  FighterMode,
  UnknownOpponentConfig,
} from './config';
import { verticalIntersects } from './damage';
import { availableAttackIds } from './enemyScript';
import { jumpRepetition, repetitionOf, runRepetitionOf } from './playerHistory';
import type { PlayerHistory } from './playerHistory';

export type EnemyRulesConfig = Pick<
  UnknownOpponentConfig,
  | 'attacks'
  | 'entityRangeMultiplier'
  | 'entityWindupIncrease'
  | 'minWindupTicks'
  | 'retreatBelow'
  | 'decisionDelay'
  | 'maxRetreatTicks'
  | 'maxEngageWaitTicks'
  | 'maxRepositionTicks'
  | 'blockAfterHits'
  | 'blockWindowTicks'
  | 'enemyBlockTicks'
  | 'enemyBlockCooldownTicks'
  | 'enemyReactionTicks'
  | 'blockReactionBasePercent'
  | 'blockReactionStepPercent'
  | 'blockReactionMaxPercent'
  | 'repetitionThreshold'
  | 'reflectionRepetitionThreshold'
  | 'jumpRepetitionThreshold'
  | 'jumpWindowTicks'
  | 'passiveBlockTicks'
  | 'cornerPressureTicks'
  | 'preemptiveBlockMargin'
  | 'verticalBands'
  | 'quickHitStunTicks'
  | 'heavyHitStunTicks'
  | 'gravity'
  | 'landingRecoveryTicks'
  | 'physicsScale'
  | 'fighterHeight'
  | 'enemyMoveSpeedTenths'
>;

/** Bookkeeping that the engine stores and passes back every Tick. */
export interface EnemyCounters {
  /** Counts down on every decision Tick, including movement. Reloaded only when an attack is committed. */
  decisionTimer: number;
  retreatTicks: number;
  engageWait: number;
  repositionTicks: number;
  /** Tick stamps of enemy hits still inside `blockWindowTicks`. */
  recentEnemyHits: readonly number[];
  enemyBlockPending: boolean;
  /** Ticks before a new Enemy_Block may start. */
  enemyBlockCooldown: number;
  /** Ticks left in the current Enemy_Block, 0 when not blocking. */
  blockTicksLeft: number;
  /** Batch 08-A: movement carry in tenths of a unit (0 to 9). Missing counts as 0. */
  moveCarry?: number;
}

/** What the enemy can see of the player Fighter: observable state only, never input. */
export type ObservedPlayer = Pick<Fighter, 'mode' | 'y' | 'vy' | 'airborne'> &
  Partial<Pick<Fighter, 'attack' | 'modeTicks'>>;

export interface EnemyContext extends EnemyCounters {
  phase: EnemyPhase;
  /** Current mode of the enemy Fighter. */
  mode: FighterMode;
  transitioning: boolean;
  revealing: boolean;
  /** Centre-to-centre distance to the player (see `fighterDistance`). */
  distance: number;
  /** True when the enemy cannot move away from the player because of the arena bound. */
  atEdge: boolean;
  /** The pattern already selected by `nextPattern` for the next attack. */
  selected: AttackPattern;
  /** Batch 08-A: attack id chosen by `selectAttack` for `selected`. Default: the pattern kind. */
  attackId?: EnemyAttackId;
  /** Batch 08-A: the Tick being decided (reaction timing and jump window). */
  tick?: number;
  /** Batch 08-A: seeded RNG state for the reaction roll. Default 0. */
  seed?: number;
  /** Batch 08-A: the player Fighter as seen on screen. */
  player?: ObservedPlayer;
  /** Batch 08-A: bounded record of committed past player actions. */
  history?: PlayerHistory;
}

export type EnemyDecisionAction = 'none' | 'approach' | 'retreat' | 'hold' | 'reposition' | 'windup' | 'block';

/** Why a decision was taken, for tests and the renderer. */
export type DecisionReason =
  | 'script'
  | 'pending'
  | 'reaction'
  | 'preempt'
  | 'corner'
  | 'punish'
  | 'antiJump'
  | 'passive';

/** A preemptive block only answers a player action committed within this many Ticks. */
export const PREEMPTIVE_BLOCK_RECENCY_TICKS = 90;
/** Salt of the seeded roll of the preemptive block (keeps it independent from the reaction roll). */
const PREEMPT_SALT = 0x6b1000;

export interface EnemyDecision {
  action: EnemyDecisionAction;
  /** Set when `action` is `windup`. */
  kind?: AttackKind;
  /** Set when `action` is `windup`. Never below `minWindupTicks`. */
  windupTicks?: number;
  /** Set when `action` is `windup`: the chosen attack id (quick, heavy, low, or high). */
  attackId?: EnemyAttackId;
  /** Set when `action` is `windup`: the full committed spec (Entity modifiers, band, `windup` = `windupTicks`). */
  spec?: EnemyAttackSpec;
  /** Set when `action` is `block`. Equals `enemyBlockTicks`. */
  blockTicks?: number;
  /** Set when `action` is `approach` or `retreat`: whole arena units to move this Tick (integer carry). */
  moveUnits?: number;
  reason?: DecisionReason;
  /** Counters after this decision (hit window and block bookkeeping are updated by `updateEnemyCounters`). */
  counters: EnemyCounters;
}

export interface EnemyCounterEvents {
  /** Current Tick number, used to stamp hits. */
  tick: number;
  /** Hits the enemy took this Tick (0 or more, any damage including chip). */
  hitsTaken: number;
  /** True on the Tick the engine started the Enemy_Block returned by `decide`. */
  blockStarted: boolean;
}

/** Centre-to-centre distance between two Fighters, never negative. */
export function fighterDistance(enemyX: number, playerX: number): number {
  return Math.abs(enemyX - playerX);
}

/**
 * True when the enemy cannot move away from the player: the direction away from the player is
 * blocked by the arena bound. Equal x counts as "away is to the right".
 */
export function atArenaEdge(
  enemyX: number,
  playerX: number,
  config: { arenaWidth: number; fighterWidth: number },
): boolean {
  const half = config.fighterWidth / 2;
  return enemyX >= playerX ? enemyX >= config.arenaWidth - half : enemyX <= half;
}

/** Counters at the start of a run or after a phase change: the timer starts at the phase delay. */
export function createEnemyCounters(config: Pick<UnknownOpponentConfig, 'decisionDelay'>, phase: EnemyPhase): EnemyCounters {
  return {
    decisionTimer: config.decisionDelay[phase],
    retreatTicks: 0,
    engageWait: 0,
    repositionTicks: 0,
    recentEnemyHits: [],
    enemyBlockPending: false,
    enemyBlockCooldown: 0,
    blockTicksLeft: 0,
    moveCarry: 0,
  };
}

/** Maps a decision to the coarse `EnemyAction` kept in `UnknownOpponentState.enemyAction` for the renderer. */
export function toEnemyAction(decision: EnemyDecision): EnemyAction {
  switch (decision.action) {
    case 'approach':
      return 'approach';
    case 'retreat':
      return 'retreat';
    case 'hold':
    case 'reposition':
      return 'engage';
    case 'windup':
      return 'attack';
    default:
      return 'none';
  }
}

/** Copies exactly the counter fields (a context passed in may carry extra fields, which are dropped). */
function copyCounters(c: EnemyCounters): EnemyCounters {
  const out: EnemyCounters = {
    decisionTimer: c.decisionTimer,
    retreatTicks: c.retreatTicks,
    engageWait: c.engageWait,
    repositionTicks: c.repositionTicks,
    recentEnemyHits: [...c.recentEnemyHits],
    enemyBlockPending: c.enemyBlockPending,
    enemyBlockCooldown: c.enemyBlockCooldown,
    blockTicksLeft: c.blockTicksLeft,
  };
  if (c.moveCarry !== undefined) out.moveCarry = c.moveCarry;
  return out;
}

// ---------------------------------------------------------------------------
// Batch 08-A helpers (exported for tests and the engine wiring of task 4.18)
// ---------------------------------------------------------------------------

/**
 * One movement step with the integer carry: adds `enemyMoveSpeedTenths` to the carry and moves
 * `floor(total / 10)` units, keeping `total mod 10`. With 25 the enemy moves 2, 3, 2, 3 ... (2.5 on average).
 */
export function advanceMoveCarry(
  carry: number | undefined,
  config: Pick<UnknownOpponentConfig, 'enemyMoveSpeedTenths'>,
): { units: number; carry: number } {
  const total = (carry ?? 0) + config.enemyMoveSpeedTenths;
  return { units: Math.floor(total / 10), carry: total % 10 };
}

/**
 * Probability (0 to 100) of a reaction block against a player attack of a kind that was repeated `repeats`
 * times (0 means "below the threshold"). The Stranger only ever uses the base percent.
 */
export function blockReactionPercent(
  config: Pick<
    UnknownOpponentConfig,
    | 'blockReactionBasePercent'
    | 'blockReactionStepPercent'
    | 'blockReactionMaxPercent'
    | 'repetitionThreshold'
    | 'reflectionRepetitionThreshold'
  >,
  phase: EnemyPhase,
  repeats: number,
): number {
  const base = config.blockReactionBasePercent;
  if (phase === 'stranger' || repeats <= 0) return Math.min(config.blockReactionMaxPercent, base);
  const threshold = phase === 'reflection' ? config.reflectionRepetitionThreshold : config.repetitionThreshold;
  const steps = repeats - threshold + 1 + (phase === 'anomaly' ? 1 : 0);
  return Math.min(config.blockReactionMaxPercent, base + config.blockReactionStepPercent * steps);
}

/** Repetition count of an attack kind for the phase: ring in the first three phases, run totals in The Reflection. */
function repeatsFor(
  history: PlayerHistory,
  phase: EnemyPhase,
  kind: AttackKind,
  config: Pick<UnknownOpponentConfig, 'repetitionThreshold' | 'reflectionRepetitionThreshold'>,
): number {
  return phase === 'reflection'
    ? runRepetitionOf(history, kind, config.reflectionRepetitionThreshold)
    : repetitionOf(history, kind, config.repetitionThreshold);
}

/**
 * Ticks until an airborne fighter touches the ground, from its observed `y` and `vy`
 * (the recurrence of `stepFighter`: `y += vy; vy -= gravity`). 0 when grounded. The first step is the
 * current Tick. Deterministic, bounded.
 */
export function airtimeOf(
  player: Pick<Fighter, 'y' | 'vy' | 'airborne'>,
  config: Pick<UnknownOpponentConfig, 'gravity'>,
): number {
  if (!player.airborne) return 0;
  let y = player.y;
  let vy = player.vy;
  let ticks = 0;
  while (ticks < 1000) {
    y += vy;
    vy -= config.gravity;
    ticks += 1;
    if (y <= 0) break;
  }
  return ticks;
}

function windupOf(config: EnemyRulesConfig, phase: EnemyPhase, id: EnemyAttackId): number {
  return Math.max(effectiveAttack(config, phase, id).windup, config.minWindupTicks);
}

/** The decision of committing an attack now. `windupTicks` is already floored by the caller. */
function commitDecision(
  ctx: EnemyContext,
  config: EnemyRulesConfig,
  id: EnemyAttackId,
  windupTicks: number,
  reason: DecisionReason,
): EnemyDecision {
  const spec: EnemyAttackSpec = { ...enemyAttackSpec(config, ctx.phase, id), windup: windupTicks };
  return {
    action: 'windup',
    kind: spec.kind,
    attackId: id,
    spec,
    windupTicks,
    reason,
    counters: {
      ...copyCounters(ctx),
      decisionTimer: Math.max(config.decisionDelay[ctx.phase], ctx.selected.pauseTicks),
      engageWait: 0,
      retreatTicks: 0,
      repositionTicks: 0,
    },
  };
}

/** True when the seeded reaction roll for the observed player attack says "block". */
function shouldReactWithBlock(ctx: EnemyContext, config: EnemyRulesConfig): boolean {
  const player = ctx.player;
  const history = ctx.history;
  if (player === undefined || history === undefined || ctx.tick === undefined || history.observed === null) return false;
  const attack = player.attack;
  if (attack === undefined || attack.id !== history.observed.id || attack.resolved) return false;
  if (player.mode !== 'windup' && player.mode !== 'active') return false;
  if (ctx.tick - history.observed.sinceTick < config.enemyReactionTicks) return false;
  // Only an attack that can actually reach the enemy is worth a block.
  if (ctx.distance > config.attacks[attack.kind].range) return false;
  const percent = blockReactionPercent(config, ctx.phase, repeatsFor(history, ctx.phase, attack.kind, config));
  // Seeded roll in 0..99 that depends only on (seed, attack id): no RNG state is consumed.
  return nextInt(mixSeed(ctx.seed ?? 0, attack.id), 100).value < percent;
}

/**
 * Preemptive block (anti-spam, history only). The reaction delay (`enemyReactionTicks`, 8) is longer than the
 * player quick Windup (6) plus the first Active Tick, so a reactive block never catches a spammed quick attack.
 * When the MOST RECENT committed player attack (within `PREEMPTIVE_BLOCK_RECENCY_TICKS`) is of a kind whose
 * repetition reached the threshold (ring and `repetitionThreshold`, or run totals and
 * `reflectionRepetitionThreshold` in The Reflection), the grounded player is within that attack's range plus
 * `config.preemptiveBlockMargin`, and the player is not in hit-stun, the enemy raises the same visible, bounded
 * Enemy_Block with the same percent formula. The roll is seeded from (seed, tick of that last commit), so it is
 * rolled once per player commit and is stable across Ticks. It reads no held key and no future input.
 */
function shouldPreemptBlock(ctx: EnemyContext, config: EnemyRulesConfig): boolean {
  const player = ctx.player;
  const history = ctx.history;
  if (player === undefined || history === undefined || ctx.tick === undefined) return false;
  // A player in Recovery, landing, or hit-stun is a punish opportunity (rule 4), not a reason to block.
  if (player.airborne || player.mode === 'hitstun' || player.mode === 'recovery' || player.mode === 'landing') {
    return false;
  }
  const last = history.recent[history.recent.length - 1];
  if (last === undefined || last.action === 'jump') return false;
  if (ctx.tick - last.tick > PREEMPTIVE_BLOCK_RECENCY_TICKS) return false;
  const repeats = repeatsFor(history, ctx.phase, last.action, config);
  if (repeats <= 0) return false;
  if (ctx.distance > config.attacks[last.action].range + config.preemptiveBlockMargin) return false;
  const percent = blockReactionPercent(config, ctx.phase, repeats);
  return nextInt(mixSeed(ctx.seed ?? 0, PREEMPT_SALT + last.tick), 100).value < percent;
}

/**
 * The fastest available attack that reaches the grounded player in recovery or landing, or null.
 * When the observed `modeTicks` (ticks left in the visible recovery or landing pose) is known, only an attack whose
 * first Active Tick (Windup + 1) falls inside that opening is accepted, so the punish really lands.
 */
function fastestPunish(ctx: EnemyContext, config: EnemyRulesConfig, player: ObservedPlayer): EnemyAttackId | null {
  let best: EnemyAttackId | null = null;
  let bestWindup = Number.POSITIVE_INFINITY;
  for (const id of availableAttackIds(ctx.phase)) {
    const eff = effectiveAttack(config, ctx.phase, id);
    if (eff.range < ctx.distance) continue;
    const band = config.verticalBands[eff.category];
    if (!verticalIntersects(config, player.y, band.min, band.max)) continue;
    const windup = windupOf(config, ctx.phase, id);
    if (player.modeTicks !== undefined && windup + 1 > player.modeTicks) continue;
    if (windup < bestWindup) {
      best = id;
      bestWindup = windup;
    }
  }
  return best;
}

/**
 * Decides the enemy action for one Tick. Pure and deterministic.
 * The caller applies the movement (`approach`, `retreat`, `moveUnits` units), starts the Windup (`windup`, with
 * `spec`) or the Enemy_Block (`block`), and then calls `updateEnemyCounters`.
 */
export function decide(ctx: EnemyContext, config: EnemyRulesConfig): EnemyDecision {
  const legallyIdle =
    (ctx.mode === 'idle' || ctx.mode === 'moving') &&
    !ctx.transitioning &&
    !ctx.revealing &&
    ctx.blockTicksLeft <= 0;
  if (!legallyIdle) {
    return { action: 'none', counters: copyCounters(ctx) };
  }

  // Enemy_Block after repeated hits (Req 23.17, 23.19): only when legally able and the cooldown has elapsed.
  if (ctx.enemyBlockPending && ctx.enemyBlockCooldown <= 0) {
    return { action: 'block', blockTicks: config.enemyBlockTicks, reason: 'pending', counters: copyCounters(ctx) };
  }

  // Reaction block (Req 23.28, 23.29): after the reaction delay, bounded by the same duration and cooldown.
  if (ctx.enemyBlockCooldown <= 0 && shouldReactWithBlock(ctx, config)) {
    return { action: 'block', blockTicks: config.enemyBlockTicks, reason: 'reaction', counters: copyCounters(ctx) };
  }

  // Preemptive block against repeated attacks (anti-spam), driven only by the committed history.
  if (ctx.enemyBlockCooldown <= 0 && shouldPreemptBlock(ctx, config)) {
    return { action: 'block', blockTicks: config.enemyBlockTicks, reason: 'preempt', counters: copyCounters(ctx) };
  }

  const d = ctx.distance;
  const player = ctx.player;
  const history = ctx.history;
  // The timer keeps counting across every movement Tick (Req 23.10).
  const timer = Math.max(0, ctx.decisionTimer - 1);
  const base = copyCounters(ctx);
  const late = ctx.phase === 'entity' || ctx.phase === 'reflection';

  // Corner pressure (Req 23.35): disengage for `maxRepositionTicks` Ticks, then resume.
  if (history !== undefined && !ctx.atEdge && history.cornerTicks >= config.cornerPressureTicks) {
    const over = history.cornerTicks - config.cornerPressureTicks;
    if (over < config.maxRepositionTicks && d <= effectiveAttack(config, ctx.phase, 'heavy').range) {
      const move = advanceMoveCarry(ctx.moveCarry, config);
      return {
        action: 'retreat',
        moveUnits: move.units,
        reason: 'corner',
        counters: { ...base, decisionTimer: timer, engageWait: 0, moveCarry: move.carry },
      };
    }
  }

  // Punish a player in Recovery or landing (Req 23.30). Skips the rest of the decision delay, never the Windup.
  // Batch 08-B.2: no distance gate (every attack range exceeds the minimum separation), and the attack must fit
  // inside the observed opening. When none fits, no scripted attack is committed during the opening (it would be
  // traded or interrupted): the enemy closes in or holds, the timer keeps counting, and it stays idle for the
  // player's next Windup so the reaction and preemptive blocks can answer it.
  if (player !== undefined && (player.mode === 'recovery' || player.mode === 'landing') && !player.airborne) {
    const id = fastestPunish(ctx, config, player);
    if (id !== null) return commitDecision(ctx, config, id, windupOf(config, ctx.phase, id), 'punish');
    if (player.modeTicks !== undefined) {
      if (d > effectiveAttack(config, ctx.phase, 'quick').range) {
        const move = advanceMoveCarry(ctx.moveCarry, config);
        return {
          action: 'approach',
          moveUnits: move.units,
          counters: {
            ...base,
            decisionTimer: timer,
            engageWait: 0,
            retreatTicks: 0,
            repositionTicks: 0,
            moveCarry: move.carry,
          },
          reason: 'punish',
        };
      }
      return { action: 'hold', reason: 'punish', counters: { ...base, decisionTimer: timer } };
    }
  }

  const jumpRepeated =
    history !== undefined &&
    ctx.tick !== undefined &&
    jumpRepetition(history, ctx.tick, config) >= config.jumpRepetitionThreshold;

  // Anti-jump timing for The Stranger and The Anomaly (Req 23.31): land the Active window on the landing recovery.
  if (jumpRepeated && !late && player !== undefined && player.airborne) {
    const quick = effectiveAttack(config, ctx.phase, 'quick');
    const windup = windupOf(config, ctx.phase, 'quick');
    const landsIn = airtimeOf(player, config);
    const overlaps = windup + 1 <= landsIn + config.landingRecoveryTicks - 1 && windup + quick.active >= landsIn;
    if (overlaps && d >= config.retreatBelow && d <= quick.range) {
      return commitDecision(ctx, config, 'quick', windup, 'antiJump');
    }
  }

  // Chosen attack id: script, then the passive-block and repeated-jump overrides.
  const available = availableAttackIds(ctx.phase);
  let id: EnemyAttackId = ctx.attackId ?? ctx.selected.kind;
  let reason: DecisionReason = 'script';
  if (history !== undefined && history.blockTicksRun >= config.passiveBlockTicks) {
    id = 'heavy';
    reason = 'passive';
  } else if (jumpRepeated && late) {
    id = 'high';
    reason = 'antiJump';
  }
  if (!available.includes(id)) id = ctx.selected.kind;

  const eff = effectiveAttack(config, ctx.phase, id);
  const range = eff.range;

  // Approach (Req 23.10).
  if (d > range) {
    const move = advanceMoveCarry(ctx.moveCarry, config);
    return {
      action: 'approach',
      moveUnits: move.units,
      counters: {
        ...base,
        decisionTimer: timer,
        engageWait: 0,
        retreatTicks: 0,
        repositionTicks: 0,
        moveCarry: move.carry,
      },
    };
  }

  const tooClose = d < config.retreatBelow;

  // Retreat, bounded (Req 23.11).
  if (tooClose && !ctx.atEdge && ctx.retreatTicks < config.maxRetreatTicks) {
    const move = advanceMoveCarry(ctx.moveCarry, config);
    return {
      action: 'retreat',
      moveUnits: move.units,
      counters: {
        ...base,
        decisionTimer: timer,
        engageWait: 0,
        repositionTicks: 0,
        retreatTicks: ctx.retreatTicks + 1,
        moveCarry: move.carry,
      },
    };
  }

  // Engage, or the bounded too-close fallback (edge reached or retreat bound used up).
  const engageWait = ctx.engageWait + 1;
  const repositionTicks = tooClose ? ctx.repositionTicks + 1 : 0;
  const retreatTicks = tooClose ? ctx.retreatTicks : 0;
  const commit =
    timer === 0 ||
    engageWait >= config.maxEngageWaitTicks ||
    (tooClose && repositionTicks >= config.maxRepositionTicks);

  if (commit) {
    // A scripted pattern Windup only applies to its own kind. An override uses the effective Windup.
    const windupTicks =
      id === ctx.selected.kind
        ? Math.max(ctx.selected.windupTicks, eff.windup, config.minWindupTicks)
        : Math.max(eff.windup, config.minWindupTicks);
    return commitDecision(ctx, config, id, windupTicks, reason);
  }

  return {
    action: tooClose ? 'reposition' : 'hold',
    counters: { ...base, decisionTimer: timer, engageWait, retreatTicks, repositionTicks },
  };
}

/**
 * Enemy_Block and hit-window bookkeeping, called once per Tick after `decide` and after the damage
 * step. Pure: returns new counters.
 *   - `blockStarted`: `blockTicksLeft` = `enemyBlockTicks`, pending cleared, hit window cleared.
 *   - While `blockTicksLeft` > 0 it counts down. When it reaches 0 the cooldown starts at
 *     `enemyBlockCooldownTicks`, the hit window is cleared, and pending is cleared (Req 23.19).
 *     The block is active (`blockTicksLeft` > 0 after the update) for exactly `enemyBlockTicks` updates.
 *   - Otherwise a running cooldown counts down by 1.
 *   - Hits taken outside a block are stamped with `tick`, stamps older than `blockWindowTicks` are
 *     dropped, and `enemyBlockPending` is true while at least `blockAfterHits` stamps remain, so the
 *     flag is also cleared when the window expires.
 */
export function updateEnemyCounters(
  counters: EnemyCounters,
  events: EnemyCounterEvents,
  config: Pick<
    EnemyRulesConfig,
    'blockAfterHits' | 'blockWindowTicks' | 'enemyBlockTicks' | 'enemyBlockCooldownTicks'
  >,
): EnemyCounters {
  const next = copyCounters(counters);

  if (events.blockStarted) {
    next.blockTicksLeft = config.enemyBlockTicks;
    next.enemyBlockPending = false;
    next.recentEnemyHits = [];
    return next;
  }

  if (next.blockTicksLeft > 0) {
    next.blockTicksLeft -= 1;
    if (next.blockTicksLeft === 0) {
      next.enemyBlockCooldown = config.enemyBlockCooldownTicks;
    }
    // Hits while blocking never build a new block trigger.
    next.recentEnemyHits = [];
    next.enemyBlockPending = false;
    return next;
  }

  if (next.enemyBlockCooldown > 0) {
    next.enemyBlockCooldown -= 1;
  }

  const stamps = [...next.recentEnemyHits];
  const hits = Math.max(0, Math.floor(events.hitsTaken));
  for (let i = 0; i < hits; i += 1) stamps.push(events.tick);
  next.recentEnemyHits = stamps.filter((s) => events.tick - s < config.blockWindowTicks);
  next.enemyBlockPending = next.recentEnemyHits.length >= config.blockAfterHits;
  return next;
}
