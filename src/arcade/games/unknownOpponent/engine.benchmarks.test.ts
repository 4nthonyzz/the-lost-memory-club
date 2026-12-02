/**
 * Unknown Opponent strategic benchmarks (Batch 08-A, task 4.20, Requirements 26.12 to 26.14, 26.18, Property 62).
 *
 * Eight scripted bots play the REAL engine from `init(seed)` (then one `start` input) over a fixed seed list.
 * Every bot is a function of the public engine state only (positions, modes, the telegraphed attack of the
 * enemy, health, the Counter_Window), like a human watching the screen. Bots never read `rngSeed`, the enemy
 * decision timer, or the enemy script, and never edit state. They return a fresh held-key snapshot per tick,
 * so the engine sees genuine press and release transitions (an attack or jump press is down for one tick).
 *
 * The suite asserts RELATIONS and invariants only. No numeric balance limit is fixed here: such limits must be
 * set after an executed run (the implementing agent of this file did not execute it). Results are never logged.
 * No assertion enforces a session duration; the 2 to 3 minute target is an observation only (Req 26.15).
 */

import { describe, expect, it } from 'vitest';
import { DEFAULT_UNKNOWN_OPPONENT_CONFIG, effectiveAttack } from './config';
import type { AttackKind, HeldKeys, UnknownOpponentState } from './config';
import { init, step } from './engine';
import { canAct, releasedKeys } from './fighter';

const CFG = DEFAULT_UNKNOWN_OPPONENT_CONFIG;
const START = { kind: 'start' } as const;

/** Fixed seeds. 5 seeds x 8 scenarios keeps the workload bounded (at most 40 runs). */
const SEEDS: readonly number[] = [1, 2, 3, 4, 5];
/** Hard cap for the passive and attack-only scenarios: 60 Hz x 300 s. */
const CAP_DEFAULT = 60 * 300;
/** Hard cap for the tactical scenarios: 60 Hz x 600 s (the same cap the existing scripted-bot win test uses). */
const CAP_TACTICAL = 60 * 600;

// ---------------------------------------------------------------------------
// Metrics and runner
// ---------------------------------------------------------------------------

interface Metrics {
  outcome: 'won' | 'lost' | 'timeout';
  playerHealth: number;
  enemyHealth: number;
  score: number;
  elapsedTicks: number;
  elapsedSeconds: number;
  successfulBlocks: number;
  counterHits: number;
  dodges: number;
  lowDodges: number;
  dodgeCounters: number;
  damageTakenInRecovery: number;
}

type Bot = (s: UnknownOpponentState) => HeldKeys;

/** Runs one scenario from the real initial state. Only held keys are fed to the engine. */
function runScenario(makeBot: () => Bot, seed: number, tickCap: number): Metrics {
  const bot = makeBot();
  let s = step(init(seed), START);
  while (s.session === 'playing' && s.tick < tickCap) {
    s = step(s, { kind: 'tick', keys: bot(s) });
  }
  const outcome: Metrics['outcome'] = s.session === 'won' ? 'won' : s.session === 'lost' ? 'lost' : 'timeout';
  return {
    outcome,
    playerHealth: s.player.health,
    enemyHealth: s.enemy.health,
    score: s.score,
    elapsedTicks: s.tick,
    elapsedSeconds: s.tick / CFG.tickRate,
    successfulBlocks: s.stats.successfulBlocks,
    counterHits: s.stats.counterHits,
    dodges: s.stats.dodges,
    lowDodges: s.stats.lowDodges,
    dodgeCounters: s.stats.dodgeCounters,
    damageTakenInRecovery: s.stats.damageTakenInRecovery,
  };
}

// ---------------------------------------------------------------------------
// Observation helpers (what a human sees on screen)
// ---------------------------------------------------------------------------

/** Centre distance between the fighters. */
function distanceOf(s: UnknownOpponentState): number {
  return Math.abs(s.enemy.x - s.player.x);
}

