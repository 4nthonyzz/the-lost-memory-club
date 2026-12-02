/**
 * UNKNOWN OPPONENT engine (Req 1.3, 1.4, 1.6, 21 to 25). Pure and deterministic: no React, DOM,
 * clocks, storage, or Math.random. All randomness is the seeded RNG threaded through `rngSeed`
 * (only to pick the enemy pattern index, Req 23.1). Inputs are never mutated.
 *
 * API: `init(seed, config?)` -> state (session `ready`), `step(state, input, config?)`.
 * Inputs: `{ kind: 'start' }` and `{ kind: 'tick', keys }` (the key name `keys` follows the design and
 * `UnknownOpponentInput` in config.ts). `start` moves `ready` to `playing`, every other input while
 * `ready` is ignored (the identical state is returned). `won` and `lost` return the IDENTICAL object
 * for every input (terminal freeze, Req 24.13). A retry is a fresh `init` (Req 25.6).
 *
 * DISTANCE: centre to centre, `|enemy.x - player.x|`, in every module (enemy rules, damage, config).
 *
 * TICK ORDER (one `{ kind: 'tick' }` while `playing`; "pre" means the state at the start of the tick):
 *   0. Defensive terminal check: a constructed state with player health 0 is `lost`, and with enemy
 *      health 0 after a completed reveal is `won`, without advancing anything.
 *   1. Player intent: `resolvePlayerIntent` with the edge-triggered Attack_Press (`prevQuick`,
 *      `prevHeavy`). While the Reveal_Event runs the player may move and block, but the attack of the
 *      intent is dropped (attacks are ignored, Req 25.7); the prev flags still follow the held keys, so
 *      a key held through the reveal produces no press afterwards.
 *   2. Enemy decision: `enemyRules.decide` from the pre positions (centre distance), the pre enemy mode,
 *      the selected pattern, and the stored counters. It never reads the player keys. The decision is
 *      `none` while the enemy is not legally idle, during a transition, and during the reveal.
 *      During the reveal the enemy IMITATES the player: its move is the player's move mirrored
 *      (player right -> enemy left) at `moveSpeed`, and it blocks while the player blocks; it never attacks.
 *   3. Both fighters step (`stepFighter`; enemy timings from `effectiveAttack`, with the committed
 *      Windup from the decision, at `enemyMoveSpeed`), then `clampPositions` (arena bounds, no crossing).
 *      The enemy attack id comes after the player id, so ids are deterministic and unique.
 *      Enemy_Block pose: enemy mode `blocking` on the tick the block starts and while `blockTicksLeft > 1`
 *      (so it is visible for exactly `enemyBlockTicks` ticks). It is the real blocking mode, so the
 *      damage rules apply to it (never invisible immunity, Req 23.18).
 *   4. Damage: `collectDamageEvents` from the post-movement, pre-damage snapshot of both fighters
 *      (Req 22.19), then `applyDamageEvents`. During a transition or the reveal no damage is collected
 *      for either fighter (Req 24.7, 25.7). `updateEnemyCounters` then records hits taken by the enemy,
 *      block start/countdown, and cooldown.
 *   5. Enemy health: `applyEnemyDamage` on the SUMMED enemy damage of the tick. Health is clamped at the
 *      FIRST boundary crossed (75, 40, 10), so no phase is skipped, and a transition starts. In The
 *      Reflection before the reveal completed the health stays at or above `reflectionFloor`.
 *   6. Death resolution: enemy health 0 (only possible after the reveal) -> `won`, also when the player
 *      reached 0 in the same tick; otherwise player health 0 -> `lost`. A loss never advances a phase,
 *      never starts or advances a transition, and never advances or completes the reveal: those fields are
 *      kept exactly as they were at the start of the tick.
 *   7. If the run continues: start the transition on a clamp, otherwise advance the running transition
 *      (at its end the Enemy_Phase advances, the phase is appended to `phasesEntered`, the enemy counters
 *      and the pattern are reset for the new phase, and entering The Reflection starts the Reveal_Event
 *      exactly once with label `YOU`), otherwise advance the reveal (complete after `revealTicks` ticks).
 *   8. Score = clampScore(100 - enemy health), never decreasing. `lastHitEvents`, `enemyAction`, `tick`.
 *
 * PHASE / REVEAL SEMANTICS:
 *   - `enemyPhase` is the phase derived from health (`phaseForHealth`) except during the transition
 *     that follows a clamp: health is already the boundary value (it maps to the next phase) while
 *     `enemyPhase` advances when the transition ends. A run lost on the tick of a clamp keeps the old
 *     `enemyPhase`.
 *   - Transition: `transitionTicksFor(config, targetPhase)` ticks (Batch 08-A: anomaly 90, entity 120), the enemy starts no attack and neither fighter takes damage.
 *     The player may still move.
 *   - Reveal_Event: starts on the tick the transition into The Reflection ends, lasts exactly
 *     `revealTicks` ticks (no damage to either fighter, no enemy attack, no player attack), label `YOU`
 *     and the signature message visible from its start (`isRevealMessageVisible`). Then combat resumes
 *     with the Reflection patterns and the enemy health may reach 0.
 *   - Range is evaluated on every active tick of an unresolved attack (`!resolved && distance <= range`,
 *     the design formula), and each attack instance hits at most once.
 */

