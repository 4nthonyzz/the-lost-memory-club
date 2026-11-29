import { describe, expect, it } from 'vitest';
import { actionCuePlan } from './actionAudio';

describe('action audio cues', () => {
  it('keeps the three physical actions short and distinct', () => {
    const clunk = actionCuePlan('clunk');
    const polaroid = actionCuePlan('polaroid');
    const coin = actionCuePlan('coin');
    const coinDrop = actionCuePlan('coin-drop');
    expect(clunk.some((step) => step.type === 'noise')).toBe(true);
    expect(polaroid.some((step) => step.type === 'tone')).toBe(true);
    expect(coin.map((step) => step.frequency)).toEqual([880, 1320]);
    expect(coinDrop[0]?.start).toBe(0);
    expect(coinDrop.some((step) => step.frequency === 1760)).toBe(true);
    for (const plan of [clunk, polaroid, coin, coinDrop]) {
      expect(plan.every((step) => step.duration > 0 && step.gain > 0 && step.gain <= 1)).toBe(true);
    }
  });
});
