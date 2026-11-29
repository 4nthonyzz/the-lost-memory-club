// @vitest-environment jsdom
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PHYSICAL_ACTION_DURATIONS, PhysicalActionOverlay } from './PhysicalActionOverlay';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('PhysicalActionOverlay', () => {
  it('plays the automatic VHS insertion and can be skipped with Escape', () => {
    const onDone = vi.fn();
    render(createElement(PhysicalActionOverlay, { kind: 'insert-tape', language: 'es', reducedDistortion: false, label: 'CINTA 01', onDone }));
    expect(screen.getByText('La cinta entra en la videograbadora')).toBeTruthy();
    expect(screen.getAllByText('CINTA 01').length).toBeGreaterThan(0);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('completes the eject action automatically in 0.85 seconds', () => {
    const onDone = vi.fn();
    render(createElement(PhysicalActionOverlay, { kind: 'eject-tape', language: 'en', reducedDistortion: false, label: 'TAPE 01', onDone }));
    act(() => vi.advanceTimersByTime(PHYSICAL_ACTION_DURATIONS['eject-tape']));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('renders the coin action and omits the overlay with reduced distortion', () => {
    const onDone = vi.fn();
    const { container } = render(createElement(PhysicalActionOverlay, { kind: 'insert-coin', language: 'es', reducedDistortion: true, machine: 'SNAKE.EXE', onDone }));
    expect(container.firstChild).toBeNull();
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
