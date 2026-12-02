// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ATTRACT_BANNERS, ATTRACT_FIGHTER_LOOKS, ATTRACT_SCORES, AttractPreview, EMBLEM_PALETTES, emblemRects } from './CabinetEmblem';

afterEach(cleanup);

function renderPreview(animated: boolean) {
  return render(createElement(AttractPreview, { kind: 'shadow', animated, hiScoreLabel: 'HI-SCORE' }));
}

describe('LAST EXIT attract preview (UNKNOWN OPPONENT)', () => {
  it('shows two fighters facing each other on a floor, with no maze', () => {
    const { container } = renderPreview(true);
    expect(container.querySelector('.cm-maze')).toBeNull();
    expect(container.querySelector('.cm-sweep')).toBeNull();
    expect(container.querySelector('.cm-floor')).not.toBeNull();
    const player = container.querySelector('.cm-fighter--player > g')!;
    const enemy = container.querySelector('.cm-fighter--enemy > g')!;
    expect(player.getAttribute('transform')).toBe('translate(62 74)');
    // The reflection is the same figure mirrored, facing Julian.
    expect(enemy.getAttribute('transform')).toBe('translate(102 74) scale(-1 1)');
    for (const fighter of [player, enemy]) {
      expect(fighter.querySelector('.cm-arm')).not.toBeNull();
      expect(fighter.querySelector('.cm-guard')).not.toBeNull();
    }
    expect(container.querySelectorAll('.cm-spark')).toHaveLength(3);
  });

  it('uses the player and reflection palettes and crisp pixel rendering', () => {
    const { container } = renderPreview(true);
    const fills = (selector: string) => [...container.querySelectorAll(`${selector} rect`)].map((r) => r.getAttribute('fill'));
    expect(fills('.cm-fighter--player')).toContain(ATTRACT_FIGHTER_LOOKS.player.shirt);
    expect(fills('.cm-fighter--enemy')).toContain(ATTRACT_FIGHTER_LOOKS.enemy.shirt);
    expect(container.querySelector('svg.cabinet-menu__scene')!.getAttribute('shape-rendering')).toBe('crispEdges');
  });

  it('keeps the same elements without animation (reduced motion or distortion)', () => {
    const animated = renderPreview(true).container;
    const count = animated.querySelectorAll('svg *').length;
    cleanup();
    const reduced = renderPreview(false).container;
    expect(reduced.querySelector('.cabinet-menu__preview--animated')).toBeNull();
    expect(reduced.querySelectorAll('svg *').length).toBe(count);
  });

  it('is decorative and non-interactive: hidden from assistive tech, no controls, no timers', () => {
    const timeout = vi.spyOn(globalThis, 'setTimeout');
    const interval = vi.spyOn(globalThis, 'setInterval');
    try {
      const { container } = renderPreview(true);
      expect(container.querySelector('svg.cabinet-menu__scene')!.getAttribute('aria-hidden')).toBe('true');
      expect(container.querySelector('button, a, input, [tabindex], canvas, img')).toBeNull();
      fireEvent.click(container.querySelector('.cm-fighter--player')!);
      expect(timeout).not.toHaveBeenCalled();
      expect(interval).not.toHaveBeenCalled();
    } finally {
      timeout.mockRestore();
      interval.mockRestore();
    }
  });

  it('keeps the LAST EXIT banner and Leo\u2019s fictional high score', () => {
    const { container } = renderPreview(false);
    expect(ATTRACT_BANNERS.shadow).toBe('LAST EXIT');
    expect(ATTRACT_SCORES.shadow).toEqual({ name: 'LEO', score: 7450 });
    expect(container.querySelector('.cabinet-menu__hiscore')!.textContent).toBe('HI-SCORE: LEO 7450');
  });

  it('draws a mirrored duel emblem: amber fighter left, crimson reflection right, a mirror line between', () => {
    const palette = EMBLEM_PALETTES.shadow;
    const rects = emblemRects('shadow');
    const cells = new Map<string, string>();
    for (const r of rects) for (let x = r.x; x < r.x + r.width; x += 1) cells.set(`${x},${r.y}`, r.fill);
    const left = [...cells].filter(([k, fill]) => Number(k.split(',')[0]) < 8 && fill === palette.A).length;
    const right = [...cells].filter(([k, fill]) => Number(k.split(',')[0]) >= 8 && fill === palette.P).length;
    expect(left).toBeGreaterThan(10);
    expect(right).toBe(left);
    for (const [key, fill] of cells) {
      const [x, y] = key.split(',').map(Number) as [number, number];
      const mirror = cells.get(`${15 - x},${y}`);
      const swap = fill === palette.A ? palette.P : fill === palette.P ? palette.A : fill;
      expect(mirror).toBe(swap);
    }
    expect(cells.get('7,2')).toBe(palette.G);
    expect(cells.get('8,2')).toBe(palette.G);
  });
});
