/**
 * Unknown Opponent full-run tests (Req 22.9 to 22.12, 24.14 to 24.18, 25.1 to 25.7): seeded random
 * invariants, a scripted winning bot, an idle losing run, and constructed simultaneous-outcome states.
 * Mechanics (single-tick rules) live in engine.test.ts.
 */

import { describe, expect, it } from 'vitest';
import { next } from '../../shared/rng';
import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import { DEFAULT_UNKNOWN_OPPONENT_CONFIG, ENEMY_PHASES, effectiveAttack } from './config';
import type { Fighter, HeldKeys, UnknownOpponentState } from './config';
import { init, isRevealActive, isRevealMessageVisible, phaseForHealth, revealProgress, step } from './engine';
import { canAct, releasedKeys } from './fighter';

const CFG = DEFAULT_UNKNOWN_OPPONENT_CONFIG;
const ITERATIONS = DEFAULT_SHARED_LIMITS.propertyIterations;
const START = { kind: 'start' } as const;

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

function makeRand(seed: number): () => number {
  let s = seed | 0;
  return () => {
    const r = next(s);
    s = r.seed;
    return r.value;
  };
}

function playing(seed: number): UnknownOpponentState {
  return step(init(seed), START);
}

function tickWith(state: UnknownOpponentState, keys: HeldKeys): UnknownOpponentState {
  return step(state, { kind: 'tick', keys });
}

/** Random held keys: each key toggles with its own probability, so presses and releases both occur. */
function randomKeys(rand: () => number, prev: HeldKeys): HeldKeys {
  const flip = (v: boolean, p: number): boolean => (rand() < p ? !v : v);
  return {
    left: flip(prev.left, 0.1),
    right: flip(prev.right, 0.15),
    jump: flip(prev.jump, 0.05),
    quick: flip(prev.quick, 0.3),
    heavy: flip(prev.heavy, 0.1),
    block: flip(prev.block, 0.1),
  };
}

/** Centre distance at which the tactical bot's quick attack reaches (player quick range is 60, 4 units of margin). */
const QUICK_REACH = CFG.attacks.quick.range - 4;

/** Ticks the enemy stays unable to block or attack: the rest of its Active window plus its Recovery. */
function vulnerableTicks(s: UnknownOpponentState): number {
  const en = s.enemy;
  if (en.mode === 'recovery') return en.modeTicks;
  if (en.mode === 'active' && en.attack !== undefined && en.attack.resolved) {
    const recovery = en.attack.spec?.recovery ?? effectiveAttack(CFG, s.enemyPhase, en.attack.kind).recovery;
    return en.modeTicks + recovery;
  }
  return 0;
}

/**
 * Tactical scripted bot. It reads only the visible state (never the hidden RNG) and uses real press and release
 * transitions: J is pressed on one tick and released on the next. Every key it sends is recomputed per tick.
 *   - waits in place while the enemy approaches and decides (no jumps, no heavy attacks, no pre-emptive pokes);
 *   - holds L while an unresolved enemy attack is in Windup or Active and within its reach (a blocked quick costs
 *     nothing, a blocked heavy or low costs a small chip, a HIGH attack cannot reach a grounded player);
 *   - when the enemy is in Recovery (after its attack was blocked or whiffed, which opens the Counter_Window on a
 *     block), walks in with D and presses J once the quick attack can still land before the Recovery ends.
 * A quick counter is deliberately chosen: it recovers before the enemy's own punish arrives, so the bot can block
 * again in time.
 */
function makeBot(): (s: UnknownOpponentState) => HeldKeys {
  let prevQuick = false;
  return (s) => {
    const keys = releasedKeys();
    if (canAct(s.player) && s.session === 'playing') {
      const en = s.enemy;
      const d = Math.abs(en.x - s.player.x);
      const attack = en.attack;
      const threat = attack !== undefined && !attack.resolved && (en.mode === 'windup' || en.mode === 'active');
      if (threat && attack !== undefined) {
        const reach = (attack.spec?.range ?? effectiveAttack(CFG, s.enemyPhase, attack.kind).range) + 3;
        if (d <= reach) keys.block = true;
      } else {
        const left = vulnerableTicks(s);
        const walk = Math.ceil(Math.max(0, d - QUICK_REACH) / CFG.moveSpeed);
        // Windup of the quick attack plus a small safety margin must fit into the remaining Recovery.
        if (left > 0 && walk + CFG.playerAttacks.quick.windup + 2 < left) {
          if (walk > 0) keys.right = true;
          else if (!prevQuick) keys.quick = true;
        }
      }
    }
    prevQuick = keys.quick;
    return keys;
  };
}

