/**
 * UNKNOWN OPPONENT configuration and shared types.
 * Pure module: types, one frozen default config, `validateConfig`, `effectiveAttack`.
 * No React, DOM, randomness, clocks, or storage.
 *
 * Source of every default (design.md "Data Models > Unknown Opponent" and "Batch 08-A design",
 * requirements.md "Proposed Defaults For Review", Unknown_Opponent rows). All values are configurable.
 *   - tickRate 60                          row "Tick rate" [pending approval]
 *   - arenaWidth 600, moveSpeed 3          row "Arena width and move speed" [pending playtest]
 *   - damage (PLAYER) quick 4 / heavy 10   Batch 08-A.1 [provisional] (Batch 08-A 3 / 8, earlier 5 / 15). The legacy
 *                                          field name `damage` is kept and means PLAYER damage. Enemy damage lives in
 *                                          `attacks[id].damage` (quick 6, heavy 12, low 8, high 10).
 *   - chipPercent 20                       row "Chip percentage on heavy block" [pending playtest]. ENEMY attacker
 *                                          chip only (enemy heavy chip = floor(12 * 20 / 100) = 2).
 *   - playerChipPercent 10                 Batch 08-A.1 [provisional]. PLAYER attacker chip only, used when the enemy
 *                                          blocks a player attack: heavy floor(10 * 10 / 100) = 1, quick 0.
 *   - attacks (ENEMY), Batch 08-A [provisional]: damage / range / windup / active / recovery
 *       quick STANDARD 6 / 60 / 16 / 4 / 20,  heavy STANDARD 12 / 80 / 30 / 6 / 34,
 *       low   LOW      8 / 90 / 28 / 6 / 36,  high  HIGH     10 / 70 / 26 / 6 / 32
 *   - playerAttacks  quick windup 6 / active 4 / recovery 16, heavy windup 16 / active 6 / recovery 36
 *   - quickHitStunTicks 10, heavyHitStunTicks 18 (replace the single Batch 07 `hitStunTicks` 12),
 *     blockStunTicks 4, blockedRecoveryPenaltyTicks 10
 *   - counterWindowTicks 60 (Batch 08-A.1 [provisional], was 40), counterMultiplierTenths 15
 *     (counter damage = floor(damage * 15 / 10): quick 6, heavy 15)
 *   - attackDistribution (Batch 08-A.1 [provisional], percent standard / low / high per Enemy_Phase):
 *     stranger 100/0/0, anomaly 70/30/0, entity 50/35/15, reflection 40/35/25. LOW from The Anomaly, HIGH from
 *     The Entity. maxStandardStreak 4: at most four consecutive ordinary non-LOW enemy selections in a phase
 *     whose `low` share is above 0 (the fifth is forced LOW). See `selectAttack` in enemyScript.ts.
 *   - entityRangeMultiplier 1.3, entityWindupIncrease 12 (heavy only)
 *                                          row "Entity range multiplier / heavy Windup increase"
 *   - minSpacing 120, retreatBelow 40      rows `minSpacing` and `retreatBelow` [APPROVED]
 *   - enemyMoveSpeed 2 (LEGACY integer speed, no longer read by the engine since task 4.18) and
 *     enemyMoveSpeedTenths 25 (Batch 08-A speed, 2.5 units per Tick with an integer carry)
 *   - decisionDelay per phase: stranger 30, anomaly 22, entity 20, reflection 16 (Batch 08-A)
 *   - Vertical physics (integer sub-units, `physicsScale` 10 sub-units per arena unit):
 *     jumpVelocity 90 and gravity 5 sub-units (9 and 0.5 units), landingRecoveryTicks 6,
 *     fighterHeight 100, maxJumpHeight 90 (bound, arena units), derived analytic height
 *     floor(90^2 / (2 * 5)) / 10 = 81. Vertical bands: STANDARD 0-100, LOW 0-24, HIGH 130-200.
 *   - Adaptation: attackHistorySize 6, repetitionThreshold 4, reflectionRepetitionThreshold 3,
 *     enemyReactionTicks 8, jumpWindowTicks 300, jumpRepetitionThreshold 3, passiveBlockTicks 90,
 *     cornerPressureTicks 120, blockReaction base / step / max percent 20 / 20 / 80 (design-added)
 *   - transitionTicks { anomaly: 90, entity: 120 } keyed by the TARGET phase (Batch 08-A). The Entity to
 *     Reflection step is the Reveal_Event (`revealTicks` 180); see `transitionTicksFor`.
 *   - reflectionFloor 1                    row "Reflection floor" [pending approval]
 *   - revealTicks 180 (3 s at 60 Hz)       row "Imitation (reveal) duration" [APPROVED]
 *   - phaseThresholds [75, 40, 10]         row "Mandatory phase thresholds" [APPROVED]
 *   - minWindupTicks 12                    row "Minimum enemy Windup" [provisional]
 *   - maxRetreatTicks 45, maxEngageWaitTicks 60, maxRepositionTicks 45
 *                                          rows "Maximum consecutive retreat / in-range wait / repositioning"
 *   - blockAfterHits 2, blockWindowTicks 60, enemyBlockTicks 36, enemyBlockCooldownTicks 120
 *                                          rows "Enemy block trigger / duration / cooldown" [provisional]
 *   - health 100 for both Fighters         Req 21.2 (constant MAX_HEALTH, not tunable)
 *
 * Values NOT listed in the Proposed Defaults table (chosen here, [PROVISIONAL], pending playtest):
 *   - attack active frames: quick 4, heavy 6 (enemy and player)
 *   - fighterWidth 30, playerStartX 180, enemyStartX 420 (design lists no names for these).
 *     Batch 07 reconciliation: fighterWidth was 40 (an addition of task 4.1, never an approved value).
 *     It is the minimum CENTRE separation of the two Fighters (`clampPositions`), so it must stay below
 *     `retreatBelow` (40), otherwise the enemy centre distance could never drop under the retreat
 *     threshold and the retreat rule would be unreachable. `validateConfig` asserts
 *     `fighterWidth < retreatBelow`.
 *   - attack pattern timings in `patterns` (windups follow the attack table; pauses are provisional)
 *
 * DISTANCE CONVENTION (all modules): `distance = |a.x - b.x|`, CENTRE to CENTRE (design.md "Enemy rule
 * table": `d = |enemy.x - player.x|`). Attack ranges, `retreatBelow`, the engage band, and the
 * avoidability check all use this one measure. Fighter width is never subtracted.
 *
 * CONFIG DECISION (approved, design.md "Config conflict" and requirements.md Proposed Defaults):
 * `minSpacing` (arena room, Req 23.5, 120 units) and `retreatBelow` (enemy retreat threshold,
 * Req 23.11, 40 units) are SEPARATE parameters. 120 exceeds both attack ranges (60 and 80), so
 * using one value for both would leave the Engage band empty. `validateConfig` asserts
 * `arenaWidth >= heavyRange + minSpacing` and `retreatBelow < min(quickRange, heavyRange)`.
 *
 * AVOIDABILITY (Req 23.7, 23.16, Property 31): the enemy commits to an attack only when the
 * distance is at least `retreatBelow`. A player who retreats at `moveSpeed` from the first Windup
 * Tick is therefore at least `windup * moveSpeed + retreatBelow` away at the first damaging Tick.
 * `validateConfig` requires that value to be strictly greater than the effective range, for every
 * attack in every phase (including the Entity range multiplier and heavy Windup increase).
 */

