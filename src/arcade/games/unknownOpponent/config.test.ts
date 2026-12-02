import { describe, expect, it } from 'vitest';
import {
  DEFAULT_UNKNOWN_OPPONENT_CONFIG,
  ENEMY_ATTACK_IDS,
  ENEMY_PHASES,
  attackIdsOfCategory,
  chipDamage,
  chipOf,
  counterDamage,
  effectiveAttack,
  playerChipOf,
  enemyAttackSpec,
  guaranteedRetreatDistance,
  hitStunTicksOf,
  maxJumpHeightOf,
  simulateJump,
  transitionTicksFor,
  validateConfig,
  type UnknownOpponentConfig,
} from './config';

/** Mutable deep copy of the defaults for building invalid variants. */
function clone(): UnknownOpponentConfig {
  return structuredClone(DEFAULT_UNKNOWN_OPPONENT_CONFIG) as UnknownOpponentConfig;
}

function expectInvalid(mutate: (c: UnknownOpponentConfig) => void, pattern: RegExp): void {
  const c = clone();
  mutate(c);
  expect(() => validateConfig(c)).toThrow(RangeError);
  expect(() => validateConfig(c)).toThrow(pattern);
}

describe('Unknown Opponent default config', () => {
  const d = DEFAULT_UNKNOWN_OPPONENT_CONFIG;

  it('holds the approved and proposed default values', () => {
    expect(d.tickRate).toBe(60);
    expect(d.arenaWidth).toBe(600);
    expect(d.moveSpeed).toBe(3);
    // Batch 08-A.1 balance values.
    expect(d.damage).toEqual({ quick: 4, heavy: 10 });
    expect(d.chipPercent).toBe(20);
    expect(d.playerChipPercent).toBe(10);
    expect(d.attackDistribution).toEqual({
      stranger: { standard: 100, low: 0, high: 0 },
      anomaly: { standard: 70, low: 30, high: 0 },
      entity: { standard: 50, low: 35, high: 15 },
      reflection: { standard: 40, low: 35, high: 25 },
    });
    expect(d.maxStandardStreak).toBe(4);
    expect(d.attacks.quick).toEqual({ category: 'standard', damage: 6, range: 60, windup: 16, active: 4, recovery: 20 });
    expect(d.attacks.heavy).toEqual({ category: 'standard', damage: 12, range: 80, windup: 30, active: 6, recovery: 34 });
    expect(d.attacks.low).toEqual({ category: 'low', damage: 8, range: 90, windup: 28, active: 6, recovery: 36 });
    expect(d.attacks.high).toEqual({ category: 'high', damage: 10, range: 70, windup: 26, active: 6, recovery: 32 });
    expect(d.playerAttacks.quick).toEqual({ windup: 6, active: 4, recovery: 16 });
    expect(d.playerAttacks.heavy).toEqual({ windup: 16, active: 6, recovery: 36 });
    expect(d.quickHitStunTicks).toBe(10);
    expect(d.heavyHitStunTicks).toBe(18);
    expect(d.blockStunTicks).toBe(4);
    expect(d.blockedRecoveryPenaltyTicks).toBe(10);
    expect(d.counterWindowTicks).toBe(60);
    expect(d.counterMultiplierTenths).toBe(15);
    expect(d.physicsScale).toBe(10);
    expect(d.jumpVelocity).toBe(90);
    expect(d.gravity).toBe(5);
    expect(d.maxJumpHeight).toBe(90);
    expect(d.landingRecoveryTicks).toBe(6);
    expect(d.fighterHeight).toBe(100);
    expect(d.verticalBands).toEqual({
      standard: { min: 0, max: 100 },
      low: { min: 0, max: 24 },
      high: { min: 130, max: 200 },
    });
    expect(d.enemyMoveSpeedTenths).toBe(25);
    expect(d.enemyReactionTicks).toBe(4);
    expect(d.attackHistorySize).toBe(6);
    expect(d.repetitionThreshold).toBe(3);
    expect(d.reflectionRepetitionThreshold).toBe(3);
    expect(d.jumpWindowTicks).toBe(300);
    expect(d.jumpRepetitionThreshold).toBe(3);
    expect(d.passiveBlockTicks).toBe(90);
    expect(d.cornerPressureTicks).toBe(120);
    expect(d.preemptiveBlockMargin).toBe(20);
    expect([d.blockReactionBasePercent, d.blockReactionStepPercent, d.blockReactionMaxPercent]).toEqual([20, 20, 80]);
    expect(d.transitionTicks).toEqual({ anomaly: 90, entity: 120 });
    expect(d.entityRangeMultiplier).toBe(1.3);
    expect(d.entityWindupIncrease).toBe(12);
    expect(d.minWindupTicks).toBe(12);
    expect(d.minSpacing).toBe(120);
    expect(d.retreatBelow).toBe(40);
    expect(d.enemyMoveSpeed).toBe(2);
    expect(d.decisionDelay).toEqual({ stranger: 30, anomaly: 22, entity: 20, reflection: 16 });
    expect(d.reflectionFloor).toBe(1);
    expect(d.revealTicks).toBe(180);
    expect(d.maxRetreatTicks).toBe(45);
    expect(d.maxEngageWaitTicks).toBe(60);
    expect(d.maxRepositionTicks).toBe(45);
    expect(d.blockAfterHits).toBe(2);
    expect(d.blockWindowTicks).toBe(60);
    expect(d.enemyBlockTicks).toBe(36);
    expect(d.enemyBlockCooldownTicks).toBe(45);
    expect([...d.phaseThresholds]).toEqual([75, 40, 10]);
    // Batch 07 reconciliation: the minimum centre separation (provisional, was 40) is below retreatBelow.
    expect(d.fighterWidth).toBe(30);
    expect(d.fighterWidth).toBeLessThan(d.retreatBelow);
  });

  it('derives the Entity modifiers and the chip damage', () => {
    expect(effectiveAttack(d, 'entity', 'quick').range).toBe(78);
    expect(effectiveAttack(d, 'entity', 'heavy')).toMatchObject({ range: 104, windup: 42 });
    expect(effectiveAttack(d, 'entity', 'quick').windup).toBe(16);
    expect(effectiveAttack(d, 'stranger', 'heavy')).toEqual(d.attacks.heavy);
    // LOW and HIGH get the range multiplier but no Windup bonus.
    expect(effectiveAttack(d, 'entity', 'low')).toMatchObject({ category: 'low', range: 117, windup: 28 });
    expect(effectiveAttack(d, 'entity', 'high')).toMatchObject({ category: 'high', range: 91, windup: 26 });
    expect(chipDamage(d)).toBe(1);
  });

  it('derives chip, counter damage, jump height, bands, and attack specs', () => {
    // Heavy chip minimum: a blocked player heavy deals exactly 1 (player percent 10), a blocked player quick 0.
    expect(chipDamage(d)).toBe(1);
    expect(playerChipOf(d, d.damage.heavy)).toBe(Math.floor((d.damage.heavy * d.playerChipPercent) / 100));
    expect(playerChipOf(d, d.damage.quick)).toBe(0);
    // The enemy chip keeps its own percent (20): enemy heavy 12 gives 2.
    expect(chipOf(d, d.attacks.heavy.damage)).toBe(2);
    expect(counterDamage(d, d.damage.quick)).toBe(6);
    expect(counterDamage(d, d.damage.heavy)).toBe(15);
    // Analytic height floor(90^2 / (2 * 5)) / 10 = 81, bounded by maxJumpHeight 90.
    expect(maxJumpHeightOf(d)).toBe(81);
    expect(maxJumpHeightOf(d)).toBeLessThanOrEqual(d.maxJumpHeight);
    // The integer simulation peaks at 855 sub-units and lands after 37 Ticks (2 * 90 / 5 + 1).
    expect(simulateJump(d)).toEqual({ apexSubUnits: 855, ticks: 37 });
    // HIGH hits an airborne player only above 130 - 100 = 30 units.
    expect(d.verticalBands.high.min - d.fighterHeight).toBe(30);
    expect(attackIdsOfCategory(d, 'standard')).toEqual(['quick', 'heavy']);
    expect(attackIdsOfCategory(d, 'low')).toEqual(['low']);
    expect(attackIdsOfCategory(d, 'high')).toEqual(['high']);
    expect(enemyAttackSpec(d, 'stranger', 'low')).toEqual({
      id: 'low',
      category: 'low',
      kind: 'heavy',
      damage: 8,
      range: 90,
      bandMin: 0,
      bandMax: 24,
      windup: 28,
      active: 6,
      recovery: 36,
      hitStun: 18,
    });
    expect(enemyAttackSpec(d, 'entity', 'quick')).toMatchObject({ kind: 'quick', hitStun: 10, range: 78 });
    expect(hitStunTicksOf(d, 'heavy')).toBe(18);
  });

  it('keys the transition length by the target phase', () => {
    expect(transitionTicksFor(d, 'anomaly')).toBe(90);
    expect(transitionTicksFor(d, 'entity')).toBe(120);
  });

  it('is deeply frozen', () => {
    expect(Object.isFrozen(d)).toBe(true);
    expect(Object.isFrozen(d.damage)).toBe(true);
    expect(Object.isFrozen(d.attacks.heavy)).toBe(true);
    expect(Object.isFrozen(d.patterns.entity)).toBe(true);
    expect(Object.isFrozen(d.patterns.entity[0])).toBe(true);
    expect(Object.isFrozen(d.phaseThresholds)).toBe(true);
  });

  it('validates and returns a frozen copy', () => {
    const v = validateConfig(clone());
    expect(Object.isFrozen(v)).toBe(true);
    expect(Object.isFrozen(v.attacks.quick)).toBe(true);
    expect(Object.isFrozen(v.patterns.stranger)).toBe(true);
    expect(Object.isFrozen(v.phaseThresholds)).toBe(true);
    expect(v).toEqual(d);
    expect(validateConfig(d)).toEqual(d);
  });

  it('keeps every attack avoidable by retreating in every phase', () => {
    for (const phase of ENEMY_PHASES) {
      for (const kind of ENEMY_ATTACK_IDS) {
        const eff = effectiveAttack(d, phase, kind);
        expect(guaranteedRetreatDistance(d, eff.windup)).toBeGreaterThan(eff.range);
        expect(eff.windup).toBeGreaterThanOrEqual(d.minWindupTicks);
      }
      for (const pattern of d.patterns[phase]) {
        const range = effectiveAttack(d, phase, pattern.kind).range;
        expect(guaranteedRetreatDistance(d, pattern.windupTicks)).toBeGreaterThan(range);
        expect(pattern.windupTicks).toBeGreaterThanOrEqual(d.minWindupTicks);
      }
    }
  });
});

