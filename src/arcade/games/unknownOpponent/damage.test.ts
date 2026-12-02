import { describe, expect, it } from 'vitest';
import {
  DEFAULT_UNKNOWN_OPPONENT_CONFIG as CFG,
  chipDamage,
  effectiveAttack,
  enemyAttackSpec,
  playerAttackSpec,
  type EnemyAttackId,
  type AttackKind,
  type EnemyPhase,
  type Fighter,
  type FighterMode,
} from './config';
import {
  applyDamageEvents,
  clearCounter,
  collectDamageEvents,
  consumeCounterOnCommit,
  openCounterWindow,
  tickCounterWindow,
  verticalIntersects,
  type DamageEvent,
  type DamageSnapshot,
} from './damage';
import { stepFighter } from './fighter';

const RUNS = 100;

/** Small deterministic PRNG (mulberry32) so every run is seeded and reproducible. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const int = (r: () => number, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));

function fighter(over: Partial<Fighter> = {}): Fighter {
  return { x: 100, facing: 1, health: 100, mode: 'idle', modeTicks: 0, y: 0, vy: 0, airborne: false, landingTicksLeft: 0, ...over };
}
function attacker(kind: AttackKind, over: Partial<Fighter> = {}, id = 1, resolved = false): Fighter {
  return fighter({ mode: 'active', modeTicks: 4, attack: { id, kind, resolved }, ...over });
}
/** Player at x=100 facing right, enemy at x=100+d facing left. */
function snap(player: Fighter, enemy: Fighter, phase: EnemyPhase = 'stranger', revealActive = false): DamageSnapshot {
  return { player, enemy, phase, revealActive };
}
const mkEnemy = (d: number, over: Partial<Fighter> = {}) => fighter({ x: 100 + d, facing: -1, ...over });
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function permutations<T>(list: T[]): T[][] {
  if (list.length <= 1) return [list];
  return list.flatMap((item, i) =>
    permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [item, ...rest]),
  );
}

describe('collectDamageEvents', () => {
  it('player quick and heavy deal the configured damage (4 and 10) when unblocked, with hit-stun', () => {
    const q = collectDamageEvents(snap(attacker('quick'), mkEnemy(30)), CFG);
    expect(q).toEqual([
      {
        target: 'enemy',
        kind: 'quick',
        blocked: false,
        attacker: 'player',
        attackId: 1,
        category: 'standard',
        counter: false,
        chip: false,
        amount: CFG.damage.quick,
        hitStun: true,
      },
    ]);
    const h = collectDamageEvents(snap(attacker('heavy'), mkEnemy(30)), CFG);
    expect(h[0].amount).toBe(CFG.damage.heavy);
  });

  it('enemy quick deals 6 and heavy deals 12 from the attack table', () => {
    const eq = collectDamageEvents(snap(fighter(), mkEnemy(30, attacker('quick', { facing: -1 }, 5))), CFG);
    expect(eq[0]).toMatchObject({ attacker: 'enemy', target: 'player', amount: 6 });
    const eh = collectDamageEvents(snap(fighter(), mkEnemy(30, attacker('heavy', { facing: -1 }, 5))), CFG);
    expect(eh[0]).toMatchObject({ attacker: 'enemy', target: 'player', amount: 12 });
  });

  it('range boundary: in range at distance == range, out at range + 1', () => {
    for (const phase of ['stranger', 'entity'] as EnemyPhase[]) {
      for (const kind of ['quick', 'heavy'] as AttackKind[]) {
        const range = effectiveAttack(CFG, phase, kind).range;
        const at = snap(fighter(), mkEnemy(range, { mode: 'active', attack: { id: 7, kind, resolved: false } }), phase);
        const out = snap(fighter(), mkEnemy(range + 1, { mode: 'active', attack: { id: 7, kind, resolved: false } }), phase);
        expect(collectDamageEvents(at, CFG)).toHaveLength(1);
        expect(collectDamageEvents(out, CFG)).toHaveLength(0);
      }
    }
  });

  it('player range ignores the Entity multiplier', () => {
    const range = CFG.attacks.heavy.range;
    const inRange = snap(attacker('heavy'), mkEnemy(range), 'entity');
    const outRange = snap(attacker('heavy'), mkEnemy(range + 1), 'entity');
    expect(collectDamageEvents(inRange, CFG)).toHaveLength(1);
    expect(collectDamageEvents(outRange, CFG)).toHaveLength(0);
  });

  it('produces no event for a resolved attack instance, a non-active mode, or during the reveal', () => {
    expect(collectDamageEvents(snap(attacker('quick', {}, 1, true), mkEnemy(10)), CFG)).toEqual([]);
    for (const mode of ['idle', 'moving', 'blocking', 'windup', 'recovery', 'hitstun'] as FighterMode[]) {
      const p = fighter({ mode, attack: { id: 1, kind: 'quick', resolved: false } });
      expect(collectDamageEvents(snap(p, mkEnemy(10)), CFG)).toEqual([]);
    }
    expect(collectDamageEvents(snap(attacker('heavy'), mkEnemy(10, attacker('heavy')), 'reflection', true), CFG)).toEqual([]);
  });

  it('computes both directions from the same snapshot', () => {
    const s = snap(attacker('quick'), mkEnemy(30, attacker('heavy', { x: 130, facing: -1 }, 9)));
    const events = collectDamageEvents(s, CFG);
    expect(events).toHaveLength(2);
    expect(events.find((e) => e.attacker === 'player')?.amount).toBe(CFG.damage.quick);
    expect(events.find((e) => e.attacker === 'enemy')?.amount).toBe(12);
  });

  it('does not mutate the snapshot and is deterministic', () => {
    const s = snap(attacker('heavy'), mkEnemy(30, { mode: 'blocking', facing: -1 }));
    const before = clone(s);
    const a = collectDamageEvents(s, CFG);
    const b = collectDamageEvents(s, CFG);
    expect(s).toEqual(before);
    expect(a).toEqual(b);
  });
});