import type { SessionState } from '../../shared/session';
import type { PlayerHistory } from './playerHistory';

// ---------------------------------------------------------------------------
// Types (names and shapes from design.md "Data Models > Unknown Opponent")
// ---------------------------------------------------------------------------

export type FighterMode =
  | 'idle'
  | 'moving'
  | 'blocking'
  | 'windup'
  | 'active'
  | 'recovery'
  | 'hitstun'
  /** Batch 08-A: landing recovery after a jump (timed, grounded, ignores input). */
  | 'landing';
export type AttackKind = 'quick' | 'heavy';
export type EnemyPhase = 'stranger' | 'anomaly' | 'entity' | 'reflection';

export const ATTACK_KINDS: readonly AttackKind[] = Object.freeze(['quick', 'heavy'] as AttackKind[]);
export const ENEMY_PHASES: readonly EnemyPhase[] = Object.freeze([
  'stranger',
  'anomaly',
  'entity',
  'reflection',
] as EnemyPhase[]);

/** Batch 08-A enemy attack ids. `quick` and `heavy` are STANDARD, `low` is LOW, `high` is HIGH. */
export type EnemyAttackId = AttackKind | 'low' | 'high';
/** Batch 08-A vertical attack category (Attack_Category). */
export type AttackCategory = 'standard' | 'low' | 'high';

export const ENEMY_ATTACK_IDS: readonly EnemyAttackId[] = Object.freeze([
  'quick',
  'heavy',
  'low',
  'high',
] as EnemyAttackId[]);
export const ATTACK_CATEGORIES: readonly AttackCategory[] = Object.freeze([
  'standard',
  'low',
  'high',
] as AttackCategory[]);

/** The category each enemy attack id must have. */
const CATEGORY_OF_ID: Readonly<Record<EnemyAttackId, AttackCategory>> = Object.freeze({
  quick: 'standard',
  heavy: 'standard',
  low: 'low',
  high: 'high',
});

/** Health of both Fighters at the start and the upper clamp (Req 21.2, 22.8). */
export const MAX_HEALTH = 100;

export interface Fighter {
  x: number;
  facing: 1 | -1;
  /** Integer 0..100. */
  health: number;
  mode: FighterMode;
  /** Ticks left in the current mode. */
  modeTicks: number;
  /** Batch 08-A: height above the ground in integer sub-units (`physicsScale` per arena unit), 0 when grounded. */
  y: number;
  /** Batch 08-A: vertical velocity in integer sub-units per Tick, 0 when grounded. */
  vy: number;
  /** Batch 08-A: true exactly while `y > 0`. */
  airborne: boolean;
  /** Batch 08-A: Ticks of landing recovery left, greater than 0 only in mode `landing`. */
  landingTicksLeft: number;
  attack?: AttackInstance;
}

/**
 * A committed attack instance (Batch 08-A, design.md "Attack model").
 * `spec`, when present, is resolved ONCE at commit time and never replaced, so a phase change or a config
 * read cannot alter an attack in flight. A missing `spec` (legacy literals) makes the damage module derive
 * one from the config. `counter` marks a player attack committed inside the Counter_Window.
 * `recoveryBonus` holds the Ticks added once to the upcoming Recovery when the attack was blocked.
 */
export interface AttackInstance {
  id: number;
  kind: AttackKind;
  resolved: boolean;
  spec?: AttackSpec;
  counter?: boolean;
  /** Batch 08-A.1: set with `counter` when the Counter_Window that was consumed came from a Dodge_Reward. */
  dodgeCounter?: boolean;
  recoveryBonus?: number;
}

/** A committed attack with every number resolved (design.md "Attack model", `AttackSpec`). */
export interface AttackSpec {
  category: AttackCategory;
  /** `quick` for the quick attack, `heavy` for heavy, low, and high (chip and stun rules of a heavy hit). */
  kind: AttackKind;
  damage: number;
  range: number;
  /** Vertical band in arena units (not sub-units). */
  bandMin: number;
  bandMax: number;
  windup: number;
  active: number;
  recovery: number;
  hitStun: number;
}

/** One scripted enemy attack (design.md "Enemy script"). */
export interface AttackPattern {
  kind: AttackKind;
  windupTicks: number;
  pauseTicks: number;
}

/** Vertical band of an attack category in arena units (open-interval overlap with `[y, y + fighterHeight]`). */
export interface VerticalBand {
  min: number;
  max: number;
}

/** Keys of `transitionTicks`: the Enemy_Phase the transition leads INTO (Reflection is the Reveal_Event). */
export type TransitionTarget = 'anomaly' | 'entity';

export interface EnemyAttackConfig {
  /** Batch 08-A: vertical category, must match the attack id (quick/heavy standard, low, high). */
  category: AttackCategory;
  /** Batch 08-A: enemy damage of this attack (the player damage is `UnknownOpponentConfig.damage`). */
  damage: number;
  range: number;
  windup: number;
  active: number;
  recovery: number;
}

/** Percent shares of the three attack categories of one Enemy_Phase (Batch 08-A.1). */
export interface AttackDistributionRow {
  standard: number;
  low: number;
  high: number;
}

export interface PlayerAttackConfig {
  windup: number;
  active: number;
  recovery: number;
}

