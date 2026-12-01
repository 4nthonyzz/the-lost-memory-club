// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

describe('CabinetMenu content', () => {
  it('shows title, friend, status, summary and token count in English', () => {
    renderMenu();
    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-label')).toBe('Cabinet menu: SNAKE.EXE');
    expect(dialog.textContent).toContain('SNAKE.EXE');
    expect(dialog.textContent).toContain('Trapped inside: Maya');
    expect(dialog.textContent).toContain('Maya \u2014 Not yet rescued');
    expect(dialog.textContent).toContain('Eat five apples');
    expect(dialog.textContent).toContain('Tokens: 2');
    expect(screen.getByRole('button', { name: 'Start Game' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back to Room' })).toBeTruthy();
  });

  it('shows the Spanish friend, status, token count and buttons with agreeing gender', () => {
    renderMenu({ language: 'es', kind: 'shadow', title: 'LAST EXIT / SHADOW FIGHT', friend: 'Leo', statusLabel: 'Leo \u2014 A\u00fan sin rescatar', tokens: 3 });
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('Atrapado dentro: Leo');
    expect(dialog.textContent).toContain('Leo \u2014 A\u00fan sin rescatar');
    expect(dialog.textContent).toContain('Fichas: 3');
    expect(screen.getByRole('button', { name: 'Jugar' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Volver' })).toBeTruthy();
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

describe('CabinetMenu behaviour', () => {
  it('focuses Start on open', () => {
    renderMenu();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Start Game' }));
  });

  it('calls onStart exactly once, even if Start is activated twice', () => {
    const { onStart, onBack } = renderMenu();
    const start = screen.getByRole('button', { name: 'Start Game' });
    fireEvent.click(start);
    fireEvent.click(start);
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onBack).not.toHaveBeenCalled();
  });

  it('Back and Escape each call onBack only, never onStart', () => {
    const first = renderMenu();
    fireEvent.click(screen.getByRole('button', { name: 'Back to Room' }));
    expect(first.onBack).toHaveBeenCalledTimes(1);
    expect(first.onStart).not.toHaveBeenCalled();
    cleanup();
    const second = renderMenu();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(second.onBack).toHaveBeenCalledTimes(1);
    expect(second.onStart).not.toHaveBeenCalled();
  });

  it('keeps Tab focus inside the two buttons', () => {
    renderMenu();
    const start = screen.getByRole('button', { name: 'Start Game' });
    const back = screen.getByRole('button', { name: 'Back to Room' });
    back.focus();
    fireEvent.keyDown(back, { key: 'Tab' });
    expect(document.activeElement).toBe(start);
    fireEvent.keyDown(start, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(back);
  });

  it('uses the animated CRT class by default and drops it with reduced distortion', () => {
    renderMenu();
    expect(screen.getByRole('dialog').classList.contains('cabinet-menu--animated')).toBe(true);
    cleanup();
    renderMenu({ reducedDistortion: true });
    const dialog = screen.getByRole('dialog');
    expect(dialog.classList.contains('cabinet-menu--animated')).toBe(false);
    expect(dialog.classList.contains('cabinet-menu--reduced')).toBe(true);
  });
});