import { clampScore, isTerminal } from '../../shared/session';
import type { SessionState } from '../../shared/session';
import {
  DEFAULT_UNKNOWN_OPPONENT_CONFIG,
  ENEMY_PHASES,
  MAX_HEALTH,
  effectiveAttack,
  enemyAttackSpec,
  transitionTicksFor,
} from './config';
import type {
  AttackKind,
  AttackSpec,
  CombatStats,
  EnemyPhase,
  Fighter,
  HeldKeys,
  PlayerAttackConfig,
  UnknownOpponentConfig,
  CounterSource,
  UnknownOpponentInput,
  UnknownOpponentState,
} from './config';
import {
  applyDamageEvents,
  clearCounter,
  collectDamageEvents,
  consumeCounterOnCommit,
  openCounterWindow,
  tickCounterWindow,
  verticalIntersects,
} from './damage';
import type { DamageSnapshot } from './damage';
import {
  atArenaEdge,
  createEnemyCounters,
  decide,
  fighterDistance,
  toEnemyAction,
  updateEnemyCounters,
} from './enemyRules';
import type { EnemyCounters, EnemyDecision } from './enemyRules';
import { INITIAL_SCRIPT_STATE, nextPattern, selectAttack } from './enemyScript';
import { clampPositions, newFighter, resolvePlayerIntent, stepFighter } from './fighter';
import type { FighterIntent, MoveDirection } from './fighter';
import { emptyHistory, updateHistory } from './playerHistory';

type Cfg = Readonly<UnknownOpponentConfig>;

/** The HUD signature message shown from the start of the Reveal_Event (Req 25.2). */
export const REVEAL_MESSAGE = 'WHY ARE YOU FIGHTING YOURSELF?';

// ---------------------------------------------------------------------------
// Pure helpers (exported for the view layer and the tests)
// ---------------------------------------------------------------------------

/** Enemy_Phase derived from enemy health: 76..100, 41..75, 11..40, 0..10 with the default thresholds. */
export function phaseForHealth(health: number, config: Pick<Cfg, 'phaseThresholds'> = DEFAULT_UNKNOWN_OPPONENT_CONFIG): EnemyPhase {
  const [a, b, c] = config.phaseThresholds;
  if (health > a) return 'stranger';
  if (health > b) return 'anomaly';
  if (health > c) return 'entity';
  return 'reflection';
}

export interface EnemyDamageInput {
  /** Enemy health before the damage of this tick. */
  health: number;
  /** The Enemy_Phase the enemy is in (not the phase derived from the new health). */
  phase: EnemyPhase;
  /** SUMMED damage to the enemy in this tick (0 or more). */
  amount: number;
  /** True once the Reveal_Event has completed. */
  revealComplete: boolean;
}

export interface EnemyDamageResult {
  health: number;
  /** True when the damage crossed the lowest value of the current phase and a transition starts. */
  startTransition: boolean;
}

/**
 * The first-boundary clamp (design "Phase and health floors", Req 24.5, 24.6, 24.17). When the summed
 * damage would take the health to or below the next boundary (75, 40, or 10 for the Stranger, Anomaly,
 * and Entity), the health is set to that boundary and the damage beyond it is discarded, so one hit or
 * several same-tick hits never skip a phase. In The Reflection the health is floored at
 * `reflectionFloor` until the reveal completed, then at 0.
 */