export interface UnknownOpponentConfig {
  tickRate: number;
  arenaWidth: number;
  moveSpeed: number;
  /** PLAYER damage (legacy field name kept). Enemy damage is `attacks[id].damage`. */
  damage: { quick: number; heavy: number };
  /** ENEMY attacker chip percent of a blocked hit (Batch 08-A.1: the player attacker uses `playerChipPercent`). */
  chipPercent: number;
  /** Batch 08-A.1 [provisional]: PLAYER attacker chip percent of a blocked hit, integer 0..100 (default 10). */
  playerChipPercent: number;
  /** Enemy attack table (Batch 08-A: four ids, three vertical categories). */
  attacks: Record<EnemyAttackId, EnemyAttackConfig>;
  playerAttacks: Record<AttackKind, PlayerAttackConfig>;
  /** Hit-stun of an unblocked hit by attack kind (Batch 08-A, replaces the single `hitStunTicks`). */
  quickHitStunTicks: number;
  heavyHitStunTicks: number;
  /** Stun of a blocked hit that deals chip damage. */
  blockStunTicks: number;
  /** Ticks added once to the Recovery of a player attack blocked by the enemy. */
  blockedRecoveryPenaltyTicks: number;
  counterWindowTicks: number;
  /** Counter damage = floor(damage * counterMultiplierTenths / 10). */
  counterMultiplierTenths: number;
  /**
   * Batch 08-A.1 [provisional]: share (percent, integers summing to 100) of each attack category among the
   * ORDINARY enemy selections of a phase. `high` is 0 for The Stranger and The Anomaly, `low` is 0 for The Stranger.
   */
  attackDistribution: Record<EnemyPhase, AttackDistributionRow>;
  /** Batch 08-A.1 [provisional]: after this many consecutive non-LOW ordinary selections the next one is LOW. */
  maxStandardStreak: number;
  /** Integer sub-units per arena unit for vertical physics. */
  physicsScale: number;
  /** Take-off velocity in sub-units per Tick (90 = 9 units). */
  jumpVelocity: number;
  /** Gravity in sub-units per Tick squared (5 = 0.5 units). */
  gravity: number;
  /** Upper bound (arena units) for the jump height derived from `jumpVelocity` and `gravity`. */
  maxJumpHeight: number;
  landingRecoveryTicks: number;
  /** Standing height in arena units. */
  fighterHeight: number;
  verticalBands: Record<AttackCategory, VerticalBand>;
  /** Enemy approach speed in tenths of a unit per Tick (25 = 2.5), applied with an integer carry. */
  enemyMoveSpeedTenths: number;
  enemyReactionTicks: number;
  attackHistorySize: number;
  repetitionThreshold: number;
  reflectionRepetitionThreshold: number;
  jumpWindowTicks: number;
  jumpRepetitionThreshold: number;
  passiveBlockTicks: number;
  cornerPressureTicks: number;
  /**
   * Extra centre distance beyond the player attack range at which the enemy still raises a preemptive
   * Enemy_Block against a repeated attack kind (anti-spam). Non-negative integer.
   */
  preemptiveBlockMargin: number;
  blockReactionBasePercent: number;
  blockReactionStepPercent: number;
  blockReactionMaxPercent: number;
  entityRangeMultiplier: number;
  entityWindupIncrease: number;
  minWindupTicks: number;
  /** Arena room only (Req 23.5). Approved separate parameter. */
  minSpacing: number;
  /** Retreat threshold (Req 23.11). Approved separate parameter, below the shortest attack range. */
  retreatBelow: number;
  /** LEGACY integer speed. The engine no longer reads it (task 4.18 uses `enemyMoveSpeedTenths` with a carry). */
  enemyMoveSpeed: number;
  decisionDelay: Record<EnemyPhase, number>;
  reflectionFloor: number;
  revealTicks: number;
  /** Ticks of the transition INTO the key phase (Batch 08-A). Use `transitionTicksFor`. */
  transitionTicks: Record<TransitionTarget, number>;
  /** Batch 07, all provisional (Req 23.10 to 23.19). */
  maxRetreatTicks: number;
  maxEngageWaitTicks: number;
  maxRepositionTicks: number;
  blockAfterHits: number;
  blockWindowTicks: number;
  enemyBlockTicks: number;
  enemyBlockCooldownTicks: number;
  patterns: Record<EnemyPhase, AttackPattern[]>;
  // Additions not named in design.md (documented in the header comment, provisional):
  /** Highest enemy health of the Anomaly, Entity, and Reflection phases (75, 40, 10), strictly decreasing. */
  phaseThresholds: readonly [number, number, number];
  fighterWidth: number;
  playerStartX: number;
  enemyStartX: number;
}

/** A damage outcome reported to the renderer (design.md `lastHitEvents`). */
export interface HitEvent {
  target: 'player' | 'enemy';
  kind: AttackKind;
  blocked: boolean;
}

export type EnemyAction = 'approach' | 'engage' | 'retreat' | 'attack' | 'none';

export interface UnknownOpponentState {
  session: SessionState;
  rngSeed: number;
  tick: number;
  player: Fighter;
  enemy: Fighter;
  enemyPhase: EnemyPhase;
  /** Monotonic, each phase at most once. */
  phasesEntered: EnemyPhase[];
  transition: { remaining: number } | null;
  reveal: { started: boolean; remaining: number; complete: boolean };
  nextAttackId: number;
  scriptCursor: { patternIndex: number; pause: number };
  /** Batch 08-A.1: per-run counter of ORDINARY (reason `script`) enemy commits, input of the seeded attack roll. */
  selectionIndex: number;
  /** Batch 08-A.1: consecutive ordinary non-LOW enemy selections in the current phase (reset on LOW and phase change). */
  standardStreak: number;
  /** Counts down across Approach, Engage, and Retreat ticks, reloaded only when an attack is committed. */
  decisionTimer: number;
  /** Last rule-table result, for the renderer. */
  enemyAction: EnemyAction;
  // Batch 07: attack edge detection (previous held values of J and K).
  prevQuick: boolean;
  prevHeavy: boolean;
  /** Batch 08-A: previous held value of W, for the jump press edge. */
  prevJump: boolean;
  // Batch 07: bounded counters of the enemy movement phases.
  retreatTicks: number;
  engageWait: number;
  repositionTicks: number;
  // Batch 07: Enemy_Block. `recentEnemyHits` holds the tick stamps of the latest enemy hits.
  recentEnemyHits: number[];
  enemyBlockPending: boolean;
  /** Ticks left before a new Enemy_Block may start. */
  enemyBlockCooldown: number;
  /** Ticks left in the current Enemy_Block, 0 when not blocking (the visible pose is enemy mode 'blocking'). */
  blockTicksLeft: number;
  /** The pattern already selected for the enemy's next attack (its range drives the approach band). */
  selected: AttackPattern;
  label: 'UNKNOWN' | 'YOU';
  score: number;
  lastHitEvents: HitEvent[];
  /** Batch 08-A: bounded record of committed player actions (reset by `init`, so by a retry). */
  history: PlayerHistory;
  /** Batch 08-A: enemy movement carry in tenths of a unit (0 to 9). */
  enemyMoveCarry: number;
  /** Batch 08-A: Ticks left in the Counter_Window, 0 when closed. */
  counterTicksLeft: number;
  /** Batch 08-A.1: what opened the open Counter_Window (`null` while it is closed). */
  counterSource: CounterSource | null;
  /** Batch 08-A.1: a registered Dodge_Reward waiting for the player to be grounded and actionable. */
  pendingDodgeReward: boolean;
  /** Batch 08-A.1: LOW dodge candidate of the enemy attack instance in its active window (`null` when none). */
  lowDodge: { attackId: number; candidate: boolean } | null;
  /** Batch 08-A.1: id of the last enemy attack instance that registered a Dodge_Reward (0 when none), once per instance. */
  lastDodgedAttackId: number;
  /** Batch 08-A: small pure counters for benchmarks and presentation. */
  stats: CombatStats;
}

/** Batch 08-A.1: what opened a Counter_Window. */
export type CounterSource = 'block' | 'dodge';

/** Combat counters kept in the engine state (Batch 08-A, task 4.18). All are monotonic within a run. */
export interface CombatStats {
  /** Enemy attack instances the player absorbed with a block. */
  successfulBlocks: number;
  /** Player counter attacks that landed unblocked with the counter bonus. */
  counterHits: number;
  /** Enemy attack instances that ended their active window unresolved while the player was airborne and in range. */
  dodges: number;
  /** Batch 08-A.1: LOW enemy attack instances that registered a Dodge_Reward (at most once per instance). */
  lowDodges: number;
  /** Batch 08-A.1: unblocked counter hits that came from a Counter_Window opened by a Dodge_Reward. */
  dodgeCounters: number;
  /** Damage the player received while in `recovery` or `landing`. */
  damageTakenInRecovery: number;
  /** Ticks simulated while combat was running (not frozen by a transition or the reveal). */
  elapsedCombatTicks: number;
}

/** Held-key snapshot built by the view for every tick (A, D, J, K, L). */
export interface HeldKeys {
  left: boolean;
  right: boolean;
  /** W (Batch 08-A). */
  jump: boolean;
  quick: boolean;
  heavy: boolean;
  block: boolean;
}

