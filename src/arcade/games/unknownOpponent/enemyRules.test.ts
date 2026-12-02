import { describe, expect, it } from 'vitest';
import { mixSeed, nextInt } from '../../shared/rng';
import { DEFAULT_UNKNOWN_OPPONENT_CONFIG, ENEMY_PHASES, effectiveAttack } from './config';
import type { AttackPattern, EnemyPhase, FighterMode } from './config';
import { INITIAL_SCRIPT_STATE, availableAttackIds, nextPattern, selectAttack } from './enemyScript';
import type { ScriptState } from './enemyScript';
import {
  advanceMoveCarry,
  airtimeOf,
  atArenaEdge,
  blockReactionPercent,
  createEnemyCounters,
  decide,
  fighterDistance,
  PREEMPTIVE_BLOCK_RECENCY_TICKS,
  toEnemyAction,
  updateEnemyCounters,
} from './enemyRules';
import type { EnemyContext, EnemyCounters, ObservedPlayer } from './enemyRules';
import { emptyHistory } from './playerHistory';
import type { PlayerHistory } from './playerHistory';

const CFG = DEFAULT_UNKNOWN_OPPONENT_CONFIG;
const ITERATIONS = 100;

function seedFor(i: number): number {
  return mixSeed(0x1badf00d, i);
}

/** Small mutable RNG wrapper for test generators. */
function makeRng(seed: number) {
  const state = { seed };
  return {
    int(max: number): number {
      const r = nextInt(state.seed, max);
      state.seed = r.seed;
      return r.value;
    },
    chance(percent: number): boolean {
      return this.int(100) < percent;
    },
  };
}

function pickPattern(phase: EnemyPhase, seed: number): AttackPattern {
  return nextPattern(INITIAL_SCRIPT_STATE, phase, seed).pattern;
}

function makeCtx(over: Partial<EnemyContext> = {}): EnemyContext {
  return {
    ...createEnemyCounters(CFG, 'stranger'),
    phase: 'stranger',
    mode: 'idle',
    transitioning: false,
    revealing: false,
    distance: 200,
    atEdge: false,
    selected: CFG.patterns.stranger[0],
    ...over,
  };
}

function rangeOf(phase: EnemyPhase, pattern: AttackPattern): number {
  return effectiveAttack(CFG, phase, pattern.kind).range;
}

function withCounters(ctx: EnemyContext, counters: EnemyCounters): EnemyContext {
  return { ...ctx, ...counters };
}

describe('distance helpers', () => {
  it('measures the centre-to-centre distance, symmetric and never negative', () => {
    expect(fighterDistance(420, 180)).toBe(240);
    expect(fighterDistance(200, 180)).toBe(20);
    expect(fighterDistance(180, 200)).toBe(20);
    expect(fighterDistance(300, 300)).toBe(0);
  });

  it('keeps the retreat band reachable: the minimum centre separation is below retreatBelow', () => {
    expect(CFG.fighterWidth).toBeLessThan(CFG.retreatBelow);
    const d = fighterDistance(300 + CFG.fighterWidth, 300);
    expect(d).toBe(CFG.fighterWidth);
    expect(decide(makeCtx({ distance: d, decisionTimer: 20 }), CFG).action).toBe('retreat');
  });

  it('detects the arena edge on the side away from the player', () => {
    // fighterWidth is 30, so the centre bounds are 15 and 585.
    expect(atArenaEdge(585, 300, CFG)).toBe(true);
    expect(atArenaEdge(560, 300, CFG)).toBe(false);
    expect(atArenaEdge(15, 300, CFG)).toBe(true);
    expect(atArenaEdge(100, 300, CFG)).toBe(false);
    // Enemy on the left with room: away is left. Enemy at the right wall but left of the player: not at the edge.
    expect(atArenaEdge(580, 590, CFG)).toBe(false);
  });
});

describe('enemy script (nextPattern)', () => {
  it('is deterministic and threads the seed', () => {
    for (let i = 0; i < ITERATIONS; i++) {
      for (const phase of ENEMY_PHASES) {
        const a = nextPattern(INITIAL_SCRIPT_STATE, phase, seedFor(i));
        const b = nextPattern(INITIAL_SCRIPT_STATE, phase, seedFor(i));
        expect(a).toEqual(b);
        expect(CFG.patterns[phase]).toContainEqual(
          expect.objectContaining({ kind: a.pattern.kind, pauseTicks: a.pattern.pauseTicks }),
        );
      }
    }
  });

  it('The Stranger plays its list in a fixed cyclic order after the first pick', () => {
    for (let i = 0; i < ITERATIONS; i++) {
      let state: ScriptState = INITIAL_SCRIPT_STATE;
      let seed = seedFor(i);
      let prev = -1;
      for (let k = 0; k < 12; k++) {
        const r = nextPattern(state, 'stranger', seed);
        if (prev >= 0) expect(r.scriptState.patternIndex).toBe((prev + 1) % CFG.patterns.stranger.length);
        prev = r.scriptState.patternIndex;
        state = r.scriptState;
        seed = r.seed;
      }
    }
  });

  it('other phases never repeat the same pattern index back to back', () => {
    for (let i = 0; i < ITERATIONS; i++) {
      for (const phase of ['anomaly', 'entity', 'reflection'] as const) {
        let state: ScriptState = INITIAL_SCRIPT_STATE;
        let seed = seedFor(i);
        for (let k = 0; k < 10; k++) {
          const r = nextPattern(state, phase, seed);
          expect(r.scriptState.patternIndex).not.toBe(state.patternIndex);
          state = r.scriptState;
          seed = r.seed;
        }
      }
    }
  });

  it('floors the Windup at minWindupTicks and at the effective phase Windup', () => {
    const lowConfig = {
      ...CFG,
      minWindupTicks: 30,
      patterns: { ...CFG.patterns, anomaly: [{ kind: 'quick' as const, windupTicks: 1, pauseTicks: 5 }] },
    };
    expect(nextPattern(INITIAL_SCRIPT_STATE, 'anomaly', 1, lowConfig).pattern.windupTicks).toBe(30);
    const entityHeavy = { ...CFG, patterns: { ...CFG.patterns, entity: [{ kind: 'heavy' as const, windupTicks: 36, pauseTicks: 5 }] } };
    expect(nextPattern(INITIAL_SCRIPT_STATE, 'entity', 1, entityHeavy).pattern.windupTicks).toBe(
      CFG.attacks.heavy.windup + CFG.entityWindupIncrease,
    );
  });
});

describe('enemy rule table: bands', () => {
  it('approaches when the player is farther than the attack range', () => {
    for (let i = 0; i < ITERATIONS; i++) {
      const rng = makeRng(seedFor(i));
      const phase = ENEMY_PHASES[rng.int(ENEMY_PHASES.length)];
      const selected = pickPattern(phase, seedFor(i));
      const ctx = makeCtx({
        phase,
        selected,
        mode: rng.chance(50) ? 'idle' : 'moving',
        distance: rangeOf(phase, selected) + 1 + rng.int(300),
        atEdge: rng.chance(50),
        decisionTimer: rng.int(CFG.decisionDelay[phase] + 1),
      });
      const d = decide(ctx, CFG);
      expect(d.action).toBe('approach');
      expect(toEnemyAction(d)).toBe('approach');
      expect(d.counters.engageWait).toBe(0);
    }
  });

  it('holds inside the attack range while the decision timer runs', () => {
    const d = decide(makeCtx({ distance: 50, decisionTimer: 20 }), CFG);
    expect(d.action).toBe('hold');
    expect(d.counters.decisionTimer).toBe(19);
    expect(d.counters.engageWait).toBe(1);
    expect(toEnemyAction(d)).toBe('engage');
  });

  it('retreats when closer than retreatBelow (example)', () => {
    const d = decide(makeCtx({ distance: 10, decisionTimer: 20 }), CFG);
    expect(d.action).toBe('retreat');
    expect(d.counters.retreatTicks).toBe(1);
    expect(toEnemyAction(d)).toBe('retreat');
  });

  it('never retreats at the arena edge, and still commits in bounded time', () => {
    for (let i = 0; i < ITERATIONS; i++) {
      const rng = makeRng(seedFor(i));
      let ctx = makeCtx({
        distance: rng.int(CFG.retreatBelow),
        atEdge: true,
        decisionTimer: 10_000,
      });
      let committed = false;
      for (let t = 0; t < CFG.maxRepositionTicks + CFG.maxEngageWaitTicks + 5; t++) {
        const d = decide(ctx, CFG);
        expect(d.action).not.toBe('retreat');
        expect(['reposition', 'windup']).toContain(d.action);
        if (d.action === 'windup') {
          committed = true;
          break;
        }
        ctx = withCounters(ctx, d.counters);
      }
      expect(committed).toBe(true);
    }
  });

  it('retreat is bounded by maxRetreatTicks when the player keeps closing in', () => {
    for (let i = 0; i < ITERATIONS; i++) {
      const rng = makeRng(seedFor(i));
      let ctx = makeCtx({ decisionTimer: 10_000 });
      let run = 0;
      let maxRun = 0;
      for (let t = 0; t < 400; t++) {
        ctx = { ...ctx, distance: rng.int(CFG.retreatBelow) };
        const d = decide(ctx, CFG);
        if (d.action === 'retreat') {
          run += 1;
          maxRun = Math.max(maxRun, run);
          expect(run).toBeLessThanOrEqual(CFG.maxRetreatTicks);
        } else {
          run = 0;
        }
        ctx = withCounters(ctx, d.counters);
      }
      expect(maxRun).toBe(CFG.maxRetreatTicks);
    }
  });

  it('a retreat ends when the distance reaches retreatBelow', () => {
    const d = decide(makeCtx({ distance: CFG.retreatBelow, decisionTimer: 20 }), CFG);
    expect(d.action).toBe('hold');
    expect(d.counters.retreatTicks).toBe(0);
  });
});

