/**
 * UNKNOWN OPPONENT fighter state machine and input rules (Req 21.3, 21.4, 21.6 to 21.11,
 * 21.13 to 21.22, 22.13 attack instance ids). Pure module: no React, DOM, randomness, clocks,
 * or storage. Every function returns new objects and never mutates its arguments.
 *
 * Modes: idle, moving, blocking (level-based, `modeTicks` is 0), and windup, active, recovery,
 * hitstun, landing (timed, `modeTicks` counts the ticks left in the mode).
 *
 * TIMER CONVENTION. A tick either starts something or advances a timer, never both:
 *   - In a timed mode, `stepFighter` decrements `modeTicks`; when it reaches 0 the next mode
 *     starts with its full duration (windup -> active -> recovery -> idle, hitstun -> idle,
 *     landing -> idle). A mode entered with N ticks therefore lasts exactly N `stepFighter` calls
 *     after the call that entered it. Input is ignored in timed modes (Req 21.9).
 *   - In an actionable mode (idle, moving, blocking), `stepFighter` applies the intent. An attack
 *     start enters `windup` with the full windup duration and does not also advance it.
 *   Entering `hitstun` is the job of the damage module (task 4.3); this module only counts it down.
 *   Exception, the jump: the tick that starts a jump also applies the first vertical step (see
 *   VERTICAL PHYSICS), so the fighter is visibly airborne on the tick of the press.
 *
 * INPUT RULES (all derived from the held-key snapshot of one tick):
 *   - A and D together cancel: move 0 (Req 21.6).
 *   - L held: blocking and move 0 (Req 21.10). Block is continuous while held (Req 21.15).
 *   - Attack_Press = key down now and NOT down on the previous tick (edge). `prevQuick` and
 *     `prevHeavy` always become the current held values, including on ticks where the fighter
 *     cannot act, so a key held through windup, active, recovery, or hit-stun produces no press
 *     when the fighter becomes actionable (Req 21.13, 21.14). Presses are never queued (Req 21.9).
 *   - If an Attack_Press occurs while J and K are both down, the heavy attack starts (Req 21.7).
 *     A press of one key while only that key is down starts that key's attack.
 *   - An attack press while blocking starts the attack (blocking is actionable).
 *   - Jump_Press = W down now and NOT down on the previous tick (edge), tracked by `prevJump`, which
 *     always follows the held value. A jump starts only from a grounded `idle` or `moving` fighter
 *     (Req 21.16, 21.18). Priority on one tick: attack, then block, then jump, then move. So a W press
 *     together with an attack press or with L is ignored, and a W press in blocking, windup, active,
 *     recovery, hit-stun, or landing is ignored and never queued. Holding W through the landing
 *     produces no new press, so there is no auto re-jump and no double jump (Req 21.17).
 *
 * VERTICAL PHYSICS (Batch 08-A, Req 21.19 to 21.22). `y` and `vy` are integers in sub-units
 * (`physicsScale` sub-units per arena unit; `jumpVelocity` and `gravity` are already in sub-units).
 *   - Jump start: `vy = jumpVelocity`, `airborne = true`, then the first vertical step runs in the same tick.
 *   - Vertical step (every tick while airborne, in every mode): `y += vy; vy -= gravity`. This is the
 *     recurrence of `simulateJump` in config.ts, so the apex and airtime match it exactly.
 *   - Ground contact: when `y <= 0` the fighter is clamped to `y = 0, vy = 0, airborne = false`. If the mode
 *     is then `idle` or `moving`, it becomes `landing` with `landingTicksLeft = modeTicks = landingRecoveryTicks`.
 *   - Landing recovery ignores all input, including movement (commitment): `landing` is not an actionable mode.
 *   - Airborne, a fighter in `idle` or `moving` keeps horizontal control from A and D at the normal speed and
 *     stays inside the arena. J, K, L, and W are ignored and never queued (attacks and block are grounded only;
 *     a stale `blocking` mode on an airborne fighter is dropped to idle).
 *   - Hit-stun while airborne (the damage module sets mode `hitstun`): the fighter keeps falling under gravity.
 *     The hit-stun timer keeps running, there is no horizontal control, and landing during hit-stun grounds the
 *     fighter without a landing recovery. If the hit-stun ends first, the fighter is `idle` and airborne and
 *     receives the normal landing recovery when it lands. If both happen on the same tick the mode is already
 *     `idle` when the ground is touched, so the landing recovery applies.
 *   - The enemy uses the same structure but its intent never carries `jump`, so its `y` stays 0.
 *
 * ARENA RULE (`clampPositions`), positions are fighter centres, `fighterWidth` is the body width:
 *   1. each x is clamped to [fighterWidth / 2, arenaWidth - fighterWidth / 2];
 *   2. the player stays left of the enemy with at least `fighterWidth` between the centres
 *      (no overlap, no crossing). If the gap is smaller, the player yields: player.x becomes
 *      enemy.x - fighterWidth; if that falls below the left bound the player is placed at the
 *      left bound and the enemy at left bound + fighterWidth.
 *   The rule uses x only and ignores `y`, so an airborne fighter cannot pass through the other
 *   fighter, and the side order never changes (Req 21.21). `minSpacing` is arena room only (Req 23.5)
 *   and is not used here.
 */