/** Centre distance at which each PLAYER attack reaches (player ranges equal the attack table), with 4 units of margin. */
const PLAYER_REACH: Readonly<Record<AttackKind, number>> = {
  quick: CFG.attacks.quick.range - 4,
  heavy: CFG.attacks.heavy.range - 4,
};

interface Threat {
  category: 'standard' | 'low' | 'high';
  range: number;
  /** Ticks of Windup left (0 once Active). */
  windupLeft: number;
}

/** The telegraphed enemy attack that has not resolved yet (Windup or Active), or null. */
function threatOf(s: UnknownOpponentState): Threat | null {
  const en = s.enemy;
  const attack = en.attack;
  if (attack === undefined || attack.resolved) return null;
  if (en.mode !== 'windup' && en.mode !== 'active') return null;
  const spec = attack.spec;
  const range = spec?.range ?? effectiveAttack(CFG, s.enemyPhase, attack.kind).range;
  return { category: spec?.category ?? 'standard', range, windupLeft: en.mode === 'windup' ? en.modeTicks : 0 };
}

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

/** Ticks of walking needed to bring the distance down to the quick reach. */
function walkTicksToQuickReach(s: UnknownOpponentState): number {
  return Math.ceil(Math.max(0, distanceOf(s) - PLAYER_REACH.quick) / CFG.moveSpeed);
}

/** True when a quick attack started now (after walking in) can land before the enemy Recovery ends. */
function canPunishQuick(s: UnknownOpponentState): boolean {
  const left = vulnerableTicks(s);
  return left > 0 && walkTicksToQuickReach(s) + CFG.playerAttacks.quick.windup + 2 < left;
}

// ---------------------------------------------------------------------------
// Bots
// ---------------------------------------------------------------------------

/** 1. Inactive: no input at all. */
function makeInactiveBot(): Bot {
  return () => releasedKeys();
}

/**
 * 2, 3, 4. Attack spam without defense. Walks toward the enemy until the next attack reaches, then presses the
 * attack key again on the first tick the fighter can act (the key is down for one tick, then released).
 * Re-approaches whenever the enemy pushed the fighter out of reach. `sequence` is the attack order (J, K, or J,K).
 */
function makeSpamBot(sequence: readonly AttackKind[]): Bot {
  let cursor = 0;
  let prevPressed = false;
  return (s) => {
    const keys = releasedKeys();
    if (s.session === 'playing' && canAct(s.player)) {
      const kind: AttackKind = sequence[cursor % sequence.length] ?? 'quick';
      if (distanceOf(s) <= PLAYER_REACH[kind]) {
        if (!prevPressed) {
          if (kind === 'quick') keys.quick = true;
          else keys.heavy = true;
          cursor += 1;
        }
      } else {
        keys.right = true;
      }
    }
    prevPressed = keys.quick || keys.heavy;
    return keys;
  };
}

/**
 * 5. Prolonged blocking: holds L the whole run and never attacks. For 30 ticks of every 240 it releases L and
 * walks toward the enemy when the enemy is far away (blocking stops movement).
 */
function makeProlongedBlockBot(): Bot {
  return (s) => {
    const keys = releasedKeys();
    const approaching = s.tick % 240 < 30 && distanceOf(s) > 150;
    if (approaching) keys.right = true;
    else keys.block = true;
    return keys;
  };
}

/**
 * 6. Repeated jumping: presses W on the first tick it is grounded and able (a fresh press every time, no
 * auto re-jump), drifts toward the enemy while far away, and never attacks.
 */
function makeRepeatedJumpBot(): Bot {
  let prevJump = false;
  return (s) => {
    const keys = releasedKeys();
    if (s.session === 'playing') {
      if (distanceOf(s) > 120) keys.right = true;
      const grounded = !s.player.airborne && (s.player.mode === 'idle' || s.player.mode === 'moving');
      if (grounded && !prevJump) keys.jump = true;
    }
    prevJump = keys.jump;
    return keys;
  };
}

