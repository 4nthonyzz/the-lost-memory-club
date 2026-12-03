// @vitest-environment jsdom
import { StrictMode, createElement, type MutableRefObject } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeadFrequencyViewProps } from '../games/deadFrequency/DeadFrequencyView';
import { DEAD_FREQUENCY_MASTER_VOLUME, DeadFrequencyArcade, type DeadFrequencyArcadeProps } from './DeadFrequencyArcade';

/**
 * The real DeadFrequencyView (controller, engine, radio, finales) is covered by its own migrated tests. Here it is
 * replaced by a stub that exposes the props the adapter gives it, so the tests raise the controller events (win,
 * loss, finale complete, exit, captions) deterministically and check what the adapter reports to its host.
 */
const hoisted = vi.hoisted(() => ({
  views: [] as unknown[],
  engine: {
    unlock: vi.fn(),
    dispose: vi.fn(),
    setMuted: vi.fn(),
    setVolume: vi.fn(),
    status: vi.fn(() => 'running'),
    createScope: vi.fn(),
    activeNodeCount: vi.fn(() => 0),
    onStatusChange: vi.fn(() => () => undefined),
  },
}));

vi.mock('../games/deadFrequency/DeadFrequencyView', async () => {
  const react = await import('react');
  return {
    DeadFrequencyView: (props: unknown) => {
      hoisted.views.push(props);
      return react.createElement('div', { 'data-testid': 'df-view' });
    },
  };
});

vi.mock('../shared/audio/audioEngine', async (importOriginal) => {
  const original = await importOriginal<typeof import('../shared/audio/audioEngine')>();
  return { ...original, createAudioEngine: vi.fn(() => hoisted.engine) };
});

const latestView = (): DeadFrequencyViewProps => hoisted.views.at(-1) as DeadFrequencyViewProps;

function mount(overrides: Partial<DeadFrequencyArcadeProps> = {}) {
  const onWin = vi.fn();
  const onLose = vi.fn();
  const exitGuardRef: MutableRefObject<(() => boolean) | null> = { current: null };
  const view = render(
    createElement(DeadFrequencyArcade, { language: 'en', reducedDistortion: false, muted: false, onWin, onLose, exitGuardRef, ...overrides }),
  );
  return { ...view, onWin, onLose, exitGuardRef, props: latestView() };
}