import { MAX_HEALTH, playerAttackSpec } from './config';
import type {
  AttackInstance,
  AttackKind,
  AttackSpec,
  Fighter,
  HeldKeys,
  PlayerAttackConfig,
  UnknownOpponentConfig,
} from './config';

export type MoveDirection = -1 | 0 | 1;

/** What a fighter wants to do this tick, after the input rules have been applied. */
export interface FighterIntent {
  move: MoveDirection;
  block: boolean;
  attack: AttackKind | null;
  /** Batch 08-A: start a jump. Absent or false for the enemy, which never jumps. */
  jump?: boolean;
}

export interface PlayerIntentResult extends FighterIntent {
  jump: boolean;
  /** Held `quick` of this tick, to store as the next `prevQuick`. */
  prevQuick: boolean;
  /** Held `heavy` of this tick, to store as the next `prevHeavy`. */
  prevHeavy: boolean;
  /** Held `jump` (W) of this tick, to store as the next `prevJump`. */
  prevJump: boolean;
}

export interface StepFighterOptions {
  /** Attack timings by kind. Default: `config.playerAttacks`. */
  timings?: Record<AttackKind, PlayerAttackConfig>;
  /** Units per tick. Default: `config.moveSpeed`. */
  speed?: number;
  /**
   * Spec snapshotted onto a newly committed attack (Batch 08-A). Default: `playerAttackSpec` when no custom
   * `timings` are given (the player); no spec otherwise (the engine passes `enemyAttackSpec` for the enemy).
   */
  spec?: AttackSpec;
  /** Marks the new attack instance as a counter (set by the engine from `consumeCounterOnCommit`). */
  counter?: boolean;
  /**
   * Skips the vertical step: an airborne fighter keeps `y`, `vy`, and `airborne` unchanged (the engine freezes
   * airborne fighters during an Enemy_Phase transition and the Reveal_Event). Horizontal movement and timers
   * still run. A grounded fighter is unaffected.
   */
  freezeVertical?: boolean;
}

export interface StepFighterResult {
  fighter: Fighter;
  /** Next free attack instance id. Incremented only when an attack starts. */
  attackIdSeq: number;
}

type ArenaConfig = Pick<UnknownOpponentConfig, 'arenaWidth' | 'fighterWidth'>;

/** A fresh grounded idle fighter at full health, with every vertical field present. */
export function newFighter(x: number, facing: 1 | -1): Fighter {
  return {
    x,
    facing,
    health: MAX_HEALTH,
    mode: 'idle',
    modeTicks: 0,
    y: 0,
    vy: 0,
    airborne: false,
    landingTicksLeft: 0,
  };
}

