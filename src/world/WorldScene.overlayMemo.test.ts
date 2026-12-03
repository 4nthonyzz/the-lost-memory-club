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
  lighting: null as Record<string, unknown> | null,
  props: null as Record<string, unknown> | null,
}));

vi.mock('./scene/WorldCanvas', () => ({
  WorldCanvas: ({ children }: { children?: ReactNode }) => createElement('div', { 'data-testid': 'canvas' }, children),
}));
vi.mock('./controller/useFrameSampler', () => ({ FrameSamplerHost: () => null }));
vi.mock('./scene/Lighting', () => ({
  Lighting: (p: Record<string, unknown>) => {
    h.sceneRenders += 1;
    h.lighting = p;
    return null;
  },
}));
vi.mock('./scene/Effects', () => ({ Effects: () => null }));
vi.mock('./scene/Props', () => ({
  Props: (p: Record<string, unknown>) => {
    h.props = p;
    return null;
  },
}));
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
import appSource from '../App.tsx?raw';

const originalGetContext = HTMLCanvasElement.prototype.getContext;

beforeEach(() => {
  h.target = 'desk-lamp-left';
  h.overlayRenders = 0;
  h.promptRenders = 0;
  h.sceneRenders = 0;
  h.lighting = null;
  h.props = null;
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

    expect(h.sceneRenders).toBe(scene); // WorldScene is memoized (arcade-input-and-frame-pacing 12.2): same props skip the scene too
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

// arcade-input-and-frame-pacing 12.3 (Requirements 9.2 to 9.7): WorldScene is memoized and App hands it stable callbacks.
describe('WorldScene memoization (arcade-input-and-frame-pacing 12.3)', () => {
  const stable = {
    onInspect: () => undefined,
    onArcadeInspect: () => undefined,
    onWorldPropInteract: () => undefined,
    collectedWorldTokens: [] as string[],
    availableWorldTapes: [] as string[],
    notebookLines: [] as string[],
    cabinetStatusLines: {} as Record<string, string>,
  };
  const base: WorldSceneProps = { ...stable, memoryShifted: false, availableWorldBox: false, activeTapeId: null, reducedDistortion: false, language: 'en' };

  it('an unrelated parent state change keeps WorldScene props referentially stable and skips rendering', () => {
    const seen: WorldSceneProps[] = [];
    let bump: (() => void) | null = null;
    function Parent() {
      const [n, setN] = useState(0);
      bump = () => setN((v) => v + 1);
      const props: WorldSceneProps = { ...stable, memoryShifted: false, language: 'en' };
      seen.push(props);
      return createElement('div', { 'data-unrelated': n }, createElement(WorldScene, props));
    }
    render(createElement(Parent));
    const scene = h.sceneRenders;
    act(() => bump!());
    act(() => bump!());
    expect(seen.length).toBeGreaterThan(2);
    for (const key of Object.keys(stable) as (keyof typeof stable)[]) expect(seen[2][key]).toBe(seen[0][key]);
    expect(h.sceneRenders).toBe(scene);
  });

  const cases: [string, Partial<WorldSceneProps>, () => unknown][] = [
    ['memoryShifted', { memoryShifted: true }, () => h.lighting?.memoryShifted],
    ['collectedWorldTokens', { collectedWorldTokens: ['token-a'] }, () => h.props?.collectedWorldTokens],
    ['availableWorldTapes', { availableWorldTapes: ['tape-a'] }, () => h.props?.availableWorldTapes],
    ['availableWorldBox', { availableWorldBox: true }, () => h.props?.availableWorldBox],
    ['activeTapeId', { activeTapeId: 'tape-a' as never }, () => h.props?.activeTapeId],
    ['reducedDistortion', { reducedDistortion: true }, () => h.props?.reducedDistortion],
    ['rescuedFriends', { rescuedFriends: { maya: true, leo: false, sam: false } }, () => (h.props?.rescuedFriends as { maya?: boolean } | undefined)?.maya],
  ];

  it.each(cases)('a changed %s re-renders the scene and passes the new value down', (_name, change, read) => {
    const utils = render(createElement(WorldScene, base));
    const before = h.sceneRenders;
    const initial = read();
    utils.rerender(createElement(WorldScene, { ...base, ...change }));
    expect(h.sceneRenders).toBeGreaterThan(before);
    expect(read()).not.toBe(initial);
    const expected = Object.values(change)[0];
    if (typeof expected !== 'object') expect(read()).toBe(expected);
  });

  it.each([
    ['notebookLines', { notebookLines: ['new line'] }],
    ['cabinetStatusLines', { cabinetStatusLines: { snake: 'new' } }],
    ['handNonce', { handNonce: 1 }],
    ['inputEnabled', { inputEnabled: false }],
    ['onInspect', { onInspect: () => undefined }],
    ['onArcadeInspect', { onArcadeInspect: () => undefined }],
    ['onWorldPropInteract', { onWorldPropInteract: () => undefined }],
  ] as [string, Partial<WorldSceneProps>][])('a changed %s re-renders the scene', (_name, change) => {
    const utils = render(createElement(WorldScene, base));
    const before = h.sceneRenders;
    utils.rerender(createElement(WorldScene, { ...base, ...change }));
    expect(h.sceneRenders).toBeGreaterThan(before);
  });

  it('a changed language re-renders and shows the new aria-label', () => {
    const utils = render(createElement(WorldScene, base));
    const label = utils.container.querySelector('.world-wrapper')?.getAttribute('aria-label');
    utils.rerender(createElement(WorldScene, { ...base, language: 'es' }));
    const next = utils.container.querySelector('.world-wrapper')?.getAttribute('aria-label');
    expect(next).toBeTruthy();
    expect(next).not.toBe(label);
  });

  it("App's three world callbacks are useCallback wrappers with an empty dependency list", () => {
    expect(appSource).toMatch(/const interact = useCallback\([^\n]*\[\]\);/);
    expect(appSource).toMatch(/const handleArcadeInspect = useCallback\([^\n]*\[\]\);/);
    expect(appSource).toMatch(/const handleWorldPropInteract = useCallback\([^\n]*\[\]\);/);
    expect(appSource).toMatch(/onInspect=\{interact\}/);
    expect(appSource).toMatch(/onArcadeInspect=\{handleArcadeInspect\}/);
    expect(appSource).toMatch(/onWorldPropInteract=\{handleWorldPropInteract\}/);
  });
});
