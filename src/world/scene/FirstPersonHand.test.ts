import { describe, expect, it } from 'vitest';
import { HAND_ACTION_DURATION_MS, easeInOutQuad, easeOutCubic } from './FirstPersonHand';

describe('first-person hand motion', () => {
  it('uses the one-second coin insertion duration', () => {
    expect(HAND_ACTION_DURATION_MS.coin).toBe(1000);
    expect(HAND_ACTION_DURATION_MS['vcr-eject']).toBe(750);
  });

  it('keeps the entry and retreat curves bounded and smooth at the ends', () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5);
    expect(easeInOutQuad(0)).toBe(0);
    expect(easeInOutQuad(1)).toBe(1);
    expect(easeInOutQuad(0.25)).toBeLessThan(0.25);
    expect(easeInOutQuad(0.75)).toBeGreaterThan(0.75);
  });
});