describe('enemy rule table: decision timer', () => {
  it('keeps counting across approach and retreat Ticks and is never reset by movement', () => {
    for (let i = 0; i < ITERATIONS; i++) {
      const rng = makeRng(seedFor(i));
      const phase = ENEMY_PHASES[rng.int(ENEMY_PHASES.length)];
      const selected = pickPattern(phase, seedFor(i));
      const start = CFG.decisionDelay[phase];
      let ctx = makeCtx({ phase, selected, decisionTimer: start });
      for (let t = 1; t <= start + 5; t++) {
        const far = rng.chance(50);
        ctx = {
          ...ctx,
          distance: far ? rangeOf(phase, selected) + 20 : rng.int(CFG.retreatBelow),
          atEdge: false,
        };
        const d = decide(ctx, CFG);
        expect(d.action).toBe(far ? 'approach' : 'retreat');
        expect(d.counters.decisionTimer).toBe(Math.max(0, start - t));
        ctx = withCounters(ctx, d.counters);
      }
    }
  });

  it('is reloaded only when an attack is committed', () => {
    const selected: AttackPattern = { kind: 'quick', windupTicks: 18, pauseTicks: 50 };
    const d = decide(makeCtx({ selected, distance: 50, decisionTimer: 1 }), CFG);
    expect(d.action).toBe('windup');
    expect(d.counters.decisionTimer).toBe(Math.max(CFG.decisionDelay.stranger, 50));
    expect(d.counters.engageWait).toBe(0);
  });
});

describe('enemy rule table: commits and Windup', () => {
  it('commits from any in-range context within maxEngageWaitTicks + decisionDelay', () => {
    for (let i = 0; i < ITERATIONS; i++) {
      const rng = makeRng(seedFor(i));
      const phase = ENEMY_PHASES[rng.int(ENEMY_PHASES.length)];
      const selected = pickPattern(phase, seedFor(i));
      const range = rangeOf(phase, selected);
      const tooClose = rng.chance(30);
      let ctx = makeCtx({
        phase,
        selected,
        mode: rng.chance(50) ? 'idle' : 'moving',
        distance: tooClose ? rng.int(CFG.retreatBelow) : CFG.retreatBelow + rng.int(range - CFG.retreatBelow + 1),
        atEdge: tooClose ? rng.chance(50) : false,
        decisionTimer: rng.int(CFG.decisionDelay[phase] + 1),
      });
      const bound = (tooClose ? CFG.maxRetreatTicks : 0) + CFG.maxEngageWaitTicks + CFG.decisionDelay[phase];
      let ticks = 0;
      let action = '';
      while (ticks < bound + 1) {
        ticks += 1;
        const d = decide(ctx, CFG);
        action = d.action;
        if (d.action === 'windup') break;
        ctx = withCounters(ctx, d.counters);
      }
      expect(action).toBe('windup');
      expect(ticks).toBeLessThanOrEqual(bound);
    }
  });

  it('commits at maxEngageWaitTicks even when the decision timer is still running', () => {
    let ctx = makeCtx({ distance: 50, decisionTimer: 10_000 });
    let ticks = 0;
    for (;;) {
      ticks += 1;
      const d = decide(ctx, CFG);
      if (d.action === 'windup') break;
      expect(ticks).toBeLessThan(CFG.maxEngageWaitTicks);
      ctx = withCounters(ctx, d.counters);
    }
    expect(ticks).toBe(CFG.maxEngageWaitTicks);
  });

  it('every attack starts with a Windup of at least minWindupTicks and the effective Windup', () => {
    for (let i = 0; i < ITERATIONS; i++) {
      for (const phase of ENEMY_PHASES) {
        const selected = pickPattern(phase, seedFor(i));
        const ctx = makeCtx({ phase, selected, distance: CFG.retreatBelow, decisionTimer: 0 });
        const d = decide(ctx, CFG);
        expect(d.action).toBe('windup');
        expect(d.kind).toBe(selected.kind);
        expect(d.windupTicks).toBeGreaterThanOrEqual(CFG.minWindupTicks);
        expect(d.windupTicks).toBeGreaterThanOrEqual(effectiveAttack(CFG, phase, selected.kind).windup);
      }
    }
  });

  it('raises a too-short pattern Windup to minWindupTicks', () => {
    const strict = { ...CFG, minWindupTicks: 30 };
    const selected: AttackPattern = { kind: 'quick', windupTicks: 1, pauseTicks: 0 };
    const d = decide(makeCtx({ selected, distance: 50, decisionTimer: 0 }), strict);
    expect(d.windupTicks).toBe(30);
  });

  it('takes no decision in windup, active, recovery, hit-stun, blocking, transition, reveal, or Enemy_Block', () => {
    const illegal: FighterMode[] = ['windup', 'active', 'recovery', 'hitstun', 'blocking'];
    for (let i = 0; i < ITERATIONS; i++) {
      const rng = makeRng(seedFor(i));
      const phase = ENEMY_PHASES[rng.int(ENEMY_PHASES.length)];
      const base = makeCtx({
        phase,
        selected: pickPattern(phase, seedFor(i)),
        distance: rng.int(300),
        atEdge: rng.chance(50),
        decisionTimer: 0,
        enemyBlockPending: true,
        enemyBlockCooldown: 0,
      });
      const cases: EnemyContext[] = [
        ...illegal.map((mode) => ({ ...base, mode })),
        { ...base, transitioning: true },
        { ...base, revealing: true },
        { ...base, blockTicksLeft: 1 + rng.int(CFG.enemyBlockTicks) },
      ];
      for (const c of cases) {
        const d = decide(c, CFG);
        expect(d.action).toBe('none');
        expect(d.counters).toEqual({
          decisionTimer: c.decisionTimer,
          retreatTicks: c.retreatTicks,
          engageWait: c.engageWait,
          repositionTicks: c.repositionTicks,
          recentEnemyHits: c.recentEnemyHits,
          enemyBlockPending: c.enemyBlockPending,
          enemyBlockCooldown: c.enemyBlockCooldown,
          blockTicksLeft: c.blockTicksLeft,
          moveCarry: c.moveCarry,
        });
        expect(toEnemyAction(d)).toBe('none');
      }
    }
  });
});

