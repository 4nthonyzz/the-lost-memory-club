/**
 * UNKNOWN OPPONENT snapshot-based damage resolution (Req 22.1 to 22.8, 22.13, 22.17 to 22.32, 23.21 to 23.25).
 * Pure module: no React, DOM, randomness, clocks, or storage. Inputs are never mutated.
 *
 * ATTACK SPEC. Every committed attack instance carries `attack.spec` (an `AttackSpec`, resolved once at commit
 * time and never replaced). When a legacy instance has no spec, `specOf` derives one from the config: the
 * player uses `playerAttackSpec` (STANDARD, damage 3 / 8) and the enemy uses `enemyAttackSpec` for the phase
 * of the snapshot (`kind` quick or heavy; low and high must carry an explicit spec).
 *
 * HIT TEST (design.md "Hit test"). An unresolved instance in mode 'active' hits when BOTH hold:
 *   - horizontal: |attacker.x - defender.x| <= spec.range  (center to center, inclusive, fighter width ignored);
 *   - vertical: the defender extent [y, y + fighterHeight] and the band [bandMin, bandMax] overlap as OPEN
 *     intervals: y < bandMax && y + fighterHeight > bandMin.
 * UNITS. `Fighter.y` is an integer in sub-units (`physicsScale` sub-units per arena unit, "tenths" with the
 * defaults). Bands and `fighterHeight` are in arena units. The comparison is done in sub-units, with the band
 * and the height multiplied by `physicsScale`, so there is no division and no float drift. With the defaults:
 * STANDARD (0 to 100) is hit at any y < 100 units, LOW (0 to 24) only while y < 24 units (240 sub-units), and
 * HIGH (130 to 200) never while grounded and only while y > 30 units (301 sub-units and above).
 *
 * BLOCKING. A defender blocks only when it is grounded (not airborne), its mode is 'blocking' in the pre-damage
 * snapshot, and it faces the attacker. The visible Enemy_Block is the enemy mode 'blocking', so it needs no
 * separate flag and can never be invisible immunity (Req 23.18). A defender in 'recovery' or 'landing' (or any
 * other mode) gets no block bonus (Req 22.7). LOW stays blockable by a grounded blocking defender.
 *
 * RULES (applied per hit):
 *   - unblocked: `spec.damage` and hit-stun `spec.hitStun` (quick 10 / heavy 18), interrupting a windup;
 *   - unblocked COUNTER (player attack flagged `counter`): damage = floor(spec.damage * counterMultiplierTenths / 10)
 *     (player quick 6, heavy 15 with the Batch 08-A.1 defaults); a blocked or missed counter has no bonus;
 *   - blocked quick: 0 damage and NO hit-stun (Req 22.3, 22.5);
 *   - blocked heavy, low, high: chip = floor(damage * percent / 100) with `playerChipPercent` for a PLAYER attacker
 *     and `chipPercent` for an ENEMY attacker, and a block stun of `blockStunTicks`;
 *   - a PLAYER attack blocked by the enemy gets `blockedRecoveryPenaltyTicks` once (see BLOCKED PENALTY).
 * Each attack instance hits at most once: `attack.resolved` is set on the attacker when its hit lands
 * (Req 22.13). Health is floored at 0 here; phase clamps and death resolution belong to the engine.
 *
 * BLOCKED PENALTY. Hits only land in mode 'active', so the penalty always extends the UPCOMING Recovery. The
 * attacker's `attack.recoveryBonus` is set to `blockedRecoveryPenaltyTicks` when the instance resolves as blocked;
 * `stepFighter` adds it when the active mode ends. Instances resolve once, so the penalty is applied once.
 * If the attacker is itself put in hit-stun on the same tick its attack is cleared and the penalty is moot.
 *
 * COUNTER WINDOW. `applyDamageEvents` reports `openCounter` (a real enemy attack instance was blocked by the
 * player this tick). The engine opens the window with `openCounterWindow`. The pure helpers below carry the
 * window as a plain number of ticks left (0 = closed); the engine owns the state field (task 4.18 wires it).
 */

import {
  chipOf,
  counterDamage,
  enemyAttackSpec,
  hitStunTicksOf,
  playerAttackSpec,
  playerChipOf,
  type AttackCategory,
  type AttackSpec,
  type EnemyPhase,
  type Fighter,
  type HitEvent,
  type UnknownOpponentConfig,
} from './config';

export type Side = 'player' | 'enemy';

/** Pre-damage snapshot S0 (Req 22.19). */
export interface DamageSnapshot {
  player: Fighter;
  enemy: Fighter;
  phase: EnemyPhase;
  /** True during the Reveal_Event: no damage to either Fighter (Req 25.7). */
  revealActive: boolean;
}

