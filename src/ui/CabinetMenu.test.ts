// @vitest-environment jsdom
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emblemRects } from './CabinetEmblem';
import { CabinetMenu, type CabinetMenuProps } from './CabinetMenu';
import { getFlowStrings, type ArcadeKind } from './flowStrings';

afterEach(cleanup);

const KINDS: readonly ArcadeKind[] = ['snake', 'shadow', 'dead'];

function renderMenu(overrides: Partial<CabinetMenuProps> = {}) {
  const onStart = vi.fn();
  const onBack = vi.fn();
  const props: CabinetMenuProps = {
    language: 'en',
    kind: 'snake',
    title: 'SNAKE.EXE',
    friend: 'Maya',
    statusLabel: 'Maya \u2014 Not yet rescued',
    tokens: 2,
    onStart,
    onBack,
    ...overrides,
  };
  const view = render(createElement(CabinetMenu, props));
  return { onStart, onBack, ...view };
}

const startButton = (name = 'START') => screen.getByRole('button', { name });
const exitButton = (name = 'EXIT') => screen.getByRole('button', { name });

describe('CabinetMenu content', () => {
  it('shows title, friend, status, summary and token count in English', () => {
    renderMenu();
    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-label')).toBe('Cabinet menu: SNAKE.EXE');
    expect(dialog.textContent).toContain('SNAKE.EXE');
    expect(dialog.textContent).toContain('Trapped inside: Maya');
    expect(dialog.textContent).toContain('Maya \u2014 Not yet rescued');
    expect(dialog.textContent).toContain('Eat five apples');
    expect(dialog.textContent).toContain('Arrows or WASD');
    expect(dialog.textContent).toContain('Tokens: 2');
    expect(startButton()).toBeTruthy();
    expect(exitButton()).toBeTruthy();
  });

  it('says a token is used only on a win, in English and Spanish', () => {
    const { unmount } = renderMenu();
    expect(screen.getByRole('dialog').textContent).toContain('A token is used only when you win.');
    unmount();
    renderMenu({ language: 'es' });
    expect(screen.getByRole('dialog').textContent).toContain('Solo se usa una ficha si ganas.');
  });

  it('shows the Spanish friend, status, token count and buttons with agreeing gender', () => {
    renderMenu({ language: 'es', kind: 'shadow', title: 'LAST EXIT / SHADOW FIGHT', friend: 'Leo', statusLabel: 'Leo \u2014 A\u00fan sin rescatar', tokens: 3 });
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('Atrapado dentro: Leo');
    expect(dialog.textContent).toContain('Leo \u2014 A\u00fan sin rescatar');
    expect(dialog.textContent).toContain('Fichas: 3');
    expect(startButton('JUGAR')).toBeTruthy();
    expect(exitButton('SALIR')).toBeTruthy();
    cleanup();
    renderMenu({ language: 'es', friend: 'Maya' });
    expect(screen.getByRole('dialog').textContent).toContain('Atrapada dentro: Maya');
  });

  it('has a non-empty objective and controls line for every cabinet in both languages, and none claims to be a prototype', () => {
    for (const language of ['en', 'es'] as const) {
      const strings = getFlowStrings(language).cabinetMenu;
      for (const kind of KINDS) {
        expect(strings.objective[kind].length).toBeGreaterThan(10);
        expect(strings.controls[kind].length).toBeGreaterThan(5);
        expect(strings.objective[kind]).not.toMatch(/prototype|prototipo/i);
      }
    }
  });
});

