// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CABINET_LABELS, IntroSequence, drawWarmMemory, fitCabinetLabel } from './IntroSequence';

/** Deterministic text metrics: chars x size x 0.6. */
const mockMeasure = (text: string, size: number): number => text.length * size * 0.6;

interface DrawnText { text: string; x: number; y: number; font: string; width: number }

/** Records fillText calls and fillRect cabinet bodies on a minimal canvas context. */
function recordWarmMemory(): { texts: DrawnText[]; cabinetXs: number[] } {
  const texts: DrawnText[] = [];
  const cabinetXs: number[] = [];
  const state = { font: '10px sans-serif', fillStyle: '' as string };
  const sizeOf = (): number => Number(/(\d+)px/.exec(state.font)?.[1] ?? 10);
  const context = new Proxy({} as Record<string, unknown>, {
    get(_target, key: string) {
      if (key === 'font') return state.font;
      if (key === 'fillStyle') return state.fillStyle;
      if (key === 'measureText') return (text: string) => ({ width: mockMeasure(text, sizeOf()) });
      if (key === 'fillText') {
        return (text: string, x: number, y: number) => texts.push({ text, x, y, font: state.font, width: mockMeasure(text, sizeOf()) });
      }
      if (key === 'fillRect') {
        return (x: number, y: number, w: number) => {
          if (state.fillStyle === '#171b31' && y === 100 && w === 112) cabinetXs.push(x);
        };
      }
      return () => undefined;
    },
    set(_target, key: string, value: unknown) {
      if (key === 'font') state.font = String(value);
      if (key === 'fillStyle') state.fillStyle = String(value);
      return true;
    },
  });
  drawWarmMemory(context as unknown as CanvasRenderingContext2D, 0);
  return { texts, cabinetXs };
}

describe('fitCabinetLabel', () => {
  it('keeps a short label on one line at the base size', () => {
    expect(fitCabinetLabel('SNAKE.EXE', 92, mockMeasure)).toEqual({ fontSize: 12, lines: ['SNAKE.EXE'] });
  });

  it('shrinks a label that is too wide at the base size', () => {
    const fitted = fitCabinetLabel('DEAD FREQUENCY', 92, mockMeasure);
    expect(fitted.lines).toEqual(['DEAD FREQUENCY']);
    expect(fitted.fontSize).toBeLessThan(12);
    expect(mockMeasure('DEAD FREQUENCY', fitted.fontSize)).toBeLessThanOrEqual(92);
  });

  it('splits into two lines when even the smallest single-line size is too wide', () => {
    const fitted = fitCabinetLabel('DEAD FREQUENCY', 60, mockMeasure);
    expect(fitted.lines).toEqual(['DEAD', 'FREQUENCY']);
    for (const line of fitted.lines) expect(mockMeasure(line, fitted.fontSize)).toBeLessThanOrEqual(60);
  });

  it('fits every cabinet label for cabinet inner widths from 80 to 400 px', () => {
    for (let width = 80; width <= 400; width += 4) {
      for (const label of CABINET_LABELS) {
        const fitted = fitCabinetLabel(label, width, mockMeasure);
        expect(fitted.lines.join(' ')).toBe(label);
        if (width >= 92) for (const line of fitted.lines) expect(mockMeasure(line, fitted.fontSize)).toBeLessThanOrEqual(width);
      }
    }
  });
});

describe('intro cabinet labels', () => {
  it('draws exactly SNAKE.EXE, LAST EXIT and DEAD FREQUENCY left to right, with no MIDNIGHT label', () => {
    const { texts } = recordWarmMemory();
    const cabinetTexts = texts.filter((entry) => entry.y >= 195 && entry.y <= 215);
    expect(cabinetTexts.map((entry) => entry.text)).toEqual(['SNAKE.EXE', 'LAST EXIT', 'DEAD FREQUENCY']);
    expect(texts.some((entry) => entry.text === 'MIDNIGHT')).toBe(false);
  });

  it('keeps every label inside its cabinet inner width', () => {
    const { texts, cabinetXs } = recordWarmMemory();
    expect(cabinetXs).toHaveLength(3);
    const cabinetTexts = texts.filter((entry) => entry.y >= 195 && entry.y <= 215);
    cabinetTexts.forEach((entry, index) => {
      const left = cabinetXs[index]!;
      expect(entry.width).toBeLessThanOrEqual(112 - 20);
      expect(entry.x).toBeGreaterThanOrEqual(left + 10);
      expect(entry.x + entry.width).toBeLessThanOrEqual(left + 112 - 10);
    });
  });

  it('draws the same labels for EN and ES through the component', () => {
    const drawn: Record<string, string[]> = {};
    for (const language of ['en', 'es'] as const) {
      const texts: string[] = [];
      const fake = new Proxy({} as Record<string, unknown>, {
        get: (_t, key: string) => {
          if (key === 'measureText') return (text: string) => ({ width: text.length * 6 });
          if (key === 'fillText') return (text: string, _x: number, y: number) => { if (y >= 195 && y <= 215) texts.push(text); };
          return () => undefined;
        },
        set: () => true,
      });
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fake as never);
      vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => {
        if (texts.length === 0) callback(performance.now());
        return 1;
      });
      render(createElement(IntroSequence, { phase: 0, language, reducedDistortion: false, onSkip: vi.fn() }));
      cleanup();
      drawn[language] = texts;
    }
    expect(drawn.en).toEqual(['SNAKE.EXE', 'LAST EXIT', 'DEAD FREQUENCY']);
    expect(drawn.es).toEqual(drawn.en);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

describe('IntroSequence', () => {
  it('renders a labelled CRT canvas and the warm memory phase', () => {
    render(createElement(IntroSequence, { phase: 0, language: 'es', reducedDistortion: false, onSkip: vi.fn() }));
    expect(document.querySelector('.intro-sequence__canvas')).not.toBeNull();
    expect(screen.getByRole('img', { name: /REC/ })).toBeTruthy();
  });

  it('renders the wake subtitle and guide pulse in both languages', () => {
    const onSkip = vi.fn();
    render(createElement(IntroSequence, { phase: 2, language: 'en', reducedDistortion: true, onSkip }));
    expect(screen.getByText(/Julian, you came back/)).toBeTruthy();
    expect(screen.getByText('TODAY • 03:12 AM • THE RETURN')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Skip/ }));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });
});
