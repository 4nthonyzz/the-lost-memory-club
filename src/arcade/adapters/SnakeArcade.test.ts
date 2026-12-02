// @vitest-environment jsdom
import { StrictMode, createElement, type MutableRefObject } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SnakeViewProps } from '../games/snake/SnakeView';
import { SNAKE_DEFEAT_HOLD_MS } from './snakeRunBridge';
import { SNAKE_MASTER_VOLUME, SnakeArcade, type SnakeArcadeProps } from './SnakeArcade';

/**
 * The real SnakeView (engine, canvases, controller) is covered by its own migrated tests. Here it is replaced by a
 * stub that exposes the props the adapter gives it, so the tests can raise the engine events (win, loss, finale
 * complete, captions) deterministically and check what the adapter reports to its host.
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

vi.mock('../games/snake/SnakeView', async () => {
  const react = await import('react');
  return {
    SnakeView: (props: unknown) => {
      hoisted.views.push(props);
      return react.createElement('div', { 'data-testid': 'snake-view' });
    },
  };
});

vi.mock('../shared/audio/audioEngine', async (importOriginal) => {
  const original = await importOriginal<typeof import('../shared/audio/audioEngine')>();
  return { ...original, createAudioEngine: vi.fn(() => hoisted.engine) };
});

function latestView(): SnakeViewProps {
  return hoisted.views.at(-1) as SnakeViewProps;
}

function mount(overrides: Partial<SnakeArcadeProps> = {}) {
  const onWin = vi.fn();
  const onLose = vi.fn();
  const exitGuardRef: MutableRefObject<(() => boolean) | null> = { current: null };
  const view = render(
    createElement(SnakeArcade, {
      language: 'en',
      reducedDistortion: false,
      muted: false,
      onWin,
      onLose,
      exitGuardRef,
      ...overrides,
    }),
  );
  return { ...view, onWin, onLose, exitGuardRef, props: latestView() };
}

beforeEach(() => {
  hoisted.views.length = 0;
  for (const fn of [
    hoisted.engine.unlock,
    hoisted.engine.dispose,
    hoisted.engine.setMuted,
    hoisted.engine.setVolume,
    hoisted.engine.status,
  ]) {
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

describe('what the adapter gives the custom game', () => {
  it('starts the run at once (the cabinet menu START is the start input) and never shows a second menu', () => {
    const { props } = mount();
    expect(props.autoStart).toBe(true);
    expect(screen.queryByRole('button', { name: /^start$/i })).toBeNull();
  });

  it('passes the language, reduced distortion and a settings object derived from the host preferences', () => {
    const { props } = mount({ language: 'es', reducedDistortion: true });
    expect(props.language).toBe('es');
    expect(props.settings).toEqual({ reducedMotion: true, reducedDistortion: true });
    cleanup();
    hoisted.views.length = 0;
    const { props: plain } = mount({ reducedDistortion: false });
    expect(plain.settings).toEqual({ reducedMotion: false, reducedDistortion: false });
  });

  it('honours the system reduced-motion preference without touching gameplay', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) => ({ matches: query.includes('reduce'), media: query }) as unknown as MediaQueryList,
    );
    const { props } = mount({ reducedDistortion: false });
    expect(props.settings).toEqual({ reducedMotion: true, reducedDistortion: false });
  });

  it('asks the view to size the board from the height the host gives it (no viewport estimate)', () => {
    const { props } = mount();
    expect(props.fillContainerHeight).toBe(true);
    expect((props as unknown as Record<string, unknown>).getReservedBottomPx).toBeUndefined();
  });

  it('gives the input capture explicit window and document targets so held keys clear on blur', () => {
    const { props } = mount();
    expect(props.windowTarget).toBe(window);
    expect(props.documentTarget).toBe(document);
  });

  it('marks the root with the language and keeps its styles scoped to its own root class', () => {
    const { container } = mount({ language: 'es' });
    const root = container.querySelector('.lmc-snake-host');
    expect(root).not.toBeNull();
    expect(root?.getAttribute('lang')).toBe('es');
  });

  it('forwards a seed override and otherwise leaves the original random seed per mount', () => {
    expect(mount({ seed: 77 }).props.seed).toBe(77);
    cleanup();
    hoisted.views.length = 0;
    expect(mount().props.seed).toBeUndefined();
  });
});

describe('victory reporting', () => {
  it('does not report when the engine wins, only when the finale completes, once, with the engine score', () => {
    const { props, onWin, onLose } = mount();
    act(() => props.onWin(100));
    expect(onWin).not.toHaveBeenCalled();
    act(() => props.onFinaleComplete?.());
    expect(onWin).toHaveBeenCalledTimes(1);
    expect(onWin).toHaveBeenCalledWith(100);
    act(() => props.onFinaleComplete?.());
    act(() => props.onWin(100));
    expect(onWin).toHaveBeenCalledTimes(1);
    expect(onLose).not.toHaveBeenCalled();
  });

  it('never reports a victory when the finale signal arrives without an engine win', () => {
    const { props, onWin } = mount();
    act(() => props.onFinaleComplete?.());
    expect(onWin).not.toHaveBeenCalled();
  });

  it('the exit guard delivers a pending victory once and reports that it took over', () => {
    const { props, onWin, exitGuardRef } = mount();
    expect(exitGuardRef.current).not.toBeNull();
    expect(exitGuardRef.current?.()).toBe(false);
    act(() => props.onWin(100));
    expect(exitGuardRef.current?.()).toBe(true);
    expect(onWin).toHaveBeenCalledTimes(1);
    expect(exitGuardRef.current?.()).toBe(false);
    act(() => props.onFinaleComplete?.());
    expect(onWin).toHaveBeenCalledTimes(1);
  });

  it('unmounting while the finale is still playing delivers the victory once, not later', () => {
    const { props, onWin, unmount } = mount();
    act(() => props.onWin(100));
    expect(onWin).not.toHaveBeenCalled();
    unmount();
    expect(onWin).toHaveBeenCalledTimes(1);
    expect(onWin).toHaveBeenCalledWith(100);
    act(() => vi.advanceTimersByTime(10_000));
    expect(onWin).toHaveBeenCalledTimes(1);
  });

  it('unmounting after the victory was delivered does not deliver it again', () => {
    const { props, onWin, unmount } = mount();
    act(() => props.onWin(100));
    act(() => props.onFinaleComplete?.());
    unmount();
    expect(onWin).toHaveBeenCalledTimes(1);
  });

  it('rejects stale callbacks from an unmounted run (no callback after unmount)', () => {
    const first = mount();
    const staleProps = first.props;
    first.unmount();
    act(() => {
      staleProps.onWin(100);
      staleProps.onFinaleComplete?.();
      staleProps.onLost?.();
      vi.advanceTimersByTime(SNAKE_DEFEAT_HOLD_MS * 3);
    });
    expect(first.onWin).not.toHaveBeenCalled();
    expect(first.onLose).not.toHaveBeenCalled();
  });

  it('a retry is a fresh mount with its own isolated run: the old run cannot affect the new one', () => {
    const first = mount();
    const old = first.props;
    act(() => old.onWin(100));
    first.unmount();
    expect(first.onWin).toHaveBeenCalledTimes(1);

    hoisted.views.length = 0;
    const second = mount();
    act(() => old.onFinaleComplete?.());
    act(() => old.onLost?.());
    act(() => vi.advanceTimersByTime(SNAKE_DEFEAT_HOLD_MS * 2));
    expect(second.onWin).not.toHaveBeenCalled();
    expect(second.onLose).not.toHaveBeenCalled();
    act(() => second.props.onWin(100));
    act(() => second.props.onFinaleComplete?.());
    expect(second.onWin).toHaveBeenCalledTimes(1);
  });
});

describe('defeat reporting', () => {
  it('keeps the custom defeat presentation first, then reports the loss once and never a win', () => {
    const { props, onWin, onLose } = mount();
    act(() => props.onLost?.());
    expect(onLose).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(SNAKE_DEFEAT_HOLD_MS - 1));
    expect(onLose).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onLose).toHaveBeenCalledTimes(1);
    act(() => props.onLost?.());
    act(() => vi.advanceTimersByTime(SNAKE_DEFEAT_HOLD_MS * 2));
    expect(onLose).toHaveBeenCalledTimes(1);
    expect(onWin).not.toHaveBeenCalled();
  });

  it('leaving during the defeat hold reports nothing and leaves no timer behind', () => {
    const { props, onLose, exitGuardRef, unmount } = mount();
    act(() => props.onLost?.());
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    expect(exitGuardRef.current?.()).toBe(false);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    act(() => vi.advanceTimersByTime(SNAKE_DEFEAT_HOLD_MS * 2));
    expect(onLose).not.toHaveBeenCalled();
  });

  it('honours a custom hold', () => {
    const { props, onLose } = mount({ defeatHoldMs: 200 });
    act(() => props.onLost?.());
    act(() => vi.advanceTimersByTime(200));
    expect(onLose).toHaveBeenCalledTimes(1);
  });
});

describe('audio and cleanup', () => {
  it('creates one synthesized-audio engine, applies the host mute, and disposes it on unmount', () => {
    const { rerender, unmount, props } = mount({ muted: false });
    expect(hoisted.engine.setMuted).toHaveBeenLastCalledWith(false);
    expect(props.audio).toBe(hoisted.engine);
    const base = {
      language: 'en' as const,
      reducedDistortion: false,
      onWin: vi.fn(),
      onLose: vi.fn(),
    };
    rerender(createElement(SnakeArcade, { ...base, muted: true }));
    expect(hoisted.engine.setMuted).toHaveBeenLastCalledWith(true);
    rerender(createElement(SnakeArcade, { ...base, muted: false }));
    expect(hoisted.engine.setMuted).toHaveBeenLastCalledWith(false);
    expect(hoisted.engine.dispose).not.toHaveBeenCalled();
    unmount();
    expect(hoisted.engine.dispose).toHaveBeenCalled();
  });

  it('unlocks the audio context on mount and from the start callback, and retries on a key press while suspended', () => {
    const { props, container } = mount();
    expect(hoisted.engine.unlock).toHaveBeenCalledTimes(1);
    act(() => props.onStart());
    expect(hoisted.engine.unlock).toHaveBeenCalledTimes(2);
    const root = container.querySelector('.lmc-snake-host') as HTMLElement;
    act(() => {
      root.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    });
    expect(hoisted.engine.unlock).toHaveBeenCalledTimes(2); // running: nothing to do
    hoisted.engine.status.mockReturnValue('suspended');
    act(() => {
      root.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    });
    expect(hoisted.engine.unlock).toHaveBeenCalledTimes(3);
  });

  it('a key or pointer press also creates the context again when none exists (idle)', () => {
    const { container } = mount();
    hoisted.engine.unlock.mockClear();
    hoisted.engine.status.mockReturnValue('idle');
    const root = container.querySelector('.lmc-snake-host') as HTMLElement;
    act(() => {
      root.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
      root.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(hoisted.engine.unlock).toHaveBeenCalledTimes(2);
    hoisted.engine.status.mockReturnValue('unavailable');
    act(() => {
      root.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    });
    expect(hoisted.engine.unlock).toHaveBeenCalledTimes(2);
  });

  it('under React StrictMode the last engine call is an unlock after the replayed cleanup (root cause of the silence)', () => {
    render(
      createElement(
        StrictMode,
        null,
        createElement(SnakeArcade, { language: 'en', reducedDistortion: false, muted: false, onWin: vi.fn(), onLose: vi.fn() }),
      ),
    );
    const view = latestView();
    act(() => view.onStart()); // The real view starts the run from its mount effect; the replay does not start it again.
    const lastDispose = Math.max(0, ...hoisted.engine.dispose.mock.invocationCallOrder);
    const lastUnlock = Math.max(0, ...hoisted.engine.unlock.mock.invocationCallOrder);
    expect(hoisted.engine.dispose).toHaveBeenCalled(); // StrictMode replayed the cleanup.
    expect(lastUnlock).toBeGreaterThan(lastDispose);
  });

  it('plays at the full game volume within the shared gain ceiling', () => {
    mount();
    expect(hoisted.engine.setVolume).toHaveBeenLastCalledWith(SNAKE_MASTER_VOLUME);
    expect(SNAKE_MASTER_VOLUME).toBe(1);
  });

  it('clears the exit guard slot on unmount', () => {
    const { exitGuardRef, unmount } = mount();
    expect(exitGuardRef.current).not.toBeNull();
    unmount();
    expect(exitGuardRef.current).toBeNull();
  });

  it('leaves no timer or interval behind after captions, a loss and an unmount', () => {
    const { props, unmount } = mount();
    act(() => {
      props.onCaption?.({ id: 'static', text: '[static]', kind: 'ambient', minDurationMs: 2000 });
      props.onLost?.();
    });
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('captions and status text', () => {
  it('shows an ambient caption below the cabinet and removes it after its duration', () => {
    const { props } = mount();
    act(() => props.onCaption?.({ id: 'static', text: '[static]', kind: 'ambient', minDurationMs: 2000 }));
    expect(screen.getByText('[static]')).toBeTruthy();
    act(() => vi.advanceTimersByTime(2600));
    expect(screen.queryByText('[static]')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('announces the game status through one polite live region', () => {
    const { props } = mount();
    act(() => props.onStatusChange?.('Score 10. Fragments 1 of 10. Phase 1.'));
    const live = screen.getByRole('status');
    expect(live.textContent).toBe('Score 10. Fragments 1 of 10. Phase 1.');
    expect(live.getAttribute('aria-live')).toBe('polite');
  });
});

describe('no external assets and no storage', () => {
  it('requests no file, creates no HTML audio element, uses no speech and writes no storage', () => {
    const fetchSpy = vi.fn();
    const audioSpy = vi.fn();
    const speak = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubGlobal('Audio', audioSpy);
    vi.stubGlobal('speechSynthesis', { speak, cancel: vi.fn(), getVoices: () => [] });
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const { props, unmount } = mount();
    act(() => {
      props.onStart();
      props.onWin(100);
      props.onFinaleComplete?.();
    });
    unmount();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(audioSpy).not.toHaveBeenCalled();
    expect(speak).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