describe('phase-specific behavior', () => {
  function meanCycle(phase: EnemyPhase): number {
    let total = 0;
    let count = 0;
    for (let i = 0; i < ITERATIONS; i++) {
      let state: ScriptState = INITIAL_SCRIPT_STATE;
      let seed = seedFor(i);
      for (let k = 0; k < 30; k++) {
        const r = nextPattern(state, phase, seed);
        const eff = effectiveAttack(CFG, phase, r.pattern.kind);
        total +=
          r.pattern.windupTicks + eff.active + eff.recovery + Math.max(CFG.decisionDelay[phase], r.pattern.pauseTicks);
        count += 1;
        state = r.scriptState;
        seed = r.seed;
      }
    }
    return total / count;
  }

  it('The Anomaly attacks more often than The Stranger', () => {
    expect(meanCycle('anomaly')).toBeLessThan(meanCycle('stranger'));
  });

  it('The Entity has longer heavy Windups and a larger reach than The Stranger', () => {
    for (const kind of ['quick', 'heavy'] as const) {
      expect(effectiveAttack(CFG, 'entity', kind).range).toBeGreaterThan(effectiveAttack(CFG, 'stranger', kind).range);
    }
    expect(effectiveAttack(CFG, 'entity', 'heavy').windup).toBeGreaterThan(effectiveAttack(CFG, 'stranger', 'heavy').windup);
    for (let i = 0; i < ITERATIONS; i++) {
      const entity = pickPattern('entity', seedFor(i));
      if (entity.kind === 'heavy') expect(entity.windupTicks).toBeGreaterThan(CFG.attacks.heavy.windup);
    }
    // The larger reach changes the band: a distance just outside the Stranger range is inside the Entity range.
    const d = CFG.attacks.heavy.range + 5;
    const heavy: AttackPattern = { kind: 'heavy', windupTicks: 48, pauseTicks: 0 };
    expect(decide(makeCtx({ phase: 'stranger', selected: heavy, distance: d, decisionTimer: 5 }), CFG).action).toBe('approach');
    expect(decide(makeCtx({ phase: 'entity', selected: heavy, distance: d, decisionTimer: 5 }), CFG).action).toBe('hold');
  });

  it('The Reflection picks from its own pattern list', () => {
    for (let i = 0; i < ITERATIONS; i++) {
      const p = pickPattern('reflection', seedFor(i));
      expect(CFG.patterns.reflection.some((c) => c.kind === p.kind && c.pauseTicks === p.pauseTicks)).toBe(true);
    }
  });
});

describe('Enemy_Block', () => {
  function stepHits(counters: EnemyCounters, tick: number, hitsTaken: number): EnemyCounters {
    return updateEnemyCounters(counters, { tick, hitsTaken, blockStarted: false }, CFG);
  }

  it('triggers after blockAfterHits hits inside blockWindowTicks and lasts enemyBlockTicks', () => {
    let c = createEnemyCounters(CFG, 'stranger');
    c = stepHits(c, 10, 1);
    expect(c.enemyBlockPending).toBe(false);
    c = stepHits(c, 12, 1);
    expect(c.enemyBlockPending).toBe(true);
    const d = decide(makeCtx({ ...c, distance: 50 }), CFG);
    expect(d.action).toBe('block');
    expect(d.blockTicks).toBe(CFG.enemyBlockTicks);
    c = updateEnemyCounters(d.counters, { tick: 13, hitsTaken: 0, blockStarted: true }, CFG);
    expect(c.enemyBlockPending).toBe(false);
    let active = 1;
    for (let t = 14; ; t++) {
      c = stepHits(c, t, 0);
      if (c.blockTicksLeft === 0) break;
      active += 1;
    }
    expect(active).toBe(CFG.enemyBlockTicks);
    expect(c.enemyBlockCooldown).toBe(CFG.enemyBlockCooldownTicks);
  });

  it('does not trigger when the hits are spread beyond the window', () => {
    let c = createEnemyCounters(CFG, 'stranger');
    c = stepHits(c, 10, 1);
    c = stepHits(c, 10 + CFG.blockWindowTicks, 1);
    expect(c.enemyBlockPending).toBe(false);
    expect(decide(makeCtx({ ...c, distance: 50 }), CFG).action).not.toBe('block');
  });

  it('does not start in an illegal mode and starts once the enemy is legally able', () => {
    let c = createEnemyCounters(CFG, 'stranger');
    c = stepHits(c, 5, CFG.blockAfterHits);
    for (const mode of ['windup', 'active', 'recovery', 'hitstun'] as const) {
      expect(decide(makeCtx({ ...c, mode }), CFG).action).toBe('none');
    }
    expect(decide(makeCtx({ ...c, mode: 'moving', distance: 50 }), CFG).action).toBe('block');
  });

  it('does not start during the cooldown', () => {
    const c: EnemyCounters = { ...createEnemyCounters(CFG, 'stranger'), enemyBlockPending: true, enemyBlockCooldown: 5 };
    expect(decide(makeCtx({ ...c, distance: 50 }), CFG).action).not.toBe('block');
  });

  it('over random hit sequences: exact duration, never during cooldown, never while illegal, never indefinite', () => {
    let totalBlocks = 0;
    for (let i = 0; i < ITERATIONS; i++) {
      const rng = makeRng(seedFor(i));
      let counters = createEnemyCounters(CFG, 'stranger');
      let run = 0;
      let lastEnd = -1_000_000;
      for (let tick = 1; tick <= 1500; tick++) {
        const blockingNow = counters.blockTicksLeft > 0;
        const modes: FighterMode[] = ['idle', 'idle', 'moving', 'windup', 'active', 'recovery', 'hitstun'];
        const mode: FighterMode = blockingNow ? 'blocking' : modes[rng.int(modes.length)];
        const transitioning = !blockingNow && rng.chance(5);
        const revealing = !blockingNow && rng.chance(3);
        const ctx = makeCtx({
          ...counters,
          mode,
          transitioning,
          revealing,
          distance: rng.int(250),
          atEdge: rng.chance(30),
        });
        const d = decide(ctx, CFG);
        const started = d.action === 'block';
        if (started) {
          totalBlocks += 1;
          expect(mode === 'idle' || mode === 'moving').toBe(true);
          expect(transitioning || revealing).toBe(false);
          expect(counters.enemyBlockCooldown).toBe(0);
          expect(counters.blockTicksLeft).toBe(0);
          expect(tick - lastEnd).toBeGreaterThanOrEqual(CFG.enemyBlockCooldownTicks);
        }
        const hitsTaken = rng.chance(30) ? 1 + rng.int(2) : 0;
        counters = updateEnemyCounters(d.counters, { tick, hitsTaken, blockStarted: started }, CFG);
        if (counters.blockTicksLeft > 0) {
          run += 1;
          expect(run).toBeLessThanOrEqual(CFG.enemyBlockTicks);
        } else if (run > 0) {
          expect(run).toBe(CFG.enemyBlockTicks);
          run = 0;
          lastEnd = tick;
        }
      }
    }
    expect(totalBlocks).toBeGreaterThan(0);
  });
});

describe('determinism and key independence', () => {
  it('the same context always gives the same decision and the inputs are not mutated', () => {
    for (let i = 0; i < ITERATIONS; i++) {
      const rng = makeRng(seedFor(i));
      const phase = ENEMY_PHASES[rng.int(ENEMY_PHASES.length)];
      const ctx = makeCtx({
        phase,
        selected: pickPattern(phase, seedFor(i)),
        distance: rng.int(300),
        atEdge: rng.chance(50),
        decisionTimer: rng.int(60),
        engageWait: rng.int(CFG.maxEngageWaitTicks),
        retreatTicks: rng.int(CFG.maxRetreatTicks + 1),
        recentEnemyHits: Object.freeze([1, 2]),
      });
      Object.freeze(ctx);
      expect(decide(ctx, CFG)).toEqual(decide(ctx, CFG));
    }
  });

  it('a full simulated decision sequence is identical for the same seed', () => {
    function run(seed: number): string[] {
      const rng = makeRng(seed);
      let script: ScriptState = INITIAL_SCRIPT_STATE;
      let s = seed;
      let first = nextPattern(script, 'anomaly', s);
      script = first.scriptState;
      s = first.seed;
      let counters = createEnemyCounters(CFG, 'anomaly');
      let selected = first.pattern;
      const out: string[] = [];
      for (let tick = 1; tick <= 400; tick++) {
        const d = decide(makeCtx({ ...counters, phase: 'anomaly', selected, distance: rng.int(200) }), CFG);
        out.push(d.action);
        counters = updateEnemyCounters(d.counters, { tick, hitsTaken: rng.chance(10) ? 1 : 0, blockStarted: d.action === 'block' }, CFG);
        if (d.action === 'windup') {
          first = nextPattern(script, 'anomaly', s);
          script = first.scriptState;
          s = first.seed;
          selected = first.pattern;
        }
      }
      return out;
    }
    for (let i = 0; i < ITERATIONS; i++) {
      expect(run(seedFor(i))).toEqual(run(seedFor(i)));
    }
  });

  it('never reads player key state: no key parameter, and extra key fields change nothing', () => {
    expect(decide.length).toBe(2);
    const ctx = makeCtx({ distance: 50, decisionTimer: 3 });
    expect(Object.keys(ctx).some((k) => /key|input|held/i.test(k))).toBe(false);
    const withKeys = { ...ctx, keys: { left: true, right: true, quick: true, heavy: true, block: true } } as EnemyContext;
    expect(decide(withKeys, CFG)).toEqual(decide(ctx, CFG));
  });
});