/**
 * 7. Tactical block and counter. Waits in place while the enemy approaches. Holds L while a STANDARD or LOW
 * attack is telegraphed (Windup or Active) and within its reach (a HIGH attack cannot reach a grounded fighter,
 * so no block is needed). When no threat shows, it releases L and attacks at once with a quick attack while the
 * Counter_Window is open and the enemy is in reach, or walks in and attacks during an enemy Recovery that is
 * long enough. A quick counter is chosen because it recovers before the enemy punish arrives.
 */
function makeTacticalBlockCounterBot(): Bot {
  let prevQuick = false;
  return (s) => {
    const keys = releasedKeys();
    if (s.session === 'playing' && canAct(s.player)) {
      const threat = threatOf(s);
      if (threat !== null) {
        if (threat.category !== 'high' && distanceOf(s) <= threat.range + 3) keys.block = true;
      } else if (s.counterTicksLeft > 0 && distanceOf(s) <= PLAYER_REACH.quick) {
        if (!prevQuick) keys.quick = true;
      } else if (canPunishQuick(s)) {
        if (walkTicksToQuickReach(s) > 0) keys.right = true;
        else if (!prevQuick) keys.quick = true;
      }
    }
    prevQuick = keys.quick;
    return keys;
  };
}

/**
 * 8. Tactical jump and punish. A LOW telegraph within reach: wait until the Windup has 16 or fewer ticks left,
 * then press W once, so the fighter is above the LOW band (24 units) during the whole Active window (fall back
 * to blocking when the jump window is missed). STANDARD: hold L. HIGH: step back and never jump (HIGH only
 * hits airborne fighters). Attacks only during an enemy Recovery that is long enough, with a quick attack.
 */
function makeTacticalJumpPunishBot(): Bot {
  let prevQuick = false;
  let prevJump = false;
  return (s) => {
    const keys = releasedKeys();
    if (s.session === 'playing' && canAct(s.player)) {
      const threat = threatOf(s);
      const inReach = threat !== null && distanceOf(s) <= threat.range + 3;
      if (threat !== null) {
        if (inReach && !s.player.airborne) {
          if (threat.category === 'low') {
            if (threat.windupLeft > 0) {
              if (threat.windupLeft <= 16 && !prevJump) keys.jump = true;
            } else {
              keys.block = true; // Active already and still grounded: too late to jump, block it.
            }
          } else if (threat.category === 'high') {
            keys.left = true;
          } else {
            keys.block = true;
          }
        }
      } else if (!s.player.airborne && canPunishQuick(s)) {
        if (walkTicksToQuickReach(s) > 0) keys.right = true;
        else if (!prevQuick) keys.quick = true;
      }
    }
    prevQuick = keys.quick;
    prevJump = keys.jump;
    return keys;
  };
}

// ---------------------------------------------------------------------------
// Scenario table, cached results, aggregates
// ---------------------------------------------------------------------------

type ScenarioName =
  | 'inactive'
  | 'spamQuick'
  | 'spamHeavy'
  | 'alternating'
  | 'prolongedBlock'
  | 'repeatedJump'
  | 'tacticalBlockCounter'
  | 'tacticalJumpPunish';

const SCENARIOS: Readonly<Record<ScenarioName, { make: () => Bot; cap: number }>> = {
  inactive: { make: makeInactiveBot, cap: CAP_DEFAULT },
  spamQuick: { make: () => makeSpamBot(['quick']), cap: CAP_DEFAULT },
  spamHeavy: { make: () => makeSpamBot(['heavy']), cap: CAP_DEFAULT },
  alternating: { make: () => makeSpamBot(['quick', 'heavy']), cap: CAP_DEFAULT },
  prolongedBlock: { make: makeProlongedBlockBot, cap: CAP_DEFAULT },
  repeatedJump: { make: makeRepeatedJumpBot, cap: CAP_DEFAULT },
  tacticalBlockCounter: { make: makeTacticalBlockCounterBot, cap: CAP_TACTICAL },
  tacticalJumpPunish: { make: makeTacticalJumpPunishBot, cap: CAP_TACTICAL },
};

const cache = new Map<ScenarioName, Metrics[]>();