export type UnknownOpponentInput = { kind: 'start' } | { kind: 'tick'; keys: HeldKeys };

// ---------------------------------------------------------------------------
// Default config
// ---------------------------------------------------------------------------

function freezePatterns(list: AttackPattern[]): AttackPattern[] {
  return Object.freeze(list.map((p) => Object.freeze({ ...p }))) as unknown as AttackPattern[];
}

export const DEFAULT_UNKNOWN_OPPONENT_CONFIG: Readonly<UnknownOpponentConfig> = Object.freeze({
  tickRate: 60,
  arenaWidth: 600,
  moveSpeed: 3,
  damage: Object.freeze({ quick: 4, heavy: 10 }),
  chipPercent: 20,
  playerChipPercent: 10,
  attacks: Object.freeze({
    quick: Object.freeze({ category: 'standard', damage: 6, range: 60, windup: 16, active: 4, recovery: 20 }),
    heavy: Object.freeze({ category: 'standard', damage: 12, range: 80, windup: 30, active: 6, recovery: 34 }),
    low: Object.freeze({ category: 'low', damage: 8, range: 90, windup: 28, active: 6, recovery: 36 }),
    high: Object.freeze({ category: 'high', damage: 10, range: 70, windup: 26, active: 6, recovery: 32 }),
  }),
  playerAttacks: Object.freeze({
    quick: Object.freeze({ windup: 6, active: 4, recovery: 16 }),
    heavy: Object.freeze({ windup: 16, active: 6, recovery: 36 }),
  }),
  quickHitStunTicks: 10,
  heavyHitStunTicks: 18,
  blockStunTicks: 4,
  blockedRecoveryPenaltyTicks: 10,
  counterWindowTicks: 60,
  counterMultiplierTenths: 15,
  attackDistribution: Object.freeze({
    stranger: Object.freeze({ standard: 100, low: 0, high: 0 }),
    anomaly: Object.freeze({ standard: 70, low: 30, high: 0 }),
    entity: Object.freeze({ standard: 50, low: 35, high: 15 }),
    reflection: Object.freeze({ standard: 40, low: 35, high: 25 }),
  }),
  maxStandardStreak: 4,
  physicsScale: 10,
  jumpVelocity: 90,
  gravity: 5,
  maxJumpHeight: 90,
  landingRecoveryTicks: 6,
  fighterHeight: 100,
  verticalBands: Object.freeze({
    standard: Object.freeze({ min: 0, max: 100 }),
    low: Object.freeze({ min: 0, max: 24 }),
    high: Object.freeze({ min: 130, max: 200 }),
  }),
  enemyMoveSpeedTenths: 25,
  enemyReactionTicks: 4,
  attackHistorySize: 6,
  repetitionThreshold: 3,
  reflectionRepetitionThreshold: 3,
  jumpWindowTicks: 300,
  jumpRepetitionThreshold: 3,
  passiveBlockTicks: 90,
  cornerPressureTicks: 120,
  preemptiveBlockMargin: 20,
  blockReactionBasePercent: 20,
  blockReactionStepPercent: 20,
  blockReactionMaxPercent: 80,
  entityRangeMultiplier: 1.3,
  entityWindupIncrease: 12,
  minWindupTicks: 12,
  minSpacing: 120,
  retreatBelow: 40,
  enemyMoveSpeed: 2,
  decisionDelay: Object.freeze({ stranger: 30, anomaly: 22, entity: 20, reflection: 16 }),
  reflectionFloor: 1,
  revealTicks: 180,
  transitionTicks: Object.freeze({ anomaly: 90, entity: 120 }),
  maxRetreatTicks: 45,
  maxEngageWaitTicks: 60,
  maxRepositionTicks: 45,
  blockAfterHits: 2,
  blockWindowTicks: 60,
  enemyBlockTicks: 36,
  enemyBlockCooldownTicks: 45,
  patterns: Object.freeze({
    // Basic, predictable, clear telegraphs (Req 24.2).
    // Pattern Windups follow the Batch 08-A attack table (quick 16, heavy 30, Entity heavy 30 + 12).
    stranger: freezePatterns([
      { kind: 'quick', windupTicks: 16, pauseTicks: 40 },
      { kind: 'quick', windupTicks: 16, pauseTicks: 40 },
      { kind: 'heavy', windupTicks: 30, pauseTicks: 50 },
    ]),
    // Changed order, shorter pauses (Req 24.3).
    anomaly: freezePatterns([
      { kind: 'heavy', windupTicks: 30, pauseTicks: 30 },
      { kind: 'quick', windupTicks: 16, pauseTicks: 20 },
      { kind: 'quick', windupTicks: 16, pauseTicks: 30 },
      { kind: 'heavy', windupTicks: 30, pauseTicks: 40 },
    ]),
    // Heavy Windup increased by entityWindupIncrease (Req 24.4).
    entity: freezePatterns([
      { kind: 'heavy', windupTicks: 42, pauseTicks: 40 },
      { kind: 'quick', windupTicks: 16, pauseTicks: 25 },
      { kind: 'heavy', windupTicks: 42, pauseTicks: 50 },
    ]),
    // Used after the Reveal_Event (Req 25.3).
    reflection: freezePatterns([
      { kind: 'quick', windupTicks: 16, pauseTicks: 30 },
      { kind: 'heavy', windupTicks: 30, pauseTicks: 35 },
      { kind: 'quick', windupTicks: 16, pauseTicks: 20 },
    ]),
  }),
  phaseThresholds: Object.freeze([75, 40, 10]) as unknown as readonly [number, number, number],
  fighterWidth: 30,
  playerStartX: 180,
  enemyStartX: 420,
}) as Readonly<UnknownOpponentConfig>;

// ---------------------------------------------------------------------------
// Derived values
// ---------------------------------------------------------------------------

/**
 * Effective enemy attack numbers for a phase (Req 24.4). Only the Entity changes them: range is
 * multiplied by `entityRangeMultiplier` (rounded to an integer unit) and the heavy Windup grows
 * by `entityWindupIncrease`.
 */
export function effectiveAttack(
  config: Pick<UnknownOpponentConfig, 'attacks' | 'entityRangeMultiplier' | 'entityWindupIncrease'>,
  phase: EnemyPhase,
  kind: EnemyAttackId,
): EnemyAttackConfig {
  const base = config.attacks[kind];
  if (phase !== 'entity') return { ...base };
  return {
    category: base.category,
    damage: base.damage,
    range: Math.round(base.range * config.entityRangeMultiplier),
    // Only the standard heavy attack gets the Windup bonus (LOW and HIGH keep their own Windup).
    windup: kind === 'heavy' ? base.windup + config.entityWindupIncrease : base.windup,
    active: base.active,
    recovery: base.recovery,
  };
}

/** ENEMY chip damage of a blocked hit of `damage`: floor(damage * chipPercent / 100) (Req 22.4). */
export function chipOf(config: Pick<UnknownOpponentConfig, 'chipPercent'>, damage: number): number {
  return Math.floor((damage * config.chipPercent) / 100);
}

/** PLAYER chip damage of a blocked hit of `damage`: floor(damage * playerChipPercent / 100) (Batch 08-A.1). */
export function playerChipOf(config: Pick<UnknownOpponentConfig, 'playerChipPercent'>, damage: number): number {
  return Math.floor((damage * config.playerChipPercent) / 100);
}

