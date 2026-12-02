import { describe, expect, it } from 'vitest';
import { EMPTY_HELD } from '../../shared/input';
import { DEFAULT_SNAKE_CONFIG } from './config';
import { SNAKE_KEY_BINDINGS } from './snakeSession';
import {
  BOARD_MAX_PX,
  BOARD_MIN_PX,
  CABINET_FIXED_CHROME_PX,
  CABINET_SIDE_CHROME_PX,
  CABINET_TEXT,
  HUD_HEIGHT_RATIO,
  MIN_AVAIL_PX,
  SNAKE_CELL_ART_PX,
  STICK_PADS,
  boardBackingPx,
  dirForKeyCode,
  heldAfterKey,
  mergeTilt,
  snakeAvailableHeight,
  snapBoardSidePx,
  snakeBoardSizePx,
  tiltFromHeld,
  tiltFromOffset,
  turnForTiltChange,
} from './snakePresentation';

describe('pixel board geometry', () => {
  it('uses a whole number of art pixels per cell and a square backing store', () => {
    expect(Number.isInteger(SNAKE_CELL_ART_PX)).toBe(true);
    expect(boardBackingPx(DEFAULT_SNAKE_CONFIG.gridSize)).toBe(200);
    expect(boardBackingPx(DEFAULT_SNAKE_CONFIG.gridSize) % DEFAULT_SNAKE_CONFIG.gridSize).toBe(0);
  });
});

describe('board size rule', () => {
  it('is bound by the container width minus the side chrome', () => {
    // 360 - 72 = 288: below 400, so the exact side is kept.
    expect(snakeBoardSizePx({ containerWidthPx: 360, availableHeightPx: 3000 })).toBe(360 - CABINET_SIDE_CHROME_PX);
  });

  it('is bound by the free height minus the fixed chrome, leaving room for the HUD', () => {
    // (600 - 240) / 1.14 = 315.7: below 400, so the exact (floored) side is kept.
    const size = snakeBoardSizePx({ containerWidthPx: 1400, availableHeightPx: 600 });
    expect(size).toBe(Math.floor((600 - CABINET_FIXED_CHROME_PX) / (1 + HUD_HEIGHT_RATIO)));
  });

  it('snaps to a multiple of 200 only from 400 up and when the loss is under 12%', () => {
    expect(snapBoardSidePx(399)).toBe(399);
    expect(snapBoardSidePx(403)).toBe(400);
    expect(snapBoardSidePx(440)).toBe(400);
    expect(snapBoardSidePx(460)).toBe(460); // 400 would lose 13%
    expect(snapBoardSidePx(670)).toBe(600);
    expect(snapBoardSidePx(800)).toBe(800);
    expect(snakeBoardSizePx({ containerWidthPx: 1400, availableHeightPx: 700 })).toBe(400);
    expect(snakeBoardSizePx({ containerWidthPx: 500, availableHeightPx: 3000 })).toBe(400);
  });

  it('is capped at the maximum and floored at the minimum', () => {
    expect(snakeBoardSizePx({ containerWidthPx: 5000, availableHeightPx: 5000 })).toBe(BOARD_MAX_PX);
    expect(snakeBoardSizePx({ containerWidthPx: 50, availableHeightPx: 50 })).toBe(BOARD_MIN_PX);
  });

  it('returns an integer and falls back to the minimum for invalid input', () => {
    expect(Number.isInteger(snakeBoardSizePx({ containerWidthPx: 777.7, availableHeightPx: 912.3 }))).toBe(true);
    expect(snakeBoardSizePx({ containerWidthPx: Number.NaN, availableHeightPx: 900 })).toBe(BOARD_MIN_PX);
  });

  it('measures the free height from the page position, not the scroll position', () => {
    const a = snakeAvailableHeight({ viewportHeight: 900, containerTop: 100, scrollY: 0 });
    const b = snakeAvailableHeight({ viewportHeight: 900, containerTop: 40, scrollY: 60 });
    expect(a).toBe(720);
    expect(b).toBe(a);
  });

  it('never exceeds the viewport and never goes below the minimum free height', () => {
    expect(snakeAvailableHeight({ viewportHeight: 300, containerTop: 0, scrollY: 0 })).toBe(300);
    expect(snakeAvailableHeight({ viewportHeight: 800, containerTop: 780, scrollY: 0 })).toBe(MIN_AVAIL_PX);
    expect(snakeAvailableHeight({ viewportHeight: Number.NaN, containerTop: 0, scrollY: 0 })).toBe(MIN_AVAIL_PX);
  });
});