describe('Unknown Opponent: seeded random-run invariants', () => {
  it('holds the run invariants over seeded random and noisy-bot scripts', () => {
    for (let i = 0; i < ITERATIONS; i += 1) {
      const rand = makeRand(0x5eed + i * 7919);
      const bot = makeBot();
      const noisyBot = i % 2 === 1;
      let keys = releasedKeys();
      let prev = deepFreeze(playing(i + 1));
      let revealStarts = 0;
      for (let t = 0; t < 3000; t += 1) {
        keys = noisyBot && rand() > 0.1 ? bot(prev) : randomKeys(rand, keys);
        const cur = step(prev, { kind: 'tick', keys: deepFreeze({ ...keys }) });

        expect(Number.isInteger(cur.score)).toBe(true);
        expect(cur.score).toBeGreaterThanOrEqual(prev.score);
        expect(cur.score).toBeLessThanOrEqual(100);
        expect(cur.enemy.health).toBeLessThanOrEqual(prev.enemy.health);
        if (cur.session === 'playing') expect(cur.score).toBe(100 - cur.enemy.health);
        if (!cur.reveal.complete) expect(cur.enemy.health).toBeGreaterThanOrEqual(1);

        // Phases: a prefix of the fixed order, each at most once, one step at a time, never skipped.
        expect(cur.phasesEntered).toEqual(ENEMY_PHASES.slice(0, cur.phasesEntered.length));
        expect(cur.phasesEntered.length - prev.phasesEntered.length).toBeLessThanOrEqual(1);
        expect(cur.enemyPhase).toBe(cur.phasesEntered[cur.phasesEntered.length - 1]);
        const derived = ENEMY_PHASES.indexOf(phaseForHealth(cur.enemy.health));
        expect(derived).toBeLessThanOrEqual(ENEMY_PHASES.indexOf(cur.enemyPhase) + 1);
        if (cur.session === 'playing' && cur.transition === null) {
          expect(phaseForHealth(cur.enemy.health)).toBe(cur.enemyPhase);
        }

        // Reveal: once, only in the Reflection; a win needs the completed reveal.
        if (!prev.reveal.started && cur.reveal.started) revealStarts += 1;
        if (prev.reveal.started) expect(cur.reveal.started).toBe(true);
        if (cur.reveal.started) {
          expect(cur.enemyPhase).toBe('reflection');
          expect(cur.label).toBe('YOU');
        }
        if (cur.session === 'won') expect(cur.reveal.complete).toBe(true);

        prev = deepFreeze(cur);
        if (cur.session !== 'playing') break;
      }
      expect(revealStarts).toBeLessThanOrEqual(1);
      if (prev.session !== 'playing') {
        for (const input of [START, { kind: 'tick', keys: releasedKeys() } as const]) {
          expect(step(prev, input)).toBe(prev);
        }
      }
    }
  }, 30000); // 100 runs x 3000 ticks with deep-frozen states
});

describe('Unknown Opponent: complete scripted runs', () => {
  function runBot(seed: number, maxTicks: number): UnknownOpponentState {
    const bot = makeBot();
    let s = playing(seed);
    while (s.session === 'playing' && s.tick < maxTicks) s = tickWith(s, bot(s));
    return s;
  }

  it('the tactical bot wins at least one of 10 seeds with the full phase sequence and the reveal', () => {
    const MAX_TICKS = 60 * 600;
    let wins = 0;
    for (let seed = 1; seed <= 10; seed += 1) {
      const s = runBot(seed, MAX_TICKS);
      // Every run either ends or reaches the cap, and a lost run never skips or repeats a phase.
      expect(s.session === 'playing' ? s.tick >= MAX_TICKS : true).toBe(true);
      expect(s.phasesEntered).toEqual(ENEMY_PHASES.slice(0, s.phasesEntered.length));
      if (s.session !== 'won') continue;
      wins += 1;
      expect(s.score).toBe(100);
      expect(s.enemy.health).toBe(0);
      expect(s.phasesEntered).toEqual([...ENEMY_PHASES]);
      expect(s.reveal.complete).toBe(true);
      expect(s.label).toBe('YOU');
      expect(isRevealActive(s)).toBe(false);
      expect(isRevealMessageVisible(s)).toBe(true);
      expect(revealProgress(s)).toBe(1);
      expect(s.tick).toBeLessThanOrEqual(MAX_TICKS);
    }
    // The bot is a plain state machine, not a solver: the engine adapts (reaction and preemptive blocks), so only
    // "at least one win in 10 seeds" is asserted, not a win rate.
    expect(wins).toBeGreaterThanOrEqual(1);
  }, 60000); // Up to 10 runs of 36000 ticks each.

  it('a bot run is deterministic: the same seed gives the same final state', () => {
    const a = runBot(2, 6000);
    const b = runBot(2, 6000);
    expect(b).toEqual(a);
    expect(a.session === 'playing' ? a.tick >= 6000 : true).toBe(true);
  }, 30000);

  it('an idle player loses in the Stranger with score 0 and no win', () => {
    for (let seed = 1; seed <= 5; seed += 1) {
      let s = playing(seed);
      while (s.session === 'playing' && s.tick < 20000) s = tickWith(s, releasedKeys());
      expect(s.session).toBe('lost');
      expect(s.player.health).toBe(0);
      expect(s.enemy.health).toBe(100);
      expect(s.enemyPhase).toBe('stranger');
      expect(s.phasesEntered).toEqual(['stranger']);
      expect(s.reveal.started).toBe(false);
      expect(s.label).toBe('UNKNOWN');
      expect(s.score).toBe(0);
    }
  });
});