/** Chip damage of a blocked PLAYER heavy hit: floor(heavy * playerChipPercent / 100) (1 with the defaults). */
export function chipDamage(config: Pick<UnknownOpponentConfig, 'damage' | 'playerChipPercent'>): number {
  return playerChipOf(config, config.damage.heavy);
}

/** Counter damage: floor(damage * counterMultiplierTenths / 10) (quick 6, heavy 15 with the defaults). */
export function counterDamage(config: Pick<UnknownOpponentConfig, 'counterMultiplierTenths'>, damage: number): number {
  return Math.floor((damage * config.counterMultiplierTenths) / 10);
}

/** Analytic maximum jump height in arena units: floor(v^2 / (2 * g)) / physicsScale (81 by default). */
export function maxJumpHeightOf(config: Pick<UnknownOpponentConfig, 'jumpVelocity' | 'gravity' | 'physicsScale'>): number {
  return Math.floor((config.jumpVelocity * config.jumpVelocity) / (2 * config.gravity)) / config.physicsScale;
}

/**
 * Runs the integer jump `y += vy; vy -= gravity` from take-off until `y <= 0`, as in design.md
 * "Fighter state, jump, and input". Returns the apex in sub-units and the airborne Tick count.
 * With the defaults the discrete apex is 855 sub-units (85.5 units), slightly above the analytic 81.
 */
export function simulateJump(
  config: Pick<UnknownOpponentConfig, 'jumpVelocity' | 'gravity'>,
): { apexSubUnits: number; ticks: number } {
  let y = 0;
  let vy = config.jumpVelocity;
  let apex = 0;
  let ticks = 0;
  // `gravity` is a positive integer in validated configs, so the loop ends; the cap guards raw input.
  while (ticks < 100000) {
    y += vy;
    vy -= config.gravity;
    ticks += 1;
    if (y > apex) apex = y;
    if (y <= 0) break;
  }
  return { apexSubUnits: apex, ticks };
}

/**
 * Transition length into `target`: 90 for The Anomaly, 120 for The Entity. The step into The Reflection IS the
 * Reveal_Event (`revealTicks`, 180), there is no separate transition before it (task 4.18). The Stranger is never
 * a target (the run starts in it); the Entity length is returned only so the value is never 0.
 */
export function transitionTicksFor(
  config: Pick<UnknownOpponentConfig, 'transitionTicks' | 'revealTicks'>,
  target: EnemyPhase,
): number {
  if (target === 'reflection') return config.revealTicks;
  if (target === 'stranger') return config.transitionTicks.entity;
  return config.transitionTicks[target];
}

/** Hit-stun of an unblocked hit by attack kind. */
export function hitStunTicksOf(
  config: Pick<UnknownOpponentConfig, 'quickHitStunTicks' | 'heavyHitStunTicks'>,
  kind: AttackKind,
): number {
  return kind === 'quick' ? config.quickHitStunTicks : config.heavyHitStunTicks;
}

/** A committed enemy attack with every number resolved (design.md "Attack model", `AttackSpec`). */
export interface EnemyAttackSpec extends AttackSpec {
  id: EnemyAttackId;
}

/**
 * Resolves a PLAYER attack: category STANDARD with the standard band, player damage (`damage`), player
 * timings (`playerAttacks`), and the range of the matching attack-table entry (Entity modifiers are enemy-only).
 */
export function playerAttackSpec(
  config: Pick<
    UnknownOpponentConfig,
    'attacks' | 'damage' | 'playerAttacks' | 'verticalBands' | 'quickHitStunTicks' | 'heavyHitStunTicks'
  >,
  kind: AttackKind,
): AttackSpec {
  const band = config.verticalBands.standard;
  const t = config.playerAttacks[kind];
  return {
    category: 'standard',
    kind,
    damage: config.damage[kind],
    range: config.attacks[kind].range,
    bandMin: band.min,
    bandMax: band.max,
    windup: t.windup,
    active: t.active,
    recovery: t.recovery,
    hitStun: hitStunTicksOf(config, kind),
  };
}

type SpecConfig = Pick<
  UnknownOpponentConfig,
  | 'attacks'
  | 'entityRangeMultiplier'
  | 'entityWindupIncrease'
  | 'verticalBands'
  | 'quickHitStunTicks'
  | 'heavyHitStunTicks'
>;

/** Resolves an enemy attack for a phase (Entity modifiers, vertical band, hit-stun). */
export function enemyAttackSpec(config: SpecConfig, phase: EnemyPhase, id: EnemyAttackId): EnemyAttackSpec {
  const eff = effectiveAttack(config, phase, id);
  const band = config.verticalBands[eff.category];
  const kind: AttackKind = id === 'quick' ? 'quick' : 'heavy';
  return {
    id,
    category: eff.category,
    kind,
    damage: eff.damage,
    range: eff.range,
    bandMin: band.min,
    bandMax: band.max,
    windup: eff.windup,
    active: eff.active,
    recovery: eff.recovery,
    hitStun: hitStunTicksOf(config, kind),
  };
}

/** Enemy attack ids of one vertical category (`standard` gives `quick` and `heavy`). */
export function attackIdsOfCategory(
  config: Pick<UnknownOpponentConfig, 'attacks'>,
  category: AttackCategory,
): EnemyAttackId[] {
  return ENEMY_ATTACK_IDS.filter((id) => config.attacks[id].category === category);
}

/**
 * Guaranteed distance at the first damaging Tick for a player who retreats at `moveSpeed` from the
 * first Windup Tick, given the enemy only commits at distance >= `retreatBelow`.
 */
export function guaranteedRetreatDistance(
  config: Pick<UnknownOpponentConfig, 'moveSpeed' | 'retreatBelow'>,
  windupTicks: number,
): number {
  return windupTicks * config.moveSpeed + config.retreatBelow;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function fail(message: string): never {
  throw new RangeError(`Invalid Unknown Opponent config: ${message}`);
}

function requireObject(name: string, value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object') fail(`${name} must be an object.`);
  return value as Record<string, unknown>;
}

function requirePositiveInt(name: string, value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    fail(`${name} must be an integer, received ${String(value)}.`);
  }
  if (value < 1) fail(`${name} must be a positive integer, received ${value}.`);
  return value;
}

function requireNonNegativeInt(name: string, value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    fail(`${name} must be an integer, received ${String(value)}.`);
  }
  if (value < 0) fail(`${name} must be a non-negative integer, received ${value}.`);
  return value;
}

function validateAttack(name: string, id: EnemyAttackId, value: unknown): EnemyAttackConfig {
  const raw = requireObject(name, value);
  if (raw.category !== CATEGORY_OF_ID[id]) {
    fail(`${name}.category must be '${CATEGORY_OF_ID[id]}', received ${String(raw.category)}.`);
  }
  return Object.freeze({
    category: CATEGORY_OF_ID[id],
    damage: requirePositiveInt(`${name}.damage`, raw.damage),
    range: requirePositiveInt(`${name}.range`, raw.range),
    windup: requirePositiveInt(`${name}.windup`, raw.windup),
    active: requirePositiveInt(`${name}.active`, raw.active),
    recovery: requirePositiveInt(`${name}.recovery`, raw.recovery),
  });
}