describe('joystick tilt from a pointer offset (four directions only)', () => {
  it('maps the larger axis to a direction', () => {
    expect(tiltFromOffset(10, 0, 20)).toBe('right');
    expect(tiltFromOffset(-10, 0, 20)).toBe('left');
    expect(tiltFromOffset(0, -10, 20)).toBe('up');
    expect(tiltFromOffset(0, 10, 20)).toBe('down');
    expect(tiltFromOffset(8, 12, 20)).toBe('down');
  });

  it('gives the horizontal axis an exact tie, and neutral inside the dead zone or for bad input', () => {
    expect(tiltFromOffset(10, 10, 20)).toBe('right');
    expect(tiltFromOffset(3, 0, 20)).toBe('neutral');
    expect(tiltFromOffset(0, 0, 20)).toBe('neutral');
    expect(tiltFromOffset(10, 0, 0)).toBe('neutral');
    expect(tiltFromOffset(Number.NaN, 0, 20)).toBe('neutral');
  });
});

describe('joystick tilt from held keys', () => {
  it('mirrors exactly the direction keys of the Snake bindings', () => {
    for (const [code, action] of Object.entries(SNAKE_KEY_BINDINGS)) {
      expect(dirForKeyCode(code)).toBe(action === 'start' ? undefined : action);
    }
    expect(dirForKeyCode('toString')).toBeUndefined();
    expect(dirForKeyCode('Escape')).toBeUndefined();
  });

  it('shows the most recent direction still held and returns to neutral', () => {
    let held = heldAfterKey(EMPTY_HELD, 'ArrowLeft', true);
    expect(tiltFromHeld(held)).toBe('left');
    held = heldAfterKey(held, 'ArrowUp', true);
    expect(tiltFromHeld(held)).toBe('up');
    held = heldAfterKey(held, 'ArrowUp', false);
    expect(tiltFromHeld(held)).toBe('left');
    held = heldAfterKey(held, 'ArrowLeft', false);
    expect(tiltFromHeld(held)).toBe('neutral');
  });

  it('ignores keys that are not directions', () => {
    expect(heldAfterKey(EMPTY_HELD, 'Enter', true)).toBe(EMPTY_HELD);
    expect(tiltFromHeld(EMPTY_HELD)).toBe('neutral');
  });
});

describe('tilt merge and turn requests', () => {
  it('lets the pointer win while it holds the stick away from neutral', () => {
    expect(mergeTilt('left', 'up')).toBe('left');
    expect(mergeTilt('neutral', 'up')).toBe('up');
  });

  it('asks for one turn per change to a direction, never on hold or release', () => {
    expect(turnForTiltChange('neutral', 'left')).toBe('left');
    expect(turnForTiltChange('left', 'left')).toBeNull();
    expect(turnForTiltChange('left', 'up')).toBe('up');
    expect(turnForTiltChange('up', 'neutral')).toBeNull();
  });
});

describe('cabinet text and accessible names', () => {
  it('has the marquee, subtitle and control names', () => {
    expect(CABINET_TEXT.marquee).toBe('SNAKE.EXE');
    expect(CABINET_TEXT.subtitle).toBe('THE HUNGRY TAPE');
    expect(CABINET_TEXT.joystickLabel).toBe('Joystick');
    expect(CABINET_TEXT.startLabel).toBe('Start');
    expect(STICK_PADS.map((p) => p.label).sort()).toEqual(['Down', 'Left', 'Right', 'Up']);
    expect(STICK_PADS.map((p) => p.dir).sort()).toEqual(['down', 'left', 'right', 'up']);
  });
});