/** One landed hit. Extends the renderer-facing `HitEvent` with what `applyDamageEvents` needs. */
export interface DamageEvent extends HitEvent {
  attacker: Side;
  /** Id of the attacker's attack instance (unique per attacker). */
  attackId: number;
  /** Vertical category of the attack that hit. */
  category: AttackCategory;
  /** True when this hit carried the counter bonus (player counter that landed unblocked). */
  counter: boolean;
  /** True when the hit was blocked and still dealt chip damage (amount > 0). */
  chip: boolean;
  /** Health to remove from the target (0 for a fully blocked quick hit). */
  amount: number;
  /** True when the target enters hit-stun or block stun (every hit except a fully blocked quick hit). */
  hitStun: boolean;
}

export interface DamageState {
  player: Fighter;
  enemy: Fighter;
}

export interface DamageResult extends DamageState {
  /** Canonically ordered renderer events, ready for `lastHitEvents`. */
  hitEvents: HitEvent[];
  /** Total health removed this tick (before the floor at 0), per target. */
  damageTaken: { player: number; enemy: number };
  /** Hits the enemy took with amount > 0, for the Enemy_Block hit counter (Req 23.17). */
  enemyHitsTaken: number;
  /** True when the player blocked an actual enemy attack instance this tick (opens the Counter_Window). */
  openCounter: boolean;
}

type DamageConfig = Pick<
  UnknownOpponentConfig,
  | 'attacks'
  | 'damage'
  | 'playerAttacks'
  | 'chipPercent'
  | 'playerChipPercent'
  | 'quickHitStunTicks'
  | 'heavyHitStunTicks'
  | 'blockStunTicks'
  | 'blockedRecoveryPenaltyTicks'
  | 'counterMultiplierTenths'
  | 'entityRangeMultiplier'
  | 'entityWindupIncrease'
  | 'verticalBands'
  | 'physicsScale'
  | 'fighterHeight'
>;

const SIDES: readonly Side[] = ['player', 'enemy'];

function other(side: Side): Side {
  return side === 'player' ? 'enemy' : 'player';
}

/** The defender faces the attacker (equal x counts as facing). */
function isFacing(defender: Fighter, attacker: Fighter): boolean {
  const dx = attacker.x - defender.x;
  if (dx === 0) return true;
  return (dx > 0 ? 1 : -1) === defender.facing;
}

/** The committed spec of an attack instance, or a config-derived one for a legacy instance without a spec. */
function specOf(config: DamageConfig, side: Side, phase: EnemyPhase, attack: NonNullable<Fighter['attack']>): AttackSpec {
  if (attack.spec !== undefined) return attack.spec;
  return side === 'enemy' ? enemyAttackSpec(config, phase, attack.kind) : playerAttackSpec(config, attack.kind);
}

/**
 * Open-interval vertical overlap of the target extent `[y, y + fighterHeight]` with the band
 * `[bandMin, bandMax]`. `y` is in sub-units, the band and the height in arena units (see UNITS above).
 */
export function verticalIntersects(
  config: Pick<UnknownOpponentConfig, 'physicsScale' | 'fighterHeight'>,
  ySubUnits: number,
  bandMin: number,
  bandMax: number,
): boolean {
  const y = typeof ySubUnits === 'number' ? ySubUnits : 0;
  const scale = config.physicsScale;
  return y < bandMax * scale && y + config.fighterHeight * scale > bandMin * scale;
}

/**
 * Computes every hit of this tick from the single pre-damage snapshot. Both directions use the same
 * snapshot, so the result never depends on evaluation order. Returns no events during the reveal.
 */
export function collectDamageEvents(snapshot: DamageSnapshot, config: DamageConfig): DamageEvent[] {
  if (snapshot.revealActive) return [];
  const events: DamageEvent[] = [];
  for (const side of SIDES) {
    const attacker = snapshot[side];
    const attack = attacker.attack;
    if (attacker.mode !== 'active' || attack === undefined || attack.resolved) continue;
    const targetSide = other(side);
    const defender = snapshot[targetSide];
    const spec = specOf(config, side, snapshot.phase, attack);
    const distance = Math.abs(attacker.x - defender.x);
    if (distance > spec.range) continue;
    if (!verticalIntersects(config, defender.y, spec.bandMin, spec.bandMax)) continue;

    const blocked = defender.mode === 'blocking' && defender.airborne !== true && isFacing(defender, attacker);
    const counterFlag = side === 'player' && attack.counter === true;
    let amount: number;
    if (blocked) {
      // Batch 08-A.1: the chip percent depends on the ATTACKER (player 10 percent, enemy 20 percent by default).
      amount =
        spec.kind === 'quick' ? 0 : side === 'player' ? playerChipOf(config, spec.damage) : chipOf(config, spec.damage);
    } else {
      amount = counterFlag ? counterDamage(config, spec.damage) : spec.damage;
    }
    events.push({
      target: targetSide,
      kind: spec.kind,
      blocked,
      attacker: side,
      attackId: attack.id,
      category: spec.category,
      counter: counterFlag && !blocked,
      chip: blocked && amount > 0,
      amount,
      hitStun: !(blocked && spec.kind === 'quick'),
    });
  }
  return events;
}