describe('CabinetMenu theme and emblem', () => {
  for (const kind of KINDS) {
    it(`${kind}: renders its theme class and a crisp aria-hidden SVG emblem, with no image or canvas`, () => {
      renderMenu({ kind });
      const dialog = screen.getByRole('dialog');
      expect(dialog.classList.contains(`cabinet-menu--${kind}`)).toBe(true);
      const emblem = dialog.querySelector('svg.cabinet-menu__emblem');
      expect(emblem).not.toBeNull();
      expect(emblem!.classList.contains(`cabinet-menu__emblem--${kind}`)).toBe(true);
      expect(emblem!.getAttribute('aria-hidden')).toBe('true');
      expect(emblem!.getAttribute('shape-rendering')).toBe('crispEdges');
      expect(emblem!.querySelectorAll('rect').length).toBeGreaterThan(8);
      expect(dialog.querySelector('img')).toBeNull();
      expect(dialog.querySelector('canvas')).toBeNull();
    });

    it(`${kind}: emblem pixels stay on the 16 x 16 grid and use valid six-digit hex colours`, () => {
      const rects = emblemRects(kind);
      expect(rects.length).toBeGreaterThan(8);
      for (const rect of rects) {
        expect(rect.x).toBeGreaterThanOrEqual(0);
        expect(rect.x + rect.width).toBeLessThanOrEqual(16);
        expect(rect.y).toBeGreaterThanOrEqual(0);
        expect(rect.y).toBeLessThan(16);
        expect(rect.fill).toMatch(/^#[0-9a-f]{6}$/);
      }
    });
  }
});

describe('CabinetMenu keyboard and buttons', () => {
  it('selects and focuses START on open', () => {
    renderMenu();
    expect(startButton().getAttribute('aria-current')).toBe('true');
    expect(exitButton().getAttribute('aria-current')).toBeNull();
    expect(document.activeElement).toBe(startButton());
  });

  it('Up/Down and W/S move the selection and wrap around between the two buttons', () => {
    renderMenu();
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(exitButton().getAttribute('aria-current')).toBe('true');
    expect(document.activeElement).toBe(exitButton());
    // Down from the last button wraps to the first.
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(startButton().getAttribute('aria-current')).toBe('true');
    // Up from the first button wraps to the last.
    fireEvent.keyDown(window, { key: 'ArrowUp' });
    expect(exitButton().getAttribute('aria-current')).toBe('true');
    fireEvent.keyDown(window, { key: 'w' });
    expect(startButton().getAttribute('aria-current')).toBe('true');
    fireEvent.keyDown(window, { key: 'S' });
    expect(exitButton().getAttribute('aria-current')).toBe('true');
    fireEvent.keyDown(window, { key: 'W' });
    expect(startButton().getAttribute('aria-current')).toBe('true');
    fireEvent.keyDown(window, { key: 's' });
    expect(exitButton().getAttribute('aria-current')).toBe('true');
  });

  it('Enter activates the selected button: START by default, EXIT after moving down', () => {
    const first = renderMenu();
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(first.onStart).toHaveBeenCalledTimes(1);
    expect(first.onBack).not.toHaveBeenCalled();
    cleanup();
    const second = renderMenu();
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(second.onBack).toHaveBeenCalledTimes(1);
    expect(second.onStart).not.toHaveBeenCalled();
  });

  it('Space activates the selected button', () => {
    const first = renderMenu();
    fireEvent.keyDown(window, { key: ' ' });
    expect(first.onStart).toHaveBeenCalledTimes(1);
    cleanup();
    const second = renderMenu();
    fireEvent.keyDown(window, { key: 's' });
    fireEvent.keyDown(window, { key: ' ' });
    expect(second.onBack).toHaveBeenCalledTimes(1);
    expect(second.onStart).not.toHaveBeenCalled();
  });

  it('clicking START and EXIT works', () => {
    const first = renderMenu();
    fireEvent.click(startButton());
    expect(first.onStart).toHaveBeenCalledTimes(1);
    cleanup();
    const second = renderMenu();
    fireEvent.click(exitButton());
    expect(second.onBack).toHaveBeenCalledTimes(1);
    expect(second.onStart).not.toHaveBeenCalled();
  });

  it('Escape is EXIT wherever the selection is', () => {
    const { onStart, onBack } = renderMenu();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onStart).not.toHaveBeenCalled();
  });

  it('fires only once even if activated several ways', () => {
    const { onStart, onBack } = renderMenu();
    fireEvent.click(startButton());
    fireEvent.click(startButton());
    fireEvent.keyDown(window, { key: 'Enter' });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onBack).not.toHaveBeenCalled();
  });

  it('keeps Tab focus inside the two buttons and keeps the selection in step', () => {
    renderMenu();
    const back = exitButton();
    act(() => back.focus());
    expect(back.getAttribute('aria-current')).toBe('true');
    fireEvent.keyDown(back, { key: 'Tab' });
    expect(document.activeElement).toBe(startButton());
    expect(startButton().getAttribute('aria-current')).toBe('true');
    fireEvent.keyDown(startButton(), { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(exitButton());
  });

  it('hides the cursor arrow from assistive technology so the button names stay clean', () => {
    renderMenu();
    const cursors = document.querySelectorAll('.cabinet-menu__cursor');
    expect(cursors).toHaveLength(2);
    cursors.forEach((cursor) => expect(cursor.getAttribute('aria-hidden')).toBe('true'));
  });
});

describe('CabinetMenu retry mode', () => {
  it('shows RETRY and the free-retry line in English, with RETRY selected', () => {
    const { onStart } = renderMenu({ retry: true });
    const dialog = screen.getByRole('dialog');
    expect(screen.queryByRole('button', { name: 'START' })).toBeNull();
    expect(screen.getByRole('button', { name: 'RETRY' }).getAttribute('aria-current')).toBe('true');
    expect(dialog.textContent).toContain('Run lost \u2014 retry is free');
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it('shows REINTENTAR and the free-retry line in Spanish', () => {
    renderMenu({ retry: true, language: 'es' });
    expect(screen.getByRole('button', { name: 'REINTENTAR' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'SALIR' })).toBeTruthy();
    expect(screen.getByRole('dialog').textContent).toContain('Partida perdida \u2014 reintentar es gratis');
  });

  it('shows neither RETRY nor the line in normal mode', () => {
    renderMenu();
    expect(screen.queryByRole('button', { name: 'RETRY' })).toBeNull();
    expect(screen.getByRole('dialog').textContent).not.toContain('retry is free');
  });
});

describe('CabinetMenu reduced distortion', () => {
  it('uses the animated CRT class by default and drops it with reduced distortion', () => {
    renderMenu();
    expect(screen.getByRole('dialog').classList.contains('cabinet-menu--animated')).toBe(true);
    cleanup();
    renderMenu({ reducedDistortion: true });
    const dialog = screen.getByRole('dialog');
    expect(dialog.classList.contains('cabinet-menu--animated')).toBe(false);
    expect(dialog.classList.contains('cabinet-menu--reduced')).toBe(true);
    // Selection stays visible without animation: the highlight is the aria-current styling, not a blinking cursor.
    expect(startButton().getAttribute('aria-current')).toBe('true');
  });
});
