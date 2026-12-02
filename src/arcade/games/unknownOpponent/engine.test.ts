/**
 * Unknown Opponent engine mechanics (Req 21 to 25): start gating, damage, deliberate presses, blocking,
 * Enemy_Block, enemy behavior, thresholds, reveal, terminal identity, determinism. States are small
 * constructed overrides of `init(seed)`. Full-run and invariant tests live in engine.runs.test.ts.
 */

import { describe, expect, it } from 'vitest';
import { next } from '../../shared/rng';
import { DEFAULT_UNKNOWN_OPPONENT_CONFIG, chipDamage, enemyAttackSpec } from './config';
import type { AttackKind, EnemyPhase, Fighter, HeldKeys, UnknownOpponentConfig, UnknownOpponentState } from './config';
import {
  REVEAL_MESSAGE,
  applyEnemyDamage,
  emptyStats,
  init,
  isEnemyBlockActive,
  isRevealActive,
  isRevealMessageVisible,
  phaseForHealth,
  step,
} from './engine';
import { releasedKeys } from './fighter';
import { emptyHistory } from './playerHistory';

const CFG = DEFAULT_UNKNOWN_OPPONENT_CONFIG;
const NONE = releasedKeys();
const START = { kind: 'start' } as const;
type State = UnknownOpponentState;

const keys = (o: Partial<HeldKeys> = {}): HeldKeys => ({ ...NONE, ...o });
const tick = (s: State, k: HeldKeys = NONE): State => step(s, { kind: 'tick', keys: k });

function ticks(s: State, n: number, k: HeldKeys = NONE): State {
  let cur = s;
  for (let i = 0; i < n; i += 1) cur = tick(cur, k);
  return cur;
}

/** Runs n ticks with keys chosen per tick (1-based index within this run). */
function run(s: State, n: number, keysAt: (i: number) => HeldKeys): State {
  let cur = s;
  for (let i = 1; i <= n; i += 1) cur = tick(cur, keysAt(i));
  return cur;
}

function until(s: State, pred: (x: State) => boolean, max = 300, k: HeldKeys = NONE): State {
  let cur = s;
  for (let i = 0; i < max; i += 1) {
    if (pred(cur)) return cur;
    cur = tick(cur, k);
  }
  throw new Error('until: predicate was not met');
}

const fighter = (x: number, facing: 1 | -1, over: Partial<Fighter> = {}): Fighter => ({
  x,
  facing,
  health: 100,
  mode: 'idle',
  modeTicks: 0,
  y: 0,
  vy: 0,
  airborne: false,
  landingTicksLeft: 0,
  ...over,
});

/** A fighter that never acts or moves during a test (long recovery), but can still be hit. */
const FROZEN: Partial<Fighter> = { mode: 'recovery', modeTicks: 10000 };

/** A playing state with a huge decision timer so the enemy never commits unless a test wants it to. */
function arena(over: Partial<State> = {}): State {
  return { ...step(init(1), START), decisionTimer: 1_000_000, ...over };
}

const ALL_PHASES: EnemyPhase[] = ['stranger', 'anomaly', 'entity', 'reflection'];

function reflection(over: Partial<State> = {}): State {
  return arena({
    enemyPhase: 'reflection',
    phasesEntered: ALL_PHASES,
    reveal: { started: true, remaining: CFG.revealTicks, complete: false },
    label: 'YOU',
    player: fighter(180, 1),
    enemy: fighter(230, -1, { health: 10 }),
    ...over,
  });
}

describe('start gating', () => {
  it('ignores every input while ready, starts on start, and then ticks advance', () => {
    const ready = init(3);
    expect(ready.session).toBe('ready');
    expect(step(ready, { kind: 'tick', keys: keys({ right: true, quick: true }) })).toBe(ready);
    const playing = step(ready, START);
    expect(playing.session).toBe('playing');
    expect(step(playing, START)).toBe(playing);
    expect(tick(playing).tick).toBe(1);
    expect(ticks(playing, 5).tick).toBe(5);
  });
});

describe('damage through the engine', () => {
  function attackAt(kind: AttackKind, distance: number): { s: State; hits: number } {
    let s = arena({ player: fighter(180, 1), enemy: fighter(180 + distance, -1, FROZEN) });
    s = tick(s, kind === 'quick' ? keys({ quick: true }) : keys({ heavy: true }));
    let hits = 0;
    for (let i = 0; i < 30; i += 1) {
      s = tick(s);
      hits += s.lastHitEvents.filter((e) => e.target === 'enemy').length;
    }
    return { s, hits };
  }

  it('quick (4) and heavy (10) deal the configured damage at exactly the range, one hit per attack instance', () => {
    const q = attackAt('quick', CFG.attacks.quick.range);
    expect(q.s.enemy.health).toBe(100 - CFG.damage.quick);
    expect(q.hits).toBe(1);
    const h = attackAt('heavy', CFG.attacks.heavy.range);
    expect(h.s.enemy.health).toBe(100 - CFG.damage.heavy);
    expect(h.hits).toBe(1);
  });

  it('misses at range + 1', () => {
    const q = attackAt('quick', CFG.attacks.quick.range + 1);
    expect(q.s.enemy.health).toBe(100);
    expect(q.hits).toBe(0);
    const h = attackAt('heavy', CFG.attacks.heavy.range + 1);
    expect(h.s.enemy.health).toBe(100);
    expect(h.hits).toBe(0);
  });
});

describe('deliberate presses', () => {
  const far = (over: Partial<State> = {}): State =>
    arena({ player: fighter(180, 1), enemy: fighter(500, -1, FROZEN), ...over });

  it('holding J for 200 ticks starts exactly one attack and none when recovery ends', () => {
    const s = ticks(far(), 200, keys({ quick: true }));
    expect(s.nextAttackId).toBe(2);
    expect(s.player.mode).toBe('idle');
  });

  it('presses during windup, active, and recovery are ignored and not queued', () => {
    const pulses = [1, 3, 8, 15];
    const s = run(far(), 60, (i) => keys({ quick: pulses.includes(i) }));
    expect(s.nextAttackId).toBe(2);
    expect(s.player.mode).toBe('idle');
  });

  it('presses during hit-stun are ignored and not queued', () => {
    const start = far({ player: fighter(180, 1, { mode: 'hitstun', modeTicks: CFG.quickHitStunTicks }) });
    const pulses = [1, 5, 10];
    const s = run(start, 30, (i) => keys({ quick: pulses.includes(i) }));
    expect(s.nextAttackId).toBe(1);
    expect(s.player.mode).toBe('idle');
  });

  it('J and K on the same tick start the heavy attack', () => {
    const s = tick(far(), keys({ quick: true, heavy: true }));
    expect(s.player.attack?.kind).toBe('heavy');
    expect(s.player.mode).toBe('windup');
    expect(s.player.modeTicks).toBe(CFG.playerAttacks.heavy.windup);
  });
});

describe('player blocking', () => {
  function strike(kind: AttackKind, distance: number, k: HeldKeys): State {
    const s = arena({
      player: fighter(180, 1),
      enemy: fighter(180 + distance, -1, { mode: 'active', modeTicks: 4, attack: { id: 50, kind, resolved: false } }),
      nextAttackId: 51,
    });
    return tick(s, k);
  }

  it('fully blocks an enemy quick: 0 damage and no hit-stun (control: unblocked deals the enemy quick damage and stuns)', () => {
    const blocked = strike('quick', 50, keys({ block: true }));
    expect(blocked.player.health).toBe(100);
    expect(blocked.player.mode).toBe('blocking');
    expect(blocked.lastHitEvents).toEqual([{ target: 'player', kind: 'quick', blocked: true }]);
    const open = strike('quick', 50, NONE);
    expect(open.player.health).toBe(100 - CFG.attacks.quick.damage);
    expect(open.player.mode).toBe('hitstun');
  });

  it('takes chip damage from a blocked enemy heavy', () => {
    const s = strike('heavy', 70, keys({ block: true }));
    // The enemy heavy deals 12, so the chip is floor(12 * 20 / 100) = 2 (the player heavy chip is 1).
    expect(s.player.health).toBe(100 - Math.floor((CFG.attacks.heavy.damage * CFG.chipPercent) / 100));
    expect(s.lastHitEvents).toEqual([{ target: 'player', kind: 'heavy', blocked: true }]);
  });
});

