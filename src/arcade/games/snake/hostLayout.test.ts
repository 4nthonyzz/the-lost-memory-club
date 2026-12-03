// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SnakeControlPanel } from './SnakeControlPanel';
import { CABINET_FIXED_CHROME_PX, HUD_HEIGHT_RATIO, snakeAvailableHeight, snakeBoardSizePx } from './snakePresentation';
import { containerFillHeight } from './SnakeView';
import { SNAKE_TEXT } from './snakeText';

afterEach(() => cleanup());

describe('golden hint strings (WASD and arrows)', () => {
  it('English', () => {
    const t = SNAKE_TEXT.en;
    expect(t.cabinet.keysPlate).toBe('MOVE: WASD / ARROWS  START: ENTER');
    expect(t.cabinet.keysPlateMoveOnly).toBe('MOVE: WASD / ARROWS');
    expect(t.overlay.readyMove).toBe('WASD / ARROWS to move');
    expect(t.status.ready).toBe('SNAKE.EXE ready. Press Enter to start. Use WASD or the arrow keys to move.');
    expect(t.cabinet.boardLabel).toBe(
      'SNAKE.EXE game board. Use WASD, the arrow keys or the joystick to move. Score and status are announced below.',
    );
  });

  it('Spanish', () => {
    const t = SNAKE_TEXT.es;
    expect(t.cabinet.keysPlate).toBe('MOVER: WASD / FLECHAS  INICIAR: INTRO');
    expect(t.cabinet.keysPlateMoveOnly).toBe('MOVER: WASD / FLECHAS');
    expect(t.overlay.readyMove).toBe('WASD / FLECHAS para moverte');
    expect(t.status.ready).toBe('SNAKE.EXE listo. Pulsa Intro para empezar. Usa WASD o las flechas para moverte.');
    expect(t.cabinet.boardLabel).toBe(
      'Tablero de SNAKE.EXE. Usa WASD, las flechas o la palanca para moverte. La puntuación y el estado se anuncian debajo.',
    );
  });
});

/**
 * Regression tests for the visual scale inside the application's arcade dialog (BLOCK 06-B).
 * Root cause: the board was sized against the whole viewport minus an estimated reserve for the host footer, inside
 * a 640 px dialog capped at 85vh, which gave a small board and a scrollbar. The host now gives the view a definite
 * height and the board fills exactly that height.
 */
describe('board sizing from the host height', () => {
  it('uses the container height only when the host asks for it and the height is real', () => {
    expect(containerFillHeight({ clientHeight: 900 }, true)).toBe(900);
    expect(containerFillHeight({ clientHeight: 900 }, false)).toBeNull();
    expect(containerFillHeight({ clientHeight: 0 }, true)).toBeNull();
    expect(containerFillHeight({ clientHeight: Number.NaN }, true)).toBeNull();
  });

  it('fills a 1080p dialog with a board several times larger than the old estimate, and never overflows', () => {
    // 1080 px viewport: the dialog is 1040 px; one footer line, the section padding and the caption line leave
    // about 960 px for the game container, which is about 1200 px wide.
    const containerHeight = 960;
    const board = snakeBoardSizePx({ containerWidthPx: 1200, availableHeightPx: containerHeight });
    expect(board).toBeGreaterThanOrEqual(600);
    // The whole cabinet (fixed chrome, HUD and board) fits in the container: no vertical scroll.
    expect(CABINET_FIXED_CHROME_PX + board * (1 + HUD_HEIGHT_RATIO)).toBeLessThanOrEqual(containerHeight);

    // The old rule: the container started about 120 px down the 85vh dialog and 150 px plus 7.5% of the viewport
    // were reserved for the footer.
    const oldAvailable = snakeAvailableHeight({ viewportHeight: 1080, containerTop: 200, scrollY: 0 }) - 150 - 81;
    const oldBoard = snakeBoardSizePx({ containerWidthPx: 560, availableHeightPx: oldAvailable });
    expect(board).toBeGreaterThan(oldBoard * 1.5);
  });

  it('still fits a short laptop screen without scrolling and keeps the board square and above the minimum', () => {
    for (const containerHeight of [520, 600, 680]) {
      const board = snakeBoardSizePx({ containerWidthPx: 1200, availableHeightPx: containerHeight });
      expect(board).toBeGreaterThanOrEqual(200);
      expect(CABINET_FIXED_CHROME_PX + board * (1 + HUD_HEIGHT_RATIO)).toBeLessThanOrEqual(containerHeight);
    }
  });
});

describe('cabinet START button when the host menu already started the run', () => {
  const base = { keyTilt: 'neutral' as const, onTurn: vi.fn(), onStart: vi.fn(), refocus: vi.fn() };

  it('is hidden, and the plate shows only the movement keys (EN and ES)', () => {
    const { container, rerender } = render(createElement(SnakeControlPanel, { ...base, showStart: false }));
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
    expect(container.querySelector('.snake-cabinet__plate')?.textContent).toBe('MOVE: WASD / ARROWS');
    // The joystick stays.
    expect(screen.getByRole('button', { name: 'Up' })).toBeTruthy();
    rerender(createElement(SnakeControlPanel, { ...base, showStart: false, language: 'es' }));
    expect(screen.queryByRole('button', { name: 'Iniciar' })).toBeNull();
    expect(container.querySelector('.snake-cabinet__plate')?.textContent).toBe('MOVER: WASD / FLECHAS');
  });

  it('renders the longer WASD key plates in full, within the width budget of the plate', () => {
    // jsdom has no layout engine, and Vitest turns CSS imports into empty strings, so the fit is checked as a
    // width estimate: the plate is 10 px text with 0.08em letter spacing (about 6.8 px per glyph at most), and
    // the cabinet control panel is at least 300 px wide. The plate also wraps (no nowrap), so this is a ceiling.
    const PLATE_GLYPH_PX = 10 * 0.68 + 10 * 0.08;
    const PLATE_BUDGET_PX = 300;
    for (const language of ['en', 'es'] as const) {
      for (const showStart of [true, false]) {
        const { container, unmount } = render(createElement(SnakeControlPanel, { ...base, showStart, language }));
        const plate = container.querySelector('.snake-cabinet__plate');
        const expected = showStart ? SNAKE_TEXT[language].cabinet.keysPlate : SNAKE_TEXT[language].cabinet.keysPlateMoveOnly;
        expect(plate?.textContent).toBe(expected);
        expect((plate as HTMLElement).getAttribute('style')).toBeNull();
        expect(expected.length * PLATE_GLYPH_PX).toBeLessThanOrEqual(PLATE_BUDGET_PX);
        unmount();
      }
    }
  });

  it('is still shown by default (the original standalone behaviour)', () => {
    const { container } = render(createElement(SnakeControlPanel, base));
    expect(screen.getByRole('button', { name: 'Start' })).toBeTruthy();
    expect(container.querySelector('.snake-cabinet__plate')?.textContent).toBe('MOVE: WASD / ARROWS  START: ENTER');
  });
});
