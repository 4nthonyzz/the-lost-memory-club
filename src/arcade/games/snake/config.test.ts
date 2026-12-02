import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SNAKE_CONFIG,
  PHASE_START_FRAGMENTS,
  validateConfig,
  type SnakeConfig,
} from './config';

/** A mutable copy of the defaults with overrides, for building invalid configs. */
function build(overrides: Partial<SnakeConfig> = {}): SnakeConfig {
  return {
    ...DEFAULT_SNAKE_CONFIG,
    tickMs: [...DEFAULT_SNAKE_CONFIG.tickMs] as SnakeConfig['tickMs'],
    ...overrides,
  };
}

describe('DEFAULT_SNAKE_CONFIG (Proposed Defaults table)', () => {
  it('matches every approved Snake default', () => {
    expect(DEFAULT_SNAKE_CONFIG.gridSize).toBe(20);
    expect(DEFAULT_SNAKE_CONFIG.startLength).toBe(3);
    expect(DEFAULT_SNAKE_CONFIG.startDir).toBe('right');
    expect(DEFAULT_SNAKE_CONFIG.queueLength).toBe(2);
    expect([...DEFAULT_SNAKE_CONFIG.tickMs]).toEqual([150, 130, 120, 110]);
    expect(DEFAULT_SNAKE_CONFIG.ghostDelay).toBe(15);
    // Task 2.17 (old defaults: ghostLength 5, warningTicks 30).
    expect(DEFAULT_SNAKE_CONFIG.ghostLength).toBe(6);
    expect(DEFAULT_SNAKE_CONFIG.warningTicks).toBe(20);
    expect(DEFAULT_SNAKE_CONFIG.pursuitPeriods).toEqual({
      7: { moves: 1, ticks: 2 },
      8: { moves: 2, ticks: 3 },
    });
    expect(DEFAULT_SNAKE_CONFIG.reactionCorridorCells).toBe(2);
    expect(DEFAULT_SNAKE_CONFIG.pursuitPlacementRadius).toBe(2);
    expect(DEFAULT_SNAKE_CONFIG.lookaheadTicks).toBe(5);
    expect(DEFAULT_SNAKE_CONFIG.rerollLimit).toBe(10);
    expect(DEFAULT_SNAKE_CONFIG.finaleMaxMs).toBe(5000);
    expect(DEFAULT_SNAKE_CONFIG.reducedFinaleMs).toBe(1500);
    expect(DEFAULT_SNAKE_CONFIG.fragmentsToWin).toBe(10);
    expect(DEFAULT_SNAKE_CONFIG.pointsPerFragment).toBe(10);
  });

  it('is deeply frozen', () => {
    expect(Object.isFrozen(DEFAULT_SNAKE_CONFIG)).toBe(true);
    expect(Object.isFrozen(DEFAULT_SNAKE_CONFIG.tickMs)).toBe(true);
    expect(Object.isFrozen(DEFAULT_SNAKE_CONFIG.pursuitPeriods)).toBe(true);
    expect(Object.isFrozen(DEFAULT_SNAKE_CONFIG.pursuitPeriods[7])).toBe(true);
  });

  it('passes validateConfig unchanged in value', () => {
    expect(validateConfig(build())).toEqual(DEFAULT_SNAKE_CONFIG);
  });

  it('has the documented phase thresholds', () => {
    expect([...PHASE_START_FRAGMENTS]).toEqual([0, 3, 5, 7]);
  });
});

