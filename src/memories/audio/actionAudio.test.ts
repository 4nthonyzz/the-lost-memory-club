import { describe, expect, it, vi } from 'vitest';
import { actionCuePlan, createActionAudio } from './actionAudio';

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

/**
 * Task 39.1: audio is a side effect only. A chained interaction (token pickup, opening the VCR, inserting
 * an arcade coin) must never be interrupted by the Web Audio API: a closed AudioContext, a browser that
 * throws from createOscillator/start under a strict autoplay or power policy, or a double close() are all
 * swallowed so the caller's own state updates always complete.
 */
describe('createActionAudio: never throws back into the caller', () => {
  function fakeContext(overrides: Partial<AudioContext> = {}): AudioContext {
    const gainNode = { gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() };
    const oscillator = { type: '', frequency: { setValueAtTime: vi.fn() }, connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
    const bufferSource = { buffer: null, connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
    const filter = { type: '', frequency: { value: 0 }, connect: vi.fn() };
    return {
      state: 'running',
      sampleRate: 44100,
      currentTime: 0,
      createGain: vi.fn(() => gainNode),
      createOscillator: vi.fn(() => oscillator),
      createBufferSource: vi.fn(() => bufferSource),
      createBiquadFilter: vi.fn(() => filter),
      createBuffer: vi.fn(() => ({ getChannelData: () => new Float32Array(4) })),
      resume: vi.fn(() => Promise.resolve()),
      close: vi.fn(() => Promise.resolve()),
      ...overrides,
    } as unknown as AudioContext;
  }

  it('play() never throws when createOscillator throws (a strict autoplay/power policy denial)', () => {
    const context = fakeContext({
      createOscillator: vi.fn(() => {
        throw new DOMException('context is closed', 'InvalidStateError');
      }),
    });
    const audio = createActionAudio(() => context);
    expect(() => audio.play('clunk')).not.toThrow();
    // A second call recreates the context instead of reusing the one that just threw.
    expect(() => audio.play('clunk')).not.toThrow();
  });

  it('play() never throws against an already-closed context, and simply does nothing', () => {
    const context = fakeContext({ state: 'closed' });
    const audio = createActionAudio(() => context);
    expect(() => audio.play('coin')).not.toThrow();
    expect(context.createOscillator).not.toHaveBeenCalled();
  });

  it('play() never throws when context.resume() rejects', () => {
    const context = fakeContext({ state: 'suspended', resume: vi.fn(() => Promise.reject(new Error('denied'))) });
    const audio = createActionAudio(() => context);
    expect(() => audio.play('tape-pickup')).not.toThrow();
  });

  it('close() never throws, including when called twice or when context.close() throws synchronously', () => {
    const context = fakeContext({
      close: vi.fn(() => {
        throw new Error('already closing');
      }),
    });
    const audio = createActionAudio(() => context);
    audio.play('vcr');
    expect(() => audio.close()).not.toThrow();
    expect(() => audio.close()).not.toThrow();
  });

  it('a factory that returns null (no AudioContext support) never throws on play() or close()', () => {
    const audio = createActionAudio(() => null);
    expect(() => audio.play('coin')).not.toThrow();
    expect(() => audio.close()).not.toThrow();
  });
});