describe('Unknown Opponent: constructed simultaneous outcomes', () => {
  // Each fighter has exactly the health that the other's quick hit removes (player 4, enemy quick 6).
  const activeQuick = (x: number, id: number): Fighter => ({
    x,
    facing: x < 320 ? 1 : -1,
    health: x < 320 ? CFG.attacks.quick.damage : CFG.damage.quick,
    mode: 'active',
    modeTicks: 3,
    y: 0,
    vy: 0,
    airborne: false,
    landingTicksLeft: 0,
    attack: { id, kind: 'quick', resolved: false },
  });

  function duel(over: Partial<UnknownOpponentState>): UnknownOpponentState {
    return deepFreeze({ ...playing(3), player: activeQuick(300, 1), enemy: activeQuick(340, 2), ...over });
  }

  it('both healths reach 0 on the same tick after the reveal completed: the player wins', () => {
    const s = duel({
      enemyPhase: 'reflection',
      phasesEntered: [...ENEMY_PHASES],
      reveal: { started: true, remaining: 0, complete: true },
      label: 'YOU',
    });
    const out = tickWith(s, releasedKeys());
    expect(out.session).toBe('won');
    expect(out.player.health).toBe(0);
    expect(out.enemy.health).toBe(0);
    expect(out.score).toBe(100);
  });

  it('a loss on the tick of a phase clamp keeps the old phase and starts no transition', () => {
    // Player quick damage is 4, so 76 - 4 = 72 crosses the boundary 75 and is clamped to it.
    const s = duel({ enemy: { ...activeQuick(340, 2), health: 76 } });
    const out = tickWith(s, releasedKeys());
    expect(out.session).toBe('lost');
    expect(out.player.health).toBe(0);
    expect(out.enemy.health).toBe(75);
    expect(out.enemyPhase).toBe('stranger');
    expect(out.phasesEntered).toEqual(['stranger']);
    expect(out.transition).toBeNull();
  });

  it('a constructed health 0 during a transition is a defensive loss that does not advance it', () => {
    const s = deepFreeze({
      ...playing(4),
      player: { ...playing(4).player, health: 0 },
      enemy: { ...playing(4).enemy, health: 75 },
      transition: { remaining: 30 },
    });
    const out = tickWith(s, releasedKeys());
    expect(out.session).toBe('lost');
    expect(out.transition).toEqual({ remaining: 30 });
    expect(out.enemyPhase).toBe('stranger');
    expect(out.phasesEntered).toEqual(['stranger']);
    expect(out.tick).toBe(s.tick);
  });

  it('a constructed health 0 mid-reveal is a defensive loss that does not advance the reveal', () => {
    const base = playing(5);
    const s = deepFreeze({
      ...base,
      player: { ...base.player, health: 0 },
      enemy: { ...base.enemy, health: 10 },
      enemyPhase: 'reflection' as const,
      phasesEntered: [...ENEMY_PHASES],
      reveal: { started: true, remaining: 100, complete: false },
      label: 'YOU' as const,
    });
    const out = tickWith(s, releasedKeys());
    expect(out.session).toBe('lost');
    expect(out.reveal).toEqual({ started: true, remaining: 100, complete: false });
    expect(out.tick).toBe(s.tick);
    expect(step(out, START)).toBe(out);
  });
});