describe('enemy block', () => {
  /** Two real player quick hits on a frozen-then-idle enemy inside the block window. */
  function twoHits(): State {
    let s = arena({ player: fighter(180, 1), enemy: fighter(240, -1, FROZEN) });
    s = tick(s, keys({ quick: true }));
    s = until(s, (x) => x.enemy.health === 100 - CFG.damage.quick && x.player.mode === 'idle');
    s = tick(s, keys({ quick: true }));
    return until(s, (x) => x.enemy.health === 100 - 2 * CFG.damage.quick);
  }

  it('blocks for exactly enemyBlockTicks after blockAfterHits hits, then starts the cooldown', () => {
    let s = twoHits();
    expect(s.enemyBlockPending).toBe(true);
    expect(s.enemyBlockCooldown).toBe(0);
    s = until(s, isEnemyBlockActive, 60);
    let n = 0;
    while (isEnemyBlockActive(s)) {
      n += 1;
      s = tick(s);
      expect(n).toBeLessThanOrEqual(CFG.enemyBlockTicks);
    }
    expect(n).toBe(CFG.enemyBlockTicks);
    expect(s.enemyBlockCooldown).toBe(CFG.enemyBlockCooldownTicks);
  });

  it('does not start a block while the cooldown runs, and starts one when it is 0', () => {
    const base = arena({ player: fighter(180, 1), enemy: fighter(230, -1), enemyBlockPending: true });
    expect(isEnemyBlockActive(tick({ ...base, enemyBlockCooldown: 0 }))).toBe(true);
    const cooling = tick({ ...base, enemyBlockCooldown: 5 });
    expect(isEnemyBlockActive(cooling)).toBe(false);
    expect(cooling.blockTicksLeft).toBe(0);
  });

  it('a blocking enemy takes 0 from a quick (mode is visibly blocking) and chip from a heavy', () => {
    const base = (kind: AttackKind): State =>
      arena({
        player: fighter(180, 1, { mode: 'active', modeTicks: 3, attack: { id: 60, kind, resolved: false } }),
        enemy: fighter(240, -1, { mode: 'blocking' }),
        blockTicksLeft: 20,
        nextAttackId: 61,
      });
    const quick = tick(base('quick'));
    expect(quick.enemy.health).toBe(100);
    expect(quick.enemy.mode).toBe('blocking');
    expect(isEnemyBlockActive(quick)).toBe(true);
    expect(quick.lastHitEvents).toEqual([{ target: 'enemy', kind: 'quick', blocked: true }]);
    expect(tick(base('heavy')).enemy.health).toBe(100 - chipDamage(CFG));
  });
});

describe('enemy behavior', () => {
  it('approaches when far', () => {
    const s = tick(arena({ player: fighter(180, 1), enemy: fighter(500, -1) }));
    expect(s.enemyAction).toBe('approach');
    // Batch 08-A: 25 tenths per Tick with an integer carry, so the first Tick moves floor(25 / 10) = 2 units.
    expect(s.enemy.x).toBe(500 - 2);
    expect(s.enemyMoveCarry).toBe(5);
    // The second Tick moves 3 units (carry 5 + 25 = 30), so 5 units in two Ticks.
    expect(tick(s).enemy.x).toBe(500 - 5);
  });

  it('retreats when too close but never more than maxRetreatTicks in a row', () => {
    let s = arena({ player: fighter(180, 1), enemy: fighter(215, -1), decisionTimer: 30 });
    let current = 0;
    let longest = 0;
    for (let i = 0; i < 50; i += 1) {
      s = tick(s, keys({ right: true }));
      if (i === 0) {
        expect(s.enemyAction).toBe('retreat');
        expect(s.enemy.x).toBe(215 + 2); // first Tick of the 2.5 units per Tick carry
      }
      current = s.enemyAction === 'retreat' ? current + 1 : 0;
      longest = Math.max(longest, current);
    }
    expect(longest).toBe(CFG.maxRetreatTicks);
  });

  function ticksToWindup(s: State, max: number): number {
    let cur = s;
    for (let i = 1; i <= max; i += 1) {
      cur = tick(cur);
      if (cur.enemy.mode === 'windup') return i;
    }
    return -1;
  }

  it('commits within maxEngageWaitTicks (huge timer) or decisionDelay + maxEngageWaitTicks (default timer)', () => {
    const inRange = { player: fighter(180, 1), enemy: fighter(230, -1) };
    const waited = ticksToWindup(arena(inRange), 200);
    expect(waited).toBeGreaterThan(0);
    expect(waited).toBeLessThanOrEqual(CFG.maxEngageWaitTicks);
    const timed = ticksToWindup(arena({ ...inRange, decisionTimer: CFG.decisionDelay.stranger }), 200);
    expect(timed).toBeGreaterThan(0);
    expect(timed).toBeLessThanOrEqual(CFG.maxEngageWaitTicks + CFG.decisionDelay.stranger);
  });

  it('every enemy attack starts from idle or moving and its windup lasts at least minWindupTicks', () => {
    let s = arena({ player: fighter(180, 1), enemy: fighter(230, -1), decisionTimer: 30 });
    let prev = s.enemy.mode;
    let attacks = 0;
    let runLength = 0;
    const runs: number[] = [];
    for (let i = 0; i < 300; i += 1) {
      s = tick(s, keys({ block: true }));
      if (s.enemy.mode === 'windup') {
        if (prev !== 'windup') {
          attacks += 1;
          expect(['idle', 'moving']).toContain(prev);
          runLength = 0;
        }
        runLength += 1;
      } else if (prev === 'windup') {
        runs.push(runLength);
      }
      prev = s.enemy.mode;
    }
    expect(attacks).toBeGreaterThan(0);
    expect(runs.length).toBeGreaterThan(0);
    for (const r of runs) expect(r).toBeGreaterThanOrEqual(CFG.minWindupTicks);
  });

  it('starts no attack during a transition or the reveal', () => {
    let t = arena({
      player: fighter(180, 1),
      enemy: fighter(230, -1, { health: 75 }),
      transition: { remaining: 30 },
      decisionTimer: 0,
    });
    for (let i = 0; i < 29; i += 1) {
      t = tick(t);
      expect(t.enemy.attack).toBeUndefined();
      expect(t.enemyAction).toBe('none');
    }
    let r = reflection({ decisionTimer: 0 });
    for (let i = 0; i < CFG.revealTicks - 1; i += 1) {
      r = tick(r);
      expect(r.enemy.attack).toBeUndefined();
      expect(['idle', 'moving', 'blocking']).toContain(r.enemy.mode);
    }
  });
});

