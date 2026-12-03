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
    expect(dialog.getAttribute('aria-label')).toBe('SNAKE.EXE');
    expect(dialog.textContent).toContain('SNAKE.EXE');
    expect(dialog.textContent).toContain('Trapped inside: Maya');
    expect(dialog.textContent).toContain('Maya \u2014 Not yet rescued');
    // The custom SNAKE.EXE replaced the basic five-apple game: the objective and the controls describe it.
    expect(dialog.textContent).toContain('Recover all 10 tape fragments. Avoid collisions and the shadow serpent.');
    expect(dialog.textContent).toContain('WASD or the Arrow keys (or the on-screen joystick) steer the snake.');
    expect(dialog.textContent).not.toContain('apples');
    expect(dialog.textContent).not.toContain('Arrows or WASD turn the snake');
    expect(dialog.textContent).toContain('Tokens: 2');
    expect(startButton()).toBeTruthy();
    expect(exitButton()).toBeTruthy();
  });

  it.each([
    ['en', 'SNAKE.EXE'],
    ['es', 'LAST EXIT'],
  ] as const)('renders the cabinet title once and names the dialog with it in %s', (language, title) => {
    renderMenu({ language, kind: language === 'en' ? 'snake' : 'shadow', title });
    const dialog = screen.getByRole('dialog', { name: title });
    expect(dialog.querySelector('h1, h2, h3')).toBeNull();
    const occurrences = dialog.textContent!.split(title).length - 1;
    // The only visible copy is the (aria-hidden) attract banner; the dialog name comes from aria-label.
    expect(occurrences).toBeLessThanOrEqual(1);
    expect(dialog.getAttribute('aria-label')).toBe(title);
  });

  it('says a token is used only on a win, in English and Spanish', () => {
    const { unmount } = renderMenu();
    expect(screen.getByRole('dialog').textContent).toContain('A token is used only when you win.');
    unmount();
    renderMenu({ language: 'es' });
    expect(screen.getByRole('dialog').textContent).toContain('Solo se usa una ficha si ganas.');
  });

  it('shows the Spanish friend, status, token count and buttons with agreeing gender', () => {
    // LAST EXIT uses the compact text without the "trapped inside" line, so DEAD FREQUENCY (Sam) checks the gender.
    renderMenu({ language: 'es', kind: 'dead', title: 'DEAD FREQUENCY', friend: 'Sam', statusLabel: 'Sam \u2014 A\u00fan sin rescatar', tokens: 3 });
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('Atrapado dentro: Sam');
    expect(dialog.textContent).toContain('Sam \u2014 A\u00fan sin rescatar');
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

describe('CabinetMenu control text for all three cabinets', () => {
  // Required key tokens per cabinet (last-exit-rename-and-controls, Requirement 4).
  const EXPECTED_TOKENS: Record<ArcadeKind, Record<'en' | 'es', readonly string[]>> = {
    snake: { en: ['WASD', 'Arrow keys'], es: ['WASD', 'flechas'] },
    shadow: { en: ['A/D', '\u2190/\u2192', 'W', '\u2191', 'J/Z/1', 'K/X/2', 'L/C/3'], es: ['A/D', '\u2190/\u2192', 'W', '\u2191', 'J/Z/1', 'K/X/2', 'L/C/3'] },
    dead: { en: ['A/D', '\u2190/\u2192', 'Shift', 'W/S', '\u2191/\u2193', '0.1 MHz'], es: ['A/D', '\u2190/\u2192', 'Shift', 'W/S', '\u2191/\u2193', '0.1 MHz'] },
  };
  const TITLES: Record<ArcadeKind, string> = { snake: 'SNAKE.EXE', shadow: 'LAST EXIT', dead: 'DEAD FREQUENCY' };

  for (const language of ['en', 'es'] as const) {
    for (const kind of KINDS) {
      it(`renders the ${kind} control text with every required key in ${language}`, () => {
        renderMenu({ language, kind, title: TITLES[kind] });
        const dialog = screen.getByRole('dialog');
        const strings = getFlowStrings(language).cabinetMenu;
        const compact = strings.compact[kind];
        if (compact) {
          for (const entry of compact.controlKeys) {
            expect(dialog.textContent).toContain(`${entry.keys} ${entry.action}`);
          }
        } else {
          expect(dialog.textContent).toContain(strings.controls[kind]);
        }
        const controlsText = compact
          ? compact.controlKeys.map((entry) => `${entry.keys} ${entry.action}`).join(' ')
          : strings.controls[kind];
        for (const token of EXPECTED_TOKENS[kind][language]) {
          expect(controlsText).toContain(token);
        }
        expect(dialog.textContent).not.toMatch(/shadow fight|unknown opponent/i);
      });
    }
  }
});

describe('CabinetMenu compact LAST EXIT text', () => {
  const leo = { kind: 'shadow' as const, title: 'LAST EXIT', friend: 'Leo', statusLabel: 'Leo \u2014 Not yet rescued', tokens: 2 };

  it('drops the trapped line and shows the short objective, key labels, token rule and navigation hint (EN)', () => {
    renderMenu(leo);
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).not.toContain('Trapped inside');
    expect(dialog.querySelector('.cabinet-menu__eyebrow')).toBeNull();
    expect(dialog.querySelector('.cabinet-menu__objective')!.textContent).toBe('Defeat the opponent. Dodge, block and counter.');
    const controls = [...dialog.querySelectorAll('.cabinet-menu__control')].map((n) => n.textContent);
    expect(controls).toEqual(['A/D \u00b7 \u2190/\u2192 Move', 'W \u00b7 \u2191 Jump', 'J/Z/1 Quick', 'K/X/2 Heavy', 'L/C/3 Block']);
    expect(dialog.querySelectorAll('.cabinet-menu__control kbd')).toHaveLength(5);
    expect(dialog.querySelector('.cabinet-menu__note')!.textContent).toBe('Tokens are spent only on a win.');
    expect(dialog.querySelector('.cabinet-menu__keys')!.textContent).toBe('Enter confirms \u00b7 Esc exits');
    // Kept: status, token count, Leo's high score, the banner and both buttons.
    expect(dialog.textContent).toContain('Leo \u2014 Not yet rescued');
    expect(dialog.textContent).toContain('Tokens: 2');
    expect(dialog.querySelector('.cabinet-menu__hiscore')!.textContent).toBe('HI-SCORE: LEO 7450');
    expect(dialog.querySelector('.cabinet-menu__banner')!.textContent).toBe('LAST EXIT');
    expect(startButton()).toBeTruthy();
    expect(exitButton()).toBeTruthy();
    expect(dialog.querySelector('.cabinet-menu__retry-line')).toBeNull();
  });

  it('shows the same compact text in Spanish', () => {
    renderMenu({ ...leo, language: 'es', statusLabel: 'Leo \u2014 A\u00fan sin rescatar' });
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).not.toContain('Atrapado dentro');
    expect(dialog.querySelector('.cabinet-menu__objective')!.textContent).toBe('Derrota al oponente. Esquiva, bloquea y contraataca.');
    const controls = [...dialog.querySelectorAll('.cabinet-menu__control')].map((n) => n.textContent);
    expect(controls).toEqual(['A/D \u00b7 \u2190/\u2192 Mover', 'W \u00b7 \u2191 Saltar', 'J/Z/1 R\u00e1pido', 'K/X/2 Fuerte', 'L/C/3 Bloquear']);
    expect(dialog.querySelector('.cabinet-menu__note')!.textContent).toBe('Solo se gasta una ficha al ganar.');
    expect(dialog.querySelector('.cabinet-menu__keys')!.textContent).toBe('Enter confirma \u00b7 Esc sale');
    expect(dialog.textContent).toContain('Fichas: 2');
  });

  it('keeps the free-retry line only in retry mode', () => {
    renderMenu({ ...leo, retry: true });
    expect(screen.getByRole('status').textContent).toBe('Run lost \u2014 retry is free');
    expect(startButton('RETRY')).toBeTruthy();
  });

  it('leaves the other cabinets on their full text', () => {
    for (const kind of ['snake', 'dead'] as const) {
      renderMenu({ kind });
      const dialog = screen.getByRole('dialog');
      expect(dialog.querySelector('.cabinet-menu__eyebrow')).not.toBeNull();
      expect(dialog.querySelector('.cabinet-menu__controls--keys')).toBeNull();
      expect(dialog.textContent).toContain('A token is used only when you win.');
      expect(dialog.textContent).toContain('Up/Down choose. Enter or Space confirms. Esc exits.');
      cleanup();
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

// movement-feel-attract 3.1: attract preview, keycaps and arcade buttons.
const EXPECTED_ATTRACT = {
  snake: { banner: 'SNAKE.EXE', name: 'MAYA', score: '9990', friend: 'Maya', title: 'SNAKE.EXE' },
  shadow: { banner: 'LAST EXIT', name: 'LEO', score: '7450', friend: 'Leo', title: 'LAST EXIT' },
  dead: { banner: 'DEAD FREQUENCY', name: 'SAM', score: '8200', friend: 'Sam', title: 'DEAD FREQUENCY' },
} as const;

describe('CabinetMenu attract preview', () => {
  for (const kind of KINDS) {
    const expected = EXPECTED_ATTRACT[kind];
    it(`${kind}: shows its banner, the English HI-SCORE line and an SVG scene, with no image or canvas`, () => {
      renderMenu({ kind, title: expected.title, friend: expected.friend });
      const dialog = screen.getByRole('dialog');
      const preview = dialog.querySelector(`.cabinet-menu__preview[data-attract="${kind}"]`);
      expect(preview).not.toBeNull();
      expect(preview!.querySelector('.cabinet-menu__banner')!.textContent).toBe(expected.banner);
      expect(preview!.querySelector('.cabinet-menu__hiscore')!.textContent).toBe(`HI-SCORE: ${expected.name} ${expected.score}`);
      const scene = preview!.querySelector('svg.cabinet-menu__scene');
      expect(scene).not.toBeNull();
      expect(scene!.getAttribute('aria-hidden')).toBe('true');
      expect(dialog.querySelector('img')).toBeNull();
      expect(dialog.querySelector('canvas')).toBeNull();
    });

    it(`${kind}: shows the Spanish HI-SCORE label`, () => {
      renderMenu({ kind, language: 'es', title: expected.title, friend: expected.friend });
      expect(document.querySelector('.cabinet-menu__hiscore')!.textContent).toBe(`PUNTUACI\u00d3N M\u00c1X.: ${expected.name} ${expected.score}`);
    });
  }

  it('draws the elements each scene promises', () => {
    renderMenu({ kind: 'snake' });
    expect(document.querySelectorAll('.cm-seg').length).toBeGreaterThan(4);
    expect(document.querySelector('.cm-apple')).not.toBeNull();
    expect(document.querySelector('.cm-grid')).not.toBeNull();
    cleanup();
    renderMenu({ kind: 'shadow' });
    expect(document.querySelector('.cm-fighter--player')).not.toBeNull();
    expect(document.querySelector('.cm-fighter--enemy')).not.toBeNull();
    expect(document.querySelectorAll('.cm-spark')).toHaveLength(3);
    cleanup();
    renderMenu({ kind: 'dead' });
    expect(document.querySelector('.cm-wave')!.getAttribute('d')).toMatch(/^M0 /);
  });

  it('exposes the animated class normally and drops it, keeping every element, under reduced distortion', () => {
    for (const kind of KINDS) {
      renderMenu({ kind });
      const normal = document.querySelector('.cabinet-menu__preview')!;
      expect(normal.classList.contains('cabinet-menu__preview--animated')).toBe(true);
      const count = normal.querySelectorAll('svg *').length;
      cleanup();
      renderMenu({ kind, reducedDistortion: true });
      const reduced = document.querySelector('.cabinet-menu__preview')!;
      expect(reduced.classList.contains('cabinet-menu__preview--animated')).toBe(false);
      expect(reduced.querySelectorAll('svg *').length).toBe(count);
      cleanup();
    }
  });

  it('starts no rAF loop and no timers, normally or reduced', () => {
    const raf = vi.spyOn(window, 'requestAnimationFrame');
    const interval = vi.spyOn(window, 'setInterval');
    const first = renderMenu();
    first.unmount();
    renderMenu({ reducedDistortion: true });
    expect(raf).not.toHaveBeenCalled();
    expect(interval).not.toHaveBeenCalled();
    raf.mockRestore();
    interval.mockRestore();
  });
});

describe('CabinetMenu keycaps', () => {
  const cap = (id: string) => document.querySelector(`.cabinet-menu__keycap[data-key="${id}"]`) as HTMLElement;

  it('renders decorative keycaps that do not change button names', () => {
    renderMenu();
    const group = document.querySelector('.cabinet-menu__keycaps')!;
    expect(group.getAttribute('aria-hidden')).toBe('true');
    for (const id of ['up', 'down', 'w', 's', 'enter', 'esc']) expect(cap(id)).not.toBeNull();
    expect(startButton().textContent).toBe('\u25b6START');
    expect(exitButton().textContent).toBe('\u25b6EXIT');
  });

  it('lights the matching keycap on key down, moves the selection, and clears on key up', () => {
    renderMenu();
    const pairs: [string, string, string][] = [['ArrowDown', 'down', 'exit'], ['ArrowUp', 'up', 'start'], ['s', 's', 'exit'], ['W', 'w', 'start']];
    for (const [key, id, selection] of pairs) {
      fireEvent.keyDown(window, { key });
      expect(cap(id).getAttribute('data-active')).toBe('true');
      expect((selection === 'start' ? startButton() : exitButton()).getAttribute('aria-current')).toBe('true');
      fireEvent.keyUp(window, { key });
      expect(cap(id).getAttribute('data-active')).toBeNull();
    }
  });

  it('lights the keycap of a hovered button and marks the held Enter key as a pressed button', () => {
    renderMenu();
    fireEvent.mouseEnter(exitButton());
    expect(cap('esc').getAttribute('data-active')).toBe('true');
    fireEvent.mouseLeave(exitButton());
    expect(cap('esc').getAttribute('data-active')).toBeNull();
    expect(cap('enter').getAttribute('data-armed')).toBe('true');
    fireEvent.keyDown(window, { key: 'Shift' });
    expect(document.querySelector('[data-pressed="true"]')).toBeNull();
  });

  it('keeps button labels and accessible names in Spanish and retry mode', () => {
    renderMenu({ language: 'es', retry: true });
    expect(screen.getByRole('button', { name: 'REINTENTAR' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'SALIR' })).toBeTruthy();
  });
});