// ---------------------------------------------------------------------------
// Batch 08-A (task 4.17): adaptive enemy intelligence and pressure
// ---------------------------------------------------------------------------

const grounded = (mode: FighterMode): ObservedPlayer => ({ mode, y: 0, vy: 0, airborne: false });

function attacker(kind: 'quick' | 'heavy', id: number, mode: FighterMode = 'windup'): ObservedPlayer {
  return { ...grounded(mode), attack: { id, kind, resolved: false } };
}

const heavyRing = Array.from({ length: CFG.attackHistorySize }, (_, i) => ({ action: 'heavy' as const, tick: i }));

function observedHistory(recent: PlayerHistory['recent']): PlayerHistory {
  return { ...emptyHistory(), recent, observed: { id: 7, sinceTick: 100 } };
}

/** An Entity enemy in range of a heavy player attack that has been observed since tick 100. */
function reactCtx(over: Partial<EnemyContext> = {}): EnemyContext {
  return makeCtx({
    phase: 'entity',
    selected: CFG.patterns.entity[1],
    distance: 50,
    decisionTimer: 1000,
    tick: 100 + CFG.enemyReactionTicks,
    player: attacker('heavy', 7),
    history: observedHistory(heavyRing),
    ...over,
  });
}

function countBlocks(over: Partial<EnemyContext>, runs = 200): number {
  let n = 0;
  for (let i = 0; i < runs; i++) {
    if (decide(reactCtx({ ...over, seed: seedFor(i) }), CFG).action === 'block') n += 1;
  }
  return n;
}

describe('movement carry (enemyMoveSpeedTenths)', () => {
  it('moves 2, 3, 2, 3 units with the default 25 tenths and keeps the carry below 10', () => {
    let carry: number | undefined;
    const units: number[] = [];
    for (let i = 0; i < 4; i++) {
      const r = advanceMoveCarry(carry, CFG);
      units.push(r.units);
      carry = r.carry;
      expect(carry).toBeGreaterThanOrEqual(0);
      expect(carry).toBeLessThan(10);
    }
    expect(units).toEqual([2, 3, 2, 3]);
    expect(carry).toBe(0);
  });

  it('adds up to exactly 2.5 units per Tick over many Ticks', () => {
    let carry = 0;
    let total = 0;
    for (let i = 0; i < 40; i++) {
      const r = advanceMoveCarry(carry, CFG);
      total += r.units;
      carry = r.carry;
    }
    expect(total).toBe(100);
  });

  it('approach and retreat decisions carry integer moveUnits and the updated carry, and the timer keeps counting', () => {
    const far = decide(makeCtx({ distance: 300, decisionTimer: 10, moveCarry: 5 }), CFG);
    expect(far.action).toBe('approach');
    expect(far.moveUnits).toBe(3);
    expect(far.counters.moveCarry).toBe(0);
    expect(far.counters.decisionTimer).toBe(9);
    const close = decide(makeCtx({ distance: 10, decisionTimer: 10, moveCarry: 0 }), CFG);
    expect(close.action).toBe('retreat');
    expect(close.moveUnits).toBe(2);
    expect(close.counters.moveCarry).toBe(5);
    expect(close.counters.decisionTimer).toBe(9);
  });
});

describe('reaction block (Req 23.28, 23.29)', () => {
  it('computes the reaction percent: base for The Stranger, rising with repetition, capped at the maximum', () => {
    expect(blockReactionPercent(CFG, 'stranger', 0)).toBe(20);
    expect(blockReactionPercent(CFG, 'stranger', 6)).toBe(20);
    expect(blockReactionPercent(CFG, 'entity', 0)).toBe(20);
    expect(blockReactionPercent(CFG, 'entity', 3)).toBe(40);
    expect(blockReactionPercent(CFG, 'entity', 4)).toBe(60);
    expect(blockReactionPercent(CFG, 'entity', 5)).toBe(80);
    expect(blockReactionPercent(CFG, 'entity', 6)).toBe(80);
    expect(blockReactionPercent(CFG, 'entity', 100)).toBe(CFG.blockReactionMaxPercent);
    // The Anomaly adapts one extra step.
    expect(blockReactionPercent(CFG, 'anomaly', 4)).toBe(80);
    expect(blockReactionPercent(CFG, 'anomaly', 6)).toBe(CFG.blockReactionMaxPercent);
    // The Reflection uses the lower threshold.
    expect(blockReactionPercent(CFG, 'reflection', 3)).toBe(40);
  });

  it('never blocks before enemyReactionTicks of observation', () => {
    for (let t = 100; t < 100 + CFG.enemyReactionTicks; t++) {
      expect(countBlocks({ tick: t }, 50)).toBe(0);
    }
    expect(countBlocks({ tick: 100 + CFG.enemyReactionTicks })).toBeGreaterThan(0);
  });

  it('blocks far more often against a repeated attack than against a fresh one, within the cap', () => {
    const repeated = countBlocks({});
    const fresh = countBlocks({ history: observedHistory([]) });
    expect(repeated).toBeGreaterThan(fresh);
    // 80 percent versus 20 percent over 200 seeded rolls.
    expect(repeated).toBeGreaterThanOrEqual(120);
    expect(repeated).toBeLessThan(200);
    expect(fresh).toBeLessThanOrEqual(80);
  });

  it('The Stranger only uses the base reaction: repetition changes nothing', () => {
    for (let i = 0; i < ITERATIONS; i++) {
      const seed = seedFor(i);
      const withRepeat = decide(
        reactCtx({ phase: 'stranger', selected: CFG.patterns.stranger[0], seed }),
        CFG,
      );
      const fresh = decide(
        reactCtx({ phase: 'stranger', selected: CFG.patterns.stranger[0], seed, history: observedHistory([]) }),
        CFG,
      );
      expect(withRepeat).toEqual(fresh);
    }
  });

  it('starts the same bounded Enemy_Block and only from a legal state with a ready cooldown', () => {
    let found = false;
    for (let i = 0; i < 50 && !found; i++) {
      const d = decide(reactCtx({ seed: seedFor(i) }), CFG);
      if (d.action === 'block') {
        found = true;
        expect(d.blockTicks).toBe(CFG.enemyBlockTicks);
        expect(d.reason).toBe('reaction');
      }
    }
    expect(found).toBe(true);
    expect(countBlocks({ enemyBlockCooldown: 5 }, 50)).toBe(0);
    for (const mode of ['windup', 'active', 'recovery', 'hitstun', 'landing', 'blocking'] as const) {
      expect(decide(reactCtx({ mode }), CFG).action).toBe('none');
    }
    expect(decide(reactCtx({ transitioning: true }), CFG).action).toBe('none');
    expect(decide(reactCtx({ revealing: true }), CFG).action).toBe('none');
  });

  it('ignores an attack out of reach, an already resolved attack, and an unobserved attack', () => {
    expect(countBlocks({ distance: CFG.attacks.heavy.range + 20 }, 50)).toBe(0);
    expect(countBlocks({ player: { ...attacker('heavy', 7), attack: { id: 7, kind: 'heavy', resolved: true } } }, 50)).toBe(0);
    expect(countBlocks({ history: { ...emptyHistory(), recent: heavyRing } }, 50)).toBe(0);
    expect(countBlocks({ player: attacker('heavy', 8) }, 50)).toBe(0);
  });
});

