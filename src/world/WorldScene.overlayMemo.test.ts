// @vitest-environment jsdom
// movement-feel-attract 4.1 (Requirements 4.3, 4.4): InteractionPrompt and WorldOverlay do not re-render when WorldScene re-renders with an
// unchanged target and unchanged props, and do re-render when the target changes.
// Render counters: the mocked Crosshair is rendered once per WorldOverlay render, and the wrapped propPromptText is called once per
// InteractionPrompt render that has a prop target. The mocked Lighting is rendered once per WorldInteractive render (proof that the scene re-rendered).
import { createElement, useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';

const h = vi.hoisted(() => ({
  target: null as string | null,
  setTarget: null as ((id: string | null) => void) | null,
  overlayRenders: 0,
  promptRenders: 0,
  sceneRenders: 0,
}));

vi.mock('./scene/WorldCanvas', () => ({
  WorldCanvas: ({ children }: { children?: ReactNode }) => createElement('div', { 'data-testid': 'canvas' }, children),
}));
vi.mock('./controller/useFrameSampler', () => ({ FrameSamplerHost: () => null }));
vi.mock('./scene/Lighting', () => ({
  Lighting: () => {
    h.sceneRenders += 1;
    return null;
  },
}));
vi.mock('./scene/Effects', () => ({ Effects: () => null }));
vi.mock('./scene/Props', () => ({ Props: () => null }));
vi.mock('./scene/Room', () => ({ Room: () => null }));
vi.mock('./scene/Stations', () => ({ Stations: () => null }));
vi.mock('./scene/FirstPersonHand', () => ({ FirstPersonHand: () => null }));
vi.mock('./overlay/Crosshair', () => ({
  Crosshair: () => {
    h.overlayRenders += 1;
    return null;
  },
}));
vi.mock('./logic/propState', async (importActual) => {
  const actual = await importActual<typeof import('./logic/propState')>();
  return {
    ...actual,
    propPromptText: (...args: Parameters<typeof actual.propPromptText>) => {
      h.promptRenders += 1;
      return actual.propPromptText(...args);
    },
  };
});
vi.mock('@react-three/fiber', () => {
  const gl = { domElement: document.createElement('canvas') };
  return { useThree: (sel: (s: unknown) => unknown) => sel({ gl }), useFrame: () => undefined };
});
vi.mock('./controller/usePlayerRig', async () => {
  const { useEffect } = await import('react');
  const { INTERACTABLE_DEFS } = await import('./layout/roomLayout');
  const wrap = (id: string | null) => (id === null ? null : { type: 'prop' as const, prop: INTERACTABLE_DEFS.find((d) => d.id === id)! });
  return {
    usePlayerRig: (opts: { onTargetChange: (t: ReturnType<typeof wrap>) => void }) => {
      h.setTarget = (id) => {
        h.target = id;
        opts.onTargetChange(wrap(id));
      };
      useEffect(() => {
        opts.onTargetChange(wrap(h.target));
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return { getTarget: () => wrap(h.target) };
    },
  };
});

import { WorldScene, type WorldSceneProps } from './WorldScene';
import { WorldOverlay } from './overlay/WorldOverlay';
import { InteractionPrompt } from './overlay/InteractionPrompt';
import { INTERACTABLE_DEFS } from './layout/roomLayout';

const originalGetContext = HTMLCanvasElement.prototype.getContext;

beforeEach(() => {
  h.target = 'desk-lamp-left';
  h.overlayRenders = 0;
  h.promptRenders = 0;
  h.sceneRenders = 0;
  HTMLCanvasElement.prototype.getContext = (() => ({})) as never;
});

afterEach(() => {
  cleanup();
  HTMLCanvasElement.prototype.getContext = originalGetContext;
});

describe('overlay memoization (Requirements 4.3, 4.4)', () => {
  it('WorldScene re-rendering with an unchanged target and props does not re-render InteractionPrompt or WorldOverlay', () => {
    const props: WorldSceneProps = { onInspect: () => undefined, memoryShifted: false, collectedWorldTokens: [], notebookLines: [], cabinetStatusLines: {} };
    const utils = render(createElement(WorldScene, props));
    const overlay = h.overlayRenders;
    const prompt = h.promptRenders;
    const scene = h.sceneRenders;
    expect(overlay).toBeGreaterThan(0);
    expect(prompt).toBeGreaterThan(0);

    for (let i = 0; i < 5; i++) utils.rerender(createElement(WorldScene, props));

    expect(h.sceneRenders).toBeGreaterThan(scene); // the scene did re-render
    expect(h.overlayRenders).toBe(overlay);
    expect(h.promptRenders).toBe(prompt);
  });

  it('re-renders both overlay components when the target changes', () => {
    render(createElement(WorldScene, { onInspect: () => undefined, memoryShifted: false }));
    const overlay = h.overlayRenders;
    const prompt = h.promptRenders;
    act(() => h.setTarget!('desk-lamp-right'));
    expect(h.overlayRenders).toBeGreaterThan(overlay);
    expect(h.promptRenders).toBeGreaterThan(prompt);
  });

  it('a parent re-render that passes the same prop references skips WorldOverlay and InteractionPrompt; a changed prop re-renders them', () => {
    const target = { type: 'prop' as const, prop: INTERACTABLE_DEFS.find((d) => d.id === 'desk-lamp-left')! };
    const lines = { snake: 'status' };
    let bump: (() => void) | null = null;
    let setLang: (() => void) | null = null;
    function Parent() {
      const [, setN] = useState(0);
      const [language, setLanguage] = useState<'en' | 'es'>('en');
      bump = () => setN((n) => n + 1);
      setLang = () => setLanguage('es');
      return createElement(
        'div',
        null,
        createElement(WorldOverlay, { mode: 'active', target, cabinetStatusLines: lines, language }),
        createElement(InteractionPrompt, { target, cabinetStatusLines: lines }),
      );
    }
    render(createElement(Parent));
    const overlay = h.overlayRenders;
    const prompt = h.promptRenders;
    act(() => bump!());
    act(() => bump!());
    expect(h.overlayRenders).toBe(overlay);
    expect(h.promptRenders).toBe(prompt);
    act(() => setLang!());
    expect(h.overlayRenders).toBe(overlay + 1);
    expect(h.promptRenders).toBeGreaterThan(prompt);
  });

  it('still shows the prompt text for the target', () => {
    const { container } = render(createElement(WorldScene, { onInspect: () => undefined, memoryShifted: false }));
    expect(container.querySelector('.world-prompt')?.textContent ?? '').not.toBe('');
  });
});
