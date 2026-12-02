// @vitest-environment jsdom
// premerge-final 1.1: the world is a lazy chunk. The App shows a dark fallback first, then the world, and still
// hands the HUD stack slots to the world when it loads late. App.tsx never imports WorldScene statically.
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SAVE_KEY } from './core/contracts';
import appSource from './App.tsx?raw';
import { RUNNING_SAVE } from './App.testUtils';

vi.mock('./world/WorldScene', async () => {
  const { createElement: ce } = await import('react');
  const { createPortal } = await import('react-dom');
  return {
    WorldScene: (props: { hudTopSlot?: HTMLElement | null }) =>
      ce(
        'div',
        { className: 'world-wrapper', tabIndex: 0, 'data-testid': 'world-stub' },
        props.hudTopSlot ? createPortal(ce('div', { className: 'world-capture' }, 'stub-capture'), props.hudTopSlot) : null,
      ),
  };
});

import { App } from './App';

function installMemoryStorage() {
  const data = new Map<string, string>();
  const storage = {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    key: (i: number) => Array.from(data.keys())[i] ?? null,
    removeItem: (k: string) => {
      data.delete(k);
    },
    setItem: (k: string, v: string) => {
      data.set(k, String(v));
    },
  } as Storage;
  Object.defineProperty(window, 'localStorage', { value: storage, configurable: true });
}

beforeEach(() => {
  installMemoryStorage();
  window.localStorage.setItem(SAVE_KEY, JSON.stringify(RUNNING_SAVE));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('lazy world', () => {
  it('shows the dark fallback first, then the world, and the world still portals into the HUD stack', async () => {
    render(createElement(App));
    const fallback = screen.getByTestId('world-loading');
    expect(fallback.className).toBe('world-loading');
    expect(fallback.getAttribute('aria-busy')).toBe('true');
    expect(screen.queryByTestId('world-stub')).toBeNull();

    await screen.findByTestId('world-stub');
    expect(screen.queryByTestId('world-loading')).toBeNull();
    const top = document.querySelector('[data-hud-stack="top"]') as HTMLElement;
    expect((await screen.findByText('stub-capture')).closest('[data-hud-stack="top"]')).toBe(top);
  });

  it('App.tsx never imports ./world/WorldScene statically and loads it with React.lazy inside Suspense', () => {
    const statics = appSource.match(/^import\s(?!type\b)[^;]*from\s+['"]\.\/world\/[^'"]*['"]/gm) ?? [];
    expect(statics).toEqual([]);
    expect(appSource).toMatch(/lazy\(\s*\(\)\s*=>\s*loadWorldScene\(\)/);
    expect(appSource).toMatch(/import\('\.\/world\/WorldScene'\)/);
    expect(appSource).toContain('<Suspense');
  });
});
