// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { FIRST_TAPE_ID, SECOND_TAPE_ID } from '../core/contracts';
import { InventoryStrip } from './InventoryStrip';

afterEach(() => cleanup());

describe('InventoryStrip', () => {
  it('shows the first VHS and the three easy arcade tokens in Spanish', () => {
    render(createElement(InventoryStrip, { language: 'es', tapeIds: [FIRST_TAPE_ID], arcadeTokens: 3 }));
    expect(screen.getByText('Cinta 01')).toBeTruthy();
    expect(screen.getByText(/Fichas: 3/)).toBeTruthy();
  });

  it('shows the FOR J. box line only after collection, in EN and ES', () => {
    const expected = { en: 'FOR J. Box: Collected', es: 'Caja FOR J.: Recogida' } as const;
    for (const language of ['en', 'es'] as const) {
      render(createElement(InventoryStrip, { language, tapeIds: [FIRST_TAPE_ID], arcadeTokens: 1 }));
      expect(screen.queryByText(expected[language])).toBeNull();
      cleanup();
      render(createElement(InventoryStrip, { language, tapeIds: [FIRST_TAPE_ID], arcadeTokens: 1, forJBoxCollected: false }));
      expect(screen.queryByText(expected[language])).toBeNull();
      cleanup();
      render(createElement(InventoryStrip, { language, tapeIds: [FIRST_TAPE_ID], arcadeTokens: 1, forJBoxCollected: true }));
      expect(screen.getByText(expected[language])).toBeTruthy();
      cleanup();
    }
  });

  it('keeps collected tapes visible while tokens are spent', () => {
    render(createElement(InventoryStrip, { language: 'en', tapeIds: [FIRST_TAPE_ID, SECOND_TAPE_ID], arcadeTokens: 1 }));
    expect(screen.getByText('Tape 01')).toBeTruthy();
    expect(screen.getByText('Tape 02')).toBeTruthy();
    expect(screen.getByText(/Tokens: 1/)).toBeTruthy();
  });
});