describe('thresholds', () => {
  it('phaseForHealth maps the boundaries', () => {
    expect([100, 76, 75, 41, 40, 11, 10, 1].map((h) => phaseForHealth(h))).toEqual([
      'stranger',
      'stranger',
      'anomaly',
      'anomaly',
      'entity',
      'entity',
      'reflection',
      'reflection',
    ]);
  });

  it('applyEnemyDamage clamps at the first boundary and starts a transition', () => {
    const d = (health: number, phase: EnemyPhase, amount: number, revealComplete = false) =>
      applyEnemyDamage({ health, phase, amount, revealComplete });
    expect(d(76, 'stranger', 15)).toEqual({ health: 75, startTransition: true });
    expect(d(41, 'anomaly', 15)).toEqual({ health: 40, startTransition: true });
    expect(d(11, 'entity', 15)).toEqual({ health: 10, startTransition: true });
    expect(d(100, 'stranger', 15)).toEqual({ health: 85, startTransition: false });
    expect(d(80, 'stranger', 100)).toEqual({ health: 75, startTransition: true });
    expect(d(50, 'anomaly', 0)).toEqual({ health: 50, startTransition: false });
  });

  it('applyEnemyDamage floors the reflection at reflectionFloor until the reveal completes', () => {
    const d = (health: number, revealComplete: boolean) =>
      applyEnemyDamage({ health, phase: 'reflection', amount: 15, revealComplete });
    expect(d(10, false)).toEqual({ health: CFG.reflectionFloor, startTransition: false });
    expect(d(1, false)).toEqual({ health: 1, startTransition: false });
    expect(d(10, true)).toEqual({ health: 0, startTransition: false });
  });

  it('a heavy at enemy health 76 leaves 75, starts a transition, and the phase advances after transitionTicks', () => {
    let s = arena({ player: fighter(180, 1), enemy: fighter(260, -1, { ...FROZEN, health: 76 }) });
    s = tick(s, keys({ heavy: true }));
    s = until(s, (x) => x.transition !== null, 30);
    expect(s.enemy.health).toBe(75);
    expect(s.enemyPhase).toBe('stranger');
    expect(s.transition).toEqual({ remaining: CFG.transitionTicks.anomaly });
    s = ticks(s, CFG.transitionTicks.anomaly - 1);
    expect(s.transition).toEqual({ remaining: 1 });
    expect(s.enemyPhase).toBe('stranger');
    s = tick(s);
    expect(s.transition).toBeNull();
    expect(s.enemyPhase).toBe('anomaly');
    expect(s.phasesEntered).toEqual(['stranger', 'anomaly']);
    expect(s.enemy.health).toBe(75);
    expect(s.player.health).toBe(100);
  });

  it('no damage to either fighter during a transition', () => {
    let s = arena({
      player: fighter(180, 1, { mode: 'active', modeTicks: 50, attack: { id: 1, kind: 'quick', resolved: false } }),
      enemy: fighter(230, -1, { health: 75, mode: 'active', modeTicks: 50, attack: { id: 2, kind: 'quick', resolved: false } }),
      transition: { remaining: 30 },
      nextAttackId: 3,
    });
    for (let i = 0; i < 10; i += 1) {
      s = tick(s);
      expect(s.player.health).toBe(100);
      expect(s.enemy.health).toBe(75);
      expect(s.lastHitEvents).toEqual([]);
    }
  });
});

describe('reveal', () => {
  // Task 4.18: the step from The Entity into The Reflection IS the Reveal_Event. It starts on the Tick of the
  // clamp at health 10, with no separate transition before it. A frozen Entity at 11 health in quick range is
  // taken to 10 by one player quick hit (the quick damage exceeds 1, so it clamps at the first boundary).
  const nearReflection = (): State =>
    arena({
      enemyPhase: 'entity',
      phasesEntered: ['stranger', 'anomaly', 'entity'],
      player: fighter(180, 1),
      enemy: fighter(180 + CFG.attacks.quick.range, -1, { ...FROZEN, health: 11 }),
    });

  it('starts exactly once on the clamp tick (no transition first), with label YOU and the message, for exactly revealTicks', () => {
    expect(REVEAL_MESSAGE).toBe('WHY ARE YOU FIGHTING YOURSELF?');
    const before = nearReflection();
    expect(isRevealMessageVisible(before)).toBe(false);
    let s = tick(before, keys({ quick: true }));
    // No transition and no reveal until the clamp tick.
    for (let i = 0; i < 30 && !s.reveal.started; i += 1) {
      expect(s.transition).toBeNull();
      expect(s.enemyPhase).toBe('entity');
      s = tick(s);
    }
    expect(s.reveal.started).toBe(true);
    expect(s.transition).toBeNull();
    expect(s.enemy.health).toBe(10);
    expect(s.enemyPhase).toBe('reflection');
    expect(s.phasesEntered).toEqual(ALL_PHASES);
    expect(s.reveal).toEqual({ started: true, remaining: CFG.revealTicks, complete: false });
    expect(s.label).toBe('YOU');
    expect(isRevealMessageVisible(s)).toBe(true);
    expect(isRevealActive(s)).toBe(true);
    s = ticks(s, CFG.revealTicks - 1);
    expect(isRevealActive(s)).toBe(true);
    s = tick(s);
    expect(isRevealActive(s)).toBe(false);
    expect(s.reveal).toEqual({ started: true, remaining: 0, complete: true });
    expect(isRevealMessageVisible(s)).toBe(true);
    s = ticks(s, 20);
    expect(s.phasesEntered).toEqual(ALL_PHASES);
    expect(s.reveal.complete).toBe(true);
    expect(s.session).toBe('playing');
  });

  it('deals no damage to either fighter during the reveal even with active attacks in range', () => {
    let s = reflection({
      player: fighter(180, 1, { mode: 'active', modeTicks: 50, attack: { id: 1, kind: 'heavy', resolved: false } }),
      enemy: fighter(230, -1, { health: 10, mode: 'active', modeTicks: 50, attack: { id: 2, kind: 'heavy', resolved: false } }),
      nextAttackId: 3,
    });
    for (let i = 0; i < 10; i += 1) {
      s = tick(s);
      expect(s.player.health).toBe(100);
      expect(s.enemy.health).toBe(10);
      expect(s.lastHitEvents).toEqual([]);
    }
  });

  it('ignores the player attacks during the reveal', () => {
    let s = reflection();
    for (let i = 1; i <= 20; i += 1) {
      s = tick(s, keys({ quick: i % 2 === 1, heavy: i % 5 === 0 }));
      expect(s.player.mode).toBe('idle');
      expect(s.player.attack).toBeUndefined();
    }
    expect(s.nextAttackId).toBe(1);
    expect(s.enemy.health).toBe(10);
  });

  it('the enemy mirrors the player movement', () => {
    const base = reflection({ player: fighter(300, 1), enemy: fighter(400, -1, { health: 10 }) });
    const right = tick(base, keys({ right: true }));
    expect(right.player.x).toBe(300 + CFG.moveSpeed);
    expect(right.enemy.x).toBe(400 - CFG.moveSpeed);
    const left = tick(base, keys({ left: true }));
    expect(left.player.x).toBe(300 - CFG.moveSpeed);
    expect(left.enemy.x).toBe(400 + CFG.moveSpeed);
  });

  it('after the reveal the enemy can reach 0 and the run is won with score 100', () => {
    const start = reflection({
      reveal: { started: true, remaining: 0, complete: true },
      enemy: fighter(240, -1, { ...FROZEN, health: CFG.damage.quick }),
    });
    let s = tick(start, keys({ quick: true }));
    s = until(s, (x) => x.session !== 'playing', 30);
    expect(s.session).toBe('won');
    expect(s.enemy.health).toBe(0);
    expect(s.score).toBe(100);
  });
});

describe('no win before the reveal', () => {
  it.each([
    { health: 1, kind: 'quick' as const },
    { health: CFG.damage.heavy, kind: 'heavy' as const },
  ])('an enemy at $health in the reflection stays at 1 after a $kind hit before the reveal', ({ health, kind }) => {
    const range = CFG.attacks[kind].range;
    const start = reflection({
      reveal: { started: false, remaining: 0, complete: false },
      label: 'UNKNOWN',
      enemy: fighter(180 + range, -1, { ...FROZEN, health }),
    });
    let s = tick(start, kind === 'quick' ? keys({ quick: true }) : keys({ heavy: true }));
    s = ticks(s, 30);
    expect(s.enemy.health).toBe(1);
    expect(s.session).toBe('playing');
  });
});