describe('block rules', () => {
  it('quick fully blocked: 0 damage and no hit-stun', () => {
    const s = snap(attacker('quick'), mkEnemy(30, { mode: 'blocking', modeTicks: 20 }));
    const events = collectDamageEvents(s, CFG);
    expect(events[0]).toMatchObject({ blocked: true, amount: 0, hitStun: false });
    const r = applyDamageEvents({ player: s.player, enemy: s.enemy }, events, CFG);
    expect(r.enemy.health).toBe(100);
    expect(r.enemy.mode).toBe('blocking');
    expect(r.enemyHitsTaken).toBe(0);
    expect(r.player.attack?.resolved).toBe(true);
  });

  it('player heavy blocked: chip damage (floor(10 * 10 / 100) = 1, playerChipPercent) and a block stun', () => {
    expect(chipDamage(CFG)).toBe(1);
    const s = snap(attacker('heavy'), mkEnemy(30, { mode: 'blocking', facing: -1 }));
    const events = collectDamageEvents(s, CFG);
    expect(events[0]).toMatchObject({ blocked: true, amount: 1, hitStun: true });
    const r = applyDamageEvents({ player: s.player, enemy: s.enemy }, events, CFG);
    expect(r.enemy.health).toBe(100 - chipDamage(CFG));
    expect(r.enemy.mode).toBe('hitstun');
    expect(r.enemy.modeTicks).toBe(CFG.blockStunTicks);
  });

  it('enemy heavy blocked by the player: chip floor(12 * 20 / 100) = 2 (chipPercent, unchanged)', () => {
    const enemy = mkEnemy(30, attacker('heavy', { facing: -1 }, 5));
    const s = snap(fighter({ mode: 'blocking' }), enemy);
    const events = collectDamageEvents(s, CFG);
    expect(events[0]).toMatchObject({ attacker: 'enemy', blocked: true, amount: 2 });
  });

  it('the chip percent depends on the attacker: playerChipPercent for the player, chipPercent for the enemy', () => {
    const custom = { ...CFG, playerChipPercent: 50, chipPercent: 25 };
    const playerHit = collectDamageEvents(snap(attacker('heavy'), mkEnemy(30, { mode: 'blocking', facing: -1 })), custom);
    expect(playerHit[0].amount).toBe(Math.floor((CFG.damage.heavy * 50) / 100));
    const enemyHit = collectDamageEvents(
      snap(fighter({ mode: 'blocking' }), mkEnemy(30, attacker('heavy', { facing: -1 }, 5))),
      custom,
    );
    expect(enemyHit[0].amount).toBe(Math.floor((CFG.attacks.heavy.damage * 25) / 100));
  });

  it('Enemy_Block counts as blocking only while the enemy is in the visible blocking mode', () => {
    const blocking = snap(attacker('heavy'), mkEnemy(30, { mode: 'blocking', facing: -1 }));
    expect(collectDamageEvents(blocking, CFG)[0].blocked).toBe(true);
    // The block has ended: the enemy is idle again, so there is no immunity.
    const ended = snap(attacker('heavy'), mkEnemy(30, { mode: 'idle', facing: -1 }));
    expect(collectDamageEvents(ended, CFG)[0]).toMatchObject({ blocked: false, amount: CFG.damage.heavy });
    // Enemy_Block is subject to the same chip rule (Req 22.20).
    const quick = snap(attacker('quick'), mkEnemy(30, { mode: 'blocking', facing: -1 }));
    expect(collectDamageEvents(quick, CFG)[0].amount).toBe(0);
  });

  it('a blocking defender turned away from the attacker does not block', () => {
    const s = snap(attacker('quick'), mkEnemy(30, { mode: 'blocking', facing: 1 }));
    expect(collectDamageEvents(s, CFG)[0]).toMatchObject({ blocked: false, amount: CFG.damage.quick, hitStun: true });
  });

  it('a defender in Recovery gets no block bonus', () => {
    const s = snap(attacker('quick'), mkEnemy(30, { mode: 'recovery', modeTicks: 10 }));
    expect(collectDamageEvents(s, CFG)[0]).toMatchObject({ blocked: false, amount: CFG.damage.quick });
  });
});