/** Metrics of a scenario over `SEEDS`, computed once per file (runs are deterministic). */
function resultsOf(name: ScenarioName): Metrics[] {
  let list = cache.get(name);
  if (list === undefined) {
    const { make, cap } = SCENARIOS[name];
    list = SEEDS.map((seed) => runScenario(make, seed, cap));
    cache.set(name, list);
  }
  return list;
}

const winsOf = (list: readonly Metrics[]): number => list.filter((m) => m.outcome === 'won').length;
const meanPlayerHealth = (list: readonly Metrics[]): number =>
  list.reduce((sum, m) => sum + m.playerHealth, 0) / list.length;
const sumOf = (list: readonly Metrics[], pick: (m: Metrics) => number): number =>
  list.reduce((sum, m) => sum + pick(m), 0);

/** Invariants that every run of every scenario must satisfy (Req 26.13, Property 62: every run ends within its cap). */
function expectSane(m: Metrics, cap: number): void {
  // Ends by a win, a loss, or the cap, never beyond the cap.
  expect(m.elapsedTicks).toBeLessThanOrEqual(cap);
  if (m.outcome === 'timeout') expect(m.elapsedTicks).toBe(cap);
  expect(m.elapsedSeconds).toBeCloseTo(m.elapsedTicks / CFG.tickRate, 10);
  // Health, Score: integers in range, Score = 100 - enemy health.
  expect(Number.isInteger(m.playerHealth)).toBe(true);
  expect(m.playerHealth).toBeGreaterThanOrEqual(0);
  expect(m.playerHealth).toBeLessThanOrEqual(100);
  expect(m.enemyHealth).toBeGreaterThanOrEqual(0);
  expect(m.enemyHealth).toBeLessThanOrEqual(100);
  expect(m.score).toBeGreaterThanOrEqual(0);
  expect(m.score).toBeLessThanOrEqual(100);
  expect(m.score).toBe(100 - m.enemyHealth);
  // Outcome consistency.
  if (m.outcome === 'won') {
    expect(m.enemyHealth).toBe(0);
    expect(m.score).toBe(100);
  }
  if (m.outcome === 'lost') expect(m.playerHealth).toBe(0);
  if (m.outcome !== 'won') expect(m.enemyHealth).toBeGreaterThanOrEqual(1);
  // Stats are non-negative integers.
  for (const v of [m.successfulBlocks, m.counterHits, m.dodges, m.lowDodges, m.dodgeCounters, m.damageTakenInRecovery]) {
    expect(Number.isInteger(v)).toBe(true);
    expect(v).toBeGreaterThanOrEqual(0);
  }
  // Batch 08-A.1: a dodge counter needs a registered LOW dodge, and a dodge counter is also a counter hit.
  expect(m.dodgeCounters).toBeLessThanOrEqual(m.lowDodges);
  expect(m.dodgeCounters).toBeLessThanOrEqual(m.counterHits);
}

// Local timeout rationale for every `it` below: one scenario is at most 5 seeds x 18000 ticks (default cap) or
// 5 seeds x 36000 ticks (tactical cap) of the pure engine. 30000 ms is the bound used by the other bounded
// workloads of this module. The global Vitest timeout is unchanged. Tests that may trigger all eight scenarios
// when run alone (aggregate and determinism tests) use a larger local bound.
const SCENARIO_TIMEOUT_MS = 30000;
const AGGREGATE_TIMEOUT_MS = 120000;

describe('Unknown Opponent benchmarks: scenario 1, inactive player', () => {
  it('loses every seed without dealing damage (the enemy can defeat an inactive player)', () => {
    const list = resultsOf('inactive');
    for (const m of list) {
      expectSane(m, CAP_DEFAULT);
      expect(m.outcome).toBe('lost');
      expect(m.playerHealth).toBe(0);
      expect(m.enemyHealth).toBe(100);
      expect(m.score).toBe(0);
    }
  }, SCENARIO_TIMEOUT_MS);
});

describe('Unknown Opponent benchmarks: scenario 2, repeated J while approaching', () => {
  it('terminates deterministically within the cap with consistent metrics', () => {
    for (const m of resultsOf('spamQuick')) expectSane(m, CAP_DEFAULT);
  }, SCENARIO_TIMEOUT_MS);
});