/** An all-false snapshot. The controller uses it on pause, blur, hidden, retry, and exit (Req 21.8, 21.25). */
export function releasedKeys(): HeldKeys {
  return { left: false, right: false, jump: false, quick: false, heavy: false, block: false };
}

/** True when the fighter may take movement, block, and attack input (Req 21.9, 21.10). */
export function canAct(fighter: Pick<Fighter, 'mode'>): boolean {
  return fighter.mode === 'idle' || fighter.mode === 'moving' || fighter.mode === 'blocking';
}

/**
 * Turns one held-key snapshot into an intent for the player. When the fighter cannot act, the
 * intent is idle (move 0, no block, no attack, no jump) and nothing is queued, but the prev flags
 * still follow the held keys. An airborne fighter only keeps horizontal movement.
 */
export function resolvePlayerIntent(
  held: HeldKeys,
  prevQuick: boolean,
  prevHeavy: boolean,
  fighter: Pick<Fighter, 'mode'> & Partial<Pick<Fighter, 'airborne'>>,
  prevJump = false,
): PlayerIntentResult {
  const next = { prevQuick: held.quick, prevHeavy: held.heavy, prevJump: held.jump };
  if (!canAct(fighter)) {
    return { move: 0, block: false, attack: null, jump: false, ...next };
  }
  const rawMove = ((held.right ? 1 : 0) - (held.left ? 1 : 0)) as MoveDirection;
  if (fighter.airborne === true) {
    return { move: rawMove, block: false, attack: null, jump: false, ...next };
  }
  const quickPress = held.quick && !prevQuick;
  const heavyPress = held.heavy && !prevHeavy;
  let attack: AttackKind | null = null;
  if (quickPress || heavyPress) {
    attack = held.heavy ? 'heavy' : 'quick';
  }
  const jumpPress = held.jump && !prevJump;
  const jump = jumpPress && attack === null && !held.block && (fighter.mode === 'idle' || fighter.mode === 'moving');
  const move = (held.block ? 0 : rawMove) as MoveDirection;
  return { move, block: held.block, attack, jump, ...next };
}

function clampX(x: number, config: ArenaConfig): number {
  const half = config.fighterWidth / 2;
  return Math.min(Math.max(x, half), config.arenaWidth - half);
}

/** Horizontal step of an actionable fighter: idle when still, moving otherwise. */
function moved(
  fighter: Fighter,
  move: MoveDirection,
  speed: number,
  config: ArenaConfig,
): Fighter {
  if (move === 0) return { ...fighter, mode: 'idle', modeTicks: 0 };
  return { ...fighter, x: clampX(fighter.x + move * speed, config), mode: 'moving', modeTicks: 0 };
}

/**
 * One vertical step for an airborne fighter (see VERTICAL PHYSICS in the header). Grounded fighters
 * are returned unchanged. A fighter missing the vertical fields (a partial test literal) is treated as grounded.
 */
function stepVertical(fighter: Fighter, config: Pick<UnknownOpponentConfig, 'gravity' | 'landingRecoveryTicks'>): Fighter {
  if (fighter.airborne !== true) return fighter;
  const y = fighter.y + fighter.vy;
  const vy = fighter.vy - config.gravity;
  if (y > 0) return { ...fighter, y, vy };
  const grounded: Fighter = { ...fighter, y: 0, vy: 0, airborne: false };
  if (fighter.mode === 'idle' || fighter.mode === 'moving') {
    return {
      ...grounded,
      mode: 'landing',
      modeTicks: config.landingRecoveryTicks,
      landingTicksLeft: config.landingRecoveryTicks,
    };
  }
  return grounded;
}

/**
 * Advances one fighter by one tick. See the header for the timer convention.
 * Movement is clamped to the arena; the no-crossing rule is applied by `clampPositions`.
 */