export function applyEnemyDamage(
  input: EnemyDamageInput,
  config: Pick<Cfg, 'phaseThresholds' | 'reflectionFloor'> = DEFAULT_UNKNOWN_OPPONENT_CONFIG,
): EnemyDamageResult {
  if (!(input.amount > 0)) return { health: input.health, startTransition: false };
  const raw = input.health - input.amount;
  const idx = ENEMY_PHASES.indexOf(input.phase);
  if (idx >= 0 && idx < 3) {
    const boundary = config.phaseThresholds[idx];
    if (raw <= boundary) return { health: boundary, startTransition: true };
    return { health: raw, startTransition: false };
  }
  if (!input.revealComplete) return { health: Math.max(raw, config.reflectionFloor), startTransition: false };
  return { health: Math.max(raw, 0), startTransition: false };
}

/** 0..1 progress of the running Enemy_Phase transition (0 when none). */
export function transitionProgress(
  state: Pick<UnknownOpponentState, 'transition' | 'enemyPhase'>,
  config: Pick<Cfg, 'transitionTicks' | 'revealTicks'> = DEFAULT_UNKNOWN_OPPONENT_CONFIG,
): number {
  if (state.transition === null) return 0;
  // The transition leads into the phase after the current one (Batch 08-A: length depends on the target).
  const target = ENEMY_PHASES[ENEMY_PHASES.indexOf(state.enemyPhase) + 1] ?? state.enemyPhase;
  return Math.min(1, Math.max(0, 1 - state.transition.remaining / transitionTicksFor(config, target)));
}

/** 0..1 progress of the Reveal_Event (0 before it starts, 1 once complete). */
export function revealProgress(state: Pick<UnknownOpponentState, 'reveal'>, config: Pick<Cfg, 'revealTicks'> = DEFAULT_UNKNOWN_OPPONENT_CONFIG): number {
  if (!state.reveal.started) return 0;
  if (state.reveal.complete) return 1;
  return Math.min(1, Math.max(0, 1 - state.reveal.remaining / config.revealTicks));
}

/** True while the Reveal_Event runs (started and not complete). */
export function isRevealActive(state: Pick<UnknownOpponentState, 'reveal'>): boolean {
  return state.reveal.started && !state.reveal.complete;
}

/** True from the start of the Reveal_Event on: the HUD shows `REVEAL_MESSAGE` (Req 25.2). */
export function isRevealMessageVisible(state: Pick<UnknownOpponentState, 'reveal'>): boolean {
  return state.reveal.started;
}

/** True while the enemy shows the Enemy_Block pose (enemy mode `blocking`, Req 23.18). */
export function isEnemyBlockActive(state: Pick<UnknownOpponentState, 'enemy'>): boolean {
  return state.enemy.mode === 'blocking';
}

// ---------------------------------------------------------------------------
// init
// ---------------------------------------------------------------------------

/** Creates a fresh run in session `ready`: both fighters at 100 health, The Stranger, label UNKNOWN. */
export function init(seed: number, config: Cfg = DEFAULT_UNKNOWN_OPPONENT_CONFIG): UnknownOpponentState {
  const pick = nextPattern(INITIAL_SCRIPT_STATE, 'stranger', seed | 0, config);
  const counters = createEnemyCounters(config, 'stranger');
  return {
    session: 'ready',
    rngSeed: pick.seed,
    tick: 0,
    player: newFighter(config.playerStartX, 1),
    enemy: newFighter(config.enemyStartX, -1),
    enemyPhase: 'stranger',
    phasesEntered: ['stranger'],
    transition: null,
    reveal: { started: false, remaining: 0, complete: false },
    nextAttackId: 1,
    scriptCursor: { ...pick.scriptState },
    selectionIndex: 0,
    standardStreak: 0,
    decisionTimer: counters.decisionTimer,
    enemyAction: 'none',
    prevQuick: false,
    prevHeavy: false,
    prevJump: false,
    retreatTicks: counters.retreatTicks,
    engageWait: counters.engageWait,
    repositionTicks: counters.repositionTicks,
    recentEnemyHits: [],
    enemyBlockPending: counters.enemyBlockPending,
    enemyBlockCooldown: counters.enemyBlockCooldown,
    blockTicksLeft: counters.blockTicksLeft,
    selected: { ...pick.pattern },
    label: 'UNKNOWN',
    score: 0,
    lastHitEvents: [],
    history: emptyHistory(),
    enemyMoveCarry: counters.moveCarry ?? 0,
    counterTicksLeft: clearCounter(),
    counterSource: null,
    pendingDodgeReward: false,
    lowDodge: null,
    lastDodgedAttackId: 0,
    stats: emptyStats(),
  };
}