describe('Unknown Opponent benchmarks: scenario 3, repeated K while approaching', () => {
  it('terminates deterministically within the cap with consistent metrics', () => {
    for (const m of resultsOf('spamHeavy')) expectSane(m, CAP_DEFAULT);
  }, SCENARIO_TIMEOUT_MS);
});

describe('Unknown Opponent benchmarks: scenario 4, alternating J and K without defense', () => {
  it('terminates deterministically within the cap with consistent metrics', () => {
    for (const m of resultsOf('alternating')) expectSane(m, CAP_DEFAULT);
  }, SCENARIO_TIMEOUT_MS);
});

describe('Unknown Opponent benchmarks: scenario 5, prolonged blocking', () => {
  it('never wins (it never attacks) and takes damage from the enemy pressure in at least one seed', () => {
    const list = resultsOf('prolongedBlock');
    for (const m of list) {
      expectSane(m, CAP_DEFAULT);
      // Without any player attack the enemy health cannot change, so a win is impossible.
      expect(m.outcome).not.toBe('won');
      expect(m.enemyHealth).toBe(100);
      expect(m.score).toBe(0);
    }
    // Chip damage of blocked heavy attacks and unblockable pressure must wear a passive player down.
    expect(list.some((m) => m.playerHealth < 100)).toBe(true);
  }, SCENARIO_TIMEOUT_MS);
});

describe('Unknown Opponent benchmarks: scenario 6, repeated jumping', () => {
  it('terminates within the cap and, never attacking, cannot win', () => {
    for (const m of resultsOf('repeatedJump')) {
      expectSane(m, CAP_DEFAULT);
      expect(m.outcome).not.toBe('won');
      expect(m.enemyHealth).toBe(100);
    }
  }, SCENARIO_TIMEOUT_MS);
});

describe('Unknown Opponent benchmarks: scenario 7, tactical block and counter', () => {
  it('terminates within the cap with consistent metrics', () => {
    for (const m of resultsOf('tacticalBlockCounter')) expectSane(m, CAP_TACTICAL);
  }, SCENARIO_TIMEOUT_MS);

  it('records successful blocks and counter hits (across the fixed seeds)', () => {
    const list = resultsOf('tacticalBlockCounter');
    expect(sumOf(list, (m) => m.successfulBlocks)).toBeGreaterThan(0);
    expect(sumOf(list, (m) => m.counterHits)).toBeGreaterThan(0);
  }, SCENARIO_TIMEOUT_MS);
});

describe('Unknown Opponent benchmarks: scenario 8, tactical jump and punish', () => {
  it('terminates within the cap with consistent metrics', () => {
    for (const m of resultsOf('tacticalJumpPunish')) expectSane(m, CAP_TACTICAL);
  }, SCENARIO_TIMEOUT_MS);

  it('records at least one dodge (a timed jump over a LOW attack) across the fixed seeds', () => {
    expect(sumOf(resultsOf('tacticalJumpPunish'), (m) => m.dodges)).toBeGreaterThan(0);
  }, SCENARIO_TIMEOUT_MS);
});