describe('applyDamageEvents', () => {
  it('an unblocked hit interrupts a windup with hit-stun and clears its attack', () => {
    const windup = mkEnemy(30, { mode: 'windup', modeTicks: 9, attack: { id: 4, kind: 'heavy', resolved: false } });
    const s = snap(attacker('quick'), windup);
    const r = applyDamageEvents({ player: s.player, enemy: s.enemy }, collectDamageEvents(s, CFG), CFG);
    expect(r.enemy).toMatchObject({ health: 100 - CFG.damage.quick, mode: 'hitstun', modeTicks: CFG.quickHitStunTicks });
    expect(r.enemy.attack).toBeUndefined();
    expect(r.enemyHitsTaken).toBe(1);
    expect(r.damageTaken).toEqual({ player: 0, enemy: CFG.damage.quick });
  });

  it('health never goes below 0', () => {
    const s = snap(attacker('heavy'), mkEnemy(30, { health: 4 }));
    const r = applyDamageEvents({ player: s.player, enemy: s.enemy }, collectDamageEvents(s, CFG), CFG);
    expect(r.enemy.health).toBe(0);
    expect(r.damageTaken.enemy).toBe(CFG.damage.heavy);
  });

  it('one hit per attack instance across many active ticks', () => {
    for (let seed = 1; seed <= RUNS; seed += 1) {
      const r = rng(seed);
      const kind: AttackKind = r() < 0.5 ? 'quick' : 'heavy';
      const activeTicks = int(r, 2, 10);
      let state = { player: attacker(kind, { modeTicks: activeTicks }), enemy: mkEnemy(int(r, 0, 50), { health: 100 }) };
      let total = 0;
      for (let t = 0; t < activeTicks; t += 1) {
        // The defender recovers to idle each tick so a second hit would be possible if not guarded.
        const events = collectDamageEvents(snap(state.player, state.enemy), CFG);
        const result = applyDamageEvents(state, events, CFG);
        total += result.damageTaken.enemy;
        state = { player: result.player, enemy: { ...result.enemy, mode: 'idle', modeTicks: 0 } };
      }
      expect(total).toBe(CFG.damage[kind]);
      expect(state.player.attack?.resolved).toBe(true);
    }
  });

  it('simultaneous events are order-independent (all permutations, mirrored states)', () => {
    for (let seed = 1; seed <= RUNS; seed += 1) {
      const r = rng(seed);
      const pKind: AttackKind = r() < 0.5 ? 'quick' : 'heavy';
      const eKind: AttackKind = r() < 0.5 ? 'quick' : 'heavy';
      const d = int(r, 0, 60);
      const blockMode = (): FighterMode => (r() < 0.3 ? 'blocking' : 'active');
      const p = attacker(pKind, { mode: blockMode(), health: int(r, 0, 100) }, 1);
      const e = mkEnemy(d, attacker(eKind, { x: 100 + d, facing: -1, health: int(r, 0, 100) }, 2));
      const s = snap(p, e);
      const events = collectDamageEvents(s, CFG);
      const base = applyDamageEvents({ player: s.player, enemy: s.enemy }, events, CFG);
      for (const order of permutations(events)) {
        expect(applyDamageEvents({ player: s.player, enemy: s.enemy }, order, CFG)).toEqual(base);
      }
    }
  });

  it('a Fighter hit this tick still deals its scheduled damage (mutual hit)', () => {
    const s = snap(attacker('quick'), mkEnemy(30, attacker('heavy', { x: 130, facing: -1 }, 2)));
    const r = applyDamageEvents({ player: s.player, enemy: s.enemy }, collectDamageEvents(s, CFG), CFG);
    expect(r.player.health).toBe(100 - CFG.attacks.heavy.damage);
    expect(r.enemy.health).toBe(100 - CFG.damage.quick);
    expect(r.player.mode).toBe('hitstun');
    expect(r.enemy.mode).toBe('hitstun');
  });

  it('collapses duplicate events of one attack instance', () => {
    const s = snap(attacker('heavy'), mkEnemy(30));
    const [e] = collectDamageEvents(s, CFG);
    const r = applyDamageEvents({ player: s.player, enemy: s.enemy }, [e, { ...e }], CFG);
    expect(r.enemy.health).toBe(100 - CFG.damage.heavy);
  });

  it('does not mutate its inputs and is deterministic', () => {
    for (let seed = 1; seed <= RUNS; seed += 1) {
      const r = rng(seed);
      const s = snap(attacker(r() < 0.5 ? 'quick' : 'heavy'), mkEnemy(int(r, 0, 90), { health: int(r, 0, 100) }));
      const events = collectDamageEvents(s, CFG);
      const state = { player: s.player, enemy: s.enemy };
      const stateBefore = clone(state);
      const eventsBefore = clone(events);
      const a = applyDamageEvents(state, events, CFG);
      const b = applyDamageEvents(state, events, CFG);
      expect(state).toEqual(stateBefore);
      expect(events).toEqual(eventsBefore);
      expect(a).toEqual(b);
      expect(Number.isInteger(a.enemy.health) && a.enemy.health >= 0 && a.enemy.health <= 100).toBe(true);
    }
  });

  it('property: a quick attack on a facing blocker never reduces health', () => {
    for (let seed = 1; seed <= RUNS; seed += 1) {
      const r = rng(seed);
      const d = int(r, 0, 60);
      const s = snap(attacker('quick'), mkEnemy(d, { mode: 'blocking', health: int(r, 1, 100) }));
      const res = applyDamageEvents({ player: s.player, enemy: s.enemy }, collectDamageEvents(s, CFG), CFG);
      expect(res.enemy.health).toBe(s.enemy.health);
    }
  });

  it('property: a heavy attack on a facing blocker removes exactly the chip amount', () => {
    for (let seed = 1; seed <= RUNS; seed += 1) {
      const r = rng(seed);
      const health = int(r, 3, 100);
      const s = snap(attacker('heavy'), mkEnemy(int(r, 0, 80), { mode: 'blocking', health }));
      const res = applyDamageEvents({ player: s.player, enemy: s.enemy }, collectDamageEvents(s, CFG), CFG);
      expect(res.enemy.health).toBe(health - chipDamage(CFG));
    }
  });

  it('no damage and no state change during the reveal', () => {
    const s = snap(attacker('heavy'), mkEnemy(10), 'reflection', true);
    const events: DamageEvent[] = collectDamageEvents(s, CFG);
    const r = applyDamageEvents({ player: s.player, enemy: s.enemy }, events, CFG);
    expect(r.enemy).toEqual(s.enemy);
    expect(r.player).toEqual(s.player);
    expect(r.hitEvents).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Batch 08-A: attack categories, vertical hitboxes, block penalty, counter window
// ---------------------------------------------------------------------------

/** An active enemy attack of any id at x=130 facing the player at x=100 (distance 30, inside every range). */
function enemyStrike(id: EnemyAttackId, over: Partial<Fighter> = {}, phase: EnemyPhase = 'stranger', attackId = 5): Fighter {
  const spec = enemyAttackSpec(CFG, phase, id);
  return fighter({
    x: 130,
    facing: -1,
    mode: 'active',
    modeTicks: 4,
    attack: { id: attackId, kind: spec.kind, resolved: false, spec },
    ...over,
  });
}
/** A player at x=100 at height `y` sub-units (airborne when y > 0). */
function playerAt(y: number, over: Partial<Fighter> = {}): Fighter {
  return fighter({ y, vy: y > 0 ? 1 : 0, airborne: y > 0, ...over });
}
const hits = (id: EnemyAttackId, y: number, over: Partial<Fighter> = {}) =>
  collectDamageEvents(snap(playerAt(y, over), enemyStrike(id)), CFG).length === 1;

/** A committed player attack (through the real commit) that is then moved to its active mode. */
function committedPlayerAttack(kind: AttackKind, counter: boolean): Fighter {
  const intent = { move: 0 as const, block: false, attack: kind };
  const committed = stepFighter(fighter(), intent, CFG, 1, counter ? { counter: true } : {}).fighter;
  return { ...committed, mode: 'active', modeTicks: 1 };
}

describe('vertical intersection (open interval, sub-units)', () => {
  it('verticalIntersects uses open intervals at the band edges', () => {
    // HIGH band 130 to 200, fighterHeight 100: top of the extent is y + 1000 sub-units against 1300.
    expect(verticalIntersects(CFG, 300, 130, 200)).toBe(false);
    expect(verticalIntersects(CFG, 301, 130, 200)).toBe(true);
    // LOW band 0 to 24: y must be strictly below 240 sub-units.
    expect(verticalIntersects(CFG, 239, 0, 24)).toBe(true);
    expect(verticalIntersects(CFG, 240, 0, 24)).toBe(false);
  });

  it('table: STANDARD hits grounded and airborne, LOW only below 24 units, HIGH only above 30 units', () => {
    const ys = [0, 1, 100, 239, 240, 241, 299, 300, 301, 302, 500, 855];
    for (const y of ys) {
      expect(hits('quick', y)).toBe(true);
      expect(hits('heavy', y)).toBe(true);
      expect(hits('low', y)).toBe(y < 240);
      expect(hits('high', y)).toBe(y > 300);
    }
  });

  it('LOW is blockable by a grounded blocking player', () => {
    const e = collectDamageEvents(snap(playerAt(0, { mode: 'blocking' }), enemyStrike('low')), CFG);
    expect(e[0]).toMatchObject({ blocked: true, category: 'low', amount: 1, chip: true });
  });

  it('HIGH never hits a grounded standing or blocking player', () => {
    expect(hits('high', 0)).toBe(false);
    expect(hits('high', 0, { mode: 'blocking' })).toBe(false);
  });

  it('an airborne fighter never blocks, even with a stale blocking mode', () => {
    const e = collectDamageEvents(snap(playerAt(400, { mode: 'blocking' }), enemyStrike('high')), CFG);
    expect(e[0]).toMatchObject({ blocked: false, category: 'high', amount: 10 });
  });

  it('a player in landing is grounded, can be hit, and cannot block', () => {
    const e = collectDamageEvents(snap(playerAt(0, { mode: 'landing', modeTicks: 3, landingTicksLeft: 3 }), enemyStrike('low')), CFG);
    expect(e[0]).toMatchObject({ blocked: false, amount: 8 });
  });

  it('player attacks are STANDARD and hit the enemy at any height below the extent top', () => {
    const e = collectDamageEvents(snap(attacker('quick'), mkEnemy(30, { y: 400, airborne: true, vy: 1 })), CFG);
    expect(e[0]).toMatchObject({ category: 'standard', amount: CFG.damage.quick });
  });
});

describe('blocked hits and block stun', () => {
  it('chip amounts: heavy 2, low 1, high 2 (floor(damage * 20 / 100))', () => {
    const chip = (id: EnemyAttackId) =>
      collectDamageEvents(snap(playerAt(0, { mode: 'blocking' }), enemyStrike(id)), CFG)[0].amount;
    expect(chip('heavy')).toBe(2);
    expect(chip('low')).toBe(1);
    expect(chip('quick')).toBe(0);
    const high = collectDamageEvents(snap(playerAt(0), enemyStrike('high')), CFG);
    expect(high).toEqual([]);
  });

  it('a blocked heavy leaves block stun only; a blocked quick leaves none', () => {
    const player = playerAt(0, { mode: 'blocking' });
    const heavy = snap(player, enemyStrike('heavy'));
    const rh = applyDamageEvents({ player, enemy: heavy.enemy }, collectDamageEvents(heavy, CFG), CFG);
    expect(rh.player).toMatchObject({ health: 98, mode: 'hitstun', modeTicks: CFG.blockStunTicks });
    const quick = snap(player, enemyStrike('quick'));
    const rq = applyDamageEvents({ player, enemy: quick.enemy }, collectDamageEvents(quick, CFG), CFG);
    expect(rq.player).toMatchObject({ health: 100, mode: 'blocking' });
  });

  it('an unblocked hit uses hit-stun by kind: quick 10, heavy 18', () => {
    const run = (id: EnemyAttackId) => {
      const s = snap(playerAt(0), enemyStrike(id));
      return applyDamageEvents({ player: s.player, enemy: s.enemy }, collectDamageEvents(s, CFG), CFG).player.modeTicks;
    };
    expect(run('quick')).toBe(CFG.quickHitStunTicks);
    expect(run('heavy')).toBe(CFG.heavyHitStunTicks);
    expect(run('low')).toBe(CFG.heavyHitStunTicks);
  });

  it('a blocked player attack adds blockedRecoveryPenaltyTicks to its Recovery exactly once', () => {
    const attackerFighter = { ...committedPlayerAttack('heavy', false), x: 100 };
    const s = snap(attackerFighter, mkEnemy(30, { mode: 'blocking' }));
    const events = collectDamageEvents(s, CFG);
    const r = applyDamageEvents({ player: s.player, enemy: s.enemy }, events, CFG);
    expect(r.player.attack?.recoveryBonus).toBe(CFG.blockedRecoveryPenaltyTicks);
    // The same resolved instance cannot add the penalty again.
    const again = applyDamageEvents({ player: r.player, enemy: r.enemy }, events, CFG);
    expect(again.player.attack?.recoveryBonus).toBe(CFG.blockedRecoveryPenaltyTicks);
    const idle = { move: 0 as const, block: false, attack: null };
    const toRecovery = stepFighter(r.player, idle, CFG, 2).fighter;
    expect(toRecovery.mode).toBe('recovery');
    expect(toRecovery.modeTicks).toBe(CFG.playerAttacks.heavy.recovery + CFG.blockedRecoveryPenaltyTicks);
  });

  it('an unblocked player attack gets no penalty', () => {
    const s = snap(committedPlayerAttack('heavy', false), mkEnemy(30));
    const r = applyDamageEvents({ player: s.player, enemy: s.enemy }, collectDamageEvents(s, CFG), CFG);
    expect(r.player.attack?.recoveryBonus).toBeUndefined();
    const idle = { move: 0 as const, block: false, attack: null };
    expect(stepFighter(r.player, idle, CFG, 2).fighter.modeTicks).toBe(CFG.playerAttacks.heavy.recovery);
  });

  it('an enemy attack blocked by the player gets no recovery penalty', () => {
    const player = playerAt(0, { mode: 'blocking' });
    const s = snap(player, enemyStrike('heavy'));
    const r = applyDamageEvents({ player, enemy: s.enemy }, collectDamageEvents(s, CFG), CFG);
    expect(r.enemy.attack?.recoveryBonus).toBeUndefined();
  });
});

describe('committed attack specs', () => {
  it('a player commit snapshots a STANDARD spec copy', () => {
    const f = committedPlayerAttack('quick', false);
    expect(f.attack?.spec).toEqual(playerAttackSpec(CFG, 'quick'));
    expect(f.attack?.spec).toMatchObject({ category: 'standard', damage: CFG.damage.quick, bandMin: 0, bandMax: 100 });
  });

  it('a committed spec is used as is: a later phase change does not alter range or damage', () => {
    // Committed in the Stranger (range 60), resolved in the Entity (derived range would be 78).
    const strike = enemyStrike('quick', { x: 161 }, 'stranger');
    expect(collectDamageEvents(snap(playerAt(0), strike, 'entity'), CFG)).toEqual([]);
    const near = enemyStrike('quick', { x: 160 }, 'stranger');
    expect(collectDamageEvents(snap(playerAt(0), near, 'entity'), CFG)[0].amount).toBe(6);
  });

  it('collecting and applying never modify the committed spec', () => {
    const strike = enemyStrike('high');
    const specBefore = clone(strike.attack?.spec);
    const s = snap(playerAt(400), strike);
    applyDamageEvents({ player: s.player, enemy: s.enemy }, collectDamageEvents(s, CFG), CFG);
    expect(strike.attack?.spec).toEqual(specBefore);
  });
});

describe('counter window', () => {
  it('opens only when the player blocks an actual enemy attack instance', () => {
    const player = playerAt(0, { mode: 'blocking' });
    const blocked = snap(player, enemyStrike('quick'));
    expect(applyDamageEvents({ player, enemy: blocked.enemy }, collectDamageEvents(blocked, CFG), CFG).openCounter).toBe(true);
    const heavy = snap(player, enemyStrike('heavy'));
    expect(applyDamageEvents({ player, enemy: heavy.enemy }, collectDamageEvents(heavy, CFG), CFG).openCounter).toBe(true);
  });

  it('holding L without an enemy attack, or against a missed or unblocked attack, opens nothing', () => {
    const player = playerAt(0, { mode: 'blocking' });
    const idleEnemy = fighter({ x: 130, facing: -1 });
    expect(applyDamageEvents({ player, enemy: idleEnemy }, collectDamageEvents(snap(player, idleEnemy), CFG), CFG).openCounter).toBe(false);
    const windup = enemyStrike('quick', { mode: 'windup', modeTicks: 5 });
    expect(applyDamageEvents({ player, enemy: windup }, collectDamageEvents(snap(player, windup), CFG), CFG).openCounter).toBe(false);
    const far = enemyStrike('quick', { x: 400 });
    expect(applyDamageEvents({ player, enemy: far }, collectDamageEvents(snap(player, far), CFG), CFG).openCounter).toBe(false);
    const open = playerAt(0);
    const hitOpen = snap(open, enemyStrike('quick'));
    expect(applyDamageEvents({ player: open, enemy: hitOpen.enemy }, collectDamageEvents(hitOpen, CFG), CFG).openCounter).toBe(false);
    // The player's own blocked attack never opens it.
    const mine = snap(attacker('heavy'), mkEnemy(30, { mode: 'blocking' }));
    expect(applyDamageEvents({ player: mine.player, enemy: mine.enemy }, collectDamageEvents(mine, CFG), CFG).openCounter).toBe(false);
  });

  it('opens for counterWindowTicks, never stacks, and expires after exactly that many ticks', () => {
    let ticks = openCounterWindow(CFG);
    expect(ticks).toBe(CFG.counterWindowTicks);
    ticks = openCounterWindow(CFG);
    expect(ticks).toBe(CFG.counterWindowTicks);
    for (let i = 0; i < CFG.counterWindowTicks - 1; i += 1) ticks = tickCounterWindow(ticks);
    expect(ticks).toBe(1);
    expect(consumeCounterOnCommit(ticks, true).counter).toBe(true);
    ticks = tickCounterWindow(ticks);
    expect(ticks).toBe(0);
    expect(tickCounterWindow(0)).toBe(0);
    expect(consumeCounterOnCommit(ticks, true)).toEqual({ ticksLeft: 0, counter: false });
  });

  it('is consumed by the next committed attack and a second commit is not a counter', () => {
    const open = openCounterWindow(CFG);
    expect(consumeCounterOnCommit(open, false)).toEqual({ ticksLeft: open, counter: false });
    const first = consumeCounterOnCommit(open, true);
    expect(first).toEqual({ ticksLeft: 0, counter: true });
    expect(consumeCounterOnCommit(first.ticksLeft, true).counter).toBe(false);
    expect(clearCounter()).toBe(0);
  });

  it('a counter that lands unblocked deals floor(damage * 1.5): quick 6, heavy 15', () => {
    for (const [kind, expected] of [['quick', 6], ['heavy', 15]] as const) {
      expect(expected).toBe(Math.floor((CFG.damage[kind] * CFG.counterMultiplierTenths) / 10));
      const s = snap(committedPlayerAttack(kind, true), mkEnemy(30));
      expect(s.player.attack?.counter).toBe(true);
      const events = collectDamageEvents(s, CFG);
      expect(events[0]).toMatchObject({ amount: expected, counter: true, blocked: false });
      expect(applyDamageEvents({ player: s.player, enemy: s.enemy }, events, CFG).enemy.health).toBe(100 - expected);
    }
    for (const damage of [1, 3, 5, 7, 8, 9]) {
      expect(Number.isInteger(Math.floor((damage * CFG.counterMultiplierTenths) / 10))).toBe(true);
    }
  });

  it('a blocked counter gets no bonus, only chip, and no counter flag on the event', () => {
    const s = snap(committedPlayerAttack('heavy', true), mkEnemy(30, { mode: 'blocking' }));
    const events = collectDamageEvents(s, CFG);
    expect(events[0]).toMatchObject({ amount: 1, blocked: true, counter: false });
    const q = snap(committedPlayerAttack('quick', true), mkEnemy(30, { mode: 'blocking' }));
    expect(collectDamageEvents(q, CFG)[0]).toMatchObject({ amount: 0, counter: false });
  });

  it('a missed counter (out of range) produces no event and no bonus', () => {
    const s = snap(committedPlayerAttack('quick', true), mkEnemy(CFG.attacks.quick.range + 1));
    expect(collectDamageEvents(s, CFG)).toEqual([]);
  });

  it('a non-counter attack never receives the bonus', () => {
    const s = snap(committedPlayerAttack('heavy', false), mkEnemy(30));
    expect(collectDamageEvents(s, CFG)[0]).toMatchObject({ amount: CFG.damage.heavy, counter: false });
  });

  it('the counter flag is ignored on an enemy attack', () => {
    const strike = enemyStrike('heavy');
    const flagged = { ...strike, attack: { ...strike.attack!, counter: true } };
    expect(collectDamageEvents(snap(playerAt(0), flagged), CFG)[0]).toMatchObject({ amount: 12, counter: false });
  });
});