/** All combat counters at zero. */
export function emptyStats(): CombatStats {
  return {
    successfulBlocks: 0,
    counterHits: 0,
    dodges: 0,
    lowDodges: 0,
    dodgeCounters: 0,
    damageTakenInRecovery: 0,
    elapsedCombatTicks: 0,
  };
}

// ---------------------------------------------------------------------------
// step
// ---------------------------------------------------------------------------

/**
 * Advances the run by one input. Terminal states, and every input that does not apply in the current
 * session (a tick while `ready`, `start` while `playing`), return the identical state object.
 */
export function step(
  state: UnknownOpponentState,
  input: UnknownOpponentInput,
  config: Cfg = DEFAULT_UNKNOWN_OPPONENT_CONFIG,
): UnknownOpponentState {
  if (isTerminal(state.session)) return state;
  if (input.kind === 'start') {
    return state.session === 'ready' ? { ...state, session: 'playing' } : state;
  }
  if (state.session !== 'playing') return state;
  return tickStep(state, input.keys, config);
}

function countersOf(state: UnknownOpponentState): EnemyCounters {
  return {
    decisionTimer: state.decisionTimer,
    retreatTicks: state.retreatTicks,
    engageWait: state.engageWait,
    repositionTicks: state.repositionTicks,
    recentEnemyHits: state.recentEnemyHits,
    enemyBlockPending: state.enemyBlockPending,
    enemyBlockCooldown: state.enemyBlockCooldown,
    blockTicksLeft: state.blockTicksLeft,
    moveCarry: state.enemyMoveCarry,
  };
}

function counterFields(c: EnemyCounters): Pick<
  UnknownOpponentState,
  | 'decisionTimer'
  | 'retreatTicks'
  | 'engageWait'
  | 'repositionTicks'
  | 'recentEnemyHits'
  | 'enemyBlockPending'
  | 'enemyBlockCooldown'
  | 'blockTicksLeft'
  | 'enemyMoveCarry'
> {
  return {
    enemyMoveCarry: c.moveCarry ?? 0,
    decisionTimer: c.decisionTimer,
    retreatTicks: c.retreatTicks,
    engageWait: c.engageWait,
    repositionTicks: c.repositionTicks,
    recentEnemyHits: [...c.recentEnemyHits],
    enemyBlockPending: c.enemyBlockPending,
    enemyBlockCooldown: c.enemyBlockCooldown,
    blockTicksLeft: c.blockTicksLeft,
  };
}

/** Death resolution (Req 22.9 to 22.12). A win needs the completed reveal, also on a simultaneous knockout. */
function resolveOutcome(playerHealth: number, enemyHealth: number, revealComplete: boolean): SessionState | null {
  if (enemyHealth <= 0 && revealComplete) return 'won';
  if (playerHealth <= 0) return 'lost';
  return null;
}

function scoreOf(previous: number, enemyHealth: number): number {
  return Math.max(previous, clampScore(MAX_HEALTH - enemyHealth));
}

/**
 * Enemy attack timings by kind. The phase table is the base. The spec of the attack being committed (`commit`) or
 * already in flight (`inflight`) overrides its kind, so LOW and HIGH (kind `heavy`) keep their own Active and
 * Recovery, and a phase change cannot alter an attack in flight (design.md "Attack model").
 */
function enemyTimings(
  config: Cfg,
  phase: EnemyPhase,
  inflight: AttackSpec | undefined,
  commit: AttackSpec | null,
): Record<AttackKind, PlayerAttackConfig> {
  const make = (kind: AttackKind): PlayerAttackConfig => {
    const eff = effectiveAttack(config, phase, kind);
    return { windup: eff.windup, active: eff.active, recovery: eff.recovery };
  };
  const timings = { quick: make('quick'), heavy: make('heavy') };
  const spec = commit ?? inflight;
  if (spec !== undefined) {
    timings[spec.kind] = { windup: spec.windup, active: spec.active, recovery: spec.recovery };
  }
  return timings;
}

