// @vitest-environment jsdom
// cabinet-menu-hud 3.1: the App renders the top and bottom HUD stacks, the world portals into them, and the
// pointer-lock hint is hidden while a panel is open (the same signal that suspends world input).
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { warmLazyWorld } from './App.testUtils';

// App loads the world lazily; settle it once so every render below shows the world synchronously.
beforeAll(() => warmLazyWorld());
import { FIRST_TAPE_ID, SAVE_KEY } from './core/contracts';
import { getFlowStrings } from './ui/flowStrings';
import { PREFERENCES_KEY } from './ui/preferences';

const world = vi.hoisted(() => ({ inputEnabled: undefined as boolean | undefined }));

/** Stand-in for the world: it portals one item into each host stack, as the real overlay does. */
vi.mock('./world/WorldScene', async () => {
  const { createElement: ce } = await import('react');
  const { createPortal } = await import('react-dom');
  return {
    WorldScene: (props: {
      inputEnabled?: boolean;
      hudTopSlot?: HTMLElement | null;
      hudBottomSlot?: HTMLElement | null;
      onInspect: (station: 'vhs' | 'arcade') => void;
      onArcadeInspect?: (kind: 'snake' | 'maze' | 'frequency') => void;
    }) => {
      world.inputEnabled = props.inputEnabled;
      return ce(
        'div',
        { className: 'world-wrapper', tabIndex: 0 },
        ce('button', { type: 'button', onClick: () => props.onInspect('vhs') }, 'stub-vhs'),
        ce('button', { type: 'button', onClick: () => props.onArcadeInspect?.('snake') }, 'stub-arcade-snake'),
        props.hudTopSlot ? createPortal(ce('div', { className: 'world-capture' }, 'stub-capture'), props.hudTopSlot) : null,
        props.hudBottomSlot ? createPortal(ce('div', { className: 'world-prompt-region' }, 'stub-prompt'), props.hudBottomSlot) : null,
      );
    },
  };
});

import { App } from './App';

function installMemoryStorage() {
  const data = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => (data.has(k) ? data.get(k)! : null),
    key: (i) => Array.from(data.keys())[i] ?? null,
    removeItem: (k) => {
      data.delete(k);
    },
    setItem: (k, v) => {
      data.set(k, String(v));
    },
  };
  Object.defineProperty(window, 'localStorage', { value: storage, configurable: true });
}

function seedRun(overrides: Record<string, unknown> = {}): void {
  window.localStorage.setItem(
    SAVE_KEY,
    JSON.stringify({
      version: 2,
      collectedTapes: [],
      discoveredClues: [],
      completedArcades: [],
      restoredMemories: [],
      capturedPhotos: [],
      collectedSecrets: [],
      arcadeTokens: 3,
      calendarDate: '17-08-97',
      introCompleted: true,
      endingUnlocked: false,
      chosenEnding: null,
      startedAt: 1_000,
      finishedAt: null,
      ...overrides,
    }),
  );
}

const stack = (name: 'top' | 'bottom') => document.querySelector(`[data-hud-stack="${name}"]`) as HTMLElement;

beforeEach(() => {
  installMemoryStorage();
  world.inputEnabled = undefined;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('App HUD stacks', () => {
  it('renders the objective banner and the world pointer-lock chip inside the top stack, with no App-level banner', () => {
    seedRun();
    render(createElement(App));
    const top = stack('top');
    expect(top.classList.contains('hud-stack')).toBe(true);
    expect(top.querySelector('.hud-objective')).not.toBeNull();
    expect(top.querySelector('.hud-hint')).toBeNull();
    expect(top.querySelector('.world-capture')?.textContent).toBe('stub-capture');
  });

  it.each([
    ['en', /Enter captures the mouse/i],
    ['es', /Pulsa Enter para capturar/i],
  ] as const)('does not render the old pointer-lock banner in %s', (language, banner) => {
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ version: 1, language, languageExplicit: true, reducedDistortion: false, muted: false }));
    seedRun();
    render(createElement(App));
    expect(stack('top').textContent).not.toMatch(banner);
    expect(document.body.textContent).not.toMatch(banner);
    // The world chip is still there while the mouse is unlocked.
    expect(stack('top').querySelector('.world-capture')).not.toBeNull();
  });

  it('keeps the Enter-to-capture and E-to-interact information in the world controls list', () => {
    for (const language of ['en', 'es'] as const) {
      const lines = getFlowStrings(language).hud.controlsLines;
      expect(lines.some((line) => line.startsWith('Enter:'))).toBe(true);
      expect(lines.some((line) => line.startsWith('E:'))).toBe(true);
    }
  });

  it('renders the world prompt and the App toast inside the bottom stack, and no toast element without a notice', () => {
    seedRun();
    render(createElement(App));
    const bottom = stack('bottom');
    expect(bottom.querySelector('.world-prompt-region')?.textContent).toBe('stub-prompt');
    expect(bottom.querySelector('.hud-status')).toBeNull();
    fireEvent.click(screen.getByText('stub-arcade-snake'));
    const toast = bottom.querySelector('.hud-status');
    expect(toast).not.toBeNull();
    expect(toast?.textContent).toContain('Locked');
    expect(document.querySelectorAll('.hud-status')).toHaveLength(1);
  });

  it('keeps the top and bottom stacks separate and outside the world viewport', () => {
    seedRun();
    render(createElement(App));
    expect(stack('top')).not.toBe(stack('bottom'));
    expect(stack('top').closest('.world-viewport')).toBeNull();
    expect(stack('bottom').closest('.world-viewport')).toBeNull();
  });

  it('suspends world input while a panel is open and keeps the objective banner in the stack', () => {
    seedRun({ collectedTapes: [FIRST_TAPE_ID] });
    render(createElement(App));
    expect(world.inputEnabled).toBe(true);
    fireEvent.click(screen.getByText('stub-vhs'));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(world.inputEnabled).toBe(false);
    expect(stack('top').querySelector('.hud-objective')).not.toBeNull();
    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(world.inputEnabled).toBe(true);
  });
});