describe('punish (Req 23.30)', () => {
  it('commits the fastest reaching attack at once during the player Recovery or landing, skipping the delay', () => {
    const quick = decide(makeCtx({ phase: 'anomaly', distance: 50, decisionTimer: 1000, player: grounded('recovery') }), CFG);
    expect(quick.action).toBe('windup');
    expect(quick.reason).toBe('punish');
    expect(quick.attackId).toBe('quick');
    expect(quick.windupTicks).toBe(CFG.attacks.quick.windup);
    expect(quick.windupTicks).toBeGreaterThanOrEqual(CFG.minWindupTicks);
    expect(quick.spec?.windup).toBe(quick.windupTicks);
    expect(quick.counters.decisionTimer).toBeGreaterThanOrEqual(CFG.decisionDelay.anomaly);

    const landing = decide(makeCtx({ phase: 'anomaly', distance: 50, decisionTimer: 1000, player: grounded('landing') }), CFG);
    expect(landing.reason).toBe('punish');

    // Only the heavy reaches 75 units in The Stranger.
    const heavy = decide(makeCtx({ distance: 75, decisionTimer: 1000, player: grounded('recovery') }), CFG);
    expect(heavy.attackId).toBe('heavy');
    expect(heavy.windupTicks).toBe(CFG.attacks.heavy.windup);

    // The Entity reach makes LOW (Windup 28) the fastest attack that reaches 100 units. HIGH misses a grounded player.
    const entity = decide(
      makeCtx({ phase: 'entity', selected: CFG.patterns.entity[1], distance: 100, decisionTimer: 1000, player: grounded('recovery') }),
      CFG,
    );
    expect(entity.attackId).toBe('low');
    expect(entity.spec?.category).toBe('low');
  });

  it('never makes the Windup shorter than minWindupTicks', () => {
    const strict = { ...CFG, minWindupTicks: 40 };
    const d = decide(makeCtx({ phase: 'anomaly', distance: 50, decisionTimer: 1000, player: grounded('recovery') }), strict);
    expect(d.windupTicks).toBe(40);
    expect(d.spec?.windup).toBe(40);
  });

  it('does not punish an idle player, an airborne player, or from an illegal enemy state', () => {
    const idle = decide(makeCtx({ phase: 'anomaly', distance: 50, decisionTimer: 1000, player: grounded('idle') }), CFG);
    expect(idle.action).toBe('hold');
    const air = decide(
      makeCtx({ phase: 'anomaly', distance: 50, decisionTimer: 1000, player: { mode: 'recovery', y: 100, vy: 0, airborne: true } }),
      CFG,
    );
    expect(air.reason).not.toBe('punish');
    for (const mode of ['windup', 'active', 'recovery', 'hitstun', 'landing'] as const) {
      expect(decide(makeCtx({ mode, distance: 50, player: grounded('recovery') }), CFG).action).toBe('none');
    }
    // Batch 08-B.2: the old assertion (retreat at distance 10 during player recovery) encoded the retreatBelow gate
    // of the punish rule. A player in recovery is now punished at any distance; a non-recovering one still retreats.
    expect(decide(makeCtx({ distance: 10, decisionTimer: 1000, player: grounded('idle') }), CFG).action).toBe('retreat');
  });
});

describe('punish fit and close range (Batch 08-B.2)', () => {
  const withTicks = (mode: FighterMode, modeTicks: number): ObservedPlayer => ({ ...grounded(mode), modeTicks });

  it('(a) punishes a point-blank player in recovery with the quick attack', () => {
    const d = decide(makeCtx({ distance: 30, decisionTimer: 1000, player: withTicks('recovery', 30) }), CFG);
    expect(d.action).toBe('windup');
    expect(d.reason).toBe('punish');
    expect(d.attackId).toBe('quick');
  });

  it('(b) does not commit a futile attack: approaches or holds and keeps the timer counting', () => {
    const ctx = makeCtx({ distance: 76, decisionTimer: 1000, player: withTicks('recovery', 10) });
    const d = decide(ctx, CFG);
    expect(d.action).not.toBe('windup');
    expect(d.action).toBe('approach');
    expect(d.counters.decisionTimer).toBe(999);
    const near = decide({ ...ctx, distance: 40 }, CFG);
    expect(near.action).toBe('hold');
    expect(near.counters.decisionTimer).toBe(999);
    // Even with the timer at 0 no scripted attack is committed during the opening.
    expect(decide({ ...ctx, distance: 40, decisionTimer: 0 }, CFG).action).toBe('hold');
  });

  it('(c) punishes with the heavy when its Windup fits inside the opening', () => {
    const d = decide(makeCtx({ distance: 76, decisionTimer: 1000, player: withTicks('recovery', 40) }), CFG);
    expect(d.action).toBe('windup');
    expect(d.reason).toBe('punish');
    expect(d.attackId).toBe('heavy');
  });

  it('(d) keeps the old behavior when modeTicks is not observed', () => {
    const d = decide(makeCtx({ distance: 76, decisionTimer: 1000, player: grounded('recovery') }), CFG);
    expect(d.attackId).toBe('heavy');
    expect(d.reason).toBe('punish');
  });

  it('(e) is deterministic', () => {
    const ctx = makeCtx({ distance: 76, decisionTimer: 5, player: withTicks('recovery', 10) });
    expect(decide(ctx, CFG)).toEqual(decide(ctx, CFG));
  });
});

describe('anti-jump (Req 23.31)', () => {
  const jumpHistory: PlayerHistory = { ...emptyHistory(), jumpTicks: [60, 70, 80] };

  it('The Entity and The Reflection select a telegraphed HIGH attack after repeated jumps', () => {
    for (const phase of ['entity', 'reflection'] as const) {
      const d = decide(
        makeCtx({
          phase,
          selected: CFG.patterns[phase][CFG.patterns[phase].length - 1],
          distance: 50,
          decisionTimer: 0,
          tick: 100,
          history: jumpHistory,
          player: grounded('idle'),
        }),
        CFG,
      );
      expect(d.action).toBe('windup');
      expect(d.attackId).toBe('high');
      expect(d.reason).toBe('antiJump');
      expect(d.spec?.category).toBe('high');
      expect(d.windupTicks).toBeGreaterThanOrEqual(CFG.minWindupTicks);
    }
  });

  it('does not trigger below the jump threshold or outside the jump window', () => {
    const few: PlayerHistory = { ...emptyHistory(), jumpTicks: [70, 80] };
    const old: PlayerHistory = { ...emptyHistory(), jumpTicks: [60, 70, 80] };
    const base = { phase: 'entity' as const, selected: CFG.patterns.entity[1], distance: 50, decisionTimer: 0 };
    expect(decide(makeCtx({ ...base, tick: 100, history: few }), CFG).attackId).toBe('quick');
    expect(decide(makeCtx({ ...base, tick: 100 + CFG.jumpWindowTicks, history: old }), CFG).attackId).toBe('quick');
  });

  it('The Stranger and The Anomaly start a quick attack so its Active window lands on the landing recovery', () => {
    for (const phase of ['stranger', 'anomaly'] as const) {
      let y = 0;
      let vy = CFG.jumpVelocity;
      let landsIn = -1;
      for (;;) {
        y += vy;
        vy -= CFG.gravity;
        if (y <= 0) break;
        const player: ObservedPlayer = { mode: 'idle', y, vy, airborne: true };
        const d = decide(
          makeCtx({ phase, distance: 50, decisionTimer: 1000, tick: 100, history: jumpHistory, player }),
          CFG,
        );
        if (d.action === 'windup') {
          landsIn = airtimeOf(player, CFG);
          expect(d.reason).toBe('antiJump');
          expect(d.kind).toBe('quick');
          expect(d.windupTicks).toBeGreaterThanOrEqual(CFG.minWindupTicks);
          break;
        }
        expect(d.action).toBe('hold');
      }
      // Windup 16 + Active 4 = 20: the first Tick whose Active window reaches the landing.
      expect(landsIn).toBe(CFG.attacks.quick.windup + CFG.attacks.quick.active);
    }
  });

  it('computes the airtime from the observed y and vy', () => {
    expect(airtimeOf({ y: 0, vy: 0, airborne: false }, CFG)).toBe(0);
    expect(airtimeOf({ y: 5, vy: -5, airborne: true }, CFG)).toBe(1);
    expect(airtimeOf({ y: 90, vy: 85, airborne: true }, CFG)).toBeGreaterThan(30);
  });
});

describe('passive block and corner pressure', () => {
  it('prefers the heavy attack once the player blocked for passiveBlockTicks', () => {
    const base = { phase: 'anomaly' as const, distance: 50, decisionTimer: 0 };
    const passive = decide(
      makeCtx({ ...base, history: { ...emptyHistory(), blockTicksRun: CFG.passiveBlockTicks } }),
      CFG,
    );
    expect(passive.action).toBe('windup');
    expect(passive.attackId).toBe('heavy');
    expect(passive.kind).toBe('heavy');
    expect(passive.reason).toBe('passive');
    expect(passive.windupTicks).toBeGreaterThanOrEqual(CFG.attacks.heavy.windup);
    const brief = decide(
      makeCtx({ ...base, history: { ...emptyHistory(), blockTicksRun: CFG.passiveBlockTicks - 1 } }),
      CFG,
    );
    expect(brief.attackId).toBe('quick');
  });

  it('disengages for exactly maxRepositionTicks Ticks of a corner run, then resumes, and keeps the timer counting', () => {
    let retreats = 0;
    for (let c = CFG.cornerPressureTicks - 5; c < CFG.cornerPressureTicks + 200; c++) {
      const d = decide(
        makeCtx({ phase: 'anomaly', distance: 50, decisionTimer: 1000, history: { ...emptyHistory(), cornerTicks: c } }),
        CFG,
      );
      if (d.action === 'retreat') {
        retreats += 1;
        expect(d.reason).toBe('corner');
        expect(Number.isInteger(d.moveUnits)).toBe(true);
        expect(d.counters.decisionTimer).toBe(999);
      } else {
        expect(d.action).toBe('hold');
      }
    }
    expect(retreats).toBe(CFG.maxRepositionTicks);
  });

  it('does not disengage when the enemy has its back to the wall or is not adjacent', () => {
    const history = { ...emptyHistory(), cornerTicks: CFG.cornerPressureTicks };
    expect(decide(makeCtx({ distance: 50, decisionTimer: 1000, history, atEdge: true }), CFG).action).toBe('hold');
    expect(decide(makeCtx({ distance: 250, decisionTimer: 1000, history }), CFG).action).toBe('approach');
  });
});

