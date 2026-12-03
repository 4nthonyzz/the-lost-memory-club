import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DEAD_FREQUENCY_CONFIG,
  INCOMPLETE_HINT,
  SIGNAL_IDS,
  SIGNAL_KEYS,
  SIGNAL_LABELS,
  sanitizeTarget,
  validateConfig,
} from './config';
import type { DeadFrequencyConfig } from './config';

const D = DEFAULT_DEAD_FREQUENCY_CONFIG;

function withOverride(patch: Record<string, unknown>): DeadFrequencyConfig {
  return { ...D, ...patch } as unknown as DeadFrequencyConfig;
}

describe('DEFAULT_DEAD_FREQUENCY_CONFIG', () => {
  it('holds the approved values', () => {
    expect(D.defaultTuningTarget).toBe(62);
    expect(D.toleranceSteps).toBe(3);
    // CHANGED (DF Lost Signal): lockHoldMs replaces holdMs (same 1500 ms); the lock is clarity >= lockThreshold.
    expect(D.lockHoldMs).toBe(1500);
    expect(D.lockThreshold).toBe(0.9);
    expect(D.clarityFalloffSteps).toBe(30);
    expect(D.tuningStep).toBe(1);
    expect(D.tuningLargeStep).toBe(10);
    expect([...D.roundLengths]).toEqual([1, 2, 3, 5, 6]);
    expect([...D.roundPoints]).toEqual([10, 15, 20, 25, 30]);
    expect(D.roundPoints.reduce((a, b) => a + b, 0)).toBe(100);
    expect(D.maxErrors).toBe(3);
    expect(D.cueOnMs).toBe(450);
    expect(D.cueGapMs).toBe(250);
    expect(D.manifestationLeadMs).toBe(800);
    expect(D.preRollMs).toBe(400);
    expect(D.messages).toEqual({
      mismatch: 'SIGNAL MISMATCH',
      unstable: 'CONNECTION UNSTABLE — LAST CHANCE',
      terminated: 'CONNECTION TERMINATED',
      connectionLost: 'CONNECTION LOST',
    });
    expect(INCOMPLETE_HINT).toBe('ENTER ALL TONES');
  });

  it('holds the Batch 06 stabilization, difficulty, display and dialogue defaults', () => {
    expect(D.display).toEqual({ narrativeMHz: 89.4, baseTarget: 62, mhzPerUnit: 0.1 });
    // 3.22: seeded round target zones and the minimum initial distance.
    expect(D.targetZones).toEqual({
      low: { min: 15, max: 30 },
      center: { min: 40, max: 60 },
      high: { min: 70, max: 85 },
    });
    expect(D.minInitialDistance).toBe(12);
    expect(D.stability).toEqual({
      initial: 100,
      recoverPerSec: 20,
      minDisplacementIntervalMs: 2500,
      warningLeadMs: 1000,
      graceMs: 1000,
      unstableBelow: 30,
      firstDisplacementMs: 4000,
      intervalJitterMs: 1500,
    });
    expect(D.difficulty[1]).toEqual({ minDisplacements: 0, maxDisplacements: 0, minDelta: 0, maxDelta: 0, drainPerSec: 0 });
    expect(D.difficulty[2]).toEqual({ minDisplacements: 1, maxDisplacements: 1, minDelta: 8, maxDelta: 12, drainPerSec: 5 });
    expect(D.difficulty[3]).toEqual({ minDisplacements: 1, maxDisplacements: 2, minDelta: 6, maxDelta: 10, drainPerSec: 7 });
    expect(D.difficulty[4]).toEqual({ minDisplacements: 1, maxDisplacements: 3, minDelta: 8, maxDelta: 12, drainPerSec: 9 });
    expect(D.difficulty[5]).toEqual({ minDisplacements: 1, maxDisplacements: 3, minDelta: 10, maxDelta: 15, drainPerSec: 12 });
    expect(D.dialogueMinMs).toBe(2500);
    expect(Object.isFrozen(D.difficulty)).toBe(true);
    expect(Object.isFrozen(D.difficulty[2])).toBe(true);
    expect(Object.isFrozen(D.stability)).toBe(true);
    expect(Object.isFrozen(D.display)).toBe(true);
  });

  it('is frozen and passes validation', () => {
    expect(Object.isFrozen(D)).toBe(true);
    expect(Object.isFrozen(D.roundLengths)).toBe(true);
    expect(Object.isFrozen(D.messages)).toBe(true);
    expect(validateConfig(D)).toEqual(D);
  });

  it('defines four signals with labels and keys 1 to 4', () => {
    expect(SIGNAL_IDS).toEqual(['heartbeat', 'bell', 'beep', 'melody']);
    expect(SIGNAL_IDS.map((id) => SIGNAL_LABELS[id])).toEqual(['Heartbeat', 'Bell', 'Beep', 'Melody']);
    expect(SIGNAL_IDS.map((id) => SIGNAL_KEYS[id])).toEqual(['1', '2', '3', '4']);
  });
});