describe('terminal identity', () => {
  it.each(['won', 'lost'] as const)('%s returns the identical object for start and tick', (session) => {
    const s: State = { ...arena(), session };
    expect(step(s, START)).toBe(s);
    expect(tick(s, keys({ right: true, quick: true }))).toBe(s);
  });
});

describe('determinism', () => {
  const keyAt = (i: number): HeldKeys =>
    keys({ right: i % 11 < 4, left: i % 13 > 9, quick: i % 17 === 0, heavy: i % 29 === 0, block: i % 19 > 14 });
  function trace(seed: number): State[] {
    let s = step(init(seed), START);
    const out = [s];
    for (let i = 1; i <= 300; i += 1) {
      s = tick(s, keyAt(i));
      out.push(s);
    }
    return out;
  }

  it('the same seed and input sequence give deep-equal states on every tick', () => {
    expect(trace(7)).toEqual(trace(7));
  });
});

// ---------------------------------------------------------------------------
// Batch 08-A, task 4.18: transitions, suppressed ticks, jump wiring, thresholds, counter window,
// block-release, history and stats.
// ---------------------------------------------------------------------------

const QUICK_RANGE = CFG.attacks.quick.range;

/** A player at 180 idle and a frozen enemy exactly in player quick range, in the given phase and health. */
function duelAt(health: number, phase: EnemyPhase, over: Partial<State> = {}): State {
  return arena({
    enemyPhase: phase,
    phasesEntered: ALL_PHASES.slice(0, ALL_PHASES.indexOf(phase) + 1),
    player: fighter(180, 1),
    enemy: fighter(180 + QUICK_RANGE, -1, { ...FROZEN, health }),
    ...over,
  });
}

/** A frozen enemy far away, so nothing in the test is hit. */
const farEnemy = (over: Partial<Fighter> = {}): Fighter => fighter(500, -1, { ...FROZEN, ...over });

describe('transition lengths (task 4.18)', () => {
  it.each([
    { from: 'stranger' as const, to: 'anomaly' as const, health: 76, boundary: 75, length: 90 },
    { from: 'anomaly' as const, to: 'entity' as const, health: 41, boundary: 40, length: 120 },
  ])('the transition into $to lasts $length ticks and starts once', ({ from, to, health, boundary, length }) => {
    expect(CFG.transitionTicks[to]).toBe(length);
    let s = tick(duelAt(health, from), keys({ quick: true }));
    s = until(s, (x) => x.transition !== null, 30);
    expect(s.enemy.health).toBe(boundary);
    expect(s.enemyPhase).toBe(from);
    expect(s.transition).toEqual({ remaining: length });
    s = ticks(s, length - 1);
    expect(s.transition).toEqual({ remaining: 1 });
    expect(s.enemyPhase).toBe(from);
    s = tick(s);
    expect(s.transition).toBeNull();
    expect(s.enemyPhase).toBe(to);
    expect(s.phasesEntered).toEqual(ALL_PHASES.slice(0, ALL_PHASES.indexOf(to) + 1));
    // The transition does not start again.
    s = ticks(s, 5);
    expect(s.transition).toBeNull();
  });
});

describe('suppressed ticks: inputs are not accumulated (task 4.18)', () => {
  const inTransition = (): State =>
    arena({ player: fighter(180, 1), enemy: farEnemy({ health: 75 }), transition: { remaining: 5 } });

  it('a held J through a transition does not fire on resume, and a fresh press afterwards does', () => {
    let s = ticks(inTransition(), 5, keys({ quick: true }));
    expect(s.transition).toBeNull();
    expect(s.enemyPhase).toBe('anomaly');
    s = ticks(s, 10, keys({ quick: true }));
    expect(s.player.attack).toBeUndefined();
    expect(s.player.mode).toBe('idle');
    expect(s.nextAttackId).toBe(1);
    s = tick(s, NONE);
    s = tick(s, keys({ quick: true }));
    expect(s.player.attack?.kind).toBe('quick');
  });

  it('a press during a transition is not queued', () => {
    let s = run(inTransition(), 5, (i) => keys({ quick: i === 2, heavy: i === 4 }));
    expect(s.transition).toBeNull();
    s = ticks(s, 10);
    expect(s.player.attack).toBeUndefined();
    expect(s.player.mode).toBe('idle');
    expect(s.nextAttackId).toBe(1);
  });

  it('a held J through the reveal does not fire on resume, and a press during it is not queued', () => {
    const start = reflection({ reveal: { started: true, remaining: 3, complete: false } });
    let held = ticks(start, 3, keys({ quick: true }));
    expect(held.reveal.complete).toBe(true);
    held = ticks(held, 10, keys({ quick: true }));
    expect(held.player.attack).toBeUndefined();
    expect(held.nextAttackId).toBe(1);

    let pulsed = run(start, 3, (i) => keys({ quick: i === 1, heavy: i === 2 }));
    expect(pulsed.reveal.complete).toBe(true);
    pulsed = ticks(pulsed, 10);
    expect(pulsed.player.attack).toBeUndefined();
    expect(pulsed.nextAttackId).toBe(1);
  });

  it('an airborne fighter is frozen during a transition and resumes the physics afterwards', () => {
    const start = arena({
      player: fighter(180, 1, { airborne: true, y: 500, vy: 20 }),
      enemy: farEnemy({ health: 75 }),
      transition: { remaining: 5 },
    });
    let s = ticks(start, 5);
    expect(s.transition).toBeNull();
    expect(s.player).toMatchObject({ y: 500, vy: 20, airborne: true });
    s = tick(s);
    expect(s.player).toMatchObject({ y: 520, vy: 15 });
  });
});

describe('jump wiring (task 4.18)', () => {
  const grounded = (): State => arena({ player: fighter(180, 1), enemy: farEnemy() });

  it('a W press jumps in combat, is recorded in the history, and a held W does not re-jump after the landing', () => {
    let s = tick(grounded(), keys({ jump: true }));
    expect(s.player.airborne).toBe(true);
    expect(s.player.y).toBe(CFG.jumpVelocity);
    expect(s.history.jumpTicks).toEqual([1]);
    s = until(s, (x) => !x.player.airborne, 60, keys({ jump: true }));
    expect(s.player.mode).toBe('landing');
    s = ticks(s, 15, keys({ jump: true }));
    expect(s.player.airborne).toBe(false);
    expect(s.history.jumpTicks).toEqual([1]);
  });

  it('is gated during a transition, during the reveal, while ready, and when the run is terminal', () => {
    const jump = keys({ jump: true });
    const t = tick(
      arena({ player: fighter(180, 1), enemy: farEnemy({ health: 75 }), transition: { remaining: 3 } }),
      jump,
    );
    expect(t.player.airborne).toBe(false);
    // Held through the transition: no jump on resume either.
    const resumed = ticks(t, 6, jump);
    expect(resumed.transition).toBeNull();
    expect(resumed.player.airborne).toBe(false);

    const r = ticks(reflection(), 5, jump);
    expect(r.player.airborne).toBe(false);
    expect(r.player.y).toBe(0);

    const ready = init(1);
    expect(step(ready, { kind: 'tick', keys: jump })).toBe(ready);
    for (const session of ['won', 'lost'] as const) {
      const terminal: State = { ...arena(), session };
      expect(tick(terminal, jump)).toBe(terminal);
    }
  });
});