describe('attack selection per phase (Req 24.20 to 24.22)', () => {
  type Category = 'standard' | 'low' | 'high';
  const categoryOf = (id: string): Category => (id === 'low' ? 'low' : id === 'high' ? 'high' : 'standard');

  interface Step {
    attackId: string;
    windupTicks: number;
    category: Category;
    /** True when `maxStandardStreak` forced LOW (the roll was bypassed). */
    forced: boolean;
  }

  /** Ordinary selections with an advancing index and streak, like the engine does on every `script` commit. */
  function sequence(phase: EnemyPhase, seed: number, count: number, config = CFG): Step[] {
    const list = config.patterns[phase];
    const out: Step[] = [];
    let index = 0;
    let streak = 0;
    for (let k = 0; k < count; k++) {
      const forced = config.attackDistribution[phase].low > 0 && streak >= config.maxStandardStreak;
      const sel = selectAttack(list[k % list.length], phase, seed, index, streak, config);
      expect(sel.nextSelectionIndex).toBe(index + 1);
      expect(sel.nextStandardStreak).toBe(sel.attackId === 'low' ? 0 : streak + 1);
      out.push({ attackId: sel.attackId, windupTicks: sel.windupTicks, category: categoryOf(sel.attackId), forced });
      index = sel.nextSelectionIndex;
      streak = sel.nextStandardStreak;
    }
    return out;
  }

  const SELECTIONS = 2000;
  const SEEDS = [1, 0x1badf00d, -987654321];

  it('LOW is available from The Anomaly and HIGH only from The Entity', () => {
    expect(availableAttackIds('stranger')).toEqual(['quick', 'heavy']);
    expect(availableAttackIds('anomaly')).toEqual(['quick', 'heavy', 'low']);
    for (const phase of ['entity', 'reflection'] as const) {
      expect(availableAttackIds(phase)).toEqual(['quick', 'heavy', 'low', 'high']);
    }
    // Whatever the seed, index, and streak, the selection stays inside the phase availability.
    for (let i = 0; i < ITERATIONS; i++) {
      for (const phase of ENEMY_PHASES) {
        const pattern = pickPattern(phase, seedFor(i));
        const sel = selectAttack(pattern, phase, seedFor(i), i, i % (CFG.maxStandardStreak + 2));
        expect(availableAttackIds(phase)).toContain(sel.attackId);
        expect(sel.windupTicks).toBeGreaterThanOrEqual(CFG.minWindupTicks);
      }
    }
  });

  it('is deterministic: the same seed, index, streak, and phase always give the same selection', () => {
    for (let i = 0; i < ITERATIONS; i++) {
      for (const phase of ENEMY_PHASES) {
        const pattern = pickPattern(phase, seedFor(i));
        const streak = i % (CFG.maxStandardStreak + 1);
        const a = selectAttack(pattern, phase, seedFor(i), i, streak);
        const b = selectAttack(pattern, phase, seedFor(i), i, streak);
        expect(a).toEqual(b);
      }
    }
    expect(sequence('entity', 77, 200)).toEqual(sequence('entity', 77, 200));
  });

  it('The Stranger is 100 percent STANDARD with the scripted kind, and never selects LOW or HIGH', () => {
    for (const seed of SEEDS) {
      const list = CFG.patterns.stranger;
      for (let k = 0; k < SELECTIONS; k++) {
        const pattern = list[k % list.length];
        const sel = selectAttack(pattern, 'stranger', seed, k, 0);
        expect(sel.attackId).toBe(pattern.kind);
        expect(sel.windupTicks).toBe(pattern.windupTicks);
      }
    }
  });

  it('never selects HIGH in The Stranger or The Anomaly, nor LOW in The Stranger', () => {
    for (const seed of SEEDS) {
      for (const phase of ['stranger', 'anomaly'] as const) {
        for (const step of sequence(phase, seed, SELECTIONS)) expect(step.category).not.toBe('high');
      }
      for (const step of sequence('stranger', seed, SELECTIONS)) expect(step.category).toBe('standard');
    }
  });

  it('follows the configured category distribution within 6 percentage points, per phase', () => {
    for (const phase of ENEMY_PHASES) {
      const row = CFG.attackDistribution[phase];
      for (const seed of SEEDS) {
        const steps = sequence(phase, seed, SELECTIONS);
        // The bounded-variety rule forces LOW and so adds to its share, which is checked on its own below.
        const rolled = steps.filter((s) => !s.forced);
        const share = (category: Category): number =>
          (100 * rolled.filter((s) => s.category === category).length) / rolled.length;
        expect(Math.abs(share('standard') - row.standard)).toBeLessThanOrEqual(6);
        expect(Math.abs(share('low') - row.low)).toBeLessThanOrEqual(6);
        expect(Math.abs(share('high') - row.high)).toBeLessThanOrEqual(6);
        // The forcing only adds LOW, so the overall LOW share is at least the configured one (minus noise).
        const overallLow = (100 * steps.filter((s) => s.category === 'low').length) / steps.length;
        expect(overallLow).toBeGreaterThanOrEqual(row.low - 6);
        if (row.low > 0) {
          expect(steps.some((s) => s.category === 'low')).toBe(true);
        }
        if (row.high > 0) {
          expect(steps.some((s) => s.category === 'high')).toBe(true);
        }
      }
    }
  });

  it('never selects more than maxStandardStreak consecutive non-LOW attacks where LOW is available', () => {
    for (const phase of ['anomaly', 'entity', 'reflection'] as const) {
      for (const seed of SEEDS) {
        let run = 0;
        let longest = 0;
        for (const step of sequence(phase, seed, SELECTIONS)) {
          run = step.category === 'low' ? 0 : run + 1;
          longest = Math.max(longest, run);
        }
        expect(longest).toBeLessThanOrEqual(CFG.maxStandardStreak);
      }
    }
    // A tighter configured bound is honoured, and forcing needs a phase whose `low` share is above 0.
    const tight = { ...CFG, maxStandardStreak: 1 };
    let run = 0;
    for (const step of sequence('entity', 5, 500, tight)) {
      run = step.category === 'low' ? 0 : run + 1;
      expect(run).toBeLessThanOrEqual(1);
    }
    const noLow = {
      ...CFG,
      attackDistribution: { ...CFG.attackDistribution, anomaly: { standard: 100, low: 0, high: 0 } },
    };
    const steps = sequence('anomaly', 5, 100, noLow);
    expect(steps.every((s) => s.category === 'standard')).toBe(true);
  });

  it('forces LOW when the streak reached the bound, and counts HIGH as non-LOW', () => {
    const pattern = CFG.patterns.entity[0];
    for (let index = 0; index < 50; index++) {
      const forced = selectAttack(pattern, 'entity', 123, index, CFG.maxStandardStreak);
      expect(forced.attackId).toBe('low');
      expect(forced.nextStandardStreak).toBe(0);
      expect(forced.windupTicks).toBe(Math.max(CFG.attacks.low.windup, CFG.minWindupTicks));
    }
    const highPick = Array.from({ length: 400 }, (_, index) => selectAttack(pattern, 'entity', 123, index, 0)).find(
      (s) => s.attackId === 'high',
    );
    expect(highPick).toBeDefined();
    expect(highPick?.nextStandardStreak).toBe(1);
    // The Stranger never forces LOW (its `low` share is 0).
    expect(selectAttack(CFG.patterns.stranger[0], 'stranger', 123, 3, 99).attackId).toBe('quick');
  });

  it('an unchanged seed with an advancing index does not repeat the same choice forever', () => {
    for (const phase of ['anomaly', 'entity', 'reflection'] as const) {
      const ids = new Set<string>();
      for (let index = 0; index < 60; index++) {
        // Same seed and same pattern, streak held at 0: only the index changes.
        ids.add(selectAttack(CFG.patterns[phase][0], phase, 42, index, 0).attackId);
      }
      expect(ids.size).toBeGreaterThanOrEqual(2);
      expect(ids.has('low')).toBe(true);
    }
  });

  it('the decision commits LOW from The Anomaly and HIGH from The Entity, and falls back to the pattern kind earlier', () => {
    const cases = [
      { phase: 'stranger', id: 'low', expected: 'quick' },
      { phase: 'stranger', id: 'high', expected: 'quick' },
      { phase: 'anomaly', id: 'low', expected: 'low' },
      { phase: 'anomaly', id: 'high', expected: 'quick' },
      { phase: 'entity', id: 'high', expected: 'high' },
      { phase: 'reflection', id: 'low', expected: 'low' },
    ] as const;
    for (const { phase, id, expected } of cases) {
      const d = decide(makeCtx({ phase, attackId: id, distance: 50, decisionTimer: 0 }), CFG);
      expect(d.action).toBe('windup');
      expect(d.attackId).toBe(expected);
      expect(d.reason).toBe('script');
    }
    const low = decide(
      makeCtx({ phase: 'entity', selected: CFG.patterns.entity[1], attackId: 'low', distance: 50, decisionTimer: 0 }),
      CFG,
    );
    expect(low.attackId).toBe('low');
    expect(low.kind).toBe('heavy');
    expect(low.spec?.category).toBe('low');
    expect(low.spec?.range).toBe(effectiveAttack(CFG, 'entity', 'low').range);
    expect(low.windupTicks).toBe(CFG.attacks.low.windup);
  });

  it('the committed spec carries the Entity modifiers', () => {
    const d = decide(
      makeCtx({ phase: 'entity', selected: CFG.patterns.entity[0], distance: 50, decisionTimer: 0 }),
      CFG,
    );
    expect(d.attackId).toBe('heavy');
    expect(d.spec?.range).toBe(effectiveAttack(CFG, 'entity', 'heavy').range);
    expect(d.spec?.windup).toBe(d.windupTicks);
    expect(d.windupTicks).toBeGreaterThanOrEqual(CFG.attacks.heavy.windup + CFG.entityWindupIncrease);
  });
});