function compareEvents(a: DamageEvent, b: DamageEvent): number {
  if (a.target !== b.target) return a.target < b.target ? -1 : 1;
  if (a.attacker !== b.attacker) return a.attacker < b.attacker ? -1 : 1;
  if (a.attackId !== b.attackId) return a.attackId - b.attackId;
  if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1;
  if (a.category !== b.category) return a.category < b.category ? -1 : 1;
  if (a.amount !== b.amount) return a.amount - b.amount;
  if (a.blocked !== b.blocked) return a.blocked ? 1 : -1;
  if (a.counter !== b.counter) return a.counter ? 1 : -1;
  if (a.chip !== b.chip) return a.chip ? 1 : -1;
  if (a.hitStun !== b.hitStun) return a.hitStun ? 1 : -1;
  return 0;
}

/**
 * Applies all events together. The outcome of each Fighter is a function of the SET of events (sums per
 * target, any-hit-stun per target, resolved marks per attacker), so event order cannot change it.
 * Duplicate events of one attack instance are collapsed (single hit per instance), and events whose
 * attack instance is already resolved on the attacker are ignored.
 */
export function applyDamageEvents(state: DamageState, events: readonly DamageEvent[], config: DamageConfig): DamageResult {
  const sorted = [...events].sort(compareEvents);
  const seen = new Set<string>();
  const accepted: DamageEvent[] = [];
  for (const e of sorted) {
    const key = `${e.attacker}:${e.attackId}`;
    if (seen.has(key)) continue;
    const attack = state[e.attacker].attack;
    if (attack !== undefined && attack.id === e.attackId && attack.resolved) continue;
    seen.add(key);
    accepted.push(e);
  }

  const damageTaken = { player: 0, enemy: 0 };
  const stunTicks = { player: 0, enemy: 0 };
  const landed = { player: new Set<number>(), enemy: new Set<number>() };
  /** Player attack instances that were blocked by the enemy (they receive the Recovery penalty). */
  const blockedPlayerAttacks = new Set<number>();
  for (const e of accepted) {
    damageTaken[e.target] += e.amount;
    if (e.hitStun) {
      // A blocked hit stuns for `blockStunTicks`, an unblocked hit for the hit-stun of its kind (Req 22.5).
      const ticks = e.blocked ? config.blockStunTicks : hitStunTicksOf(config, e.kind);
      stunTicks[e.target] = Math.max(stunTicks[e.target], ticks);
    }
    landed[e.attacker].add(e.attackId);
    if (e.attacker === 'player' && e.blocked) blockedPlayerAttacks.add(e.attackId);
  }

  const next = {} as DamageState;
  for (const side of SIDES) {
    const f = state[side];
    let attack = f.attack ? { ...f.attack } : undefined;
    if (attack !== undefined && landed[side].has(attack.id)) {
      attack = { ...attack, resolved: true };
      if (side === 'player' && blockedPlayerAttacks.has(attack.id)) {
        // Added once: the instance resolves once, and `stepFighter` reads it when entering Recovery.
        attack.recoveryBonus = (attack.recoveryBonus ?? 0) + config.blockedRecoveryPenaltyTicks;
      }
    }
    let updated: Fighter = {
      ...f,
      health: Math.max(0, f.health - damageTaken[side]),
      ...(attack !== undefined ? { attack } : {}),
    };
    if (stunTicks[side] > 0) {
      updated = { ...updated, mode: 'hitstun', modeTicks: stunTicks[side] };
      delete updated.attack;
    }
    next[side] = updated;
  }

  return {
    player: next.player,
    enemy: next.enemy,
    hitEvents: accepted.map(({ target, kind, blocked }) => ({ target, kind, blocked })),
    damageTaken,
    enemyHitsTaken: accepted.filter((e) => e.target === 'enemy' && e.amount > 0).length,
    openCounter: accepted.some((e) => e.attacker === 'enemy' && e.target === 'player' && e.blocked),
  };
}

// ---------------------------------------------------------------------------
// Counter_Window helpers (pure; the window is a number of ticks left, 0 = closed)
// ---------------------------------------------------------------------------

/** Opens (or reopens, never stacking) the window for `counterWindowTicks`. Call only when `openCounter` is true. */
export function openCounterWindow(config: Pick<UnknownOpponentConfig, 'counterWindowTicks'>): number {
  return config.counterWindowTicks;
}

/** Counts the window down by one tick, never below 0. */
export function tickCounterWindow(ticksLeft: number): number {
  return ticksLeft > 0 ? ticksLeft - 1 : 0;
}

/**
 * Consumes the window when the player commits an attack. While `ticksLeft > 0` the committed instance is flagged
 * `counter` and the window closes in the same tick; otherwise nothing changes. Without a commit nothing changes.
 */
export function consumeCounterOnCommit(
  ticksLeft: number,
  committed: boolean,
): { ticksLeft: number; counter: boolean } {
  if (committed && ticksLeft > 0) return { ticksLeft: 0, counter: true };
  return { ticksLeft: ticksLeft > 0 ? ticksLeft : 0, counter: false };
}

/** Closes the window (Enemy_Phase transition start, Reveal_Event start, retry). */
export function clearCounter(): number {
  return 0;
}