describe('validateConfig', () => {
  it('returns a frozen copy', () => {
    const copy = validateConfig(withOverride({ toleranceSteps: 5 }));
    expect(copy.toleranceSteps).toBe(5);
    expect(Object.isFrozen(copy)).toBe(true);
    expect(Object.isFrozen(copy.roundPoints)).toBe(true);
  });

  const failures: [string, Record<string, unknown>][] = [
    ['non-integer target', { defaultTuningTarget: 62.5 }],
    ['target below 0', { defaultTuningTarget: -1 }],
    ['target above 100', { defaultTuningTarget: 101 }],
    ['negative tolerance', { toleranceSteps: -1 }],
    ['tolerance 50', { toleranceSteps: 50 }],
    ['non-integer tolerance', { toleranceSteps: 2.5 }],
    // CHANGED (DF Lost Signal): the hold parameter is now lockHoldMs.
    ['zero hold', { lockHoldMs: 0 }],
    ['zero lock threshold', { lockThreshold: 0 }],
    ['negative lock threshold', { lockThreshold: -0.5 }],
    ['lock threshold above 1', { lockThreshold: 1.01 }],
    ['non-finite lock threshold', { lockThreshold: Number.NaN }],
    ['zero clarity falloff', { clarityFalloffSteps: 0 }],
    ['zero tuning step', { tuningStep: 0 }],
    ['fractional large step', { tuningLargeStep: 1.5 }],
    ['four rounds', { roundLengths: [1, 2, 3, 5] }],
    ['six rounds', { roundLengths: [1, 2, 3, 5, 6, 7] }],
    ['zero round length', { roundLengths: [1, 0, 3, 5, 6] }],
    ['fractional round length', { roundLengths: [1, 2, 3, 5, 6.5] }],
    ['points not summing to 100', { roundPoints: [10, 15, 20, 25, 31] }],
    ['non-positive points', { roundPoints: [0, 25, 25, 25, 25] }],
    ['wrong number of point entries', { roundPoints: [50, 50] }],
    ['maxErrors 2', { maxErrors: 2 }],
    ['maxErrors 4', { maxErrors: 4 }],
    ['zero cue duration', { cueOnMs: 0 }],
    ['zero cue gap', { cueGapMs: 0 }],
    ['negative manifestation', { manifestationLeadMs: -1 }],
    ['zero pre-roll', { preRollMs: 0 }],
    ['negative pre-roll', { preRollMs: -1 }],
    ['non-finite pre-roll', { preRollMs: Number.POSITIVE_INFINITY }],
    ['missing pre-roll', { preRollMs: undefined }],
    ['empty message', { messages: { mismatch: '', unstable: 'a', terminated: 'b', connectionLost: 'c' } }],
    ['missing connection lost message', { messages: { ...D.messages, connectionLost: '' } }],
    ['target zones overlapping', { targetZones: { ...D.targetZones, center: { min: 25, max: 60 } } }],
    ['target zone max beyond the safe range', { targetZones: { ...D.targetZones, high: { min: 70, max: 99 } } }],
    ['target zone min below the tolerance', { targetZones: { ...D.targetZones, low: { min: 1, max: 30 } } }],
    ['target zone with min above max', { targetZones: { ...D.targetZones, center: { min: 60, max: 40 } } }],
    ['missing target zones', { targetZones: undefined }],
    ['zero minimum initial distance', { minInitialDistance: 0 }],
    ['minimum initial distance inside the lock window', { minInitialDistance: 3 }],
    ['minimum initial distance above 50', { minInitialDistance: 51 }],
    ['fractional minimum initial distance', { minInitialDistance: 12.5 }],
    ['display base target above 100', { display: { ...D.display, baseTarget: 101 } }],
    ['display step below 0.1', { display: { ...D.display, mhzPerUnit: 0.01 } }],
    ['non-finite narrative frequency', { display: { ...D.display, narrativeMHz: Number.NaN } }],
    ['zero initial stability', { stability: { ...D.stability, initial: 0 } }],
    ['initial stability above 100', { stability: { ...D.stability, initial: 101 } }],
    ['zero recovery', { stability: { ...D.stability, recoverPerSec: 0 } }],
    ['first displacement before the warning lead', { stability: { ...D.stability, firstDisplacementMs: 500 } }],
    ['negative grace', { stability: { ...D.stability, graceMs: -1 } }],
    ['negative dialogue interval', { dialogueMinMs: -1 }],
    ['missing difficulty round', { difficulty: { ...D.difficulty, 3: undefined } }],
    [
      'max displacements below min',
      { difficulty: { ...D.difficulty, 2: { ...D.difficulty[2], minDisplacements: 2, maxDisplacements: 1 } } },
    ],
    [
      'delta range too large for the safe target range',
      { difficulty: { ...D.difficulty, 5: { ...D.difficulty[5], maxDelta: 48 } } },
    ],
    ['negative drain', { difficulty: { ...D.difficulty, 4: { ...D.difficulty[4], drainPerSec: -1 } } }],
  ];

  for (const [name, patch] of failures) {
    it(`throws RangeError for ${name}`, () => {
      expect(() => validateConfig(withOverride(patch))).toThrow(RangeError);
    });
  }

  it('accepts a zero manifestation lead', () => {
    expect(validateConfig(withOverride({ manifestationLeadMs: 0 })).manifestationLeadMs).toBe(0);
  });

  it('uses English messages', () => {
    // CHANGED (DF Lost Signal): holdMs renamed to lockHoldMs.
    expect(() => validateConfig(withOverride({ lockHoldMs: 0 }))).toThrow(/lockHoldMs must be a positive/);
    expect(() => validateConfig(withOverride({ lockThreshold: 2 }))).toThrow(/lockThreshold must be within \(0, 1\]/);
  });

  it('accepts a lock threshold of exactly 1', () => {
    expect(validateConfig(withOverride({ lockThreshold: 1 })).lockThreshold).toBe(1);
  });
});

describe('sanitizeTarget', () => {
  it('keeps valid integer targets, including both ends', () => {
    expect(sanitizeTarget(0, D)).toBe(0);
    expect(sanitizeTarget(100, D)).toBe(100);
    expect(sanitizeTarget(37, D)).toBe(37);
  });

  it('falls back to the configured default for invalid values', () => {
    for (const bad of [-1, 101, 62.5, Number.NaN, Infinity, '40', null, undefined, {}]) {
      expect(sanitizeTarget(bad, D)).toBe(62);
    }
  });

  it('uses the supplied config default', () => {
    expect(sanitizeTarget(500, { defaultTuningTarget: 10 })).toBe(10);
  });
});
