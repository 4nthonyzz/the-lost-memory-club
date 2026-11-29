// @vitest-environment jsdom
import { createElement } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ZOOM_IN_MS, ZOOM_OUT_MS, ZOOM_REDUCED_MS, ZoomTransition } from './ZoomTransition';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('ZoomTransition', () => {
  it('completes the CRT entry transition in 0.65 seconds', () => {
    const onDone = vi.fn();
    render(createElement(ZoomTransition, { phase: 'entering', reducedDistortion: false, onDone }));
    expect(document.querySelector('.crt-transition--entering')).not.toBeNull();
    act(() => vi.advanceTimersByTime(ZOOM_IN_MS - 1));
    expect(onDone).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('completes the inverse zoom in 0.45 seconds', () => {
    const onDone = vi.fn();
    render(createElement(ZoomTransition, { phase: 'exiting', reducedDistortion: false, onDone }));
    act(() => vi.advanceTimersByTime(ZOOM_OUT_MS));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('uses the 0.25 second reduced-distortion fade', () => {
    const onDone = vi.fn();
    render(createElement(ZoomTransition, { phase: 'entering', reducedDistortion: true, onDone }));
    act(() => vi.advanceTimersByTime(ZOOM_REDUCED_MS));
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