describe('mandatory thresholds with huge damage (task 4.18)', () => {
  it('each phase is entered once and in order, and each transition and the reveal start once', () => {
    // One player quick deals 100, so every hit overshoots the boundary; the clamp must keep 75, 40, 10.
    const BIG: Readonly<UnknownOpponentConfig> = { ...CFG, damage: { quick: 100, heavy: 100 } };
    let transitionsStarted = 0;
    let revealsStarted = 0;
    const watch = (s: State, k: HeldKeys = NONE): State => {
      const n = step(s, { kind: 'tick', keys: k }, BIG);
      if (s.transition === null && n.transition !== null) transitionsStarted += 1;
      if (!s.reveal.started && n.reveal.started) revealsStarted += 1;
      return n;
    };
    /** Fresh idle player and a frozen enemy in quick range, one quick press, then wait for the health to change. */
    const hitFrozen = (s: State): State => {
      let cur: State = {
        ...s,
        player: fighter(180, 1),
        enemy: { ...s.enemy, ...FROZEN, x: 180 + QUICK_RANGE },
        prevQuick: false,
      };
      cur = watch(cur, keys({ quick: true }));
      for (let i = 0; i < 30 && cur.enemy.health === s.enemy.health; i += 1) cur = watch(cur);
      return cur;
    };

    let s = arena({ player: fighter(180, 1), enemy: fighter(180 + QUICK_RANGE, -1, FROZEN) });
    const boundaries = [75, 40, 10];
    for (let k = 0; k < 3; k += 1) {
      s = hitFrozen(s);
      expect(s.enemy.health).toBe(boundaries[k]);
      if (k < 2) {
        expect(s.transition).not.toBeNull();
        expect(s.enemyPhase).toBe(ALL_PHASES[k]);
        for (let i = 0; i < 200 && s.transition !== null; i += 1) s = watch(s);
        expect(s.transition).toBeNull();
        expect(s.enemyPhase).toBe(ALL_PHASES[k + 1]);
        expect(s.phasesEntered).toEqual(ALL_PHASES.slice(0, k + 2));
      } else {
        expect(s.transition).toBeNull();
        expect(s.reveal).toEqual({ started: true, remaining: CFG.revealTicks, complete: false });
        expect(s.phasesEntered).toEqual(ALL_PHASES);
        for (let i = 0; i < CFG.revealTicks; i += 1) s = watch(s);
        expect(s.reveal.complete).toBe(true);
        expect(s.enemy.health).toBe(10);
      }
    }
    // After the reveal the same overkill hit ends the run.
    s = hitFrozen(s);
    expect(s.session).toBe('won');
    expect(s.enemy.health).toBe(0);
    expect(s.score).toBe(100);
    expect(s.phasesEntered).toEqual(ALL_PHASES);
    expect(transitionsStarted).toBe(2);
    expect(revealsStarted).toBe(1);
  });
});

describe('counter window (task 4.18)', () => {
  /** The enemy quick lands on a blocking player (no hit-stun), which opens the Counter_Window. */
  function blockedStrike(): State {
    const s = arena({
      player: fighter(180, 1),
      enemy: fighter(230, -1, { mode: 'active', modeTicks: 4, attack: { id: 50, kind: 'quick', resolved: false } }),
      nextAttackId: 51,
    });
    return tick(s, keys({ block: true }));
  }

  it('opens on a blocked enemy attack and counts down to closed', () => {
    let s = blockedStrike();
    expect(s.counterTicksLeft).toBe(CFG.counterWindowTicks);
    expect(s.stats.successfulBlocks).toBe(1);
    s = ticks(s, CFG.counterWindowTicks - 1);
    expect(s.counterTicksLeft).toBe(1);
    s = tick(s);
    expect(s.counterTicksLeft).toBe(0);
  });

  it('does not open when the enemy attack is not blocked', () => {
    const s = tick(
      arena({
        player: fighter(180, 1),
        enemy: fighter(230, -1, { mode: 'active', modeTicks: 4, attack: { id: 50, kind: 'quick', resolved: false } }),
        nextAttackId: 51,
      }),
    );
    expect(s.player.health).toBe(100 - CFG.attacks.quick.damage);
    expect(s.counterTicksLeft).toBe(0);
    expect(s.stats.successfulBlocks).toBe(0);
  });

  it.each([
    { kind: 'quick' as const, pressed: { quick: true }, damage: Math.floor((CFG.damage.quick * CFG.counterMultiplierTenths) / 10) },
    { kind: 'heavy' as const, pressed: { heavy: true }, damage: Math.floor((CFG.damage.heavy * CFG.counterMultiplierTenths) / 10) },
  ])('the next $kind commit consumes the window and its unblocked hit deals floor(x 1.5)', ({ kind, pressed, damage }) => {
    // Hand-checked Batch 08-A.1 defaults: quick 4 -> 6, heavy 10 -> 15.
    expect(damage).toBe(kind === 'quick' ? 6 : 15);
    let s = tick(blockedStrike(), keys(pressed));
    expect(s.counterTicksLeft).toBe(0);
    expect(s.player.attack).toMatchObject({ kind, counter: true });
    // The enemy is in recovery after its blocked attack, so the counter lands unblocked.
    s = until(s, (x) => x.enemy.health < 100, 40);
    expect(s.enemy.health).toBe(100 - damage);
    expect(s.stats.counterHits).toBe(1);
    // A later commit is not a counter.
    expect(s.counterTicksLeft).toBe(0);
  });

  it('a counter that is blocked gets no bonus: quick deals 0 and heavy deals the plain chip', () => {
    const base = (kind: AttackKind): State =>
      arena({
        player: fighter(180, 1, { mode: 'active', modeTicks: 3, attack: { id: 60, kind, resolved: false, counter: true } }),
        enemy: fighter(240, -1, { mode: 'blocking' }),
        blockTicksLeft: 20,
        nextAttackId: 61,
      });
    const quick = tick(base('quick'));
    expect(quick.enemy.health).toBe(100);
    expect(quick.stats.counterHits).toBe(0);
    const heavy = tick(base('heavy'));
    expect(heavy.enemy.health).toBe(100 - chipDamage(CFG));
    expect(heavy.stats.counterHits).toBe(0);
  });

  it('is cleared when a transition starts and when the reveal starts, and never opens during one', () => {
    const inFlight: Partial<State> = {
      player: fighter(180, 1, { mode: 'active', modeTicks: 3, attack: { id: 60, kind: 'quick', resolved: false } }),
      nextAttackId: 61,
      counterTicksLeft: 30,
    };
    const toTransition = tick(arena({ ...inFlight, enemy: fighter(240, -1, { ...FROZEN, health: 76 }) }));
    expect(toTransition.transition).not.toBeNull();
    expect(toTransition.counterTicksLeft).toBe(0);

    const toReveal = tick(
      arena({
        ...inFlight,
        enemyPhase: 'entity',
        phasesEntered: ['stranger', 'anomaly', 'entity'],
        enemy: fighter(240, -1, { ...FROZEN, health: 11 }),
      }),
    );
    expect(toReveal.reveal.started).toBe(true);
    expect(toReveal.counterTicksLeft).toBe(0);

    // Damage is suppressed during a transition, so a blocked enemy attack cannot open the window.
    const suppressed = tick(
      arena({
        player: fighter(180, 1),
        enemy: fighter(230, -1, { mode: 'active', modeTicks: 4, attack: { id: 50, kind: 'quick', resolved: false } }),
        nextAttackId: 51,
        transition: { remaining: 10 },
      }),
      keys({ block: true }),
    );
    expect(suppressed.counterTicksLeft).toBe(0);
    expect(suppressed.stats.successfulBlocks).toBe(0);
  });
});

describe('block-release (task 4.18)', () => {
  it.each(['quick', 'heavy'] as const)('a blocked player %s ends the Enemy_Block and starts the cooldown at once', (kind) => {
    const base = (enemyX: number): State =>
      arena({
        player: fighter(180, 1, { mode: 'active', modeTicks: 3, attack: { id: 60, kind, resolved: false } }),
        enemy: fighter(enemyX, -1, { mode: 'blocking' }),
        blockTicksLeft: 20,
        nextAttackId: 61,
      });
    const released = tick(base(240));
    expect(released.lastHitEvents).toEqual([{ target: 'enemy', kind, blocked: true }]);
    expect(released.blockTicksLeft).toBe(0);
    expect(released.enemyBlockCooldown).toBe(CFG.enemyBlockCooldownTicks);
    // Control: when the attack does not reach, the block runs on and counts down.
    const kept = tick(base(180 + CFG.attacks.heavy.range + 40));
    expect(kept.lastHitEvents).toEqual([]);
    expect(kept.blockTicksLeft).toBe(19);
    expect(kept.enemyBlockCooldown).toBe(0);
  });
});