describe('validateConfig', () => {
  it('returns a frozen copy with a frozen tickMs, not the input object', () => {
    const input = build();
    const result = validateConfig(input);
    expect(result).not.toBe(input);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.tickMs)).toBe(true);
    input.tickMs[0] = 999;
    expect(result.tickMs[0]).toBe(150);
  });

  it('accepts a valid partial override', () => {
    const result = validateConfig(build({ ghostDelay: 20, lookaheadTicks: 20, gridSize: 12 }));
    expect(result.ghostDelay).toBe(20);
    expect(result.gridSize).toBe(12);
  });

  it('rejects lookaheadTicks greater than ghostDelay', () => {
    expect(() => validateConfig(build({ ghostDelay: 4, lookaheadTicks: 5 }))).toThrow(RangeError);
    expect(() => validateConfig(build({ ghostDelay: 4, lookaheadTicks: 5 }))).toThrow(/lookaheadTicks/);
  });

  it('rejects a grid that cannot hold the snake plus all fragments', () => {
    // 3 * 3 = 9 <= 3 + 10
    expect(() => validateConfig(build({ gridSize: 3 }))).toThrow(/gridSize \* gridSize/);
    // 4 * 4 = 16 > 2 + 10 passes this rule, and a length-2 start fits in half of 4.
    expect(() => validateConfig(build({ gridSize: 4, startLength: 2 }))).not.toThrow();
  });

  it('rejects a start snake that does not fit', () => {
    expect(() => validateConfig(build({ gridSize: 6, startLength: 4 }))).toThrow(/startLength/);
  });

  it.each([
    ['gridSize', { gridSize: 1 }],
    ['gridSize', { gridSize: 20.5 }],
    ['startLength', { startLength: 0 }],
    ['queueLength', { queueLength: 0 }],
    ['ghostDelay', { ghostDelay: 0 }],
    ['ghostLength', { ghostLength: 0 }],
    ['warningTicks', { warningTicks: 0 }],
    ['lookaheadTicks', { lookaheadTicks: -1 }],
    ['rerollLimit', { rerollLimit: -1 }],
    ['rerollLimit', { rerollLimit: 1.5 }],
    ['fragmentsToWin', { fragmentsToWin: 0 }],
    ['pointsPerFragment', { pointsPerFragment: 0 }],
    ['gridSize', { gridSize: Number.NaN }],
  ] as const)('rejects invalid integer field %s', (name, override) => {
    expect(() => validateConfig(build(override))).toThrow(RangeError);
    expect(() => validateConfig(build(override))).toThrow(new RegExp(name));
  });

  it.each([
    ['reactionCorridorCells', { reactionCorridorCells: -1 }],
    ['reactionCorridorCells', { reactionCorridorCells: 1.5 }],
    ['pursuitPlacementRadius', { pursuitPlacementRadius: -1 }],
    ['pursuitPeriods\\[7\\]\\.moves', { pursuitPeriods: { 7: { moves: 0, ticks: 2 } } }],
    ['pursuitPeriods\\[7\\]\\.ticks', { pursuitPeriods: { 7: { moves: 3, ticks: 2 } } }],
    ['pursuitPeriods\\[8\\]\\.ticks', { pursuitPeriods: { 8: { moves: 1, ticks: 2.5 } } }],
    ['pursuitPeriods', { pursuitPeriods: {} }],
    ['pursuitPeriods', { pursuitPeriods: null as never }],
    ['pursuitPeriods key', { pursuitPeriods: { x: { moves: 1, ticks: 2 } } }],
  ] as const)('rejects invalid pursuit field %s', (name, override) => {
    const config = build(override as unknown as Partial<SnakeConfig>);
    expect(() => validateConfig(config)).toThrow(RangeError);
    expect(() => validateConfig(config)).toThrow(new RegExp(name));
  });

  it('accepts boundary pursuit values: corridor 0, radius 0, one move per tick', () => {
    const result = validateConfig(
      build({
        reactionCorridorCells: 0,
        pursuitPlacementRadius: 0,
        pursuitPeriods: { 7: { moves: 1, ticks: 1 } },
      }),
    );
    expect(result.pursuitPeriods).toEqual({ 7: { moves: 1, ticks: 1 } });
    expect(Object.isFrozen(result.pursuitPeriods)).toBe(true);
  });

  it('copies the pursuit periods so later changes to the input do not affect the result', () => {
    const input = build({ pursuitPeriods: { 7: { moves: 1, ticks: 2 }, 8: { moves: 2, ticks: 3 } } });
    const result = validateConfig(input);
    input.pursuitPeriods[7].ticks = 99;
    expect(result.pursuitPeriods[7]).toEqual({ moves: 1, ticks: 2 });
  });

  it('keeps lookaheadTicks <= ghostDelay (history lookahead applies to the replay only)', () => {
    expect(() => validateConfig(build({ ghostDelay: 3, lookaheadTicks: 4 }))).toThrow(/lookaheadTicks/);
  });

  it('accepts the boundary values rerollLimit 0 and lookaheadTicks 0', () => {
    expect(() => validateConfig(build({ rerollLimit: 0, lookaheadTicks: 0 }))).not.toThrow();
  });

  it('rejects an unknown start direction', () => {
    expect(() => validateConfig(build({ startDir: 'diagonal' as never }))).toThrow(/startDir/);
  });

  it('rejects tick intervals that are not four positive finite numbers', () => {
    expect(() => validateConfig(build({ tickMs: [150, 130, 120] as never }))).toThrow(/tickMs/);
    expect(() => validateConfig(build({ tickMs: [150, 0, 120, 110] }))).toThrow(/tickMs\[1\]/);
    expect(() => validateConfig(build({ tickMs: [150, 130, -1, 110] }))).toThrow(/tickMs\[2\]/);
    expect(() => validateConfig(build({ tickMs: [150, 130, 120, Infinity] }))).toThrow(/tickMs\[3\]/);
    expect(() => validateConfig(build({ tickMs: [Number.NaN, 130, 120, 110] }))).toThrow(/tickMs\[0\]/);
  });

  it('rejects non-positive or inconsistent finale durations', () => {
    expect(() => validateConfig(build({ finaleMaxMs: 0 }))).toThrow(/finaleMaxMs/);
    expect(() => validateConfig(build({ reducedFinaleMs: -5 }))).toThrow(/reducedFinaleMs/);
    expect(() => validateConfig(build({ finaleMaxMs: 1000, reducedFinaleMs: 1500 }))).toThrow(
      /reducedFinaleMs/,
    );
  });

  it.each([9, 11, 20])('requires exactly 10 fragments to win (rejects %i)', (fragments) => {
    expect(() => validateConfig(build({ fragmentsToWin: fragments }))).toThrow(RangeError);
    expect(() => validateConfig(build({ fragmentsToWin: fragments }))).toThrow(
      /fragmentsToWin must be exactly 10/,
    );
  });

  it.each([5, 20])('requires exactly 10 points per fragment (rejects %i)', (points) => {
    expect(() => validateConfig(build({ pointsPerFragment: points }))).toThrow(RangeError);
    expect(() => validateConfig(build({ pointsPerFragment: points }))).toThrow(
      /pointsPerFragment must be exactly 10/,
    );
  });

  it('keeps the default total of 100 points valid', () => {
    const result = validateConfig(build());
    expect(result.fragmentsToWin).toBe(10);
    expect(result.pointsPerFragment).toBe(10);
    expect(result.fragmentsToWin * result.pointsPerFragment).toBe(100);
  });

  it('rejects a non-object config', () => {
    expect(() => validateConfig(null as never)).toThrow(RangeError);
  });
});