function validatePlayerAttack(name: string, value: unknown): PlayerAttackConfig {
  const raw = requireObject(name, value);
  return Object.freeze({
    windup: requirePositiveInt(`${name}.windup`, raw.windup),
    active: requirePositiveInt(`${name}.active`, raw.active),
    recovery: requirePositiveInt(`${name}.recovery`, raw.recovery),
  });
}

function validatePatterns(
  raw: Record<string, unknown>,
  config: Pick<UnknownOpponentConfig, 'attacks' | 'entityRangeMultiplier' | 'entityWindupIncrease' | 'moveSpeed' | 'retreatBelow' | 'minWindupTicks'>,
): Record<EnemyPhase, AttackPattern[]> {
  const out = {} as Record<EnemyPhase, AttackPattern[]>;
  for (const phase of ENEMY_PHASES) {
    const list = raw[phase];
    if (!Array.isArray(list) || list.length === 0) {
      fail(`patterns.${phase} must be a non-empty list.`);
    }
    out[phase] = freezePatterns(
      (list as unknown[]).map((entry, i) => {
        const name = `patterns.${phase}[${i}]`;
        const p = requireObject(name, entry);
        if (p.kind !== 'quick' && p.kind !== 'heavy') fail(`${name}.kind must be 'quick' or 'heavy'.`);
        const kind = p.kind as AttackKind;
        const windupTicks = requirePositiveInt(`${name}.windupTicks`, p.windupTicks);
        const pauseTicks = requireNonNegativeInt(`${name}.pauseTicks`, p.pauseTicks);
        if (windupTicks < config.minWindupTicks) {
          fail(`${name}.windupTicks (${windupTicks}) must be at least minWindupTicks (${config.minWindupTicks}).`);
        }
        const range = effectiveAttack(config, phase, kind).range;
        const reach = guaranteedRetreatDistance(config, windupTicks);
        if (reach <= range) {
          fail(
            `${name} is not avoidable: windupTicks * moveSpeed + retreatBelow (${reach}) must exceed the range (${range}).`,
          );
        }
        return { kind, windupTicks, pauseTicks };
      }),
    );
  }
  return out;
}

/**
 * Validates a config and returns a frozen copy (including frozen nested objects and arrays).
 * Throws a RangeError with an English message on the first violation.
 */