export function stepFighter(
  fighter: Fighter,
  intent: FighterIntent,
  config: UnknownOpponentConfig,
  attackIdSeq: number,
  options: StepFighterOptions = {},
): StepFighterResult {
  const timings = options.timings ?? config.playerAttacks;
  const speed = options.speed ?? config.moveSpeed;
  const vertical = (f: Fighter): Fighter => (options.freezeVertical === true ? f : stepVertical(f, config));

  if (!canAct(fighter)) {
    return { fighter: vertical(advanceTimed(fighter, timings)), attackIdSeq };
  }

  // Airborne and actionable (mode idle or moving): horizontal movement only, no attack, block, or jump.
  if (fighter.airborne === true) {
    return { fighter: vertical(moved(fighter, intent.move, speed, config)), attackIdSeq };
  }

  if (intent.attack !== null) {
    const t = timings[intent.attack];
    const spec = options.spec ?? (options.timings === undefined ? playerAttackSpec(config, intent.attack) : undefined);
    const instance: AttackInstance = { id: attackIdSeq, kind: intent.attack, resolved: false };
    if (spec !== undefined) instance.spec = { ...spec };
    if (options.counter === true) instance.counter = true;
    return {
      fighter: {
        ...fighter,
        mode: 'windup',
        modeTicks: t.windup,
        attack: instance,
      },
      attackIdSeq: attackIdSeq + 1,
    };
  }

  if (intent.block) {
    return { fighter: { ...fighter, mode: 'blocking', modeTicks: 0 }, attackIdSeq };
  }

  if (intent.jump === true && (fighter.mode === 'idle' || fighter.mode === 'moving')) {
    const takeOff: Fighter = {
      ...moved(fighter, intent.move, speed, config),
      vy: config.jumpVelocity,
      airborne: true,
    };
    return { fighter: stepVertical(takeOff, config), attackIdSeq };
  }

  return { fighter: moved(fighter, intent.move, speed, config), attackIdSeq };
}

function advanceTimed(fighter: Fighter, timings: Record<AttackKind, PlayerAttackConfig>): Fighter {
  const left = fighter.modeTicks - 1;
  if (left > 0) {
    return fighter.mode === 'landing'
      ? { ...fighter, modeTicks: left, landingTicksLeft: left }
      : { ...fighter, modeTicks: left };
  }

  const kind = fighter.attack?.kind;
  if (fighter.mode === 'windup' && kind !== undefined) {
    return { ...fighter, mode: 'active', modeTicks: timings[kind].active };
  }
  if (fighter.mode === 'active' && kind !== undefined) {
    // A blocked player attack extends this Recovery once by `recoveryBonus` (set by the damage module).
    return { ...fighter, mode: 'recovery', modeTicks: timings[kind].recovery + (fighter.attack?.recoveryBonus ?? 0) };
  }
  // End of recovery, hit-stun, or landing (or an attack mode without an attack): back to idle.
  const { attack: _attack, ...rest } = fighter;
  return { ...rest, mode: 'idle', modeTicks: 0, landingTicksLeft: 0 };
}

/**
 * Keeps both fighters inside the arena and the player left of the enemy with at least
 * `fighterWidth` between centres. See the header for the exact rule.
 */
export function clampPositions(
  player: Fighter,
  enemy: Fighter,
  config: ArenaConfig,
): { player: Fighter; enemy: Fighter } {
  const half = config.fighterWidth / 2;
  const minX = half;
  let px = clampX(player.x, config);
  let ex = clampX(enemy.x, config);
  if (ex - px < config.fighterWidth) {
    px = ex - config.fighterWidth;
    if (px < minX) {
      px = minX;
      ex = minX + config.fighterWidth;
    }
  }
  return {
    player: px === player.x ? player : { ...player, x: px },
    enemy: ex === enemy.x ? enemy : { ...enemy, x: ex },
  };
}