describe('Unknown Opponent validateConfig failures', () => {
  it('rejects non-positive or non-integer counts', () => {
    expectInvalid((c) => (c.tickRate = 0), /tickRate/);
    expectInvalid((c) => (c.arenaWidth = 600.5), /arenaWidth/);
    expectInvalid((c) => (c.moveSpeed = -1), /moveSpeed/);
    expectInvalid((c) => (c.quickHitStunTicks = 0), /quickHitStunTicks/);
    expectInvalid((c) => (c.heavyHitStunTicks = 0), /heavyHitStunTicks/);
    expectInvalid((c) => (c.revealTicks = 0), /revealTicks/);
    expectInvalid((c) => (c.attacks.heavy.active = 0), /attacks\.heavy\.active/);
    expectInvalid((c) => (c.playerAttacks.quick.windup = 0), /playerAttacks\.quick\.windup/);
  });

  it('rejects bounded counters that are not positive integers', () => {
    expectInvalid((c) => (c.maxRetreatTicks = 0), /maxRetreatTicks/);
    expectInvalid((c) => (c.maxEngageWaitTicks = 0), /maxEngageWaitTicks/);
    expectInvalid((c) => (c.maxRepositionTicks = 0), /maxRepositionTicks/);
    expectInvalid((c) => (c.blockAfterHits = 0), /blockAfterHits/);
    expectInvalid((c) => (c.blockWindowTicks = 1.5), /blockWindowTicks/);
    expectInvalid((c) => (c.enemyBlockTicks = 0), /enemyBlockTicks/);
    expectInvalid((c) => (c.enemyBlockCooldownTicks = 0), /enemyBlockCooldownTicks/);
  });

  it('rejects an arena narrower than the largest attack range plus minSpacing', () => {
    // The largest reach is the Entity LOW attack, 117 + 120 = 237.
    expectInvalid((c) => (c.arenaWidth = 236), /arenaWidth/);
    expectInvalid((c) => (c.minSpacing = 600), /arenaWidth/);
  });

  it('rejects retreatBelow at or above the shortest attack range', () => {
    expectInvalid((c) => (c.retreatBelow = 60), /retreatBelow/);
    expectInvalid((c) => (c.retreatBelow = 80), /retreatBelow/);
    expect(() => {
      const c = clone();
      c.retreatBelow = 59;
      validateConfig(c);
    }).not.toThrow();
  });

  it('rejects a windup below minWindupTicks', () => {
    expectInvalid((c) => (c.attacks.quick.windup = 11), /minWindupTicks/);
    expectInvalid((c) => (c.patterns.stranger[0].windupTicks = 11), /minWindupTicks/);
  });

  it('rejects an attack that cannot be avoided by retreating', () => {
    // quick: 16 * 3 + 40 = 88 must exceed the range.
    expectInvalid((c) => (c.attacks.quick.range = 88), /not avoidable/);
    // LOW: 28 * 3 + 40 = 124 must exceed 90 * multiplier (the lowest default margin).
    expectInvalid((c) => (c.entityRangeMultiplier = 1.4), /not avoidable/);
    expectInvalid((c) => (c.attacks.high.range = 118), /not avoidable/);
    expectInvalid((c) => (c.moveSpeed = 1), /not avoidable/);
    expectInvalid((c) => (c.patterns.reflection[1].windupTicks = 12), /not avoidable/);
  });

  it('rejects thresholds that are not strictly decreasing within (0, 100)', () => {
    expectInvalid((c) => (c.phaseThresholds = [40, 75, 10]), /strictly decreasing/);
    expectInvalid((c) => (c.phaseThresholds = [75, 75, 10]), /strictly decreasing/);
    expectInvalid((c) => (c.phaseThresholds = [100, 40, 10]), /phaseThresholds\[0\]/);
    expectInvalid((c) => (c.phaseThresholds = [75, 40, 0]), /phaseThresholds\[2\]/);
    expectInvalid((c) => (c.phaseThresholds = [75, 40] as unknown as [number, number, number]), /exactly 3/);
  });

  it('rejects non-positive or non-integer damage values', () => {
    expectInvalid((c) => (c.damage.quick = 0), /damage\.quick/);
    expectInvalid((c) => (c.damage.heavy = 7.5), /damage\.heavy/);
    expectInvalid((c) => (c.attacks.low.damage = 0), /attacks\.low\.damage/);
  });

  it('rejects an attack whose category does not match its id', () => {
    expectInvalid((c) => (c.attacks.low.category = 'high'), /attacks\.low\.category/);
    expectInvalid((c) => (c.attacks.quick.category = 'low'), /attacks\.quick\.category/);
  });

  it('requires a heavy chip of at least 1 (and 1 with the defaults)', () => {
    expect(chipDamage(DEFAULT_UNKNOWN_OPPONENT_CONFIG)).toBe(1);
    // floor(10 * 9 / 100) = 0.
    expectInvalid((c) => (c.playerChipPercent = 9), /playerChipPercent|at least 1/);
    expectInvalid((c) => (c.playerChipPercent = 0), /at least 1/);
    expectInvalid((c) => (c.damage.heavy = 4), /at least 1/);
    expect(() => {
      const c = clone();
      c.playerChipPercent = 10; // floor(10 * 10 / 100) = 1
      validateConfig(c);
    }).not.toThrow();
    // The enemy chip percent no longer decides the player chip: a tiny enemy percent still validates.
    expect(() => {
      const c = clone();
      c.chipPercent = 1;
      validateConfig(c);
    }).not.toThrow();
  });

  it('rejects an out-of-range or non-integer playerChipPercent', () => {
    expectInvalid((c) => (c.playerChipPercent = 101), /playerChipPercent/);
    expectInvalid((c) => (c.playerChipPercent = -1), /playerChipPercent/);
    expectInvalid((c) => (c.playerChipPercent = 10.5), /playerChipPercent/);
    expect(() => {
      const c = clone();
      c.playerChipPercent = 100;
      validateConfig(c);
    }).not.toThrow();
  });

  it('rejects invalid attack distribution rows and streak bound (Batch 08-A.1)', () => {
    // Rows must sum to 100.
    expectInvalid((c) => (c.attackDistribution.anomaly = { standard: 70, low: 20, high: 0 }), /attackDistribution\.anomaly.*100/);
    expectInvalid((c) => (c.attackDistribution.entity = { standard: 60, low: 35, high: 15 }), /attackDistribution\.entity.*100/);
    // Non-negative integers.
    expectInvalid((c) => (c.attackDistribution.entity = { standard: 60, low: 45, high: -5 }), /attackDistribution\.entity\.high/);
    expectInvalid((c) => (c.attackDistribution.reflection = { standard: 40.5, low: 34.5, high: 25 }), /attackDistribution\.reflection\.standard/);
    // HIGH is 0 for The Stranger and The Anomaly, LOW is 0 for The Stranger.
    expectInvalid((c) => (c.attackDistribution.stranger = { standard: 90, low: 0, high: 10 }), /attackDistribution\.stranger\.high/);
    expectInvalid((c) => (c.attackDistribution.anomaly = { standard: 60, low: 30, high: 10 }), /attackDistribution\.anomaly\.high/);
    expectInvalid((c) => (c.attackDistribution.stranger = { standard: 90, low: 10, high: 0 }), /attackDistribution\.stranger\.low/);
    // A missing row is rejected.
    expectInvalid((c) => delete (c.attackDistribution as Partial<typeof c.attackDistribution>).entity, /attackDistribution\.entity/);
    // Streak bound: a positive integer.
    expectInvalid((c) => (c.maxStandardStreak = 0), /maxStandardStreak/);
    expectInvalid((c) => (c.maxStandardStreak = -1), /maxStandardStreak/);
    expectInvalid((c) => (c.maxStandardStreak = 2.5), /maxStandardStreak/);
    // Valid variants still pass.
    expect(() => {
      const c = clone();
      c.attackDistribution.anomaly = { standard: 100, low: 0, high: 0 };
      c.maxStandardStreak = 1;
      validateConfig(c);
    }).not.toThrow();
    expect(validateConfig(clone()).attackDistribution).toEqual(DEFAULT_UNKNOWN_OPPONENT_CONFIG.attackDistribution);
  });

  it('rejects a jump higher than maxJumpHeight', () => {
    // Analytic height 81 must be at most the bound.
    expectInvalid((c) => (c.maxJumpHeight = 80), /maxJumpHeight/);
    expectInvalid((c) => (c.jumpVelocity = 100), /maxJumpHeight/);
    expectInvalid((c) => (c.gravity = 3), /maxJumpHeight/);
    // The discrete apex (85.5) is also bounded: 82 passes the analytic check but not the simulation.
    expectInvalid((c) => (c.maxJumpHeight = 82), /integer jump apex/);
    expect(() => {
      const c = clone();
      c.maxJumpHeight = 86;
      validateConfig(c);
    }).not.toThrow();
  });

  it('rejects non-integer or non-positive physics values', () => {
    expectInvalid((c) => (c.physicsScale = 0), /physicsScale/);
    expectInvalid((c) => (c.jumpVelocity = 90.5), /jumpVelocity/);
    expectInvalid((c) => (c.gravity = 0.5), /gravity/);
    expectInvalid((c) => (c.landingRecoveryTicks = 0), /landingRecoveryTicks/);
    expectInvalid((c) => (c.fighterHeight = 0), /fighterHeight/);
    expectInvalid((c) => (c.maxJumpHeight = 90.5), /maxJumpHeight/);
  });

  it('rejects vertical bands that are unordered or break the HIGH rules', () => {
    expectInvalid((c) => (c.verticalBands.low = { min: 30, max: 24 }), /verticalBands\.low\.min/);
    expectInvalid((c) => (c.verticalBands.standard = { min: 0, max: 90 }), /verticalBands\.standard/);
    expectInvalid((c) => (c.verticalBands.low = { min: 0, max: 100 }), /verticalBands\.low\.max/);
    // HIGH must start above the LOW maximum.
    expectInvalid((c) => (c.verticalBands.high = { min: 20, max: 200 }), /verticalBands\.high\.min/);
    expectInvalid((c) => (c.verticalBands.high = { min: 100, max: 200 }), /fighterHeight/);
    expectInvalid((c) => (c.verticalBands.high = { min: -1, max: 200 }), /verticalBands\.high\.min/);
    // HIGH minimum minus fighterHeight must stay below the jump height (81).
    expectInvalid((c) => (c.verticalBands.high = { min: 181, max: 250 }), /jump height/);
  });

  it('rejects stunlock-prone and inconsistent stun values', () => {
    // Player quick: 4 + 16 = 20, enemy quick: 4 + 20 = 24.
    expectInvalid((c) => (c.quickHitStunTicks = 20), /quickHitStunTicks/);
    // Enemy heavy: 6 + 34 = 40, player heavy 6 + 36 = 42.
    expectInvalid((c) => (c.heavyHitStunTicks = 40), /heavyHitStunTicks/);
    expectInvalid((c) => (c.blockStunTicks = 10), /blockStunTicks/);
    expectInvalid((c) => (c.blockedRecoveryPenaltyTicks = -1), /blockedRecoveryPenaltyTicks/);
    expect(() => {
      const c = clone();
      c.quickHitStunTicks = 19;
      validateConfig(c);
    }).not.toThrow();
  });

  it('rejects invalid counter parameters', () => {
    expectInvalid((c) => (c.counterWindowTicks = 0), /counterWindowTicks/);
    expectInvalid((c) => (c.counterMultiplierTenths = 0), /counterMultiplierTenths/);
    expectInvalid((c) => (c.counterMultiplierTenths = 9), /counterMultiplierTenths/);
    expectInvalid((c) => (c.counterMultiplierTenths = 15.5), /counterMultiplierTenths/);
  });

  it('rejects non-positive or non-integer transition and reveal lengths', () => {
    expectInvalid((c) => (c.transitionTicks.anomaly = 0), /transitionTicks\.anomaly/);
    expectInvalid((c) => (c.transitionTicks.entity = 120.5), /transitionTicks\.entity/);
    expectInvalid((c) => (c.revealTicks = 180.5), /revealTicks/);
  });

  it('rejects invalid adaptation values', () => {
    expectInvalid((c) => (c.attackHistorySize = 0), /attackHistorySize/);
    expectInvalid((c) => (c.repetitionThreshold = 0), /repetitionThreshold/);
    expectInvalid((c) => (c.repetitionThreshold = 7), /repetitionThreshold/);
    expectInvalid((c) => (c.reflectionRepetitionThreshold = 5), /reflectionRepetitionThreshold/);
    expectInvalid((c) => (c.jumpWindowTicks = 0), /jumpWindowTicks/);
    expectInvalid((c) => (c.jumpRepetitionThreshold = 2.5), /jumpRepetitionThreshold/);
    expectInvalid((c) => (c.passiveBlockTicks = 0), /passiveBlockTicks/);
    expectInvalid((c) => (c.cornerPressureTicks = 0), /cornerPressureTicks/);
    expectInvalid((c) => (c.preemptiveBlockMargin = -1), /preemptiveBlockMargin/);
    expectInvalid((c) => (c.preemptiveBlockMargin = 2.5), /preemptiveBlockMargin/);
    expectInvalid((c) => (c.enemyReactionTicks = 0), /enemyReactionTicks/);
    expectInvalid((c) => (c.enemyMoveSpeedTenths = 0), /enemyMoveSpeedTenths/);
    expectInvalid((c) => (c.blockReactionBasePercent = 90), /blockReactionBasePercent/);
    expectInvalid((c) => (c.blockReactionMaxPercent = 101), /blockReactionMaxPercent/);
    expectInvalid((c) => (c.blockReactionStepPercent = -5), /blockReactionStepPercent/);
  });

  it('rejects non-positive phase decision delays', () => {
    expectInvalid((c) => (c.decisionDelay.reflection = 0), /decisionDelay\.reflection/);
    expectInvalid((c) => (c.decisionDelay.anomaly = 22.5), /decisionDelay\.anomaly/);
  });

  it('rejects an Enemy_Block duration that is not below the cooldown', () => {
    expectInvalid((c) => (c.enemyBlockTicks = 120), /enemyBlockTicks/);
    expectInvalid((c) => (c.enemyBlockTicks = 200), /enemyBlockTicks/);
  });

  it('rejects empty or malformed pattern lists and bad chip values', () => {
    expectInvalid((c) => (c.patterns.anomaly = []), /patterns\.anomaly/);
    expectInvalid((c) => (c.patterns.entity[0].kind = 'slow' as never), /kind/);
    expectInvalid((c) => (c.chipPercent = 100), /chipPercent/);
    expectInvalid((c) => (c.reflectionFloor = 11), /reflectionFloor/);
  });

  it('rejects a fighterWidth at or above retreatBelow, so the retreat band stays reachable', () => {
    expectInvalid((c) => (c.fighterWidth = 40), /fighterWidth/);
    expectInvalid((c) => (c.fighterWidth = 41), /fighterWidth/);
    expect(() => {
      const c = clone();
      c.fighterWidth = 39;
      validateConfig(c);
    }).not.toThrow();
  });

  it('rejects start positions outside the arena or crossing', () => {
    expectInvalid((c) => (c.enemyStartX = 590), /enemyStartX/);
    expectInvalid((c) => (c.playerStartX = 380), /enemyStartX/);
  });
});
