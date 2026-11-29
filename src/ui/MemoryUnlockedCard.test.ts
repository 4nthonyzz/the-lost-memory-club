// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryUnlockedCard } from './MemoryUnlockedCard';

afterEach(() => cleanup());

describe('MemoryUnlockedCard evidence file', () => {
  it('shows the recovered-memory stamp, evidence and continue action in Spanish', () => {
    render(createElement(MemoryUnlockedCard, {
      language: 'es', machine: 'SNAKE.EXE', reducedDistortion: true, onClose: vi.fn(),
    }));
    expect(screen.getByText('[ MEMORIA RECUPERADA // 31-09-98 ]')).toBeTruthy();
    expect(screen.getByText(/Prueba recuperada/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continuar' })).toBeTruthy();
  });
});