beforeEach(() => {
  hoisted.views.length = 0;
  for (const fn of [hoisted.engine.unlock, hoisted.engine.dispose, hoisted.engine.setMuted, hoisted.engine.setVolume, hoisted.engine.status]) {
    fn.mockClear();
  }
  hoisted.engine.status.mockReturnValue('running');
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('what the adapter gives the original V3 view', () => {
  it('starts the run at once and shows the compact help (no second START screen, no in-game language selector)', () => {
    const { props } = mount();
    expect(props.autoStart).toBe(true);
    expect(props.showCompactHelp).toBe(true);
    expect(props.language).toBe('en');
  });

  it('passes the host language and preferences; mute reaches the view and the shared engine', () => {
    const { props } = mount({ language: 'es', reducedDistortion: true, muted: true });
    expect(props.language).toBe('es');
    expect(props.settings).toEqual({ reducedMotion: true, reducedDistortion: true, muted: true, masterVolume: DEAD_FREQUENCY_MASTER_VOLUME });
    expect(hoisted.engine.setMuted).toHaveBeenLastCalledWith(true);
  });

  it('never passes a speech voice player, and gives explicit window and document targets', () => {
    const { props } = mount();
    expect((props as unknown as Record<string, unknown>).voice).toBeUndefined();
    expect(props.windowTarget).toBe(window);
    expect(props.documentTarget).toBe(document);
    expect(props.onRetry).toBeUndefined();
  });
});

describe('exactly-once terminal results', () => {
  it('holds the victory through the original finale and delivers it once when the completion screen is left', () => {
    const { props, onWin, onLose } = mount();
    act(() => props.onWin(100));
    act(() => props.onFinaleComplete?.('victory'));
    expect(onWin).not.toHaveBeenCalled();
    act(() => props.onExit?.());
    act(() => props.onExit?.());
    expect(onWin).toHaveBeenCalledTimes(1);
    expect(onWin).toHaveBeenCalledWith(100);
    expect(onLose).not.toHaveBeenCalled();
  });

  it('keeps an earned victory when the player skips the finale with Escape or Back', () => {
    const { props, onWin, exitGuardRef } = mount();
    expect(exitGuardRef.current?.()).toBe(false);
    act(() => props.onWin(100));
    expect(exitGuardRef.current?.()).toBe(true);
    expect(exitGuardRef.current?.()).toBe(false);
    expect(onWin).toHaveBeenCalledTimes(1);
  });

  it('delivers the defeat once after the original defeat finale, never a win', () => {
    const { props, onWin, onLose } = mount();
    act(() => props.onLost?.());
    expect(onLose).not.toHaveBeenCalled();
    act(() => props.onFinaleComplete?.('defeat'));
    act(() => props.onFinaleComplete?.('defeat'));
    expect(onLose).toHaveBeenCalledTimes(1);
    expect(onWin).not.toHaveBeenCalled();
  });

  it('registers a completed defeat when the player exits its presentation, and on unmount', () => {
    const first = mount();
    act(() => first.props.onLost?.());
    expect(first.exitGuardRef.current?.()).toBe(true);
    expect(first.onLose).toHaveBeenCalledTimes(1);
    first.unmount();
    expect(first.onLose).toHaveBeenCalledTimes(1);
    hoisted.views.length = 0;
    const second = mount();
    act(() => second.props.onLost?.());
    second.unmount();
    expect(second.onLose).toHaveBeenCalledTimes(1);
  });

  it('leaving an active session fabricates no result', () => {
    const { onWin, onLose, exitGuardRef, unmount } = mount();
    expect(exitGuardRef.current?.()).toBe(false);
    unmount();
    expect(onWin).not.toHaveBeenCalled();
    expect(onLose).not.toHaveBeenCalled();
    expect(exitGuardRef.current).toBeNull();
  });

  it('a retry is a fresh mount: stale callbacks of the old run change nothing', () => {
    const first = mount();
    const stale = first.props;
    first.unmount();
    hoisted.views.length = 0;
    const second = mount();
    act(() => {
      stale.onWin(100);
      stale.onExit?.();
      stale.onLost?.();
    });
    expect(second.onWin).not.toHaveBeenCalled();
    expect(second.onLose).not.toHaveBeenCalled();
    expect(first.onWin).not.toHaveBeenCalled();
  });
});

describe('audio lifecycle', () => {
  it('unlocks on mount and on start, disposes on unmount', () => {
    const { props, unmount } = mount();
    expect(hoisted.engine.unlock).toHaveBeenCalledTimes(1);
    act(() => props.onStart());
    expect(hoisted.engine.unlock).toHaveBeenCalledTimes(2);
    unmount();
    expect(hoisted.engine.dispose).toHaveBeenCalledTimes(1);
  });

  it('a key or pointer press resumes a suspended or idle context, and leaves a running one alone', () => {
    const { container } = mount();
    const root = container.querySelector('.lmc-df-host')!;
    hoisted.engine.unlock.mockClear();
    act(() => root.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })));
    expect(hoisted.engine.unlock).not.toHaveBeenCalled();
    hoisted.engine.status.mockReturnValue('suspended');
    act(() => root.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })));
    hoisted.engine.status.mockReturnValue('idle');
    act(() => root.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })));
    expect(hoisted.engine.unlock).toHaveBeenCalledTimes(2);
  });

  it('under React StrictMode the last engine call is an unlock after the replayed cleanup', () => {
    render(
      createElement(StrictMode, null, createElement(DeadFrequencyArcade, { language: 'en', reducedDistortion: false, muted: false, onWin: vi.fn(), onLose: vi.fn() })),
    );
    act(() => latestView().onStart());
    const lastDispose = Math.max(0, ...hoisted.engine.dispose.mock.invocationCallOrder);
    const lastUnlock = Math.max(0, ...hoisted.engine.unlock.mock.invocationCallOrder);
    expect(hoisted.engine.dispose).toHaveBeenCalled();
    expect(lastUnlock).toBeGreaterThan(lastDispose);
  });

  it('plays at the full game volume within the shared gain ceiling', () => {
    mount();
    expect(hoisted.engine.setVolume).toHaveBeenLastCalledWith(1);
  });
});

describe('captions and status', () => {
  it('shows sound captions in the host language and removes them after their duration', () => {
    const { props, container } = mount({ language: 'es' });
    act(() => props.onCaption?.({ id: 'df-static', text: '[static]', kind: 'ambient', minDurationMs: 1000 }));
    expect(container.querySelector('.lmc-df-captions')?.textContent).toBe('[estática]');
    act(() => vi.advanceTimersByTime(2000));
    expect(container.querySelector('.lmc-df-captions')?.textContent).toBe('');
  });

  it('forwards the live status text to a polite status region', () => {
    const { props, container } = mount();
    act(() => props.onStatusChange?.('Tuning.'));
    expect(container.querySelector('.lmc-df-sr')?.textContent).toBe('Tuning.');
  });
});