/** True when an enemy attack instance ended its Active window this tick without hitting (it is now in Recovery). */
function enemyActiveEnded(prev: Fighter, next: Fighter): boolean {
  return (
    prev.mode === 'active' &&
    next.mode === 'recovery' &&
    prev.attack !== undefined &&
    !prev.attack.resolved
  );
}

function enemyIntentOf(decision: EnemyDecision, toward: MoveDirection, blockPose: boolean): FighterIntent {
  switch (decision.action) {
    case 'approach':
      return { move: toward, block: false, attack: null };
    case 'retreat':
      return { move: (toward === 1 ? -1 : 1) as MoveDirection, block: false, attack: null };
    case 'windup':
      return { move: 0, block: false, attack: decision.kind ?? null };
    default:
      return { move: 0, block: blockPose, attack: null };
  }
}

function tickStep(state: UnknownOpponentState, keys: HeldKeys, config: Cfg): UnknownOpponentState {
  // 0. Defensive terminal check. Nothing advances.
  const early = resolveOutcome(state.player.health, state.enemy.health, state.reveal.complete);
  if (early !== null) {
    return {
      ...state,
      session: early,
      pendingDodgeReward: false,
      lowDodge: null,
      score: scoreOf(state.score, state.enemy.health),
    };
  }

  const tick = state.tick + 1;
  const revealActive = isRevealActive(state);
  const transitioning = state.transition !== null;
  const suppressed = revealActive || transitioning;
  const phaseIdx = ENEMY_PHASES.indexOf(state.enemyPhase);

  // 1. Player intent (edge-triggered presses). The prev* flags always follow the held keys, so a key held
  //    through a transition or the reveal produces no press on resume and nothing is queued.
  //    Transition: attack, jump, and block are ignored (movement stays). Reveal: attack and jump are ignored,
  //    movement and block stay because the enemy imitates them. Ready, won, and lost never reach this code.
  const pi = resolvePlayerIntent(keys, state.prevQuick, state.prevHeavy, state.player, state.prevJump);
  const playerIntent: FighterIntent = {
    move: pi.move,
    block: transitioning ? false : pi.block,
    attack: suppressed ? null : pi.attack,
    jump: suppressed ? false : pi.jump,
  };

  // Counter_Window: a player attack committed while it is open is a counter and closes it (Req 22.26).
  const consumed = suppressed
    ? { ticksLeft: state.counterTicksLeft, counter: false }
    : consumeCounterOnCommit(state.counterTicksLeft, playerIntent.attack !== null);
  let counterTicksLeft = suppressed ? consumed.ticksLeft : tickCounterWindow(consumed.ticksLeft);
  // Batch 08-A.1: what opened the window (block or dodge). A window that closes drops its source (see `sourceOf`).
  let counterSource: CounterSource | null = state.counterSource;
  const sourceOf = (ticks: number): CounterSource | null => (ticks > 0 ? counterSource : null);

  // 2. Enemy decision (never reads the keys), or imitation during the reveal. The decision sees the state at
  //    the start of the tick (positions, modes, committed attacks) and the history of committed past actions.
  //    Batch 08-A.1: the candidate attack id of the next ORDINARY attack is a pure function of the seed, the phase,
  //    `selectionIndex`, and `standardStreak`. The counters advance only when that selection is really committed.
  const selection = selectAttack(
    state.selected,
    state.enemyPhase,
    state.rngSeed,
    state.selectionIndex,
    state.standardStreak,
    config,
  );
  const decision = decide(
    {
      ...countersOf(state),
      phase: state.enemyPhase,
      mode: state.enemy.mode,
      transitioning,
      revealing: revealActive,
      distance: fighterDistance(state.enemy.x, state.player.x),
      atEdge: atArenaEdge(state.enemy.x, state.player.x, config),
      selected: state.selected,
      attackId: selection.attackId,
      tick,
      seed: state.rngSeed,
      // Observable on screen: the pose and its remaining ticks (Batch 08-B.2 punish fit).
      player: state.player,
      history: state.history,
    },
    config,
  );
  const blockStarted = decision.action === 'block';
  const blockPose = blockStarted || state.blockTicksLeft > 1;
  const toward: MoveDirection = state.player.x < state.enemy.x ? -1 : 1;

  let enemyIntent: FighterIntent;
  let enemySpeed = decision.moveUnits ?? 0;
  if (revealActive) {
    enemyIntent = { move: (pi.move === 0 ? 0 : -pi.move) as MoveDirection, block: pi.block, attack: null };
    enemySpeed = config.moveSpeed;
  } else {
    enemyIntent = enemyIntentOf(decision, toward, blockPose);
  }
  const commit: AttackSpec | null = decision.action === 'windup' && decision.spec !== undefined ? decision.spec : null;

  // 3. Step both fighters, then keep them in the arena without crossing. Airborne fighters keep their height
  //    during a transition or the reveal (deterministic freeze) and resume the physics afterwards.
  const ps = stepFighter(state.player, playerIntent, config, state.nextAttackId, {
    counter: consumed.counter,
    freezeVertical: suppressed,
  });
  const es = stepFighter(state.enemy, enemyIntent, config, ps.attackIdSeq, {
    timings: enemyTimings(config, state.enemyPhase, state.enemy.attack?.spec, commit),
    speed: enemySpeed,
    ...(commit !== null ? { spec: commit } : {}),
    freezeVertical: suppressed,
  });
  // Batch 08-A.1: a counter committed from a dodge-sourced window is marked on its attack instance, so the
  // hit that lands later can be counted as a dodge counter.
  let playerStepped = ps.fighter;
  const committedAttack = playerStepped.attack;
  if (consumed.counter && state.counterSource === 'dodge' && committedAttack?.id === state.nextAttackId) {
    playerStepped = { ...playerStepped, attack: { ...committedAttack, dodgeCounter: true } };
  }
  const placed = clampPositions(playerStepped, es.fighter, config);

  // 4. Damage from the post-movement, pre-damage snapshot. `revealActive` is the snapshot's
  //    damage-suppression flag, which is also set during a transition.
  const snapshot: DamageSnapshot = {
    player: placed.player,
    enemy: placed.enemy,
    phase: state.enemyPhase,
    revealActive: suppressed,
  };
  const damageEvents = collectDamageEvents(snapshot, config);
  const dmg = applyDamageEvents({ player: placed.player, enemy: placed.enemy }, damageEvents, config);
  let counters = updateEnemyCounters(
    decision.counters,
    { tick, hitsTaken: dmg.enemyHitsTaken, blockStarted },
    config,
  );
  // Block-release punish: when the Enemy_Block absorbs a player attack the enemy ends the block early (never
  // extends it) and the cooldown starts at once. Its next decision is then the punish rule against the player
  // Recovery, which the blocked attack just lengthened by `blockedRecoveryPenaltyTicks`.
  const enemyBlockedHit = dmg.hitEvents.some((e) => e.target === 'enemy' && e.blocked);
  if (enemyBlockedHit && counters.blockTicksLeft > 0) {
    counters = { ...counters, blockTicksLeft: 0, enemyBlockCooldown: config.enemyBlockCooldownTicks };
  }
  if (!suppressed && dmg.openCounter) {
    counterTicksLeft = openCounterWindow(config);
    counterSource = 'block';
  }

  // Batch 08-A.1 Dodge_Reward. Candidate and registration use the same post-movement, pre-damage snapshot as the
  // hit test (`placed`). Suppressed ticks (transition, reveal) create no candidate and register nothing.
  let lowDodge = state.lowDodge;
  let lastDodgedAttackId = state.lastDodgedAttackId;
  let pendingDodgeReward = state.pendingDodgeReward;
  let lowDodgeRegistered = 0;
  if (suppressed) {
    lowDodge = null;
  } else {
    // Registration: the instance leaves its active window unresolved, with a candidate seen on an active tick.
    if (enemyActiveEnded(state.enemy, placed.enemy)) {
      const endedId = state.enemy.attack?.id;
      if (
        endedId !== undefined &&
        lowDodge !== null &&
        lowDodge.attackId === endedId &&
        lowDodge.candidate &&
        endedId !== lastDodgedAttackId
      ) {
        lowDodgeRegistered = 1;
        lastDodgedAttackId = endedId;
        pendingDodgeReward = true;
      }
      lowDodge = null;
    }
    // Candidate: an unresolved LOW instance in its active window, the player in range, airborne, and above the band.
    const enemyAttack = placed.enemy.attack;
    if (placed.enemy.mode === 'active' && enemyAttack !== undefined && !enemyAttack.resolved) {
      const spec = enemyAttack.spec ?? enemyAttackSpec(config, state.enemyPhase, enemyAttack.kind);
      if (spec.category === 'low') {
        let current = lowDodge !== null && lowDodge.attackId === enemyAttack.id
          ? lowDodge
          : { attackId: enemyAttack.id, candidate: false };
        if (
          !current.candidate &&
          Math.abs(placed.enemy.x - placed.player.x) <= spec.range &&
          placed.player.airborne &&
          !verticalIntersects(config, placed.player.y, spec.bandMin, spec.bandMax)
        ) {
          current = { attackId: current.attackId, candidate: true };
        }
        lowDodge = current;
      } else {
        lowDodge = null;
      }
    } else {
      lowDodge = null;
    }
    // Player damage clears the pending reward and the candidate. Otherwise a pending reward opens the window
    // (set, never added) on the first tick the player is grounded and actionable (after the landing recovery).
    if (dmg.damageTaken.player > 0) {
      pendingDodgeReward = false;
      lowDodge = null;
    } else if (
      pendingDodgeReward &&
      !dmg.player.airborne &&
      (dmg.player.mode === 'idle' || dmg.player.mode === 'moving')
    ) {
      counterTicksLeft = openCounterWindow(config);
      counterSource = 'dodge';
      pendingDodgeReward = false;
    }
  }

  // Pure combat statistics (monotonic within a run). Frozen while a transition or the reveal runs.
  let stats: CombatStats = state.stats;
  if (!suppressed) {
    const prevEnemy = state.enemy;
    let dodged = 0;
    if (enemyActiveEnded(prevEnemy, placed.enemy) && state.player.airborne) {
      const spec = prevEnemy.attack?.spec ?? enemyAttackSpec(config, state.enemyPhase, prevEnemy.attack?.kind ?? 'quick');
      if (Math.abs(prevEnemy.x - state.player.x) <= spec.range) dodged = 1;
    }
    stats = {
      successfulBlocks: stats.successfulBlocks + dmg.hitEvents.filter((e) => e.target === 'player' && e.blocked).length,
      counterHits: stats.counterHits + damageEvents.filter((e) => e.counter).length,
      dodges: stats.dodges + dodged,
      lowDodges: stats.lowDodges + lowDodgeRegistered,
      dodgeCounters:
        stats.dodgeCounters +
        damageEvents.filter(
          (e) => e.counter && e.attacker === 'player' && placed.player.attack?.id === e.attackId && placed.player.attack?.dodgeCounter === true,
        ).length,
      damageTakenInRecovery:
        stats.damageTakenInRecovery +
        (placed.player.mode === 'recovery' || placed.player.mode === 'landing' ? dmg.damageTaken.player : 0),
      elapsedCombatTicks: stats.elapsedCombatTicks + 1,
    };
  }
  const history = suppressed ? state.history : updateHistory(state.history, state.player, dmg.player, tick, config);

  // 5. Enemy health: the summed damage goes through one first-boundary clamp.
  const enemyDamage = applyEnemyDamage(
    {
      health: placed.enemy.health,
      phase: state.enemyPhase,
      amount: dmg.damageTaken.enemy,
      revealComplete: state.reveal.complete,
    },
    config,
  );
  const player: Fighter = dmg.player;
  const enemy: Fighter =
    dmg.damageTaken.enemy > 0 ? { ...dmg.enemy, health: enemyDamage.health } : dmg.enemy;

  const common = {
    tick,
    player,
    enemy,
    nextAttackId: es.attackIdSeq,
    prevQuick: pi.prevQuick,
    prevHeavy: pi.prevHeavy,
    prevJump: pi.prevJump,
    history,
    stats,
    lastHitEvents: dmg.hitEvents,
    enemyAction: toEnemyAction(decision),
    score: scoreOf(state.score, enemy.health),
  };

  // 6. Death resolution. A terminal result keeps the phase, transition, and reveal as they were.
  const outcome = resolveOutcome(player.health, enemy.health, state.reveal.complete);
  if (outcome !== null) {
    return {
      ...state,
      ...common,
      ...counterFields(counters),
      counterTicksLeft,
      counterSource: sourceOf(counterTicksLeft),
      pendingDodgeReward: false,
      lowDodge: null,
      lastDodgedAttackId,
      session: outcome,
    };
  }

  // 7. Transition and reveal bookkeeping.
  let enemyPhase = state.enemyPhase;
  let phasesEntered = state.phasesEntered;
  let transition = state.transition;
  let reveal = state.reveal;
  let label = state.label;
  let nextCounters = counters;
  let rngSeed = state.rngSeed;
  let scriptCursor = state.scriptCursor;
  let selected = state.selected;
  let selectionIndex = state.selectionIndex;
  let standardStreak = state.standardStreak;

  // Batch 08-A.1: only an ORDINARY commit (reason `script`) consumes the selection. Adaptive overrides (punish,
  // anti-jump, passive block) and block reactions leave `selectionIndex` and `standardStreak` unchanged.
  if (decision.action === 'windup' && decision.reason === 'script') {
    selectionIndex = selection.nextSelectionIndex;
    standardStreak = selection.nextStandardStreak;
  }

  if (decision.action === 'windup') {
    // The pattern of the NEXT attack is chosen as soon as the current one is committed.
    const pick = nextPattern(scriptCursor, state.enemyPhase, rngSeed, config);
    scriptCursor = pick.scriptState;
    selected = pick.pattern;
    rngSeed = pick.seed;
  }

  if (enemyDamage.startTransition) {
    const target: EnemyPhase = ENEMY_PHASES[phaseIdx + 1] ?? state.enemyPhase;
    counterTicksLeft = clearCounter();
    pendingDodgeReward = false;
    lowDodge = null;
    if (target === 'reflection') {
      // The step into The Reflection IS the Reveal_Event: no separate transition before it.
      enemyPhase = target;
      phasesEntered = [...phasesEntered, target];
      nextCounters = {
        ...createEnemyCounters(config, target),
        enemyBlockCooldown: counters.enemyBlockCooldown,
        blockTicksLeft: counters.blockTicksLeft,
      };
      const pick = nextPattern(INITIAL_SCRIPT_STATE, target, rngSeed, config);
      scriptCursor = pick.scriptState;
      selected = pick.pattern;
      rngSeed = pick.seed;
      standardStreak = 0;
      if (!reveal.started) {
        reveal = { started: true, remaining: config.revealTicks, complete: false };
        label = 'YOU';
      }
    } else {
      transition = { remaining: transitionTicksFor(config, target) };
    }
  } else if (state.transition !== null) {
    const remaining = state.transition.remaining - 1;
    if (remaining > 0) {
      transition = { remaining };
    } else {
      transition = null;
      const next: EnemyPhase | undefined = ENEMY_PHASES[phaseIdx + 1];
      if (next !== undefined) {
        enemyPhase = next;
        phasesEntered = [...phasesEntered, next];
        nextCounters = {
          ...createEnemyCounters(config, next),
          enemyBlockCooldown: counters.enemyBlockCooldown,
          blockTicksLeft: counters.blockTicksLeft,
        };
        const pick = nextPattern(INITIAL_SCRIPT_STATE, next, rngSeed, config);
        scriptCursor = pick.scriptState;
        selected = pick.pattern;
        rngSeed = pick.seed;
        standardStreak = 0;
      }
    }
  } else if (revealActive) {
    const remaining = state.reveal.remaining - 1;
    reveal =
      remaining > 0
        ? { started: true, remaining, complete: false }
        : { started: true, remaining: 0, complete: true };
  }

  return {
    ...state,
    ...common,
    ...counterFields(nextCounters),
    counterTicksLeft,
    counterSource: sourceOf(counterTicksLeft),
    pendingDodgeReward,
    lowDodge,
    lastDodgedAttackId,
    enemyPhase,
    phasesEntered,
    transition,
    reveal,
    label,
    rngSeed,
    scriptCursor: { ...scriptCursor },
    selectionIndex,
    standardStreak,
    selected: { ...selected },
  };
}
