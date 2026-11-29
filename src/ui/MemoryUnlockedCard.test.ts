// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryUnlockedCard } from './MemoryUnlockedCard';

afterEach(() => cleanup());

describe('MemoryUnlockedCard evidence file', () => {
  it('uses a distinct evidence scene for each recovered chapter', () => {
    const view = render(createElement(MemoryUnlockedCard, {
      language: 'en', machine: 'SNAKE.EXE', reducedDistortion: true, onClose: vi.fn(),
    }));
    expect(document.querySelector('.memory-scene--snake')).not.toBeNull();
    expect(screen.getByText('MAYA // REWOUND TAPE')).toBeTruthy();

    view.rerender(createElement(MemoryUnlockedCard, {
      language: 'en', machine: 'LAST EXIT / SHADOW FIGHT', reducedDistortion: true, onClose: vi.fn(),
    }));
    expect(document.querySelector('.memory-scene--shadow')).not.toBeNull();
    expect(screen.getByText('LEO // BACK CORRIDOR')).toBeTruthy();

    view.rerender(createElement(MemoryUnlockedCard, {
      language: 'en', machine: 'DEAD FREQUENCY', reducedDistortion: true, onClose: vi.fn(),
    }));
    expect(document.querySelector('.memory-scene--dead')).not.toBeNull();
    expect(screen.getByText('SAM // DEAD FREQUENCY')).toBeTruthy();
    expect(screen.getByText('ARCHIVE-09 ACTIVE')).toBeTruthy();
  });

});