describe('history and stats (task 4.18)', () => {
  it('init resets the history, stats, counter window, and move carry (a retry is a fresh init)', () => {
    let dirty = step(init(3), START);
    dirty = run(dirty, 200, (i) => keys({ right: i % 5 < 3, quick: i % 7 === 0, block: i % 11 > 8 }));
    expect(dirty.stats.elapsedCombatTicks).toBeGreaterThan(0);
    expect(dirty.history.runQuick).toBeGreaterThanOrEqual(1);
    const fresh = init(3);
    expect(fresh.history).toEqual(emptyHistory());
    expect(fresh.stats).toEqual(emptyStats());
    expect(fresh.stats).toEqual({
      successfulBlocks: 0,
      counterHits: 0,
      dodges: 0,
      lowDodges: 0,
      dodgeCounters: 0,
      damageTakenInRecovery: 0,
      elapsedCombatTicks: 0,
    });
    expect(fresh.counterTicksLeft).toBe(0);
    expect(fresh.enemyMoveCarry).toBe(0);
    expect(fresh).toEqual(init(3));
  });

  it('records a committed attack in the history and counts combat ticks', () => {
    let s = tick(arena({ player: fighter(180, 1), enemy: farEnemy() }), keys({ quick: true }));
    expect(s.history.recent).toEqual([{ action: 'quick', tick: 1 }]);
    expect(s.history.runQuick).toBe(1);
    s = ticks(s, 9);
    expect(s.stats.elapsedCombatTicks).toBe(10);
    expect(s.history.recent).toHaveLength(1);
  });

  it('freezes the history and the stats during a transition', () => {
    const start = arena({ player: fighter(180, 1), enemy: farEnemy({ health: 75 }), transition: { remaining: 10 } });
    const s = ticks(start, 5, keys({ block: true, quick: true }));
    expect(s.history).toEqual(start.history);
    expect(s.stats).toEqual(emptyStats());
  });

  it('counts a blocked enemy attack as a successful block and a recovery hit as damageTakenInRecovery', () => {
    const strike = (playerOver: Partial<Fighter>, k: HeldKeys): State =>
      tick(
        arena({
          player: fighter(180, 1, playerOver),
          enemy: fighter(230, -1, { mode: 'active', modeTicks: 4, attack: { id: 50, kind: 'quick', resolved: false } }),
          nextAttackId: 51,
        }),
        k,
      );
    const blocked = strike({}, keys({ block: true }));
    expect(blocked.stats.successfulBlocks).toBe(1);
    expect(blocked.stats.damageTakenInRecovery).toBe(0);
    const inRecovery = strike({ mode: 'recovery', modeTicks: 20 }, NONE);
    expect(inRecovery.stats.damageTakenInRecovery).toBe(CFG.attacks.quick.damage);
    expect(inRecovery.stats.successfulBlocks).toBe(0);
    const idle = strike({}, NONE);
    expect(idle.player.health).toBe(100 - CFG.attacks.quick.damage);
    expect(idle.stats.damageTakenInRecovery).toBe(0);
  });

  it('counts a dodge when an enemy attack ends its Active window against an airborne player in range', () => {
    const endingAttack = (playerOver: Partial<Fighter>): State =>
      tick(
        arena({
          player: fighter(180, 1, playerOver),
          enemy: fighter(230, -1, { mode: 'active', modeTicks: 1, attack: { id: 70, kind: 'quick', resolved: false } }),
          nextAttackId: 71,
        }),
      );
    const airborne = endingAttack({ airborne: true, y: 500, vy: 0 });
    expect(airborne.stats.dodges).toBe(1);
    expect(airborne.player.health).toBe(100);
    expect(endingAttack({}).stats.dodges).toBe(0);
  });
});

describe('score and stats over seeded random input (task 4.18)', () => {
  it.each([11, 12])('seed %i: the score stays in [0, 100] and never decreases, and every stat is monotonic', (seed) => {
    let r = seed | 0;
    const rand = (): number => {
      const n = next(r);
      r = n.seed;
      return n.value;
    };
    const flip = (v: boolean, p: number): boolean => (rand() < p ? !v : v);
    let k = NONE;
    let s = step(init(seed), START);
    for (let t = 0; t < 2500 && s.session === 'playing'; t += 1) {
      k = {
        left: flip(k.left, 0.1),
        right: flip(k.right, 0.15),
        jump: flip(k.jump, 0.05),
        quick: flip(k.quick, 0.3),
        heavy: flip(k.heavy, 0.1),
        block: flip(k.block, 0.1),
      };
      const n = tick(s, k);
      expect(Number.isInteger(n.score)).toBe(true);
      expect(n.score).toBeGreaterThanOrEqual(0);
      expect(n.score).toBeLessThanOrEqual(100);
      expect(n.score).toBeGreaterThanOrEqual(s.score);
      expect(n.stats.successfulBlocks).toBeGreaterThanOrEqual(s.stats.successfulBlocks);
      expect(n.stats.counterHits).toBeGreaterThanOrEqual(s.stats.counterHits);
      expect(n.stats.dodges).toBeGreaterThanOrEqual(s.stats.dodges);
      expect(n.stats.damageTakenInRecovery).toBeGreaterThanOrEqual(s.stats.damageTakenInRecovery);
      expect(n.stats.elapsedCombatTicks).toBeGreaterThanOrEqual(s.stats.elapsedCombatTicks);
      expect(n.stats.elapsedCombatTicks).toBeLessThanOrEqual(n.tick);
      expect(n.counterTicksLeft).toBeGreaterThanOrEqual(0);
      expect(n.counterTicksLeft).toBeLessThanOrEqual(CFG.counterWindowTicks);
      s = n;
    }
  });
});

describe('terminal immutability after play (task 4.18)', () => {
  it('a won state reached by play is returned unchanged for every later input', () => {
    const start = reflection({
      reveal: { started: true, remaining: 0, complete: true },
      enemy: fighter(240, -1, { ...FROZEN, health: CFG.damage.quick }),
    });
    const won = until(tick(start, keys({ quick: true })), (x) => x.session !== 'playing', 30);
    expect(won.session).toBe('won');
    expect(step(won, START)).toBe(won);
    expect(tick(won, keys({ jump: true, quick: true, block: true }))).toBe(won);
    expect(tick(won)).toBe(won);
  });
});