export function validateConfig(config: UnknownOpponentConfig): Readonly<UnknownOpponentConfig> {
  if (config === null || typeof config !== 'object') fail('config must be an object.');

  const tickRate = requirePositiveInt('tickRate', config.tickRate);
  const arenaWidth = requirePositiveInt('arenaWidth', config.arenaWidth);
  const moveSpeed = requirePositiveInt('moveSpeed', config.moveSpeed);
  const enemyMoveSpeed = requirePositiveInt('enemyMoveSpeed', config.enemyMoveSpeed);

  // Player damage (Batch 08-A.1: 4 and 10 by default, not pinned to fixed values).
  const damageRaw = requireObject('damage', config.damage);
  const damage = Object.freeze({
    quick: requirePositiveInt('damage.quick', damageRaw.quick),
    heavy: requirePositiveInt('damage.heavy', damageRaw.heavy),
  });

  const chipPercent = requirePositiveInt('chipPercent', config.chipPercent);
  if (chipPercent > 99) fail(`chipPercent must be at most 99, received ${chipPercent}.`);
  // Batch 08-A.1: the PLAYER attacker chip has its own percent, an integer 0..100.
  const playerChipPercent = requireNonNegativeInt('playerChipPercent', config.playerChipPercent);
  if (playerChipPercent > 100) fail(`playerChipPercent must be at most 100, received ${playerChipPercent}.`);
  // Heavy chip minimum (Req 22.4): a blocked player heavy attack must still deal at least 1 damage.
  const heavyChip = playerChipOf({ playerChipPercent }, damage.heavy);
  if (heavyChip < 1) {
    fail(`floor(damage.heavy * playerChipPercent / 100) must be at least 1, received ${heavyChip}.`);
  }

  const attacksRaw = requireObject('attacks', config.attacks);
  const attacks = Object.freeze({
    quick: validateAttack('attacks.quick', 'quick', attacksRaw.quick),
    heavy: validateAttack('attacks.heavy', 'heavy', attacksRaw.heavy),
    low: validateAttack('attacks.low', 'low', attacksRaw.low),
    high: validateAttack('attacks.high', 'high', attacksRaw.high),
  });
  const playerRaw = requireObject('playerAttacks', config.playerAttacks);
  const playerAttacks = Object.freeze({
    quick: validatePlayerAttack('playerAttacks.quick', playerRaw.quick),
    heavy: validatePlayerAttack('playerAttacks.heavy', playerRaw.heavy),
  });

  // Stun, counter, and blocked-recovery values (Req 22.5, 22.23, 22.24, 22.26 to 22.29).
  const quickHitStunTicks = requirePositiveInt('quickHitStunTicks', config.quickHitStunTicks);
  const heavyHitStunTicks = requirePositiveInt('heavyHitStunTicks', config.heavyHitStunTicks);
  const blockStunTicks = requirePositiveInt('blockStunTicks', config.blockStunTicks);
  const blockedRecoveryPenaltyTicks = requireNonNegativeInt(
    'blockedRecoveryPenaltyTicks',
    config.blockedRecoveryPenaltyTicks,
  );
  const counterWindowTicks = requirePositiveInt('counterWindowTicks', config.counterWindowTicks);
  const counterMultiplierTenths = requirePositiveInt('counterMultiplierTenths', config.counterMultiplierTenths);
  if (counterMultiplierTenths < 10) {
    fail(`counterMultiplierTenths must be at least 10 (a bonus, not a penalty), received ${counterMultiplierTenths}.`);
  }
  // Batch 08-A.1 attack distribution: integer percent rows summing to 100, LOW from The Anomaly, HIGH from The Entity.
  const distributionRaw = requireObject('attackDistribution', config.attackDistribution);
  const distributionRows = {} as Record<EnemyPhase, AttackDistributionRow>;
  for (const phase of ENEMY_PHASES) {
    const name = `attackDistribution.${phase}`;
    const row = requireObject(name, distributionRaw[phase]);
    const standard = requireNonNegativeInt(`${name}.standard`, row.standard);
    const low = requireNonNegativeInt(`${name}.low`, row.low);
    const high = requireNonNegativeInt(`${name}.high`, row.high);
    if (standard + low + high !== 100) {
      fail(`${name} must sum to 100, received ${standard + low + high}.`);
    }
    if (phase === 'stranger' && low !== 0) fail(`${name}.low must be 0 (LOW starts in The Anomaly), received ${low}.`);
    if ((phase === 'stranger' || phase === 'anomaly') && high !== 0) {
      fail(`${name}.high must be 0 (HIGH starts in The Entity), received ${high}.`);
    }
    distributionRows[phase] = Object.freeze({ standard, low, high });
  }
  const attackDistribution = Object.freeze(distributionRows) as Record<EnemyPhase, AttackDistributionRow>;
  const maxStandardStreak = requirePositiveInt('maxStandardStreak', config.maxStandardStreak);

  // No stunlock (Req 22.24): a hit-stun is shorter than the attacker's active plus Recovery Ticks.
  for (const [label, stun, specs] of [
    ['quick', quickHitStunTicks, [playerAttacks.quick, attacks.quick]],
    ['heavy', heavyHitStunTicks, [playerAttacks.heavy, attacks.heavy]],
  ] as const) {
    for (const spec of specs) {
      if (stun >= spec.active + spec.recovery) {
        fail(
          `${label}HitStunTicks (${stun}) must be smaller than the attacker's active plus recovery Ticks (${spec.active + spec.recovery}).`,
        );
      }
    }
  }
  if (blockStunTicks >= quickHitStunTicks) {
    fail(`blockStunTicks (${blockStunTicks}) must be smaller than quickHitStunTicks (${quickHitStunTicks}).`);
  }

  // Vertical physics (Req 21.19, 21.20), integer sub-units.
  const physicsScale = requirePositiveInt('physicsScale', config.physicsScale);
  const jumpVelocity = requirePositiveInt('jumpVelocity', config.jumpVelocity);
  const gravity = requirePositiveInt('gravity', config.gravity);
  const maxJumpHeight = requirePositiveInt('maxJumpHeight', config.maxJumpHeight);
  const landingRecoveryTicks = requirePositiveInt('landingRecoveryTicks', config.landingRecoveryTicks);
  const fighterHeight = requirePositiveInt('fighterHeight', config.fighterHeight);
  const jumpHeight = maxJumpHeightOf({ jumpVelocity, gravity, physicsScale });
  if (jumpHeight > maxJumpHeight) {
    fail(`jump height (${jumpHeight}) must be at most maxJumpHeight (${maxJumpHeight}).`);
  }
  const jump = simulateJump({ jumpVelocity, gravity });
  if (jump.apexSubUnits > maxJumpHeight * physicsScale) {
    fail(
      `the integer jump apex (${jump.apexSubUnits / physicsScale}) must be at most maxJumpHeight (${maxJumpHeight}).`,
    );
  }
  const maxAirTicks = Math.floor((2 * jumpVelocity) / gravity) + 1;
  if (jump.ticks > maxAirTicks) {
    fail(`the integer jump must land within ${maxAirTicks} Ticks, it takes ${jump.ticks}.`);
  }

  // Vertical bands (Req 23.21, 23.22).
  const bandsRaw = requireObject('verticalBands', config.verticalBands);
  const bandOf = (category: AttackCategory): VerticalBand => {
    const raw = requireObject(`verticalBands.${category}`, bandsRaw[category]);
    const min = requireNonNegativeInt(`verticalBands.${category}.min`, raw.min);
    const max = requireNonNegativeInt(`verticalBands.${category}.max`, raw.max);
    if (min >= max) fail(`verticalBands.${category}.min (${min}) must be smaller than max (${max}).`);
    return Object.freeze({ min, max });
  };
  const verticalBands = Object.freeze({
    standard: bandOf('standard'),
    low: bandOf('low'),
    high: bandOf('high'),
  });
  if (verticalBands.standard.min !== 0 || verticalBands.standard.max !== fighterHeight) {
    fail(`verticalBands.standard must be 0 to fighterHeight (${fighterHeight}).`);
  }
  if (verticalBands.low.max >= verticalBands.standard.max) {
    fail('verticalBands.low.max must be below the standard band maximum.');
  }
  if (verticalBands.high.min <= verticalBands.low.max) {
    fail('verticalBands.high.min must be above verticalBands.low.max.');
  }
  if (verticalBands.high.min - fighterHeight <= 0) {
    fail('verticalBands.high.min must be above fighterHeight so a grounded standing player is never hit.');
  }
  if (verticalBands.high.min - fighterHeight >= jumpHeight) {
    fail(`verticalBands.high.min - fighterHeight must be below the jump height (${jumpHeight}) so a HIGH attack can hit.`);
  }

  // Enemy speed and reactions (Batch 08-A).
  const enemyMoveSpeedTenths = requirePositiveInt('enemyMoveSpeedTenths', config.enemyMoveSpeedTenths);
  const enemyReactionTicks = requirePositiveInt('enemyReactionTicks', config.enemyReactionTicks);

  // Adaptation (Req 23.28 to 23.36).
  const attackHistorySize = requirePositiveInt('attackHistorySize', config.attackHistorySize);
  const repetitionThreshold = requirePositiveInt('repetitionThreshold', config.repetitionThreshold);
  const reflectionRepetitionThreshold = requirePositiveInt(
    'reflectionRepetitionThreshold',
    config.reflectionRepetitionThreshold,
  );
  const jumpWindowTicks = requirePositiveInt('jumpWindowTicks', config.jumpWindowTicks);
  const jumpRepetitionThreshold = requirePositiveInt('jumpRepetitionThreshold', config.jumpRepetitionThreshold);
  const passiveBlockTicks = requirePositiveInt('passiveBlockTicks', config.passiveBlockTicks);
  const cornerPressureTicks = requirePositiveInt('cornerPressureTicks', config.cornerPressureTicks);
  const preemptiveBlockMargin = requireNonNegativeInt('preemptiveBlockMargin', config.preemptiveBlockMargin);
  if (repetitionThreshold > attackHistorySize) {
    fail(`repetitionThreshold (${repetitionThreshold}) must not exceed attackHistorySize (${attackHistorySize}).`);
  }
  if (reflectionRepetitionThreshold > repetitionThreshold) {
    fail(
      `reflectionRepetitionThreshold (${reflectionRepetitionThreshold}) must not exceed repetitionThreshold (${repetitionThreshold}).`,
    );
  }
  const percent = (name: string, value: unknown): number => {
    const n = requireNonNegativeInt(name, value);
    if (n > 100) fail(`${name} must be at most 100, received ${n}.`);
    return n;
  };
  const blockReactionBasePercent = percent('blockReactionBasePercent', config.blockReactionBasePercent);
  const blockReactionStepPercent = percent('blockReactionStepPercent', config.blockReactionStepPercent);
  const blockReactionMaxPercent = percent('blockReactionMaxPercent', config.blockReactionMaxPercent);
  if (blockReactionBasePercent > blockReactionMaxPercent) {
    fail(
      `blockReactionBasePercent (${blockReactionBasePercent}) must not exceed blockReactionMaxPercent (${blockReactionMaxPercent}).`,
    );
  }

  const entityRangeMultiplier = config.entityRangeMultiplier;
  if (
    typeof entityRangeMultiplier !== 'number' ||
    !Number.isFinite(entityRangeMultiplier) ||
    entityRangeMultiplier < 1
  ) {
    fail(`entityRangeMultiplier must be a finite number of at least 1, received ${String(entityRangeMultiplier)}.`);
  }
  const entityWindupIncrease = requireNonNegativeInt('entityWindupIncrease', config.entityWindupIncrease);

  const minWindupTicks = requirePositiveInt('minWindupTicks', config.minWindupTicks);
  const minSpacing = requirePositiveInt('minSpacing', config.minSpacing);
  const retreatBelow = requirePositiveInt('retreatBelow', config.retreatBelow);

  const derivedInput = { attacks, entityRangeMultiplier, entityWindupIncrease, moveSpeed, retreatBelow, minWindupTicks };

  // Largest enemy reach over all phases and attack ids, including the Entity multiplier (Req 23.5).
  // With the defaults this is the Entity LOW attack (90 * 1.3 = 117).
  const maxHeavyRange = Math.max(
    ...ENEMY_PHASES.flatMap((p) => ENEMY_ATTACK_IDS.map((id) => effectiveAttack(derivedInput, p, id).range)),
  );
  if (arenaWidth < maxHeavyRange + minSpacing) {
    fail(
      `arenaWidth (${arenaWidth}) must be at least the largest attack range (${maxHeavyRange}) plus minSpacing (${minSpacing}).`,
    );
  }
  const shortestRange = Math.min(...ENEMY_ATTACK_IDS.map((id) => attacks[id].range));
  if (retreatBelow >= shortestRange) {
    fail(`retreatBelow (${retreatBelow}) must be smaller than the shortest attack range (${shortestRange}).`);
  }

  // Minimum Windup and avoidability, per phase and per enemy attack id (Req 23.3, 23.7, 23.15, 23.16).
  for (const phase of ENEMY_PHASES) {
    for (const kind of ENEMY_ATTACK_IDS) {
      const eff = effectiveAttack(derivedInput, phase, kind);
      if (eff.windup < minWindupTicks) {
        fail(`${phase} ${kind} windup (${eff.windup}) must be at least minWindupTicks (${minWindupTicks}).`);
      }
      const reach = guaranteedRetreatDistance(derivedInput, eff.windup);
      if (reach <= eff.range) {
        fail(
          `${phase} ${kind} attack is not avoidable: windup * moveSpeed + retreatBelow (${reach}) must exceed the range (${eff.range}).`,
        );
      }
    }
  }

  const decisionRaw = requireObject('decisionDelay', config.decisionDelay);
  const decisionDelay = Object.freeze({
    stranger: requirePositiveInt('decisionDelay.stranger', decisionRaw.stranger),
    anomaly: requirePositiveInt('decisionDelay.anomaly', decisionRaw.anomaly),
    entity: requirePositiveInt('decisionDelay.entity', decisionRaw.entity),
    reflection: requirePositiveInt('decisionDelay.reflection', decisionRaw.reflection),
  });

  const reflectionFloor = requirePositiveInt('reflectionFloor', config.reflectionFloor);
  const revealTicks = requirePositiveInt('revealTicks', config.revealTicks);
  const transitionRaw = requireObject('transitionTicks', config.transitionTicks);
  const transitionTicks = Object.freeze({
    anomaly: requirePositiveInt('transitionTicks.anomaly', transitionRaw.anomaly),
    entity: requirePositiveInt('transitionTicks.entity', transitionRaw.entity),
  });

  const maxRetreatTicks = requirePositiveInt('maxRetreatTicks', config.maxRetreatTicks);
  const maxEngageWaitTicks = requirePositiveInt('maxEngageWaitTicks', config.maxEngageWaitTicks);
  const maxRepositionTicks = requirePositiveInt('maxRepositionTicks', config.maxRepositionTicks);
  const blockAfterHits = requirePositiveInt('blockAfterHits', config.blockAfterHits);
  const blockWindowTicks = requirePositiveInt('blockWindowTicks', config.blockWindowTicks);
  const enemyBlockTicks = requirePositiveInt('enemyBlockTicks', config.enemyBlockTicks);
  const enemyBlockCooldownTicks = requirePositiveInt('enemyBlockCooldownTicks', config.enemyBlockCooldownTicks);
  if (enemyBlockTicks >= enemyBlockCooldownTicks) {
    fail(
      `enemyBlockTicks (${enemyBlockTicks}) must be smaller than enemyBlockCooldownTicks (${enemyBlockCooldownTicks}).`,
    );
  }

  const patterns = Object.freeze(
    validatePatterns(requireObject('patterns', config.patterns), derivedInput),
  ) as Record<EnemyPhase, AttackPattern[]>;

  // Thresholds: strictly decreasing, each inside (0, 100) (Req 24.5, 24.18).
  if (!Array.isArray(config.phaseThresholds) || config.phaseThresholds.length !== 3) {
    fail('phaseThresholds must contain exactly 3 entries.');
  }
  const thresholds = (config.phaseThresholds as readonly unknown[]).map((t, i) => {
    if (typeof t !== 'number' || !Number.isInteger(t) || t <= 0 || t >= MAX_HEALTH) {
      fail(`phaseThresholds[${i}] must be an integer strictly between 0 and ${MAX_HEALTH}, received ${String(t)}.`);
    }
    return t;
  });
  for (let i = 1; i < thresholds.length; i += 1) {
    if (thresholds[i] >= thresholds[i - 1]) {
      fail(`phaseThresholds must be strictly decreasing, received ${thresholds.join(', ')}.`);
    }
  }
  if (reflectionFloor > thresholds[2]) {
    fail(`reflectionFloor (${reflectionFloor}) must not exceed the Reflection threshold (${thresholds[2]}).`);
  }

  const fighterWidth = requirePositiveInt('fighterWidth', config.fighterWidth);
  const playerStartX = requirePositiveInt('playerStartX', config.playerStartX);
  const enemyStartX = requirePositiveInt('enemyStartX', config.enemyStartX);
  // The minimum centre separation must be below the retreat threshold so retreat is always reachable.
  if (fighterWidth >= retreatBelow) {
    fail(`fighterWidth (${fighterWidth}) must be smaller than retreatBelow (${retreatBelow}).`);
  }
  const half = fighterWidth / 2;
  for (const [name, x] of [
    ['playerStartX', playerStartX],
    ['enemyStartX', enemyStartX],
  ] as const) {
    if (x < half || x > arenaWidth - half) fail(`${name} (${x}) must lie inside the arena bounds.`);
  }
  if (enemyStartX - playerStartX <= maxHeavyRange) {
    fail('enemyStartX must be to the right of playerStartX by more than the largest heavy range.');
  }

  return Object.freeze({
    tickRate,
    arenaWidth,
    moveSpeed,
    damage,
    chipPercent,
    playerChipPercent,
    attacks,
    playerAttacks,
    quickHitStunTicks,
    heavyHitStunTicks,
    blockStunTicks,
    blockedRecoveryPenaltyTicks,
    counterWindowTicks,
    counterMultiplierTenths,
    attackDistribution,
    maxStandardStreak,
    physicsScale,
    jumpVelocity,
    gravity,
    maxJumpHeight,
    landingRecoveryTicks,
    fighterHeight,
    verticalBands,
    enemyMoveSpeedTenths,
    enemyReactionTicks,
    attackHistorySize,
    repetitionThreshold,
    reflectionRepetitionThreshold,
    jumpWindowTicks,
    jumpRepetitionThreshold,
    passiveBlockTicks,
    cornerPressureTicks,
    preemptiveBlockMargin,
    blockReactionBasePercent,
    blockReactionStepPercent,
    blockReactionMaxPercent,
    entityRangeMultiplier,
    entityWindupIncrease,
    minWindupTicks,
    minSpacing,
    retreatBelow,
    enemyMoveSpeed,
    decisionDelay,
    reflectionFloor,
    revealTicks,
    transitionTicks,
    maxRetreatTicks,
    maxEngageWaitTicks,
    maxRepositionTicks,
    blockAfterHits,
    blockWindowTicks,
    enemyBlockTicks,
    enemyBlockCooldownTicks,
    patterns,
    phaseThresholds: Object.freeze(thresholds) as unknown as readonly [number, number, number],
    fighterWidth,
    playerStartX,
    enemyStartX,
  });
}