describe('adaptive decisions: determinism, no held keys, bounds', () => {
  function randomAdaptiveCtx(i: number): EnemyContext {
    const rng = makeRng(seedFor(i));
    const phase = ENEMY_PHASES[rng.int(ENEMY_PHASES.length)];
    const modes: FighterMode[] = ['idle', 'moving', 'recovery', 'landing', 'windup', 'active', 'hitstun', 'blocking'];
    const pm = modes[rng.int(modes.length)];
    const airborne = rng.chance(30);
    const history: PlayerHistory = {
      ...emptyHistory(),
      recent: Array.from({ length: rng.int(CFG.attackHistorySize + 1) }, (_, k) => ({
        action: rng.chance(50) ? ('quick' as const) : ('heavy' as const),
        tick: k,
      })),
      runQuick: rng.int(10),
      runHeavy: rng.int(10),
      jumpTicks: rng.chance(50) ? [60, 70, 80] : [],
      blockTicksRun: rng.int(200),
      cornerTicks: rng.int(250),
      observed: { id: 3, sinceTick: rng.int(100) },
    };
    return makeCtx({
      phase,
      selected: pickPattern(phase, seedFor(i)),
      attackId: rng.chance(50) ? 'low' : undefined,
      mode: rng.chance(50) ? 'idle' : 'moving',
      distance: rng.int(300),
      atEdge: rng.chance(30),
      decisionTimer: rng.int(60),
      tick: 100 + rng.int(20),
      seed: seedFor(i),
      history,
      player: {
        mode: pm,
        y: airborne ? 100 + rng.int(500) : 0,
        vy: airborne ? rng.int(180) - 90 : 0,
        airborne,
        attack: { id: 3, kind: rng.chance(50) ? 'quick' : 'heavy', resolved: false },
      },
    });
  }

  it('the same state, history, and seed always give the same decision, and nothing is mutated', () => {
    for (let i = 0; i < ITERATIONS; i++) {
      const ctx = randomAdaptiveCtx(i);
      const before = JSON.stringify(ctx);
      const a = decide(ctx, CFG);
      const b = decide(ctx, CFG);
      expect(a).toEqual(b);
      expect(JSON.stringify(ctx)).toBe(before);
    }
  });

  it('never reads held keys: the signature has no key parameter and extra key fields change nothing', () => {
    expect(decide.length).toBe(2);
    for (let i = 0; i < ITERATIONS; i++) {
      const ctx = randomAdaptiveCtx(i);
      const withKeys = { ...ctx, keys: { left: true, right: true, jump: true, quick: true, heavy: true, block: true } } as EnemyContext;
      expect(decide(withKeys, CFG)).toEqual(decide(ctx, CFG));
    }
  });

  it('every committed attack has a Windup of at least minWindupTicks and a spec that matches it', () => {
    let commits = 0;
    const check = (ctx: EnemyContext): void => {
      const d = decide(ctx, CFG);
      if (d.action !== 'windup') return;
      commits += 1;
      expect(d.windupTicks).toBeGreaterThanOrEqual(CFG.minWindupTicks);
      expect(d.spec?.windup).toBe(d.windupTicks);
      expect(d.kind).toBe(d.spec?.kind);
      // Batch 08-A.1: LOW from The Anomaly, HIGH from The Entity.
      if (d.attackId === 'low') expect(['anomaly', 'entity', 'reflection']).toContain(ctx.phase);
      if (d.attackId === 'high') expect(['entity', 'reflection']).toContain(ctx.phase);
    };
    for (let i = 0; i < 300; i++) {
      const ctx = randomAdaptiveCtx(i);
      check(ctx);

      // The fully random contexts rarely reach a commit (timer 0 and in range, or a grounded player in
      // Recovery). These two variants keep the random phase, history, seed, pattern and attackId but force
      // the commit paths, so every phase is checked on genuine commitments. They do not weaken the checks.
      const history = ctx.history === undefined ? emptyHistory() : ctx.history;
      const calmHistory: PlayerHistory = { ...history, cornerTicks: 0, blockTicksRun: 0, jumpTicks: [] };
      const grounded = { y: 0, vy: 0, airborne: false };
      // Mirror decide(): an unavailable attackId (LOW before The Anomaly, HIGH before The Entity) falls back to the pattern kind.
      const wanted = ctx.attackId ?? ctx.selected.kind;
      const id = availableAttackIds(ctx.phase).includes(wanted) ? wanted : ctx.selected.kind;
      const range = effectiveAttack(CFG, ctx.phase, id).range;
      check({
        ...ctx,
        decisionTimer: 0,
        atEdge: false,
        history: calmHistory,
        player: { mode: 'idle', ...grounded },
        distance: CFG.retreatBelow + (i % (range - CFG.retreatBelow + 1)),
      });

      const punish = decide(
        {
          ...ctx,
          atEdge: false,
          history: calmHistory,
          player: { mode: 'recovery', ...grounded },
          distance: CFG.retreatBelow,
        },
        CFG,
      );
      expect(punish.action).toBe('windup');
      expect(punish.reason).toBe('punish');
      check({
        ...ctx,
        atEdge: false,
        history: calmHistory,
        player: { mode: 'recovery', ...grounded },
        distance: CFG.retreatBelow,
      });
    }
    expect(commits).toBeGreaterThan(0);
  });

  it('takes no decision in any illegal enemy state even with full adaptation context', () => {
    for (let i = 0; i < ITERATIONS; i++) {
      const ctx = randomAdaptiveCtx(i);
      for (const mode of ['windup', 'active', 'recovery', 'hitstun', 'landing', 'blocking'] as const) {
        expect(decide({ ...ctx, mode }, CFG).action).toBe('none');
      }
      expect(decide({ ...ctx, transitioning: true }, CFG).action).toBe('none');
      expect(decide({ ...ctx, revealing: true }, CFG).action).toBe('none');
    }
  });

  it('an inactive player is still attacked: the enemy commits from the approach band within bounded Ticks', () => {
    for (const phase of ENEMY_PHASES) {
      let ctx = makeCtx({
        phase,
        selected: pickPattern(phase, 1),
        distance: 240,
        decisionTimer: CFG.decisionDelay[phase],
        history: emptyHistory(),
        player: grounded('idle'),
        tick: 1,
      });
      let committed = false;
      for (let t = 0; t < 400 && !committed; t++) {
        const d = decide({ ...ctx, tick: t + 1 }, CFG);
        if (d.action === 'windup') committed = true;
        const approachStep = d.action === 'approach' ? d.moveUnits ?? 0 : 0;
        ctx = { ...withCounters(ctx, d.counters), distance: Math.max(CFG.retreatBelow, ctx.distance - approachStep) };
      }
      expect(committed).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// Task 4.18: preemptive Enemy_Block (row 2b, reason 'preempt')
// ---------------------------------------------------------------------------

describe('preemptive Enemy_Block (anti-spam)', () => {
  /** A ring of `n` committed attacks of one kind, the last one committed on `lastTick`. */
  const ring = (kind: 'quick' | 'heavy', n: number, lastTick = 95): PlayerHistory => ({
    ...emptyHistory(),
    recent: Array.from({ length: n }, (_, i) => ({ action: kind, tick: lastTick - (n - 1 - i) })),
  });

  /** An idle grounded player whose last six commits were quicks, 50 units away, in The Entity. */
  function preemptCtx(over: Partial<EnemyContext> = {}): EnemyContext {
    return makeCtx({
      phase: 'entity',
      selected: CFG.patterns.entity[1],
      distance: 50,
      decisionTimer: 1000,
      tick: 100,
      player: grounded('idle'),
      history: ring('quick', 6),
      ...over,
    });
  }

  /** Number of seeds (out of `runs`) for which the decision is the preemptive block. */
  function countPreempts(over: Partial<EnemyContext>, runs = 200, config: typeof CFG = CFG): number {
    let n = 0;
    for (let i = 0; i < runs; i++) {
      const d = decide(preemptCtx({ ...over, seed: seedFor(i) }), config);
      if (d.action === 'block' && d.reason === 'preempt') n += 1;
    }
    return n;
  }

  it('raises the bounded Enemy_Block against a repeated kind, at the rising percent of the phase', () => {
    // The Entity with six quicks in the ring: 20 + 20 * (6 - 4 + 1) = 80 percent over 200 seeded rolls.
    expect(blockReactionPercent(CFG, 'entity', 6)).toBe(80);
    const entity = countPreempts({});
    expect(entity).toBeGreaterThanOrEqual(120);
    expect(entity).toBeLessThan(200);
    // The Stranger only ever uses the base 20 percent.
    const stranger = countPreempts({ phase: 'stranger', selected: CFG.patterns.stranger[0] });
    expect(stranger).toBeGreaterThan(0);
    expect(stranger).toBeLessThanOrEqual(80);
    expect(entity).toBeGreaterThan(stranger);
    for (let i = 0; i < 50; i++) {
      const d = decide(preemptCtx({ seed: seedFor(i) }), CFG);
      if (d.action !== 'block') continue;
      expect(d.reason).toBe('preempt');
      expect(d.blockTicks).toBe(CFG.enemyBlockTicks);
      expect(d.counters.enemyBlockCooldown).toBe(0);
    }
  });

  it('needs a repeated kind: two quicks (below the threshold) or a jump as the last action never trigger it', () => {
    expect(countPreempts({ history: ring('quick', 2) })).toBe(0);
    expect(countPreempts({ history: emptyHistory() })).toBe(0);
    const jumpLast: PlayerHistory = {
      ...ring('quick', 5),
      recent: [...ring('quick', 5).recent, { action: 'jump', tick: 96 }],
    };
    expect(countPreempts({ history: jumpLast })).toBe(0);
  });

  it('The Reflection counts the whole-run totals with the lower threshold', () => {
    const reflectionOver = { phase: 'reflection' as const, selected: CFG.patterns.reflection[0] };
    const three: PlayerHistory = { ...ring('quick', 1), runQuick: CFG.reflectionRepetitionThreshold };
    const two: PlayerHistory = { ...ring('quick', 1), runQuick: CFG.reflectionRepetitionThreshold - 1 };
    // Three run totals give 20 + 20 * (3 - 3 + 1) = 40 percent.
    const hits = countPreempts({ ...reflectionOver, history: three });
    expect(hits).toBeGreaterThan(0);
    expect(hits).toBeLessThanOrEqual(130);
    expect(countPreempts({ ...reflectionOver, history: two })).toBe(0);
  });

  it('only answers a grounded player that is not in hit-stun, Recovery, or landing', () => {
    expect(countPreempts({})).toBeGreaterThan(0);
    expect(countPreempts({ player: { mode: 'idle', y: 100, vy: 0, airborne: true } })).toBe(0);
    for (const mode of ['hitstun', 'recovery', 'landing'] as const) {
      expect(countPreempts({ player: grounded(mode) })).toBe(0);
    }
  });

  it('is bounded by the player attack range plus preemptiveBlockMargin (inclusive)', () => {
    const quickReach = CFG.attacks.quick.range + CFG.preemptiveBlockMargin;
    expect(countPreempts({ distance: quickReach })).toBeGreaterThan(0);
    expect(countPreempts({ distance: quickReach + 1 })).toBe(0);
    const heavy = { history: ring('heavy', 6) };
    const heavyReach = CFG.attacks.heavy.range + CFG.preemptiveBlockMargin;
    expect(countPreempts({ ...heavy, distance: heavyReach })).toBeGreaterThan(0);
    expect(countPreempts({ ...heavy, distance: heavyReach + 1 })).toBe(0);
    // The margin is a config value.
    const noMargin = { ...CFG, preemptiveBlockMargin: 0 };
    expect(countPreempts({ distance: CFG.attacks.quick.range }, 200, noMargin)).toBeGreaterThan(0);
    expect(countPreempts({ distance: CFG.attacks.quick.range + 1 }, 200, noMargin)).toBe(0);
  });

  it('answers only a recent commit and only with a ready cooldown, and the hit-trigger block has priority', () => {
    // The last commit is on tick 95.
    expect(countPreempts({ tick: 95 + PREEMPTIVE_BLOCK_RECENCY_TICKS })).toBeGreaterThan(0);
    expect(countPreempts({ tick: 95 + PREEMPTIVE_BLOCK_RECENCY_TICKS + 1 })).toBe(0);
    expect(countPreempts({ enemyBlockCooldown: 1 })).toBe(0);
    for (let i = 0; i < 20; i++) {
      const d = decide(preemptCtx({ seed: seedFor(i), enemyBlockPending: true }), CFG);
      expect(d.action).toBe('block');
      expect(d.reason).toBe('pending');
    }
  });

  it('is not started in an illegal enemy state, during a transition, the reveal, or an Enemy_Block', () => {
    for (const mode of ['windup', 'active', 'recovery', 'hitstun', 'landing', 'blocking'] as const) {
      expect(countPreempts({ mode }, 30)).toBe(0);
    }
    expect(countPreempts({ transitioning: true }, 30)).toBe(0);
    expect(countPreempts({ revealing: true }, 30)).toBe(0);
    expect(countPreempts({ blockTicksLeft: 5 }, 30)).toBe(0);
  });

  it('is deterministic and seeded from the tick of the last player commit, not from the current tick', () => {
    for (let i = 0; i < 50; i++) {
      const seed = seedFor(i);
      const a = decide(preemptCtx({ seed, tick: 100 }), CFG);
      expect(decide(preemptCtx({ seed, tick: 100 }), CFG)).toEqual(a);
      // Same last commit tick (95), a later current tick inside the recency window: the same roll.
      expect(decide(preemptCtx({ seed, tick: 120 }), CFG)).toEqual(a);
    }
    // A different commit tick re-rolls: over 200 seeds at least one outcome differs.
    let differs = 0;
    for (let i = 0; i < 200; i++) {
      const seed = seedFor(i);
      const a = decide(preemptCtx({ seed, history: ring('quick', 6, 95) }), CFG).action;
      const b = decide(preemptCtx({ seed, history: ring('quick', 6, 96) }), CFG).action;
      if (a !== b) differs += 1;
    }
    expect(differs).toBeGreaterThan(0);
  });

  it('never reads held keys and does not mutate its input', () => {
    const ctx = preemptCtx({ seed: seedFor(3) });
    const before = JSON.stringify(ctx);
    const withKeys = { ...ctx, keys: { quick: true, block: true } } as EnemyContext;
    expect(decide(withKeys, CFG)).toEqual(decide(ctx, CFG));
    expect(JSON.stringify(ctx)).toBe(before);
  });
});
