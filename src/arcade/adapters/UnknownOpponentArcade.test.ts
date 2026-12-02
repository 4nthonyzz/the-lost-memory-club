// @vitest-environment jsdom
import { StrictMode, createElement, type MutableRefObject } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UnknownOpponentViewProps } from '../games/unknownOpponent/UnknownOpponentView';
import { UO_DEFEAT_HOLD_MS } from './unknownOpponentRunBridge';
import {
  UNKNOWN_OPPONENT_MASTER_VOLUME,
  UnknownOpponentArcade,
  type UnknownOpponentArcadeProps,
} from './UnknownOpponentArcade';

/**
 * The real UnknownOpponentView (engine, renderer, controller) is covered by its own migrated tests. Here it is
 * replaced by a stub that exposes the props the adapter gives it, so the tests can raise the engine events (win,
 * loss, finale complete, captions) deterministically and check what the adapter reports to its host.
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

vi.mock('../games/unknownOpponent/UnknownOpponentView', async () => {
  const react = await import('react');
  return {
    UnknownOpponentView: (props: unknown) => {
      hoisted.views.push(props);
      return react.createElement('div', { 'data-testid': 'uo-view' });
    },
  };
});

vi.mock('../shared/audio/audioEngine', async (importOriginal) => {
  const original = await importOriginal<typeof import('../shared/audio/audioEngine')>();
  return { ...original, createAudioEngine: vi.fn(() => hoisted.engine) };
});

function latestView(): UnknownOpponentViewProps {
  return hoisted.views.at(-1) as UnknownOpponentViewProps;
}

function mount(overrides: Partial<UnknownOpponentArcadeProps> = {}) {
  const onWin = vi.fn();
  const onLose = vi.fn();
  const exitGuardRef: MutableRefObject<(() => boolean) | null> = { current: null };
  const view = render(
    createElement(UnknownOpponentArcade, {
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
  vi.unstubAllGlobals();
});

describe('what the adapter gives the original game', () => {
  it('starts the run at once (the cabinet menu START is the start input) and shows no second START screen', () => {
    const { props } = mount();
    expect(props.autoStart).toBe(true);
    expect(screen.queryByRole('button', { name: /^start$/i })).toBeNull();
  });

  it('passes the host language (so the view keeps no language setting of its own) and the host preferences', () => {
    const { props } = mount({ language: 'es', reducedDistortion: true, muted: true });
    expect(props.language).toBe('es');
    expect(props.settings).toEqual({ reducedMotion: true, reducedDistortion: true, muted: true });
    cleanup();
    hoisted.views.length = 0;
    const { props: plain } = mount({ reducedDistortion: false });
    expect(plain.settings).toEqual({ reducedMotion: false, reducedDistortion: false, muted: false });
  });

  it('honours the system reduced-motion preference without touching gameplay', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) => ({ matches: query.includes('reduce'), media: query }) as unknown as MediaQueryList,
    );
    const { props } = mount({ reducedDistortion: false });
    expect(props.settings).toEqual({ reducedMotion: true, reducedDistortion: false, muted: false });
  });

  it('never passes a voice player, local samples, a photograph or standalone mode (procedural audio only)', () => {
    const { props } = mount();
    const raw = props as unknown as Record<string, unknown>;
    expect(raw.voice).toBeUndefined();
    expect(raw.samples).toBeUndefined();
    expect(raw.photograph).toBeUndefined();
    expect(raw.standalone).toBeUndefined();
  });

  it('gives the input capture explicit window and document targets so held keys clear on blur', () => {
    const { props } = mount();
    expect(props.windowTarget).toBe(window);
    expect(props.documentTarget).toBe(document);
  });

  it('marks the root with the language and a scoped root class', () => {
    const { container } = mount({ language: 'es' });
    const root = container.querySelector('.lmc-uo-host');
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
  it('reports only after the original finale completes, once, with the engine score', () => {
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

  it('never reports a victory without an engine win', () => {
    const { props, onWin } = mount();
    act(() => props.onFinaleComplete?.());
    expect(onWin).not.toHaveBeenCalled();
  });

  it('skipping the earned finale with Escape or Back keeps the result and tells the host it took over', () => {
    const { props, onWin, exitGuardRef } = mount();
    expect(exitGuardRef.current?.()).toBe(false);
    act(() => props.onWin(100));
    expect(exitGuardRef.current?.()).toBe(true);
    expect(onWin).toHaveBeenCalledTimes(1);
    expect(exitGuardRef.current?.()).toBe(false);
    act(() => props.onFinaleComplete?.());
    expect(onWin).toHaveBeenCalledTimes(1);
  });

  it('unmounting during the finale delivers the victory once, not later', () => {
    const { props, onWin, unmount } = mount();
    act(() => props.onWin(100));
    unmount();
    expect(onWin).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(10_000));
    expect(onWin).toHaveBeenCalledTimes(1);
  });

  it('rejects stale callbacks from an unmounted run', () => {
    const first = mount();
    const stale = first.props;
    first.unmount();
    act(() => {
      stale.onWin(100);
      stale.onFinaleComplete?.();
      stale.onLost?.();
      vi.advanceTimersByTime(UO_DEFEAT_HOLD_MS * 3);
    });
    expect(first.onWin).not.toHaveBeenCalled();
    expect(first.onLose).not.toHaveBeenCalled();
  });

  it('a retry is a fresh mount with its own isolated run: the old run cannot affect the new one', () => {
    const first = mount();
    const old = first.props;
    act(() => old.onLost?.());
    act(() => vi.advanceTimersByTime(UO_DEFEAT_HOLD_MS));
    expect(first.onLose).toHaveBeenCalledTimes(1);
    first.unmount();

    hoisted.views.length = 0;
    const second = mount();
    expect(second.props).not.toBe(old);
    act(() => {
      old.onWin(100);
      old.onFinaleComplete?.();
      old.onLost?.();
      vi.advanceTimersByTime(UO_DEFEAT_HOLD_MS * 2);
    });
    expect(second.onWin).not.toHaveBeenCalled();
    expect(second.onLose).not.toHaveBeenCalled();
    act(() => second.props.onWin(100));
    act(() => second.props.onFinaleComplete?.());
    expect(second.onWin).toHaveBeenCalledTimes(1);
  });
});

describe('defeat reporting', () => {
  it('keeps the original defeat presentation first, then reports the loss once and never a win', () => {
    const { props, onWin, onLose } = mount();
    act(() => props.onLost?.());
    act(() => vi.advanceTimersByTime(UO_DEFEAT_HOLD_MS - 1));
    expect(onLose).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onLose).toHaveBeenCalledTimes(1);
    act(() => props.onLost?.());
    act(() => vi.advanceTimersByTime(UO_DEFEAT_HOLD_MS * 2));
    expect(onLose).toHaveBeenCalledTimes(1);
    expect(onWin).not.toHaveBeenCalled();
  });

  it('does not discard a completed defeat when the player leaves during the hold', () => {
    const { props, onLose, exitGuardRef, unmount } = mount();
    act(() => props.onLost?.());
    expect(exitGuardRef.current?.()).toBe(true);
    expect(onLose).toHaveBeenCalledTimes(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(onLose).toHaveBeenCalledTimes(1);
  });

  it('delivers a completed defeat once when the game unmounts during the hold', () => {
    const { props, onLose, unmount } = mount();
    act(() => props.onLost?.());
    unmount();
    expect(onLose).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaving an active session fabricates no result', () => {
    const { onWin, onLose, exitGuardRef, unmount } = mount();
    expect(exitGuardRef.current?.()).toBe(false);
    unmount();
    expect(onWin).not.toHaveBeenCalled();
    expect(onLose).not.toHaveBeenCalled();
  });
});

describe('audio lifecycle', () => {
  it('creates one procedural audio engine, applies the host mute, and disposes it on unmount', () => {
    const { rerender, unmount, props } = mount({ muted: false });
    expect(hoisted.engine.setMuted).toHaveBeenLastCalledWith(false);
    expect(props.audio).toBe(hoisted.engine);
    const base = { language: 'en' as const, reducedDistortion: false, onWin: vi.fn(), onLose: vi.fn() };
    rerender(createElement(UnknownOpponentArcade, { ...base, muted: true }));
    expect(hoisted.engine.setMuted).toHaveBeenLastCalledWith(true);
    rerender(createElement(UnknownOpponentArcade, { ...base, muted: false }));
    expect(hoisted.engine.setMuted).toHaveBeenLastCalledWith(false);
    expect(hoisted.engine.dispose).not.toHaveBeenCalled();
    unmount();
    expect(hoisted.engine.dispose).toHaveBeenCalled();
  });

  it('unlocks on mount and from the start callback, and resumes on a key press while suspended', () => {
    const { props, container } = mount();
    expect(hoisted.engine.unlock).toHaveBeenCalledTimes(1);
    act(() => props.onStart());
    expect(hoisted.engine.unlock).toHaveBeenCalledTimes(2);
    const root = container.querySelector('.lmc-uo-host') as HTMLElement;
    act(() => {
      root.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }));
    });
    expect(hoisted.engine.unlock).toHaveBeenCalledTimes(2);
    hoisted.engine.status.mockReturnValue('suspended');
    act(() => {
      root.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }));
    });
    expect(hoisted.engine.unlock).toHaveBeenCalledTimes(3);
  });

  it('recreates the context on a key or pointer press when none exists (idle), never when unavailable', () => {
    const { container } = mount();
    hoisted.engine.unlock.mockClear();
    hoisted.engine.status.mockReturnValue('idle');
    const root = container.querySelector('.lmc-uo-host') as HTMLElement;
    act(() => {
      root.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }));
      root.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(hoisted.engine.unlock).toHaveBeenCalledTimes(2);
    hoisted.engine.status.mockReturnValue('unavailable');
    act(() => {
      root.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }));
    });
    expect(hoisted.engine.unlock).toHaveBeenCalledTimes(2);
  });

  it('under React StrictMode the last engine call is an unlock after the replayed cleanup', () => {
    render(
      createElement(
        StrictMode,
        null,
        createElement(UnknownOpponentArcade, {
          language: 'en',
          reducedDistortion: false,
          muted: false,
          onWin: vi.fn(),
          onLose: vi.fn(),
        }),
      ),
    );
    act(() => latestView().onStart());
    const lastDispose = Math.max(0, ...hoisted.engine.dispose.mock.invocationCallOrder);
    const lastUnlock = Math.max(0, ...hoisted.engine.unlock.mock.invocationCallOrder);
    expect(hoisted.engine.dispose).toHaveBeenCalled();
    expect(lastUnlock).toBeGreaterThan(lastDispose);
  });

  it('plays at the full game volume within the shared gain ceiling', () => {
    mount();
    expect(hoisted.engine.setVolume).toHaveBeenLastCalledWith(UNKNOWN_OPPONENT_MASTER_VOLUME);
    expect(UNKNOWN_OPPONENT_MASTER_VOLUME).toBe(1);
  });

  it('clears the exit guard slot and leaves no timer behind after captions, a loss and an unmount', () => {
    const { props, exitGuardRef, unmount } = mount();
    act(() => {
      props.onCaption?.({ id: 'hit', text: '[impact]', kind: 'ambient', minDurationMs: 2000 });
      props.onLost?.();
    });
    unmount();
    expect(exitGuardRef.current).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('captions and status text', () => {
  it('shows a caption below the cabinet and removes it after its duration', () => {
    const { props } = mount();
    act(() => props.onCaption?.({ id: 'hit', text: '[impact]', kind: 'ambient', minDurationMs: 2000 }));
    expect(screen.getByText('[impact]')).toBeTruthy();
    act(() => vi.advanceTimersByTime(2600));
    expect(screen.queryByText('[impact]')).toBeNull();
  });

  it('announces the game status through one polite live region', () => {
    const { props } = mount();
    act(() => props.onStatusChange?.('Fighting The Anomaly.'));
    const live = screen.getByRole('status');
    expect(live.textContent).toBe('Fighting The Anomaly.');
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
  });
});