describe('Unknown Opponent benchmarks: regression relations (Property 62)', () => {
  const SPAM: readonly ScenarioName[] = ['spamQuick', 'spamHeavy', 'alternating'];
  const TACTICAL: readonly ScenarioName[] = ['tacticalBlockCounter', 'tacticalJumpPunish'];

  /** The tactical scenario with the most wins, ties broken by the higher mean final player health. */
  function bestTactical(): { name: ScenarioName; wins: number; meanHealth: number } {
    const rows = TACTICAL.map((name) => {
      const list = resultsOf(name);
      return { name, wins: winsOf(list), meanHealth: meanPlayerHealth(list) };
    });
    return rows.reduce((a, b) => (b.wins > a.wins || (b.wins === a.wins && b.meanHealth > a.meanHealth) ? b : a));
  }

  it('at least one tactical scenario wins from the initial state in at least one seed', () => {
    // Runs start at `init(seed)` + `start`, with no state manipulation.
    const totalWins = TACTICAL.reduce((sum, name) => sum + winsOf(resultsOf(name)), 0);
    expect(totalWins).toBeGreaterThanOrEqual(1);
  }, AGGREGATE_TIMEOUT_MS);

  it('no repetitive attack-only scenario is both more successful and safer than the best tactical scenario', () => {
    // Formulation: a spam scenario "consistently dominates" only if it wins MORE seeds than the best tactical
    // scenario AND ends with a HIGHER mean final player health. Dominance in either measure alone is not enough,
    // so the assertion fails only when spam is better on both. It must not hold for any of J, K, or J+K.
    const best = bestTactical();
    for (const name of SPAM) {
      const list = resultsOf(name);
      const dominates = winsOf(list) > best.wins && meanPlayerHealth(list) > best.meanHealth;
      expect(dominates, `${name} dominates ${best.name}`).toBe(false);
    }
  }, AGGREGATE_TIMEOUT_MS);

  it('no repetitive attack-only scenario wins every seed (spam is not reliably safe)', () => {
    // A strategy that wins all fixed seeds would be consistently effective, which Requirement 26.14 forbids.
    for (const name of SPAM) {
      expect(winsOf(resultsOf(name)), `${name} wins`).toBeLessThan(SEEDS.length);
    }
  }, AGGREGATE_TIMEOUT_MS);

  it('at least one spam scenario loses a seed or ends with less mean player health than the best tactical scenario', () => {
    const best = bestTactical();
    const spamIsWorse = SPAM.some((name) => {
      const list = resultsOf(name);
      return list.some((m) => m.outcome === 'lost') || meanPlayerHealth(list) < best.meanHealth;
    });
    expect(spamIsWorse).toBe(true);
  }, AGGREGATE_TIMEOUT_MS);

  it('the inactive scenario loses every seed and is never better than a tactical scenario', () => {
    expect(winsOf(resultsOf('inactive'))).toBe(0);
    expect(resultsOf('inactive').every((m) => m.outcome === 'lost')).toBe(true);
    const best = bestTactical();
    expect(best.wins).toBeGreaterThanOrEqual(winsOf(resultsOf('inactive')));
  }, AGGREGATE_TIMEOUT_MS);
});

describe('Manual balance diagnostics', () => {
  it('prints all strategy metrics', () => {
    const names = Object.keys(SCENARIOS) as ScenarioName[];

    console.table(
      names.map((name) => {
        const results = resultsOf(name);

        return {
          strategy: name,
          wins: winsOf(results),
          losses: results.filter(
            (m) => m.outcome === 'lost'
          ).length,
          timeouts: results.filter(
            (m) => m.outcome === 'timeout'
          ).length,
          avgPlayerHP: meanPlayerHealth(results).toFixed(1),
          avgEnemyHP: (
            sumOf(results, (m) => m.enemyHealth) /
            results.length
          ).toFixed(1),
          avgSeconds: (
            sumOf(results, (m) => m.elapsedSeconds) /
            results.length
          ).toFixed(1),
          blocks: sumOf(results, (m) => m.successfulBlocks),
          counters: sumOf(results, (m) => m.counterHits),
          lowDodges: sumOf(results, (m) => m.lowDodges),
          dodgeCounters: sumOf(results, (m) => m.dodgeCounters),
          recoveryDamage: sumOf(
            results,
            (m) => m.damageTakenInRecovery
          ),
        };
      })
    );
  }, 120000);
});

describe('Unknown Opponent benchmarks: determinism', () => {
  it('the same seed and the same bot give identical metrics in every scenario', () => {
    const names = Object.keys(SCENARIOS) as ScenarioName[];
    for (const name of names) {
      const { make, cap } = SCENARIOS[name];
      const first = resultsOf(name)[0];
      expect(first).toBeDefined();
      expect(runScenario(make, SEEDS[0] ?? 1, cap)).toEqual(first);
    }
  }, AGGREGATE_TIMEOUT_MS); // Re-runs one seed of each of the 8 scenarios (plus the cached runs if run alone).
});