describe('attack selection counters (Batch 08-A.1)', () => {
  it('init starts both counters at 0', () => {
    const s = init(5);
    expect(s.selectionIndex).toBe(0);
    expect(s.standardStreak).toBe(0);
  });

  it('only ordinary enemy commits advance selectionIndex (an idle player gives no adaptive override in The Stranger)', () => {
    let s = step(init(9), START);
    let windups = 0;
    for (let i = 0; i < 900 && s.session === 'playing'; i += 1) {
      const n = tick(s, NONE);
      const committed = n.enemy.mode === 'windup' && s.enemy.mode !== 'windup';
      if (committed) windups += 1;
      // The counters never move without an enemy commit, and by exactly one with it.
      expect(n.selectionIndex).toBe(s.selectionIndex + (committed ? 1 : 0));
      expect(n.standardStreak).toBe(s.standardStreak + (committed ? 1 : 0));
      s = n;
    }
    expect(windups).toBeGreaterThan(0);
    expect(s.selectionIndex).toBe(windups);
    // The Stranger is 100 percent STANDARD, so the streak just counts commits.
    expect(s.standardStreak).toBe(windups);
  });

  it('resets the streak on a phase change and keeps selectionIndex', () => {
    const start = arena({
      enemyPhase: 'anomaly',
      phasesEntered: ['stranger', 'anomaly'],
      player: fighter(180, 1),
      enemy: farEnemy({ health: 40 }),
      transition: { remaining: 1 },
      selectionIndex: 7,
      standardStreak: 3,
    });
    const s = tick(start);
    expect(s.enemyPhase).toBe('entity');
    expect(s.standardStreak).toBe(0);
    expect(s.selectionIndex).toBe(7);
  });

  it('a retry (fresh init) resets both counters', () => {
    const dirty = { ...init(5), selectionIndex: 9, standardStreak: 3 };
    const fresh = init(5);
    expect(dirty.selectionIndex).toBe(9);
    expect(fresh.selectionIndex).toBe(0);
    expect(fresh.standardStreak).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Batch 08-A.1: jump-dodge counter reward (task 4.23, Req 22.33 to 22.39)
// ---------------------------------------------------------------------------

describe('jump-dodge counter reward (task 4.23)', () => {
  const LOW = enemyAttackSpec(CFG, 'entity', 'low');
  const HIGH = enemyAttackSpec(CFG, 'entity', 'high');

  /** An enemy in its Active window with a committed LOW instance (`kind` heavy, like every LOW attack). */
  const lowAttacker = (id: number, over: Partial<Fighter> = {}, x = 230): Fighter =>
    fighter(x, -1, {
      mode: 'active',
      modeTicks: 3,
      attack: { id, kind: 'heavy', resolved: false, spec: { ...LOW } },
      ...over,
    });
  /** The player in the air, high above the LOW band (240 sub-units), idle (so it keeps horizontal control). */
  const jumper = (over: Partial<Fighter> = {}): Fighter =>
    fighter(180, 1, { airborne: true, y: 500, vy: 0, ...over });
  const withLow = (id: number, candidate: boolean): Partial<State> => ({ lowDodge: { attackId: id, candidate } });

  it('registers a qualifying jump over LOW exactly once and opens the full window after the landing recovery', () => {
    let s = arena({ player: jumper(), enemy: lowAttacker(80), nextAttackId: 81 });
    s = tick(s);
    expect(s.lowDodge).toEqual({ attackId: 80, candidate: true });
    expect(s.stats.lowDodges).toBe(0);
    s = ticks(s, 1);
    expect(s.lowDodge).toEqual({ attackId: 80, candidate: true });
    // Third tick: the instance enters Recovery unresolved, so the dodge registers and stays pending (airborne).
    s = tick(s);
    expect(s.enemy.mode).toBe('recovery');
    expect(s.stats.lowDodges).toBe(1);
    expect(s.lastDodgedAttackId).toBe(80);
    expect(s.pendingDodgeReward).toBe(true);
    expect(s.lowDodge).toBeNull();
    expect(s.counterTicksLeft).toBe(0);
    expect(s.player.health).toBe(100);

    // Pending through the fall and the landing recovery, opens on the first idle tick.
    let prev = s;
    let cur = s;
    for (let i = 0; i < 60 && cur.counterTicksLeft === 0; i += 1) {
      prev = cur;
      cur = tick(cur);
      expect(cur.stats.lowDodges).toBe(1);
    }
    expect(cur.counterTicksLeft).toBe(CFG.counterWindowTicks);
    expect(cur.counterSource).toBe('dodge');
    expect(cur.pendingDodgeReward).toBe(false);
    expect(cur.player.airborne).toBe(false);
    expect(cur.player.mode).toBe('idle');
    expect(prev.player.mode).toBe('landing');
    expect(prev.pendingDodgeReward).toBe(true);
    expect(prev.counterTicksLeft).toBe(0);

    // The window lasts exactly counterWindowTicks ticks, and the source is dropped when it closes.
    const almost = ticks(cur, CFG.counterWindowTicks - 1);
    expect(almost.counterTicksLeft).toBe(1);
    expect(almost.counterSource).toBe('dodge');
    const closed = tick(almost);
    expect(closed.counterTicksLeft).toBe(0);
    expect(closed.counterSource).toBeNull();
    expect(closed.stats.lowDodges).toBe(1);
  });

  it('opens the window at once when the player is already grounded and actionable at registration (crafted state)', () => {
    // With the default timings a player that jumped cannot be idle and grounded while the LOW Active window is
    // still running (landing always passes through `landing`), so the candidate is set directly here.
    const s = tick(arena({ player: fighter(180, 1), enemy: lowAttacker(81, { modeTicks: 1 }), ...withLow(81, true) }));
    expect(s.stats.lowDodges).toBe(1);
    expect(s.pendingDodgeReward).toBe(false);
    expect(s.counterTicksLeft).toBe(CFG.counterWindowTicks);
    expect(s.counterSource).toBe('dodge');
  });

  it('registers at most once per instance id, and again for a new instance without extending the window', () => {
    const repeated = tick(
      arena({ player: jumper(), enemy: lowAttacker(81, { modeTicks: 1 }), ...withLow(81, true), lastDodgedAttackId: 81 }),
    );
    expect(repeated.stats.lowDodges).toBe(0);
    expect(repeated.pendingDodgeReward).toBe(false);

    const first = tick(
      arena({ player: jumper(), enemy: lowAttacker(81, { modeTicks: 1 }), ...withLow(81, true), lastDodgedAttackId: 80 }),
    );
    expect(first.stats.lowDodges).toBe(1);
    expect(first.pendingDodgeReward).toBe(true);
    const second = tick({ ...first, enemy: lowAttacker(82, { modeTicks: 1 }), ...withLow(82, true) });
    expect(second.stats.lowDodges).toBe(2);
    expect(second.pendingDodgeReward).toBe(true);
    expect(second.counterTicksLeft).toBe(0);
  });

  it('grants nothing for a plain jump without an enemy attack', () => {
    const s = ticks(arena({ player: jumper(), enemy: farEnemy() }), 40);
    expect(s.stats.lowDodges).toBe(0);
    expect(s.pendingDodgeReward).toBe(false);
    expect(s.counterTicksLeft).toBe(0);
    expect(s.lowDodge).toBeNull();
  });

  it('grants nothing when the LOW attack is out of horizontal range', () => {
    const s = ticks(arena({ player: jumper(), enemy: lowAttacker(83, {}, 450), nextAttackId: 84 }), 3);
    expect(s.enemy.mode).toBe('recovery');
    expect(s.lowDodge).toBeNull();
    expect(s.stats.lowDodges).toBe(0);
    expect(s.pendingDodgeReward).toBe(false);
    expect(s.player.health).toBe(100);
  });

  it('grants nothing when the LOW attack is blocked (the block window is a block window)', () => {
    const s = ticks(arena({ player: fighter(180, 1), enemy: lowAttacker(84), nextAttackId: 85 }), 4, keys({ block: true }));
    expect(s.stats.successfulBlocks).toBe(1);
    expect(s.stats.lowDodges).toBe(0);
    expect(s.pendingDodgeReward).toBe(false);
    expect(s.counterSource).toBe('block');
    expect(s.counterTicksLeft).toBeGreaterThan(0);
  });

  it('grants nothing when the LOW attack hits', () => {
    const s = ticks(arena({ player: fighter(180, 1), enemy: lowAttacker(85), nextAttackId: 86 }), 4);
    expect(s.player.health).toBeLessThan(100);
    expect(s.stats.lowDodges).toBe(0);
    expect(s.pendingDodgeReward).toBe(false);
    expect(s.counterTicksLeft).toBe(0);
  });

  it('grants nothing for STANDARD or HIGH attacks, jumped or not, in range or not', () => {
    const standard = (x: number): Fighter =>
      fighter(x, -1, { mode: 'active', modeTicks: 3, attack: { id: 86, kind: 'quick', resolved: false } });
    const high = fighter(230, -1, {
      mode: 'active',
      modeTicks: 3,
      attack: { id: 87, kind: 'heavy', resolved: false, spec: { ...HIGH } },
    });
    const outcomes = [
      ticks(arena({ player: jumper(), enemy: standard(230), nextAttackId: 90 }), 4),
      ticks(arena({ player: jumper(), enemy: standard(450), nextAttackId: 90 }), 4),
      ticks(arena({ player: fighter(180, 1), enemy: high, nextAttackId: 90 }), 4),
      ticks(arena({ player: jumper(), enemy: high, nextAttackId: 90 }), 4),
    ];
    for (const s of outcomes) {
      expect(s.stats.lowDodges).toBe(0);
      expect(s.pendingDodgeReward).toBe(false);
      expect(s.lowDodge).toBeNull();
    }
  });

  it('does not stack or extend: the dodge opening resets an open window to counterWindowTicks', () => {
    const s = tick(
      arena({
        player: fighter(180, 1),
        enemy: farEnemy(),
        pendingDodgeReward: true,
        counterTicksLeft: 30,
        counterSource: 'block',
      }),
    );
    expect(s.counterTicksLeft).toBe(CFG.counterWindowTicks);
    expect(s.counterSource).toBe('dodge');
    expect(s.pendingDodgeReward).toBe(false);
    // A window that is nearly full is also set, never raised above the window length.
    const full = tick(
      arena({ player: fighter(180, 1), enemy: farEnemy(), pendingDodgeReward: true, counterTicksLeft: CFG.counterWindowTicks }),
    );
    expect(full.counterTicksLeft).toBe(CFG.counterWindowTicks);
  });

  it('keeps the reward pending while the player is not grounded and idle or moving', () => {
    for (const player of [jumper(), fighter(180, 1, { mode: 'landing', modeTicks: 3, landingTicksLeft: 3 }), fighter(180, 1, { mode: 'blocking' })]) {
      const s = tick(arena({ player, enemy: farEnemy(), pendingDodgeReward: true }), player.mode === 'blocking' ? keys({ block: true }) : NONE);
      expect(s.pendingDodgeReward).toBe(true);
      expect(s.counterTicksLeft).toBe(0);
    }
    const moving = tick(arena({ player: fighter(180, 1), enemy: farEnemy(), pendingDodgeReward: true }), keys({ right: true }));
    expect(moving.player.mode).toBe('moving');
    expect(moving.counterTicksLeft).toBe(CFG.counterWindowTicks);
  });

  it('a counter from a dodge window deals the single counter bonus (quick 6, heavy 15) and counts a dodge counter', () => {
    const counter = (kind: AttackKind): State => {
      const distance = CFG.attacks[kind].range;
      let s = arena({
        player: fighter(180, 1),
        enemy: fighter(180 + distance, -1, FROZEN),
        counterTicksLeft: CFG.counterWindowTicks,
        counterSource: 'dodge',
        pendingDodgeReward: true,
      });
      s = tick(s, kind === 'quick' ? keys({ quick: true }) : keys({ heavy: true }));
      expect(s.counterTicksLeft).toBe(0);
      expect(s.player.attack?.counter).toBe(true);
      for (let i = 0; i < 30; i += 1) s = tick(s);
      return s;
    };
    const quick = counter('quick');
    expect(quick.enemy.health).toBe(100 - 6);
    expect(quick.stats.counterHits).toBe(1);
    expect(quick.stats.dodgeCounters).toBe(1);
    const heavy = counter('heavy');
    expect(heavy.enemy.health).toBe(100 - 15);
    expect(heavy.stats.dodgeCounters).toBe(1);
  });

  it('a counter from a block window is not a dodge counter', () => {
    const distance = CFG.attacks.quick.range;
    let s = arena({
      player: fighter(180, 1),
      enemy: fighter(180 + distance, -1, FROZEN),
      counterTicksLeft: CFG.counterWindowTicks,
      counterSource: 'block',
    });
    s = ticks(tick(s, keys({ quick: true })), 30);
    expect(s.enemy.health).toBe(100 - 6);
    expect(s.stats.counterHits).toBe(1);
    expect(s.stats.dodgeCounters).toBe(0);
  });

  describe('cleanup of the pending reward and the candidate (Req 22.37)', () => {
    const hitter = (): Fighter =>
      fighter(230, -1, { mode: 'active', modeTicks: 4, attack: { id: 50, kind: 'quick', resolved: false } });
    const dirty: Partial<State> = { pendingDodgeReward: true, lowDodge: { attackId: 9, candidate: true } };

    it('player damage clears it and does not open the window', () => {
      const s = tick(arena({ player: fighter(180, 1), enemy: hitter(), nextAttackId: 51, ...dirty }));
      expect(s.player.health).toBeLessThan(100);
      expect(s.pendingDodgeReward).toBe(false);
      expect(s.lowDodge).toBeNull();
      expect(s.counterTicksLeft).toBe(0);
    });

    it('a transition start and the reveal start clear it', () => {
      const inFlight: Partial<State> = {
        player: fighter(180, 1, { mode: 'active', modeTicks: 3, attack: { id: 60, kind: 'quick', resolved: false } }),
        nextAttackId: 61,
        ...dirty,
      };
      const toTransition = tick(arena({ ...inFlight, enemy: fighter(240, -1, { ...FROZEN, health: 76 }) }));
      expect(toTransition.transition).not.toBeNull();
      expect(toTransition.pendingDodgeReward).toBe(false);
      expect(toTransition.lowDodge).toBeNull();
      const during = ticks(toTransition, 3);
      expect(during.pendingDodgeReward).toBe(false);

      const toReveal = tick(
        arena({
          ...inFlight,
          enemyPhase: 'entity',
          phasesEntered: ['stranger', 'anomaly', 'entity'],
          enemy: fighter(240, -1, { ...FROZEN, health: 11 }),
        }),
      );
      expect(toReveal.reveal.started).toBe(true);
      expect(toReveal.pendingDodgeReward).toBe(false);
      expect(toReveal.lowDodge).toBeNull();
    });

    it('a transition creates no candidate and registers nothing', () => {
      const s = tick(
        arena({
          player: jumper(),
          enemy: lowAttacker(88, { modeTicks: 1 }),
          transition: { remaining: 10 },
          ...withLow(88, true),
        }),
      );
      expect(s.stats.lowDodges).toBe(0);
      expect(s.pendingDodgeReward).toBe(false);
      expect(s.lowDodge).toBeNull();
    });

    it('init (a retry) starts clean', () => {
      const fresh = init(3);
      expect(fresh.pendingDodgeReward).toBe(false);
      expect(fresh.lowDodge).toBeNull();
      expect(fresh.lastDodgedAttackId).toBe(0);
      expect(fresh.counterSource).toBeNull();
      expect(fresh.stats.lowDodges).toBe(0);
      expect(fresh.stats.dodgeCounters).toBe(0);
    });

    it('a lost run and a won run clear it', () => {
      const lost = tick(arena({ player: fighter(180, 1, { health: 1 }), enemy: hitter(), nextAttackId: 51, ...dirty }));
      expect(lost.session).toBe('lost');
      expect(lost.pendingDodgeReward).toBe(false);
      expect(lost.lowDodge).toBeNull();

      const start = reflection({
        reveal: { started: true, remaining: 0, complete: true },
        enemy: fighter(240, -1, { ...FROZEN, health: CFG.damage.quick }),
        ...dirty,
      });
      const won = until(tick(start, keys({ quick: true })), (x) => x.session !== 'playing', 30);
      expect(won.session).toBe('won');
      expect(won.pendingDodgeReward).toBe(false);
      expect(won.lowDodge).toBeNull();
    });
  });
});
